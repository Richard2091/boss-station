"""草稿 L2 确认闭环：列出待确认 / 确认发送 / 放弃。

这是安全闸门：只有 confirm 才会更新消息流并写审计。
"""
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import User, Draft, Message
from ..deps import get_current_user, write_audit
from ..schemas import DraftSimpleOut, ActionOut

router = APIRouter(tags=["drafts"])


def _out(d: Draft) -> DraftSimpleOut:
    return DraftSimpleOut(id=d.id, text=d.text, target=d.target, status=d.status, created_at=d.created_at)


@router.get("/drafts", response_model=list[DraftSimpleOut])
def list_drafts(db: Session = Depends(get_db), current: User = Depends(get_current_user)):
    rows = db.query(Draft).filter(
        Draft.tenant_id == current.tenant_id,
        Draft.status == "pending",
    ).order_by(Draft.created_at.desc()).all()
    return [_out(d) for d in rows]


@router.post("/drafts/{draft_id}/confirm", response_model=ActionOut)
def confirm_draft(draft_id: int, db: Session = Depends(get_db), current: User = Depends(get_current_user)):
    d = db.query(Draft).filter(Draft.id == draft_id, Draft.tenant_id == current.tenant_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="草稿不存在")
    if d.status != "pending":
        raise HTTPException(status_code=400, detail=f"草稿已处理（{d.status}）")

    d.status = "confirmed"
    d.decided_at = datetime.utcnow()

    # 落消息流：写入已发送回复
    if d.message_id:
        msg = db.query(Message).filter(Message.id == d.message_id, Message.tenant_id == current.tenant_id).first()
        if msg:
            msg.replied = True
            msg.reply_text = d.text

    write_audit(db, current.tenant_id, current, "发送消息", f"收件人：{d.target}")
    db.commit()
    return {"ok": True, "message": "草稿已确认发送，操作已记入审计日志"}


@router.post("/drafts/{draft_id}/reject", response_model=ActionOut)
def reject_draft(draft_id: int, db: Session = Depends(get_db), current: User = Depends(get_current_user)):
    d = db.query(Draft).filter(Draft.id == draft_id, Draft.tenant_id == current.tenant_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="草稿不存在")
    if d.status != "pending":
        raise HTTPException(status_code=400, detail=f"草稿已处理（{d.status}）")

    d.status = "rejected"
    d.decided_at = datetime.utcnow()
    write_audit(db, current.tenant_id, current, "放弃草稿", f"对象：{d.target}")
    db.commit()
    return {"ok": True, "message": "已放弃该草稿"}
