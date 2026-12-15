"""API 端到端验证：登录 → 指标 → 分身 → 草稿 → 确认 → 审计 → 租户隔离。

用法（服务启动后）：python test_api.py [base_url]
推荐用 python run_tests.py：自动起独立测试库 + 临时服务，不污染开发库。
"""
import shutil
import sys
import tempfile
import time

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

    test_local_session()
    test_frontend_serving()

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

    # 外部 Agent（WorkBuddy 专家）写稿 → 只进待确认队列，不发送
    r = client.post("/api/drafts", json={"text": "测试专家草稿", "target": "测试对象", "source": "test_api"},
                    headers=headers)
    ext = r.json() if r.status_code == 201 else {}
    check("专家写稿进待确认队列", r.status_code == 201 and ext.get("status") == "pending", r.text[:120])
    if ext.get("id"):
        pending_ids = [d["id"] for d in client.get("/api/drafts", headers=headers).json()]
        check("新草稿出现在待确认列表", ext["id"] in pending_ids)
        r = client.post(f"/api/drafts/{ext['id']}/reject", headers=headers)
        check("放弃专家草稿", r.status_code == 200, r.text[:120])
    r = client.post("/api/drafts", json={"text": "x", "target": "y", "message_id": 999999}, headers=headers)
    check("关联不存在的消息被拒", r.status_code == 404, r.text[:120])
    r = client.post("/api/drafts", json={"text": "   ", "target": "y"}, headers=headers)
    check("空白草稿被拒", r.status_code == 422, r.text[:120])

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

    test_wechat(headers, token)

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


def test_frontend_serving():
    """一键安装模式：后端同源提供工作台页面，只放行项目根目录下白名单后缀的文件。"""
    r = client.get("/")
    check("同源首页 /", r.status_code == 200 and "boss-env.js" in r.text, r.status_code)
    check("页面不缓存（升级后立即生效）", r.headers.get("cache-control") == "no-cache", r.headers.get("cache-control"))
    r = client.get("/boss-env.js")
    check("boss-env.js 为后端动态版本", r.status_code == 200 and "BOSS_SERVED_BY_BACKEND = true" in r.text
          and "javascript" in r.headers.get("content-type", ""), r.text[:80])
    r = client.get("/app.js")
    check("前端脚本可访问", r.status_code == 200 and "javascript" in r.headers.get("content-type", ""), r.status_code)
    blocked = ["/.env", "/backend/.env", "/README.md", "/seed.py", "/backend/seed.py", "/boss_workbench.db",
               "/.gitignore", "/..%2Fbackend%2F.env", "/%2e%2e/backend/.env", "/backend%5C.env",
               "/installer/setup_helper.py", "/not-exist.js"]
    leaks = [p for p in blocked if client.get(p).status_code != 404]
    check("敏感文件 / 子目录 / 路径穿越一律 404", not leaks, leaks)
    check("/health 不受影响", client.get("/health").json().get("status") == "ok")


def test_local_session():
    """本机工作台免密会话：本机回环 + 本机页面放行；外站页面 / DNS 重绑定 / 沙箱页面一律拒绝。"""
    r = client.post("/api/auth/local-session", json={})
    ok = r.status_code == 200 and r.json().get("access_token")
    check("本机会话：本机直连拿到令牌", ok, "" if ok else r.text[:120])
    if ok:
        h = {"Authorization": f"Bearer {r.json()['access_token']}"}
        check("本机会话：令牌可用", client.get("/api/metrics", headers=h).status_code == 200)
    r = client.post("/api/auth/local-session", json={}, headers={"Origin": "http://localhost:8123"})
    check("本机会话：本机页面（localhost:8123）放行", r.status_code == 200, r.status_code)
    r = client.post("/api/auth/local-session", json={}, headers={"Origin": "https://evil.example"})
    check("本机会话：外站页面拒绝", r.status_code == 403, r.status_code)
    r = client.post("/api/auth/local-session", json={}, headers={"Origin": "null"})
    check("本机会话：沙箱/本地文件页面（Origin null）拒绝", r.status_code == 403, r.status_code)
    r = client.post("/api/auth/local-session", json={}, headers={"Host": "evil.example:8000"})
    check("本机会话：DNS 重绑定（Host 非本机）拒绝", r.status_code == 403, r.status_code)
    r = client.post("/api/auth/local-session", json={"tenant": "retail"})
    check("本机会话：可指定租户", r.status_code == 200 and r.json()["user"]["tenant_id"] != 1, r.status_code)
    r = client.post("/api/auth/local-session", json={"tenant": "no-such-tenant"})
    check("本机会话：不存在的租户 404", r.status_code == 404, r.status_code)


