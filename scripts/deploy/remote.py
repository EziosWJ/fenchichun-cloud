"""Read-only checks via SSH stdin. Mutations run under a transient systemd unit."""

import base64
import ctypes
import fcntl
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import traceback
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

PROGRAMS = ("base-go-api", "base-go-migrate")
KINDS = ("schema", "seed")


def require(ok, msg):
    if not ok:
        raise RuntimeError(msg)


def digest(path):
    with path.open("rb") as stream:
        h = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
        return h.hexdigest()


def sql_files(root):
    return {
        str(p.relative_to(root)): digest(p)
        for k in KINDS
        for p in sorted((root / "migrations" / k).glob("*.sql"))
    }


def save(path, data):
    tmp = path.with_suffix(".tmp")
    with tmp.open("w") as out:
        json.dump(data, out)
        out.flush()
        os.fsync(out.fileno())
    tmp.replace(path)


def run(*cmd, timeout=60, stdout=subprocess.PIPE, **kwargs):
    result = subprocess.run(cmd, check=True, timeout=timeout, stdout=stdout, **kwargs)
    return (result.stdout or b"").decode().strip()


def versions(files, actual):
    pending = {}
    for kind in KINDS:
        nums = sorted(
            int(Path(name).name.split("_")[0])
            for name in files
            if name.startswith("migrations/" + kind + "/")
        )
        old = actual[kind]
        require(
            nums
            and nums[0] > 0
            and len(nums) == len(set(nums))
            and nums[: len(old)] == old,
            kind + " 迁移历史异常",
        )
        pending[kind] = nums[len(old) :]
    return pending


