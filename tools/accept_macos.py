"""在全新用户目录中验收已构建的老板工作台压缩包，仅运行可信的本项目构建产物。

苹果电脑可双击独立试装包内的「试装自检」，或执行 python3 tools/accept_macos.py dist/*.zip。
在 Linux 上显式追加 --test-python /usr/bin/python3，仅验证跨平台安装与业务流程。
不登录真实工作助手，不操作真实桌面、浏览器或登录启动项。
"""
from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path, PurePosixPath
import platform
import shlex
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import time
import unicodedata
import urllib.parse
import zipfile

ROOT = Path(__file__).resolve().parents[1]
RUNTIMES = {
    "arm64": "d48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8",
    "x86_64": "f42a1c210e73a27dcbecb5bafc0ef6733b5d9f2606c73fc714ecef3e3428cfc0",
}
SKILLS = {
    "boss-station", "boss-knowledge", "boss-draft-confirm", "boss-intel-brief",
    "boss-investment-memo", "boss-morning-brief", "boss-schedule",
    "chamber-trilingual-speech", "chamber-weekly-digest",
}
ENTRY = {"install": "安装老板工作台.command", "open": "打开老板工作台.command",
         "uninstall": "卸载老板工作台.command"}
MARKER = ".installed-by-boss-station"
SUMMARY = "BOSS_INSTALL_SUMMARY="


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def extract(archive: Path, folder: Path) -> Path:
    """保留压缩包中声明的可执行位，拒绝会在苹果文件系统上相互覆盖的路径。"""
    seen, roots = set(), set()
    with zipfile.ZipFile(archive) as z:
        files = z.infolist()
        check(len(files) <= 1500 and sum(f.file_size for f in files) <= 150 * 1024**2, "压缩包超出预期范围")
        for item in files:
            name = item.filename
            parts = PurePosixPath(name).parts
            key = unicodedata.normalize("NFC", name.rstrip("/")).casefold()
            mode = item.external_attr >> 16
            check(parts and name == "/".join(parts) + ("/" if item.is_dir() else "")
                  and not name.startswith("/") and ".." not in parts and not {"\\", ":"}.intersection(name)
                  and key not in seen and stat.S_IFMT(mode) in {0, stat.S_IFREG, stat.S_IFDIR},
                  f"压缩包路径或类型不合法 {name}")
            seen.add(key)
            roots.add(parts[0])
            check(len(roots) == 1 and (item.is_dir() or len(parts) > 1), "压缩包必须只有一个顶层文件夹")
            check(not set(parts[1:]).intersection({"data", ".git", ".env", ".venv", "__pycache__", "wx",
                                                   "backend", "wx_key_tools", "boss-wechat-lookup", ".local-check"})
                  and not name.endswith((".db", ".sqlite", ".pyc", ".log", ".bak", ".ps1", ".bat")),
                  f"压缩包含开发文件或用户数据 {name}")
            if item.is_dir():
                continue
            target = folder.joinpath(*parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(item) as src, target.open("xb") as dst:
                shutil.copyfileobj(src, dst)
            if target.suffix in (".sh", ".command"):
                check((mode & 0o100) and target.read_bytes().startswith(b"#!") and b"\r" not in target.read_bytes(),
                      f"脚本缺少执行位、解释器声明或换行错误 {name}")
            target.chmod(0o700 if mode & 0o100 else 0o600)
    check(roots, "压缩包为空")
    return folder / roots.pop()


def check_package(source: Path) -> str:
    for name in [*ENTRY.values(), "installer/bootstrap.sh", "installer/manager.py", "installer/integration.py",
                 "web/index.html", "core/cli.py", "core/desktop.py", "manifest.json", "发给WorkBuddy安装.md", "build.txt",
                 "第三方组件说明.txt", "licenses/LICENSE.cpython.txt"]:
        check((source / name).is_file(), f"缺少 {name}")
    for arch, expected in RUNTIMES.items():
        actual = hashlib.sha256((source / "runtime" / (arch + ".tar.gz")).read_bytes()).hexdigest()
        check(actual == expected, f"{arch} 的运行环境与发布校验值不符")
    for path in [source / "installer/bootstrap.sh", *(source / name for name in ENTRY.values())]:
        subprocess.run(["/bin/bash", "-n", str(path)], check=True, timeout=10)
    check({p.parent.name for p in (source / "workbuddy/skills").glob("*/SKILL.md")} == SKILLS, "技能清单不符")
    build = (source / "build.txt").read_text(encoding="utf-8").strip()
    check(build, "构建号缺失")
    manifest = read_json(source / "manifest.json")
    check(build == manifest.get("build") and manifest.get("schema") == 1, "安装清单和构建号不匹配")
    names = {p.relative_to(source).as_posix() for p in source.rglob("*") if p.is_file()}
    check(set(manifest["files"]) == names - {"manifest.json"}, "存在清单外文件或缺失的安装文件")
    for name, expected in manifest["files"].items():
        check(hashlib.sha256((source / name).read_bytes()).hexdigest() == expected, f"清单校验失败 {name}")
    return build


def check_system_copy(source: Path, system_copy: Path) -> None:
    """逐项比对系统解压的副本。实际安装测试始终只在验收器新建的临时目录内执行。"""
    check(system_copy.is_dir() and not system_copy.is_symlink(), "系统解压目录缺失或为链接")
    for item in source.rglob("*"):
        rel = item.relative_to(source)
        actual = system_copy / rel
        check(not actual.is_symlink(), f"系统解压后出现链接 {rel}")
        if item.is_dir():
            check(actual.is_dir(), f"系统解压后缺少目录 {rel}")
            continue
        check(actual.is_file() and actual.stat().st_size == item.stat().st_size
              and actual.read_bytes() == item.read_bytes(), f"系统解压后文件缺失或内容不同 {rel}")
        if item.suffix in (".sh", ".command"):
            check(os.access(actual, os.X_OK), f"系统解压后脚本不可执行 {rel}")


def fetch(port, path, expected=200):
    check(type(port) is int and 1024 <= port <= 65535, "服务端口无效")
    conn = http.client.HTTPConnection("127.0.0.1", port=port, timeout=3)
    try:
        conn.request("GET", path)
        response = conn.getresponse()
        check(response.status == expected, f"{path} 返回 {response.status}，预期 {expected}")
        body = response.read()
        return json.loads(body) if "json" in response.getheader("Content-Type", "") else body
    finally:
        conn.close()


def wait_stopped(port):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=4):
                pass
        except ConnectionRefusedError:
            return
        time.sleep(0.15)
    raise RuntimeError(f"测试服务在 {port} 端口仍未停止")


