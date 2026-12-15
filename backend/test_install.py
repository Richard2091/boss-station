"""一键安装流程测试：seed 的 ADMIN_PASSWORD 与 installer/setup_helper.py（.env、默认 hook、接入 / 移除 WorkBuddy），
微信目录探测（含 macOS 容器路径），以及 macOS 的 install.sh / uninstall.sh（launchd plist、桌面 .app、参数、卸载）。

全部在临时目录里进行：不碰本机 backend/.env、开发库，也不碰真实的 ~/.workbuddy、桌面和 LaunchAgents。
macOS 脚本部分需要 bash（Windows 上用 Git Bash，找不到就跳过）；不会调用 launchctl 加载任何服务。
用法：python test_install.py
"""
import argparse
import contextlib
import importlib.util
import io
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

BACKEND = Path(__file__).resolve().parent
REPO = BACKEND.parent
sys.path.insert(0, str(BACKEND))
from app.security import verify_password  # noqa: E402

passed = failed = 0


def check(name, ok, extra=""):
    global passed, failed
    print(f"{'PASS' if ok else 'FAIL'}  {name}{' — ' + str(extra) if extra and not ok else ''}")
    if ok:
        passed += 1
    else:
        failed += 1


# ---------------------------------------------------------------- seed
def run_seed(db: Path, password: str | None, preset: str = "chairman"):
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{db.as_posix()}", "PYTHONIOENCODING": "utf-8"}
    env.pop("ADMIN_PASSWORD", None)
    if password:
        env["ADMIN_PASSWORD"] = password
    return subprocess.run([sys.executable, "seed.py", preset], cwd=BACKEND, env=env, capture_output=True,
                          text=True, encoding="utf-8", errors="replace")


def admin_hash(db: Path, slug: str) -> str:
    con = sqlite3.connect(db)
    try:
        row = con.execute("SELECT u.password_hash FROM users u JOIN tenants t ON u.tenant_id = t.id "
                          "WHERE t.slug = ? AND u.username = 'admin'", (slug,)).fetchone()
    finally:
        con.close()
    return row[0] if row else ""


def test_seed(tmp: Path):
    db = tmp / "a.db"
    r = run_seed(db, "S3cret-Install-1")
    h = admin_hash(db, "chairman")
    check("seed：用 ADMIN_PASSWORD 建管理员", r.returncode == 0 and verify_password("S3cret-Install-1", h), r.stderr[-300:])
    check("seed：随机密码时演示密码不可用", h and not verify_password("admin123", h))
    check("seed：输出不打印密码", "S3cret-Install-1" not in r.stdout, r.stdout[-200:])

    db2 = tmp / "b.db"
    run_seed(db2, None)
    check("seed：没设 ADMIN_PASSWORD 时为演示密码", verify_password("admin123", admin_hash(db2, "chairman")))
    r = run_seed(db2, "S3cret-Install-2")
    check("seed：重装时把演示密码换成随机密码", r.returncode == 0
          and verify_password("S3cret-Install-2", admin_hash(db2, "chairman")), r.stdout[-200:])
    run_seed(db2, "Another-Password")
    check("seed：已改过的密码不会被再次覆盖", verify_password("S3cret-Install-2", admin_hash(db2, "chairman")))


