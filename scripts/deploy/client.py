"""Local Task entry point. No dotenv evaluation or credentials in the bundle."""

import base64
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from remote import PROGRAMS, digest, sql_files

REMOTE = Path(__file__).with_name("remote.py")


FIELDS = {
    "HOST": r"[a-zA-Z0-9][a-zA-Z0-9.-]*",
    "USER": r"[a-z_][a-z0-9_-]*",
    "PORT": r"[1-9][0-9]{0,4}",
    "DIR": r"/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+",
    "SERVICE": r"[a-zA-Z0-9][a-zA-Z0-9_-]*",
    "DB_NAME": r"[a-z][a-z0-9_]{0,30}",
    "DB_CONTAINER": r"[a-zA-Z0-9][a-zA-Z0-9_.-]*",
    "ADMIN_URL": r"https://[a-zA-Z0-9.-]+(:[0-9]+)?",
    "API_URL": r"https://[a-zA-Z0-9.-]+(:[0-9]+)?",
    "API_PORT": r"[1-9][0-9]{0,4}",
    "KEEP_RELEASES": r"[1-9][0-9]*",
}

LABELS = {
    "HOST": "SSH 主机地址或别名",
    "USER": "SSH 用户名",
    "PORT": "SSH 端口",
    "ADMIN_URL": "管理后台 HTTPS 地址",
    "API_URL": "API HTTPS 地址",
    "KEY": "SSH 私钥绝对路径，留空使用默认密钥",
}


def read_fields(path):
    if not path.exists():
        return {}
    data = {}
    for line in path.read_text().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        name, _, value = line.strip().partition("=")
        k = name.removeprefix("DEPLOY_")
        if (
            not name.startswith("DEPLOY_")
            or k in data
            or (k not in FIELDS and k != "KEY")
        ):
            raise ValueError("未知或重复的部署配置项")
        data[k] = value
    return data


def valid(k, value):
    if k == "KEY":
        return not value or (Path(value).is_absolute() and Path(value).is_file())
    if not re.fullmatch(FIELDS[k], value):
        return False
    if k in ("PORT", "API_PORT"):
        return int(value) <= 65535
    return value not in (
        "example.org",
        "https://admin.example.org",
        "https://api.example.org",
    )


def config(path, *, initialize=False, interactive=False):
    data = read_fields(path)
    missing = [k for k in (*FIELDS, "KEY") if not valid(k, data.get(k, ""))]
    if not missing:
        return data
    if not initialize:
        raise ValueError(
            "请运行 task deploy:init，缺少或无效的配置项 "
            + ", ".join("DEPLOY_" + k for k in missing)
        )
    defaults = read_fields(Path(".deploy.env.example"))
    original = path.read_text() if path.exists() else ""
    for k in (*FIELDS, "KEY"):
        if k not in missing and (k != "KEY" or data.get(k)):
            continue
        name = "DEPLOY_" + k
        value = os.environ.get(name)
        default = defaults.get(k, "")
        if not valid(k, default):
            default = ""
        if value is None and interactive and (k in LABELS or k in data):
            while True:
                value = (
                    input(
                        LABELS.get(k, name)
                        + (f" [{default}]" if default else "")
                        + " > "
                    ).strip()
                    or default
                )
                if valid(k, value):
                    break
                print("格式无效，请重新输入")
        if value is None:
            value = default
        if not valid(k, value) or "\n" in value or "\r" in value:
            raise ValueError(name + " 缺少有效值，请在终端运行 task deploy:init")
        if value or k in data:
            data[k] = value
    lines = []
    remaining = data.copy()
    for line in original.splitlines():
        if line.strip().startswith("DEPLOY_"):
            k = line.strip().partition("=")[0].removeprefix("DEPLOY_")
            line = "DEPLOY_" + k + "=" + remaining.pop(k)
        lines.append(line)
    lines.extend("DEPLOY_" + k + "=" + value for k, value in remaining.items())
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        new = Path(tmp) / path.name
        new.write_text("\n".join(lines) + "\n")
        new.chmod(0o600)
        new.replace(path)
    print("已保存本机配置", path)
    return data


def output(*args):
    return subprocess.check_output(args, text=True, timeout=30).strip()


