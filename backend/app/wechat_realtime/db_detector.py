"""微信 4.x 本地目录检测与 db_storage 变更探测（移植自 WeChatDataAnalysis）。

Windows：注册表 FileSavePath，以及「文档」下的 xwechat_files 等目录。
macOS（实验性）：微信 4.x 的数据在沙盒容器里
  ~/Library/Containers/com.tencent.xinWeChat/Data/Documents/xwechat_files/<wxid>/db_storage
（这个目录受 macOS 隐私保护，读取它的程序需要用户授权。）
"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

COMMON_DIR_NAMES = ("WeChat Files", "xwechat_files", "Weixin Files")
MAC_CONTAINER_DOCS = Path("Library") / "Containers" / "com.tencent.xinWeChat" / "Data" / "Documents"


def _candidate_roots(home: Path | None = None) -> list[Path]:
    roots: list[Path] = []
    use_registry = home is None  # 测试指定 home 时不读本机注册表
    home = home or Path.home()
    docs_candidates = [home / "Documents", home / "文档"]
    if sys.platform == "darwin" or (home / MAC_CONTAINER_DOCS).exists():
        docs_candidates.insert(0, home / MAC_CONTAINER_DOCS)

    if os.name == "nt" and use_registry:
        try:
            import winreg  # type: ignore

            for sub_key in (
                r"Software\Tencent\WeChat",
                r"Software\Tencent\Weixin",
            ):
                try:
                    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, sub_key) as k:
                        val, _ = winreg.QueryValueEx(k, "FileSavePath")
                        if val and val != "MyDocument:":
                            p = Path(str(val))
                            if p.exists():
                                roots.append(p)
                except OSError:
                    continue
        except Exception:
            pass

    for doc_dir in docs_candidates:
        for name in COMMON_DIR_NAMES:
            p = doc_dir / name
            try:
                if p.exists():
                    roots.append(p)
            except OSError:  # macOS 未授权时访问容器目录可能直接报错
                continue

    # 去重保持顺序
    uniq: list[Path] = []
    seen: set[str] = set()
    for r in roots:
        key = str(r.resolve()).lower()
        if key not in seen:
            seen.add(key)
            uniq.append(r)
    return uniq


def detect_wechat_db_storage(home: Path | None = None) -> list[dict[str, Any]]:
    """探测本机已登录/存在数据库的微信账号及其 db_storage 路径（home 仅供测试指定）。"""
    found: list[dict[str, Any]] = []
    seen: set[str] = set()

    for root in _candidate_roots(home):
        try:
            entries = list(root.iterdir())
        except OSError:
            continue
        for entry in entries:
            if not entry.is_dir():
                continue
            if entry.name in {"All Users", "Applet", "WMPF", "all_users"}:
                continue
            db_storage = entry / "db_storage"
            if db_storage.is_dir():
                key = str(db_storage.resolve()).lower()
                if key in seen:
                    continue
                seen.add(key)
                has_msg = (db_storage / "message").is_dir() or any(db_storage.glob("message_*.db"))
                found.append(
                    {
                        "account": entry.name,
                        "wxid_dir": str(entry),
                        "db_storage_path": str(db_storage),
                        "has_message_dir": has_msg,
                    }
                )
    return found


def scan_db_storage_mtime_ns(db_storage_dir: str | Path) -> int:
    """低开销扫描 db_storage 下消息/会话/联系人相关库的最新 mtime_ns（含 -wal/-shm）。"""
    base = str(db_storage_dir)
    max_ns = 0
    allow = {"message", "session", "contact", "head_image", "bizchat"}
    try:
        for root, dirs, files in os.walk(base):
            if root == base:
                dirs[:] = [d for d in dirs if str(d or "").lower() in allow]
            for fn in files:
                name = str(fn or "").lower()
                if not name.endswith((".db", ".db-wal", ".db-shm")):
                    continue
                if not any(k in name for k in ("message", "session", "contact", "name2id")):
                    continue
                try:
                    st = os.stat(os.path.join(root, fn))
                    m_ns = int(getattr(st, "st_mtime_ns", 0) or 0)
                    if m_ns <= 0:
                        m_ns = int(float(getattr(st, "st_mtime", 0.0) or 0.0) * 1_000_000_000)
                    if m_ns > max_ns:
                        max_ns = m_ns
                except OSError:
                    continue
    except Exception:
        return 0
    return max_ns
