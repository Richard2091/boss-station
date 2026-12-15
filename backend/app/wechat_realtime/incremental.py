"""页级增量镜像：把微信 4.x 加密库（或明文 WAL 库）实时同步成一份只读明文镜像。

旧做法（monitor 第一版）：只要库有变化，就把整库读出来、合并 WAL、逐页解密、整库重写。
一个 200 MB 的 message_0.db 每次要几秒，消息多的时候根本跟不上。

本模块的做法，收到一条新消息通常只解密几页（毫秒级）：

1. **WAL 增量读取**：新消息先写进 ``xxx.db-wal``。只从上次读到的提交位置往后读，
   带着累计校验和续算；遇到新 salt（checkpoint 后 WAL 重置）才从头解析。
2. **主库按页比指纹**：主库只在 checkpoint 时变化。变化时比较每页末尾的 HMAC
   （SQLCipher 每次写页都换随机 IV，HMAC 随之变化），只解密变了的页。
3. **密钥派生只做一次**：PBKDF2（25.6 万轮）按库缓存，不再每次同步都算。
4. **镜像原地打补丁**：只改动变化的页，并把镜像头改成回滚日志模式，
   读取时用 ``immutable`` 只读打开，不产生 -wal/-shm，也不碰微信的源文件。

只读保证：源库和源 WAL 只用 ``open(..., 'rb')`` 读取，从不写入、加锁或改名。
"""
from __future__ import annotations

import hashlib
import hmac
import os
import sqlite3
import struct
from pathlib import Path
from typing import Any

from .cipher_decrypt import (
    HMAC_SIZE,
    PAGE_SIZE,
    SQLITE_HEADER,
    _compute_page_hmac,
    _decrypt_page,
    _parse_hex_key,
    _resolve_page1_key_material,
)
from .wal_snapshot import _checksum

WAL_HEADER_SIZE = 32
FRAME_HEADER_SIZE = 24
_WAL_MAGICS = (0x377F0682, 0x377F0683)


def _file_sig(path: Path) -> tuple[int, int] | None:
    """(大小, 修改时间 ns)，文件不存在返回 None。只做 stat，开销极低。"""
    try:
        st = os.stat(path)
    except OSError:
        return None
    return (int(st.st_size), int(getattr(st, "st_mtime_ns", 0) or int(st.st_mtime * 1e9)))


class TornReadError(RuntimeError):
    """读到了正在写入的半页（HMAC 不符），下一轮重试即可。"""


class WalTracker:
    """增量解析 SQLite WAL，只保留「最近一次提交」为止的页。"""

    def __init__(self, page_size: int = PAGE_SIZE):
        self.page_size = page_size
        self.generation = 0
        self._clear()

    def _clear(self) -> None:
        self.salt: bytes | None = None
        self.endian = "<"
        self.state: tuple[int, int] = (0, 0)
        self.commit_end = WAL_HEADER_SIZE
        self.committed: dict[int, bytes] = {}
        self.db_size = 0  # 最近一次提交后的库页数；0 表示当前 WAL 里没有有效提交

    def _drop(self) -> bool:
        had = bool(self.committed) or bool(self.db_size)
        self._clear()
        return had

    def update(self, wal_path: Path) -> bool:
        """读取新追加的帧。返回 True 表示「已提交内容」有变化。"""
        try:
            f = open(wal_path, "rb")
        except OSError:
            return self._drop()

        with f:
            header = f.read(WAL_HEADER_SIZE)
            if len(header) < WAL_HEADER_SIZE:
                return self._drop()
            magic, version, page_size = struct.unpack(">III", header[:12])
            if magic not in _WAL_MAGICS or version != 3007000 or page_size != self.page_size:
                return self._drop()
            endian = "<" if magic == 0x377F0682 else ">"
            header_state = _checksum(header[:24], endian)
            if header_state != struct.unpack(">II", header[24:32]):
                # 头正在被改写（WAL 重置中途），本轮不动，下一轮再读
                return False

            salt = header[16:24]
            changed = False
            size_now = os.fstat(f.fileno()).st_size
            if salt != self.salt or size_now < self.commit_end:
                changed = self._drop()
                self.salt = salt
                self.endian = endian
                self.state = header_state
                self.generation += 1

            f.seek(self.commit_end)
            data = f.read()

        frame_size = FRAME_HEADER_SIZE + self.page_size
        base = self.commit_end
        state = self.state
        pending: dict[int, bytes] = {}
        pos = 0
        while pos + frame_size <= len(data):
            frame_header = data[pos : pos + FRAME_HEADER_SIZE]
            if frame_header[8:16] != self.salt:
                break  # 上一代残留帧
            pgno, db_size = struct.unpack(">II", frame_header[:8])
            if pgno == 0:
                break
            page = data[pos + FRAME_HEADER_SIZE : pos + frame_size]
            state = _checksum(page, self.endian, _checksum(frame_header[:8], self.endian, state))
            if state != struct.unpack(">II", frame_header[16:24]):
                break  # 写到一半的帧：按 SQLite 的规则视为日志结尾
            pending[pgno] = page
            pos += frame_size
            if db_size:
                self.committed.update(pending)
                pending.clear()
                if self.committed and max(self.committed) > db_size:
                    self.committed = {n: p for n, p in self.committed.items() if n <= db_size}
                self.db_size = db_size
                self.state = state
                self.commit_end = base + pos
                changed = True
        return changed