class Deploy:
    def __init__(self, c):
        self.c = c
        self.root = Path(c["DIR"])
        self.home = self.root / ".deployment"
        self.db = c["DB_NAME"]
        self.service = c["SERVICE"]
        self.docker = ["docker", "exec", "-i", c["DB_CONTAINER"]]
        self.local = "http://127.0.0.1:" + c["API_PORT"]
        self.rev = c.get("id", "")
        self.stage = self.home / "staging" / self.rev
        self.backup = self.home / "backups" / self.rev
        self.release = self.home / "releases" / self.rev
        self.current = self.home / "current.json"

    def sql(self, query, db=None):
        return run(
            *self.docker,
            "psql",
            "-XAtq",
            "-v",
            "ON_ERROR_STOP=1",
            "-U",
            "postgres",
            "-d",
            db or self.db,
            "-c",
            query,
        )

    def applied(self, db=None):
        return {
            k: [
                int(v)
                for v in self.sql(
                    f"SELECT version_id FROM goose_{k}_db_version WHERE is_applied AND version_id>0 ORDER BY version_id",
                    db,
                ).splitlines()
            ]
            for k in KINDS
        }

    def history(self):
        for req in sorted((self.home / "staging").glob("*/request.json"), reverse=True):
            data = json.loads(req.read_text())
            state = req.parent / "phase.json"
            print(
                req.parent.name,
                data["action"],
                json.loads(state.read_text()) if state.exists() else "staging",
                data.get("commit", "")[:10],
                "dirty" if data.get("dirty") else "",
                "backup"
                if (self.home / "backups" / req.parent.name / "manifest.json").exists()
                else "",
            )

    def check_http(self, index=None):
        for url in (self.local, self.c["ADMIN_URL"], self.c["API_URL"]):
            for endpoint in ("/health", "/ready"):
                with urlopen(url + endpoint, timeout=5) as response:
                    require(
                        response.status == 200
                        and json.load(response)["data"]["status"] == "ok",
                        url + endpoint,
                    )
        with urlopen(self.c["ADMIN_URL"] + "/", timeout=8) as response:
            body = response.read()
            require(
                response.status == 200
                and (not index or hashlib.sha256(body).hexdigest() == index),
                "后台首页校验失败",
            )
            return hashlib.sha256(body).hexdigest()

    def check(self, action):
        import yaml

        config = yaml.safe_load((self.root / "configs/config.prod.yaml").read_text())[
            "database"
        ]
        url = urlsplit(config["url"])
        self.owner = config["username"]
        require(
            url.hostname == "127.0.0.1"
            and url.path == "/" + self.db
            and "127.0.0.1:" + str(url.port or 5432)
            in run("docker", "port", self.c["DB_CONTAINER"], "5432/tcp")
            .replace("0.0.0.0", "127.0.0.1")
            .splitlines(),
            "目标数据库与服务配置不符",
        )
        require(self.owner.isidentifier(), "数据库角色名无效")
        require(
            self.sql(
                "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname=current_database()"
            )
            == self.owner,
            "库所有者不符",
        )
        run("sudo", "-n", "true")
        for tool in ("pg_restore", "pg_dump"):
            run(*self.docker, tool, "--version")
        require(
            run("systemctl", "show", self.service, "-p", "WorkingDirectory", "--value")
            == str(self.root),
            "服务目录不符",
        )
        pid = run("systemctl", "show", self.service, "-p", "MainPID", "--value")
        api = digest(self.root / PROGRAMS[0])
        running = pid != "0" and digest(Path("/proc") / pid / "exe") == api
        actual = self.applied()
        old = sql_files(self.root)
        new = self.c.get("sql", old)
        require(
            all(new.get(name) == sha for name, sha in old.items()),
            "历史迁移被修改或删除",
        )
        pending = versions(new, actual)
        result = {
            "api": api,
            "migrate": digest(self.root / PROGRAMS[1]),
            "running": running,
            "applied": actual,
            "pending": pending,
            "history": hashlib.sha256(
                json.dumps(old, sort_keys=True).encode()
            ).hexdigest(),
        }
        if self.current.exists():
            result["current"] = json.loads(self.current.read_text())
        if (self.home / "blocked.json").exists():
            result["blocked"] = json.loads((self.home / "blocked.json").read_text())
        if action == "status":
            return result
        require(running, "服务未运行或文件与进程不一致")
        require(
            os.access(self.root, os.W_OK) and shutil.which("systemd-run"),
            "缺少部署权限或 systemd-run",
        )
        require(
            not (self.home / "blocked.json").exists(),
            "前次发布未安全结束，请先检查部署日志",
        )
        size = int(self.sql("SELECT pg_database_size(current_database())"))
        require(
            shutil.disk_usage(self.root).free > size * 3 + 600 * 1024**2,
            "发布磁盘空间不足",
        )
        free = (
            int(run(*self.docker, "sh", "-c", 'df -Pk "$PGDATA" | tail -1').split()[3])
            * 1024
        )
        require(free > size * 3 + 128 * 1024**2, "数据库空间不足")
        result["index"] = self.check_http()
        return result

    def phase(self, value):
        print(value, flush=True)
        save(self.stage / "phase.json", value)

    def service_cmd(self, cmd):
        run("sudo", "-n", "systemctl", cmd, self.service, timeout=150)

    def idle(self):
        require(
            self.sql(
                "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend'"
            )
            == "0",
            "数据库仍有其他连接",
        )

    def snapshot(self, info):
        self.phase("backup")
        self.backup.mkdir(mode=0o700)
        for name in PROGRAMS:
            shutil.copyfile(self.root / name, self.backup / name)
        shutil.copytree(self.root / "migrations", self.backup / "migrations")
        dump = self.backup / "database.dump"
        with dump.open("xb") as out:
            run(
                *self.docker,
                "pg_dump",
                "-U",
                "postgres",
                "-Fc",
                "-d",
                self.db,
                stdout=out,
                timeout=900,
            )
        with dump.open("rb") as data:
            run(*self.docker, "pg_restore", "--list", stdin=data)
        info = dict(
            info,
            files={
                str(p.relative_to(self.backup)): digest(p)
                for p in self.backup.rglob("*")
                if p.is_file()
            },
        )
        require(info["files"][PROGRAMS[0]] == info["api"], "备份时线上程序变化")
        save(self.backup / "manifest.json", info)
        print("备份已校验", self.backup)

    def verify_restore(self):
        self.phase("restore-test")
        self.temp = self.db + "_restore_" + self.rev[-12:]
        self.failed = self.db + "_failed_" + self.rev[-12:]
        self.sql(
            f'CREATE DATABASE "{self.temp}" OWNER "{self.owner}" TEMPLATE template0',
            "postgres",
        )
        with (self.backup / "database.dump").open("rb") as data:
            run(
                *self.docker,
                "pg_restore",
                "--exit-on-error",
                "-U",
                "postgres",
                "-d",
                self.temp,
                stdin=data,
                timeout=900,
            )
        require(self.applied(self.temp) == self.applied(), "还原版本不符")
        query = """SELECT nspname,relname,relkind,pg_get_userbyid(relowner),relacl
          FROM pg_class JOIN pg_namespace ON relnamespace=pg_namespace.oid
          WHERE nspname='public' ORDER BY relname"""
        require(self.sql(query) == self.sql(query, self.temp), "还原对象或权限不符")

    def recover_db(self):
        self.phase("recover-database")
        self.idle()
        print("恢复库", self.temp, "保留故障库", self.failed)
        self.sql(
            f'BEGIN; ALTER DATABASE "{self.db}" RENAME TO "{self.failed}"; ALTER DATABASE "{self.temp}" RENAME TO "{self.db}"; COMMIT',
            "postgres",
        )
        require(self.applied() == self.c["before"]["applied"], "恢复版本异常")

    def install(self, source):
        for name in ("migrations", *reversed(PROGRAMS)):
            target = self.root / name
            if name == "migrations":
                tmp = self.stage / ("next-migrations-" + str(time.time_ns()))
                shutil.copytree(source / name, tmp)
                # Linux renameat2(RENAME_EXCHANGE) keeps the directory present throughout.
                libc = ctypes.CDLL(None, use_errno=True)
                if libc.renameat2(-100, os.fsencode(tmp), -100, os.fsencode(target), 2):
                    code = ctypes.get_errno()
                    raise OSError(code, os.strerror(code))
                tmp.rename(self.stage / ("displaced-" + str(time.time_ns())))
            else:
                tmp = self.stage / ("next-" + name + str(time.time_ns()))
                run("sudo", "-n", "install", "-m755", source / name, tmp)
                tmp.replace(target)

    def verify(self, api, index):
        for _ in range(30):
            try:
                with urlopen(self.local + "/ready", timeout=2) as r:
                    if json.load(r)["data"]["status"] == "ok":
                        break
            except OSError:
                pass
            time.sleep(1)
        pid = run("systemctl", "show", self.service, "-p", "MainPID", "--value")
        require(digest(Path("/proc") / pid / "exe") == api, "运行程序摘要不符")
        self.check_http(index)
        print("进程、首页、双域名 health/ready 验证通过", api)

    def candidate(self, before):
        if self.c["action"] == "deploy":
            self.release.mkdir()
            for name in PROGRAMS:
                source = self.stage if name in self.c["files"] else self.root
                shutil.copy2(source / name, self.release / name)
            shutil.copytree(self.stage / "migrations", self.release / "migrations")
            require(sql_files(self.release) == self.c["sql"], "上传 SQL 不符")
            meta = {
                "api": digest(self.release / PROGRAMS[0]),
                "index": self.c["index"],
                "commit": self.c["commit"],
                "dirty": self.c["dirty"],
                "applied": {
                    k: before["applied"][k] + before["pending"][k] for k in KINDS
                },
                "files": {name: digest(self.release / name) for name in PROGRAMS},
            }
            save(self.release / "manifest.json", meta)
            return self.release, meta
        version = self.c["version"]
        if version:
            source = self.home / "releases" / version
            require((source / "success").exists(), "指定版本未成功发布或已过期")
        else:
            candidates = sorted((self.home / "backups").glob("*/success"), reverse=True)
            source = next(
                (
                    item.parent
                    for item in candidates
                    if json.loads((item.parent / "manifest.json").read_text())["api"]
                    != before["api"]
                ),
                None,
            )
            require(source is not None, "无可回滚的不同版本")
        meta = json.loads((source / "manifest.json").read_text())
        require(
            meta["applied"] == before["applied"]
            and sql_files(source) == sql_files(self.root),
            "禁止跨数据库版本回滚",
        )
        for name in PROGRAMS:
            require(digest(source / name) == meta["files"][name], "备份程序校验失败")
        return source, meta

    def migrate(self, source, expected):
        self.phase("migrating")
        (source / "configs").symlink_to(self.root / "configs")
        try:

            def command(*args):
                return run(
                    source / PROGRAMS[1],
                    *args,
                    cwd=source,
                    env=dict(os.environ, APP_ENV="prod"),
                    timeout=900,
                )

            def status():
                return json.loads(command("status"))

            start = status()
            for k in KINDS:
                require(
                    start[k]["applied"] == self.c["before"]["applied"][k]
                    and start[k]["pending"] == self.c["before"]["pending"][k],
                    "迁移目标不符",
                )
            command("up", "--kind", "all")
            end = status()
            require(
                all(end[k] == {"applied": expected[k], "pending": []} for k in KINDS),
                "迁移未完成",
            )
        finally:
            (source / "configs").unlink(missing_ok=True)

    def publish(self):
        c = self.c
        for name, sha in c["files"].items():
            require(digest(self.stage / name) == sha, "校验失败 " + name)
        self.phase("preflight")
        before = self.check(c["action"])
        require(before == c["before"], "构建期间线上状态已改变")
        if c["action"] == "backup":
            self.snapshot(before)
            self.phase("manual-backup")
            return
        source, meta = self.candidate(before)
        migration = any(before["pending"].values())
        marker = self.home / "blocked.json"
        stopped = changed = attempted = exposed = False
        save(marker, {"id": self.rev, "phase": "preparing"})
        try:
            if migration:
                stopped = True
                self.service_cmd("stop")
                self.idle()
            self.snapshot(before)
            if migration:
                self.verify_restore()
                self.idle()
                attempted = True
                self.migrate(source, meta["applied"])
            self.phase("installing")
            changed = True
            self.install(source)
            if migration:
                save(marker, {"id": self.rev, "phase": "writes-possible"})
                exposed = True
            self.service_cmd("start" if stopped else "restart")
            self.verify(meta["api"], meta["index"])
            require(self.applied() == meta["applied"], "发布后数据库版本不符")
        except Exception:
            traceback.print_exc()
            if exposed:
                self.phase("manual-intervention: writes possible")
                raise
            self.phase("recovering")
            if attempted:
                self.recover_db()
            if changed:
                self.install(self.backup)
            if stopped or changed:
                self.service_cmd("restart")
                self.verify(before["api"], before["index"])
            marker.unlink()
            self.phase("failed-safe")
            raise
        save(
            self.current,
            {
                "id": self.rev,
                "api": meta["api"],
                "commit": meta.get("commit", "previous"),
                "source": source.name,
            },
        )
        if source == self.release:
            (source / "success").touch()
        (self.backup / "success").touch()
        marker.unlink()
        self.phase("success")
        try:
            if migration:
                self.sql(f'DROP DATABASE "{self.temp}"', "postgres")
            self.cleanup()
        except (OSError, subprocess.SubprocessError):
            print("警告：清理未完成")
            traceback.print_exc()
        self.wiki(meta["api"], migration)

    def cleanup(self):
        successes = sorted((self.home / "backups").glob("*/success"), reverse=True)
        for item in successes[int(self.c["KEEP_RELEASES"]) :]:
            rev = item.parent.name
            if not (self.home / "staging" / rev / "request.json").is_file():
                continue
            for folder in ("releases", "backups"):
                path = self.home / folder / rev
                if (path / "success").is_file():
                    shutil.rmtree(path)
        for displaced in self.stage.glob("displaced-*"):
            shutil.rmtree(displaced)
        for name in (*PROGRAMS, "migrations"):
            path = self.stage / name
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink(missing_ok=True)

    def wiki(self, api, migration):
        try:
            cli = shutil.which("ops-wiki") or Path.home() / ".local/bin/ops-wiki"
            body = f"""## 操作
{self.c["action"]} {self.rev}，API SHA256 {api}，迁移 {migration}
## 影响
更新管理后台和 API，服务重启。
## 验证
运行程序与首页摘要、数据库版本、两个公网域名 health/ready 均通过。
## 回滚
备份 {self.backup}，仅数据库兼容时使用 task deploy:rollback。
"""
            print(
                run(
                    cli,
                    "log",
                    "--title",
                    "汾池春发布 " + self.rev,
                    "--type",
                    "deploy",
                    "--author",
                    "codex",
                    "--projects",
                    "fenchichun",
                    input=body.encode(),
                )
            )
        except (OSError, subprocess.SubprocessError) as exc:
            print("警告：Ops Wiki 未记录", exc)


def execute():
    os.umask(0o077)
    with open("deploy.log", "a", buffering=1) as log:
        os.dup2(log.fileno(), 1)
        os.dup2(log.fileno(), 2)
        result = 1
        try:
            worker = Deploy(json.loads(Path("request.json").read_text()))
            require(Path.cwd() == worker.stage, "发布目录不符")
            with (worker.home / "lock").open("a") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                for folder in ("backups", "releases"):
                    (worker.home / folder).mkdir(exist_ok=True)
                worker.publish()
                result = 0
        except Exception:  # noqa: BLE001 - report any worker failure to the SSH client
            traceback.print_exc()
        finally:
            save(Path("result"), result)
        sys.exit(result)


def main():
    action = sys.argv[1]
    if action == "execute":
        execute()
        return
    worker = Deploy(json.loads(base64.b64decode(sys.argv[2])))
    if action == "history":
        worker.history()
    else:
        print(json.dumps(worker.check(action), ensure_ascii=False))


if __name__ == "__main__":
    main()
