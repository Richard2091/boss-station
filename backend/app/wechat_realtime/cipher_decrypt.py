"""SQLCipher 4.0 / WCDB 数据库页级只读解密与密钥校验（移植自 WeChatDataAnalysis wechat_decrypt.py）。"""
from __future__ import annotations

import hashlib
import hmac
import os
from pathlib import Path
from typing import Any

from cryptography.hazmat.backends import default_backend
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from .wal_snapshot import merge_wal_snapshot

SQLITE_HEADER = b"SQLite format 3\x00"
PAGE_SIZE = 4096
KEY_SIZE = 32
SALT_SIZE = 16
IV_SIZE = 16
HMAC_SIZE = 64
RESERVE_SIZE = IV_SIZE + HMAC_SIZE


def _derive_mac_key(enc_key: bytes, salt: bytes) -> bytes:
    mac_salt = bytes(b ^ 0x3A for b in salt)
    return hashlib.pbkdf2_hmac("sha512", enc_key, mac_salt, 2, dklen=KEY_SIZE)


def _derive_sqlcipher_enc_key(key_material: bytes, salt: bytes) -> bytes:
    return hashlib.pbkdf2_hmac("sha512", key_material, salt, 256000, dklen=KEY_SIZE)


def _compute_page_hmac(mac_key: bytes, page: bytes, page_num: int) -> bytes:
    offset = SALT_SIZE if page_num == 1 else 0
    data_end = PAGE_SIZE - RESERVE_SIZE + IV_SIZE
    mac = hmac.new(mac_key, digestmod=hashlib.sha512)
    mac.update(page[offset:data_end])
    mac.update(page_num.to_bytes(4, "little"))
    return mac.digest()


def _resolve_page1_key_material(key_material: bytes, page1: bytes) -> tuple[bytes, bytes, str] | None:
    """自动识别 32 字节密钥是 raw_enc_key 还是 SQLCipher passphrase。"""
    if len(page1) < PAGE_SIZE:
        return None
    salt = page1[:SALT_SIZE]
    stored_page1_hmac = page1[PAGE_SIZE - HMAC_SIZE : PAGE_SIZE]
    candidates = [
        ("raw_enc_key", key_material, _derive_mac_key(key_material, salt)),
    ]
    derived_key = _derive_sqlcipher_enc_key(key_material, salt)
    candidates.append(("sqlcipher_passphrase", derived_key, _derive_mac_key(derived_key, salt)))

    for mode, enc_key, mac_key in candidates:
        if hmac.compare_digest(stored_page1_hmac, _compute_page_hmac(mac_key, page1, 1)):
            return enc_key, mac_key, mode
    return None


def _decrypt_page(enc_key: bytes, page: bytes, page_num: int) -> bytes:
    iv = page[PAGE_SIZE - RESERVE_SIZE : PAGE_SIZE - RESERVE_SIZE + IV_SIZE]
    offset = SALT_SIZE if page_num == 1 else 0
    encrypted_page = page[offset : PAGE_SIZE - RESERVE_SIZE]

    cipher = Cipher(algorithms.AES(enc_key), modes.CBC(iv), backend=default_backend())
    decryptor = cipher.decryptor()
    decrypted_page = decryptor.update(encrypted_page) + decryptor.finalize()
    if page_num == 1:
        return SQLITE_HEADER + decrypted_page + (b"\x00" * RESERVE_SIZE)
    return decrypted_page + (b"\x00" * RESERVE_SIZE)


def _parse_hex_key(key_hex: str) -> bytes:
    encoded = str(key_hex or "").strip()
    try:
        key_material = bytes.fromhex(encoded)
    except ValueError as exc:
        raise ValueError("密钥格式无效，应为 64 位十六进制字符串") from exc
    if len(key_material) != KEY_SIZE:
        raise ValueError("密钥长度无效，应为 32 字节（64 位十六进制）")
    return key_material