class IncrementalMirror:
    """单个库文件的增量明文镜像。"""

    def __init__(self, src: Path, dst: Path, key_hex: str | None):
        self.src = Path(src)
        self.dst = Path(dst)
        self.wal_path = Path(str(self.src) + "-wal")
        self._key_material = _parse_hex_key(key_hex) if key_hex else None
        self._enc_key: bytes | None = None
        self._mac_key: bytes | None = None
        self.plaintext: bool | None = None
        self.main_sig: tuple[int, int] | None = None
        self.wal_sig: tuple[int, int] | None = None
        self.main_fp: list[bytes] = []
        self.main_pages = 0
        self.wal = WalTracker(PAGE_SIZE)
        self.overlay_fp: dict[int, bytes] = {}
        self.mirror_pages = 0
        self.ready = False
        self.last_pages_written = 0
        self.total_pages_written = 0
        self.last_change_at = 0.0

    # ---------- 变化检测 ----------
    def signature(self) -> tuple:
        return (_file_sig(self.src), _file_sig(self.wal_path))

    def has_changed(self) -> bool:
        return not self.ready or self.signature() != (self.main_sig, self.wal_sig)

    # ---------- 页处理 ----------
    def _fp(self, page: bytes) -> bytes:
        if self.plaintext:
            return hashlib.blake2b(page, digest_size=16).digest()
        return page[PAGE_SIZE - HMAC_SIZE : PAGE_SIZE]

    def _ensure_keys(self, page1: bytes) -> None:
        if self.plaintext is None:
            self.plaintext = page1[:16] == SQLITE_HEADER
        if self.plaintext or self._enc_key is not None:
            return
        if self._key_material is None:
            raise ValueError(f"{self.src.name} 是加密库，需要提供数据库密钥")
        resolved = _resolve_page1_key_material(self._key_material, page1)
        if resolved is None:
            raise ValueError(f"密钥与数据库不匹配（HMAC 校验失败）: {self.src.name}")
        self._enc_key, self._mac_key, _ = resolved

    def _plain(self, page: bytes, pgno: int) -> bytes:
        if len(page) != PAGE_SIZE:
            raise TornReadError(f"{self.src.name} 第 {pgno} 页不完整")
        if self.plaintext:
            out = page
        else:
            stored = page[PAGE_SIZE - HMAC_SIZE : PAGE_SIZE]
            if not hmac.compare_digest(stored, _compute_page_hmac(self._mac_key, page, pgno)):
                raise TornReadError(f"{self.src.name} 第 {pgno} 页 HMAC 不符（可能正在写入）")
            out = _decrypt_page(self._enc_key, page, pgno)
        if pgno == 1:
            if out[:16] != SQLITE_HEADER:
                raise ValueError(f"{self.src.name} 解密后文件头校验失败")
            # 镜像改为回滚日志模式：只读打开时不需要 -wal/-shm
            out = out[:18] + b"\x01\x01" + out[20:]
        return out

    def _read_main_page(self, pgno: int) -> bytes:
        with open(self.src, "rb") as f:
            f.seek((pgno - 1) * PAGE_SIZE)
            return f.read(PAGE_SIZE)

    # ---------- 同步 ----------
    def sync(self) -> bool:
        """把源库最新已提交状态同步到镜像。返回 True 表示镜像内容有变化。"""
        main_sig = _file_sig(self.src)
        wal_sig = _file_sig(self.wal_path)
        if main_sig is None:
            raise FileNotFoundError(str(self.src))
        if self.ready and main_sig == self.main_sig and wal_sig == self.wal_sig:
            self.last_pages_written = 0
            return False

        try:
            return self._sync(main_sig, wal_sig)
        except TornReadError:
            # 下一轮强制重读主库与 WAL
            self.main_sig = None
            self.wal_sig = None
            self.wal = WalTracker(PAGE_SIZE)
            self.overlay_fp = {p: b"" for p in self.overlay_fp}
            raise

    def _sync(self, main_sig, wal_sig) -> bool:
        main_raw: bytes | None = None
        new_main_fp = self.main_fp
        n_main = self.main_pages
        main_dirty: set[int] = set()

        if not self.ready or main_sig != self.main_sig:
            main_raw = self.src.read_bytes()
            if len(main_raw) < PAGE_SIZE:
                raise TornReadError(f"{self.src.name} 文件过小或正在写入")
            self._ensure_keys(main_raw[:PAGE_SIZE])
            n_main = len(main_raw) // PAGE_SIZE
            new_main_fp = [self._fp(main_raw[i * PAGE_SIZE : (i + 1) * PAGE_SIZE]) for i in range(n_main)]
            old = self.main_fp if self.ready else []
            main_dirty = {i + 1 for i in range(n_main) if i >= len(old) or old[i] != new_main_fp[i]}

        self.wal.update(self.wal_path)
        eff_size = self.wal.db_size or n_main
        overlay = {p: pg for p, pg in self.wal.committed.items() if p <= eff_size}

        writes: dict[int, bytes] = {}
        new_overlay_fp: dict[int, bytes] = {}
        for pgno, page in overlay.items():
            fp = self._fp(page)
            new_overlay_fp[pgno] = fp
            if self.overlay_fp.get(pgno) != fp or not self.ready:
                writes[pgno] = self._plain(page, pgno)

        restore = {p for p in self.overlay_fp if p not in overlay}
        for pgno in sorted(main_dirty | restore):
            if pgno in overlay or pgno > eff_size or pgno > n_main:
                continue
            if main_raw is not None:
                page = main_raw[(pgno - 1) * PAGE_SIZE : pgno * PAGE_SIZE]
            else:
                page = self._read_main_page(pgno)
            old_fp = self.overlay_fp.get(pgno)
            if old_fp and old_fp == self._fp(page):
                # checkpoint 把 WAL 帧原样拷进主库：镜像里已经是这页内容，不用再解密
                continue
            writes[pgno] = self._plain(page, pgno)

        size_changed = eff_size != self.mirror_pages
        self.dst.parent.mkdir(parents=True, exist_ok=True)
        mode = "r+b" if self.dst.exists() else "w+b"
        with open(self.dst, mode) as f:
            for pgno in sorted(writes):
                f.seek((pgno - 1) * PAGE_SIZE)
                f.write(writes[pgno])
            f.truncate(eff_size * PAGE_SIZE)

        self.main_fp = new_main_fp
        self.main_pages = n_main
        self.main_sig = main_sig
        self.wal_sig = wal_sig
        self.overlay_fp = new_overlay_fp
        self.mirror_pages = eff_size
        self.ready = True
        self.last_pages_written = len(writes)
        self.total_pages_written += len(writes)
        changed = bool(writes) or size_changed
        if changed:  # 源文件最后修改时间：用来算「微信落盘 → 我们读到」的真实延迟
            self.last_change_at = max(main_sig[1], wal_sig[1] if wal_sig else 0) / 1e9
        return changed

    def connect(self) -> sqlite3.Connection:
        """只读打开镜像（immutable：不加锁、不建 -wal/-shm）。"""
        uri = self.dst.resolve().as_uri() + "?mode=ro&immutable=1"
        conn = sqlite3.connect(uri, uri=True, check_same_thread=False)
        conn.text_factory = bytes
        return conn

    def stats(self) -> dict[str, Any]:
        return {
            "file": self.src.name,
            "ready": self.ready,
            "encrypted": self.plaintext is False,
            "pages": self.mirror_pages,
            "wal_pages": len(self.overlay_fp),
            "last_pages_written": self.last_pages_written,
            "total_pages_written": self.total_pages_written,
        }
