# 后端骨架（阶段 1+2）

把前端演示的内存状态搬进真实后端：登录鉴权、租户隔离、审计、业务闭环全部落库。

## 快速开始（本地零依赖）

```bash
cd backend
python -m venv .venv
# Windows

.venv\Scripts\activate
pip install -r requirements.txt

python seed.py                 # 导入 config.js 演示数据（创建 admin/admin123）
uvicorn app.main:app --reload --port 8000
```

打开 http://127.0.0.1:8000/docs 看 API 文档。

## 测试

```bash
python run_tests.py             # 推荐：临时测试库 + 随机端口起服务 + API 15 项 + MCP 12 工具
python run_tests.py --api-only  # 只跑 API（无需 mcp-server 的 node_modules）
python test_api.py [base_url]   # 对已启动的服务直接跑（会写入该服务所连的数据库）
```

`run_tests.py` 会自动导入 default + retail 两个租户，结束后删除测试库，不会改动开发库 `boss_workbench.db`。

## 默认账号

- 用户名 `admin` / 密码 `admin123`（种子脚本创建，老板角色，仅限本地演示）
- `SECRET_KEY` 为默认值时启动会打印告警；部署前复制 `.env.example` 为 `.env` 并设置随机值，例如 `python -c "import secrets; print(secrets.token_urlsafe(48))"`
- 另一个客户模板：`python seed.py retail --reset`，会建 retail 租户（同样 admin/admin123）

## 技术栈

- FastAPI + SQLAlchemy + Pydantic
- 开发默认 **SQLite**（`boss_workbench.db`，零外部服务）
- 生产切 **PostgreSQL**：复制 `.env.example` 为 `.env`，改 `DATABASE_URL` 一行，模型层无需改动
- JWT 登录（python-jose）+ bcrypt 密码哈希

## 已实现的 API

| 接口 | 说明 |
|---|---|
| `POST /api/auth/login` | 登录，返回 JWT |
| `GET /api/metrics` | KPI / 趋势 / 大区（按租户） |
| `POST /api/chat` | 分身问答，带来源，可生成草稿 |
| `GET /api/drafts` | 待确认草稿 |
| `POST /api/drafts/{id}/confirm` | 确认发送（L2 闸门，写审计） |
| `POST /api/drafts/{id}/reject` | 放弃草稿（写审计） |
| `GET /api/messages` | 消息流 |
| `GET /api/audit` | 审计日志 |
| `GET /api/knowledge` | 知识库检索（支持 category / q 参数） |
| `GET /api/brand` | 租户品牌信息 |
| `GET /api/realtime/status` | 微信实时读取状态与过滤漏斗统计 |
| `POST /api/realtime/detect` | 探测本机微信 4.x 数据库目录 |
| `POST /api/realtime/start` / `stop` | 启停微信只读实时读取 |
| `POST /api/realtime/simulate` | 注入模拟微信消息流（演示用） |
| `GET /api/realtime/proactive` | Cole 主动关注队列 |
| `POST /api/realtime/proactive/{id}/action` | 处理主动事项（copied / handled / dismissed / snoozed） |
| `GET` / `PUT /api/realtime/policy` | 主动过滤策略（白名单、关键词、冷却、免打扰） |
| `GET /api/brief` | AI 晨报 |
| `GET /health` | 健康检查 |

## 安全设计

- **鉴权**：除登录外所有接口需 `Authorization: Bearer <token>`
- **租户隔离**：所有查询强制带 `tenant_id`，跨租户资源返回 404
- **审计**：确认发送、放弃草稿都经 `write_audit` 统一写入，可回溯
- **L2 闸门**：草稿默认 `pending`，只有 `confirm` 才会更新消息流

## 与 MCP Server 协作

`../mcp-server/` 的 12 个工具全部通过 HTTP 调本服务的 API，**必须保持本服务运行**。
MCP 用服务账号登录（`admin/admin123`）拿 JWT，配置见 `../mcp-server/mcp-config.snippet.json`。
网页端与 MCP 端共享同一份草稿与审计：在 WorkBuddy 里确认草稿后，网页刷新即可看到。

## 阶段演进

- 阶段四：把 `assistant_engine.get_response`（规则匹配）换成 LLM + 向量 RAG，路由层不用改
- 阶段三：`tenant_id` 隔离升级为 PG 行级安全（RLS）；租户配置从 `config_json` 迁到独立配置表

详细方案见上层 `BACKEND_PLAN.md`。
