"""微信读取 API：按需查询（会话 / 历史 / 搜索）+ 实时事件（长轮询 / SSE）+ Hook 管理。

都需要先启动读取（/api/realtime/start，或在 backend/.env 里配置 WECHAT_DB_STORAGE 开机自启）。
全部只读：没有任何接口会通过个人微信发消息。
"""
from __future__ import annotations

import asyncio
import json
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from .. import models
from ..config import settings
from ..database import SessionLocal, get_db
from ..deps import get_current_user, get_current_user_sse, write_audit
from ..wechat_realtime.events import EVENT_BUS
from ..wechat_realtime.hooks import HookEngine, render
from ..wechat_realtime.monitor import WECHAT_MONITOR

router = APIRouter(tags=["wechat"])

BACKEND_DIR = Path(__file__).resolve().parents[2]


def _resolve(p: str) -> Path:
    path = Path(p)
    return path if path.is_absolute() else BACKEND_DIR / path


HOOKS = HookEngine(_resolve(settings.wechat_hooks_file), log_path=_resolve(settings.wechat_events_log))
WECHAT_MONITOR.set_hooks(HOOKS)


# ---------- Hook 里需要数据库的动作 ----------
def _system_audit(db: Session, tenant_id: int, action: str, detail: str) -> None:
    db.add(models.AuditLog(tenant_id=tenant_id, actor_id=None, actor_name="微信 Hook", action=action, detail=detail))


def _hook_proactive(action: dict, msg: dict, hook: dict) -> None:
    """强制进主动关注队列（不经过 Cole 的闲聊过滤），已有同一条则提升优先级。"""
    tenant_id = WECHAT_MONITOR.tenant_id
    if tenant_id is None:
        return
    db = SessionLocal()
    try:
        item = db.query(models.ProactiveItem).filter(
            models.ProactiveItem.tenant_id == tenant_id,
            models.ProactiveItem.external_key == msg["external_key"],
        ).first()
        priority = action.get("priority") or "high"
        reason = f"命中 Hook「{hook['name']}」"
        if item:
            item.priority = priority if item.priority != "urgent" else item.priority
            item.reason = f"{item.reason}；{reason}" if reason not in (item.reason or "") else item.reason
        else:
            db.add(models.ProactiveItem(
                tenant_id=tenant_id, conversation=msg["conversation"][:120], sender=msg["sender"][:100], channel="微信",
                content=msg["text"], priority=priority, category=action.get("category") or "规则提醒",
                reason=reason, judgment=render(action.get("judgment") or "{chat_name} 里 {sender_name} 提到了您关注的内容。", msg),
                suggested_reply="", status="open", external_key=msg["external_key"],
            ))
        _system_audit(db, tenant_id, "Hook 主动提醒", f"{hook['name']} · {msg['chat_name']}")
        db.commit()
    finally:
        db.close()


def _hook_draft(action: dict, msg: dict, hook: dict) -> None:
    """按模板生成一条待确认草稿：只进队列，绝不发送。"""
    tenant_id = WECHAT_MONITOR.tenant_id
    if tenant_id is None:
        return
    text = render(action.get("template") or "", msg).strip()
    if not text:
        return
    target = render(action.get("target") or "{sender_name}（{chat_name}）", msg).strip()[:200]
    db = SessionLocal()
    try:
        db.add(models.Draft(tenant_id=tenant_id, text=text, target=target, status="pending",
                            source=f"Hook「{hook['name']}」· 微信 {msg['chat_name']}"))
        _system_audit(db, tenant_id, "生成草稿", f"对象：{target}（Hook 生成，待确认，未发送）")
        db.commit()
    finally:
        db.close()


HOOKS.register("proactive", _hook_proactive)
HOOKS.register("draft", _hook_draft)


def handle_self_sent(tenant_id: int, msgs: list[dict[str, Any]]) -> None:
    """老板在微信里亲自回了某个会话 → 该会话还开着的主动提醒自动标记已处理。"""
    chats = {m["conversation"] for m in msgs if m.get("is_self")}
    if not chats:
        return
    db = SessionLocal()
    try:
        items = db.query(models.ProactiveItem).filter(
            models.ProactiveItem.tenant_id == tenant_id,
            models.ProactiveItem.status == "open",
            models.ProactiveItem.conversation.in_(chats),
        ).all()
        for it in items:
            it.status = "handled"
            it.decided_at = datetime.utcnow()
            _system_audit(db, tenant_id, "老板已亲自回复", f"{it.sender} · 自动关闭主动提醒")
        db.commit()
    finally:
        db.close()


# ---------- 按需读取 ----------
def _reader(current: models.User):
    reader = WECHAT_MONITOR.reader
    if reader is None or not WECHAT_MONITOR.running:
        raise HTTPException(status_code=409, detail="微信读取未启动：先调用 /api/realtime/start，或在 backend/.env 配置 WECHAT_DB_STORAGE")
    if WECHAT_MONITOR.tenant_id != current.tenant_id:
        raise HTTPException(status_code=403, detail="当前微信读取不属于本租户")
    return reader


