"""微信消息 Hook 引擎：「每当收到 / 发出消息，或检测到指定内容 → 做 xxx」。

配置文件（JSON）示例见 ``backend/wechat_hooks.example.json``：

    {
      "endpoints": {                              # 消息能被推到哪里，只能在文件里配
        "老板手机": {"type": "wecom_bot", "url": "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."},
        "本机脚本": {"type": "webhook", "url": "http://127.0.0.1:9000/wechat"}
      },
      "hooks": [
        {
          "id": "contract-alert",
          "name": "提到合同 / 付款，立刻推到老板手机",
          "on": "message.received",               # message.received | message.sent | message.any
          "match": {"keywords": ["合同", "付款"], "groups": null},
          "cooldown_seconds": 300,
          "actions": [{"type": "notify", "endpoint": "老板手机",
                       "template": "【{chat_name}】{sender_name}：{text}"}]
        }
      ]
    }

动作类型：
- ``notify``    推到 endpoints 里的某个出口（企微群机器人 / 本机 webhook）
- ``proactive`` 交给 Cole 研判，进「主动关注」队列（后端模式）
- ``draft``     生成一条待确认草稿（只进队列，绝不发送；后端模式）
- ``log``       追加写入本地 JSONL 日志
- ``command``   运行本机命令，消息 JSON 从 stdin 传入（**只能写在配置文件里**）

安全边界：
- 任何动作都不会通过个人微信发消息。
- 通过 API / MCP（也就是 Agent）只能增删改不含 ``command`` 的 hook，且只能引用文件里已有的 endpoint，
  不能新增出口地址。这样即使某条微信消息里藏了提示注入，Agent 也没法把聊天记录转发到陌生地址或执行命令。
"""
from __future__ import annotations

import json
import logging
import os
import re
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable

import httpx

log = logging.getLogger("wechat.hooks")

EVENTS = ("message.received", "message.sent", "message.any")
API_ACTIONS = {"notify", "proactive", "draft", "log"}
ALL_ACTIONS = API_ACTIONS | {"command"}
ENDPOINT_TYPES = {"wecom_bot", "webhook"}


class _SafeDict(dict):
    def __missing__(self, key):
        return "{" + key + "}"


def render(template: str, msg: dict[str, Any], limit: int = 1500) -> str:
    fields = {k: ("" if v is None else v) for k, v in msg.items()}
    ts = msg.get("time") or 0
    fields["hhmm"] = time.strftime("%H:%M", time.localtime(ts)) if ts else ""
    fields["text"] = str(msg.get("text") or "")[:limit]
    return str(template or "").format_map(_SafeDict(fields))


def _as_list(v) -> list[str]:
    if v is None:
        return []
    if isinstance(v, str):
        return [v] if v.strip() else []
    return [str(x) for x in v if str(x).strip()]


def match_hook(hook: dict[str, Any], msg: dict[str, Any]) -> bool:
    if not hook.get("enabled", True):
        return False
    on = hook.get("on", "message.received")
    is_self = bool(msg.get("is_self"))
    if on == "message.received" and is_self:
        return False
    if on == "message.sent" and not is_self:
        return False
    m = hook.get("match") or {}
    text = str(msg.get("text") or "")
    low = text.lower()

    chats = _as_list(m.get("chats"))
    if chats and not any(c == msg.get("chat_id") or c in str(msg.get("chat_name") or "") for c in chats):
        return False
    senders = _as_list(m.get("senders"))
    if senders and not any(s == msg.get("sender_id") or s in str(msg.get("sender_name") or "") for s in senders):
        return False
    kws = _as_list(m.get("keywords"))
    if kws and not any(k.lower() in low for k in kws):
        return False
    kws_all = _as_list(m.get("keywords_all"))
    if kws_all and not all(k.lower() in low for k in kws_all):
        return False
    excl = _as_list(m.get("exclude_keywords"))
    if excl and any(k.lower() in low for k in excl):
        return False
    rx = m.get("regex")
    if rx:
        try:
            if not re.search(rx, text):
                return False
        except re.error:
            return False
    if m.get("groups") is not None and bool(m["groups"]) != bool(msg.get("is_group")):
        return False
    if m.get("mentions_me") is not None and bool(m["mentions_me"]) != bool(msg.get("mentions_me")):
        return False
    types = _as_list(m.get("types"))
    if types and msg.get("type") not in types:
        return False
    return True


