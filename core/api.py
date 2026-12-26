"""只读本机看板。对外内容、经营资料与日程均由工作助手通过本机命令维护。"""
from __future__ import annotations

import json
import os
import datetime as dt
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from . import BUNDLE, DATA, WEB, LOCAL_ONLY, __version__, store

if not LOCAL_ONLY:
    from . import legacy_api

PORT = 8000
STARTED_AT = time.time()
WEB_DESKTOP = WEB / "desktop"
WEB_SHARED = WEB_DESKTOP if WEB_DESKTOP.is_dir() else WEB
WEB_FILES = {name: WEB / name for name in ("index.html", "app.js", "styles.css")}
WEB_FILES.update({name: WEB_SHARED / name for name in (
    "earth.js", "globe.js", "mark.svg", "atmosphere.js", "instruments.js", "trends.css", "trends.js",
    "advisors.png", "cockpit.js", "cockpit.css", "frames.css", "messages.css", "results.css", "photons.png",
)})
WEB_DETAILS = {f"details.{ext}": WEB_SHARED / (source if WEB_SHARED == WEB_DESKTOP else f"details.{ext}")
               for ext, source in (("html", "index.html"), ("js", "app.js"), ("css", "styles.css"))}
WEB_TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
             ".js": "application/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png"}


def _pending(state: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {"id": d["id"], "target": d.get("target", ""), "first_line": str(d.get("text", ""))[:80],
         "source": d.get("source", ""), "created_at": d.get("created_at", "")}
        for d in state.get("drafts", []) if d.get("status") == "pending"
    ]


def _open_proactive(state: dict[str, Any]) -> list[dict[str, Any]]:
    keep = ("id", "conversation", "sender", "channel", "content", "priority", "category",
            "reason", "judgment", "suggested_reply", "created_at")
    items = [p for p in state.get("proactive", []) if p.get("status") == "open"]
    items.sort(key=lambda p: (p.get("priority") != "urgent", -float(p.get("_ts") or 0)))
    return [{k: p.get(k, "") for k in keep} for p in items[:20]]


def _snapshot() -> dict[str, Any]:
    state = store.load_state()
    return {
        "health": "ok",
        "version": __version__,
        "brand": store.load_config().get("brand", {}),
        "metrics": state.get("metrics", {}),
        "data_sources": [{k: s.get(k) for k in ("id", "name", "kind", "created_at")} for s in state.get("data_sources", [])],
        "audit": list(reversed(state.get("audit", [])))[:20],
        "proactive": _open_proactive(state),
        "pending_drafts": _pending(state),
    }


@store.transaction()
def _overview() -> dict[str, Any]:
    """在同一把锁内读取各模块，避免导入过程中同屏数字不一致。"""
    from .cli import _snapshot_brief

    state = store.load_state()
    cfg = store.load_config()
    docs = store.load_knowledge().get("documents", [])
    cats: dict[str, int] = {}
    for d in docs:
        c = str(d.get("category") or "其它")
        cats[c] = cats.get(c, 0) + 1
    sources = [{k: s.get(k, "") for k in ("name", "kind", "notes", "fields", "created_at")}
               for s in state.get("data_sources", [])]
    return {
        "version": __version__,
        "now": time.time(),
        # 本机时区偏移（分钟）：日程按本机时间记录，大屏的时钟与“现在”指针都以它为准
        "tz_offset_min": int(dt.datetime.now().astimezone().utcoffset().total_seconds() // 60),
        "local_only": LOCAL_ONLY,
        "started_at": STARTED_AT,
        "brand": cfg.get("brand", {}),
        "metrics": state.get("metrics", {}),
        "data_sources": sources,
        "knowledge": {"count": len(docs), "categories": cats, "builtin": sum(bool(d.get("builtin")) for d in docs),
                      "recent": [{k: d.get(k, "") for k in ("id", "title", "category", "builtin", "source", "updated_at")}
                                 for d in reversed(docs[-8:])]},
        "pending_drafts": _pending(state),
        "proactive": _open_proactive(state),
        "audit": list(reversed(state.get("audit", [])))[:30],
        "brief": _snapshot_brief(),
        "agenda": _agenda(),
        "intel": _intel(),
        **(_local_stats(state) if LOCAL_ONLY else legacy_api.overview(state, len(docs))),
    }


def _local_stats(state: dict) -> dict:
    drafts = state.get("drafts", [])
    return {
        "draft_counts": {key: sum(d.get("status") == key for d in drafts)
                         for key in ("pending", "confirmed", "rejected")},
        "audit_count": len(state.get("audit", [])),
    }


def _intel(*, full: bool = False) -> dict[str, Any]:
    from . import intel
    try:
        return intel.snapshot(full=full)
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}"}


