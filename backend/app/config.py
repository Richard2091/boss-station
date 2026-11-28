"""配置：开发默认 SQLite（零外部服务），生产切 PostgreSQL 只改 DATABASE_URL。"""
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # 默认 SQLite，便于本地零依赖跑通；生产设为 postgresql://user:pwd@host:5432/db
    database_url: str = "sqlite:///./boss_workbench.db"
    secret_key: str = "dev-secret-change-me-in-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 720
    cors_origins: str = "http://localhost:8123,http://127.0.0.1:8123,http://localhost:8000,http://127.0.0.1:8000,null"

    @property
    def cors_list(self):
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