def validate_hook(hook: dict[str, Any], endpoints: dict[str, Any], *, from_api: bool) -> dict[str, Any]:
    """校验并规整一条 hook；不合法抛 ValueError。"""
    if not isinstance(hook, dict):
        raise ValueError("hook 必须是对象")
    hid = str(hook.get("id") or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_\-一-鿿]{1,64}", hid):
        raise ValueError("hook id 只能是 1-64 位字母、数字、中文、- 或 _")
    on = hook.get("on", "message.received")
    if on not in EVENTS:
        raise ValueError(f"on 必须是 {' / '.join(EVENTS)}")
    match = hook.get("match") or {}
    if not isinstance(match, dict):
        raise ValueError("match 必须是对象")
    if match.get("regex"):
        try:
            re.compile(match["regex"])
        except re.error as exc:
            raise ValueError(f"正则无效：{exc}") from exc
    actions = hook.get("actions") or []
    if not isinstance(actions, list) or not actions:
        raise ValueError("actions 至少要有一个动作")
    allowed = API_ACTIONS if from_api else ALL_ACTIONS
    for a in actions:
        t = (a or {}).get("type")
        if t not in allowed:
            if t == "command" and from_api:
                raise ValueError("command 动作只能写在本机配置文件里，不能通过 API / Agent 添加")
            raise ValueError(f"不支持的动作：{t}")
        if t == "notify" and a.get("endpoint") not in endpoints:
            raise ValueError(f"出口「{a.get('endpoint')}」不存在；出口只能在配置文件 endpoints 里定义")
        if t == "command" and not a.get("run"):
            raise ValueError("command 动作缺少 run")
    return {
        "id": hid,
        "name": str(hook.get("name") or hid)[:100],
        "enabled": bool(hook.get("enabled", True)),
        "on": on,
        "match": match,
        "cooldown_seconds": max(0, int(hook.get("cooldown_seconds") or 0)),
        "actions": actions,
        **({"source": "api"} if from_api else ({"source": hook["source"]} if hook.get("source") else {})),
    }


