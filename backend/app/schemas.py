"""Pydantic 请求/响应模型。"""
from datetime import datetime
from pydantic import BaseModel, Field


class LoginIn(BaseModel):
    username: str
    password: str
    tenant: str | None = None  # 租户 slug，多租户时用于定位用户；不填取默认租户


class LoginOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict


class ChatIn(BaseModel):
    question: str = Field(min_length=1)


class SourceOut(BaseModel):
    name: str


class DraftOut(BaseModel):
    id: int
    text: str
    target: str
    source: str | None = None
    status: str
    created_at: datetime


class ChatOut(BaseModel):
    answer: str
    sources: list[str] = []
    draft: DraftOut | None = None


class DraftSimpleOut(BaseModel):
    id: int
    text: str
    target: str
    status: str
    created_at: datetime


class MessageOut(BaseModel):
    id: int
    sender: str
    channel: str
    content: str
    source: str | None = None
    replied: bool
    reply_text: str | None = None
    created_at: datetime


class AuditOut(BaseModel):
    id: int
    actor_name: str
    action: str
    detail: str | None = None
    created_at: datetime


class ActionOut(BaseModel):
    ok: bool
    message: str
