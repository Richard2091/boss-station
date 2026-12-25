"""只读本地 HTTP 接口（标准库 http.server，只监听 127.0.0.1）。

只读大屏取数：总览 / 指标 / 晨报数据 / 日程待办 / 情报 / 专家团队 / 审计 / 主动事项 / 微信状态、实时事件与查询 / 知识库。
不提供任何写接口：草稿的 create/confirm/reject 只能走 core/cli.py。
"""
from __future__ import annotations

import json
import os
import datetime as dt
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from . import ROOT, WEB, LOCAL_ONLY, __version__, store

if not LOCAL_ONLY:
    from .config import settings

PORT = 8000
STARTED_AT = time.time()
MSG_KINDS = {"message.received", "message.sent", "monitor.started", "monitor.stopped", "monitor.key_invalid"}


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


def _wechat_summary() -> dict[str, Any]:
    if LOCAL_ONLY:
        return {"running": False, "configured": False, "available": False}
    from .wx.monitor import WECHAT_MONITOR

    st = WECHAT_MONITOR.status()
    keep = ("running", "mode", "interval_ms", "started_at", "last_poll_at", "messages_total", "messages_self",
            "last_message_at", "last_lag_ms", "key_invalid", "key_invalid_reason", "event_seq", "hooks",
            "hooks_fired", "tracked_chats", "contacts", "last_sync_ms")
    out = {k: st.get(k) for k in keep}
    out["running"] = bool(st.get("running"))
    out["configured"] = bool(settings.wechat_db_storage)
    out["last_error"] = str(st.get("last_error") or "")[:120]
    return out


def _hook_names() -> dict[str, str]:
    from .wx.monitor import WECHAT_MONITOR

    eng = WECHAT_MONITOR.hooks
    return {str(h.get("id")): str(h.get("name") or h.get("id")) for h in (eng.hooks if eng else [])}


def _hooks_count() -> int:
    if LOCAL_ONLY:
        return 0
    from .wx.monitor import WECHAT_MONITOR

    if WECHAT_MONITOR.hooks:
        return sum(1 for h in WECHAT_MONITOR.hooks.hooks if h.get("enabled", True))
    try:
        data = json.loads(open(settings.wechat_hooks_file, encoding="utf-8-sig").read())
        return sum(1 for h in data.get("hooks", []) if h.get("enabled", True))
    except (OSError, ValueError):
        return 0


def _overview() -> dict[str, Any]:
    """大屏一次取全：所有数字都来自本机文件与监听进程，没有任何演示数据。"""
    from . import triage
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
        "wechat": _wechat_summary(),
        "hooks": _hooks_count(),
        "funnel": dict(triage.SESSION_FUNNEL),
        "funnel_total": state.get("funnel", {}),
        "pending_drafts": _pending(state),
        "proactive": _open_proactive(state),
        "audit": list(reversed(state.get("audit", [])))[:30],
        "brief": _snapshot_brief(),
        "agenda": _agenda(),
        "intel": _intel(),
        "value": _value(state, len(docs)),
    }


def _intel() -> dict[str, Any]:
    from . import intel
    try:
        return intel.snapshot()
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}"}


# 「为您做了什么」的估算口径（分钟/件），大屏上原样展示，老板可以自己判断
VALUE_RATES = {"seen": 0.05, "proactive": 3, "draft": 8, "schedule": 2, "todo": 2, "intel": 4, "brief": 15}


