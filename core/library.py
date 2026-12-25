"""工作台内置指南、用户授权的本机资料和经营指标。仅使用标准库。"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import io
import json
import re
import time
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from . import DATA, LOCAL_ONLY, store

GUIDES = {
    "start": ("第一次使用工作台", "在首页点「查看今日晨报」，再点「复制晨报指令」，粘贴到工作助手的本机对话中。助手会读取本机的日程、待办、草稿和已记录的经营数据。首次使用时，可以先请助手登记一场会议。"),
    "agenda": ("日程与待办怎么记", "告诉工作助手日期、时间和事项，例如“明天上午九点到十点开经营会，帮我记下”。安排只记在这台电脑上，时间冲突会提示您。不会发出会议邀请。"),
    "reports": ("如何导入经营报表", "将需要分析的报表交给工作助手，核对指标、数值、单位、期间、口径和来源。您确认后再入库。查询时可指定期间，同名指标的不同单位与口径分开保存。"),
    "knowledge": ("如何建立公司知识库", "将有权使用的资料交给工作助手，说明希望记住的内容。核对整理后的标题、分类、正文和来源后再保存。查询可用标题或原文关键词，也可以按编号更正、移除。"),
    "drafts": ("草稿确认后会自动发送吗", "不会。委托工作助手起草时，请说明对象和目的。确认只记录定稿状态，放弃会关闭草稿。最终发送由您本人完成。"),
    "intel": ("怎样更新行业情报", "工作助手可以在有联网权限时检索公开资料，也能整理您提供的材料。行情应附日期、单位和来源。看板只显示已记录的内容，不会自行联网或定时抓取。"),
    "privacy": ("资料保存在哪里", "工作台文件保存在当前用户的本机目录。看板只读。交给工作助手的文字和附件由其按账号和服务设置处理。不要提交密码、密钥或未经授权的敏感材料。"),
}


def _now() -> str:
    return time.strftime("%Y-%m-%d %H:%M:%S")


@store.transaction()
def initialize() -> dict[str, Any]:
    from . import agenda, intel
    defaults = {"state.json": store.STATE_DEFAULT, "config.json": store.CONFIG_DEFAULT,
                "knowledge.json": store.KNOWLEDGE_DEFAULT, "agenda.json": agenda.AGENDA_DEFAULT,
                "intel.json": intel.INTEL_DEFAULT}
    if not LOCAL_ONLY:
        from . import triage
        defaults["stats.json"] = triage.LIFETIME_DEFAULT
    loaded = {name: store._read(DATA / name, default) for name, default in defaults.items()}
    (DATA / "logs").mkdir(mode=0o700, exist_ok=True)
    kb = loaded["knowledge.json"]
    docs = kb["documents"]
    existing = {doc.get("id"): doc for doc in docs}
    changed = False
    for key, (title, content) in GUIDES.items():
        ident = "guide-" + key
        guide = {"id": ident, "title": title, "content": content, "category": "使用指南",
                 "source": "工作台内置指南", "builtin": True}
        if ident not in existing:
            docs.append(guide)
            changed = True
        elif existing[ident].get("builtin") and existing[ident] != guide:
            existing[ident].update(guide)
            changed = True
    for name, value in loaded.items():
        if not (DATA / name).exists() or (name == "knowledge.json" and changed):
            store._write_atomic(DATA / name, value)
    return {"ok": True, "guides": sum(bool(d.get("builtin")) for d in docs),
            "documents": len(docs), "files": [str(DATA / name) for name in defaults]}


def _string(value: Any, name: str, limit: int = 200) -> str:
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit or "\x00" in value:
        raise ValueError(f"{name}须为 1 至 {limit} 字的有效文本")
    return value.strip()


def _read_file(path: str, suffixes: tuple[str, ...], size: int = 2_000_000) -> str:
    p = Path(path).expanduser()
    if not p.is_file() or p.suffix.lower() not in suffixes or p.stat().st_size > size:
        raise ValueError("请选择有效文件（" + "、".join(suffixes) + f"），最大 {size // 1000} 千字节")
    try:
        return p.read_text(encoding="utf-8-sig")
    except UnicodeError as exc:
        raise ValueError("请将文件保存为 UTF-8 编码后重试") from exc


def find_documents(query: str = "", category: str = "") -> list[dict[str, Any]]:
    docs = store.load_knowledge()["documents"]
    q = (query or "").strip().casefold()
    return [d for d in reversed(docs) if (not category or d.get("category") == category)
            and (not q or any(q in str(d.get(k, "")).casefold() for k in ("title", "content", "category", "source")))]


def _save_knowledge(kb: dict[str, Any], action: str, ident: str) -> None:
    # 先确认操作记录可读。旧资料的自定义编号可能是文件名或标题，不写入日志。
    state = store.load_state()
    detail = ident if re.fullmatch(r"k-(?:[0-9]+-)*[0-9]+", ident) else "1 份"
    store.save_knowledge(kb)
    store.append_audit(action, detail, state=state)


@store.transaction()
def knowledge(a: Any) -> dict[str, Any]:
    if a.id is not None and not a.id.strip():
        raise ValueError("资料编号不能为空")
    if a.action == "list":
        docs = find_documents(a.query, a.category)
        if a.id:
            docs = [d for d in docs if d.get("id") == a.id]
        return {"count": len(docs), "documents": docs[:max(1, min(a.limit, 100))]}
    kb = store.load_knowledge()
    docs = kb["documents"]
    current = next((d for d in docs if a.id and d.get("id") == a.id), None)
    if a.action in ("update", "remove"):
        if not current or current.get("builtin"):
            raise ValueError("请指定一份可编辑的公司资料编号，内置指南受保护")
        if a.action == "remove":
            if a.preview or not a.apply:
                return {"ok": True, "preview": True, "title": current.get("title"), "id": a.id}
            docs.remove(current)
            _save_knowledge(kb, "移除公司资料", a.id)
            return {"ok": True, "removed": a.id}
    elif a.id:
        raise ValueError("新增资料无需编号，修订请使用更新操作")
    if a.file and a.text is not None:
        raise ValueError("请在正文和文件中选择一种输入方式")
    content = _read_file(a.file, (".txt", ".md"), 500_000) if a.file else a.text
    old = current or {}
    entry = {"title": _string(a.title if a.title is not None else old.get("title"), "标题"),
             "source": _string(a.source if a.source is not None else old.get("source"), "来源", 500),
             "category": _string(a.category if a.category is not None else old.get("category", "公司资料"), "分类", 60),
             "content": _string(content if content is not None else old.get("content"), "正文", 100_000)}
    for doc in docs:
        if doc is not current and not doc.get("builtin") and all(doc.get(k) == entry[k] for k in ("title", "category", "source")):
            if doc.get("content") != entry["content"]:
                raise ValueError(f"同名资料已存在，请核对后按编号 {doc.get('id')} 更新")
            return {"ok": True, "duplicate": True, "id": doc["id"]}
    if a.preview or (a.action == "update" and not a.apply):
        return {"ok": True, "preview": True, "document": entry}
    if current and all(current.get(k) == v for k, v in entry.items()):
        return {"ok": True, "unchanged": True, "id": current["id"], "title": current["title"], "source": current["source"]}
    if not current:
        seq = max(int(kb.get("last_id", 0)) + 1, int(store.next_id(docs, "k").split("-")[-1]))
        kb["last_id"] = seq
        current = {"id": f"k-{seq:04d}", "created_at": _now()}
        docs.append(current)
    current.update(entry, updated_at=_now())
    _save_knowledge(kb, "新增公司资料" if a.action == "add" else "更新公司资料", current["id"])
    return {"ok": True, "id": current["id"], "title": current["title"], "source": current["source"]}


FIELDS = {"指标": "label", "数值": "value", "单位": "unit", "期间": "period", "口径": "basis", "来源": "source"}


def _number(value: Any) -> str:
    try:
        raw = str(value).strip()
        if not re.fullmatch(r"[+-]?(?:\d{1,18}|\d{1,3}(?:,\d{3}){1,5})(?:\.\d{1,10})?", raw):
            raise InvalidOperation
        number = Decimal(raw.replace(",", ""))
    except InvalidOperation as exc:
        raise ValueError("数值应为有限十进制数字，请将单位和百分号单列") from exc
    return format(number.normalize(), "f") if number else "0"


def _period(value: Any) -> str:
    s = _string(value, "期间", 10).upper()
    if not re.fullmatch(r"[12]\d{3}(?:-Q[1-4]|-\d{2}(?:-\d{2})?)?", s):
        raise ValueError("期间请用年、季度、月或日，例如 2026、2026-Q1、2026-01、2026-01-31")
    if "Q" not in s:
        dt.date.fromisoformat(s + {4: "-01-01", 7: "-01", 10: ""}[len(s)])
    return s


def _read_report(path: str) -> list[dict[str, str]]:
    text = _read_file(path, (".csv", ".json"))
    if path.lower().endswith(".csv"):
        reader = csv.DictReader(io.StringIO(text), strict=True)
        if not reader.fieldnames or len(set(reader.fieldnames)) != len(reader.fieldnames):
            raise ValueError("报表表头缺失或重复")
        raw = list(reader)
    else:
        raw = json.loads(text, parse_float=Decimal)
        if isinstance(raw, dict):
            raw = raw.get("rows")
    if not isinstance(raw, list) or not 1 <= len(raw) <= 5000:
        raise ValueError("一次请导入 1 至 5000 行报表")
    rows = []
    seen = set()
    for i, item in enumerate(raw, 1):
        try:
            if not isinstance(item, dict) or set(item) not in (set(FIELDS), set(FIELDS.values())):
                raise ValueError("需要六列，依次为指标、数值、单位、期间、口径、来源")
            row = {key: item.get(name, item.get(key)) for name, key in FIELDS.items()}
            row["value"] = _number(row["value"])
            row["period"] = _period(row["period"])
            for name, key in FIELDS.items():
                if key not in ("value", "period"):
                    row[key] = _string(row[key], name, 300 if key in ("basis", "source") else 60)
            key = _key(row)
            if key in seen:
                raise ValueError("同一指标、单位、期间和口径重复，请先合并核对")
            seen.add(key)
            rows.append(row)
        except ValueError as exc:
            raise ValueError(f"第 {i} 条记录有误，{exc}") from exc
    return rows


def _frequency(period: str) -> str:
    return "季度" if "Q" in period else {4: "年度", 7: "月度", 10: "日度"}[len(period)]


def _key(row: dict) -> tuple:
    return tuple(row[k] for k in ("label", "unit", "basis", "period"))


def _rebuild(metrics: dict, values: list[dict]) -> None:
    series: dict[tuple, list] = {}
    for row in sorted(values, key=lambda r: r["period"]):
        series.setdefault((*_key(row)[:3], _frequency(row["period"])), []).append(row)
    previous = [k for k in metrics.get("kpis", []) if not k.get("from_report")]
    kpis = []
    for (label, unit, basis, _), rows in series.items():
        r = rows[-1]
        k = {"label": label, "value": r["value"] + unit, "unit": unit, "period": r["period"], "basis": basis,
             "source": r["source"], "foot": f"{r['period']} · {basis} · {r['source']}", "from_report": True,
             "spark": [float(x["value"]) for x in rows[-24:]], "periods": [x["period"] for x in rows[-24:]]}
        if len(rows) > 1 and Decimal(rows[-2]["value"]) > 0:
            diff = (Decimal(r["value"]) / Decimal(rows[-2]["value"]) - 1) * 100
            k.update(change=f"较 {rows[-2]['period']} {diff:+.2f}%", dir="down" if diff < 0 else "up" if diff > 0 else "flat")
        kpis.append(k)
    metrics["kpis"] = kpis + previous


@store.transaction()
def import_report(a: Any) -> dict[str, Any]:
    if not a.file:
        raise ValueError("请提供要导入的报表文件")
    rows = _read_report(a.file)
    state = store.load_state()
    vals = {_key(row): row for row in state.get("report_rows", [])}
    new = [r for r in rows if _key(r) not in vals]
    updates = [r for r in rows if _key(r) in vals and vals[_key(r)] != r]
    digest = hashlib.sha256(json.dumps([rows, [vals.get(_key(r)) for r in rows]], ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    result = {"ok": True, "preview": not a.apply, "added": len(new), "changed": len(updates),
              "unchanged": len(rows) - len(new) - len(updates), "digest": digest, "rows": rows[:20],
              "row_count": len(rows), "sources": sorted({r["source"] for r in rows})}
    if not a.apply:
        result["replacements"] = [{"before": vals[_key(r)], "after": r} for r in updates[:20]]
        return result
    if a.digest and a.digest != digest:
        raise ValueError("上次预览后报表或本机记录已发生变化，请重新预览")
    if updates and not (a.replace and a.digest):
        raise ValueError("有已保存的数值或来源会改变，请核对差异后带预览指纹明确批准替换")
    if new or updates:
        vals.update({_key(r): r for r in rows})
        state["report_rows"] = list(vals.values())
        _rebuild(state["metrics"], state["report_rows"])
        sources = state["data_sources"]
        names = {s["name"] for s in sources}
        for source in result["sources"]:
            if source not in names:
                sources.append({"name": source, "kind": "report", "id": store.next_id(sources, "s"), "created_at": _now()})
        store.append_audit("导入经营报表", f"新增 {len(new)} 条，更新 {len(updates)} 条", state=state)
    return result


def answer(question: str, state: dict) -> dict[str, Any] | None:
    q = _string(question, "问题", 1000).casefold()
    query = re.sub(r"(请问|请帮我|查一下|帮我查|是多少|多少|是什么|是谁|吗|呢|[？?。，\s])", "", q)
    period = re.search(r"[12]\d{3}(?:-q[1-4]|-\d{2}(?:-\d{2})?)?", q)
    matches = [r for r in state.get("report_rows", []) if r["label"].casefold() in q]
    if matches:
        if period:
            matches = [r for r in matches if r["period"] == period[0].upper()]
        else:
            groups = {}
            for r in sorted(matches, key=lambda v: v["period"]):
                groups[(*_key(r)[:3], _frequency(r["period"]))] = r
            matches = list(groups.values())
        if not matches:
            return {"answer": "没有该期间的记录，请核对报表期间。", "sources": []}
        return {"answer": "\n".join(f"{r['period']} {r['label']} {r['value']}{r['unit']}（{r['basis']}，来源为{r['source']}）" for r in matches[:15]),
                "sources": list(dict.fromkeys(r["source"] for r in matches[:15])), "count": len(matches)}
    if not query:
        return None
    docs = find_documents(query)
    if not docs:
        docs = [d for d in find_documents() if d.get("title") and d["title"].casefold() in q]
    if docs:
        doc = docs[0]
        body = doc.get("content", "")
        start = max(0, body.casefold().find(query) - 120)
        return {"answer": f"《{doc['title']}》\n" + body[start:start+1200], "sources": [doc.get("source") or doc["title"]],
                "matches": [{"id": d.get("id"), "title": d.get("title")} for d in docs[:8]]}
    return None
