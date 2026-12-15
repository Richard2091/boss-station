"""老板智能工作台后端 · FastAPI 入口。

阶段一：地基（鉴权 + 租户隔离 + 审计）
阶段二：业务 API（指标 / 分身 / 草稿 L2 / 消息 / 审计 / 知识库）
"""
import logging
import re
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from .config import settings, INSECURE_SECRET_KEYS
from . import models
from .database import engine
from .routers import auth, metrics, assistant, drafts, messages, audit, knowledge, brand, realtime, wechat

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
app.include_router(wechat.router, prefix=PREFIX)


@app.on_event("startup")
def _wechat_autostart():
    try:
        st = realtime.autostart_from_settings()
        if st:
            logging.getLogger("uvicorn.error").info("微信只读读取已自启：账号 %s", st.get("account"))
    except Exception as exc:  # 配置错了不影响后端其余功能
        logging.getLogger("uvicorn.error").warning("微信只读读取自启失败：%s", exc)


@app.on_event("shutdown")
def _wechat_shutdown():
    realtime.WECHAT_MONITOR.stop()


@app.get("/health")
def health():
    return {"status": "ok", "version": "0.2.0"}


# ---------- 同源提供前端（一键安装模式） ----------
# 只放行项目根目录（backend 的上一级）下、文件名和后缀都在白名单里的顶层文件：
# 不进子目录（backend/.env、数据库、日志都碰不到），不放行 .md/.json/.py/.db 等。
FRONTEND_DIR = Path(__file__).resolve().parents[2]
_FRONTEND_FILE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:html|js|css|svg|png|ico|webp|jpe?g|woff2?)$")
_NO_CACHE = {"Cache-Control": "no-cache"}


def _frontend_file(name: str) -> FileResponse:
    if not settings.serve_frontend or not _FRONTEND_FILE.match(name):
        raise HTTPException(status_code=404)
    path = (FRONTEND_DIR / name).resolve()
    if path.parent != FRONTEND_DIR or not path.is_file():
        raise HTTPException(status_code=404)
    return FileResponse(path, headers=_NO_CACHE)


@app.get("/", include_in_schema=False)
def frontend_index():
    return _frontend_file("index.html")


@app.get("/boss-env.js", include_in_schema=False)
def frontend_env():
    """覆盖仓库里的静态 boss-env.js：告诉页面"我是后端同源打开的"，API 直接走当前地址。"""
    if not settings.serve_frontend:
        raise HTTPException(status_code=404)
    js = ("window.BOSS_SERVED_BY_BACKEND = true;\n"
          "window.LOCAL_API_BASE = location.origin;\n")
    return Response(js, media_type="application/javascript", headers=_NO_CACHE)


@app.get("/{name}", include_in_schema=False)
def frontend_static(name: str):
    return _frontend_file(name)
