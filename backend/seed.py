"""种子脚本：从前端 config.js 导入演示数据，写入数据库。

用法：
  python seed.py                 # 导入 config.js（制造业主客户）
  python seed.py retail          # 导入 config.retail.example.js
  python seed.py chairman        # 导入 config.chairman.example.js（地产矿业 · 商会）
  python seed.py --reset         # 先清空再导入

创建老板账号 admin，密码取环境变量 ADMIN_PASSWORD（一键安装时随机生成），没设时为演示密码 admin123。
租户已存在且 admin 仍是演示密码时，设置了 ADMIN_PASSWORD 会把它换成新密码（不改动其他数据）。
找 node：环境变量 NODE_BIN，没设时用 PATH 里的 node。
"""
import os
import sys
import json
import subprocess
from pathlib import Path

from app.database import SessionLocal, engine
from app import models
from app.security import hash_password, verify_password

ROOT = Path(__file__).resolve().parent.parent
DEMO_PASSWORD = "admin123"
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD") or DEMO_PASSWORD
NODE_BIN = os.environ.get("NODE_BIN") or "node"


PRESET_FILES = {
    "retail": "config.retail.example.js",
    "chairman": "config.chairman.example.js",
}


def load_config(which: str = "main") -> dict:
    filename = PRESET_FILES.get(which, "config.js")
    src = (ROOT / filename).read_text(encoding="utf-8")
    # 用 node 执行 config.js（它挂到 window.CONFIG），导出 JSON
    script = f"global.window={{}};{src};process.stdout.write(JSON.stringify(global.window.CONFIG));"
    out = subprocess.check_output([NODE_BIN, "-e", script], cwd=str(ROOT))
    return json.loads(out)


def seed(which: str = "main", reset: bool = False):
    models.Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    cfg = load_config(which)
    slug = which if which in PRESET_FILES else "default"

    try:
        if reset:
            for model in [models.ProactiveItem, models.ProactivePolicy, models.RealtimeFunnelStat,
                          models.AuditLog, models.Draft, models.Message,
                          models.Document, models.Metric, models.User, models.Tenant]:
                db.query(model).delete()
            db.commit()

        exists = db.query(models.Tenant).filter(models.Tenant.slug == slug).first()
        if exists:
            admin = db.query(models.User).filter(models.User.tenant_id == exists.id,
                                                 models.User.username == "admin").first()
            if admin and ADMIN_PASSWORD != DEMO_PASSWORD and verify_password(DEMO_PASSWORD, admin.password_hash):
                admin.password_hash = hash_password(ADMIN_PASSWORD)
                db.commit()
                print(f"租户 {slug} 已存在：admin 的演示密码已换成 ADMIN_PASSWORD")
            else:
                print(f"租户 {slug} 已存在，跳过（如需重建加 --reset）")
            return

        tenant = models.Tenant(
            name=cfg["brand"]["company"],
            slug=slug,
            config_json=json.dumps(cfg, ensure_ascii=False),
        )
        db.add(tenant)
        db.flush()

        db.add(models.User(
            tenant_id=tenant.id, username="admin", display_name=cfg["brand"]["boss"],
            password_hash=hash_password(ADMIN_PASSWORD), role="boss",
        ))

        # KPI
        for i, k in enumerate(cfg["metrics"]["kpis"]):
            value = {key: k[key] for key in ("value", "change", "dir", "foot") if key in k}
            db.add(models.Metric(
                tenant_id=tenant.id, category="kpi", key=f"kpi_{i}", label=k["label"],
                value_json=json.dumps(value, ensure_ascii=False), sort_order=i,
            ))

        # 趋势
        for key in ("months", "revenue", "profit"):
            db.add(models.Metric(
                tenant_id=tenant.id, category="trend", key=key, label=key,
                value_json=json.dumps(cfg["metrics"]["trend"][key], ensure_ascii=False),
            ))

        # 大区
        for i, r in enumerate(cfg["metrics"]["regions"]):
            db.add(models.Metric(
                tenant_id=tenant.id, category="region", key=f"region_{i}", label=r["name"],
                value_json=json.dumps({"value": r["value"], "color": r.get("color", "")}, ensure_ascii=False),
                sort_order=i,
            ))

        # 文档
        for d in cfg["knowledge"]["docs"]:
            db.add(models.Document(
                tenant_id=tenant.id, title=d["title"], category=d["cat"],
                content=d.get("desc", ""), meta=d.get("meta", ""),
            ))

        # 消息（草稿的 message_id 关联第 streamIdx 条）
        msg_objs = []
        for m in cfg["messages"]["stream"]:
            obj = models.Message(
                tenant_id=tenant.id, sender=m["name"], channel=m["src"],
                content=m["text"], source=m.get("source", ""), replied=False,
            )
            db.add(obj)
            msg_objs.append(obj)
        db.flush()

        # 预置一条待确认草稿（与演示"华信续约"路径一致）
        draft_rule = next((r for r in cfg["assistant"]["rules"] if r.get("draft")), None)
        if draft_rule and msg_objs:
            d = draft_rule["draft"]
            idx = d.get("streamIdx", 0)
            target_msg = msg_objs[idx] if idx < len(msg_objs) else msg_objs[0]
            db.add(models.Draft(
                tenant_id=tenant.id, text=d["text"], target=d["target"],
                source=d.get("source", ""), status="pending", message_id=target_msg.id,
            ))

        db.commit()
        pwd_note = "admin123（演示密码）" if ADMIN_PASSWORD == DEMO_PASSWORD else "见 ADMIN_PASSWORD"
        print(f"种子完成：租户={tenant.name}({slug}) 账号=admin 密码={pwd_note} "
              f"KPI={len(cfg['metrics']['kpis'])} 文档={len(cfg['knowledge']['docs'])} "
              f"消息={len(msg_objs)}")
    finally:
        db.close()


if __name__ == "__main__":
    which = next((a for a in sys.argv[1:] if a in PRESET_FILES), "main")
    reset = "--reset" in sys.argv
    seed(which, reset)
