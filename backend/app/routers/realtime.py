"""微信实时读取、Cole 主动过滤队列、策略配置与 AI 晨报 API。"""
from __future__ import annotations

import json
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..database import SessionLocal, get_db
from ..deps import get_current_user, write_audit
from .. import models
from ..assistant_engine import load_tenant_config
from ..proactive_triage import (
    SIMULATED_BATCH,
    get_or_create_funnel,
    get_or_create_policy,
    policy_to_dict,
    triage_incoming_message,
)
from ..wechat_realtime.db_detector import detect_wechat_db_storage
from ..config import settings
from ..wechat_realtime.monitor import WECHAT_MONITOR
from .wechat import handle_self_sent

router = APIRouter(tags=["realtime"])


class StartRealtimeIn(BaseModel):
    mode: str = "encrypted_db_storage"  # encrypted_db_storage | decrypted_dir
    path: str = Field(min_length=1)
    key_hex: str = ""
    interval_sec: float = 0.3


class PolicyUpdateIn(BaseModel):
    mode: str | None = None
    whitelist: list[str] | None = None
    blacklist_keywords: list[str] | None = None
    focus_keywords: list[str] | None = None
    cooldown_minutes: int | None = None
    quiet_hours: str | None = None
    persona_notes: str | None = None


class ProactiveActionIn(BaseModel):
    action: str  # copied | handled | dismissed | snoozed
    edited_reply: str | None = None


def _item_out(it: models.ProactiveItem) -> dict[str, Any]:
    return {
        "id": it.id,
        "conversation": it.conversation,
        "sender": it.sender,
        "channel": it.channel,
        "content": it.content,
        "priority": it.priority,
        "category": it.category,
        "reason": it.reason,
        "judgment": it.judgment,
        "suggested_reply": it.suggested_reply,
        "status": it.status,
        "created_at": it.created_at.isoformat(),
        "decided_at": it.decided_at.isoformat() if it.decided_at else None,
    }


def _verdict(res: dict[str, Any]) -> dict[str, Any]:
    """研判结果 → 可放进实时事件的精简结论（工作台实时流据此显示「滤除 / 归档 / 主动关注」）。"""
    out: dict[str, Any] = {"outcome": res.get("outcome", "")}
    if res.get("reason"):
        out["reason"] = res["reason"]
    item = res.get("item")
    if item is not None:
        out.update({"item_id": item.id, "priority": item.priority, "category": item.category, "reason": item.reason})
    elif res.get("item_id"):
        out["item_id"] = res["item_id"]
    return out


