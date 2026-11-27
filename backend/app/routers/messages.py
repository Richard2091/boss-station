"""消息流：按租户隔离。"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import User, Message
from ..deps import get_current_user
from ..schemas import MessageOut

router = APIRouter(tags=["messages"])


@router.get("/messages", response_model=list[MessageOut])
def list_messages(db: Session = Depends(get_db), current: User = Depends(get_current_user)):
    rows = db.query(Message).filter(Message.tenant_id == current.tenant_id).order_by(Message.created_at).all()
    return [
        MessageOut(
            id=m.id, sender=m.sender, channel=m.channel, content=m.content,
            source=m.source, replied=m.replied, reply_text=m.reply_text, created_at=m.created_at,
        )
        for m in rows
    ]
