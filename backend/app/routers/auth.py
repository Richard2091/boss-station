"""登录鉴权。"""
import re

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session
from ..config import settings
from ..database import get_db
from ..models import User, Tenant
from ..schemas import LoginIn, LoginOut
from ..security import verify_password, create_access_token

router = APIRouter(tags=["auth"])

_LOOPBACK_CLIENTS = {"127.0.0.1", "::1"}
_LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost"}
_LOCAL_ORIGIN = re.compile(r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$")


def _login_out(user: User, tenant_slug: str = "") -> dict:
    return {
        "access_token": create_access_token(str(user.id)),
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "tenant_id": user.tenant_id,
            "username": user.username,
            "display_name": user.display_name,
            "role": user.role,
            "tenant": tenant_slug,  # 工作台按租户自动切到对应的行业模板
        },
    }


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
    tenant = db.get(Tenant, user.tenant_id)
    return _login_out(user, tenant.slug if tenant else "")


def is_local_request(request: Request) -> bool:
    """只认本机浏览器里的本机页面：

    - 连接来自回环地址（局域网其他机器不行）；
    - Host 是 127.0.0.1 / localhost（挡 DNS 重绑定）；
    - 带 Origin 时必须是本机页面（挡外部网站在老板浏览器里跨域偷调）。
    本机其他程序本来就能读 backend/.env，这里不额外放大风险。
    """
    client = request.client.host if request.client else ""
    if client not in _LOOPBACK_CLIENTS:
        return False
    host = (request.headers.get("host") or "").strip()
    host = host[1:host.find("]")] if host.startswith("[") else host.rsplit(":", 1)[0]
    if host.lower() not in _LOOPBACK_HOSTS:
        return False
    origin = request.headers.get("origin")
    return origin is None or bool(_LOCAL_ORIGIN.match(origin))


class LocalSessionIn(BaseModel):
    tenant: str | None = None


@router.post("/auth/local-session", response_model=LoginOut)
def local_session(request: Request, payload: LocalSessionIn | None = None, db: Session = Depends(get_db)):
    """本机工作台免密会话：一键安装后密码是随机的，本机打开的工作台用它拿令牌，不用把密码写进网页。"""
    if not settings.local_session or not is_local_request(request):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="仅限本机工作台使用")
    slug = (payload.tenant if payload and payload.tenant else "") or settings.wechat_tenant or "default"
    tenant = db.query(Tenant).filter(Tenant.slug == slug).first()
    if not tenant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="租户不存在")
    user = (db.query(User)
            .filter(User.tenant_id == tenant.id, User.is_active.is_(True), User.role == "boss")
            .order_by(User.id).first())
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="该租户没有可用的老板账号")
    return _login_out(user, tenant.slug)
