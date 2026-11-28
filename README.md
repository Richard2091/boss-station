# 老板智能工作台（标品演示版）

一套面向企业老板的 AI 辅助工作台演示原型。把「工作台 + 本地知识库 + 企微/微信消息 + 数字分身 + 智能回复」整合在一个界面里，跑通完整交互流程。

> 当前版本定位：**标品演示**。由三部分组成：
> - **前端**：纯静态单页，可脱离后端独立演示（数据来自 `config.js`）
> - **后端 `backend/`**：FastAPI，鉴权 + 租户隔离 + 草稿/审计落库 + 微信只读实时读取 + Cole 主动过滤 + AI 晨报
> - **MCP Server `mcp-server/`**：12 个工具，让 WorkBuddy 作为分身入口调用后端，与网页共享同一份数据

---

## 快速启动

**1. 仅前端（纯演示，零依赖）**

双击 `index.html`，或起一个静态服务（更接近真实部署）：

```bash
python -m http.server 8123
```

浏览器访问 `http://localhost:8123`。

**2. 启动后端（解锁落库、微信实时读取、主动过滤、晨报）**

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python seed.py                  # 导入演示数据，创建 admin/admin123
python seed.py retail           # 可选：第二个租户
uvicorn app.main:app --reload --port 8000
```

前端固定连 `http://127.0.0.1:8000`。API 文档：`http://127.0.0.1:8000/docs`。详见 `backend/README.md`。

**3. 接入 WorkBuddy（MCP）**

```bash
cd mcp-server
npm install
```

把 `mcp-server/mcp-config.snippet.json` 合并进 WorkBuddy 的 MCP 配置（按本机改 node 路径与 server.js 路径）。详见 `WORKBUDDY_INTEGRATION.md`。

> 入口定位：**WorkBuddy 为主入口**；MCP Server 走标准 stdio 协议，Codex、DSH 等其他支持 MCP 的 Agent 客户端按同样方式配置即可接入，共享同一套工具、草稿闸门与审计。

**4. 运行测试**

```bash
cd backend
python run_tests.py             # 独立临时测试库 + API 15 项 + MCP 12 工具，不污染开发库
python run_tests.py --api-only  # 只跑 API
```

---

## 功能演示路径

建议按下面顺序体验，能跑通核心的 L2 确认闭环：

| 步骤 | 操作 | 看到什么 |
|---|---|---|
| 1 | 打开「总览驾驶舱」 | 6 个 KPI、趋势图、大区达成率、四张行动卡 |
| 2 | 进入「数字分身」 | 点快捷问题「华东上季度毛利率怎么样？」→ 分身回答并标注检索来源 |
| 3 | 点「帮我回复华信集团的续约」 | 分身生成带措辞风格的回复草稿，标明「待确认」 |
| 4 | 点草稿上的「确认发送」 | 草稿标记已发送 → 写入审计日志 → 消息流出现该回复 |
| 5 | 打开「消息中心」 | 看企微/微信消息流、来源标识、已发送回复 |
| 6 | 打开「审计留痕」 | 看刚才的发送操作记录 |
| 7 | 打开「本地知识库」 | 按分类筛选、搜索文档 |

**关键机制**：分身权限全开，但所有对外动作（发消息、审批、日程）都先生成草稿，经老板点「确认」后才执行——这就是 L2 确认闭环。

---

## 文件结构

```
.
├── index.html               # 页面结构与七个视图
├── styles.css               # 样式、主题变量、响应式布局
├── app.js                   # 交互逻辑、渲染函数、确认流程、本地后端联动
├── knowledge-engine.js      # 本地文件解析（xlsx/docx/pdf）与检索溯源
├── fx.js / fx.css           # 视觉炫技层（开场动画、数据中枢、追光、光球、暗夜过渡）
├── promo/                   # 产品宣传演示片（真实页面虚拟时钟采集 + HTML 时间轴 + 合成配乐，见 promo/README.md）
├── config.js                # ★ 标品配置文件（换客户只改这里）
├── config.retail.example.js # 零售行业示例配置（行业秒切）
├── cloud.js                 # 云服务接入层（登录/草稿/审计/LLM）
├── cloud-config.js          # ★ 云服务 publicConfig（换应用只改这里）
├── backend/                 # FastAPI 后端
│   ├── app/routers/         #   auth / metrics / assistant / drafts / messages / audit / knowledge / brand / realtime
│   ├── app/wechat_realtime/ #   微信 4.x 本地库只读解密与增量读取
│   ├── app/proactive_triage.py  # Cole 主动过滤引擎
│   ├── seed.py              #   种子数据（从 config.js 导入）
│   ├── test_api.py          #   API 端到端测试
│   └── run_tests.py         #   一键全链路测试（独立测试库）
├── mcp-server/              # WorkBuddy MCP Server（12 工具）
│   ├── server.js
│   ├── api-client.js        #   后端 API 客户端（JWT 自动续登）
│   └── test-client.js       #   MCP 端到端测试
├── README.md                # 本文件
├── CONFIG.md                # 配置字段说明
├── DEPLOY.md                # 部署说明
├── DESIGN.md                # 系统设计文档
├── BACKEND_PLAN.md          # 后端分阶段方案
├── DEMO_SCRIPT.md / WOW_FACTORS.md  # 演示脚本与亮点
├── WORKBUDDY_INTEGRATION.md # WorkBuddy 接入方案
└── CHANNEL_INTEGRATION.md   # 微信/企微真实接入路线图
```