EXPERT_DIR = BUNDLE / "workbuddy" / "experts" / "chairman-office"
SKILLS_DIR = BUNDLE / "workbuddy" / "skills"


def _installed_team(wb):
    """复用随包安装器的只读比对，排除同名技能、已修改的模板和失效登记。"""
    import importlib.util
    path = BUNDLE / "installer/integration.py" if (BUNDLE / "installer/integration.py").is_file() else BUNDLE / "integration.py"
    if not path.is_file():
        return {}
    spec = importlib.util.spec_from_file_location("_station_integration", path)
    companion = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(companion)
    return companion.verify(BUNDLE, wb, DATA.parent / "工作台")


def _team() -> dict[str, Any]:
    """专家团队名单与技能安装情况：只读本机文件（仓库里的 plugin.json + ~/.workbuddy 下是否已装），不联网。"""
    from pathlib import Path
    src = EXPERT_DIR / ".codebuddy-plugin" / "plugin.json"
    wb = Path(os.environ.get("WORKBUDDY_CONFIG_DIR") or Path.home() / ".workbuddy").expanduser()
    inst = wb / "plugins" / "marketplaces" / "my-experts" / "plugins" / "chairman-office" / ".codebuddy-plugin" / "plugin.json"
    skill_names = sorted(p.name for p in SKILLS_DIR.iterdir() if (p / "SKILL.md").is_file()) if SKILLS_DIR.is_dir() else []
    out: dict[str, Any] = {"members": [], "skills": [], "installed": False}
    try:
        d = json.loads(src.read_text("utf-8"))
        zh = lambda v: (v or {}).get("zh") or (v or {}).get("en") or ""  # noqa: E731
        out.update({"team": zh(d.get("displayName")), "version": d.get("version", ""),
                    "members": [{"id": m["id"], "name": zh(m.get("displayName")), "title": zh(m.get("profession")),
                                 "role": m.get("role", "member"),
                                 "avatar": f"/team/{m['id']}.png" if (EXPERT_DIR / "avatars" / f"{m['id']}.png").is_file() else ""}
                                for m in d.get("members", [])]})
    except Exception as e:
        out["error"] = f"{type(e).__name__}: {e}"
    if LOCAL_ONLY:
        out["preview"] = os.environ.get("BOSS_STATION_PREVIEW") == "1"
        try:
            checked = _installed_team(wb)
        except (OSError, ValueError, ImportError, KeyError, TypeError, AttributeError):
            checked = {}
        if checked.get("expert") and out["members"]:
            out.update(installed=True, installed_version=out["version"])
        verified = set(checked.get("skills", []))
        out["skills"] = [{"name": n, "installed": n in verified} for n in skill_names]
        return out
    try:
        if inst.is_file():
            installed = json.loads(inst.read_text("utf-8-sig"))
            out["installed_version"] = installed.get("version", "")
            out["installed"] = (installed.get("name") == "chairman-office" and
                                all((inst.parents[1] / "agents" / (m["id"] + ".md")).is_file() for m in out["members"]))
    except Exception:
        pass
    out["skills"] = [{"name": n, "installed": (wb / "skills" / n / "SKILL.md").is_file()} for n in skill_names]
    return out


def _agenda() -> dict[str, Any]:
    from . import agenda
    try:
        return agenda.snapshot()
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}"}