@router.get("/wechat/chats")
def wechat_chats(limit: int = Query(30, ge=1, le=500), keyword: str | None = None,
                 current: models.User = Depends(get_current_user)):
    return {"chats": _reader(current).list_chats(limit=limit, keyword=keyword)}


@router.get("/wechat/messages")
def wechat_messages(chat: str, limit: int = Query(30, ge=1, le=500), before: int | None = None,
                    after: int | None = None, current: models.User = Depends(get_current_user)):
    return _reader(current).get_messages(chat, limit=limit, before=before, after=after)


@router.get("/wechat/search")
def wechat_search(q: str = Query(..., min_length=1), chat: str | None = None, days: int = Query(7, ge=1, le=365),
                  limit: int = Query(50, ge=1, le=500), current: models.User = Depends(get_current_user)):
    return {"keyword": q, "days": days, "hits": _reader(current).search(q, chat=chat, days=days, limit=limit)}


# ---------- 实时事件 ----------
@router.get("/wechat/events")
async def wechat_events(after: int = 0, wait: float = Query(0, ge=0, le=30), limit: int = Query(100, ge=1, le=500),
                        current: models.User = Depends(get_current_user)):
    """长轮询：返回 seq > after 的事件；wait>0 时最多等 wait 秒直到有新事件。"""
    tid = current.tenant_id
    if wait > 0:
        items = await asyncio.to_thread(EVENT_BUS.wait, after, wait, tenant_id=tid, limit=limit)
    else:
        items = EVENT_BUS.since(after, tenant_id=tid, limit=limit)
    return {"events": items, "next_after": items[-1]["seq"] if items else max(after, 0), "latest_seq": EVENT_BUS.seq}


@router.get("/wechat/stream")
async def wechat_stream(request: Request, after: int | None = None,
                        current: models.User = Depends(get_current_user_sse)):
    """SSE 实时流（浏览器 EventSource 可用 ?access_token= 传令牌）。断线重连带 Last-Event-ID 不丢事件。"""
    tid = current.tenant_id
    last = request.headers.get("last-event-id")
    cursor = int(last) if last and last.isdigit() else (after if after is not None else EVENT_BUS.seq)

    async def gen():
        nonlocal cursor
        yield "retry: 2000\n\n"
        while not await request.is_disconnected():
            items = await asyncio.to_thread(EVENT_BUS.wait, cursor, 15, tenant_id=tid, limit=100)
            if not items:
                yield ": ping\n\n"
                continue
            for ev in items:
                cursor = ev["seq"]
                yield f"id: {ev['seq']}\nevent: {ev['kind']}\ndata: {json.dumps(ev, ensure_ascii=False)}\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ---------- Hook 管理 ----------
@router.get("/wechat/hooks")
def list_hooks(current: models.User = Depends(get_current_user)):
    HOOKS.reload_if_changed()
    return {**HOOKS.public_view(), "config_file": str(HOOKS.config_path)}


@router.put("/wechat/hooks/{hook_id}")
def upsert_hook(hook_id: str, body: dict[str, Any], db: Session = Depends(get_db),
                current: models.User = Depends(get_current_user)):
    try:
        hook = HOOKS.upsert_from_api({**body, "id": hook_id})
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    acts = "、".join(a["type"] for a in hook["actions"])
    write_audit(db, current.tenant_id, current, "设置微信 Hook", f"{hook['name']}（{hook['on']} → {acts}）")
    db.commit()
    return hook


@router.delete("/wechat/hooks/{hook_id}")
def delete_hook(hook_id: str, db: Session = Depends(get_db), current: models.User = Depends(get_current_user)):
    try:
        ok = HOOKS.delete_from_api(hook_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not ok:
        raise HTTPException(status_code=404, detail="hook 不存在")
    write_audit(db, current.tenant_id, current, "删除微信 Hook", hook_id)
    db.commit()
    return {"ok": True, "message": f"已删除 hook {hook_id}"}


@router.post("/wechat/hooks/test")
def test_hooks(body: dict[str, Any], current: models.User = Depends(get_current_user)):
    """拿一条假消息试跑：只返回会命中哪些 hook，不执行任何动作。"""
    msg = {
        "id": "test", "chat_id": body.get("chat_id") or "test@chatroom", "chat_name": body.get("chat_name") or "测试群",
        "is_group": bool(body.get("is_group", True)), "sender_id": "tester", "sender_name": body.get("sender_name") or "测试联系人",
        "is_self": bool(body.get("is_self", False)), "type": "text", "text": str(body.get("text") or ""),
        "mentions_me": bool(body.get("mentions_me", False)), "time": 0,
    }
    hits = HOOKS.matching(msg)
    return {"matched": [{"id": h["id"], "name": h["name"], "actions": [a["type"] for a in h["actions"]]} for h in hits]}
