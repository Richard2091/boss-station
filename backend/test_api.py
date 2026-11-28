"""API 端到端验证：登录 → 指标 → 分身 → 草稿 → 确认 → 审计 → 租户隔离。

用法（服务启动后）：python test_api.py [base_url]
推荐用 python run_tests.py：自动起独立测试库 + 临时服务，不污染开发库。
"""
import sys
import httpx

# 中文 Windows 控制台默认 GBK，打印 ¥ 等字符会抛 UnicodeEncodeError
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
client = httpx.Client(base_url=BASE, timeout=10)
passed = failed = 0


def check(name, ok, extra=""):
    global passed, failed
    print(f"{'PASS' if ok else 'FAIL'}  {name}{' — ' + str(extra) if extra else ''}")
    if ok:
        passed += 1
    else:
        failed += 1


def main():
    # 登录
    r = client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    check("登录成功", r.status_code == 200, r.text[:120] if r.status_code != 200 else "")
    if r.status_code != 200:
        return
    token = r.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 未登录访问被拒
    r = client.get("/api/metrics")
    check("未登录访问被拒", r.status_code == 401)

    # 指标
    r = client.get("/api/metrics", headers=headers)
    check("指标接口", r.status_code == 200 and len(r.json()["kpis"]) >= 1, r.text[:120])

    # 消息
    r = client.get("/api/messages", headers=headers)
    check("消息接口", r.status_code == 200 and len(r.json()) >= 1)

    # 分身问答：命中规则生成草稿
    r = client.post("/api/chat", json={"question": "华东上季度毛利率怎么样？"}, headers=headers)
    ok = r.status_code == 200 and r.json().get("sources")
    check("分身问答带来源", ok, r.text[:120])

    r = client.post("/api/chat", json={"question": "帮我回复华信集团的续约"}, headers=headers)
    data = r.json() if r.status_code == 200 else {}
    check("分身生成草稿", r.status_code == 200 and data.get("draft") is not None, r.text[:120])

    # 草稿列表（用刚生成的草稿 id，测试可重复运行）
    r = client.get("/api/drafts", headers=headers)
    drafts = r.json() if r.status_code == 200 else []
    check("待确认草稿列表", len(drafts) >= 1, f"count={len(drafts)}")

    new_draft_id = data.get("draft", {}).get("id") if data.get("draft") else None
    if new_draft_id:
        r = client.post(f"/api/drafts/{new_draft_id}/confirm", headers=headers)
        check("确认草稿", r.status_code == 200, r.text[:120])

        r = client.post(f"/api/drafts/{new_draft_id}/confirm", headers=headers)
        check("重复确认被拒", r.status_code == 400)

    # 消息流显示回复
    r = client.get("/api/messages", headers=headers)
    check("消息流显示已回复", any(m.get("replied") for m in r.json()))

    # 审计
    r = client.get("/api/audit", headers=headers)
    check("审计含发送消息", r.status_code == 200 and any(
        a["action"] == "发送消息" for a in r.json()), r.text[:150])

    # 知识库
    r = client.get("/api/knowledge", headers=headers)
    check("知识库接口", r.status_code == 200 and len(r.json()) >= 1)

    # 带 token 访问不存在的资源返回 404 而非越权
    r = client.post("/api/drafts/999999/confirm", headers=headers)
    check("跨租户/不存在资源 404", r.status_code == 404)

    # 租户隔离实证：retail 租户登录后看到的是自己的数据（8 篇文档、悦生活品牌）
    r = client.post("/api/auth/login", json={"username": "admin", "password": "admin123", "tenant": "retail"})
    if r.status_code == 200 and r.json()["user"]["tenant_id"] != 1:
        rtoken = r.json()["access_token"]
        rh = {"Authorization": f"Bearer {rtoken}"}
        rdocs = client.get("/api/knowledge", headers=rh).json()
        check("retail 租户独立数据", len(rdocs) == 8 and any("门店" in d["title"] for d in rdocs), f"docs={len(rdocs)}")
        rkpi = client.get("/api/metrics", headers=rh).json()
        check("default 数据不串租户", rkpi["kpis"][0]["value"] != "¥3.82亿", rkpi["kpis"][0]["value"])
    else:
        check("retail 租户登录（需先 seed retail）", r.status_code == 200, r.text[:100])

    print(f"\n合计 {passed + failed} 项，失败 {failed} 项")
    return failed


if __name__ == "__main__":
    sys.exit(1 if main() else 0)
