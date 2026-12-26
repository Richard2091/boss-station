"""工作助手命令接口。每次调用输出一份 JSON，只在明确要求时写入本机数据。"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

# 支持直接执行：python core/cli.py（技能与安装器都这么调用）
if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    __package__ = "core"

from . import LOCAL_ONLY
from . import store


# 设置 UTF-8 输出（Windows 控制台）
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass


def out(obj: Any) -> None:
    print(json.dumps(obj, ensure_ascii=False, indent=2, default=str, allow_nan=False))
    if isinstance(obj, dict) and obj.get("ok") is False:
        raise SystemExit(1)


def _record_id(positional: str | None, option: str | None) -> str | None:
    """空编号或冲突的编号不能退化为查询整个列表或误处理别的记录。"""
    values = {v.strip() for v in (positional, option) if v is not None}
    if "" in values:
        raise SystemExit("记录编号不能为空")
    if len(values) > 1:
        raise SystemExit("两处记录编号不一致，请核对后重试")
    return next(iter(values), None)


# ---------------------------------------------------------------- 本机信息流
def _feed_records(state: dict[str, Any]) -> list[dict[str, Any]]:
    records = state.setdefault("feed", [])
    if not isinstance(records, list) or any(not isinstance(item, dict) for item in records):
        raise ValueError("消息摘要格式有误，已保留原文件")
    return records


def _feed_items() -> list[dict[str, str]]:
    fields = ("id", "source", "title", "summary", "priority", "created_at")
    records = _feed_records(store.load_state())
    # 同一秒内收录的多条摘要也按写入顺序倒排。
    items = [{key: item[key] for key in fields} for item in reversed(records)
             if item.get("status") == "active"]
    return sorted(items, key=lambda item: item["created_at"], reverse=True)


@store.transaction()
def cmd_feed(a: argparse.Namespace) -> None:
    if a.action == "list":
        out({"items": _feed_items()})
        return
    state = store.load_state()
    records = _feed_records(state)
    if a.action == "add":
        source, title, summary = a.source.strip(), a.title.strip(), a.summary.strip()
        if not source or not title or not summary:
            raise SystemExit("来源、标题和摘要均不能为空")
        item = {"id": store.next_id(records, "f"), "source": source, "title": title,
                "summary": summary, "priority": a.priority, "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                "status": "active"}
        records.append(item)
        store.append_audit("收录消息摘要", item["id"], state=state)
        out({"ok": True, "item": item})
        return
    record_id = _record_id(None, a.id)
    item = next((row for row in records if row.get("id") == record_id), None)
    if not item or item.get("status") != "active":
        raise SystemExit("未找到该编号的在用消息摘要")
    item["status"] = "archived"
    store.append_audit("归档消息摘要", record_id, state=state)
    out({"ok": True, "id": record_id})


# ---------------------------------------------------------------- 草稿闸门
@store.transaction()
def cmd_draft(a: argparse.Namespace) -> None:
    state = store.load_state()
    drafts = state.setdefault("drafts", [])
    action = a.action or "list"

    if action == "create":
        text = (a.text or "").strip()
        target = (a.target or "").strip()
        if not text or not target:
            raise SystemExit("draft create 需要 --text 和 --target")
        d = {
            "id": store.next_id(drafts, "d"),
            "text": text,
            "target": target,
            "source": a.source or "",
            "message_id": a.message_id or "",
            "status": "pending",
            "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            "decided_at": "",
        }
        drafts.append(d)
        store.append_audit("生成草稿", f"{d['id']} 待确认，未发送", state=state)
        out({"ok": True, "draft": d, "message": "已生成待确认草稿，未发送任何内容"})
        return

    did = _record_id(a.draft_id_pos, a.draft_id)
    if action in ("confirm", "reject"):
        if not did:
            raise SystemExit(f"draft {action} 需要草稿 id")
        d = next((x for x in drafts if str(x.get("id")) == str(did)), None)
        if not d:
            out({"ok": False, "message": "草稿不存在"})
            return
        if d.get("status") != "pending":
            out({"ok": False, "message": f"草稿已处理（{d['status']}）"})
            return
        d["status"] = "confirmed" if action == "confirm" else "rejected"
        d["decided_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        if action == "confirm":
            store.append_audit("确认草稿", f"{did} 已定稿，未发送", state=state)
            msg = "草稿已确认，尚未发送。请您本人发送定稿。"
        else:
            store.append_audit("放弃草稿", did, state=state)
            msg = "已放弃该草稿"
        out({"ok": True, "message": msg, "draft": d})
        return

    # list
    status = a.status or ("all" if did else "pending")
    rows = [d for d in drafts if (not did or d.get("id") == did)
            and (status == "all" or d.get("status") == status)]
    out({"drafts": list(reversed(rows))})


# ---------------------------------------------------------------- 业务数据
DATA_SETUP_HINT = "请将报表交给工作助手，核对指标、单位、统计期间、口径和来源后再导入。"


def _metrics_empty(metrics: dict[str, Any] | None) -> bool:
    m = metrics or {}
    return not (m.get("kpis") or m.get("trend") or m.get("regions"))


def cmd_metrics(_a: argparse.Namespace) -> None:
    if _a.action == "import":
        from .library import import_report
        out(import_report(_a))
        return
    state = store.load_state()
    metrics = dict(state.get("metrics") or {"kpis": [], "trend": {}, "regions": []})
    empty = _metrics_empty(metrics)
    metrics["empty"] = empty
    metrics["data_sources"] = state.get("data_sources", [])
    if empty:
        metrics["setup_required"] = True
        metrics["hint"] = DATA_SETUP_HINT
    out(metrics)


@store.transaction()
def cmd_ask(a: argparse.Namespace) -> None:
    q = a.question or ""
    cfg = store.load_config()
    assistant = cfg.get("assistant", {}) or {}
    for rule in assistant.get("rules", []):
        if any(k in q for k in rule.get("match", [])):
            out({"answer": rule.get("answer", ""), "sources": rule.get("sources", [])})
            return
    state = store.load_state()
    from .library import answer
    match = answer(q, state)
    if match:
        out(match)
        return
    if _metrics_empty(state.get("metrics")):
        out({
            "answer": DATA_SETUP_HINT,
            "sources": [],
            "needs_data_setup": True,
            "hint": "也可以提供本机资料的标题或正文关键词。",
        })
        return
    fb = assistant.get("fallback", {})
    out({"answer": fb.get("answer", "这个问题我还需要先确认数据来源。"), "sources": fb.get("sources", [])})


@store.transaction()
def cmd_source(a: argparse.Namespace) -> None:
    """登记/查看业务数据源（安装后业务数据为空，老板首次使用时在这里记住来源与口径）。"""
    state = store.load_state()
    sources = state.setdefault("data_sources", [])
    action = getattr(a, "action", None) or "list"
    if action == "list":
        out({"data_sources": sources})
        return
    if action == "add":
        if not (a.name or "").strip():
            raise SystemExit("source add 需要 --name")
        item = {
            "id": store.next_id(sources, "s"),
            "name": a.name.strip(),
            "kind": (a.kind or "other").strip(),
            "locator": (a.locator or "").strip(),
            "notes": (a.notes or "").strip(),
            "fields": [x.strip() for x in (a.fields or "").replace("，", ",").split(",") if x.strip()],
            "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        sources.append(item)
        store.append_audit("登记数据源", item["id"], state=state)
        out({"ok": True, "source": item})
        return
    if action == "remove":
        sid = a.source_id
        if not sid:
            raise SystemExit("source remove 需要 --source-id")
        left = [x for x in sources if x.get("id") != sid]
        if len(left) == len(sources):
            out({"ok": False, "error": f"数据源不存在：{sid}"})
            return
        state["data_sources"] = left
        store.append_audit("移除数据源", sid, state=state)
        out({"ok": True, "removed": sid})
        return
    raise SystemExit(f"未知 source 动作：{action}")


def cmd_knowledge(a: argparse.Namespace) -> None:
    from .library import knowledge
    out(knowledge(a))


def cmd_audit(_a: argparse.Namespace) -> None:
    out({"audit": list(reversed(store.load_state().get("audit", [])))[:max(1, _a.limit)]})


@store.transaction()
def cmd_proactive(a: argparse.Namespace) -> None:
    state = store.load_state()
    items = state.get("proactive", [])
    if a.handle_id:
        target = next((x for x in items if str(x.get("id")) == str(a.handle_id)), None)
        if not target:
            out({"ok": False, "message": "事项不存在"})
            return
        if a.handle_status and a.handle_status not in ("open", "all"):
            target["status"] = a.handle_status
            target["decided_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
            store.append_audit("处理主动事项", a.handle_id, state=state)
        out({"ok": True, "item": target})
        return
    status = a.status or "open"
    if status != "all":
        items = [x for x in items if x.get("status") == status]
    out({"proactive": list(reversed(items))})


# ---------------------------------------------------------------- 日程与待办
def cmd_schedule(a: argparse.Namespace) -> None:
    from . import agenda
    act = a.action
    sid = _record_id(a.item_id, a.id_opt)
    if act == "list":
        if sid and a.date is None and a.days is None:
            start = days = None
            items = agenda.load()["schedule"]
        else:
            start = agenda.parse_date(a.date, default=agenda.today())
            days = a.days or 1
            items = agenda.schedule_between(start, days, include_closed=bool(a.all or sid))
        if sid:
            items = [x for x in items if x.get("id") == sid]
        empty = "未查到符合条件的日程编号。" if sid else "这段时间还没有记录日程。"
        out({"from": start.isoformat() if start else None, "days": days, "count": len(items), "schedule": items,
             "conflicts": agenda.conflicts(items),
             "note": "" if items else empty})
        return
    if act == "add":
        out(agenda.add_schedule(date=a.date, time_=a.time, title=a.title or "", end=a.end, place=a.place or "",
                                people=a.people or "", note=a.note or "", source=a.source or "董事长口述"))
        return
    if not sid:
        raise SystemExit("缺少日程 id（如 s-0003）")
    if act == "update":
        out(agenda.update_schedule(sid, {"date": a.date, "time": a.time, "end": a.end, "title": a.title,
                                         "place": a.place, "people": a.people, "note": a.note}))
        return
    status = {"done": "done", "cancel": "cancelled", "restore": "planned"}[act]
    out(agenda.update_schedule(sid, {"status": status}))


def cmd_todo(a: argparse.Namespace) -> None:
    from . import agenda
    act = a.action
    tid = _record_id(a.item_id, a.id_opt)
    if act == "list":
        status = a.status or ("all" if tid else "open")
        if status == "open":
            items = agenda.open_todos()
        else:
            items = agenda.load()["todos"]
            if status != "all":
                items = [x for x in items if x.get("status") == status]
            items = list(reversed(items))
        if tid:
            items = [x for x in items if x.get("id") == tid]
        out({"count": len(items), "todos": items})
        return
    if act == "add":
        out(agenda.add_todo(title=a.title or "", due=a.due, priority=a.priority or "normal",
                            source=a.source or "董事长口述", note=a.note or ""))
        return
    if not tid:
        raise SystemExit("缺少待办 id（如 t-0002）")
    out(agenda.close_todo(tid, {"done": "done", "drop": "dropped", "reopen": "open"}[act]))


def cmd_intel(a: argparse.Namespace) -> None:
    from . import intel
    act = a.action
    if act == "topics":
        if a.add or a.remove:
            split = lambda v: [x.strip() for x in str(v or "").replace("，", ",").split(",") if x.strip()]
            out(intel.set_topics(a.kind or "news", split(a.add), split(a.remove)))
        else:
            topics = intel.load()["topics"]
            out({"topics": {a.kind: topics[a.kind]} if a.kind in topics else topics,
                 "note": "联网检索按这些主题来；董事长说要多关注/不用管哪类，再用 --add / --remove 调整。"})
        return
    if act == "add":
        if a.file:
            out(intel.add_from_file(a.file, a.kind))
        else:
            out(intel.add_items([{"kind": a.kind, "sector": a.sector, "title": a.title, "summary": a.summary,
                                  "why": a.why, "source": a.source, "url": a.url, "published": a.published,
                                  "impact": a.impact}]))
        return
    if act == "quote":
        if a.value is None:
            raise SystemExit("缺少数值 --value")
        out(intel.add_quote(name=a.name or "", value=a.value, unit=a.unit or "", source=a.source or "",
                            asof=a.asof or "", change_pct=a.change_pct, url=a.url or ""))
        return
    if act == "quotes":
        q = intel.quotes_view()
        out({"count": len(q), "quotes": q, "note": "" if q else "还没有记录行情；晨间情报检索到权威来源的数值后再记。"})
        return
    items = intel.list_items(kind=a.kind, days=a.days or 3, limit=a.limit or 30, sector=a.sector)
    out({"count": len(items), "items": items,
         "note": "" if items else "这段时间没有已记录的情报。请按需整理有出处的资料。"})


def cmd_chamber(a: argparse.Namespace) -> None:
    from . import chamber
    if a.action == "keywords":
        if a.reset:
            out(chamber.reset_keywords())
        elif a.set:
            out(chamber.set_keywords(str(a.set).replace("，", ",").split(",")))
        else:
            out({"chat_keywords": chamber.keywords(), "default": chamber.CHAT_KEYWORDS})
        return

    if LOCAL_ONLY:
        out({**chamber.local_part(), "note": "只汇总已记录的日程、待办与待确认草稿。"})
        return

    from .legacy_cli import chamber_summary
    out(chamber_summary(a.days or 7))


def _intel_brief() -> dict[str, Any]:
    from . import intel
    try:
        snap = intel.snapshot()
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}"}
    top = snap["today_top"][:3]
    return {
        "today_count": snap["today_count"], "today_high": snap["today_high"],
        "top": [{k: x.get(k, "") for k in ("kind", "sector", "title", "why", "source", "impact")} for x in top],
        "quotes": [{k: q.get(k) for k in ("name", "value", "unit", "change_pct", "change_pct_source", "date", "stale_days", "source")} for q in snap["quotes"]],
        "note": "" if top else "今天还没有已核实的情报，请按需整理有出处的资料。",
    }


def _agenda_brief(kind: str) -> dict[str, Any]:
    from . import agenda
    try:
        with store.transaction():
            snap = agenda.snapshot(full=True)
            if kind == "evening":
                closed = [x for x in agenda.load()["todos"] if x.get("status") == "done"
                          and str(x.get("closed_at", ""))[:10] == snap["date"]]
    except Exception as e:  # 日程文件坏了也不能拖垮晨报
        return {"error": f"{type(e).__name__}: {e}"}
    slim = lambda it: {k: it.get(k, "") for k in ("id", "date", "time", "end", "title", "place", "people", "status")}
    todo = lambda it: {k: it.get(k, "") for k in ("id", "title", "due", "priority", "overdue")}
    completed = {}
    if kind == "evening":
        sched = [slim(x) for x in snap["tomorrow"]]
        label = "明天的日程"
        completed = {
            "completed_schedule_today": [slim(x) for x in snap["today"] if x.get("status") == "done"],
            "completed_todos_today": [
                {k: x.get(k, "") for k in ("id", "title", "due", "priority", "status", "closed_at")}
                for x in closed
            ],
        }
    elif kind in ("weekly", "monthly"):
        sched = [slim(x) for x in snap["week"]]
        label = "未来 7 天日程"
    else:
        sched = [slim(x) for x in snap["today"] if x.get("status", "planned") != "cancelled"]
        label = "今天的日程"
    return {
        "label": label,
        "schedule": sched,
        "conflicts": agenda.conflicts(sched),
        "todos_open": snap["todos_open"],
        "todos_overdue": snap["todos_overdue"],
        "todos_high": snap["todos_high"],
        "todos": [todo(x) for n, x in enumerate(snap["todos"])
                  if n < 8 or x.get("overdue") or x.get("priority") == "high" or x.get("due") == snap["date"]],
        **completed,
        "source_note": "仅包含工作台中记录的本机日程。",
    }


def _snapshot_brief(kind: str = "morning") -> dict[str, Any]:
    """简报数据快照（只读，机密不写）。供 CLI 与只读 API 共用。"""
    state = store.load_state()
    metrics = state.get("metrics", {})
    kpis = metrics.get("kpis", [])[:3]
    pending = [d for d in state.get("drafts", []) if d.get("status") == "pending"]
    proactive = [p for p in state.get("proactive", []) if p.get("status") == "open"][:3]
    data_ready = not _metrics_empty(metrics)
    return {
        "kind": kind,
        "generated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "data_ready": data_ready,
        "data_note": "" if data_ready else "暂无经营记录。请先核对报表并经授权导入。",
        "today_focus": [
            {"conversation": p.get("conversation", ""), "content": p.get("content", "")[:120]}
            for p in proactive
        ],
        "pending_drafts": [{"id": d["id"], "target": d["target"], "first_line": d["text"][:40]} for d in pending],
        "kpi_snapshot": [{key: k.get(key, "") for key in ("label", "value", "change", "source", "period", "basis")} for k in kpis],
        "agenda": _agenda_brief(kind),
        "intel": _intel_brief(),
        "note": "仅读取本机已有记录，未确认或发送任何草稿。",
    }


def cmd_brief(a: argparse.Namespace) -> None:
    out(_snapshot_brief(a.kind or "morning"))


def cmd_init_templates(_a: argparse.Namespace) -> None:
    from .library import initialize
    out(initialize())


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="core/cli.py", description="老板工作台技能接口")
    sub = p.add_subparsers(dest="cmd", required=True)

    if LOCAL_ONLY:
        feed = sub.add_parser("feed", help="管理用户核对过的本机消息摘要")
        feed.set_defaults(fn=cmd_feed)
        actions = feed.add_subparsers(dest="action", required=True)
        add = actions.add_parser("add", help="收录消息摘要")
        for field in ("source", "title", "summary"):
            add.add_argument("--" + field, required=True)
        add.add_argument("--priority", choices=("normal", "high"), default="normal")
        actions.add_parser("list", help="按收录时间倒序查看在用摘要")
        archive = actions.add_parser("archive", help="按编号归档消息摘要")
        archive.add_argument("--id", required=True)

    d = sub.add_parser("draft", help="对外内容起草→确认→审计闸门")
    d.add_argument("action", choices=["create", "list", "confirm", "reject"], nargs="?", default="list")
    d.add_argument("draft_id_pos", nargs="?", default=None, help="用于查阅、定稿或放弃的草稿编号")
    d.add_argument("--text"); d.add_argument("--target"); d.add_argument("--source")
    d.add_argument("--message-id"); d.add_argument("--draft-id"); d.add_argument("--status")
    d.set_defaults(fn=cmd_draft)

    au = sub.add_parser("audit"); au.add_argument("--limit", type=int, default=20); au.set_defaults(fn=cmd_audit)

    m = sub.add_parser("metrics", help="查看指标或预览并导入报表")
    m.add_argument("action", choices=["list", "import"], nargs="?", default="list")
    m.add_argument("--file"); m.add_argument("--apply", action="store_true")
    m.add_argument("--digest"); m.add_argument("--replace", action="store_true")
    m.set_defaults(fn=cmd_metrics)
    a = sub.add_parser("ask"); a.add_argument("--question", required=True); a.set_defaults(fn=cmd_ask)
    k = sub.add_parser("knowledge", help="本机知识库查询、导入、更新与移除")
    k.add_argument("action", choices=["list", "add", "update", "remove"], nargs="?", default="list")
    for name in ("query", "category", "title", "text", "source", "file", "id"):
        k.add_argument("--" + name)
    k.add_argument("--preview", action="store_true"); k.add_argument("--apply", action="store_true")
    k.add_argument("--limit", type=int, default=30)
    k.set_defaults(fn=cmd_knowledge)
    b = sub.add_parser("brief"); b.add_argument("--kind", choices=["morning", "evening", "weekly", "monthly"], default="morning"); b.set_defaults(fn=cmd_brief)
    if not LOCAL_ONLY:
        pr = sub.add_parser("proactive")
        pr.add_argument("--status", default="open"); pr.add_argument("--handle-id")
        pr.add_argument("--handle-status", choices=["copied", "handled", "dismissed", "snoozed"])
        pr.set_defaults(fn=cmd_proactive)

    sc = sub.add_parser("schedule", help="本机日程（只记董事长自己的安排，不发邀请）")
    sc.add_argument("action", nargs="?", default="list", choices=["list", "add", "update", "done", "cancel", "restore"])
    sc.add_argument("item_id", nargs="?", default=None, help="用于查阅或调整的日程编号")
    sc.add_argument("--id", dest="id_opt"); sc.add_argument("--date"); sc.add_argument("--days", type=int)
    sc.add_argument("--time"); sc.add_argument("--end"); sc.add_argument("--title"); sc.add_argument("--place")
    sc.add_argument("--people"); sc.add_argument("--note"); sc.add_argument("--source")
    sc.add_argument("--all", action="store_true", help="list 时也列出已开完/已取消的")
    sc.set_defaults(fn=cmd_schedule)

    td = sub.add_parser("todo", help="本机待办")
    td.add_argument("action", nargs="?", default="list", choices=["list", "add", "done", "drop", "reopen"])
    td.add_argument("item_id", nargs="?", default=None, help="用于查阅或调整的待办编号")
    td.add_argument("--id", dest="id_opt"); td.add_argument("--title"); td.add_argument("--due")
    td.add_argument("--priority", choices=["high", "normal"]); td.add_argument("--source"); td.add_argument("--note")
    td.add_argument("--status", choices=["open", "done", "dropped", "all"])
    td.set_defaults(fn=cmd_todo)

    ie = sub.add_parser("intel", help="本机情报库：新闻简报 / 行业情报 / 行情（只收有来源的）")
    ie.add_argument("action", nargs="?", default="list", choices=["list", "add", "quote", "quotes", "topics"])
    ie.add_argument("--kind", choices=["news", "industry"]); ie.add_argument("--sector")
    ie.add_argument("--title"); ie.add_argument("--summary"); ie.add_argument("--why"); ie.add_argument("--source")
    ie.add_argument("--url"); ie.add_argument("--published"); ie.add_argument("--impact", choices=["high", "mid", "low"])
    ie.add_argument("--file"); ie.add_argument("--name"); ie.add_argument("--value", type=float); ie.add_argument("--unit")
    ie.add_argument("--asof"); ie.add_argument("--change-pct", type=float)
    ie.add_argument("--days", type=int); ie.add_argument("--limit", type=int)
    ie.add_argument("--add"); ie.add_argument("--remove")
    ie.set_defaults(fn=cmd_intel)

    ch = sub.add_parser("chamber", help="商会事务周汇总（只读）")
    ch.add_argument("action", nargs="?", default="weekly", choices=["weekly", "keywords"])
    ch.add_argument("--days", type=int); ch.add_argument("--set"); ch.add_argument("--reset", action="store_true")
    ch.set_defaults(fn=cmd_chamber)

    src = sub.add_parser("source", help="登记/查看业务数据源（安装后业务数据为空）")
    src.add_argument("action", choices=["list", "add", "remove"], nargs="?", default="list")
    src.add_argument("--name"); src.add_argument("--kind", default="other")
    src.add_argument("--locator"); src.add_argument("--notes"); src.add_argument("--fields")
    src.add_argument("--source-id", dest="source_id")
    src.set_defaults(fn=cmd_source)

    it = sub.add_parser("init-templates"); it.set_defaults(fn=cmd_init_templates)
    if not LOCAL_ONLY:
        from .legacy_cli import register
        register(sub)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        args.fn(args)
        return 0
    except SystemExit as e:
        if isinstance(e.code, str):
            print(json.dumps({"ok": False, "error": e.code}, ensure_ascii=False))
            return 2
        return int(e.code or 0)
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
