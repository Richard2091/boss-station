"""一键安装的 Python 部分（由 install.ps1 / uninstall.ps1，或 macOS 的 install.sh / uninstall.sh，
用 backend/.venv 里的 Python 调用）。

子命令：
  env            写 / 补全 backend/.env（随机 SECRET_KEY 与管理员密码；已有值保留）
  hooks          没有 wechat_hooks.json 时，从示例生成一份安全的默认规则（不含推送出口和本机命令）
  seed           按模板初始化数据库（管理员密码取 .env 的 ADMIN_PASSWORD）
  detect-wechat  探测本机微信 4.x 数据目录（只列路径，一行一个，不读消息）
  workbuddy      接入 WorkBuddy：合并 mcp.json、安装技能、安装并注册专家
  unworkbuddy    从 WorkBuddy 移除以上内容（mcp.json 只删 boss-workbench 一项）

WorkBuddy 目录：环境变量 WORKBUDDY_CONFIG_DIR，没设时为用户目录下的 .workbuddy
（Windows：%USERPROFILE%\\.workbuddy；macOS：~/.workbuddy）。
所有对 WorkBuddy 文件的修改都先备份，只动本项目自己的条目。
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import secrets
import shutil
import subprocess
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
BACKEND = REPO / "backend"
KIT = REPO / "workbuddy"

MCP_NAME = "boss-workbench"
EXPERT_NAME = "chairman-office"
MARKER = ".installed-by-boss-station"
PRESETS = {"default", "retail", "chairman"}
CHAIRMAN_ONLY_SKILLS = {"chamber-trilingual-speech"}
INSECURE_SECRET_KEYS = {"", "dev-secret-change-me-in-production", "change-this-in-production"}


def say(msg: str) -> None:
    print(msg, flush=True)


def wb_home() -> Path:
    return Path(os.environ.get("WORKBUDDY_CONFIG_DIR", "").strip() or (Path.home() / ".workbuddy"))


def stamp() -> str:
    return time.strftime("%Y%m%d-%H%M%S")


# ---------------------------------------------------------------- .env
def read_env_lines(path: Path) -> list[str]:
    return path.read_text(encoding="utf-8").splitlines() if path.exists() else []


def env_get(lines: list[str], key: str) -> str | None:
    for line in lines:
        s = line.strip()
        if s and not s.startswith("#") and "=" in s and s.split("=", 1)[0].strip() == key:
            return s.split("=", 1)[1].strip()
    return None


def env_set(lines: list[str], key: str, value: str) -> None:
    for i, line in enumerate(lines):
        s = line.strip()
        if s and not s.startswith("#") and "=" in s and s.split("=", 1)[0].strip() == key:
            lines[i] = f"{key}={value}"
            return
    lines.append(f"{key}={value}")


def cmd_env(a: argparse.Namespace) -> int:
    path = BACKEND / ".env"
    existed = path.exists()
    lines = read_env_lines(path)
    if not lines:
        lines = ["# 老板工作台本机配置（一键安装生成；再次安装会保留已有值）。不要发给别人。"]
    changed = []

    if (env_get(lines, "SECRET_KEY") or "") in INSECURE_SECRET_KEYS:
        env_set(lines, "SECRET_KEY", secrets.token_hex(32))
        changed.append("SECRET_KEY（随机生成）")
    if not env_get(lines, "ADMIN_PASSWORD"):
        env_set(lines, "ADMIN_PASSWORD", secrets.token_urlsafe(12))
        changed.append("ADMIN_PASSWORD（随机生成）")
    if not env_get(lines, "DATABASE_URL"):
        env_set(lines, "DATABASE_URL", "sqlite:///./boss_workbench.db")
    if not env_get(lines, "LOCAL_SESSION"):
        env_set(lines, "LOCAL_SESSION", "true")
    if not env_get(lines, "WECHAT_HOOKS_FILE"):
        env_set(lines, "WECHAT_HOOKS_FILE", "wechat_hooks.json")
    for key, value in (("PORT", str(a.port)), ("WECHAT_TENANT", a.preset)):
        if env_get(lines, key) != value:
            env_set(lines, key, value)
            changed.append(f"{key}={value}")

    if a.wechat_db:
        env_set(lines, "WECHAT_DB_STORAGE", a.wechat_db)
        changed.append("WECHAT_DB_STORAGE")
    elif env_get(lines, "WECHAT_DB_STORAGE") is None:
        env_set(lines, "WECHAT_DB_STORAGE", "")
    if a.wechat_key_stdin:
        key = sys.stdin.readline().strip().lstrip("﻿")
        if key:
            env_set(lines, "WECHAT_DB_KEY", key)
            changed.append("WECHAT_DB_KEY")
    if env_get(lines, "WECHAT_DB_KEY") is None:
        env_set(lines, "WECHAT_DB_KEY", "")

    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    shown = f"backend{os.sep}.env"  # Windows 显示 backend\.env，Mac 显示 backend/.env
    if changed:
        say(f"{'更新' if existed else '创建'} {shown}：{'、'.join(changed)}")
    else:
        say(f"{shown} 已是最新（保留原有密钥和设置）")
    return 0


# ---------------------------------------------------------------- hooks
def cmd_hooks(_: argparse.Namespace) -> int:
    dst = BACKEND / "wechat_hooks.json"
    if dst.exists():
        say("wechat_hooks.json 已存在，保留原规则")
        return 0
    src = json.loads((BACKEND / "wechat_hooks.example.json").read_text(encoding="utf-8"))
    hooks = []
    for h in src.get("hooks") or []:
        actions = [x for x in h.get("actions") or [] if x.get("type") not in ("notify", "command")]
        if actions:
            hooks.append({**h, "actions": actions})
    data = {
        "_说明": ("一键安装生成的默认规则：只进关注队列、生成待确认草稿、记日志，不往外推送。"
                 "想推到老板手机：在 endpoints 里加企业微信群机器人，例如 "
                 "\"老板手机\": {\"type\": \"wecom_bot\", \"url\": \"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...\"}，"
                 "再给规则加 {\"type\": \"notify\", \"endpoint\": \"老板手机\"}。改完自动生效，完整示例见 wechat_hooks.example.json。"),
        "endpoints": {},
        "hooks": hooks,
    }
    dst.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    say(f"生成 wechat_hooks.json：{len(hooks)} 条默认规则（不含推送出口和本机命令）")
    return 0


# ---------------------------------------------------------------- seed
def cmd_seed(a: argparse.Namespace) -> int:
    lines = read_env_lines(BACKEND / ".env")
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    pwd = env_get(lines, "ADMIN_PASSWORD")
    if pwd:
        env["ADMIN_PASSWORD"] = pwd
    if a.node:
        env["NODE_BIN"] = a.node
    args = [sys.executable, "seed.py"] + ([a.preset] if a.preset != "default" else [])
    return subprocess.call(args, cwd=str(BACKEND), env=env)


# ---------------------------------------------------------------- detect
def cmd_detect(_: argparse.Namespace) -> int:
    sys.path.insert(0, str(BACKEND))
    try:
        from app.wechat_realtime.db_detector import detect_wechat_db_storage
        found = detect_wechat_db_storage()
    except Exception as exc:  # 探测失败不影响安装
        found = []
        print(f"探测失败：{exc}", file=sys.stderr)
    # 一行一个路径（PowerShell 5.1 的 ConvertFrom-Json 处理空数组不可靠，按行读最稳）
    for item in found:
        p = item.get("db_storage_path") or item.get("db_storage") or item.get("path")
        if p:
            print(str(p))
    return 0


# ---------------------------------------------------------------- WorkBuddy
def backup(path: Path) -> Path:
    bak = path.with_name(f"{path.name}.bak-boss-{stamp()}")
    shutil.copy2(path, bak)
    return bak


def load_json(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(data, dict):
        raise ValueError("顶层不是对象")
    return data


def merge_mcp(home: Path, preset: str, port: int, node: str) -> None:
    path = home / "mcp.json"
    entry_new = {
        "command": node.replace("\\", "/"),
        "args": [str(REPO / "mcp-server" / "server.js").replace("\\", "/")],
        "env": {"WORKBENCH_API_BASE": f"http://127.0.0.1:{port}", "WORKBENCH_TENANT": preset},
    }
    if path.exists():
        try:
            data = load_json(path)
        except Exception as exc:
            snippet = home / "mcp.boss-workbench.json"  # 放在 mcp.json 旁边，方便手动合并
            snippet.write_text(json.dumps({"mcpServers": {MCP_NAME: entry_new}}, ensure_ascii=False, indent=2),
                               encoding="utf-8")
            say(f"[!] {path} 解析失败（{exc}），未改动。请手动把 {snippet} 里的 {MCP_NAME} 合并进去")
            return
    else:
        data = {}
    servers = data.get("mcpServers")
    if not isinstance(servers, dict):
        servers = {}
    old = servers.get(MCP_NAME) if isinstance(servers.get(MCP_NAME), dict) else {}
    env = {k: v for k, v in (old.get("env") or {}).items()
           if k not in ("WORKBENCH_USER", "WORKBENCH_PASSWORD")}  # 改走本机免密会话，不再存密码
    env.update(entry_new["env"])
    entry = {**old, "command": entry_new["command"], "args": entry_new["args"], "env": env}
    others = [k for k in servers if k != MCP_NAME]
    if old == entry:  # 重复安装且没变化：不改文件、不再多一份备份
        say(f"连接器 {MCP_NAME} 已在 mcp.json 中，无需改动（其他 {len(others)} 个连接器未动）")
        return
    bak = backup(path) if path.exists() else None
    servers[MCP_NAME] = entry
    data["mcpServers"] = servers
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    say(f"连接器 {MCP_NAME} 已写入 mcp.json（保留其他 {len(others)} 个连接器"
        + (f"；原文件备份为 {bak.name}" if bak else "") + "）")


def install_skills(home: Path, preset: str) -> list[str]:
    root = home / "skills"
    root.mkdir(parents=True, exist_ok=True)
    done = []
    for src in sorted((KIT / "skills").iterdir()):
        if not (src / "SKILL.md").exists():
            continue
        if src.name in CHAIRMAN_ONLY_SKILLS and preset != "chairman":
            continue
        dst = root / src.name
        if dst.exists():
            if (dst / MARKER).exists():
                shutil.rmtree(dst)
            else:  # 同名但不是我们装的：先备份，不覆盖丢失
                dst.rename(dst.with_name(f"{dst.name}.bak-boss-{stamp()}"))
        shutil.copytree(src, dst)
        (dst / MARKER).write_text("installed by boss-station installer\n", encoding="utf-8")
        done.append(src.name)
    return done


def builtin_script(home: Path, name: str) -> Path | None:
    pattern = str(home / "plugins" / "cache" / "workbuddy-builtin" / "skill-expert-manager" / "*" / "scripts" / name)
    hits = sorted(glob.glob(pattern), key=os.path.getmtime)
    return Path(hits[-1]) if hits else None


def register_manually(market: Path, plugin_dir: Path) -> None:
    manifest_path = market / ".codebuddy-plugin" / "marketplace.json"
    if manifest_path.exists():
        manifest = load_json(manifest_path)
        backup(manifest_path)
    else:
        manifest_path.parent.mkdir(parents=True, exist_ok=True)
        manifest = {"name": "my-experts", "description": "my-experts marketplace (auto-generated)", "plugins": []}
    desc = load_json(plugin_dir / ".codebuddy-plugin" / "plugin.json").get("description", "")
    plugins = [p for p in manifest.get("plugins") or [] if p.get("name") != EXPERT_NAME]
    plugins.append({"name": EXPERT_NAME, "source": f"./plugins/{EXPERT_NAME}", "description": desc})
    manifest["plugins"] = plugins
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


def install_expert(home: Path) -> str:
    market = home / "plugins" / "marketplaces" / "my-experts"
    dst = market / "plugins" / EXPERT_NAME
    if dst.exists():
        shutil.rmtree(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(KIT / "experts" / EXPERT_NAME, dst)

    env = {**os.environ, "WORKBUDDY_CONFIG_DIR": str(home), "PYTHONIOENCODING": "utf-8"}
    validator = builtin_script(home, "validate_expert.py")
    if validator:
        r = subprocess.run([sys.executable, str(validator), str(dst)], env=env, capture_output=True,
                           text=True, encoding="utf-8", errors="replace")
        if r.returncode != 0:
            say("[!] WorkBuddy 专家校验未通过：\n" + r.stdout.strip())
            return "校验未通过"
    register = builtin_script(home, "register_expert.py")
    if register:
        r = subprocess.run([sys.executable, str(register), str(dst)], env=env, capture_output=True,
                           text=True, encoding="utf-8", errors="replace")
        if r.returncode == 0:
            return "已注册（WorkBuddy 官方注册脚本）"
        say("[!] 官方注册脚本失败，改用直接写 marketplace.json：\n" + (r.stdout + r.stderr).strip())
    register_manually(market, dst)
    return "已注册（直接写 marketplace.json）"


def cmd_workbuddy(a: argparse.Namespace) -> int:
    home = wb_home()
    if not home.exists():
        say(f"未检测到 WorkBuddy（{home} 不存在），跳过。装好 WorkBuddy 后重新运行安装即可。")
        return 0
    merge_mcp(home, a.preset, a.port, a.node)
    skills = install_skills(home, a.preset)
    say(f"技能 {len(skills)} 个已安装：{'、'.join(skills)}")
    if a.preset == "chairman":
        say(f"专家「董事长办公室」{install_expert(home)}")
    else:
        say("当前模板没有配套专家团，跳过专家安装（技能已可直接使用）")
    return 0


def cmd_unworkbuddy(_: argparse.Namespace) -> int:
    home = wb_home()
    if not home.exists():
        say("未检测到 WorkBuddy，跳过")
        return 0
    path = home / "mcp.json"
    if path.exists():
        try:
            data = load_json(path)
            servers = data.get("mcpServers") or {}
            if MCP_NAME in servers:
                bak = backup(path)
                servers.pop(MCP_NAME)
                path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                say(f"已从 mcp.json 移除 {MCP_NAME}（备份 {bak.name}）")
        except Exception as exc:
            say(f"[!] mcp.json 解析失败（{exc}），未改动，请手动删除 {MCP_NAME}")
    removed = []
    for d in (home / "skills").glob("*"):
        if (d / MARKER).exists():
            shutil.rmtree(d)
            removed.append(d.name)
    if removed:
        say(f"已移除技能：{'、'.join(removed)}")
    market = home / "plugins" / "marketplaces" / "my-experts"
    dst = market / "plugins" / EXPERT_NAME
    if dst.exists():
        shutil.rmtree(dst)
        say("已移除专家「董事长办公室」")
    manifest_path = market / ".codebuddy-plugin" / "marketplace.json"
    if manifest_path.exists():
        try:
            manifest = load_json(manifest_path)
            plugins = manifest.get("plugins") or []
            keep = [p for p in plugins if p.get("name") != EXPERT_NAME]
            if len(keep) != len(plugins):
                backup(manifest_path)
                manifest["plugins"] = keep
                manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception as exc:
            say(f"[!] marketplace.json 解析失败（{exc}），未改动")
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("env")
    e.add_argument("--preset", choices=sorted(PRESETS), required=True)
    e.add_argument("--port", type=int, default=8000)
    e.add_argument("--wechat-db", default="")
    e.add_argument("--wechat-key-stdin", action="store_true", help="从标准输入读一行微信数据库密钥（不出现在命令行里）")
    sub.add_parser("hooks")
    s = sub.add_parser("seed")
    s.add_argument("--preset", choices=sorted(PRESETS), required=True)
    s.add_argument("--node", default="")
    sub.add_parser("detect-wechat")
    w = sub.add_parser("workbuddy")
    w.add_argument("--preset", choices=sorted(PRESETS), required=True)
    w.add_argument("--port", type=int, default=8000)
    w.add_argument("--node", required=True)
    sub.add_parser("unworkbuddy")
    a = p.parse_args()
    return {
        "env": cmd_env, "hooks": cmd_hooks, "seed": cmd_seed, "detect-wechat": cmd_detect,
        "workbuddy": cmd_workbuddy, "unworkbuddy": cmd_unworkbuddy,
    }[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