def _on_realtime_messages(tenant_id: int, msgs: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """收到的消息交给 Cole 研判；老板自己发出的消息用来自动关闭对应会话的提醒。

    返回 {消息 id: 研判结论}，监听器把它附在实时事件里。
    """
    verdicts: dict[str, dict[str, Any]] = {}
    incoming = [m for m in msgs if not m.get("is_self")]
    if incoming:
        db = SessionLocal()
        try:
            for m in incoming:
                verdicts[m["id"]] = _verdict(triage_incoming_message(db, tenant_id, m))
            db.commit()
        except Exception:
            db.rollback()
            verdicts = {}
        finally:
            db.close()
    try:
        handle_self_sent(tenant_id, msgs)
    except Exception:
        pass
    return verdicts


def autostart_from_settings() -> dict[str, Any] | None:
    """backend/.env 里配置了 WECHAT_DB_STORAGE 时，后端一启动就开始只读读取。"""
    path = settings.wechat_db_storage.strip()
    if not path:
        return None
    db = SessionLocal()
    try:
        tenant = db.query(models.Tenant).filter(models.Tenant.slug == settings.wechat_tenant).first()
        if not tenant:
            raise ValueError(f"WECHAT_TENANT={settings.wechat_tenant} 对应的租户不存在")
        tenant_id = tenant.id
        key = settings.wechat_db_key.strip()
        if key:
            st = WECHAT_MONITOR.start_encrypted(tenant_id=tenant_id, db_storage_path=path, key_hex=key,
                                                on_messages=_on_realtime_messages, interval_sec=settings.wechat_interval)
        else:
            st = WECHAT_MONITOR.start_decrypted_dir(tenant_id=tenant_id, decrypted_dir=path,
                                                    on_messages=_on_realtime_messages, interval_sec=settings.wechat_interval)
        db.add(models.AuditLog(tenant_id=tenant_id, actor_id=None, actor_name="系统",
                               action="启动微信实时读取", detail=f"开机自启 · 目录={Path(path).name}"))
        db.commit()
        return st
    finally:
        db.close()


@router.get("/realtime/status")
def realtime_status(db: Session = Depends(get_db), current: models.User = Depends(get_current_user)):
    policy = get_or_create_policy(db, current.tenant_id)
    stat = get_or_create_funnel(db, current.tenant_id)
    open_count = db.query(models.ProactiveItem).filter(
        models.ProactiveItem.tenant_id == current.tenant_id,
        models.ProactiveItem.status == "open",
    ).count()
    db.commit()
    return {
        "monitor": WECHAT_MONITOR.status(),
        "funnel": {
            "total_seen": stat.total_seen,
            "ignored_count": stat.ignored_count,
            "archived_count": stat.archived_count,
            "proactive_count": stat.proactive_count,
            "open_proactive_count": open_count,
            "last_event_at": stat.last_event_at.isoformat() if stat.last_event_at else None,
        },
        "policy": policy_to_dict(policy),
    }


@router.post("/realtime/detect")
def detect_wechat_dbs(current: models.User = Depends(get_current_user)):
    accounts = detect_wechat_db_storage()
    return {"accounts": accounts, "count": len(accounts)}


@router.post("/realtime/start")
def start_realtime(body: StartRealtimeIn, db: Session = Depends(get_db), current: models.User = Depends(get_current_user)):
    try:
        if body.mode == "decrypted_dir":
            st = WECHAT_MONITOR.start_decrypted_dir(
                tenant_id=current.tenant_id,
                decrypted_dir=body.path,
                on_messages=_on_realtime_messages,
                interval_sec=body.interval_sec,
            )
        else:
            st = WECHAT_MONITOR.start_encrypted(
                tenant_id=current.tenant_id,
                db_storage_path=body.path,
                key_hex=body.key_hex,
                on_messages=_on_realtime_messages,
                interval_sec=body.interval_sec,
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    write_audit(db, current.tenant_id, current, "启动微信实时读取", f"模式={body.mode} · 目录={Path(body.path).name}")
    db.commit()
    return {"ok": True, "monitor": st}


@router.post("/realtime/stop")
def stop_realtime(db: Session = Depends(get_db), current: models.User = Depends(get_current_user)):
    st = WECHAT_MONITOR.stop()
    write_audit(db, current.tenant_id, current, "停止微信实时读取", "已停止后台只读监听")
    db.commit()
    return {"ok": True, "monitor": st}


@router.post("/realtime/simulate")
def simulate_realtime_stream(db: Session = Depends(get_db), current: models.User = Depends(get_current_user)):
    """注入一批演示实时消息（闲聊+常规+高价值），立即展示 Cole 过滤漏斗效果。"""
    stamp = int(time.time() * 1000)
    batch_stats = {"seen": 0, "ignored": 0, "archived": 0, "proactive": 0, "items": []}
    for i, raw in enumerate(SIMULATED_BATCH):
        msg = {
            **raw,
            "conversation": f"{raw['conversation']}_{stamp}",
            "external_key": f"sim:{stamp}:{i}",
        }
        res = triage_incoming_message(db, current.tenant_id, msg)
        batch_stats["seen"] += 1
        outcome = res.get("outcome")
        if outcome == "ignore":
            batch_stats["ignored"] += 1
        elif outcome == "archive":
            batch_stats["archived"] += 1
        elif outcome == "proactive" and res.get("item"):
            batch_stats["proactive"] += 1
            batch_stats["items"].append(_item_out(res["item"]))

    write_audit(
        db, current.tenant_id, current, "实时微信流研判",
        f"扫描 {batch_stats['seen']} 条：滤除 {batch_stats['ignored']} 条，归档 {batch_stats['archived']} 条，主动提醒 {batch_stats['proactive']} 条",
    )
    db.commit()
    stat = get_or_create_funnel(db, current.tenant_id)
    return {
        "ok": True,
        "batch": batch_stats,
        "funnel": {
            "total_seen": stat.total_seen,
            "ignored_count": stat.ignored_count,
            "archived_count": stat.archived_count,
            "proactive_count": stat.proactive_count,
        },
    }


@router.get("/realtime/proactive")
def list_proactive_items(status: str = "open", db: Session = Depends(get_db), current: models.User = Depends(get_current_user)):
    q = db.query(models.ProactiveItem).filter(models.ProactiveItem.tenant_id == current.tenant_id)
    if status != "all":
        q = q.filter(models.ProactiveItem.status == status)
    rows = q.order_by(models.ProactiveItem.created_at.desc()).limit(50).all()
    return [_item_out(r) for r in rows]


@router.post("/realtime/proactive/{item_id}/action")
def act_on_proactive_item(
    item_id: int,
    body: ProactiveActionIn,
    db: Session = Depends(get_db),
    current: models.User = Depends(get_current_user),
):
    if body.action not in ("copied", "handled", "dismissed", "snoozed"):
        raise HTTPException(status_code=400, detail="不支持的动作类型")
    item = db.query(models.ProactiveItem).filter(
        models.ProactiveItem.id == item_id,
        models.ProactiveItem.tenant_id == current.tenant_id,
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="主动关注事项不存在")

    if body.edited_reply is not None and body.edited_reply.strip():
        item.suggested_reply = body.edited_reply.strip()
    item.status = body.action
    item.decided_at = datetime.utcnow()

    action_label = {
        "copied": "复制回复建议",
        "handled": "标记主动事项已处理",
        "dismissed": "忽略主动提醒",
        "snoozed": "延后处理主动提醒",
    }[body.action]
    write_audit(db, current.tenant_id, current, action_label, f"{item.sender} · {item.category}")
    db.commit()
    return {"ok": True, "item": _item_out(item)}


@router.get("/realtime/policy")
def get_policy(db: Session = Depends(get_db), current: models.User = Depends(get_current_user)):
    p = get_or_create_policy(db, current.tenant_id)
    db.commit()
    return policy_to_dict(p)


@router.put("/realtime/policy")
def update_policy(body: PolicyUpdateIn, db: Session = Depends(get_db), current: models.User = Depends(get_current_user)):
    p = get_or_create_policy(db, current.tenant_id)
    if body.mode is not None:
        if body.mode not in ("off", "observe", "assist"):
            raise HTTPException(status_code=400, detail="mode 必须是 off / observe / assist")
        p.mode = body.mode
    if body.whitelist is not None:
        p.whitelist_json = json.dumps(body.whitelist, ensure_ascii=False)
    if body.blacklist_keywords is not None:
        p.blacklist_keywords_json = json.dumps(body.blacklist_keywords, ensure_ascii=False)
    if body.focus_keywords is not None:
        p.focus_keywords_json = json.dumps(body.focus_keywords, ensure_ascii=False)
    if body.cooldown_minutes is not None:
        p.cooldown_minutes = max(0, int(body.cooldown_minutes))
    if body.quiet_hours is not None:
        p.quiet_hours = body.quiet_hours.strip()
    if body.persona_notes is not None:
        p.persona_notes = body.persona_notes.strip()

    write_audit(db, current.tenant_id, current, "更新主动过滤策略", f"模式={p.mode} · 冷却={p.cooldown_minutes}分")
    db.commit()
    return policy_to_dict(p)


@router.get("/brief")
def get_morning_brief(db: Session = Depends(get_db), current: models.User = Depends(get_current_user)):
    """融合经营指标 + Cole 实时筛出的高价值主动事项，生成今日晨报。"""
    tenant = db.query(models.Tenant).filter(models.Tenant.id == current.tenant_id).first()
    cfg = load_tenant_config(tenant) if tenant else {}
    brand = cfg.get("brand", {})
    kpis = cfg.get("metrics", {}).get("kpis", [])
    regions = cfg.get("metrics", {}).get("regions", [])
    weak_region = min(regions, key=lambda r: r.get("value", 100), default=None)

    open_items = db.query(models.ProactiveItem).filter(
        models.ProactiveItem.tenant_id == current.tenant_id,
        models.ProactiveItem.status == "open",
    ).order_by(models.ProactiveItem.created_at.desc()).limit(5).all()
    stat = get_or_create_funnel(db, current.tenant_id)
    db.commit()

    return {
        "company": brand.get("company", ""),
        "boss": brand.get("boss", ""),
        "date": brand.get("date", ""),
        "top_kpis": kpis[:3],
        "weak_region": weak_region,
        "open_proactive_items": [_item_out(x) for x in open_items],
        "funnel": {
            "total_seen": stat.total_seen,
            "ignored_count": stat.ignored_count,
            "archived_count": stat.archived_count,
            "proactive_count": stat.proactive_count,
        },
    }