---

## 七个页面

| 页面 | 内容 |
|---|---|
| 总览驾驶舱 | KPI 卡片、营收利润趋势、大区达成率、待审批/风险/重点事项/日程 |
| 数字分身 | 对话界面、知识来源标注、L2 草稿确认、权限与会话面板 |
| 本地知识库 | 文档卡片、分类筛选、全文搜索、本地存储说明 |
| 消息中心 | 企微/微信消息流、来源标识、待确认草稿区 |
| 数据接入 | 数据源卡片、连接状态、标准字段映射、测试连接/手动同步 |
| 业务连接器 | 连接器卡片、启用状态、凭证与传输方式、接入纪律 |
| 审计留痕 | 所有已执行操作的时间线记录 |

---

## 技术栈

- **前端**：纯静态单页应用，**HTML5 + CSS3 + Vanilla JavaScript (ES6+)**，图标内联 SVG，图表手写 SVG，无框架、无构建；本地文件解析用 CDN 引入的 SheetJS / mammoth / pdf.js
- **本地后端**：FastAPI + SQLAlchemy + Pydantic，开发用 SQLite，生产可切 PostgreSQL；JWT + bcrypt
- **MCP Server**：Node.js + `@modelcontextprotocol/sdk`，通过 HTTP 调本地后端

云端能力由 **WorkBuddy 云服务**（CDN SDK）提供：手机号验证码登录、草稿/审计云端持久化（按用户隔离）、免密钥 LLM 分身问答。未登录时保持纯演示态（内存数据 + 规则问答），打开即用。详细见 `DESIGN.md`。

---

## 换客户怎么改

只需修改 `config.js` 一个文件——公司名、Logo、老板称呼、KPI、文档、消息、分身回复规则全在里面。字段说明见 `CONFIG.md`。

---

## 云服务接入

打开页面可直接看演示（免登录）。登录后解锁云端能力：

| 能力 | 未登录（演示态） | 登录后（云能力） |
|---|---|---|
| 分身问答 | 关键词规则 + 兜底话术 | 未命中规则时走云端 LLM 真问答 |
| 草稿 | 浏览器内存，刷新丢失 | 写入 `drafts` 表，确认/拒绝同步状态 |
| 审计 | 浏览器内存 | 写入 `audit_logs` 表，刷新后恢复 |
| 数据隔离 | — | RLS 按 `auth.uid()` 隔离，仅本人可见 |

- 登录方式：手机号验证码（`sendOtp` → `verifyOtp`）
- SDK：CDN 引入 `@tencent-ai/workbuddy-cloud-sdk@dev`，初始化一次共享 `auth/database/llm`
- 数据表：`drafts`、`audit_logs`；已启用 RLS，仅授权 `authenticated` 角色
- 换应用/重新激活后，把新的 `endpoint / oauthRelayBaseUrl / publishableKey` 填入 `cloud-config.js`

## 当前限制

- 业务指标数据仍为模拟；「数据接入」「业务连接器」页面展示的是配置元信息与演示交互（测试连接/手动同步），真实连接需按 `DESIGN.md` 阶段二/三在后端实现适配器与渠道凭证
- 微信接入为**只读**：后端读取本机微信 4.x 数据库（需自行提供密钥或已解密目录），不会代发消息；企微 API 尚未接入；未启动后端时消息为 `config.js` 中的静态数组
- 分身问答在本地后端为规则匹配（`assistant_engine`），LLM 问答需登录云服务
- 本地后端默认 `SECRET_KEY` 与演示账号 `admin/admin123` 仅限本机演示，启动时会打印告警；部署前务必在 `backend/.env` 中修改
- LLM 模型与用量以 WorkBuddy 控制台为准（SDK 不暴露积分/配额）
