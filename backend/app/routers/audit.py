"""审计留痕：按租户隔离，倒序。"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import User, AuditLog
from ..deps import get_current_user
from ..schemas import AuditOut

router = APIRouter(tags=["audit"])


@router.get("/audit", response_model=list[AuditOut])
def list_audit(db: Session = Depends(get_db), current: User = Depends(get_current_user)):
    rows = db.query(AuditLog).filter(AuditLog.tenant_id == current.tenant_id).order_by(AuditLog.created_at.desc()).all()
    return [
        AuditOut(id=a.id, actor_name=a.actor_name, action=a.action, detail=a.detail, created_at=a.created_at)
        for a in rows
    ]