class HookEngine:
    """线程安全；动作在线程池里异步执行，不拖慢读取。"""

    def __init__(self, config_path: str | Path | None = None, *, log_path: str | Path | None = None):
        self.config_path = Path(config_path) if config_path else None
        self.log_path = Path(log_path) if log_path else None
        self.endpoints: dict[str, dict[str, Any]] = {}
        self.hooks: list[dict[str, Any]] = []
        self.handlers: dict[str, Callable[[dict, dict, dict], Any]] = {}
        self._lock = threading.RLock()
        self._last_fire: dict[tuple[str, str], float] = {}
        self._pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="wechat-hook")
        self._mtime = 0.0
        self.fired = 0
        self.errors: list[str] = []
        self.reload()

    # ---------- 配置 ----------
    def reload(self) -> None:
        with self._lock:
            if not self.config_path or not self.config_path.is_file():
                self.endpoints, self.hooks = {}, []
                return
            data = json.loads(self.config_path.read_text(encoding="utf-8") or "{}")
            eps = data.get("endpoints") or {}
            self.endpoints = {k: v for k, v in eps.items() if isinstance(v, dict) and v.get("type") in ENDPOINT_TYPES and v.get("url")}
            hooks = []
            for h in data.get("hooks") or []:
                try:
                    hooks.append(validate_hook(h, self.endpoints, from_api=False))
                except ValueError as exc:
                    self._error(f"忽略无效 hook {h.get('id') if isinstance(h, dict) else h}：{exc}")
            self.hooks = hooks
            self._mtime = self.config_path.stat().st_mtime

    def reload_if_changed(self) -> None:
        if self.config_path and self.config_path.is_file() and self.config_path.stat().st_mtime != self._mtime:
            try:
                self.reload()
            except Exception as exc:  # 配置写坏了：保留旧规则
                self._error(f"重新加载 hook 配置失败：{exc}")

    def _save(self) -> None:
        if not self.config_path:
            raise ValueError("未指定 hook 配置文件")
        data = {"endpoints": self.endpoints, "hooks": self.hooks}
        if self.config_path.is_file():
            try:
                old = json.loads(self.config_path.read_text(encoding="utf-8") or "{}")
                data["endpoints"] = old.get("endpoints") or self.endpoints  # 出口原样保留
                data = {**{k: v for k, v in old.items() if k not in ("endpoints", "hooks")}, **data}
            except Exception:
                pass
        self.config_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.config_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, self.config_path)
        self._mtime = self.config_path.stat().st_mtime

    def public_view(self) -> dict[str, Any]:
        """给 API / Agent 看的视图：出口只给名字和类型，不暴露 URL 里的 key。"""
        with self._lock:
            return {
                "endpoints": [{"name": k, "type": v["type"]} for k, v in self.endpoints.items()],
                "hooks": [
                    {**h, "actions": [
                        {**a, "run": "（本机命令，已隐藏）"} if a.get("type") == "command" else a for a in h["actions"]
                    ]} for h in self.hooks
                ],
                "fired": self.fired,
                "recent_errors": self.errors[-5:],
            }

    def upsert_from_api(self, hook: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            clean = validate_hook(hook, self.endpoints, from_api=True)
            for i, h in enumerate(self.hooks):
                if h["id"] == clean["id"]:
                    if any(a.get("type") == "command" for a in h["actions"]):
                        raise ValueError("这条 hook 含本机命令，只能在配置文件里修改")
                    self.hooks[i] = clean
                    break
            else:
                self.hooks.append(clean)
            self._save()
            return clean

    def delete_from_api(self, hook_id: str) -> bool:
        with self._lock:
            for h in self.hooks:
                if h["id"] == hook_id:
                    if any(a.get("type") == "command" for a in h["actions"]):
                        raise ValueError("这条 hook 含本机命令，只能在配置文件里删除")
                    self.hooks.remove(h)
                    self._save()
                    return True
            return False

    # ---------- 触发 ----------
    def register(self, action_type: str, fn: Callable[[dict, dict, dict], Any]) -> None:
        """后端注册 proactive / draft 等需要数据库的动作。fn(action, msg, hook)。"""
        self.handlers[action_type] = fn

    def matching(self, msg: dict[str, Any]) -> list[dict[str, Any]]:
        with self._lock:
            return [h for h in self.hooks if match_hook(h, msg)]

    def dispatch(self, msg: dict[str, Any], *, sync: bool = False) -> list[str]:
        """对一条消息跑所有 hook，返回命中的 hook id。"""
        fired: list[str] = []
        now = time.time()
        for hook in self.matching(msg):
            key = (hook["id"], str(msg.get("chat_id") or ""))
            cd = hook.get("cooldown_seconds") or 0
            with self._lock:
                if cd and now - self._last_fire.get(key, 0) < cd:
                    continue
                self._last_fire[key] = now
                self.fired += 1
            fired.append(hook["id"])
            for action in hook["actions"]:
                if sync:
                    self._run(action, msg, hook)
                else:
                    self._pool.submit(self._run, action, msg, hook)
        return fired

    def _run(self, action: dict, msg: dict, hook: dict) -> None:
        t = action.get("type")
        try:
            if t == "notify":
                self._notify(action, msg)
            elif t == "log":
                self._log(msg, hook)
            elif t == "command":
                self._command(action, msg)
            elif t in self.handlers:
                self.handlers[t](action, msg, hook)
            else:
                self._error(f"hook {hook['id']}：当前运行模式不支持动作 {t}（需要后端）")
        except Exception as exc:
            self._error(f"hook {hook['id']} 动作 {t} 失败：{exc}")

    def _notify(self, action: dict, msg: dict) -> None:
        ep = self.endpoints.get(action.get("endpoint"))
        if not ep:
            raise ValueError(f"出口不存在：{action.get('endpoint')}")
        text = render(action.get("template") or "【{chat_name}】{sender_name}（{hhmm}）：{text}", msg)
        if ep["type"] == "wecom_bot":
            body = {"msgtype": "text", "text": {"content": text[:2000]}}
        else:
            body = {"event": "wechat.message", "text": text, "message": msg}
        r = httpx.post(ep["url"], json=body, timeout=8)
        r.raise_for_status()
        if ep["type"] == "wecom_bot":
            data = r.json()
            if data.get("errcode", 0) != 0:
                raise RuntimeError(f"企微机器人返回 {data.get('errcode')} {data.get('errmsg')}")

    def _log(self, msg: dict, hook: dict) -> None:
        if not self.log_path:
            return
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        line = json.dumps({"hook": hook["id"], **msg}, ensure_ascii=False)
        with self._lock, open(self.log_path, "a", encoding="utf-8") as f:
            f.write(line + "\n")

    def _command(self, action: dict, msg: dict) -> None:
        run = action["run"]
        args = run if isinstance(run, list) else str(run)
        subprocess.run(
            args, input=json.dumps(msg, ensure_ascii=False).encode("utf-8"),
            timeout=int(action.get("timeout") or 30), shell=False,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True,
        )

    def _error(self, text: str) -> None:
        log.warning(text)
        with self._lock:
            self.errors.append(f"{time.strftime('%H:%M:%S')} {text}")
            del self.errors[:-50]