def _value(state: dict[str, Any], knowledge_docs: int) -> dict[str, Any]:
    """全部是本机真实计数；“约省下多少小时”是按 VALUE_RATES 口径的估算，口径一并返回。"""
    from . import agenda, intel, triage
    try:
        triage.flush_lifetime()
    except Exception:
        pass
    life = dict(triage.lifetime())
    legacy = state.get("funnel") or {}  # 旧版/迁移来的累计数：两边取大，避免同屏数字不一致
    for k in ("total_seen", "ignored_count", "archived_count", "proactive_count"):
        life[k] = max(int(life.get(k, 0) or 0), int(legacy.get(k, 0) or 0))
    drafts = state.get("drafts", [])
    audit = state.get("audit", [])
    try:
        ag = agenda.load()
    except Exception:
        ag = {"schedule": [], "todos": []}
    try:
        it = intel.load()
    except Exception:
        it = {"items": [], "quotes": {}}
    counts = {
        "seen": int(life.get("total_seen", 0)),
        "filtered": int(life.get("ignored_count", 0)) + int(life.get("archived_count", 0)),
        "proactive": int(life.get("proactive_count", 0)),
        "drafts": len(drafts),
        "drafts_confirmed": sum(1 for d in drafts if d.get("status") == "confirmed"),
        "drafts_rejected": sum(1 for d in drafts if d.get("status") == "rejected"),
        "schedule": len(ag.get("schedule", [])),
        "todos_done": sum(1 for t in ag.get("todos", []) if t.get("status") == "done"),
        "intel": len(it.get("items", [])),
        "quotes": len(it.get("quotes", {})),
        "audit": len(audit),
        "knowledge": knowledge_docs,
    }
    minutes = (counts["seen"] * VALUE_RATES["seen"] + counts["proactive"] * VALUE_RATES["proactive"]
               + counts["drafts"] * VALUE_RATES["draft"] + counts["schedule"] * VALUE_RATES["schedule"]
               + counts["todos_done"] * VALUE_RATES["todo"] + counts["intel"] * VALUE_RATES["intel"])
    since = str(life.get("since") or "")
    firsts = [x for x in [since] + [str(a.get("created_at", "")) for a in audit[:1]] if x]
    first = min(firsts) if firsts else ""
    days = 0
    if first:
        try:
            days = max(1, int((time.time() - time.mktime(time.strptime(first[:10], "%Y-%m-%d"))) // 86400) + 1)
        except ValueError:
            days = 0
    return {
        "counts": counts, "since": first, "days": days,
        "minutes_saved_est": round(minutes), "rates": VALUE_RATES,
        "rates_note": "估算口径：每条已读消息 3 秒、每件筛出要事 3 分钟、每份草稿 8 分钟、每场日程 2 分钟、"
                      "每件办结待办 2 分钟、每条情报 4 分钟；只按本机真实计数相乘，不含任何演示数据。",
    }


EXPERT_DIR = ROOT / "workbuddy" / "experts" / "chairman-office"
SKILLS_DIR = ROOT / "workbuddy" / "skills"
_TEAM_CACHE: dict[str, Any] = {"key": None, "val": None}


def _team() -> dict[str, Any]:
    """专家团队名单与技能安装情况：只读本机文件（仓库里的 plugin.json + ~/.workbuddy 下是否已装），不联网。"""
    from pathlib import Path
    src = EXPERT_DIR / ".codebuddy-plugin" / "plugin.json"
    wb = Path(os.environ.get("WORKBUDDY_CONFIG_DIR") or Path.home() / ".workbuddy").expanduser()
    inst = wb / "plugins" / "marketplaces" / "my-experts" / "plugins" / "chairman-office" / ".codebuddy-plugin" / "plugin.json"
    skill_names = sorted(p.name for p in SKILLS_DIR.iterdir() if (p / "SKILL.md").is_file()) if SKILLS_DIR.is_dir() else []
    key = (str(wb), *skill_names, *(f.stat().st_mtime_ns if f.exists() else 0 for f in
           [src, inst, *(wb / "skills" / n / "SKILL.md" for n in skill_names)]))
    if _TEAM_CACHE["key"] == key:
        return _TEAM_CACHE["val"]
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
    try:
        if inst.is_file():
            installed = json.loads(inst.read_text("utf-8-sig"))
            out["installed_version"] = installed.get("version", "")
            out["installed"] = (installed.get("name") == "chairman-office" and
                                all((inst.parents[1] / "agents" / (m["id"] + ".md")).is_file() for m in out["members"]))
    except Exception:
        pass
    out["skills"] = [{"name": n, "installed": (wb / "skills" / n / "SKILL.md").is_file()} for n in skill_names]
    _TEAM_CACHE.update(key=key, val=out)
    return out


def _agenda() -> dict[str, Any]:
    from . import agenda
    try:
        return agenda.snapshot()
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}"}


def _events(q: dict[str, list[str]]) -> dict[str, Any]:
    """微信实时事件（长轮询）：after=上次的 seq；首次 after=0 返回最近 30 条。消息正文只给本机浏览器。"""
    from .wx.events import EVENT_BUS

    g = lambda k, d="0": (q.get(k) or [d])[0]  # noqa: E731
    after = int(g("after") or 0)
    wait = max(0.0, min(25.0, float(g("wait") or 0)))
    limit = 60
    if after <= 0 or after > EVENT_BUS.seq:
        items = EVENT_BUS.recent(30, kinds=MSG_KINDS)
        next_seq = EVENT_BUS.seq
    else:
        items = EVENT_BUS.wait(after, wait, kinds=MSG_KINDS, limit=limit)
        # 一次没取完就只推进到已返回的最后一条，下次接着取，不跳号
        next_seq = items[-1]["seq"] if len(items) >= limit else EVENT_BUS.seq
    names = _hook_names()
    out = []
    for e in items:
        d = e.get("data") or {}
        ev = {"seq": e["seq"], "kind": e["kind"], "at": e["at"]}
        if e["kind"].startswith("message."):
            tri = d.get("triage") or {}
            ev.update({
                "chat": d.get("chat_name") or d.get("chat_id") or "",
                "sender": d.get("sender_name") or "",
                "is_group": bool(d.get("is_group")),
                "is_self": bool(d.get("is_self")),
                "text": str(d.get("text") or "")[:160],
                "verdict": tri.get("verdict") or "",
                "reason": tri.get("reason") or "",
                "hooks": [names.get(str(h), str(h)) for h in (d.get("hooks") or [])],
                "lag_ms": d.get("lag_ms"),
            })
        elif e["kind"] == "monitor.key_invalid":
            ev["reason"] = str(d.get("reason") or "")[:120]
        out.append(ev)
    return {"seq": next_seq, "events": out}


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
        # 只允许 web/ 下的白名单静态文件
        if name in ("", "/", "/index.html"):
            name = "index.html"
        name = name.lstrip("/")
        if "/" in name or ".." in name or "\\" in name or ":" in name:
            self._send(404, {"error": "not found"})
            return
        if not name.endswith((".html", ".css", ".js", ".svg", ".png", ".ico")):
            self._send(404, {"error": "not found"})
            return
        p = WEB / name
        if not p.is_file():
            self._send(404, {"error": "not found"})
            return
        ctype = {"html": "text/html; charset=utf-8", "css": "text/css; charset=utf-8",
                 "js": "application/javascript; charset=utf-8", "svg": "image/svg+xml",
                 "png": "image/png", "ico": "image/x-icon"}.get(name.rsplit(".", 1)[-1], "application/octet-stream")
        self._send(200, p.read_bytes(), ctype=ctype)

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
            elif path == "/api/audit":
                self._send(200, {"audit": list(reversed(store.load_state().get("audit", [])))})
            elif path == "/api/proactive":
                self._send(200, {"proactive": _open_proactive(store.load_state())})
            elif path == "/api/drafts":
                self._send(200, {"drafts": _pending(store.load_state())})
            elif path == "/api/knowledge":
                from .library import find_documents
                docs = find_documents(q.get("q", [""])[0], q.get("category", [""])[0])
                ident = q.get("id", [""])[0]
                if ident:
                    docs = [d for d in docs if d.get("id") == ident]
                keys = ("id", "title", "category", "source", "builtin", "created_at", "updated_at")
                items = [{k: d.get(k, "") for k in keys} for d in docs[:50]]
                for item, doc in zip(items, docs):
                    if doc.get("builtin"):
                        item["content"] = doc.get("content", "")
                self._send(200, {"count": len(docs), "documents": items})
            elif LOCAL_ONLY and path.startswith("/api/wechat/"):
                if "wait" in q:  # 旧版页面在用户刷新前仍会长轮询
                    time.sleep(3)
                self._send(200, {"events": [], "seq": 0, "available": False, "running": False})
            elif path == "/api/wechat/status":
                from .wx.monitor import WECHAT_MONITOR
                st = WECHAT_MONITOR.status()
                self._send(200, {**st, "running": bool(st.get("running"))})
            elif path == "/api/wechat/events":
                self._send(200, _events(q))
            elif path in ("/api/wechat/chats", "/api/wechat/messages", "/api/wechat/search"):
                self._wechat_query(path, q)
            elif path == "/api/agenda":
                self._send(200, _agenda())
            elif path == "/api/intel":
                self._send(200, _intel())
            elif path == "/api/team":
                self._send(200, _team())
            elif path.startswith("/team/"):
                self._avatar(path[len("/team/"):])
            elif path == "/api/brief":
                from .cli import _snapshot_brief
                self._send(200, _snapshot_brief())
            elif path.startswith("/api/"):
                self._send(404, {"error": "unknown api"})
            else:
                self._file(path)
        except Exception as e:
            self._send(500, {"error": f"{type(e).__name__}: {e}"})

    def _wechat_query(self, path: str, q: dict[str, list[str]]) -> None:
        from .wx.monitor import WECHAT_MONITOR
        reader = WECHAT_MONITOR.running and WECHAT_MONITOR.reader
        if not reader:
            self._send(409, {"error": "微信实时读取未启动"})
            return
        g = lambda k, d=None: (q.get(k) or [d])[0]  # noqa: E731
        if path.endswith("chats"):
            self._send(200, {"chats": reader.list_chats(limit=int(g("limit", 30)), keyword=g("keyword"))})
        elif path.endswith("messages"):
            self._send(200, reader.get_messages(g("chat", ""), limit=int(g("limit", 30))))
        else:
            self._send(200, {"hits": reader.search(g("q", ""), chat=g("chat"), days=int(g("days", 7)), limit=int(g("limit", 50)))})

    def do_POST(self) -> None:
        self._send(405, {"error": "只读接口：写入请用 core/cli.py（草稿闸门）"})

    do_PUT = do_POST
    do_DELETE = do_POST
    do_PATCH = do_POST


def serve_forever(port: int | None = None) -> None:
    p = int(port or store.load_config().get("port") or PORT)
    httpd = ThreadingHTTPServer(("127.0.0.1", p), Handler)
    httpd.daemon_threads = True
    httpd.serve_forever()