# ---------------------------------------------------------------- setup_helper
def load_helper():
    spec = importlib.util.spec_from_file_location("setup_helper", REPO / "installer" / "setup_helper.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def env_map(path: Path) -> dict:
    out = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#") and "=" in line:
            k, _, v = line.partition("=")
            out[k.strip()] = v.strip()
    return out


def ns(**kw):
    base = {"preset": "chairman", "port": 8010, "wechat_db": "", "wechat_key_stdin": False}
    base.update(kw)
    return argparse.Namespace(**base)


def test_env_and_hooks(helper, tmp: Path):
    fake_backend = tmp / "backend"
    fake_backend.mkdir()
    shutil.copy(BACKEND / "wechat_hooks.example.json", fake_backend)
    helper.BACKEND = fake_backend
    env_path = fake_backend / ".env"

    helper.cmd_env(ns())
    e1 = env_map(env_path)
    check(".env：随机 SECRET_KEY（64 位十六进制）", re.fullmatch(r"[0-9a-f]{64}", e1.get("SECRET_KEY", "")) is not None)
    check(".env：随机管理员密码", len(e1.get("ADMIN_PASSWORD", "")) >= 12 and e1["ADMIN_PASSWORD"] != "admin123")
    check(".env：端口 / 租户 / 本机会话", e1.get("PORT") == "8010" and e1.get("WECHAT_TENANT") == "chairman"
          and e1.get("LOCAL_SESSION") == "true", e1)
    check(".env：未开微信时不写密钥", e1.get("WECHAT_DB_STORAGE") == "" and e1.get("WECHAT_DB_KEY") == "")

    # 用户手动配过微信目录，重装不能丢；密钥从标准输入读（带 BOM 也行），不出现在命令行
    text = env_path.read_text(encoding="utf-8").replace("WECHAT_DB_STORAGE=", "WECHAT_DB_STORAGE=D:\\wx\\db_storage")
    env_path.write_text(text, encoding="utf-8")
    key = "ab" * 32
    old_stdin = sys.stdin
    sys.stdin = io.StringIO("\ufeff" + key + "\r\n")
    try:
        helper.cmd_env(ns(preset="retail", port=8020, wechat_key_stdin=True))
    finally:
        sys.stdin = old_stdin
    e2 = env_map(env_path)
    check(".env：重装保留密钥和管理员密码", e2["SECRET_KEY"] == e1["SECRET_KEY"] and e2["ADMIN_PASSWORD"] == e1["ADMIN_PASSWORD"])
    check(".env：重装更新端口和租户", e2["PORT"] == "8020" and e2["WECHAT_TENANT"] == "retail")
    check(".env：保留手动配置的微信目录", e2["WECHAT_DB_STORAGE"] == "D:\\wx\\db_storage", e2.get("WECHAT_DB_STORAGE"))
    check(".env：微信密钥从标准输入写入（去掉 BOM）", e2["WECHAT_DB_KEY"] == key, e2.get("WECHAT_DB_KEY"))
    check(".env：没有重复的键", len([l for l in env_path.read_text(encoding="utf-8").splitlines()
                                   if l.startswith("PORT=")]) == 1)
    before = env_path.read_text(encoding="utf-8")
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        helper.cmd_env(ns(preset="retail", port=8020))
    check(".env：参数没变时原样保留并提示已是最新",
          env_path.read_text(encoding="utf-8") == before and "已是最新" in out.getvalue(), out.getvalue().strip())

    # 旧的不安全默认值会被替换
    env_path.write_text("SECRET_KEY=dev-secret-change-me-in-production\n", encoding="utf-8")
    helper.cmd_env(ns())
    check(".env：替换不安全的默认 SECRET_KEY", env_map(env_path)["SECRET_KEY"] != "dev-secret-change-me-in-production")

    helper.cmd_hooks(argparse.Namespace())
    hooks_path = fake_backend / "wechat_hooks.json"
    data = json.loads(hooks_path.read_text(encoding="utf-8"))
    kinds = {a["type"] for h in data["hooks"] for a in h["actions"]}
    check("默认 hook：有规则、没有推送出口", data["hooks"] and data["endpoints"] == {}, len(data["hooks"]))
    check("默认 hook：不含 notify / command 动作", not kinds & {"notify", "command"}, kinds)
    data["hooks"] = data["hooks"][:1]
    hooks_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    helper.cmd_hooks(argparse.Namespace())
    check("默认 hook：已有规则不覆盖", len(json.loads(hooks_path.read_text(encoding="utf-8"))["hooks"]) == 1)


def test_workbuddy(helper, tmp: Path):
    home = tmp / "wbhome"
    (home / "skills" / "boss-morning-brief").mkdir(parents=True)
    (home / "skills" / "boss-morning-brief" / "SKILL.md").write_text("用户自己写的同名技能", encoding="utf-8")
    other = {"command": "npx", "args": ["-y", "other-mcp"], "env": {"TOKEN": "keep-me"}}
    (home / "mcp.json").write_text(json.dumps({"mcpServers": {
        "other": other,
        "boss-workbench": {"command": "old", "env": {"WORKBENCH_PASSWORD": "admin123", "WORKBENCH_USER": "admin",
                                                     "EXTRA": "1"}, "disabled": False},
    }}), encoding="utf-8")
    os.environ["WORKBUDDY_CONFIG_DIR"] = str(home)
    wb = argparse.Namespace(preset="chairman", port=8010, node="C:\\Tools\\node\\node.exe")

    helper.cmd_workbuddy(wb)
    mcp = json.loads((home / "mcp.json").read_text(encoding="utf-8"))["mcpServers"]
    bw = mcp["boss-workbench"]
    check("mcp.json：其他连接器原样保留", mcp.get("other") == other, mcp.get("other"))
    check("mcp.json：node 绝对路径（正斜杠）+ server.js", bw["command"] == "C:/Tools/node/node.exe"
          and bw["args"][0].endswith("mcp-server/server.js") and Path(bw["args"][0]).exists(), bw)
    check("mcp.json：端口 / 租户写入，不再存密码", bw["env"].get("WORKBENCH_API_BASE") == "http://127.0.0.1:8010"
          and bw["env"].get("WORKBENCH_TENANT") == "chairman"
          and "WORKBENCH_PASSWORD" not in bw["env"] and "WORKBENCH_USER" not in bw["env"], bw["env"])
    check("mcp.json：保留该条目上的其他设置", bw["env"].get("EXTRA") == "1" and bw.get("disabled") is False)
    check("mcp.json：修改前已备份", any(home.glob("mcp.json.bak-boss-*")))

    skills = sorted(d.name for d in (home / "skills").iterdir() if (d / helper.MARKER).exists())
    expected = sorted(d.name for d in (REPO / "workbuddy" / "skills").iterdir() if (d / "SKILL.md").exists())
    check("技能全部安装", skills == expected, skills)
    backups = list((home / "skills").glob("boss-morning-brief.bak-boss-*"))
    check("同名的用户技能先备份、不丢失", backups and (backups[0] / "SKILL.md").read_text(encoding="utf-8") == "用户自己写的同名技能")

    market = home / "plugins" / "marketplaces" / "my-experts"
    plugin = market / "plugins" / "chairman-office"
    manifest = json.loads((market / ".codebuddy-plugin" / "marketplace.json").read_text(encoding="utf-8"))
    entries = [p for p in manifest["plugins"] if p["name"] == "chairman-office"]
    check("专家包已复制", (plugin / ".codebuddy-plugin" / "plugin.json").exists() and len(list((plugin / "agents").glob("*.md"))) == 9)
    check("专家已注册到 marketplace.json", len(entries) == 1 and entries[0]["source"] == "./plugins/chairman-office", entries)

    mcp_before = (home / "mcp.json").read_text(encoding="utf-8")
    mcp_baks = len(list(home.glob("mcp.json.bak-boss-*")))
    helper.cmd_workbuddy(wb)  # 重复安装：幂等
    manifest = json.loads((market / ".codebuddy-plugin" / "marketplace.json").read_text(encoding="utf-8"))
    check("重复安装：专家不重复登记", sum(p["name"] == "chairman-office" for p in manifest["plugins"]) == 1)
    check("重复安装：不再产生新的技能备份", len(list((home / "skills").glob("boss-morning-brief.bak-boss-*"))) == 1)
    check("重复安装：mcp.json 没变化就不改、不再备份",
          (home / "mcp.json").read_text(encoding="utf-8") == mcp_before
          and len(list(home.glob("mcp.json.bak-boss-*"))) == mcp_baks)

    helper.cmd_unworkbuddy(argparse.Namespace())
    mcp = json.loads((home / "mcp.json").read_text(encoding="utf-8"))["mcpServers"]
    check("卸载：只移除 boss-workbench", "boss-workbench" not in mcp and mcp.get("other") == other, list(mcp))
    left = [d.name for d in (home / "skills").iterdir()]
    check("卸载：移除本项目技能，保留用户备份", len(left) == 1 and left[0].startswith("boss-morning-brief.bak-boss-"), left)
    manifest = json.loads((market / ".codebuddy-plugin" / "marketplace.json").read_text(encoding="utf-8"))
    check("卸载：专家目录与登记一并移除", not plugin.exists() and not any(p["name"] == "chairman-office" for p in manifest["plugins"]))

    # mcp.json 坏了：不改动原文件，旁边留一份待合并的片段
    (home / "mcp.json").write_text("{ 这不是 JSON", encoding="utf-8")
    helper.cmd_workbuddy(wb)
    check("mcp.json 解析失败时原文件不动", (home / "mcp.json").read_text(encoding="utf-8") == "{ 这不是 JSON")
    check("并留下手动合并片段", "boss-workbench" in (home / "mcp.boss-workbench.json").read_text(encoding="utf-8"))

    # 非董事长模板：不装商会技能，也不装专家团
    home2 = tmp / "wbhome2"
    home2.mkdir()
    os.environ["WORKBUDDY_CONFIG_DIR"] = str(home2)
    helper.cmd_workbuddy(argparse.Namespace(preset="retail", port=8000, node="node"))
    names = {d.name for d in (home2 / "skills").iterdir()}
    check("零售模板：不装商会致辞技能和专家团", "chamber-trilingual-speech" not in names and names
          and not (home2 / "plugins").exists(), names)

    # 没装 WorkBuddy：跳过，不创建目录
    os.environ["WORKBUDDY_CONFIG_DIR"] = str(tmp / "no-workbuddy")
    helper.cmd_workbuddy(wb)
    check("没装 WorkBuddy 时跳过且不建目录", not (tmp / "no-workbuddy").exists())


# ---------------------------------------------------------------- 微信目录探测（含 macOS 容器路径）
def test_wechat_detector(tmp: Path):
    from app.wechat_realtime.db_detector import detect_wechat_db_storage

    home = tmp / "mac-home"
    root = home / "Library" / "Containers" / "com.tencent.xinWeChat" / "Data" / "Documents" / "xwechat_files"
    (root / "wxid_abc123_9f1e" / "db_storage" / "message").mkdir(parents=True)
    (root / "all_users" / "db_storage").mkdir(parents=True)  # 公共目录，不算账号
    (root / "wxid_nodb").mkdir()
    found = detect_wechat_db_storage(home=home)
    check("微信探测：找到 macOS 容器里的 4.x 账号", [f["account"] for f in found] == ["wxid_abc123_9f1e"]
          and found[0]["has_message_dir"] and found[0]["db_storage_path"].endswith("db_storage"), found)
    win_home = tmp / "win-home"
    (win_home / "Documents" / "xwechat_files" / "wxid_win" / "db_storage").mkdir(parents=True)
    check("微信探测：Windows「文档」下的 4.x 账号", [f["account"] for f in detect_wechat_db_storage(home=win_home)]
          == ["wxid_win"])
    check("微信探测：没有微信目录时返回空", detect_wechat_db_storage(home=tmp / "empty-home") == [])


# ---------------------------------------------------------------- macOS 安装脚本（install.sh / uninstall.sh）
MAC_SCRIPTS = ("installer/install.sh", "installer/uninstall.sh", "安装老板工作台.command", "卸载老板工作台.command")
TEST_LABEL = "com.boss-station.selftest"  # 不用真正的服务名，真 Mac 上跑测试也不会动到已装好的服务


def find_bash() -> str | None:
    if os.name != "nt":
        return shutil.which("bash")
    # Windows 上只用 Git Bash；System32\bash.exe 是 WSL，路径和权限都不一样
    cands = []
    git = shutil.which("git")
    if git:
        p = Path(git).resolve()
        cands += [up / sub / "bash.exe" for up in p.parents[:3] for sub in ("bin", Path("usr") / "bin")]
    cands.append(Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Git" / "bin" / "bash.exe")
    return next((str(c) for c in cands if c.exists()), None)


def make_fake_repo(tmp: Path) -> Path:
    repo = tmp / "mac repo & co"  # 路径带空格和 &：检验引号和 plist 的 XML 转义
    (repo / "installer").mkdir(parents=True)
    for name in ("install.sh", "uninstall.sh", "setup_helper.py"):
        shutil.copy2(REPO / "installer" / name, repo / "installer" / name)
    venv_bin = repo / "backend" / ".venv" / "bin"
    venv_bin.mkdir(parents=True)
    (repo / "backend" / "serve.py").write_text("", encoding="utf-8")
    py = venv_bin / "python"  # 假的 venv Python：转给当前解释器
    py.write_text(f'#!/bin/bash\nexec "{Path(sys.executable).as_posix()}" "$@"\n', encoding="utf-8", newline="\n")
    py.chmod(0o755)
    return repo


def run_bash(bash: str, script: str, home: Path, repo: Path) -> subprocess.CompletedProcess:
    env = {**os.environ, "HOME": home.as_posix(), "FAKE_REPO": repo.as_posix(), "BOSS_LAUNCHD_LABEL": TEST_LABEL,
           "WORKBUDDY_CONFIG_DIR": str(home / ".workbuddy")}
    return subprocess.run([bash, "-c", script], env=env, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=180)


def kv(out: str) -> dict:
    return dict(line.split("=", 1) for line in out.splitlines() if "=" in line)


def test_mac_scripts(tmp: Path):
    import plistlib

    # macOS 自带 bash 3.2 会把中文首字节当成变量名的一部分："$x：" 里的 $x 会变成空，必须写成 "${x}："
    bare_var = re.compile(r"\$[A-Za-z_][A-Za-z0-9_]*(?=[^\x00-\x7f])")
    for rel in MAC_SCRIPTS:
        data = (REPO / rel).read_bytes()
        check(f"{rel}：LF 换行（CRLF 会让 bash 报错）", b"\r" not in data)
        bad = [f"{i}: {line.strip()[:60]}" for i, line in enumerate(data.decode("utf-8").splitlines(), 1)
               if bare_var.search(line)]
        check(f"{rel}：变量后紧跟中文时用 ${{x}}（兼容 macOS bash 3.2）", not bad, bad[:3])
    r = subprocess.run(["git", "-c", "core.quotepath=false", "ls-files", "-s", "--", *MAC_SCRIPTS], cwd=REPO,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode == 0 and r.stdout.strip():
        modes = {line.split("\t", 1)[1]: line.split()[0] for line in r.stdout.splitlines()}
        check("Mac 脚本在 git 里带可执行位（双击 .command 需要）",
              len(modes) == len(MAC_SCRIPTS) and set(modes.values()) == {"100755"}, modes)

    bash = find_bash()
    if not bash:
        print("SKIP  没找到 bash（Windows 需要 Git for Windows），跳过 install.sh / uninstall.sh 测试")
        return
    for rel in MAC_SCRIPTS:
        r = subprocess.run([bash, "-n", (REPO / rel).as_posix()], capture_output=True, text=True,
                           encoding="utf-8", errors="replace")
        check(f"{rel}：bash 语法检查", r.returncode == 0, r.stderr[-300:])

    repo = make_fake_repo(tmp)
    home = tmp / "mac-user"
    home.mkdir()
    plist_path = home / "Library" / "LaunchAgents" / f"{TEST_LABEL}.plist"
    app = home / "Desktop" / "老板工作台.app"

    r = run_bash(bash, r'''
source "$FAKE_REPO/installer/install.sh"
echo "VENV_PY=$VENV_PY"; echo "SERVE_PY=$SERVE_PY"; echo "BACKEND=$BACKEND"
echo "ESC=$(xml_escape 'a&b<c>"d')"
write_launch_agent 1 && cp "$AGENT_PLIST" "$HOME/agent-on.plist"
write_launch_agent 0 && cp "$AGENT_PLIST" "$HOME/agent-off.plist"
write_launcher_app; echo "APP_RC=$?"
bash -n "$DESKTOP_APP/Contents/MacOS/launcher"; echo "LAUNCHER_SYNTAX=$?"
[ -x "$DESKTOP_APP/Contents/MacOS/launcher" ]; echo "LAUNCHER_X=$?"
for a in "--port 80" "--port 99999" "--port abc" "--preset foo" "--bogus" "--port"; do (parse_args $a 2>/dev/null); echo "BAD[$a]=$?"; done
(parse_args -Port 8010 -NoAutostart --preset=retail --no-desktop -Yes --wechat-db "/x y/db_storage" \
  && echo "PARSED=$PORT|$NO_AUTOSTART|$PRESET|$NO_DESKTOP|$YES|$WECHAT_DB_ARG")
echo "PYCHECK=$(py_check "$VENV_PY")"
mkdir -p "$HOME/old-py"; printf '#!/bin/bash\necho "3|9|/usr/bin/python3.9"\n' > "$HOME/old-py/python"; chmod +x "$HOME/old-py/python"
py_check "$HOME/old-py/python" >/dev/null; echo "PYCHECK_OLD=$?"
for v in 18.19.0 22.3.0 16.20.0; do
  d="$WB_HOME/binaries/node/versions/v$v/bin"; mkdir -p "$d"; printf '#!/bin/bash\necho v%s\n' "$v" > "$d/node"; chmod +x "$d/node"
done
if [ -x /opt/homebrew/bin/node ] || [ -x /usr/local/bin/node ]; then echo "NODE=skip"; else
  PATH=/usr/bin:/bin find_node; echo "NODE=$NODE_VERSION|$NODE_BUNDLED"; fi
''', home, repo)
    out = kv(r.stdout)
    check("install.sh 可被 source 且不执行安装", r.returncode == 0 and "VENV_PY" in out, (r.stdout + r.stderr)[-600:])
    check("xml_escape 转义 & < >", out.get("ESC") == 'a&amp;b&lt;c&gt;"d', out.get("ESC"))
    try:
        on = plistlib.loads((home / "agent-on.plist").read_bytes())
        off = plistlib.loads((home / "agent-off.plist").read_bytes())
        check("launchd plist：合法且登录后自启（RunAtLoad=true）", on["RunAtLoad"] is True and on["Label"] == TEST_LABEL)
        check("launchd plist：--no-autostart 时 RunAtLoad=false", off["RunAtLoad"] is False)
        check("launchd plist：路径带 & 也原样还原（XML 转义正确）",
              on["ProgramArguments"] == [out.get("VENV_PY"), out.get("SERVE_PY")]
              and on["WorkingDirectory"] == out.get("BACKEND") and "&" in on["WorkingDirectory"], on)
        check("launchd plist：日志写到 backend/logs", on["StandardErrorPath"].endswith("/logs/launchd.log"))
    except Exception as exc:
        check("launchd plist 可解析", False, exc)
    try:
        info = plistlib.loads((app / "Contents" / "Info.plist").read_bytes())
        check("桌面 .app：Info.plist 合法且带本项目标识", out.get("APP_RC") == "0"
              and info["CFBundleIdentifier"] == "com.boss-station.launcher" and info["CFBundleExecutable"] == "launcher")
    except Exception as exc:
        check("桌面 .app：Info.plist 可解析", False, exc)
    launcher = (app / "Contents" / "MacOS" / "launcher").read_text(encoding="utf-8")
    check("桌面 .app：启动脚本语法正确、可执行、指向本项目", out.get("LAUNCHER_SYNTAX") == "0"
          and out.get("LAUNCHER_X") == "0" and out.get("BACKEND", "?") in launcher and TEST_LABEL in launcher)
    bad = {k: v for k, v in out.items() if k.startswith("BAD[")}
    check("参数检查：端口超范围 / 非数字 / 未知模板 / 未知参数 / 缺值都拒绝",
          len(bad) == 6 and all(v == "2" for v in bad.values()), bad)
    check("参数解析：兼容 Windows 写法和 --x=y", out.get("PARSED") == "8010|1|retail|1|1|/x y/db_storage",
          out.get("PARSED"))
    check("Python 检查：接受 3.10-3.13", out.get("PYCHECK", "").startswith(f"3.{sys.version_info[1]}|")
          if (3, 10) <= sys.version_info[:2] <= (3, 13) else True, out.get("PYCHECK"))
    check("Python 检查：拒绝 3.9", out.get("PYCHECK_OLD") == "1")
    if out.get("NODE") != "skip":
        check("Node 检查：没有系统 Node 时用 WorkBuddy 自带的最新版（忽略 16.x）", out.get("NODE") == "22.3.0|1",
              out.get("NODE"))

    # 卸载：只删本项目的 plist / .app / WorkBuddy 条目，默认保留数据
    wb = home / ".workbuddy"
    wb.mkdir(exist_ok=True)
    (wb / "mcp.json").write_text(json.dumps({"mcpServers": {"boss-workbench": {"command": "node"},
                                                            "other": {"command": "x"}}}), encoding="utf-8")
    backend = repo / "backend"
    (backend / ".env").write_text("PORT=8000\n", encoding="utf-8")
    (backend / "logs").mkdir(exist_ok=True)
    (backend / "logs" / "backend.pid").write_text("999999", encoding="utf-8")  # 不存在的进程：不能误杀，删掉记录
    r = run_bash(bash, 'bash "$FAKE_REPO/installer/uninstall.sh" --yes', home, repo)
    servers = json.loads((wb / "mcp.json").read_text(encoding="utf-8"))["mcpServers"]
    check("uninstall.sh：删除 launchd plist 和桌面 .app", r.returncode == 0 and not plist_path.exists()
          and not app.exists(), (r.stdout + r.stderr)[-600:])
    check("uninstall.sh：只从 mcp.json 移除 boss-workbench", list(servers) == ["other"], servers)
    check("uninstall.sh：--yes 默认保留数据", (backend / ".env").exists() and "数据已保留" in r.stdout)
    check("uninstall.sh：清掉过期的进程号记录", not (backend / "logs" / "backend.pid").exists())

    (app / "Contents").mkdir(parents=True)
    (app / "Contents" / "Info.plist").write_text("<plist><dict><key>CFBundleIdentifier</key>"
                                                 "<string>com.example.other</string></dict></plist>", encoding="utf-8")
    r = run_bash(bash, 'source "$FAKE_REPO/installer/install.sh"; write_launcher_app; echo "RC=$?"', home, repo)
    check("install.sh：桌面上已有别人的同名 .app 时不覆盖", kv(r.stdout).get("RC") == "1"
          and "com.example.other" in (app / "Contents" / "Info.plist").read_text(encoding="utf-8"))
    r = run_bash(bash, 'bash "$FAKE_REPO/installer/uninstall.sh" --purge-data', home, repo)
    check("uninstall.sh：别人的同名 .app 不删", app.exists() and "不是本安装生成的" in r.stdout, r.stdout[-300:])
    check("uninstall.sh：--purge-data 删除数据和 Python 环境", not (backend / ".env").exists()
          and not (backend / "logs").exists() and not (backend / ".venv").exists(), r.stdout[-300:])


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="boss_install_test_"))
    saved_wb = os.environ.get("WORKBUDDY_CONFIG_DIR")
    try:
        test_seed(tmp)
        helper = load_helper()
        test_env_and_hooks(helper, tmp)
        test_workbuddy(helper, tmp)
        test_wechat_detector(tmp)
        test_mac_scripts(tmp)
    finally:
        if saved_wb is None:
            os.environ.pop("WORKBUDDY_CONFIG_DIR", None)
        else:
            os.environ["WORKBUDDY_CONFIG_DIR"] = saved_wb
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n合计 {passed + failed} 项，失败 {failed} 项")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
