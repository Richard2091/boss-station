"""分身回答引擎（阶段二：规则驱动，接口预留 LLM）。

- 规则来自 tenant.config_json 的 assistant.rules（与前端 config.js 同构）
- 命中带 draft 的规则 → 生成草稿落库
- 后续阶段四把 get_response 换成 LLM + RAG，路由层不用改
"""
import json


def get_response(question: str, tenant_config: dict) -> dict:
    assistant = (tenant_config or {}).get("assistant", {})
    for rule in assistant.get("rules", []):
        if any(k in question for k in rule.get("match", [])):
            return {
                "answer": rule.get("answer", ""),
                "sources": rule.get("sources", []),
                "draft": rule.get("draft"),
            }
    fb = assistant.get("fallback", {})
    return {"answer": fb.get("answer", "这个问题我需要先确认数据来源。"), "sources": fb.get("sources", [])}


def load_tenant_config(tenant) -> dict:
    try:
        return json.loads(tenant.config_json) if tenant.config_json else {}
    except Exception:
        return {}
