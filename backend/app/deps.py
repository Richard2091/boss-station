"""依赖注入：登录鉴权、当前用户、租户隔离、审计写入。"""
from fastapi import Depends, HTTPException, Query, status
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


def get_current_user_sse(
    token: str = Depends(oauth2_scheme),
    access_token: str | None = Query(None, description="浏览器 EventSource 无法带请求头时用"),
    db: Session = Depends(get_db),
) -> User:
    """SSE 专用：除 Authorization 头外，也接受 ?access_token= 查询参数。"""
    return get_current_user(token or access_token, db)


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
