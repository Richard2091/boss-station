"""Cole（小柯）风格「只读有用 + 判断性主动」过滤与研判引擎。

三道闸门：
1. 范围与噪声门禁：黑名单 / 广告 / 无信息寒暄直接 ignore；
2. 冷却与去重门禁：同会话同主题在冷却窗口内已有未处理项，合并跳过不刷屏；
3. 价值分级与 SOUL 建议：
   - 高价值业务信号（合同/金额/交期/投诉/风险/审批/拍板）→ 产出短句结论、依据与可复制回复建议；
   - 其余有效工作信息 → 静默归档进 messages，不打扰老板。
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from . import models

DEFAULT_BLACKLIST = ["拼多多", "砍一刀", "抽奖", "外卖红包", "广告", "优惠券", "团购", "转发抽奖"]
DEFAULT_FOCUS_KEYWORDS = [
    "合同", "续约", "用印", "打款", "回款", "逾期", "违约", "交期", "投诉",
    "涨价", "报价", "万", "亿", "审批", "薪资", "风险", "急", "拍板", "确认", "方案",
]

NOISE_EXACT = {
    "收到", "好的", "好", "嗯", "嗯嗯", "ok", "OK", "1", "谢谢", "感谢",
    "哈哈", "哈哈哈", "知道了", "明白", "辛苦", "辛苦了", "早", "早安", "晚安",
}

SIMULATED_BATCH = [
    {
        "sender": "外卖拼团群 · 未知成员",
        "conversation": "chatroom_promo",
        "channel": "微信",
        "content": "大家帮我拼多多砍一刀，差0.01元就提现了，还有外卖红包",
        "source": "微信实时库 · 群聊",
    },
    {
        "sender": "行政小王",
        "conversation": "wxid_admin_wang",
        "channel": "微信",
        "content": "收到",
        "source": "微信实时库 · 私聊",
    },
    {
        "sender": "周明（华东交付经理）",
        "conversation": "wxid_zhouming",
        "channel": "微信",
        "content": "本周华东客户常规巡检已全部完成，无异常记录，下周一按例提交周报。",
        "source": "微信实时库 · 私聊",
    },
    {
        "sender": "陈强（重点客户）",
        "conversation": "wxid_chenqiang",
        "channel": "微信",
        "content": "张总，上周说的设备交期再不给准信，我们这周就要走违约条款重新评估备选供应商了。",
        "source": "微信实时库 · 客户私聊",
    },
    {
        "sender": "孙磊（核心供应商）",
        "conversation": "wxid_sunlei",
        "channel": "微信",
        "content": "上游原材料涨价 12%，下月新订单按原合同价供货有困难，需要您今天给个口径。",
        "source": "微信实时库 · 供应商私聊",
    },
    {
        "sender": "李伟（销售总监）",
        "conversation": "wxid_liwei",
        "channel": "企微",
        "content": "华信集团 280 万续约审批单已经走到最后一步，对方财务催今天下午 4 点前确认用印。",
        "source": "企微实时同步",
    },
]


def _load_json_list(raw: str | None, default: list[str]) -> list[str]:
    if not raw:
        return list(default)
    try:
        val = json.loads(raw)
        if isinstance(val, list):
            return [str(x).strip() for x in val if str(x).strip()]
    except Exception:
        pass
    return list(default)


def get_or_create_policy(db: Session, tenant_id: int) -> models.ProactivePolicy:
    policy = db.query(models.ProactivePolicy).filter(models.ProactivePolicy.tenant_id == tenant_id).first()
    if not policy:
        policy = models.ProactivePolicy(
            tenant_id=tenant_id,
            mode="assist",
            whitelist_json="[]",
            blacklist_keywords_json=json.dumps(DEFAULT_BLACKLIST, ensure_ascii=False),
            focus_keywords_json=json.dumps(DEFAULT_FOCUS_KEYWORDS, ensure_ascii=False),
            cooldown_minutes=30,
        )
        db.add(policy)
        db.flush()
    return policy


def get_or_create_funnel(db: Session, tenant_id: int) -> models.RealtimeFunnelStat:
    stat = db.query(models.RealtimeFunnelStat).filter(models.RealtimeFunnelStat.tenant_id == tenant_id).first()
    if not stat:
        stat = models.RealtimeFunnelStat(tenant_id=tenant_id)
        db.add(stat)
        db.flush()
    return stat


def policy_to_dict(p: models.ProactivePolicy) -> dict[str, Any]:
    return {
        "mode": p.mode,
        "whitelist": _load_json_list(p.whitelist_json, []),
        "blacklist_keywords": _load_json_list(p.blacklist_keywords_json, DEFAULT_BLACKLIST),
        "focus_keywords": _load_json_list(p.focus_keywords_json, DEFAULT_FOCUS_KEYWORDS),
        "cooldown_minutes": p.cooldown_minutes,
        "quiet_hours": p.quiet_hours,
        "persona_notes": p.persona_notes,
    }


def _classify_message(text: str, focus_kws: list[str]) -> tuple[str, str, list[str]]:
    hits = [kw for kw in focus_kws if kw and kw in text]
    if any(k in text for k in ("违约", "投诉", "逾期", "再不", "紧急", "停产", "断供")):
        return "urgent", "风险预警与紧急客诉", hits
    if any(k in text for k in ("合同", "续约", "用印", "审批", "打款", "回款", "涨价", "报价", "薪资", "万", "亿")):
        return "high", "商务决策与资金审批", hits
    if hits or re.search(r"(今天|下午|几点|确认|答复|给个准信|拍板)", text):
        return "normal", "待确认跟进事项", hits
    return "low", "常规动态", []


def _build_cole_judgment_and_reply(sender: str, text: str, category: str, priority: str) -> tuple[str, str]:
    pure_name = re.sub(r"（.*?）", "", sender).strip() or "对方"
    if category == "风险预警与紧急客诉":
        judgment = f"{pure_name}在催明确口径且带违约/投诉风险，建议今天直接兜底给时间表，避免升级。"
        reply = f"{pure_name}你好，问题我已盯上，今天下午3点前让交付负责人给你明确时间表，不会耽误你们节点。"
    elif category == "商务决策与资金审批":
        if "涨价" in text or "供货" in text:
            judgment = f"{pure_name}提出涨价/调价诉求，建议先锁死老订单价格、新订单按梯度谈，不直接口头答应。"
            reply = f"{pure_name}你好，涨价情况收到。现有在途订单按原合同执行，下月新单让采购今天下午和你对接阶梯报价。"
        elif "用印" in text or "续约" in text or "合同" in text:
            judgment = f"{pure_name}推进合同/用印节点，核对金额与回款条款无误后可直接拍板走流程。"
            reply = f"{pure_name}，条款我这边确认没问题，按流程今天走完用印，签完同步对方财务。"
        else:
            judgment = f"{pure_name}涉及资金/报价决策，需你定口径后再对外回复。"
            reply = f"{pure_name}你好，事项已知悉，我核对完数据后今天内给你明确回复。"
    else:
        judgment = f"{pure_name}需要明确答复，建议一句给准信。"
        reply = f"{pure_name}你好，事情我已知悉，已安排人今天跟进，有结果马上同步你。"
    return judgment, reply


def _is_noise(text: str, blacklist_kws: list[str]) -> str | None:
    clean = re.sub(r"[\s。！!？?~～,.，、]+", "", text or "")
    if not clean:
        return "空消息"
    if clean in NOISE_EXACT or (len(clean) <= 3 and not re.search(r"\d{2,}|万|亿|急", clean)):
        return "纯寒暄/无实质信息短句"
    if re.fullmatch(r"(\[[^\]]+\])+", clean):
        return "纯表情符号"
    for bad in blacklist_kws:
        if bad and bad in text:
            return f"命中屏蔽词「{bad}」"
    return None


def triage_incoming_message(db: Session, tenant_id: int, msg: dict[str, Any]) -> dict[str, Any]:
    """对单条实时消息执行 Cole 三道闸门筛选与落库。"""
    policy = get_or_create_policy(db, tenant_id)
    stat = get_or_create_funnel(db, tenant_id)
    stat.total_seen += 1
    stat.last_event_at = datetime.utcnow()

    sender = str(msg.get("sender") or "未知联系人").strip()
    conversation = str(msg.get("conversation") or sender).strip()
    channel = str(msg.get("channel") or "微信").strip()
    content = str(msg.get("content") or "").strip()
    source = str(msg.get("source") or "微信实时库").strip()
    ext_key = msg.get("external_key")

    # 幂等去重
    if ext_key:
        dup = db.query(models.ProactiveItem).filter(
            models.ProactiveItem.tenant_id == tenant_id,
            models.ProactiveItem.external_key == ext_key,
        ).first()
        if dup:
            return {"outcome": "duplicate", "item_id": dup.id}

    whitelist = _load_json_list(policy.whitelist_json, [])
    blacklist = _load_json_list(policy.blacklist_keywords_json, DEFAULT_BLACKLIST)
    focus_kws = _load_json_list(policy.focus_keywords_json, DEFAULT_FOCUS_KEYWORDS)

    # 闸门 1：范围白名单与噪声屏蔽
    if whitelist and not any(w in sender or w in conversation for w in whitelist):
        stat.ignored_count += 1
        db.flush()
        return {"outcome": "ignore", "reason": "不在监听白名单内"}

    noise_reason = _is_noise(content, blacklist)
    if noise_reason:
        stat.ignored_count += 1
        db.flush()
        return {"outcome": "ignore", "reason": noise_reason}

    # 有效工作内容入 messages 表（可供检索与晨报汇总）
    msg_row = models.Message(
        tenant_id=tenant_id,
        sender=sender,
        channel=channel,
        content=content,
        source=source,
        replied=False,
    )
    db.add(msg_row)

    # 闸门 2：价值分级
    priority, category, hits = _classify_message(content, focus_kws)
    if priority == "low" or policy.mode == "off":
        stat.archived_count += 1
        db.flush()
        return {
            "outcome": "archive",
            "reason": "主动模式已关闭，仅归档" if policy.mode == "off" else "常规同步信息，静默归档不打扰",
        }

    # 闸门 3：冷却防刷屏（同一会话在冷却期内已有未处理项时归档合并）
    if policy.cooldown_minutes > 0:
        cutoff = datetime.utcnow() - timedelta(minutes=policy.cooldown_minutes)
        recent_open = db.query(models.ProactiveItem).filter(
            models.ProactiveItem.tenant_id == tenant_id,
            models.ProactiveItem.conversation == conversation,
            models.ProactiveItem.status == "open",
            models.ProactiveItem.created_at >= cutoff,
        ).first()
        if recent_open:
            stat.archived_count += 1
            db.flush()
            return {"outcome": "archive", "reason": f"同会话在 {policy.cooldown_minutes} 分钟冷却期内，合并静默处理"}

    if policy.mode == "observe":
        stat.archived_count += 1
        db.flush()
        return {"outcome": "archive", "reason": "当前为观察模式(observe)，记录研判但不弹主动队列"}

    judgment, suggested_reply = _build_cole_judgment_and_reply(sender, content, category, priority)
    reason = f"命中关键词：{'、'.join(hits[:4])}" if hits else f"判定为「{category}」"
    item = models.ProactiveItem(
        tenant_id=tenant_id,
        conversation=conversation,
        sender=sender,
        channel=channel,
        content=content,
        priority=priority,
        category=category,
        reason=reason,
        judgment=judgment,
        suggested_reply=suggested_reply,
        status="open",
        external_key=ext_key,
    )
    db.add(item)
    stat.proactive_count += 1
    db.flush()
    return {"outcome": "proactive", "item": item}
