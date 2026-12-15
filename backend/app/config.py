"""配置：开发默认 SQLite（零外部服务），生产切 PostgreSQL 只改 DATABASE_URL。"""
from pydantic_settings import BaseSettings, SettingsConfigDict

# 代码默认值与 .env.example 中的占位值：启动时若仍是这些值会打印告警
INSECURE_SECRET_KEYS = {"dev-secret-change-me-in-production", "change-this-in-production"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # 默认 SQLite，便于本地零依赖跑通；生产设为 postgresql://user:pwd@host:5432/db
    database_url: str = "sqlite:///./boss_workbench.db"
    secret_key: str = "dev-secret-change-me-in-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 720
    cors_origins: str = "http://localhost:8123,http://127.0.0.1:8123,http://localhost:8000,http://127.0.0.1:8000,null"
    # 本机工作台免密会话（/api/auth/local-session）：只接受本机回环连接 + 本机页面；多人共用的服务器上设 false
    local_session: bool = True
    # 后端同源提供前端页面（一键安装模式，打开 http://127.0.0.1:8000 即是工作台）；只放行项目根目录下白名单后缀的文件
    serve_frontend: bool = True

    # ---- 微信只读读取（可选）：配置了 WECHAT_DB_STORAGE 就在后端启动时自动开始读取 ----
    # 加密库：WECHAT_DB_STORAGE=...\xwechat_files\wxid_xxx\db_storage，WECHAT_DB_KEY=64 位十六进制密钥
    # 已解密目录：WECHAT_DB_STORAGE 指向解密后的目录，WECHAT_DB_KEY 留空
    wechat_db_storage: str = ""
    wechat_db_key: str = ""
    wechat_tenant: str = "default"  # 读取到的消息归属哪个租户（slug）
    wechat_interval: float = 0.3  # 轮询间隔（秒）
    wechat_hooks_file: str = "wechat_hooks.json"  # 相对 backend/ 目录
    wechat_events_log: str = "logs/wechat_hooks.jsonl"

    @property
    def cors_list(self):
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
