# 老板智能工作台（标品演示版）

面向企业老板的 AI 工作台。**老板只用 WorkBuddy**：说话提问、看晨报、确认草稿都在 WorkBuddy 里；本项目提供 WorkBuddy 背后的私有数据、微信只读读取、草稿确认闸门和审计，外加一个只做浏览总览的科技感工作台页面。

> 由五部分组成：
> - **WorkBuddy 套件 `workbuddy/`**：专家团「董事长办公室」（1 位主任 + 8 位成员）、5 个技能、项目指令、定时任务、连接器与云应用说明
> - **MCP Server `mcp-server/`**：16 个工具，让 WorkBuddy 调用本机后端（本机免密会话，配置里不存密码）
> - **后端 `backend/`**：FastAPI，鉴权 + 租户隔离 + 草稿/审计落库 + 微信 4.x 只读读取（实时 + 随时查 + Hook）+ Cole 主动过滤 + 晨报；一键安装后同源提供工作台页面
> - **工作台页面**：纯静态单页，驾驶舱 + AI 实时中枢，只读浏览；也可脱离后端独立演示（数据来自 `config.js`）
> - **一键安装 `installer/`**：Windows 双击 `安装老板工作台.bat`，Mac 双击 `安装老板工作台.command`；装好后端、接入 WorkBuddy、建桌面图标和开机自启

## 给老板装

Windows 双击 **`安装老板工作台.bat`**，Mac 双击 **`安装老板工作台.command`**，按提示走即可。详见 [`INSTALL.md`](INSTALL.md)（Mac 见第 9 节）。装完在 WorkBuddy 里信任连接器、找到专家「董事长办公室」，试一句「今天有什么需要我拍板的？」。

---

## 开发者快速启动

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
python seed.py                  # 导入演示数据，创建 admin/admin123（一键安装时为随机密码）
python seed.py chairman         # 可选：董事长模板租户（retail 同理）
uvicorn app.main:app --reload --port 8000
```

前端默认连 `http://127.0.0.1:8000`；也可以直接打开 `http://127.0.0.1:8000/`，由后端同源提供页面（一键安装就是这种方式，隐藏模板切换）。API 文档：`http://127.0.0.1:8000/docs`。详见 `backend/README.md`。

**3. 接入 WorkBuddy（MCP）**

```bash
cd mcp-server
npm install
```

把 `mcp-server/mcp-config.snippet.json` 合并进 WorkBuddy 的 MCP 配置（按本机改 node 路径与 server.js 路径），不需要写密码：MCP 通过本机免密会话拿令牌。专家、技能、定时任务见 [`workbuddy/README.md`](workbuddy/README.md)。一键安装会自动完成这一步。详见 `WORKBUDDY_INTEGRATION.md`。

> 入口定位：**WorkBuddy 为主入口**；MCP Server 走标准 stdio 协议，Codex、DSH 等其他支持 MCP 的 Agent 客户端按同样方式配置即可接入，共享同一套工具、草稿闸门与审计。

**4. 运行测试**

```bash
cd backend
python run_tests.py             # 微信读取单元 + 一键安装流程 + API + MCP 16 工具，全在临时库 / 临时目录
python run_tests.py --api-only  # 只跑 API
```

---

## 功能演示路径

对话在 WorkBuddy 里，工作台页面负责"看"。建议按下面顺序体验 L2 确认闭环：

| 步骤 | 在哪 | 操作 | 看到什么 |
|---|---|---|---|
| 1 | 工作台 | 打开「总览驾驶舱」 | 开场动画、6 个 KPI、AI 实时中枢（微信神经流、会话雷达、遥测） |
| 2 | WorkBuddy | 问「今天有什么需要我拍板的？」 | 专家团主任汇总晨报、待拍板事项，每条带建议 |
| 3 | WorkBuddy | 说「帮我回复华信集团的续约」 | 生成回复草稿，明确「尚未发送」 |
| 4 | WorkBuddy | 说「确认」 | 草稿标记已确认 → 写入审计；工作台「消息中心」同步出现 |
| 5 | 工作台 | 打开「审计留痕」 | 看刚才的确认记录（谁、何时、经哪个入口） |
| 6 | 工作台 | 打开「本地知识库」 | 按分类筛选、搜索文档；三级机密正文只在本机看 |

