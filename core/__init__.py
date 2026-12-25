"""老板工作台 · 简化核心（纯本地文件，无云、无 ORM、无 Node）。

模块：
  store   读写 data/*.json（跨进程加锁、原子写）
  config  轻量配置 shim（给 wx/ 迁移模块用，不含任何密钥）
  wx      微信只读监听（从原 backend/app/wechat_realtime 原样搬来）
  api     只读本地 HTTP 接口（标准库 http.server）
  agenda  本机日程与待办（data/agenda.json）
  intel   本机情报库：新闻简报、行业情报、行情序列（data/intel.json）
  chamber 商会事务周汇总（只读）
  cli     技能调用的命令行（草稿闸门 / 微信查询 / 问答 / 晨报 / 日程待办 / 迁移）
  main    常驻入口（启动监听 + HTTP，写 pid/日志）
"""
from __future__ import annotations

import os
from pathlib import Path

# 唯一版本号来源：安装器、/health、大屏、install-summary.json 都从这里读
__version__ = "2.7.0"

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("BOSS_STATION_DATA") or ROOT / "data").expanduser().resolve()
LOCAL_ONLY = os.environ.get("BOSS_STATION_LOCAL") == "1" or not (ROOT / "core" / "wx" / "__init__.py").is_file()
WEB = ROOT / "web"


def ensure_data() -> None:
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
