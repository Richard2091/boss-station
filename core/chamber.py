"""汇总本机日程、待办和待确认草稿中的商会事务。"""
from __future__ import annotations

import datetime as dt
from typing import Any

from . import store

CHAT_KEYWORDS = ["商会", "侨团", "侨社", "侨联", "会员", "理事", "同乡会", "宗亲", "校友会", "华社",
                 "Perhimpunan", "Perkumpulan", "Chamber", "PSMTI", "INTI"]
EVENT_WORDS = ["商会", "侨", "会员", "理事", "晚宴", "年会", "联欢", "致辞", "讲话", "使馆", "领事", "大使",
               "慈善", "捐赠", "颁奖", "剪彩", "考察团", "春节", "中秋", "Imlek"]

def _hit(text: str, words: list[str]) -> bool:
    t = (text or "").lower()
    return any(w.lower() in t for w in words)


def keywords() -> list[str]:
    cfg = (store.load_config().get("chamber") or {})
    kw = [str(x).strip() for x in (cfg.get("chat_keywords") or []) if str(x).strip()]
    return kw or CHAT_KEYWORDS


@store.transaction()
def set_keywords(words: list[str]) -> dict[str, Any]:
    words = [w for w in dict.fromkeys(x.strip() for x in words) if w]
    if not words:
        raise SystemExit("关键词不能为空；想恢复默认用 --reset")
    cfg = store.load_config()
    cfg.setdefault("chamber", {})["chat_keywords"] = words
    store.save_config(cfg)
    store.append_audit("调整商会关键词", "、".join(words)[:80])
    return {"ok": True, "chat_keywords": words}


@store.transaction()
def reset_keywords() -> dict[str, Any]:
    cfg = store.load_config()
    (cfg.get("chamber") or {}).pop("chat_keywords", None)
    store.save_config(cfg)
    store.append_audit("调整商会关键词", "恢复默认")
    return {"ok": True, "chat_keywords": CHAT_KEYWORDS}


def local_part(days_ahead: int = 14) -> dict[str, Any]:
    from . import agenda
    kws = keywords() + EVENT_WORDS
    text = lambda it: " ".join(str(it.get(k, "")) for k in ("title", "place", "people", "note", "source"))
    today = agenda.today()
    upcoming = [x for x in agenda.schedule_between(today, days_ahead) if _hit(text(x), kws)]
    past_cut = today - dt.timedelta(days=7)
    past = [x for x in agenda.schedule_between(past_cut, 7, include_closed=True) if _hit(text(x), kws)
            and x.get("status") != "cancelled"]
    todos = [x for x in agenda.open_todos() if _hit(text(x), kws)]
    drafts = [d for d in store.load_state().get("drafts", []) if d.get("status") == "pending"
              and _hit(f"{d.get('target', '')} {d.get('text', '')[:80]}", kws)]
    slim = lambda it: {k: it.get(k, "") for k in ("id", "date", "time", "title", "place", "people", "status")}
    return {
        "past_week_events": [slim(x) for x in past],
        "upcoming_events": [slim(x) for x in upcoming],
        "open_todos": [{k: x.get(k, "") for k in ("id", "title", "due", "priority", "overdue")} for x in todos],
        "pending_drafts": [{"id": d["id"], "target": d.get("target", ""), "first_line": d.get("text", "")[:40]} for d in drafts],
    }
