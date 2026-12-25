"""本机文件存储。业务写操作在同一个跨进程锁内完成读取、修改和原子替换。"""
from __future__ import annotations

import contextlib
import copy
import json
import os
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

from . import DATA, LOCAL_ONLY, ensure_data

_THREAD_LOCK = threading.RLock()
_LOCAL = threading.local()


@contextlib.contextmanager
def transaction():
    """同一线程可嵌套。所有进程按同一顺序获取线程锁和文件锁。"""
    with _THREAD_LOCK:
        if getattr(_LOCAL, "held", False):
            yield
            return
        ensure_data()
        with (DATA / ".station.lock").open("a+b") as handle:
            if os.name == "nt":
                import msvcrt
                handle.seek(0)
                deadline = time.monotonic() + 15
                while True:
                    try:
                        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                        break
                    except OSError:
                        if time.monotonic() >= deadline:
                            raise TimeoutError("本机资料正在写入，请稍后重试")
                        time.sleep(0.015)
            else:
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX)
            _LOCAL.held = True
            try:
                yield
            finally:
                _LOCAL.held = False
                if os.name == "nt":
                    handle.seek(0)
                    msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
                else:
                    fcntl.flock(handle, fcntl.LOCK_UN)


STATE_DEFAULT: dict[str, Any] = {
    "schema": 1,
    "metrics": {"kpis": [], "trend": {}, "regions": []},
    "data_sources": [],
    "messages": [],
    "drafts": [],
    "audit": [],
    "proactive": [],
    "proactive_policy": {
        "mode": "assist",
        "whitelist": [],
        "blacklist_keywords": [],
        "focus_keywords": [],
        "cooldown_minutes": 30,
        "quiet_hours": "22:00-08:00",
    },
    "funnel": {"total_seen": 0, "ignored_count": 0, "archived_count": 0, "proactive_count": 0},
    "updated_at": "",
}

CONFIG_DEFAULT: dict[str, Any] = {
    "schema": 1,
    "port": 8000,
    "brand": {"company": "老板工作台", "logo": "董", "workbench": "老板工作台"},
    "assistant": {
        "rules": [],
        "fallback": {
            "answer": "这个问题我还需要先确认数据来源。",
            "sources": [],
        },
    },
    "wechat": {
        "db_storage": "",
        "key_ref": "",
        "key_provider": "",
        "interval": 0.3,
        "hooks_file": "wechat_hooks.json",
    },
    "updated_at": "",
}

if LOCAL_ONLY:
    CONFIG_DEFAULT.pop("wechat", None)

KNOWLEDGE_DEFAULT: dict[str, Any] = {"schema": 1, "documents": []}


def _path(name: str) -> Path:
    ensure_data()
    return DATA / name


def _read(path: Path, default: dict[str, Any]) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"), parse_constant=_bad_number)
    except FileNotFoundError:
        if path.is_symlink():
            raise ValueError(f"{path.name} 是无效链接，已停止写入")
        return copy.deepcopy(default)
    except (ValueError, UnicodeError) as exc:
        raise ValueError(f"{path.name} 无法解析，已保留原文件，请从备份恢复") from exc
    if not isinstance(data, dict) or data.get("schema", 1) != 1:
        raise ValueError(f"{path.name} 的结构或版本不受支持，已保留原文件")
    for key, val in default.items():
        if key in data and isinstance(val, (dict, list)) and not isinstance(data[key], type(val)):
            raise ValueError(f"{path.name} 中 {key} 的格式有误，已保留原文件")
        if isinstance(val, list) and any(not isinstance(item, dict) for item in data.get(key, [])):
            raise ValueError(f"{path.name} 中 {key} 的条目格式有误，已保留原文件")
        if key not in data:
            data[key] = copy.deepcopy(val)
    return data


def _bad_number(value: str) -> None:
    raise ValueError(f"无效数值 {value}")


def _write_atomic(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2, allow_nan=False)
            f.flush()
            os.fsync(f.fileno())
        for attempt in range(6):
            try:
                os.replace(tmp, path)
                break
            except PermissionError:
                if os.name != "nt" or attempt == 5:
                    raise
                time.sleep(0.02 * (2 ** attempt))
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def load_state() -> dict[str, Any]:
    with transaction():
        return _read(_path("state.json"), STATE_DEFAULT)


def save_state(state: dict[str, Any]) -> None:
    with transaction():
        state["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        _write_atomic(_path("state.json"), state)


def load_config() -> dict[str, Any]:
    with transaction():
        return _read(_path("config.json"), CONFIG_DEFAULT)


def save_config(cfg: dict[str, Any]) -> None:
    with transaction():
        cfg["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        _write_atomic(_path("config.json"), cfg)


def load_knowledge() -> dict[str, Any]:
    with transaction():
        return _read(_path("knowledge.json"), KNOWLEDGE_DEFAULT)


def save_knowledge(kb: dict[str, Any]) -> None:
    with transaction():
        _write_atomic(_path("knowledge.json"), kb)


def next_id(items: list[dict[str, Any]], prefix: str) -> str:
    """生成可读且递增的 id，如 d-0006 / a-0005。

    兼容迁移来的复合 id（d-3-0005 / a-1-0002）：取最后一段数字参与递增，
    避免与新建 id 冲突。
    """
    nums = []
    for it in items:
        raw = str(it.get("id", ""))
        if not raw.startswith(prefix + "-"):
            continue
        tail = raw[len(prefix) + 1:]
        try:
            nums.append(int(tail.split("-")[-1]))
        except ValueError:
            pass
    return f"{prefix}-{(max(nums) + 1) if nums else 1:04d}"


@transaction()
def append_audit(action: str, detail: str = "", actor: str = "董事长", *,
                 state: dict[str, Any] | None = None) -> dict[str, Any]:
    if state is None:
        state = load_state()
    entry = {
        "id": next_id(state["audit"], "a"),
        "action": action,
        "detail": detail,
        "actor": actor,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    state["audit"].append(entry)
    state["audit"] = state["audit"][-2000:]
    save_state(state)
    return entry


def data_files() -> dict[str, Path]:
    return {n: _path(n) for n in ("state.json", "config.json", "knowledge.json", "agenda.json", "intel.json", "stats.json")}