def fingerprint(paths, extra=""):
    h = hashlib.sha256(extra.encode())
    for path in sorted(paths):
        if path.is_file():
            h.update(str(path).encode() + b"\0" + digest(path).encode())
    return h.hexdigest()


def prepare_web():
    web = Path("web")
    embedded = Path("server/internal/webui/dist")
    cache = Path(".task/deploy-web.sha256")
    inputs = [
        *web.glob("*"),
        *Path("branding").rglob("*"),
        Path("scripts/prepare-webui.mjs"),
    ]
    for folder in ("src", "public"):
        inputs.extend(
            p
            for p in (web / folder).rglob("*")
            if not p.is_relative_to(web / "public/branding-generated")
            and not p.is_relative_to(web / "src/generated/branding")
        )
    env = {
        k: v for k, v in os.environ.items() if k.startswith("VITE_") or k == "NODE_ENV"
    }
    key = fingerprint(
        inputs, json.dumps(env, sort_keys=True) + output("node", "--version")
    )
    if (
        cache.exists()
        and (embedded / "index.html").exists()
        and cache.read_text() == key + fingerprint(embedded.rglob("*"))
    ):
        print("前端未变化，复用内嵌资源", flush=True)
    else:
        started = time.monotonic()
        subprocess.run(
            ["pnpm", "exec", "vite", "build", "--logLevel", "warn"],
            cwd=web,
            check=True,
            timeout=600,
        )
        subprocess.run(["node", "scripts/prepare-webui.mjs"], check=True, timeout=60)
        cache.parent.mkdir(exist_ok=True)
        cache.write_text(key + fingerprint(embedded.rglob("*")))
        print(f"前端构建 {time.monotonic() - started:.1f}s", flush=True)
    return digest(embedded / "index.html")


def build():
    commit = output("git", "rev-parse", "HEAD")
    changes = output("git", "status", "--porcelain").splitlines()
    print(f"{commit[:10]}，工作区变更 {len(changes)} 项", flush=True)
    index = prepare_web()
    started = time.monotonic()
    for name, cmd in zip(PROGRAMS, ("api", "migrate")):
        tags = ["-tags=embedweb"] if cmd == "api" else []
        subprocess.run(
            ["go", "build", *tags, "-trimpath", "-o", "../bin/" + name, "./cmd/" + cmd],
            cwd="server",
            check=True,
            timeout=600,
        )
    print(f"Go 增量构建 {time.monotonic() - started:.1f}s", flush=True)
    return {"commit": commit, "dirty": bool(changes), "index": index}