class Acceptance:
    def __init__(self, source, home, build, test_python):
        self.source, self.home, self.build, self.test_python = source, home, build, test_python
        self.root = home / "Library/Application Support/老板工作台"
        self.data = self.root / "data"
        self.control = self.data / "logs/service.json"
        self.cli = self.root / "工作台"
        self.desktop = home / "Desktop/打开老板工作台.command"
        self.wb = home / "工作助手 配置"
        self.market = self.wb / "plugins/marketplaces/my-experts"
        self.plugin = self.market / "plugins/chairman-office"
        self.index = self.market / ".codebuddy-plugin/marketplace.json"
        self.unrelated = self.wb / "skills/other-skill/SKILL.md"
        self.unrelated_plugin = {"name": "other-plugin", "source": "./plugins/other-plugin", "version": "0.0.1"}
        self.port = None
        for folder in (self.desktop.parent, self.index.parent, self.unrelated.parent, home / "临时文件"):
            folder.mkdir(parents=True, exist_ok=True)
        self.unrelated.write_text("保留其他技能", encoding="utf-8")
        self.index.write_text(json.dumps({"name": "my-experts", "plugins": [self.unrelated_plugin],
                                          "description": "保留字段"}), encoding="utf-8")
        self.env = {"HOME": str(home), "WORKBUDDY_CONFIG_DIR": str(self.wb), "TMPDIR": str(home / "临时文件"),
                    "PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "LANG": "en_US.UTF-8" if not test_python else "C.UTF-8",
                    "PYTHONUTF8": "1", "NO_PROXY": "*"}

    def run(self, command, *, ok=True):
        p = subprocess.run(command, env=self.env, cwd=self.home, stdin=subprocess.DEVNULL, capture_output=True,
                           text=True, encoding="utf-8", errors="replace", timeout=150)
        check((p.returncode == 0) == ok, f"命令返回 {p.returncode} {command}\n{p.stdout[-2600:]}\n{p.stderr[-1200:]}")
        return p.stdout

    def manager(self, action, *args, ok=True, entry=None):
        flags = ["--yes", "--no-autostart", "--no-browser", *args]
        if entry:
            cmd = [str(entry)]
        elif self.test_python:
            cmd = [self.test_python, "-I", "-B", "-X", "utf8", str(self.source / "installer/manager.py"),
                   action, "--test-python", self.test_python]
        elif action in ENTRY:
            cmd = ["/bin/bash", str(self.source / ENTRY[action])]
        else:
            cmd = ["/bin/bash", str(self.source / "installer/bootstrap.sh"), action]
        out = self.run([*cmd, *flags], ok=ok)
        rows = [s[len(SUMMARY):] for s in out.splitlines() if s.startswith(SUMMARY)]
        check(len(rows) == 1, f"{action} 应返回一行机器可读的验收结果\n{out[-1800:]}")
        result = json.loads(rows[0])
        check(result["ok"] is ok and result["action"] == action, f"操作结果错误 {result}")
        check(not result.get("browser_open_requested") and not result.get("autostart"), "禁用浏览器或登录项的选项未生效")
        if not ok:
            check(result.get("error"), "失败时缺少错误说明")
        return result

    def call(self, *args, ok=True):
        reply = json.loads(self.run([str(self.cli), *args], ok=ok))
        check(reply.get("ok", True) is ok, f"业务操作错误 {args} {reply}")
        return reply

    def verify_service(self, result):
        control = read_json(self.control)
        self.port = control["port"]
        health = fetch(self.port, "/health")
        check(result["port"] == self.port and result["url"].rstrip("/") == f"http://127.0.0.1:{self.port}",
              "管理器未报告实际服务地址")
        check(health["app"] == "boss-station" and health["status"] == "ok" and health["local_only"] is True
              and health["instance"] == control["instance"] and bool(health["instance"])
              and health["build"] == self.build == result["build"] and health["version"] == result["version"],
              f"服务身份、实例或版本错误 {health}")
        check(b"<html" in fetch(self.port, "/"), "没有返回看板首页")
        fetch(self.port, "/data/knowledge.json", 404)
        check(fetch(self.port, "/api/brief")["kind"] == "morning", "晨报不可用")
        return health["instance"]

    def verify_external(self, registered):
        index = read_json(self.index)
        check(self.unrelated_plugin in index["plugins"] and index["description"] == "保留字段"
              and self.unrelated.read_text(encoding="utf-8") == "保留其他技能", "其他配置被改写")
        check(sum(p["name"] == "chairman-office" for p in index["plugins"]) == int(registered),
              "专家注册条目缺失、重复或卸载残留")
        check(not list((self.home / "Library/LaunchAgents").glob("*.plist")), "已禁用的登录项仍被写入")

    def verify_install(self, result):
        check(result.get("workbuddy_status") == "configured" and result.get("started"),
              "完整安装缺少工作助手配置或启动确认")
        check((self.root / MARKER).is_file() and self.root.resolve() == Path(result["root"]).resolve()
              and self.cli.resolve() == Path(result["cli"]).resolve()
              and self.data.resolve() == Path(result["data"]).resolve(), "安装路径或归属标记错误")
        for command in (self.cli, self.desktop, self.root / "打开老板工作台.command", self.root / "诊断老板工作台.command"):
            check(command.is_file() and os.access(command, os.X_OK), f"缺少可执行入口 {command.name}")
        check(read_json(self.data / "logs/install-summary.json")["ok"], "安装结果没有保存")
        if not self.test_python:
            runtime = self.root / "current/python/bin/python3.13"
            info = self.run([str(runtime), "-I", "-B", "-c",
                             "import platform, sys; print(platform.machine(), sys.version.split()[0])"])
            # 终端或验收脚本本身可能经转译启动，仍应选择本机芯片对应的解释器。
            chip = subprocess.run(["/usr/sbin/sysctl", "-n", "hw.optional.arm64"], capture_output=True, timeout=5)
            native_arch = "arm64" if chip.stdout.strip() == b"1" else platform.machine()
            check(info.strip() == f"{native_arch} 3.13.18", "运行环境架构或版本不符合预期")
        self.verify_service(result)
        self.verify_external(True)
        team = fetch(self.port, "/api/team")
        check(set(result["skills"]) == {s["name"] for s in team["skills"] if s["installed"]} == SKILLS,
              f"技能安装结果不符 {result}")
        for name in SKILLS:
            path = self.wb / "skills" / name / "SKILL.md"
            contents = path.read_text(encoding="utf-8")
            check((path.parent / MARKER).is_file() and "__BOSS_" not in contents and "cd /d" not in contents,
                  f"{name} 未完成路径配置")
            if name == "boss-station":
                check(shlex.quote(str(self.cli)) in contents, "主技能没有指向已安装的命令")
        check(result["expert"] and team["installed"] and len(team["members"]) == 11
              and (self.plugin / MARKER).is_file(), "专家配置缺失")
        for member in team["members"]:
            doc = self.plugin / "agents" / (member["id"] + ".md")
            check("__BOSS_" not in doc.read_text(encoding="utf-8") and member["name"]
                  and member["avatar"].startswith("/team/")
                  and fetch(self.port, member["avatar"]).startswith(b"\x89PNG\r\n\x1a\n"), "专家说明或头像缺失")

    def exercise(self):
        first = fetch(self.port, "/api/overview")
        guides = self.call("knowledge", "list", "--category", "使用指南")
        self.guide_count = guides["count"]
        check(self.guide_count >= 7 and first["knowledge"]["builtin"] == first["knowledge"]["count"] == self.guide_count
              and not first["metrics"]["kpis"] and not first["agenda"]["week"] and not first["agenda"]["todos"]
              and not first["pending_drafts"] and not first["intel"]["recent"], "首次安装数据不干净或未初始化指南")
        check(fetch(self.port, "/api/knowledge?id=guide-start")["documents"][0]["content"], "首页指南不可阅读")
        check(not self.call("brief", "--kind", "morning")["data_ready"], "空白晨报不应显示已有报表")
        event = self.call("schedule", "add", "--date", "明天", "--time", "09:00", "--end", "10:00",
                          "--title", "商会验收例会")["item"]
        todo = self.call("todo", "add", "--title", "核对验收材料", "--priority", "high", "--due", "明天")["item"]
        check(self.call("schedule", "list", "--id", event["id"])["schedule"] == [event]
              and self.call("todo", "list", "--id", todo["id"])["todos"] == [todo], "无法按编号查阅日程或待办")
        done = self.call("todo", "add", "--title", "已办验收材料")["item"]
        self.call("todo", "done", done["id"])
        evening = self.call("brief", "--kind", "evening")["agenda"]
        check([r["id"] for r in evening["completed_todos_today"]] == [done["id"]]
              and [r["id"] for r in evening["schedule"]] == [event["id"]], "晚间回顾遗漏已办事项或明日日程")
        self.call("intel", "add", "--kind", "industry", "--title", "验收公告", "--source", "虚构资料", "--sector", "mining")
        self.call("intel", "quote", "--name", "验收行情", "--value", "110", "--unit", "元", "--source", "虚构来源",
                  "--asof", first["agenda"]["date"])
        check(self.call("chamber", "weekly")["upcoming_events"][0]["title"] == "商会验收例会", "商会周报没有日程")
        doc = self.home / "验收 纪要.txt"
        doc.write_text("蓝鲸项目负责人为小明。", encoding="utf-8")
        args = ("knowledge", "add", "--title", "项目代号", "--source", "虚构纪要", "--file", str(doc))
        check(self.call(*args, "--preview")["preview"] and self.call("knowledge")["count"] == self.guide_count,
              "资料预览不应保存")
        self.doc_id = self.call(*args)["id"]
        check(self.call(*args)["duplicate"], "重复资料未去重")
        direct = self.call("knowledge", "list", "--id", self.doc_id)
        check(direct["count"] == 1 and direct["documents"][0]["content"] == "蓝鲸项目负责人为小明。", "按编号查阅未得到原文")
        self.call("knowledge", "list", "--id", "", ok=False)
        search = fetch(self.port, "/api/knowledge?" + urllib.parse.urlencode({"q": "蓝鲸"}))
        check(search["count"] == 1 and search["documents"][0]["id"] == self.doc_id and "小明" not in str(search),
              "资料检索失败或泄露了正文")
        report = self.home / "验收 报表.csv"
        rows = "指标,数值,单位,期间,口径,来源\n回款,0,万元,2026-11,到账,验收台账\n回款,85.5,万元,2026-12,到账,验收台账\n"
        report.write_text(rows, encoding="utf-8-sig")
        args = ("metrics", "import", "--file", str(report))
        preview = self.call(*args)
        check(preview["added"] == 2 and self.call("metrics")["empty"], "报表预览错误")
        self.call(*args, "--apply", "--digest", preview["digest"])
        report.write_text(rows.replace("85.5", "91.5"), encoding="utf-8")
        self.call(*args, "--apply", "--replace", "--digest", preview["digest"], ok=False)
        check("85.5万元" in self.call("ask", "--question", "回款是多少")["answer"], "过期预览意外覆盖原值")
        draft = self.call("draft", "create", "--target", "验收对象", "--text", "虚构草稿正文")["draft"]
        check(fetch(self.port, "/api/drafts")["drafts"][0]["id"] == draft["id"], "草稿未同步到看板")
        confirmed = self.call("draft", "confirm", draft["id"])
        check(confirmed["draft"]["status"] == "confirmed" and "未发送" in confirmed["message"], "确认草稿未注明仅定稿")
        self.call("draft", "reject", draft["id"], ok=False)
        check(self.call("draft", "list", "--draft-id", draft["id"])["drafts"] == [confirmed["draft"]],
              "无法按编号核对已定稿的完整文稿")
        logs = fetch(self.port, "/api/audit")["audit"]
        actions = [item["action"] for item in logs]
        check(all(actions.count(name) == 1 for name in ("新增公司资料", "录入情报", "新增行情", "导入经营报表", "确认草稿")),
              "预览、重复操作或真实写入产生的操作记录有误")
        check(not any(s in str(logs) for s in ("虚构草稿正文", "小明", "验收行情", "验收公告")), "操作记录含敏感原文")
        self.verify_records()

    def verify_records(self):
        check(self.call("knowledge")["count"] == self.guide_count + 1
              and "小明" in self.call("ask", "--question", "蓝鲸项目负责人是谁？")["answer"], "知识库丢失或重复")
        check("0万元" in self.call("ask", "--question", "2026-11回款")["answer"], "历史问数错误")
        overview = fetch(self.port, "/api/overview")
        check(overview["metrics"]["kpis"][0]["spark"] == [0, 85.5]
              and overview["agenda"]["week"][0]["title"] == "商会验收例会"
              and overview["agenda"]["todos_open"] == 1 and overview["intel"]["recent"][0]["title"] == "验收公告"
              and not overview["pending_drafts"] and self.call("draft", "list", "--status", "confirmed")["drafts"][0]["text"] == "虚构草稿正文",
              "日程、情报、报表或草稿发生意外变化")

    def stop(self):
        # 只移除当前临时用户目录中的控制文件，绝不向未知进程发送信号。
        if self.control.exists():
            port = read_json(self.control)["port"]
            self.control.unlink(missing_ok=True)
            wait_stopped(port)

    def uninstall(self):
        port = self.port if self.control.exists() else None
        self.manager("uninstall")
        if port:
            wait_stopped(port)
        check(not self.control.exists() and not self.cli.exists() and not self.desktop.exists()
              and not (self.root / "current").is_symlink() and not self.plugin.exists(), "卸载后有入口或服务残留")
        self.verify_external(False)
        check(all(not (self.wb / "skills" / name).exists() for name in SKILLS), "卸载后有技能残留")
        check(any(d["id"] == self.doc_id for d in read_json(self.data / "knowledge.json")["documents"]), "卸载删除了客户资料")

    def check_lifecycle(self):
        with socket.socket() as occupied:
            occupied.bind(("127.0.0.1", 0))
            occupied.listen(3)
            blocked = occupied.getsockname()[1]
            result = self.manager("install", "--port", str(blocked))
            check(result["port"] != blocked, "占用中的端口没有被避开")
            self.verify_install(result)
            print("初装通过，已避让占用端口并核实九项技能、十一位专家的文件及注册记录。", flush=True)
            # 模拟收到的安装包在解压后不完整。应在变更已安装程序前终止。
            page = self.source / "web/index.html"
            existing = page.read_bytes()
            current = (self.root / "current").resolve()
            try:
                page.write_bytes(b"")
                self.manager("install", "--port", str(blocked), ok=False)
                check((self.root / "current").resolve() == current, "损坏的安装包替换了正常版本")
                self.verify_service(self.manager("doctor"))
            finally:
                page.write_bytes(existing)
            self.exercise()
            print("已验证知识导入、报表预览、按期问数、草稿确认、日程、待办、商会与情报。", flush=True)
            self.verify_install(self.manager("install", "--port", str(blocked)))
            self.verify_records()
            before = self.verify_service(self.manager("doctor"))
            check(before == self.verify_service(self.manager("open")), "重复打开时不应重启正常服务")
            self.stop()
            moved = self.source.with_name("已移走的安装目录")
            self.source.rename(moved)
            try:
                current = self.verify_service(self.manager("open", entry=self.desktop))
                check(current != before, "桌面入口没有发起新实例")
                self.verify_service(self.manager("doctor", entry=self.root / "诊断老板工作台.command"))
                self.verify_records()
            finally:
                moved.rename(self.source)
            self.uninstall()
            print("重复安装、移走原包后从桌面重开、诊断和卸载保留资料均通过。", flush=True)
            self.manager("install", "--no-start", "--port", str(blocked))
            check(not self.control.exists(), "已禁用立即启动，仍启动了服务")
            self.manager("doctor", ok=False)
            self.verify_service(self.manager("open"))
            self.verify_records()
            self.uninstall()
            check(occupied.getsockname()[1] == blocked, "原有端口被意外修改")
        self.check_failures()

    def check_failures(self):
        path = self.data / "knowledge.json"
        saved = path.read_bytes()
        invalid = b'{"documents":'
        path.write_bytes(invalid)
        try:
            self.manager("install", "--no-start", ok=False)
            check(path.read_bytes() == invalid, "安装覆盖了损坏的文件")
        finally:
            path.write_bytes(saved)
        other = self.wb / "skills/boss-schedule/SKILL.md"
        other.parent.mkdir(parents=True, exist_ok=True)
        sentinel = "同名第三方文件".encode()
        for f in (self.desktop, other):
            f.write_bytes(sentinel)
        result = self.manager("install", "--no-start")
        check(result.get("workbuddy_status") == "partial" and result.get("warnings")
              and set(result["skills"]) == SKILLS - {"boss-schedule"}, "未正确报告同名技能冲突")
        check(all(f.read_bytes() == sentinel for f in (self.desktop, other)), "安装覆盖了第三方同名文件")
        self.manager("uninstall")
        check(all(f.read_bytes() == sentinel for f in (self.desktop, other)), "卸载移除了第三方同名文件")
        self.verify_external(False)
        check(path.read_bytes() == saved, "失败恢复后资料发生意外变化")
        print("已验证卸载后重新安装、延迟启动、损坏资料保护与第三方同名文件保留。", flush=True)
        # 所有技能重名时，仍应能在首次对话中直接执行随包说明里的查询。
        existing = [self.wb / "skills" / name / "SKILL.md" for name in SKILLS]
        for f in existing:
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(sentinel)
        result = self.manager("install")
        check(result.get("workbuddy_status") == "cli_only" and result.get("started") and result["warnings"]
              and not result["skills"] and not result["expert"], "全部技能冲突时未改用本机命令或错误报告配置成功")
        self.verify_service(result)
        self.verify_external(False)
        team = fetch(self.port, "/api/team")
        check(not team["installed"] and not any(s["installed"] for s in team["skills"]), "看板将同名文件误报为已安装")
        check(self.call("knowledge", "list", "--category", "使用指南")["count"] == self.guide_count
              and self.call("brief", "--kind", "morning")["kind"] == "morning", "技能冲突时首次查询未通过")
        self.verify_records()
        check(self.manager("doctor")["workbuddy_status"] == "cli_only", "诊断遗漏本机命令运行状态")
        self.manager("uninstall")
        wait_stopped(self.port)
        self.verify_external(False)
        check(path.read_bytes() == saved and all(f.read_bytes() == sentinel for f in [self.desktop, *existing]),
              "全部技能冲突时安装或卸载改写了客户文件")
        print("已验证全部技能同名时仍能读取指南、生成晨报、打开看板并保留原配置。", flush=True)


