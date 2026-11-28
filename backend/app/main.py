"""老板智能工作台后端 · FastAPI 入口。

阶段一：地基（鉴权 + 租户隔离 + 审计）
阶段二：业务 API（指标 / 分身 / 草稿 L2 / 消息 / 审计 / 知识库）
"""
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .config import settings, INSECURE_SECRET_KEYS
from . import models
from .database import engine
from .routers import auth, metrics, assistant, drafts, messages, audit, knowledge, brand, realtime

if settings.secret_key in INSECURE_SECRET_KEYS:
    logging.getLogger("uvicorn.error").warning(
        "SECRET_KEY 仍是默认值，JWT 可被伪造。仅限本地演示；部署前请在 backend/.env 中设置随机 SECRET_KEY。"
    )

models.Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="老板智能工作台 API",
    description="阶段 1+2 后端骨架：鉴权、租户隔离、审计、业务闭环",
    version="0.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_list,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PREFIX = "/api"
app.include_router(auth.router, prefix=PREFIX)
app.include_router(brand.router, prefix=PREFIX)
app.include_router(metrics.router, prefix=PREFIX)
app.include_router(assistant.router, prefix=PREFIX)
app.include_router(drafts.router, prefix=PREFIX)
app.include_router(messages.router, prefix=PREFIX)
app.include_router(audit.router, prefix=PREFIX)
app.include_router(knowledge.router, prefix=PREFIX)
app.include_router(realtime.router, prefix=PREFIX)


@app.get("/health")
def health():
    return {"status": "ok", "version": "0.2.0"}