**关键机制**：所有对外动作（发消息、审批、日程）都先生成草稿，老板明确确认后才算数——这就是 L2 确认闭环。WorkBuddy 和网页共用同一份草稿与审计。

---

## 文件结构

```
.
├── 安装老板工作台.bat / 卸载老板工作台.bat  # ★ Windows 一键安装 / 卸载（调用 installer/）
├── 安装老板工作台.command / 卸载老板工作台.command  # ★ Mac 一键安装 / 卸载
├── INSTALL.md               # 安装指南（给装机的人看）
├── installer/               # install.ps1 / uninstall.ps1（Windows）、install.sh / uninstall.sh（Mac）、setup_helper.py、boss.ico
├── workbuddy/               # ★ WorkBuddy 套件：专家团、技能、项目指令、定时任务、连接器、云应用（见 workbuddy/README.md）
├── index.html               # 页面结构与六个视图
├── styles.css               # 样式、主题变量、响应式布局
├── app.js                   # 交互逻辑、渲染函数、确认流程、本地后端联动
├── knowledge-engine.js      # 本地文件解析（xlsx/docx/pdf）与检索溯源
├── fx.js / fx.css           # 视觉炫技层（开场动画、数据中枢、追光、光球、暗夜过渡）
├── live.js / live.css       # 驾驶舱 AI 实时中枢（微信神经流、会话雷达、遥测）
├── boss-env.js              # 运行环境标记（后端同源打开时由后端返回动态版本）
├── promo/                   # 产品宣传演示片（真实页面虚拟时钟采集 + HTML 时间轴 + 合成配乐，见 promo/README.md）
├── config.js                # ★ 标品配置文件（换客户只改这里）
├── config.retail.example.js # 零售行业示例配置（行业秒切）
├── config.chairman.example.js # 地产矿业 · 海外商会董事长示例配置（见 CHAIRMAN_SCENARIO.md）
├── cloud.js                 # 云服务接入层（登录/草稿/审计/LLM）
├── cloud-config.js          # ★ 云服务 publicConfig（换应用只改这里）
├── backend/                 # FastAPI 后端
│   ├── app/routers/         #   auth / metrics / assistant / drafts / messages / audit / knowledge / brand / realtime / wechat
│   ├── app/wechat_realtime/ #   微信 4.x 只读：解密、增量读取、事件总线、Hook、命令行（python -m app.wechat_realtime）
│   ├── app/proactive_triage.py  # Cole 主动过滤引擎
│   ├── serve.py             #   一键安装后的启动器（pythonw 无窗口，桌面图标 / 开机自启用）
│   ├── seed.py              #   种子数据（从 config.js 导入）
│   ├── wechat_fake.py       #   假微信 4.x 数据目录（测试 / 演示用，不需要真微信）
│   ├── wechat_hooks.example.json  # 微信 Hook 规则示例
│   ├── test_api.py / test_install.py / test_wechat_realtime.py  # 测试
│   └── run_tests.py         #   一键全链路测试（独立测试库）
├── mcp-server/              # WorkBuddy MCP Server（16 工具）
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
├── CHANNEL_INTEGRATION.md   # 微信/企微真实接入路线图
└── CHAIRMAN_SCENARIO.md     # 董事长场景（地产 · 矿山 · 海外商会）：交互方式、使用场景与推进顺序
```

---

## 六个页面

工作台只负责浏览总览，**没有对话页**——对话、提问、确认都在 WorkBuddy 里。

| 页面 | 内容 |
|---|---|
| 总览驾驶舱 | KPI 卡片、营收利润趋势、达成率、行动卡；AI 实时中枢（微信神经流、会话雷达、遥测） |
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
- 问答与写作由 WorkBuddy 完成；本地后端的 `ask_assistant` 为规则匹配（`assistant_engine`），只作兜底
- 开发模式下默认 `SECRET_KEY` 与演示账号 `admin/admin123` 仅限本机演示，启动时会打印告警；一键安装会自动生成随机 `SECRET_KEY` 和管理员密码
- 三级机密：MCP `search_knowledge` 只给标题、不给正文（WorkBuddy 的模型在云端）；其余靠专家与技能里的红线约束
- LLM 模型与用量以 WorkBuddy 控制台为准（SDK 不暴露积分/配额）
