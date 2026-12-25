"""本机日程与待办（data/agenda.json，纯本地、不上云）。

为什么单独一个文件：state.json 由常驻服务频繁改写（主动事项、漏斗统计），
日程/待办只由 cli.py 在董事长明确开口后写入，分开存就不会互相覆盖。

只记董事长自己的安排：不发邀请、不替任何人回复；改期/取消只改状态，不物理删除。
"""
from __future__ import annotations

import datetime as dt
from collections import Counter
import re
import time
from typing import Any

from . import store

AGENDA_DEFAULT: dict[str, Any] = {"schema": 1, "schedule": [], "todos": []}

_REL = {"today": 0, "今天": 0, "今日": 0, "tomorrow": 1, "明天": 1, "明日": 1, "后天": 2, "yesterday": -1, "昨天": -1}


def load() -> dict[str, Any]:
    with store.transaction():
        data = store._read(store._path("agenda.json"), AGENDA_DEFAULT)
    data.setdefault("schedule", [])
    data.setdefault("todos", [])
    return data


def save(data: dict[str, Any]) -> None:
    with store.transaction():
        data["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        store._write_atomic(store._path("agenda.json"), data)


def today() -> dt.date:
    return dt.date.today()


def parse_date(raw: str | None, *, default: dt.date | None = None) -> dt.date:
    """接受 today/tomorrow/今天/明天/后天、YYYY-MM-DD、YYYY/MM/DD、MM-DD、MM/DD。"""
    if raw is None or str(raw).strip() == "":
        if default is None:
            raise SystemExit("缺少日期：用 YYYY-MM-DD，或 今天/明天/后天")
        return default
    s = str(raw).strip().lower()
    if s in _REL:
        return today() + dt.timedelta(days=_REL[s])
    m = re.fullmatch(r"(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?", s)
    if m:
        return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    m = re.fullmatch(r"(\d{1,2})[-/.月](\d{1,2})日?", s)
    if m:
        t = today()
        d = dt.date(t.year, int(m.group(1)), int(m.group(2)))
        # 只写月日时：已经过去超过 30 天的，按明年算（年底排明年 1 月的会）
        return d.replace(year=t.year + 1) if (t - d).days > 30 else d
    raise SystemExit(f"看不懂的日期：{raw}（用 YYYY-MM-DD，或 今天/明天/后天）")


def parse_time(raw: str | None) -> str:
    if raw is None or str(raw).strip() == "":
        return ""
    s = str(raw).strip().replace("：", ":")
    m = re.fullmatch(r"(\d{1,2})(?::(\d{2}))?", s) or re.fullmatch(r"(\d{1,2})点(?:(\d{1,2})分?|半)?", s)
    if not m:
        raise SystemExit(f"看不懂的时间：{raw}（用 HH:MM，24 小时制）")
    h = int(m.group(1))
    mi = 30 if s.endswith("半") else int(m.group(2) or 0)
    if not (0 <= h <= 23 and 0 <= mi <= 59):
        raise SystemExit(f"时间超出范围：{raw}")
    return f"{h:02d}:{mi:02d}"


def _minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def _end(item: dict[str, Any]) -> int | None:
    if not item.get("time"):
        return None
    if item.get("end"):
        return _minutes(item["end"])
    return _minutes(item["time"]) + int(item.get("duration") or 60)


def _sort_key(item: dict[str, Any]) -> tuple[str, str]:
    return (item.get("date", ""), item.get("time") or "99:99")


def conflicts(items: list[dict[str, Any]]) -> list[list[str]]:
    """同一天、时间段重叠的已安排日程（全天事项不算冲突）。"""
    timed = sorted((i for i in items if i.get("time") and i.get("status", "planned") == "planned"), key=_sort_key)
    pairs: list[list[str]] = []
    for idx, a in enumerate(timed):
        for b in timed[idx + 1:]:
            if b["date"] != a["date"]:
                break
            if _minutes(b["time"]) < (_end(a) or 0):
                pairs.append([a["id"], b["id"]])
    return pairs


def schedule_between(start: dt.date, days: int, *, include_closed: bool = False) -> list[dict[str, Any]]:
    end = start + dt.timedelta(days=max(days, 1))
    out = []
    for it in load()["schedule"]:
        try:
            d = dt.date.fromisoformat(it.get("date", ""))
        except ValueError:
            continue
        if start <= d < end and (include_closed or it.get("status", "planned") == "planned"):
            out.append(it)
    return sorted(out, key=_sort_key)


def open_todos() -> list[dict[str, Any]]:
    t = today().isoformat()
    items = [x for x in load()["todos"] if x.get("status", "open") == "open"]
    for x in items:
        x["overdue"] = bool(x.get("due")) and x["due"] < t
    # 先逾期、再按截止日、再按优先级、最后按创建时间
    items.sort(key=lambda x: (not x["overdue"], x.get("due") or "9999", x.get("priority") != "high", x.get("created_at", "")))
    return items


@store.transaction()
def add_schedule(*, date: str, time_: str | None, title: str, end: str | None = None, place: str = "",
                 people: str = "", note: str = "", source: str = "董事长口述") -> dict[str, Any]:
    if not (title or "").strip():
        raise SystemExit("缺少日程内容 --title")
    d = parse_date(date)
    st = parse_time(time_)
    en = parse_time(end) if end else ""
    if en and not st:
        raise SystemExit("有结束时间就要有开始时间 --time")
    if en and st and _minutes(en) <= _minutes(st):
        raise SystemExit("结束时间要晚于开始时间")
    data = load()
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    item = {
        "id": store.next_id(data["schedule"], "s"), "date": d.isoformat(), "time": st, "end": en,
        "title": title.strip(), "place": place.strip(), "people": people.strip(), "note": note.strip(),
        "source": source.strip() or "董事长口述", "status": "planned", "created_at": now, "updated_at": now,
    }
    data["schedule"].append(item)
    save(data)
    store.append_audit("记入日程", f"{item['date']} {st or '全天'} {item['title'][:30]}")
    same_day = [x for x in data["schedule"] if x.get("date") == item["date"]]
    clash = [p for p in conflicts(same_day) if item["id"] in p]
    return {"ok": True, "item": item, "conflicts_with": sorted({i for p in clash for i in p if i != item["id"]})}


@store.transaction()
def update_schedule(sid: str, fields: dict[str, Any]) -> dict[str, Any]:
    data = load()
    it = next((x for x in data["schedule"] if x.get("id") == sid), None)
    if not it:
        raise SystemExit(f"日程不存在：{sid}")
    changes = []
    if fields.get("date") is not None:
        it["date"] = parse_date(fields["date"]).isoformat(); changes.append(f"日期→{it['date']}")
    if fields.get("time") is not None:
        it["time"] = parse_time(fields["time"]); changes.append(f"时间→{it['time'] or '全天'}")
    if fields.get("end") is not None:
        it["end"] = parse_time(fields["end"]); changes.append(f"结束→{it['end'] or '—'}")
    for k, cn in (("title", "内容"), ("place", "地点"), ("people", "参加人"), ("note", "备注")):
        if fields.get(k) is not None:
            it[k] = str(fields[k]).strip(); changes.append(cn)
    if fields.get("status"):
        it["status"] = fields["status"]; changes.append({"done": "已开完", "cancelled": "取消", "planned": "恢复"}.get(fields["status"], fields["status"]))
    if not it.get("title"):
        raise SystemExit("日程内容不能为空")
    if it.get("end") and not it.get("time"):
        raise SystemExit("有结束时间就要有开始时间")
    if not changes:
        raise SystemExit("没有要改的内容")
    if it.get("end") and it.get("time") and _minutes(it["end"]) <= _minutes(it["time"]):
        raise SystemExit("结束时间要晚于开始时间")
    it["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
    save(data)
    store.append_audit("调整日程", f"{sid} {it['title'][:24]}：{'、'.join(changes)}")
    same_day = [x for x in data["schedule"] if x.get("date") == it["date"]]
    clash = [p for p in conflicts(same_day) if sid in p]
    return {"ok": True, "item": it, "conflicts_with": sorted({i for p in clash for i in p if i != sid})}


@store.transaction()
def add_todo(*, title: str, due: str | None = None, priority: str = "normal", source: str = "董事长口述",
             note: str = "") -> dict[str, Any]:
    if not (title or "").strip():
        raise SystemExit("缺少待办内容 --title")
    data = load()
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    item = {
        "id": store.next_id(data["todos"], "t"), "title": title.strip(),
        "due": parse_date(due).isoformat() if due else "", "priority": "high" if priority == "high" else "normal",
        "source": source.strip() or "董事长口述", "note": note.strip(), "status": "open",
        "created_at": now, "closed_at": "",
    }
    data["todos"].append(item)
    save(data)
    store.append_audit("记入待办", f"{item['title'][:30]}{(' · 截止 ' + item['due']) if item['due'] else ''}")
    return {"ok": True, "item": item}


@store.transaction()
def close_todo(tid: str, status: str) -> dict[str, Any]:
    data = load()
    it = next((x for x in data["todos"] if x.get("id") == tid), None)
    if not it:
        raise SystemExit(f"待办不存在：{tid}")
    it["status"] = status
    it["closed_at"] = time.strftime("%Y-%m-%d %H:%M:%S") if status != "open" else ""
    save(data)
    store.append_audit({"done": "完成待办", "dropped": "放弃待办", "open": "重开待办"}[status], f"{tid} {it['title'][:30]}")
    return {"ok": True, "item": it}


@store.transaction()
def snapshot(day: dt.date | None = None, *, week_start: dt.date | None = None, full: bool = False) -> dict[str, Any]:
    """总览只取摘要，详情页在同一份记录中核对选中日期和整周的安排。"""
    d = day or today()
    start = week_start or d
    if not 0 <= (d - start).days < 7:
        raise ValueError("所选日期不在这七天内")
    todays = schedule_between(d, 1, include_closed=True)
    week = schedule_between(start, 7)
    todos = open_todos()
    data = load()
    done_today = [x for x in data["todos"] if x.get("status") == "done" and str(x.get("closed_at", "")).startswith(today().isoformat())]
    tomorrow = schedule_between(d + dt.timedelta(days=1), 1)
    return {
        "date": d.isoformat(),
        "today": todays,
        "tomorrow": tomorrow,
        "week_start": start.isoformat(),
        "week_count": len(week),
        "week_by_day": dict(Counter(item["date"] for item in week)),
        "week": week if full else week[:60],
        "conflicts": conflicts(week),
        "todos": todos if full else todos[:20],
        "todos_high": sum(1 for x in todos if x.get("priority") == "high"),
        "todos_open": len(todos),
        "todos_overdue": sum(1 for x in todos if x.get("overdue")),
        "todos_done_today": len(done_today),
        "total_schedule": len(data["schedule"]),
    }
