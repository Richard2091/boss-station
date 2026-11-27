"""知识库检索（阶段二：关键词检索，阶段四换向量 RAG）。"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import User, Document
from ..deps import get_current_user

router = APIRouter(tags=["knowledge"])


@router.get("/knowledge")
def list_documents(category: str | None = None, q: str | None = None,
                   db: Session = Depends(get_db), current: User = Depends(get_current_user)):
    query = db.query(Document).filter(Document.tenant_id == current.tenant_id)
    if category:
        query = query.filter(Document.category == category)
    if q:
        like = f"%{q}%"
        query = query.filter(
            (Document.title.like(like)) | (Document.content.like(like)) | (Document.category.like(like))
        )
    rows = query.order_by(Document.id).all()
    return [
        {
            "id": d.id, "title": d.title, "category": d.category,
            "meta": d.meta, "content": d.content,
        }
        for d in rows
    ]