def main():
    parser = argparse.ArgumentParser(description="在隔离的用户目录内验收受信任的工作台安装包")
    parser.add_argument("archive", type=Path, help="本项目生成的压缩包")
    parser.add_argument("--test-python", help="仅 Linux 测试时，指定现有解释器的绝对路径")
    parser.add_argument("--system-copy", type=Path, help="额外核对由苹果系统解压得到的文件夹")
    args = parser.parse_args()
    if sys.platform == "darwin":
        if args.test_python:
            parser.error("苹果电脑请使用安装包自带的运行环境")
    elif not (sys.platform.startswith("linux") and args.test_python and Path(args.test_python).is_absolute()
              and os.access(args.test_python, os.X_OK)):
        parser.error("请在苹果电脑上执行。Linux 验收须指定 --test-python /usr/bin/python3")
    tmp = ROOT / ".local-check"
    tmp.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=tmp, prefix="验收 测试 ") as folder:
        base = Path(folder).resolve()
        source = extract(args.archive, base / "解压 目录")
        build = check_package(source)
        if args.system_copy:
            check_system_copy(source, args.system_copy)
            print("系统解压的文件、隐藏目录和脚本执行权限核对通过。", flush=True)
        mode = "跨平台流程模拟" if args.test_python else "苹果电脑原生验收"
        print(f"{mode}，处理器 {platform.machine()}，构建 {build}。已核实两种运行环境的校验值。", flush=True)
        test = Acceptance(source, base / "临时 用户", build, args.test_python)
        try:
            test.check_lifecycle()
        finally:
            test.stop()
    print("验收脚本通过。工作助手真实会话、登录启动项、系统授权与浏览器交互需另外验证。")


if __name__ == "__main__":
    main()
