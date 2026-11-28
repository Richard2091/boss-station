"""数字分身问答：回答 + 来源 + 可选草稿（草稿落库，状态 pending）。"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import User, Tenant, Draft, Message
from ..deps import get_current_user
from ..schemas import ChatIn, ChatOut, DraftOut
from ..assistant_engine import get_response, load_tenant_config

router = APIRouter(tags=["assistant"])


@router.post("/chat", response_model=ChatOut)
def chat(payload: ChatIn, db: Session = Depends(get_db), current: User = Depends(get_current_user)):
    tenant = db.query(Tenant).filter(Tenant.id == current.tenant_id).first()
    tenant_config = load_tenant_config(tenant)
    resp = get_response(payload.question, tenant_config)

    draft_out = None
    if resp.get("draft"):
        d = resp["draft"]
        msg_id = None
        stream_idx = d.get("streamIdx")
        if stream_idx is not None:
            msgs = db.query(Message).filter(Message.tenant_id == current.tenant_id).order_by(Message.id).all()
            if isinstance(stream_idx, int) and 0 <= stream_idx < len(msgs):
                msg_id = msgs[stream_idx].id
            elif msgs:
                msg_id = msgs[0].id
        draft = Draft(
            tenant_id=current.tenant_id,
            text=d.get("text", ""),
            target=d.get("target", ""),
            source=d.get("source"),
            status="pending",
            message_id=msg_id,
            created_by=current.id,
        )
        db.add(draft)
        db.flush()
        draft_out = DraftOut(
            id=draft.id, text=draft.text, target=draft.target,
            source=draft.source, status=draft.status, created_at=draft.created_at,
        )
        db.commit()  # 必须提交，否则会话关闭时草稿被回滚

    return ChatOut(answer=resp["answer"], sources=resp.get("sources", []), draft=draft_out)
