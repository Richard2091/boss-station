"""老板工作台。客户版仅使用标准库与本机文件。"""
from __future__ import annotations

import os
from pathlib import Path

# 唯一版本号来源：安装器、/health、大屏、install-summary.json 都从这里读
__version__ = "2.7.0"

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("BOSS_STATION_DATA") or ROOT / "data").expanduser().resolve()
LOCAL_ONLY = os.environ.get("BOSS_STATION_LOCAL") == "1" or not (ROOT / "core" / "wx" / "__init__.py").is_file()
WEB = ROOT / "web"
if LOCAL_ONLY and (WEB / "desktop" / "index.html").is_file():
    WEB = WEB / "desktop"
BUNDLE = ROOT / "packaging" / "macos"
if not LOCAL_ONLY or not (BUNDLE / "workbuddy/experts/chairman-office/.codebuddy-plugin/plugin.json").is_file():
    BUNDLE = ROOT


def ensure_data() -> None:
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
