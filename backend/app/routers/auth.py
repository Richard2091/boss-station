"""登录鉴权。"""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import User, Tenant
from ..schemas import LoginIn, LoginOut
from ..security import verify_password, create_access_token

router = APIRouter(tags=["auth"])


@router.post("/auth/login", response_model=LoginOut)
def login(payload: LoginIn, db: Session = Depends(get_db)):
    query = db.query(User).filter(User.username == payload.username, User.is_active.is_(True))
    if payload.tenant:
        tenant = db.query(Tenant).filter(Tenant.slug == payload.tenant).first()
        if not tenant:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="租户不存在")
        query = query.filter(User.tenant_id == tenant.id)
    user = query.first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户名或密码错误")
    token = create_access_token(str(user.id))
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "tenant_id": user.tenant_id,
            "username": user.username,
            "display_name": user.display_name,
            "role": user.role,
        },
    }