def test_wechat(headers, token):
    """微信读取：未启动 409 → 用假微信目录启动 → 按需查询 → hook → 实时事件 → 老板亲自回复自动结案 → SSE。"""
    r = client.get("/api/wechat/chats", headers=headers)
    check("微信未启动时查询返回 409", r.status_code == 409, r.text[:100])

    from wechat_fake import FakeWeChat  # 测试 / 演示用的假微信 4.x 目录（真实 SQLite WAL 写入）

    tmp = tempfile.mkdtemp(prefix="boss_api_wx_")
    fake = FakeWeChat(tmp).init()
    try:
        r = client.post("/api/realtime/start", json={"mode": "decrypted_dir", "path": str(fake.storage)}, headers=headers)
        check("启动微信读取（已解密目录）", r.status_code == 200 and r.json()["monitor"]["running"], r.text[:150])

        chats = client.get("/api/wechat/chats", headers=headers).json().get("chats", [])
        check("微信会话列表", any(c["chat_name"] == "东区矿山管理群" for c in chats), len(chats))
        r = client.get("/api/wechat/messages", params={"chat": "李总"}, headers=headers).json()
        check("微信历史消息", len(r.get("messages", [])) == 2, str(r)[:150])
        r = client.get("/api/wechat/search", params={"q": "毛利"}, headers=headers).json()
        check("微信搜索", len(r.get("hits", [])) == 1, str(r)[:150])

        r = client.put("/api/wechat/hooks/api-test", headers=headers, json={
            "name": "付款提醒", "match": {"keywords": ["付款"]}, "actions": [{"type": "command", "run": "calc.exe"}]})
        check("API 不能添加本机命令 hook", r.status_code == 400, r.text[:100])
        r = client.put("/api/wechat/hooks/api-test", headers=headers, json={
            "name": "付款提醒", "match": {"keywords": ["付款"]},
            "actions": [{"type": "proactive", "priority": "urgent"}, {"type": "draft", "template": "收到，我核对后回复您。"}]})
        check("API 添加 hook", r.status_code == 200, r.text[:150])
        r = client.post("/api/wechat/hooks/test", json={"text": "下周付款", "is_group": False}, headers=headers).json()
        check("hook 试跑命中", [h["id"] for h in r.get("matched", [])] == ["api-test"], r)

        after = client.get("/api/wechat/events", headers=headers).json()["latest_seq"]
        t0 = time.time()
        fake.send("李总", "华信尾款下周付款，合同照旧")
        r = client.get("/api/wechat/events", params={"after": after, "wait": 5}, headers=headers).json()
        evs = [e for e in r["events"] if e["kind"] == "message.received"]
        check("长轮询实时收到新消息", evs and evs[0]["data"]["text"] == "华信尾款下周付款，合同照旧",
              f"{(time.time() - t0) * 1000:.0f}ms")
        check("事件带命中的 hook", evs and "api-test" in evs[0]["data"]["hooks"])
        d0 = evs[0]["data"] if evs else {}
        check("事件带 Cole 研判结论（工作台实时流直接显示）",
              (d0.get("triage") or {}).get("outcome") in {"proactive", "duplicate", "archive", "ignore"}, d0.get("triage"))
        check("事件带端到端延迟 lag_ms", isinstance(d0.get("lag_ms"), (int, float)), d0.get("lag_ms"))

        time.sleep(0.6)  # hook 动作在线程池里异步执行
        items = client.get("/api/realtime/proactive", headers=headers).json()
        item = next((i for i in items if "华信尾款下周付款" in i["content"]), None)
        check("hook 把消息放进主动关注（加急）", item is not None and item["priority"] == "urgent", item)
        drafts = client.get("/api/drafts", headers=headers).json()
        hook_draft = next((d for d in drafts if d["text"] == "收到，我核对后回复您。"), None)
        check("hook 生成待确认草稿（未发送）", hook_draft is not None and hook_draft["status"] == "pending")
        if hook_draft:
            client.post(f"/api/drafts/{hook_draft['id']}/reject", headers=headers)

        fake.send("李总", "知道了，按合同走", is_self=True)
        r = client.get("/api/wechat/events", params={"after": evs[0]["seq"] if evs else after, "wait": 5},
                       headers=headers).json()
        check("老板发出的消息也实时推送", any(e["kind"] == "message.sent" for e in r["events"]))
        time.sleep(0.3)
        open_ids = [i["id"] for i in client.get("/api/realtime/proactive", headers=headers).json()]
        check("老板在微信亲自回复后，提醒自动关闭", item is not None and item["id"] not in open_ids)

        with client.stream("GET", "/api/wechat/stream", params={"access_token": token, "after": 0}) as s:
            ok = s.status_code == 200 and "text/event-stream" in s.headers.get("content-type", "")
            got = False
            if ok:
                for line in s.iter_lines():
                    if line.startswith("event: "):
                        got = True
                        break
            check("SSE 实时流（access_token 参数）", ok and got, s.status_code)

        rr = client.post("/api/auth/login", json={"username": "admin", "password": "admin123", "tenant": "retail"})
        if rr.status_code == 200:
            rh = {"Authorization": f"Bearer {rr.json()['access_token']}"}
            check("其他租户读不到这个微信", client.get("/api/wechat/chats", headers=rh).status_code == 403)

        r = client.delete("/api/wechat/hooks/api-test", headers=headers)
        check("删除 hook", r.status_code == 200, r.text[:100])
        audit = client.get("/api/audit", headers=headers).json()
        actions = {a["action"] for a in audit}
        check("审计含 hook 设置与自动结案", {"设置微信 Hook", "老板已亲自回复"} <= actions, sorted(actions)[:12])
    finally:
        client.post("/api/realtime/stop", headers=headers)
        fake.close()
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(1 if main() else 0)
