"""依赖注入：登录鉴权、当前用户、租户隔离、审计写入。"""
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
from .database import get_db
from .models import User, AuditLog
from .security import decode_access_token

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


def get_current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> User:
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未登录")
    sub = decode_access_token(token)
    if not sub or not sub.isdigit():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="登录已失效")
    user = db.query(User).filter(User.id == int(sub), User.is_active.is_(True)).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户不存在")
    return user


def write_audit(db: Session, tenant_id: int, actor: User, action: str, detail: str | None = None):
    """统一审计写入点，所有会写的操作都调用它。"""
    log = AuditLog(
        tenant_id=tenant_id,
        actor_id=actor.id,
        actor_name=actor.display_name or actor.username,
        action=action,
        detail=detail,
    )
    db.add(log)
    db.flush()
    return log