def stage_changes(dest, before):
    changed = False
    for name in PROGRAMS:
        path = Path("bin") / name
        if digest(path) != before[name.removeprefix("base-go-")]:
            shutil.copy2(path, dest / name)
            changed = True
    if not changed and not any(before["pending"].values()):
        return False
    for name in sql_files(Path("server")):
        (dest / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(Path("server") / name, dest / name)
    return True


def main(action, socket):
    interactive = sys.stdin.isatty()
    c = config(
        Path(".deploy.env"),
        initialize=action == "init" or (action == "deploy" and interactive),
        interactive=interactive,
    )
    if action in ("init", "config"):
        print("本机配置就绪", c["USER"] + "@" + c["HOST"], c["ADMIN_URL"], c["API_URL"])
        return
    ssh = [
        "ssh",
        "-oBatchMode=yes",
        "-oControlMaster=auto",
        "-oControlPersist=10",
        "-oControlPath=" + socket,
        "-oStrictHostKeyChecking=yes",
        "-oConnectTimeout=10",
        "-oServerAliveInterval=15",
        "-oServerAliveCountMax=3",
        "-p",
        c["PORT"],
    ]
    key = c.pop("KEY", None)
    if key:
        if not Path(key).is_absolute() or not Path(key).is_file():
            raise ValueError("无效 DEPLOY_KEY")
        ssh.extend(["-i", key])
    ssh.append(c["USER"] + "@" + c["HOST"])
    print(action, ssh[-1], c["DIR"], c["SERVICE"], flush=True)
    if action == "rollback":
        version = os.getenv("FCC_ROLLBACK_ID", "")
        if version and not re.fullmatch(r"[0-9]{8}-[0-9]{6}-[a-f0-9]{12}", version):
            raise ValueError("无效 VERSION")
        c["version"] = version
    if action in ("check", "deploy"):
        for tool in ("node", "git", "pnpm", "go", "tar"):
            if not shutil.which(tool):
                raise ValueError("缺少 " + tool)
        c["sql"] = sql_files(Path("server"))
    arg = base64.b64encode(json.dumps(c).encode()).decode()
    with ThreadPoolExecutor(max_workers=1) as pool:
        probe = pool.submit(
            subprocess.check_output,
            [*ssh, "python3 - " + action + " " + arg],
            input=REMOTE.read_bytes(),
            timeout=120,
        )
        if action == "deploy":
            c.update(build())
        info = probe.result()
    if action == "history":
        print(info.decode().strip() or "暂无发布记录")
    else:
        state = json.loads(info)
        print(
            "运行中",
            state["running"],
            "SHA256",
            state["api"],
            "当前发布",
            state.get("current", "未登记"),
        )
        for kind, items in state["applied"].items():
            print(kind, "当前", max(items, default=0), "待执行", state["pending"][kind])
        if "blocked" in state:
            print("需人工检查", state["blocked"])
        sys.stdout.flush()
    if action in ("history", "status", "check"):
        return
    c["before"] = json.loads(info)
    c["action"] = action
    with tempfile.TemporaryDirectory() as tmp:
        dest = Path(tmp)
        if action == "deploy":
            if not stage_changes(dest, c["before"]):
                print("线上程序一致，无待执行迁移，跳过上传、备份和重启")
                return
            if sql_files(dest) != c["sql"]:
                raise ValueError("构建中迁移文件发生变化")
        shutil.copy2(REMOTE, dest / "remote.py")
        c["files"] = {
            str(p.relative_to(dest)): digest(p) for p in dest.rglob("*") if p.is_file()
        }
        rev = time.strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(6)
        c["id"] = rev
        (dest / "request.json").write_text(json.dumps(c))
        stage = c["DIR"] + "/.deployment/staging/" + rev
        started = time.monotonic()
        print(
            "上传并校验",
            rev,
            [name for name in PROGRAMS if name in c["files"]],
            flush=True,
        )
        with tempfile.TemporaryFile() as bundle:
            subprocess.run(
                ["tar", "czf", "-", "-C", tmp, "."],
                stdout=bundle,
                check=True,
                timeout=120,
            )
            bundle.seek(0)
            subprocess.run(
                [
                    *ssh,
                    f"set -e; umask 077; mkdir -p {stage.rsplit('/', 1)[0]}; mkdir {stage}; cd {stage}; tar xzf -",
                ],
                stdin=bundle,
                check=True,
                timeout=600,
            )
        print(f"打包上传 {time.monotonic() - started:.1f}s", flush=True)
        sums = "".join(
            f"{digest(dest / name)}  {name}\n" for name in ("remote.py", "request.json")
        )
        cmd = (
            f"cd {stage} && sha256sum -c - && sudo -n systemd-run --quiet --collect "
            f"--unit=fcc-release-{rev} --uid={c['USER']} --working-directory={stage} "
            f"/usr/bin/python3 -u {stage}/remote.py execute"
        )
        subprocess.run([*ssh, cmd], input=sums.encode(), check=True, timeout=30)
        print("远端独立执行，详见", stage + "/deploy.log", flush=True)
        watch = (
            f"cd {stage} || exit 1; for i in $(seq 1 1800); do "
            "if test -f result; then cat deploy.log; exit $(cat result); fi; "
            "if test ! -f result && ! systemctl is-active --quiet fcc-release-"
            + rev
            + "; then cat deploy.log; test -f result && exit $(cat result); exit 1; fi; sleep 2; done; exit 1"
        )
        subprocess.run([*ssh, watch], check=True, timeout=3650)


if __name__ == "__main__":
    try:
        started = time.monotonic()
        with tempfile.TemporaryDirectory() as session:
            main(sys.argv[1], session + "/ssh")
        print(f"总耗时 {time.monotonic() - started:.1f}s")
    except (EOFError, KeyboardInterrupt):
        sys.exit("已取消")
    except subprocess.SubprocessError as exc:
        sys.exit(f"命令执行失败 {exc.cmd[0]}，请检查上方日志及 task deploy:history")
    except (ValueError, OSError) as exc:
        sys.exit(str(exc))
