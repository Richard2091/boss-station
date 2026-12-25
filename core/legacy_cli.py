"""旧版扩展命令。客户安装包不包含此模块。"""
from __future__ import annotations

import argparse
import json
import sqlite3
import tempfile
import time
from pathlib import Path
from typing import Any

from . import ROOT, store
from .cli import out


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


def register(sub) -> None:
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

    po = sub.add_parser("policy", help="主动过滤策略（谨慎修改）")
    po.add_argument("--mode", choices=["off", "observe", "assist"])
    po.add_argument("--cooldown-minutes", type=int); po.add_argument("--quiet-hours")
    po.add_argument("--whitelist"); po.add_argument("--blacklist-keywords"); po.add_argument("--focus-keywords")
    po.set_defaults(fn=cmd_policy)

    mg = sub.add_parser("migrate"); mg.add_argument("--db"); mg.add_argument("--tenant"); mg.set_defaults(fn=cmd_migrate)


def chamber_summary(days: int) -> dict:
    from .legacy_chamber import weekly

    def factory():
        reader, mirror = _reader()
        return reader, (lambda: _cleanup(mirror))
    return weekly(factory, days=days)
