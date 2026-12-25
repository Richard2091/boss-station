"""技能调用命令行（老板工作台简化版 · 纯本地、只读微信 + 本地草稿闸门）。

用法（在项目根目录）：
  python core/cli.py draft create --text "..." --target "..." [--source ...]
  python core/cli.py draft list [--status pending]
  python core/cli.py draft confirm <draft_id>
  python core/cli.py draft reject <draft_id>
  python core/cli.py audit [--limit 20]
  python core/cli.py wx status
  python core/cli.py wx chats [--limit 30] [--keyword 词]
  python core/cli.py wx history --chat 会话 [--limit 30] [--before TS] [--after TS]
  python core/cli.py wx search --query 关键词 [--chat 会话] [--days 7] [--limit 50]
  python core/cli.py wx new [--after SEQ] [--wait 20]
  python core/cli.py wx hooks [--action list] [--hook-id ...] [--body '{...}']
  python core/cli.py metrics
  python core/cli.py ask --question "..."
  python core/cli.py knowledge [--query 词] [--category 类]
  python core/cli.py brief [--kind morning|evening|weekly|monthly]
  python core/cli.py proactive [--status open]
  python core/cli.py schedule list [--date 今天|明天|YYYY-MM-DD] [--days 7] [--all]
  python core/cli.py schedule add --date 明天 --time 09:00 --title "..." [--end 10:00] [--place ..] [--people ..] [--note ..] [--source ..]
  python core/cli.py schedule update <id> [--date ..] [--time ..] [--end ..] [--title ..] [--place ..] [--people ..] [--note ..]
  python core/cli.py schedule done|cancel|restore <id>
  python core/cli.py todo list [--status open|done|all]
  python core/cli.py todo add --title "..." [--due YYYY-MM-DD] [--priority high] [--source ..]
  python core/cli.py todo done|drop|reopen <id>
  python core/cli.py intel topics [--kind news|industry] [--add 主题] [--remove 主题]
  python core/cli.py intel add --kind news|industry --sector indonesia --title "..." --source 媒体 [--url ..] [--published YYYY-MM-DD] [--summary ..] [--why 对集团的影响] [--impact high|mid|low]
  python core/cli.py intel add --file items.json [--kind news]
  python core/cli.py intel quote --name "LME 镍" --value 15230 --unit "USD/吨" --source LME --asof YYYY-MM-DD [--change-pct -1.2]
  python core/cli.py intel list [--kind news|industry] [--days 3] [--limit 30]
  python core/cli.py intel quotes
  python core/cli.py chamber weekly [--days 7]
  python core/cli.py chamber keywords [--set "商会,侨团,..."] [--reset]
  python core/cli.py migrate --db path/to/old.db [--tenant chairman]
  python core/cli.py init-templates

所有输出为 JSON（单行或多行 indent）。对外内容只会进草稿队列；
confirm/reject 仅在命令行显式调用（由 WorkBuddy 技能在董事长明确表态后调用）。
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

# 支持直接执行：python core/cli.py（技能与安装器都这么调用）
if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    __package__ = "core"

from . import DATA, ROOT, LOCAL_ONLY, ensure_data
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


# ---------------------------------------------------------------- 微信
def _reader(auto_start: bool = True):
    """返回一个已 start 的 WeChatLiveReader 与临时镜像目录（调用方负责清理）。"""
    from .config import settings
    from .wx.live_reader import WeChatLiveReader
    from .wx.key_store import load_secret

    db = settings.wechat_db_storage
    if not db:
        raise RuntimeError("微信读取未配置：先在 data/config.json 的 wechat.db_storage 填目录")
    raw_key = settings.wechat_db_key
    key = load_secret(raw_key) if raw_key else None
    mirror = Path(tempfile.mkdtemp(prefix="boss_wx_cli_"))
    try:
        reader = WeChatLiveReader(db, key, mirror)
        reader.start()
    except Exception:
        import shutil
        shutil.rmtree(mirror, ignore_errors=True)
        raise
    return reader, mirror


def _cleanup(mirror: Path) -> None:
    import shutil
    shutil.rmtree(mirror, ignore_errors=True)


def cmd_wx(a: argparse.Namespace) -> None:
    mode = a.mode or "status"
    if mode == "status":
        from .wx.monitor import WECHAT_MONITOR
        st = WECHAT_MONITOR.status()
        out({"running": bool(st.get("running")), **st})
        return

    if mode == "new":
        # 等监听进程发布的新事件（秒级），走内存事件总线
        from .wx.events import EVENT_BUS
        items = EVENT_BUS.wait(int(a.after or 0), max(0.0, float(a.wait or 20)))
        out({
            "events": [{"seq": e["seq"], "kind": e["kind"], "data": e.get("data", {})} for e in items],
            "after": items[-1]["seq"] if items else int(a.after or 0),
            "latest_seq": EVENT_BUS.seq,
        })
        return

    reader, mirror = _reader()
    try:
        if mode == "chats":
            out({"chats": reader.list_chats(limit=a.limit or 30, keyword=a.keyword)})
        elif mode == "history":
            if not a.chat:
                raise SystemExit("history 需要 --chat")
            out(reader.get_messages(a.chat, limit=a.limit or 30, before=a.before, after=a.after))
        elif mode == "search":
            if not a.query:
                raise SystemExit("search 需要 --query")
            out({"keyword": a.query, "days": a.days or 7,
                 "hits": reader.search(a.query, chat=a.chat, days=a.days or 7, limit=a.limit or 50)})
        else:
            raise SystemExit(f"未知模式：{mode}")
    finally:
        _cleanup(mirror)


def cmd_wx_hooks(a: argparse.Namespace) -> None:
    from .config import settings
    from .wx.hooks import HookEngine
    eng = HookEngine(settings.wechat_hooks_file)
    action = a.action or "list"
    if action == "list":
        out({**eng.public_view(), "config_file": settings.wechat_hooks_file})
    elif action == "test":
        msg = {
            "id": "test", "chat_id": a.chat_id or "test@chatroom",
            "chat_name": a.chat_name or "测试群", "is_group": bool(a.is_group or True),
            "sender_id": "tester", "sender_name": a.sender_name or "测试联系人",
            "is_self": False, "type": "text", "text": a.text or "", "mentions_me": False, "time": 0,
        }
        hits = eng.matching(msg)
        out({"matched": [{"id": h["id"], "name": h["name"],
                          "actions": [x["type"] for x in h["actions"]]} for h in hits]})
    elif action in ("upsert", "delete"):
        if not a.hook_id:
            raise SystemExit(f"{action} 需要 --hook-id")
        # 草稿闸门：hook 的 draft 动作只写入待确认队列，绝不发送
        if action == "upsert":
            if not a.body:
                raise SystemExit("upsert 需要 --body JSON")
            eng.register("draft", lambda act, msg, hook: store.append_audit(
                "微信规则触发草稿", f"{hook.get('name','')} · {act.get('target','')}"))
            out(eng.upsert_from_api({**json.loads(a.body), "id": a.hook_id}))
        else:
            ok = eng.delete_from_api(a.hook_id)
            out({"ok": ok, "message": f"已删除 hook {a.hook_id}" if ok else "hook 不存在"})
    else:
        raise SystemExit(f"未知 action：{action}")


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

    if action in ("confirm", "reject"):
        did = getattr(a, "draft_id_pos", None) or a.draft_id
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
    status = a.status or "pending"
    rows = [d for d in drafts if status == "all" or d.get("status") == status]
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


@store.transaction()
def cmd_policy(a: argparse.Namespace) -> None:
    state = store.load_state()
    policy = state.setdefault("proactive_policy", {})
    changed = False
    for key in ("mode", "cooldown_minutes", "quiet_hours"):
        val = getattr(a, key, None)
        if val is not None:
            policy[key] = int(val) if key == "cooldown_minutes" else val
            changed = True
    for key in ("whitelist", "blacklist_keywords", "focus_keywords"):
        val = getattr(a, key, None)
        if val is not None:
            policy[key] = [x.strip() for x in str(val).split(",") if x.strip()]
            changed = True
    if changed:
        store.append_audit("调整主动过滤策略", f"mode={policy.get('mode')}", state=state)
    out({"proactive_policy": policy})


# ---------------------------------------------------------------- 日程与待办
def cmd_schedule(a: argparse.Namespace) -> None:
    from . import agenda
    act = a.action
    if act == "list":
        start = agenda.parse_date(a.date, default=agenda.today())
        days = a.days or 1
        items = agenda.schedule_between(start, days, include_closed=bool(a.all))
        out({"from": start.isoformat(), "days": days, "count": len(items), "schedule": items,
             "conflicts": agenda.conflicts(items),
             "note": "" if items else "本机日程里这段时间没有安排；已连接日历的话再查日历。"})
        return
    if act == "add":
        out(agenda.add_schedule(date=a.date, time_=a.time, title=a.title or "", end=a.end, place=a.place or "",
                                people=a.people or "", note=a.note or "", source=a.source or "董事长口述"))
        return
    sid = a.item_id or a.id_opt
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
    if act == "list":
        if (a.status or "open") == "open":
            items = agenda.open_todos()
        else:
            items = agenda.load()["todos"]
            if a.status != "all":
                items = [x for x in items if x.get("status") == a.status]
            items = list(reversed(items))
        out({"count": len(items), "todos": items})
        return
    if act == "add":
        out(agenda.add_todo(title=a.title or "", due=a.due, priority=a.priority or "normal",
                            source=a.source or "董事长口述", note=a.note or ""))
        return
    tid = a.item_id or a.id_opt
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
         "note": "" if items else "这段时间本机情报库是空的：定时情报还没跑，或者联网检索没有可靠来源。"})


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

    def factory():
        reader, mirror = _reader()
        return reader, (lambda: _cleanup(mirror))
    out(chamber.weekly(factory, days=a.days or 7))


def _intel_brief() -> dict[str, Any]:
    from . import intel
    try:
        snap = intel.snapshot()
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}"}
    top = [x for x in snap["recent"] if x.get("brief_date") == snap["today"]][:3]
    return {
        "today_count": snap["today_count"], "today_high": snap["today_high"],
        "top": [{k: x.get(k, "") for k in ("kind", "sector", "title", "why", "source", "impact")} for x in top],
        "quotes": [{k: q.get(k) for k in ("name", "value", "unit", "change_pct", "date", "source")} for q in snap["quotes"]],
        "note": "" if top else "今天还没有已核实的情报，请按需整理有出处的资料。",
    }


def _agenda_brief(kind: str) -> dict[str, Any]:
    from . import agenda
    import datetime as _dt
    try:
        snap = agenda.snapshot()
    except Exception as e:  # 日程文件坏了也不能拖垮晨报
        return {"error": f"{type(e).__name__}: {e}"}
    slim = lambda it: {k: it.get(k, "") for k in ("id", "date", "time", "end", "title", "place", "people", "status")}
    todo = lambda it: {k: it.get(k, "") for k in ("id", "title", "due", "priority", "overdue")}
    if kind == "evening":
        sched = [slim(x) for x in snap["tomorrow"]]
        label = "明天的日程"
    elif kind in ("weekly", "monthly"):
        sched = [slim(x) for x in snap["week"]]
        label = "未来 7 天日程"
    else:
        sched = [slim(x) for x in snap["today"] if x.get("status", "planned") != "cancelled"]
        label = "今天的日程"
    return {
        "label": label,
        "schedule": sched,
        "conflicts": snap["conflicts"],
        "todos_open": snap["todos_open"],
        "todos_overdue": snap["todos_overdue"],
        "todos": [todo(x) for x in snap["todos"][:8]],
        "source_note": "本机日程（core/cli.py schedule）；已连接日历的话再合并日历，重复的只写一次。",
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
        "generated_at": time.strftime("%Y-%m-%d %H:%M:%S %A"),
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
        "note": "只读：不创建、不确认、不驳回任何草稿；三级机密不写入。",
    }


def cmd_brief(a: argparse.Namespace) -> None:
    out(_snapshot_brief(a.kind or "morning"))


# ---------------------------------------------------------------- 迁移
@store.transaction()
def cmd_migrate(a: argparse.Namespace) -> None:
    """从旧 SQLite 迁移指标/草稿/审计/知识/主动事项到 data/*.json。"""
    db = a.db or str(ROOT / "backend" / "boss_workbench.db")
    if not Path(db).is_file():
        raise SystemExit(f"找不到旧数据库：{db}")
    tenant = a.tenant or "chairman"
    conn = sqlite3.connect(db)
    conn.row_factory = sqlite3.Row

    def rows(table: str) -> list[dict[str, Any]]:
        try:
            return [dict(r) for r in conn.execute(f"SELECT * FROM {table}")]
        except Exception:
            return []

    tenant_row = next((t for t in rows("tenants") if t.get("slug") == tenant), None)
    tid = tenant_row["id"] if tenant_row else 1
    cfg = {}
    if tenant_row and tenant_row.get("config_json"):
        try:
            cfg = json.loads(tenant_row["config_json"])
        except Exception:
            cfg = {}

    state = store.STATE_DEFAULT.copy()
    metrics = {"kpis": [], "trend": {}, "regions": []}
    # 简化版是单用户：合并所有租户的业务数据，按 label/key 去重，避免 3 条待确认草稿等数据丢失。
    def iso(v: Any) -> str:
        return str(v or "")

    seen_kpi: set[str] = set()
    seen_region: set[str] = set()
    for m in sorted(rows("metrics"), key=lambda r: (r.get("tenant_id") != tid, r.get("id", 0))):
        try:
            val = json.loads(m.get("value_json") or "{}")
        except Exception:
            val = {}
        label = m.get("label") or ""
        if m.get("category") == "kpi" and label not in seen_kpi:
            seen_kpi.add(label)
            metrics["kpis"].append({"label": label, **val})
        elif m.get("category") == "trend":
            metrics["trend"].setdefault(m.get("key") or label, val)
        elif m.get("category") == "region" and label not in seen_region:
            seen_region.add(label)
            metrics["regions"].append({"name": label, **val})
    state["metrics"] = metrics

    # 草稿/审计/消息/主动事项：全租户合并，用 租户-主键 组成唯一 id，原样保留状态
    for d in rows("drafts"):
        state["drafts"].append({
            "id": f"d-{d.get('tenant_id')}-{int(d['id']):04d}", "text": d.get("text", ""),
            "target": d.get("target", ""), "source": d.get("source") or "",
            "message_id": d.get("message_id") or "", "status": d.get("status", "pending"),
            "created_at": iso(d.get("created_at")), "decided_at": iso(d.get("decided_at")),
        })
    for x in rows("audit_logs"):
        state["audit"].append({
            "id": f"a-{x.get('tenant_id')}-{int(x['id']):04d}", "action": x.get("action", ""),
            "detail": x.get("detail") or "", "actor": x.get("actor_name") or "董事长",
            "created_at": iso(x.get("created_at")),
        })
    for x in rows("messages"):
        state["messages"].append({
            "id": f"m-{x.get('tenant_id')}-{int(x['id']):04d}", "sender": x.get("sender", ""),
            "channel": x.get("channel", ""), "content": x.get("content", ""),
            "replied": bool(x.get("replied")), "created_at": iso(x.get("created_at")),
        })
    for x in rows("proactive_items"):
        state["proactive"].append({
            "id": f"p-{x.get('tenant_id')}-{int(x['id']):04d}", "conversation": x.get("conversation", ""),
            "sender": x.get("sender", ""), "content": x.get("content", ""),
            "priority": x.get("priority", "normal"), "category": x.get("category", ""),
            "reason": x.get("reason", ""), "judgment": x.get("judgment", ""),
            "suggested_reply": x.get("suggested_reply", ""), "status": x.get("status", "open"),
            "created_at": iso(x.get("created_at")),
        })
    # 策略优先用 chairman，其次任一
    policy_row = next((x for x in rows("proactive_policies") if x.get("tenant_id") == tid), None) \
        or next(iter(rows("proactive_policies")), None)
    if policy_row:
        state["proactive_policy"].update({
            "mode": policy_row.get("mode", "assist"),
            "whitelist": json.loads(policy_row.get("whitelist_json") or "[]"),
            "blacklist_keywords": json.loads(policy_row.get("blacklist_keywords_json") or "[]"),
            "focus_keywords": json.loads(policy_row.get("focus_keywords_json") or "[]"),
            "cooldown_minutes": policy_row.get("cooldown_minutes", 30),
            "quiet_hours": policy_row.get("quiet_hours", "22:00-08:00"),
        })
    funnel_row = next((x for x in rows("realtime_funnel_stats") if x.get("tenant_id") == tid), None)
    if funnel_row:
        state["funnel"] = {
            "total_seen": funnel_row.get("total_seen", 0), "ignored_count": funnel_row.get("ignored_count", 0),
            "archived_count": funnel_row.get("archived_count", 0), "proactive_count": funnel_row.get("proactive_count", 0),
        }

    kb = {"schema": 1, "documents": []}
    seen_doc: set[tuple[str, str]] = set()
    for d in sorted(rows("documents"), key=lambda r: (r.get("tenant_id") != tid, r.get("id", 0))):
        key = (d.get("title", ""), d.get("category", ""))
        if key in seen_doc:
            continue
        seen_doc.add(key)
        kb["documents"].append({
            "id": f"k-{int(d['id']):04d}",
            "title": d.get("title", ""), "category": d.get("category", ""),
            "content": d.get("content") or "", "meta": d.get("meta") or "",
            "created_at": iso(d.get("created_at")),
        })

    newcfg = store.CONFIG_DEFAULT.copy()
    newcfg["brand"] = cfg.get("brand") or newcfg["brand"]
    newcfg["assistant"] = cfg.get("assistant") or newcfg["assistant"]
    conn.close()

    store.save_state(state)
    store.save_config(newcfg)
    store.save_knowledge(kb)
    out({
        "ok": True, "tenant": tenant,
        "migrated": {
            "kpis": len(metrics["kpis"]), "trend_keys": len(metrics["trend"]),
            "regions": len(metrics["regions"]), "drafts": len(state["drafts"]),
            "audit": len(state["audit"]), "messages": len(state["messages"]),
            "proactive": len(state["proactive"]), "documents": len(kb["documents"]),
        },
        "files": [str(p) for p in store.data_files().values()],
        "note": "只迁移非密钥业务数据；微信密钥仍在原 DPAPI/钥匙串位置，未改动。",
    })


def cmd_init_templates(_a: argparse.Namespace) -> None:
    from .library import initialize
    out(initialize())


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="core/cli.py", description="老板工作台简化版技能接口")
    sub = p.add_subparsers(dest="cmd", required=True)

    d = sub.add_parser("draft", help="对外内容起草→确认→审计闸门")
    d.add_argument("action", choices=["create", "list", "confirm", "reject"], nargs="?", default="list")
    d.add_argument("draft_id_pos", nargs="?", default=None, help="confirm/reject 的草稿 id（位置参数）")
    d.add_argument("--text"); d.add_argument("--target"); d.add_argument("--source")
    d.add_argument("--message-id"); d.add_argument("--draft-id"); d.add_argument("--status", default="pending")
    d.set_defaults(fn=cmd_draft)

    au = sub.add_parser("audit"); au.add_argument("--limit", type=int, default=20); au.set_defaults(fn=cmd_audit)

    if not LOCAL_ONLY:
        w = sub.add_parser("wx", help="微信只读查询")
        w.add_argument("mode", nargs="?", default="status",
                       choices=["status", "chats", "history", "search", "new"])
        w.add_argument("--chat"); w.add_argument("--keyword"); w.add_argument("--query")
        w.add_argument("--limit", type=int); w.add_argument("--days", type=int)
        w.add_argument("--before", type=int); w.add_argument("--after", type=int)
        w.add_argument("--wait", type=float)
        w.set_defaults(fn=cmd_wx)

        wh = sub.add_parser("wx-hooks", help="微信提醒规则")
        wh.add_argument("--action", default="list"); wh.add_argument("--hook-id")
        wh.add_argument("--body"); wh.add_argument("--text"); wh.add_argument("--chat-name")
        wh.add_argument("--chat-id"); wh.add_argument("--sender-name"); wh.add_argument("--is-group")
        wh.set_defaults(fn=cmd_wx_hooks)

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
    pr = sub.add_parser("proactive")
    pr.add_argument("--status", default="open"); pr.add_argument("--handle-id")
    pr.add_argument("--handle-status", choices=["copied", "handled", "dismissed", "snoozed"])
    pr.set_defaults(fn=cmd_proactive)

    sc = sub.add_parser("schedule", help="本机日程（只记董事长自己的安排，不发邀请）")
    sc.add_argument("action", nargs="?", default="list", choices=["list", "add", "update", "done", "cancel", "restore"])
    sc.add_argument("item_id", nargs="?", default=None, help="update/done/cancel/restore 的日程 id")
    sc.add_argument("--id", dest="id_opt"); sc.add_argument("--date"); sc.add_argument("--days", type=int)
    sc.add_argument("--time"); sc.add_argument("--end"); sc.add_argument("--title"); sc.add_argument("--place")
    sc.add_argument("--people"); sc.add_argument("--note"); sc.add_argument("--source")
    sc.add_argument("--all", action="store_true", help="list 时也列出已开完/已取消的")
    sc.set_defaults(fn=cmd_schedule)

    td = sub.add_parser("todo", help="本机待办")
    td.add_argument("action", nargs="?", default="list", choices=["list", "add", "done", "drop", "reopen"])
    td.add_argument("item_id", nargs="?", default=None, help="done/drop/reopen 的待办 id")
    td.add_argument("--id", dest="id_opt"); td.add_argument("--title"); td.add_argument("--due")
    td.add_argument("--priority", choices=["high", "normal"]); td.add_argument("--source"); td.add_argument("--note")
    td.add_argument("--status", default="open", choices=["open", "done", "dropped", "all"])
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

    if not LOCAL_ONLY:
        po = sub.add_parser("policy", help="主动过滤策略（谨慎修改）")
        po.add_argument("--mode", choices=["off", "observe", "assist"])
        po.add_argument("--cooldown-minutes", type=int); po.add_argument("--quiet-hours")
        po.add_argument("--whitelist"); po.add_argument("--blacklist-keywords"); po.add_argument("--focus-keywords")
        po.set_defaults(fn=cmd_policy)

    src = sub.add_parser("source", help="登记/查看业务数据源（安装后业务数据为空）")
    src.add_argument("action", choices=["list", "add", "remove"], nargs="?", default="list")
    src.add_argument("--name"); src.add_argument("--kind", default="other")
    src.add_argument("--locator"); src.add_argument("--notes"); src.add_argument("--fields")
    src.add_argument("--source-id", dest="source_id")
    src.set_defaults(fn=cmd_source)

    if not LOCAL_ONLY:
        mg = sub.add_parser("migrate"); mg.add_argument("--db"); mg.add_argument("--tenant"); mg.set_defaults(fn=cmd_migrate)
    it = sub.add_parser("init-templates"); it.set_defaults(fn=cmd_init_templates)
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
