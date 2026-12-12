import fcntl
import json
import os
import secrets
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from client import config, read_fields, stage_changes
from remote import Deploy, digest, execute, run, versions

ROOT = Path(__file__).resolve().parents[2]


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        c = read_fields(ROOT / ".deploy.env.example")
        c.update(
            DIR=temp.name,
            id="20261212-000000-" + secrets.token_hex(6),
            action="deploy",
            files={},
        )
        self.worker = Deploy(c)
        for directory in (
            self.worker.stage,
            self.worker.release.parent,
            self.worker.backup.parent,
        ):
            directory.mkdir(parents=True)

    def test_concurrent_release(self):
        w = self.worker
        (w.stage / "request.json").write_text(json.dumps(w.c))
        with (w.home / "lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            with (
                patch("remote.os.dup2"),
                patch("remote.traceback.print_exc"),
                patch("remote.Deploy.publish") as publish,
            ):
                # chdir is scoped to this test process.
                previous = Path(os.getcwd())
                try:
                    os.chdir(w.stage)
                    with self.assertRaises(SystemExit) as raised:
                        execute()
                    self.assertEqual(raised.exception.code, 1)
                    publish.assert_not_called()
                finally:
                    os.chdir(previous)

    def test_cleanup(self):
        w = self.worker
        for i in range(10):
            for folder in ("backups", "releases", "staging"):
                path = w.home / folder / str(i)
                path.mkdir()
                if folder == "staging":
                    (path / "request.json").touch()
                elif i != 0:
                    (path / "success").touch()
        w.cleanup()
        for folder in ("backups", "releases"):
            self.assertEqual(
                sorted(p.name for p in (w.home / folder).iterdir()), list("03456789")
            )

    def test_rollback_rejects_incompatible_version(self):
        w = self.worker
        w.c.update(action="rollback", version=w.rev)
        w.release.mkdir()
        (w.release / "success").touch()
        (w.release / "manifest.json").write_text(
            json.dumps({"applied": {"schema": [1]}})
        )
        with self.assertRaisesRegex(RuntimeError, "禁止跨数据库版本"):
            w.candidate({"applied": {"schema": [1, 2]}})

    def test_incremental_upload(self):
        w = self.worker
        local = self.root / "bin"
        local.mkdir()
        for name in ("base-go-api", "base-go-migrate"):
            (self.root / name).write_bytes(b"old")
            (local / name).write_bytes(b"old")
        before = {
            "api": digest(self.root / "base-go-api"),
            "migrate": digest(self.root / "base-go-migrate"),
            "pending": {"schema": [], "seed": []},
            "applied": {"schema": [], "seed": []},
        }
        previous = Path.cwd()
        try:
            os.chdir(self.root)
            self.assertFalse(stage_changes(w.stage, before))
            before["pending"]["schema"] = [1]
            self.assertTrue(stage_changes(w.stage, before))
            before["pending"]["schema"] = []
            (local / "base-go-api").write_bytes(b"new")
            self.assertTrue(stage_changes(w.stage, before))
        finally:
            os.chdir(previous)
        self.assertFalse((w.stage / "base-go-migrate").exists())
        (w.stage / "migrations").mkdir()
        w.c.update(
            files={"base-go-api": digest(w.stage / "base-go-api")},
            sql={},
            index="hash",
            commit="commit",
            dirty=True,
        )
        source, _ = w.candidate(before)
        self.assertEqual((source / "base-go-api").read_bytes(), b"new")
        self.assertEqual((source / "base-go-migrate").read_bytes(), b"old")

    @patch.dict(os.environ, {}, clear=True)
    def test_wizard(self):
        path = self.root / ".deploy.env"
        with patch(
            "builtins.input",
            side_effect=[
                "bad host",
                "test.internal",
                "",
                "",
                "https://admin.test",
                "https://api.test",
                "",
            ],
        ):
            config(path, initialize=True, interactive=True)
        first = path.read_bytes()
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        with patch("builtins.input", side_effect=AssertionError):
            result = config(path, initialize=True, interactive=True)
        self.assertEqual(first, path.read_bytes())
        self.assertEqual(result["HOST"], "test.internal")
        self.assertEqual(result["PORT"], "22")

    @patch.dict(
        os.environ,
        {
            "DEPLOY_API_URL": "https://api.test",
            "DEPLOY_ADMIN_URL": "https://admin.test",
        },
        clear=True,
    )
    def test_partial_configuration(self):
        path = self.root / ".deploy.env"
        path.write_text("DEPLOY_HOST=test.internal\nDEPLOY_USER=operator\n")
        config(path, initialize=True)
        self.assertEqual(config(path)["USER"], "operator")

    @patch.dict(os.environ, {}, clear=True)
    def test_init_cancelled(self):
        path = self.root / ".deploy.env"
        with patch("builtins.input", side_effect=EOFError), self.assertRaises(EOFError):
            config(path, initialize=True, interactive=True)
        self.assertFalse(path.exists())

    def test_configuration(self):
        path = self.root / "bad"
        with self.assertRaises(ValueError):
            config(path)
        path.write_text(
            (ROOT / ".deploy.env.example").read_text().replace("ubuntu", "$(id)")
        )
        with self.assertRaises(ValueError):
            config(path)

    def test_history(self):
        files = {"migrations/schema/1_a.sql": "", "migrations/seed/2_b.sql": ""}
        self.assertEqual(versions(files, {"schema": [1], "seed": []})["seed"], [2])
        with self.assertRaises(RuntimeError):
            versions(files, {"schema": [2], "seed": []})

    def test_corrupt_upload(self):
        self.worker.c["files"] = {"broken": "invalid"}
        (self.worker.stage / "broken").touch()
        with self.assertRaisesRegex(RuntimeError, "校验失败"):
            self.worker.publish()

    def simulate(self, migration, fail):
        w = self.worker
        w.c["before"] = {
            "pending": {"schema": [2] if migration else []},
            "api": "previous",
            "index": "old",
        }
        w.check = Mock(return_value=w.c["before"])
        w.candidate = Mock(
            return_value=(w.stage, {"api": "new", "index": "new", "applied": {}})
        )
        for name in (
            "idle",
            "snapshot",
            "verify_restore",
            "migrate",
            "install",
            "service_cmd",
            "recover_db",
            "verify",
        ):
            setattr(w, name, Mock())
        getattr(w, fail).side_effect = [RuntimeError("injected"), None]
        with (
            patch("remote.traceback.print_exc"),
            self.assertRaisesRegex(RuntimeError, "injected"),
        ):
            w.publish()
        return w

    def test_failure_before_writes(self):
        w = self.simulate(True, "migrate")
        w.recover_db.assert_called_once()
        w.verify.assert_called_once_with("previous", "old")

    def test_failure_after_writes(self):
        w = self.simulate(True, "verify")
        w.recover_db.assert_not_called()
        self.assertEqual(
            json.loads((w.home / "blocked.json").read_text())["phase"],
            "writes-possible",
        )

    def test_binary_rollback(self):
        w = self.simulate(False, "verify")
        w.install.assert_called_with(w.backup)
        w.verify.assert_called_with("previous", "old")

    def test_backup_failure(self):
        w = self.simulate(True, "snapshot")
        w.migrate.assert_not_called()
        w.service_cmd.assert_called_with("restart")

    @unittest.skipUnless(
        os.getenv("DEPLOY_TEST_POSTGRES"), "isolated Docker integration"
    )
    def test_postgres(self):
        w = self.worker
        container = "fcc-deploy-" + secrets.token_hex(6)
        password = secrets.token_hex(16)
        run(
            "docker",
            "run",
            "--rm",
            "-d",
            "--name",
            container,
            "-p",
            "127.0.0.1::5432",
            "-e",
            "POSTGRES_PASSWORD=" + password,
            "-e",
            "POSTGRES_DB=" + w.db,
            os.environ["DEPLOY_TEST_POSTGRES"],
        )
        self.addCleanup(run, "docker", "stop", container)
        w.docker = ["docker", "exec", "-i", container]
        w.owner = "postgres"
        port = run("docker", "port", container, "5432/tcp").split(":")[-1]
        for _ in range(60):
            if (
                subprocess.run(
                    ["docker", "exec", container, "pg_isready", "-h", "127.0.0.1"],
                    check=False,
                    capture_output=True,
                ).returncode
                == 0
            ):
                break
            time.sleep(0.5)
        cfg = self.root / "configs"
        cfg.mkdir()
        shutil.copy(ROOT / "server/configs/config.yaml", cfg)
        (cfg / "config.prod.yaml").write_text(f"""database:
  url: postgres://127.0.0.1:{port}/{w.db}?sslmode=disable
  username: postgres
  password: {password}
jwt:
  secret: {password}
""")
        binary = self.root / "base-go-migrate"
        shutil.copy2(ROOT / "bin" / binary.name, binary)
        (self.root / "base-go-api").touch()
        for kind in ("schema", "seed"):
            folder = self.root / "migrations" / kind
            folder.mkdir(parents=True)
            (folder / "00001_test.sql").write_text(
                "-- +goose Up\nCREATE TABLE " + kind + "_test(id int);"
            )

        def cli(*args):
            return run(binary, *args, cwd=self.root, env={"APP_ENV": "prod"})

        self.assertEqual(json.loads(cli("status"))["schema"]["pending"], [1])
        self.assertEqual(w.sql("SELECT to_regclass('goose_schema_db_version')"), "")
        cli("up", "--kind", "all")
        w.sql("INSERT INTO schema_test VALUES (42)")
        w.c["before"] = {
            "api": digest(self.root / "base-go-api"),
            "applied": w.applied(),
            "pending": {"schema": [2, 3], "seed": []},
        }
        w.snapshot(w.c["before"])
        w.verify_restore()
        shutil.copytree(self.root / "migrations", w.stage / "migrations")
        shutil.copy2(binary, w.stage / binary.name)
        folder = w.stage / "migrations/schema"
        (folder / "00002_ok.sql").write_text("-- +goose Up\nDELETE FROM schema_test;")
        (folder / "00003_bad.sql").write_text("-- +goose Up\nSELECT 1/0;")
        with self.assertRaises(subprocess.CalledProcessError):
            w.migrate(w.stage, {})
        self.assertEqual(w.applied()["schema"], [1, 2])
        w.recover_db()
        self.assertEqual(w.sql("SELECT id FROM schema_test"), "42")
        self.assertEqual(w.sql("SELECT count(*) FROM schema_test", w.failed), "0")
        (folder / "00003_bad.sql").write_text("-- +goose Up\nSELECT 1;")
        w.migrate(w.stage, {"schema": [1, 2, 3], "seed": [1]})


if __name__ == "__main__":
    unittest.main()
