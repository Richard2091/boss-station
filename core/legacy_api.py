"""旧版工作台可选的数据通道与运行统计。客户安装包不包含此模块。"""
from __future__ import annotations

import json
import time
from typing import Any
from . import LOCAL_ONLY, store, triage
from .config import settings

MSG_KINDS = {"message.received", "message.sent", "monitor.started", "monitor.stopped", "monitor.key_invalid"}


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

def overview(state, count):
    return {
        "wechat": _wechat_summary(), "hooks": _hooks_count(),
        "funnel": dict(triage.SESSION_FUNNEL), "funnel_total": state.get("funnel", {}),
        "value": _value(state, count),
    }


def handle(self, path, q):
    if path == "/api/wechat/status":
        from .wx.monitor import WECHAT_MONITOR
        st = WECHAT_MONITOR.status()
        self._send(200, {**st, "running": bool(st.get("running"))})
    elif path == "/api/wechat/events":
        self._send(200, _events(q))
    elif path in ("/api/wechat/chats", "/api/wechat/messages", "/api/wechat/search"):
        _wechat_query(self, path, q)
    else:
        return False
    return True
