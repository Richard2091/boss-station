"""经营指标：KPI / 趋势 / 大区达成，按租户隔离。"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import Metric, User
from ..deps import get_current_user
import json

router = APIRouter(tags=["metrics"])


@router.get("/metrics")
def get_metrics(db: Session = Depends(get_db), current: User = Depends(get_current_user)):
    rows = db.query(Metric).filter(Metric.tenant_id == current.tenant_id).order_by(Metric.category, Metric.sort_order).all()
    result = {"kpis": [], "trend": {}, "regions": []}
    for r in rows:
        value = json.loads(r.value_json)
        if r.category == "kpi":
            result["kpis"].append({"label": r.label, **value})
        elif r.category == "trend":
            result["trend"][r.key] = value
        elif r.category == "region":
            result["regions"].append({"name": r.label, **value})
    return result
