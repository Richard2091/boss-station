"""一键安装流程测试：seed 的 ADMIN_PASSWORD 与 installer/setup_helper.py（.env、默认 hook、接入 / 移除 WorkBuddy）。

全部在临时目录里进行：不碰本机 backend/.env、开发库，也不碰真实的 ~/.workbuddy。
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


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="boss_install_test_"))
    saved_wb = os.environ.get("WORKBUDDY_CONFIG_DIR")
    try:
        test_seed(tmp)
        helper = load_helper()
        test_env_and_hooks(helper, tmp)
        test_workbuddy(helper, tmp)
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
