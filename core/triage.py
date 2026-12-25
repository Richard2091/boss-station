"""Cole 风格主动研判（纯函数版，无 SQLAlchemy）。

三道闸门：噪声过滤 → 冷却去重 → 价值分级。
只读：产出「主动关注事项」与可复制回复建议，绝不代发。
"""
from __future__ import annotations

import time
from typing import Any

from . import store
from .store import load_state, save_state

DEFAULT_BLACKLIST = ["拼多多", "砍一刀", "抽奖", "外卖红包", "广告", "优惠券", "团购", "转发抽奖"]
DEFAULT_FOCUS = [
    "合同", "续约", "用印", "打款", "回款", "逾期", "违约", "交期", "投诉",
    "涨价", "报价", "万", "亿", "审批", "薪资", "风险", "急", "拍板", "确认", "方案",
    "停工", "事故", "塌方", "受伤", "安全",
]
NOISE_EXACT = {
    "收到", "好的", "好", "嗯", "嗯嗯", "ok", "OK", "1", "谢谢", "感谢",
    "哈哈", "哈哈哈", "知道了", "明白", "辛苦", "辛苦了", "早", "早安", "晚安",
}


def _policy() -> dict[str, Any]:
    state = load_state()
    p = dict(DEFAULT_POLICY)
    p.update(state.get("proactive_policy") or {})
    return p


DEFAULT_POLICY: dict[str, Any] = {
    "mode": "assist",
    "whitelist": [],
    "blacklist_keywords": DEFAULT_BLACKLIST,
    "focus_keywords": DEFAULT_FOCUS,
    "cooldown_minutes": 30,
    "quiet_hours": "22:00-08:00",
}


def _quiet_now(quiet: str) -> bool:
    try:
        a, b = (s.strip() for s in quiet.split("-", 1))
        cur = time.strftime("%H:%M")
        if a <= b:
            return a <= cur <= b
        return cur >= a or cur <= b
    except Exception:
        return False


# 本次守护以来的三道闸门统计（内存计数，大屏漏斗用；不为每条闲聊写一次磁盘）
SESSION_FUNNEL: dict[str, Any] = {
    "since": time.time(), "total_seen": 0, "ignored_count": 0, "archived_count": 0, "proactive_count": 0,
}
_COUNTER = {"ignore": "ignored_count", "archived": "archived_count", "proactive": "proactive_count"}


# 累计守护统计（data/stats.json，只有常驻服务写）：攒在内存里，最多每 30 秒落一次盘
LIFETIME_DEFAULT: dict[str, Any] = {"schema": 1, "since": "", "total_seen": 0, "ignored_count": 0,
                                     "archived_count": 0, "proactive_count": 0}
_PENDING: dict[str, int] = {k: 0 for k in ("total_seen", "ignored_count", "archived_count", "proactive_count")}
_LAST_FLUSH = [0.0]


@store.transaction()
def flush_lifetime(force: bool = False) -> None:
    from . import store
    if not any(_PENDING.values()) or (not force and time.time() - _LAST_FLUSH[0] < 30):
        return
    with store.transaction():
        data = store._read(store._path("stats.json"), LIFETIME_DEFAULT)
        data["since"] = data.get("since") or time.strftime("%Y-%m-%d %H:%M:%S")
        for k, v in _PENDING.items():
            data[k] = int(data.get(k, 0)) + v
        data["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        store._write_atomic(store._path("stats.json"), data)
        for k in _PENDING:
            _PENDING[k] = 0
    _LAST_FLUSH[0] = time.time()


def lifetime() -> dict[str, Any]:
    """落盘的累计数 + 内存里还没落盘的部分。"""
    from . import store
    with store.transaction():
        data = store._read(store._path("stats.json"), LIFETIME_DEFAULT)
    for k, v in _PENDING.items():
        data[k] = int(data.get(k, 0)) + v
    return data


@store.transaction()
def triage_message(msg: dict[str, Any]) -> dict[str, str] | None:
    """返回 ignore/archived/proactive，并把 proactive 落到 state.json。"""
    if msg.get("is_self"):
        return None  # 老板自己发出的消息不研判
    v = _triage(msg)
    if v:
        SESSION_FUNNEL["total_seen"] += 1
        _PENDING["total_seen"] += 1
        key = _COUNTER.get(v.get("verdict", ""))
        if key:
            SESSION_FUNNEL[key] += 1
            _PENDING[key] += 1
        try:
            flush_lifetime()
        except Exception:
            pass  # 统计落盘失败不能影响研判
    return v


def _triage(msg: dict[str, Any]) -> dict[str, str] | None:
    p = _policy()
    if p.get("mode") == "off":
        return None
    text = str(msg.get("text") or "").strip()
    sender = str(msg.get("sender_name") or msg.get("sender") or "")
    conversation = str(msg.get("chat_name") or msg.get("conversation") or "")

    if not text or text.lower() in NOISE_EXACT:
        return {"verdict": "ignore", "reason": "寒暄噪声"}
    if any(k in text for k in (p.get("blacklist_keywords") or DEFAULT_BLACKLIST)):
        return {"verdict": "ignore", "reason": "广告黑名单"}

    focus = [k for k in (p.get("focus_keywords") or DEFAULT_FOCUS) if k in text]
    if not focus:
        return {"verdict": "archived", "reason": "无高价值信号"}

    state = load_state()
    now = time.time()
    cooldown = int(p.get("cooldown_minutes") or 0) * 60
    for item in state.get("proactive", []):
        if item.get("status") != "open" or item.get("conversation") != conversation:
            continue
        if any(k in str(item.get("content", "")) for k in focus):
            if now - float(item.get("_ts") or 0) < cooldown:
                return {"verdict": "ignore", "reason": "冷却窗口内重复"}

    urgent = any(k in text for k in ("停工", "事故", "塌方", "受伤", "安全", "违约", "逾期"))
    item = {
        "id": "",
        "conversation": conversation,
        "sender": sender,
        "channel": msg.get("channel") or "微信",
        "content": text[:500],
        "priority": "urgent" if urgent else "high",
        "category": "安全生产" if urgent else "业务跟进",
        "reason": "命中关注关键词：" + "、".join(focus[:4]),
        "judgment": "需董事长判断或拍板" if not urgent else "涉安全/违约，建议立即核实",
        "suggested_reply": "收到，我核实后回复您。",
        "status": "open",
        "external_key": msg.get("id") or "",
        "_ts": now,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    item["id"] = "p-" + str(int(now * 1000))[-8:]
    state.setdefault("proactive", []).append(item)
    state["proactive"] = state["proactive"][-500:]
    f = state.setdefault("funnel", {})
    f["total_seen"] = int(f.get("total_seen", 0)) + 1
    f["proactive_count"] = int(f.get("proactive_count", 0)) + 1
    save_state(state)
    return {"verdict": "proactive", "item_id": item["id"], "reason": item["reason"]}


def on_messages(tenant_id: int, messages: list[dict[str, Any]]) -> dict[str, Any]:
    """monitor 的研判回调签名。"""
    out: dict[str, Any] = {}
    for m in messages:
        v = triage_message(m)
        if v:
            out[m.get("id", "")] = v
    return out
