"""品牌信息：供 MCP Server 格式化输出用（与网页端同源）。"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import User, Tenant
from ..deps import get_current_user
from ..assistant_engine import load_tenant_config

router = APIRouter(tags=["brand"])


@router.get("/brand")
def get_brand(db: Session = Depends(get_db), current: User = Depends(get_current_user)):
    tenant = db.query(Tenant).filter(Tenant.id == current.tenant_id).first()
    cfg = load_tenant_config(tenant)
    brand = cfg.get("brand", {})
    return {
        "company": brand.get("company", tenant.name),
        "workbench": brand.get("workbench", "老板智能工作台"),
        "botName": cfg.get("assistant", {}).get("botName", "分身"),
    }