def validate_realtime_database_key(db_storage_path: str | Path, key_hex: str) -> dict[str, Any]:
    """校验密钥是否能解开 db_storage 下的 message / session 数据库首页。"""
    try:
        key_material = _parse_hex_key(key_hex)
    except ValueError:
        return {
            "valid": False,
            "required_roles": ["message", "session"],
            "verified_roles": [],
            "modes": {},
            "reason": "invalid_key_format",
        }

    try:
        root = Path(db_storage_path).expanduser().resolve(strict=True)
    except (OSError, RuntimeError):
        return {
            "valid": False,
            "required_roles": ["message", "session"],
            "verified_roles": [],
            "modes": {},
            "reason": "invalid_db_storage_path",
        }
    if not root.is_dir():
        return {
            "valid": False,
            "required_roles": ["message", "session"],
            "verified_roles": [],
            "modes": {},
            "reason": "invalid_db_storage_path",
        }

    def first_file(candidates: list[Path]) -> Path | None:
        for candidate in candidates:
            try:
                if candidate.is_file():
                    return candidate
            except OSError:
                continue
        return None

    combined = first_file([root / "MicroMsg.db", root / "micromsg.db"])
    session = first_file([root / "session" / "session.db", root / "session.db", root / "Session.db"]) or combined
    message_candidates: list[Path] = []
    for pattern_root, pattern in (
        (root / "message", "message_*.db"),
        (root, "message_*.db"),
        (root, "MSG*.db"),
        (root, "msg*.db"),
    ):
        try:
            message_candidates.extend(sorted(pattern_root.glob(pattern)))
        except OSError:
            continue
    message = first_file(message_candidates) or combined

    role_paths = {"message": message, "session": session}
    verified_roles: list[str] = []
    modes_by_role: dict[str, str] = {}
    for role, db_path in role_paths.items():
        if db_path is None:
            continue
        try:
            with db_path.open("rb", buffering=0) as stream:
                page1 = stream.read(PAGE_SIZE)
        except OSError:
            continue
        if page1.startswith(SQLITE_HEADER):
            verified_roles.append(role)
            modes_by_role[role] = "plaintext"
            continue
        resolved = _resolve_page1_key_material(key_material, page1)
        if resolved is not None:
            verified_roles.append(role)
            modes_by_role[role] = resolved[2]

    verified_roles.sort()
    valid = verified_roles == ["message", "session"]
    missing_roles = [r for r in ("message", "session") if r not in verified_roles]
    return {
        "valid": valid,
        "required_roles": ["message", "session"],
        "verified_roles": verified_roles,
        "modes": modes_by_role,
        "reason": "" if valid else "unverified_roles:" + ",".join(missing_roles),
    }


def decrypt_file_with_wal(src_db_path: str | Path, dst_db_path: str | Path, key_hex: str) -> dict[str, Any]:
    """安全只读复制源库并合并同目录 -wal 帧，解密写入隔离目标库（原子替换）。"""
    src = Path(src_db_path)
    dst = Path(dst_db_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    key_material = _parse_hex_key(key_hex)

    raw_db = src.read_bytes()
    if not raw_db or len(raw_db) < PAGE_SIZE:
        raise ValueError(f"数据库文件过小或为空: {src.name}")

    wal_path = Path(str(src) + "-wal")
    wal_bytes = wal_path.read_bytes() if wal_path.is_file() else b""

    # 若源库已是明文 SQLite，直接写出 WAL 合并快照
    if raw_db[:16] == SQLITE_HEADER:
        merged, wal_info = merge_wal_snapshot(raw_db, wal_bytes, PAGE_SIZE)
        tmp = dst.with_suffix(dst.suffix + ".tmp")
        tmp.write_bytes(merged)
        os.replace(tmp, dst)
        return {"mode": "plaintext", "pages": len(merged) // PAGE_SIZE, "wal": wal_info}

    resolved = _resolve_page1_key_material(key_material, raw_db[:PAGE_SIZE])
    if resolved is None:
        raise ValueError(f"密钥与数据库不匹配（HMAC 校验失败）: {src.name}")
    enc_key, mac_key, mode = resolved

    def verify_page(page: bytes, pgno: int) -> bool:
        if len(page) != PAGE_SIZE:
            return False
        stored_hmac = page[PAGE_SIZE - HMAC_SIZE : PAGE_SIZE]
        return hmac.compare_digest(stored_hmac, _compute_page_hmac(mac_key, page, pgno))

    merged, wal_info = merge_wal_snapshot(raw_db, wal_bytes, PAGE_SIZE, verify_page=verify_page)
    total_pages = len(merged) // PAGE_SIZE
    out = bytearray(total_pages * PAGE_SIZE)

    for page_idx in range(total_pages):
        page_num = page_idx + 1
        page = merged[page_idx * PAGE_SIZE : (page_idx + 1) * PAGE_SIZE]
        if len(page) < PAGE_SIZE:
            continue
        if page_num > 1 and not verify_page(page, page_num):
            raise ValueError(f"{src.name} 第 {page_num} 页 HMAC 校验失败")
        decrypted = _decrypt_page(enc_key, page, page_num)
        out[page_idx * PAGE_SIZE : (page_idx + 1) * PAGE_SIZE] = decrypted

    if not out[:16].startswith(SQLITE_HEADER):
        raise ValueError(f"{src.name} 解密后文件头校验失败")

    tmp = dst.with_suffix(dst.suffix + ".tmp")
    tmp.write_bytes(bytes(out))
    os.replace(tmp, dst)
    return {"mode": mode, "pages": total_pages, "wal": wal_info}
