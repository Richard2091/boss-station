"""本机情报库（data/intel.json）：每日新闻简报、行业情报、行情序列。

情报来自公开网页，由 WorkBuddy 联网检索后用 cli.py 记进来；本模块只负责落盘与去重。
硬规矩：没有来源的条目、没有来源或日期的行情一律不收，宁缺毋编。
单独一个文件：不和常驻服务频繁改写的 state.json 抢写。
"""
from __future__ import annotations

import datetime as dt
import json
import math
import re
import time
from pathlib import Path
from typing import Any

from . import store

KINDS = ("news", "industry")
KIND_CN = {"news": "全球及印尼要闻", "industry": "地产及矿产情报"}
SECTORS = ("indonesia", "global", "china", "property", "mining", "policy", "fx", "chamber", "other")
SECTOR_CN = {
    "indonesia": "印尼", "global": "全球", "china": "中国", "property": "地产", "mining": "矿产",
    "policy": "政策", "fx": "汇率", "chamber": "侨社", "other": "其他",
}
IMPACTS = ("high", "mid", "low")
_IMPACT_RANK = {"high": 2, "mid": 1, "low": 0}

DEFAULT_TOPICS: dict[str, list[str]] = {
    "news": [
        "印尼政经与政策（总统府、经济统筹部、投资部、财政部）",
        "中印尼关系与双边合作",
        "全球宏观：美联储与美元、中国经济、地缘冲突",
        "汇率：美元/印尼盾、人民币/印尼盾",
        "印尼安全、示威、自然灾害与公共假日",
    ],
    "industry": [
        "印尼房地产：BI 利率与按揭、雅加达及新首都 IKN、土地与 HGB 政策",
        "中国房地产政策与房企动态",
        "镍：HPM 基准价、LME 镍价、冶炼与出口政策",
        "煤炭：HBA 基准价、DMO 国内市场义务、出口",
        "矿业法规：ESDM、RKAB 审批、IUP 许可、版税",
    ],
}

INTEL_DEFAULT: dict[str, Any] = {"schema": 1, "items": [], "quotes": {}, "topics": DEFAULT_TOPICS}

MAX_ITEMS = 600
KEEP_DAYS = 120
MAX_POINTS = 180


def load() -> dict[str, Any]:
    with store.transaction():
        data = store._read(store._path("intel.json"), INTEL_DEFAULT)
    data.setdefault("items", [])
    data.setdefault("quotes", {})
    topics = data.get("topics") or {}
    data["topics"] = {k: list(topics.get(k, DEFAULT_TOPICS[k])) for k in KINDS}
    return data


