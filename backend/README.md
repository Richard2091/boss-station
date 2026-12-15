# 后端骨架（阶段 1+2）

把前端演示的内存状态搬进真实后端：登录鉴权、租户隔离、审计、业务闭环全部落库。

> 给老板装机请直接双击项目根目录的 `安装老板工作台.bat`（Mac：`安装老板工作台.command`，见 `../INSTALL.md`）：自动建 `.venv`、生成随机密钥和管理员密码、初始化数据库、用 `serve.py` 无窗口启动并开机自启。下面是开发用的手动步骤。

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

打开 http://127.0.0.1:8000/ 就是工作台页面（后端同源提供，`SERVE_FRONTEND=false` 可关）；http://127.0.0.1:8000/docs 看 API 文档。

同源提供页面时只放行项目根目录下的顶层文件，且后缀限 html / js / css / 图片 / 字体：`backend/` 下的 `.env`、数据库、日志，以及 `.md` / `.py` / `.json` 一律 404。`/boss-env.js` 由后端动态返回，页面据此直连当前地址并隐藏模板切换。

一键安装后的启动器：`pythonw serve.py`（后台，已在运行就不重复启动）/ `pythonw serve.py --open`（再打开页面）；Mac 上由 launchd（`~/Library/LaunchAgents/com.boss-station.workbench.plist`）运行 `.venv/bin/python serve.py`。端口取 `.env` 的 `PORT`，只监听 `127.0.0.1`；日志 `logs/backend.log`，进程号 `logs/backend.pid`。

## 测试

```bash
python run_tests.py             # 推荐：微信读取单元 + 一键安装流程 + 临时库起服务跑 API + MCP 16 工具
python run_tests.py --api-only  # 只跑 API（无需 mcp-server 的 node_modules）
python test_api.py [base_url]   # 对已启动的服务直接跑（会写入该服务所连的数据库）
```

`run_tests.py` 会自动导入 default + retail 两个租户，结束后删除测试库，不会改动开发库 `boss_workbench.db`。
`test_install.py` 在临时目录里验证 seed 的 `ADMIN_PASSWORD` 和 `../installer/setup_helper.py`（`.env`、默认 Hook、WorkBuddy 接入与移除）、微信目录探测（含 Mac 容器路径），以及 Mac 的 `install.sh` / `uninstall.sh`（语法、launchd plist、桌面 .app、参数、卸载；Windows 上用 Git Bash 跑，找不到就跳过），不碰本机 `.env`、真实的 `~/.workbuddy`、桌面和 LaunchAgents。真 Mac 上的端到端安装见 `../.github/workflows/macos-install.yml`。

## 账号

- 开发：用户名 `admin` / 密码 `admin123`（种子脚本创建，老板角色，仅限本地演示）
- 一键安装：`.env` 里随机生成 `ADMIN_PASSWORD`，`seed.py` 用它建管理员；已存在的租户若仍是演示密码，会换成它
- 本机免密会话 `POST /api/auth/local-session`：只接受本机回环连接 + 本机页面（外站页面、`Origin: null`、DNS 重绑定一律 403），本机工作台和 MCP 用它拿令牌，不用把密码写进网页或 `mcp.json`。不传租户时用 `WECHAT_TENANT`；多人共用的服务器上设 `LOCAL_SESSION=false`
- `SECRET_KEY` 为默认值时启动会打印告警；一键安装会自动生成随机值，手动部署时复制 `.env.example` 为 `.env` 并设置，例如 `python -c "import secrets; print(secrets.token_urlsafe(48))"`
- 其他模板：`python seed.py retail` / `python seed.py chairman`（加 `--reset` 重建）

## 技术栈

- FastAPI + SQLAlchemy + Pydantic
- 开发默认 **SQLite**（`boss_workbench.db`，零外部服务）
- 生产切 **PostgreSQL**：复制 `.env.example` 为 `.env`，改 `DATABASE_URL` 一行，模型层无需改动
- JWT 登录（python-jose）+ bcrypt 密码哈希