class Handler(BaseHTTPRequestHandler):
    server_version = f"BossWorkbench/{__version__}"

    def log_message(self, fmt: str, *args: Any) -> None:
        pass  # 静默，日志由 main.py 统一写

    def _send(self, status: int, obj: Any, *, ctype: str = "application/json; charset=utf-8") -> None:
        body = obj if isinstance(obj, bytes) else json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def _file(self, name: str) -> None:
        # 源码目录与发行包都使用同一组公开根路径。
        name = name.removeprefix("/") or "index.html"
        path = WEB_FILES.get(name)
        if path is None and LOCAL_ONLY:
            path = WEB_DETAILS.get(name)
        if path is None or not path.is_file() or path.resolve() != path:
            self._send(404, {"error": "not found"})
            return
        self._send(200, path.read_bytes(), ctype=WEB_TYPES[path.suffix])

    def _avatar(self, name: str) -> None:
        # 只给专家头像：/team/<id>.png，id 只允许小写字母、数字、连字符
        import re
        if not re.fullmatch(r"[a-z0-9-]{1,60}\.png", name):
            self._send(404, {"error": "not found"})
            return
        p = EXPERT_DIR / "avatars" / name
        if not p.is_file():
            self._send(404, {"error": "not found"})
            return
        self._send(200, p.read_bytes(), ctype="image/png")

    def do_GET(self) -> None:
        port = self.server.server_port
        host = self.headers.get("Host", "").lower()
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if port == 80:
            hosts.update({"127.0.0.1", "localhost"})
        if host not in hosts or self.headers.get("Sec-Fetch-Site") == "cross-site" and self.path.startswith("/api/"):
            self._send(403, {"error": "仅允许本机访问"})
            return
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        q = urllib.parse.parse_qs(parsed.query)
        try:
            if path == "/health":
                self._send(200, {"app": "boss-station", "status": "ok", "version": __version__,
                                 "instance": os.environ.get("BOSS_STATION_INSTANCE", ""),
                                 "build": os.environ.get("BOSS_STATION_BUILD", ""), "local_only": LOCAL_ONLY,
                                 "uptime_sec": int(time.time() - STARTED_AT)})
            elif path == "/api/overview":
                self._send(200, _overview())
            elif path == "/api/snapshot":
                self._send(200, _snapshot())
            elif path == "/api/metrics":
                self._send(200, store.load_state().get("metrics", {}))
            elif LOCAL_ONLY and path == "/api/feed":
                from .cli import _feed_items
                self._send(200, {"items": _feed_items()})
            elif path == "/api/audit":
                self._send(200, {"audit": list(reversed(store.load_state().get("audit", [])))})
            elif path == "/api/proactive":
                self._send(200, {"proactive": _open_proactive(store.load_state())})
            elif path == "/api/drafts":
                drafts = store.load_state().get("drafts", [])
                if q.get("status", [""])[0] == "all":
                    self._send(200, {"drafts": [
                        {**{k: d.get(k, "") for k in ("id", "target", "source", "status", "created_at", "decided_at")},
                         "first_line": str(d.get("text", ""))[:80]} for d in reversed(drafts)]})
                else:
                    self._send(200, {"drafts": _pending({"drafts": drafts})})
            elif path == "/api/knowledge":
                from .library import find_documents
                docs = find_documents(q.get("q", [""])[0], q.get("category", [""])[0])
                ident = q.get("id", [""])[0]
                if ident:
                    docs = [d for d in docs if d.get("id") == ident]
                keys = ("id", "title", "category", "source", "builtin", "created_at", "updated_at")
                try:
                    start = max(0, int(q.get("offset", [0])[0]))
                    size = min(50, max(1, int(q.get("limit", [50])[0])))
                except (TypeError, ValueError):
                    self._send(400, {"error": "分页参数格式不正确"})
                    return
                page = docs[start:start + size]
                items = [{k: d.get(k, "") for k in keys} for d in page]
                for item, doc in zip(items, page):
                    if doc.get("builtin"):
                        item["content"] = doc.get("content", "")
                self._send(200, {"count": len(docs), "documents": items, "offset": start})
            elif path == "/api/agenda":
                from . import agenda
                try:
                    selected = dt.date.fromisoformat(q["date"][0]) if "date" in q else agenda.today()
                    start = dt.date.fromisoformat(q["start"][0]) if "start" in q else selected
                    if not 0 <= (selected - start).days < 7 or start > dt.date.max - dt.timedelta(days=7):
                        raise ValueError
                    if selected > dt.date.max - dt.timedelta(days=2):
                        raise ValueError
                except ValueError:
                    self._send(400, {"error": "请选择有效的日期和七天范围"})
                    return
                self._send(200, agenda.snapshot(selected, week_start=start, full=True))
            elif path == "/api/intel":
                self._send(200, _intel(full=True))
            elif path == "/api/team":
                self._send(200, _team())
            elif path.startswith("/team/"):
                self._avatar(path[len("/team/"):])
            elif path == "/api/brief":
                from .cli import _snapshot_brief
                self._send(200, _snapshot_brief())
            elif not LOCAL_ONLY and legacy_api.handle(self, path, q):
                return
            elif path.startswith("/api/"):
                self._send(404, {"error": "unknown api"})
            else:
                self._file(path)
        except Exception as e:
            self._send(500, {"error": f"{type(e).__name__}: {e}"})

    def do_POST(self) -> None:
        self._send(405, {"error": "看板只读，请在工作助手中处理"})

    do_PUT = do_POST
    do_DELETE = do_POST
    do_PATCH = do_POST


def serve_forever(port: int | None = None) -> None:
    p = int(port or store.load_config().get("port") or PORT)
    httpd = ThreadingHTTPServer(("127.0.0.1", p), Handler)
    httpd.daemon_threads = True
    httpd.serve_forever()