def save(data: dict[str, Any]) -> None:
    cutoff = (dt.date.today() - dt.timedelta(days=KEEP_DAYS)).isoformat()
    data["items"] = [x for x in data["items"] if str(x.get("created_at", ""))[:10] >= cutoff][-MAX_ITEMS:]
    for q in data["quotes"].values():
        q["history"] = q.get("history", [])[-MAX_POINTS:]
    with store.transaction():
        data["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        store._write_atomic(store._path("intel.json"), data)


def _save_change(data: dict[str, Any], action: str, detail: str) -> None:
    # 持有业务操作的同一把锁，操作记录损坏时不先改写情报库。
    state = store.load_state()
    save(data)
    store.append_audit(action, detail, state=state)


def _norm(s: str) -> str:
    return re.sub(r"[\s\W_]+", "", (s or "").lower())


def _date(raw: str | None, field: str) -> str:
    if not raw:
        return ""
    s = str(raw).strip().replace("/", "-").replace(".", "-")
    try:
        return dt.date.fromisoformat(s[:10]).isoformat()
    except ValueError:
        raise SystemExit(f"{field} 要写成 YYYY-MM-DD：{raw}")


def _clean_item(raw: dict[str, Any]) -> dict[str, Any]:
    kind = str(raw.get("kind") or "").strip()
    if kind not in KINDS:
        raise SystemExit(f"--kind 只能是 {' / '.join(KINDS)}")
    title = str(raw.get("title") or "").strip()
    source = str(raw.get("source") or "").strip()
    if not title:
        raise SystemExit("缺少标题 --title")
    if not source:
        raise SystemExit("没有来源的情报不记：请写 --source（媒体或机构名）")
    sector = str(raw.get("sector") or "other").strip().lower()
    if sector not in SECTORS:
        sector = "other"
    impact = str(raw.get("impact") or "mid").strip().lower()
    if impact not in IMPACTS:
        impact = "mid"
    return {
        "kind": kind, "sector": sector, "title": title[:160],
        "summary": str(raw.get("summary") or "").strip()[:400],
        "why": str(raw.get("why") or "").strip()[:240],
        "source": source[:80], "url": str(raw.get("url") or "").strip()[:500],
        "published": _date(raw.get("published"), "--published"),
        "impact": impact,
    }


@store.transaction()
def add_items(raws: list[dict[str, Any]]) -> dict[str, Any]:
    data = load()
    recent_cut = (dt.date.today() - dt.timedelta(days=4)).isoformat()
    recent = [x for x in data["items"] if str(x.get("created_at", ""))[:10] >= recent_cut]
    seen_url = {x["url"] for x in recent if x.get("url")}
    seen_title = {_norm(x.get("title", "")) for x in recent}
    added, dup = [], []
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    for raw in raws:
        it = _clean_item(raw)
        key = _norm(it["title"])
        if (it["url"] and it["url"] in seen_url) or key in seen_title:
            dup.append(it["title"])
            continue
        it = {"id": store.next_id(data["items"], "i"), **it, "brief_date": now[:10], "created_at": now}
        data["items"].append(it)
        seen_title.add(key)
        if it["url"]:
            seen_url.add(it["url"])
        added.append(it)
    if added:
        _save_change(data, "录入情报", f"新增 {len(added)} 条")
    return {"ok": True, "added": len(added), "items": added, "duplicates": dup,
            "note": "已记入本机情报库（大屏「情报雷达」会显示）" if added else "都是近几天已记过的，没有新增"}


def add_from_file(path: str, kind: str | None = None) -> dict[str, Any]:
    p = Path(path)
    if not p.is_file():
        raise SystemExit(f"找不到文件：{path}")
    try:
        rows = json.loads(p.read_text(encoding="utf-8-sig"))
    except ValueError as e:
        raise SystemExit(f"文件不是合法 JSON：{e}")
    if isinstance(rows, dict):
        rows = rows.get("items") or []
    if not isinstance(rows, list) or not rows or not all(isinstance(r, dict) for r in rows):
        raise SystemExit("文件里应是条目数组 [ {...}, ... ]")
    return add_items([{**r, "kind": r.get("kind") or kind} for r in rows if isinstance(r, dict)])


def _change_source(point: dict[str, Any]) -> str:
    mode = point.get("change_pct_source")
    if mode in ("auto", "manual"):
        return mode
    # 老版本没有记录来源。即使数值恰好符合公式，也可能来自人工录入。
    return "legacy" if point.get("change_pct") is not None else "auto"


def _price_change(value: float, previous: dict[str, Any] | None) -> float | None:
    if not previous or not previous.get("value"):
        return None
    base = previous["value"]
    pct = (value - base) / base * 100
    return round(pct, 2) if math.isfinite(pct) else None


@store.transaction()
def add_quote(*, name: str, value: float, unit: str, source: str, asof: str,
              change_pct: float | None = None, url: str = "") -> dict[str, Any]:
    name = (name or "").strip()
    unit = unit.strip()
    if not unit or not math.isfinite(value) or (change_pct is not None and not math.isfinite(change_pct)):
        raise SystemExit("请提供单位、有效数值和有效的变动百分比")
    if not name:
        raise SystemExit("缺少行情名称 --name")
    if not (source or "").strip():
        raise SystemExit("没有来源的行情不记：请写 --source")
    day = _date(asof, "--asof")
    if not day:
        raise SystemExit("行情要写数据日期 --asof YYYY-MM-DD")
    data = load()
    q = data["quotes"].setdefault(name, {"unit": unit or "", "history": []})
    if q.get("unit") and q["unit"] != unit:
        raise SystemExit("与已有行情单位不一致，请换算后再记录")
    hist = q["history"]
    existing = next((h for h in hist if h["date"] == day), None)
    if not existing and len(hist) >= MAX_POINTS and day < hist[-MAX_POINTS]["date"]:
        raise SystemExit(f"此日期超出最近 {MAX_POINTS} 条行情的保留范围，未写入")
    mode = "manual" if change_pct is not None else _change_source(existing or {})
    point = {"date": day, "value": float(value), "source": source.strip()[:80],
             "url": (url or "").strip()[:500]}
    if existing and q.get("unit") == unit and all(existing.get(k, "") == v for k, v in point.items()):
        if change_pct is None or (mode == _change_source(existing) and change_pct == existing.get("change_pct")):
            return {"ok": True, "unchanged": True, "name": name, "unit": unit, "point": existing, "points": len(hist)}
    if change_pct is None:
        if mode == "auto":
            prev = next((h for h in reversed(hist) if h["date"] < day), None)
            change_pct = _price_change(point["value"], prev)
        else:
            change_pct = existing.get("change_pct")
    point.update(change_pct=change_pct, change_pct_source=mode)
    q["unit"] = unit
    point["recorded_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
    hist[:] = [h for h in hist if h["date"] != day] + [point]
    hist.sort(key=lambda h: h["date"])
    # 仅紧随其后的交易日使用本条作为基数，不影响其他日期和手工涨跌幅。
    if not existing or existing["value"] != point["value"]:
        following = next((h for h in hist if h["date"] > day), None)
        if following and _change_source(following) == "auto":
            following.update(change_pct=_price_change(following["value"], point), change_pct_source="auto")
    _save_change(data, "更新行情" if existing else "新增行情", "1 条")
    return {"ok": True, "name": name, "unit": q["unit"], "point": point, "points": len(q["history"])}


def _item_order(item: dict[str, Any]) -> tuple[str, int, str]:
    return item.get("brief_date") or "", _IMPACT_RANK.get(item.get("impact"), 1), item.get("created_at") or ""


def list_items(kind: str | None = None, days: int = 3, limit: int = 30, sector: str | None = None) -> list[dict[str, Any]]:
    cut = (dt.date.today() - dt.timedelta(days=max(days, 1) - 1)).isoformat()
    rows = [x for x in load()["items"] if str(x.get("created_at", ""))[:10] >= cut
            and (not kind or x.get("kind") == kind) and (not sector or x.get("sector") == sector)]
    rows.sort(key=_item_order, reverse=True)
    return rows[:max(1, limit)]


def quotes_view(points: int = 30) -> list[dict[str, Any]]:
    out = []
    for name, q in load()["quotes"].items():
        hist = q.get("history") or []
        if not hist:
            continue
        last = hist[-1]
        out.append({"name": name, "unit": q.get("unit", ""), "value": last["value"], "date": last["date"],
                    "change_pct": last.get("change_pct"), "change_pct_source": _change_source(last),
                    "source": last.get("source", ""),
                    "stale_days": (dt.date.today() - dt.date.fromisoformat(last["date"])).days,
                    "history": [{"date": h["date"], "value": h["value"]} for h in hist[-points:]]})
    out.sort(key=lambda x: x["name"])
    return out


@store.transaction()
def set_topics(kind: str, add: list[str], remove: list[str]) -> dict[str, Any]:
    if kind not in KINDS:
        raise SystemExit(f"--kind 只能是 {' / '.join(KINDS)}")
    data = load()
    cur = data["topics"][kind]
    before = list(cur)
    for r in remove:
        cur[:] = [t for t in cur if r not in t]
    for a in add:
        if a and a not in cur:
            cur.append(a)
    if cur != before:
        _save_change(data, "调整情报关注清单", f"{KIND_CN[kind]}现有 {len(cur)} 项")
    return {"ok": True, "kind": kind, "topics": cur}


@store.transaction()
def snapshot(*, full: bool = False) -> dict[str, Any]:
    """首页精简展示，情报页可取全部保留条目。今日简报独立于列表截取范围。"""
    data = load()
    day = dt.date.today()
    today = day.isoformat()
    items = sorted(data["items"], key=_item_order, reverse=True)
    last = {k: max((x.get("created_at") or "" for x in items if x.get("kind") == k), default="") for k in KINDS}
    today_items = [x for x in items if x.get("brief_date") == today]
    recent = items
    if not full:
        cut = (day - dt.timedelta(days=2)).isoformat()
        recent = [x for x in items if x.get("brief_date") == today or str(x.get("created_at", ""))[:10] >= cut][:14]
    week_cut = (day - dt.timedelta(days=6)).isoformat()
    week = [x for x in items if str(x.get("created_at", ""))[:10] >= week_cut]
    by_sector: dict[str, int] = {}
    for x in week[:MAX_ITEMS]:
        by_sector[x.get("sector", "other")] = by_sector.get(x.get("sector", "other"), 0) + 1
    slim = lambda x: {k: x.get(k, "") for k in ("id", "kind", "sector", "title", "summary", "why", "source",
                                                  "url", "published", "impact", "brief_date", "created_at")}
    return {
        "today": today,
        "today_count": len(today_items),
        "today_by_kind": {k: sum(1 for x in today_items if x.get("kind") == k) for k in KINDS},
        "today_high": sum(1 for x in today_items if x.get("impact") == "high"),
        "today_top": [slim(x) for x in today_items[:4]],
        "last_update": last,
        "recent": [slim(x) for x in recent],
        "by_sector_7d": by_sector,
        "quotes": quotes_view(),
        "topics": data["topics"],
        "total": len(items),
    }