## 已实现的 API

| 接口 | 说明 |
|---|---|
| `POST /api/auth/login` | 登录，返回 JWT |
| `POST /api/auth/local-session` | 本机免密会话（见上） |
| `GET /api/metrics` | KPI / 趋势 / 大区（按租户） |
| `POST /api/chat` | 分身问答，带来源，可生成草稿 |
| `GET /api/drafts` | 待确认草稿 |
| `POST /api/drafts` | 专家写好的对外内容进待确认队列（不发送） |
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
| `GET /api/wechat/chats` | 微信最近会话（只读） |
| `GET /api/wechat/messages` | 某会话历史消息 |
| `GET /api/wechat/search` | 搜微信消息（关键词 / 天数 / 会话） |
| `GET /api/wechat/events` | 长轮询等新消息（实时，带 Cole 研判和命中的 Hook） |
| `GET /api/wechat/stream` | SSE 实时流（工作台 AI 实时中枢用） |
| `GET /api/wechat/hooks` · `PUT` / `DELETE /api/wechat/hooks/{id}` · `POST /api/wechat/hooks/test` | Hook 规则：列出 / 新增修改 / 删除 / 试跑 |
| `GET /health` | 健康检查 |

## 安全设计

- **鉴权**：除登录外所有接口需 `Authorization: Bearer <token>`
- **租户隔离**：所有查询强制带 `tenant_id`，跨租户资源返回 404
- **审计**：确认发送、放弃草稿都经 `write_audit` 统一写入，可回溯
- **L2 闸门**：草稿默认 `pending`，只有 `confirm` 才会更新消息流

## 微信只读读取

读本机微信 4.x 的数据库（Windows），**只读，不发消息**。需要微信账号本人同意，密钥由本人提供（本项目不负责获取密钥）。

- **开启**：`.env` 设 `WECHAT_DB_STORAGE`（`...\xwechat_files\wxid_xxx\db_storage`）和 `WECHAT_DB_KEY`（64 位十六进制），后端启动时自动开始；或调 `POST /api/realtime/start`。已解密的目录只填 `WECHAT_DB_STORAGE`
- **实时 + 随时查**：增量读 WAL，新消息秒级进事件总线（长轮询 / SSE / Hook）；同时可随时查会话、历史、搜索
- **Hook**：规则在 `wechat_hooks.json`（示例 `wechat_hooks.example.json`，改完自动生效）。匹配会话 / 发送人 / 关键词 / 正则，动作有 `proactive`（进关注队列）、`draft`（生成待确认草稿）、`notify`（推到已配置的出口，如企业微信群机器人）、`log`、`command`（本机命令）。**推送出口和 `command` 只能在文件里配**，API / Agent 不能新增
- **命令行**（不启动后端也能用）：`python -m app.wechat_realtime detect | chats | messages | search | watch | hooks-test`
- **假微信**（测试 / 演示，不需要真微信）：`python wechat_fake.py init D:/tmp/wx`，再 `demo D:/tmp/wx --every 4` 持续来消息；加 `--key` 生成加密库测解密

## 与 MCP Server 协作

`../mcp-server/` 的 16 个工具全部通过 HTTP 调本服务的 API，**必须保持本服务运行**。
MCP 默认用本机免密会话拿 JWT（设置了 `WORKBENCH_PASSWORD` 时改用账号登录），配置见 `../mcp-server/mcp-config.snippet.json`。
网页端与 MCP 端共享同一份草稿与审计：在 WorkBuddy 里确认草稿后，网页刷新即可看到。

## 阶段演进

- 阶段四：把 `assistant_engine.get_response`（规则匹配）换成 LLM + 向量 RAG，路由层不用改
- 阶段三：`tenant_id` 隔离升级为 PG 行级安全（RLS）；租户配置从 `config_json` 迁到独立配置表

详细方案见上层 `BACKEND_PLAN.md`。
