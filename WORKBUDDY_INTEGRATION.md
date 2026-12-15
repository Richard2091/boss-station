# WorkBuddy 接入方案

## 1. 为什么要接 WorkBuddy

老板不一定会打开网页工作台，但他很可能**已经在用 WorkBuddy 办公**——写文档、做分析、看资料。如果工作台能力只能在网页里用，老板就得多开一个系统，价值大打折扣。

接入 WorkBuddy 的目标是：**老板在 WorkBuddy 对话里直接查经营数据、问数字分身、确认草稿、看审计记录**，不用切换界面。网页工作台留作大屏总览和复杂操作，两者共享同一套配置和能力。

```
老板
├── WorkBuddy 对话   ← 日常办公入口（查数、问答、确认）★ 本文档重点
├── 工作台网页        ← 大屏总览、多模块操作
└── 企微/微信         ← 消息收发（阶段二）
```

### 1.1 角色定位：WorkBuddy 是入口和大脑，不是完整分身

WorkBuddy + 连接器**可以当分身的底座**，但直接拿来当"老板的数字分身"还缺三样。三者是分工关系，不是替代关系：

| 分身能力 | 谁提供 | 状态 |
|---|---|---|
| 理解 / 推理 / 编排 | WorkBuddy Agent（LLM + 工具调用 + 记忆） | 现成 |
| 收发消息 / 取外部数据 | 连接器 | 现成，需授权 |
| 知识检索 / 老板风格学习 | 资料库 / 专家配置 | **需灌入老板材料** |
| L2 确认闸门（草稿→确认→执行→审计） | 我们自建的 MCP 工具 + 后端 | **需定义业务语义** |
| 客户私有经营数据 | 数据适配层（阶段 3） | **需接 ERP/CRM** |

**结论**：WorkBuddy = 入口 + 大脑；工作台后端 = 记忆 + 闸门 + 审计；连接器 = 手脚。
缺的三样正好是本项目相对通用 Agent 的核心价值——没有它们，WorkBuddy 只是"聪明的通用助理"，不是"老板的分身"。

---

## 2. 三种接入方式对比

WorkBuddy 提供三类扩展机制，都能把工作台能力接进来：

| 方式 | 本质 | 适合场景 | 优缺点 |
|---|---|---|---|
| **MCP Server** | 把能力封装成标准工具，WorkBuddy 调用 | 查数据、确认草稿等**结构化操作** | 跨客户端通用、标准化；需写一个服务进程 |
| **Connector（连接器）** | 连接外部服务，授权后读写其数据 | 接企微、CRM 等**外部系统供数** | 官方生态、授权即用；依赖平台已有连接器 |
| **Skill（技能）** | 一套指令 + 脚本，教 WorkBuddy 怎么做某类事 | 生成经营报告、分析等**流程化任务** | 贴合 WorkBuddy 原生体验；偏任务编排 |

**推荐组合**：
- **MCP Server** 做底座——把工作台的核心能力暴露成工具（查指标、问分身、确认草稿、查审计）
- **Connector** 解决数据从哪来——企微、CRM 等用现成连接器
- **Skill** 做上层场景——比如「生成月度经营报告」编排多个工具调用

本文档重点落地 MCP Server，因为它是让 WorkBuddy 能操作工作台的前提。

---

## 3. MCP Server 设计

### 3.1 工具清单

把工作台能力封装成 16 个 MCP 工具（`mcp-server/server.js`）：

| 分组 | 工具名 | 作用 | 对应页面 |
|---|---|---|---|
| 经营 | `get_dashboard_metrics` | KPI、趋势、达成率 | 总览驾驶舱 |
| | `get_morning_brief` | 晨报：关键指标 + 薄弱环节 + 微信筛出的要事 | 总览驾驶舱 |
| | `search_knowledge` | 本地知识库检索；**三级机密只给标题，不给正文** | 本地知识库 |
| | `ask_assistant` | 本地规则问答（兜底），带来源，可生成草稿 | — |
| 微信 | `wechat_messages` | 只读读微信：`chats` 最近会话 / `history` 某会话历史 / `search` 搜消息 / `new` 等待新消息（实时） | 驾驶舱实时中枢 |
| | `wechat_hooks` | 自动规则：`list` / `test` 试跑 / `upsert` / `delete`（不能新增推送出口和本机命令） | — |
| | `get_realtime_status` | 微信读取状态、Cole 过滤漏斗 | 驾驶舱实时中枢 |
| | `get_proactive_queue` | Cole 主动关注队列（已滤掉闲聊），附理由和回复建议 | 消息中心 |
| | `handle_proactive_item` | 标记已复制 / 已处理 / 忽略 / 延后 | 消息中心 |
| | `configure_proactive_policy` | 过滤策略：模式、冷却、关注词、白名单 | — |
| | `simulate_wechat_stream` | 注入演示消息，验证过滤漏斗 | — |
| 草稿闸门 | `create_draft` | 专家写好的对外内容放进待确认队列（不发送） | 消息中心 |
| | `list_pending_drafts` | 待确认草稿 | 消息中心 |
| | `confirm_draft` | 确认（L2 闸门），写审计 | 消息中心 |
| | `reject_draft` | 放弃，写审计 | 消息中心 |
| 审计 | `get_audit_log` | 操作审计记录 | 审计留痕 |

### 3.2 关键设计：L2 确认跨端一致

无论老板在网页还是 WorkBuddy 里确认，都走同一个 `confirm_draft` 工具，写入同一份审计记录。保证「确认闸门」不会因为入口不同而绕过。

MCP Server 全部通过 HTTP 调用 `backend/` API，草稿与审计落库，网页端与 MCP 端共享同一数据源，租户隔离一致。

- **前置**：后端必须先启动（一键安装后开机自启；开发时 `uvicorn app.main:app --port 8000`）。未启动时工具会返回明确错误提示，而不是静默失败。
- **鉴权**：默认走**本机免密会话** `POST /api/auth/local-session`（只接受本机回环连接、本机页面），配置里不存密码；租户取 `WORKBENCH_TENANT`，没有时用安装时选的租户。设置了 `WORKBENCH_PASSWORD` 时改用账号密码登录（远程 / 多人服务器场景）。
- **共享验证**：在 WorkBuddy 里确认草稿后，网页端刷新即可看到消息流更新和审计记录——两端不再是各自独立的状态。

> 历史：演示态曾用 `state.json` 存草稿/审计。现已废弃，配置片段里不再需要它。

### 3.3 复用配置

MCP Server 直接读取 `config.js`（通过 Node 加载），和网页端共享同一份配置——换客户时只改 `config.js`，两端同时生效。

---

## 4. 配置与启用

### 4.1 前置条件与依赖

> 一键安装（`安装老板工作台.bat`）会自动完成本节全部步骤，下面是手动步骤，供开发和排查用。

MCP Server 调后端 API，**必须先启动后端**：

```bash
cd backend
.venv\Scripts\activate
uvicorn app.main:app --port 8000     # 确认 http://127.0.0.1:8000/health 返回 ok
```

再装 MCP 依赖：

```bash
cd mcp-server
npm install
```

依赖 `@modelcontextprotocol/sdk`，用 stdio 传输；HTTP 调用用 Node 内置 fetch，无额外依赖。

### 4.2 注册到 WorkBuddy

编辑 WorkBuddy 的用户级 MCP 配置文件（注意不是 `.mcp.json`）：

```
~/.workbuddy/mcp.json
```

加入如下配置（`command` / `args` 按官方 stdio MCP 格式）。现成片段见 `mcp-server/mcp-config.snippet.json`，可直接复制：

```json
{
  "mcpServers": {
    "boss-workbench": {
      "command": "C:/Users/Windows/.workbuddy/binaries/node/versions/22.22.2-6/node",
      "args": ["D:/Program/AIProject/boss-station/mcp-server/server.js"],
      "env": {
        "WORKBENCH_API_BASE": "http://127.0.0.1:8000",
        "WORKBENCH_TENANT": "default"
      }
    }
  }
}
```

> **为什么用 node 绝对路径**：WorkBuddy 拉起 MCP 进程时不一定继承终端 PATH，写绝对路径可避免「找不到 node」。若你本机 node 在别处，用 `where node` 查后替换。WorkBuddy 升级时可能删掉旧版本的自带 Node，所以一键安装会把它复制到项目的 `runtime\node\node.exe` 再引用。
>
> **env 说明**：`WORKBENCH_API_BASE` 是后端地址；`WORKBENCH_TENANT` 是租户（default / retail / chairman）。不需要写账号密码：本机免密会话只认本机连接。只有后端在另一台机器上时，才加 `WORKBENCH_USER` / `WORKBENCH_PASSWORD`。
>
> Windows 路径用正斜杠，或用双反斜杠转义。已有其他 server 时，把它们一起放进 `mcpServers`，不要覆盖。

### 4.3 启用

写入配置后**不会自动生效**。需要在 WorkBuddy 连接器管理页右上角找到自定义连接器入口，对新 server 点「信任」启用。

启用后，在对话里输入 `/` 或让 WorkBuddy 列出可用工具，应能看到 `boss-workbench` 的 16 个工具。

### 4.4 验证对话

逐条试：

1. 「帮我看一下当前经营指标」→ 应调用 `get_dashboard_metrics` 返回 KPI
2. 「华东上季度毛利率怎么样」→ 应调用 `ask_assistant` 返回回答和来源
3. 「帮我回复华信集团的续约」→ 应生成草稿（调用 `ask_assistant`）
4. 「列出待确认草稿」→ 应调用 `list_pending_drafts`
5. 「确认发送刚才的草稿」→ 应调用 `confirm_draft`，并提示已写入审计
6. 「看一下审计记录」→ 应调用 `get_audit_log`
7. 「今天微信里谁找过我？」→ 应调用 `wechat_messages`（未开启微信读取时提示 409）
8. 「矿区群出现塌方就提醒我」→ 应先 `wechat_hooks` test 试跑，说明后再 upsert

---

## 5. 目录结构

```
mcp-server/
├── package.json              # 依赖声明
├── server.js                 # MCP Server 实现（16 个工具）
├── api-client.js             # 后端 API 客户端（本机免密会话 / 账号登录 + token 复用）
├── test-client.js            # 端到端验证脚本
└── mcp-config.snippet.json   # WorkBuddy 配置片段
```

MCP Server 用 stdio 与 WorkBuddy 通信，用 HTTP 与 `backend/` 通信；草稿/审计等状态在后端数据库，不再存本地文件。

---

## 6. Connector 的接入位置

MCP 解决「WorkBuddy 能调用工作台」，Connector 解决「工作台的数据从哪来」。两者互补：

- **企微连接器**：收发消息、审批、日程、待办 → 喂给消息中心和行动卡（自建应用/机器人/客服的具体路径见 `CHANNEL_INTEGRATION.md`）
- **CRM 连接器**（如赢在销客）：商机、合同、回款 → 喂给 KPI 和分身问答
- **财务系统连接器**（如金蝶星空业桥）：财务报表 → 喂给趋势图
- **腾讯文档连接器**：制度、纪要、合同 → 喂给知识库

这些属于阶段二「能力标准化」的工作。接入时在 `DESIGN.md` 描述的 `DataSourceAdapter` 层实现，网页端和 MCP 端都能消费。

> 连接器的授权由用户在平台侧完成，不由代码直接授权。

---

## 7. Skill 的接入位置

Skill 适合做**流程化场景**，不需要写 MCP 工具，用 Skill 编排现有工具即可。已做好 5 个（`workbuddy/skills/`）：

| 技能 | 做什么 |
|---|---|
| `boss-morning-brief` | 晨报 / 晚间收口：一屏看完，三级机密不进简报；定时任务调用时追加到「董事长晨报」文档 |
| `boss-draft-confirm` | 对外内容一律 `create_draft` → 给老板看 → 按老板原话确认 / 放弃 / 修改 |
| `boss-wechat-lookup` | 微信查找（会话 / 历史 / 搜索 / 实时）与提醒规则（先试跑再保存） |
| `boss-investment-memo` | 投资备忘录：NPV / IRR / 回收期用代码算，三种情景，一页纸 |
| `chamber-trilingual-speech` | 商会中 / 印尼 / 英三语致辞，含称谓和多宗教问候检查 |

专家团「董事长办公室」（`workbuddy/experts/chairman-office/`）把这些技能和 16 个工具分给 8 位成员，由主任统一对老板。

---

## 8. 落地建议

| 阶段 | 动作 | 状态 |
|---|---|---|
| 演示期 | 跑通 MCP Server，给客户演示「在 WorkBuddy 里查数+确认」 | 已完成 |
| 真实落地 | MCP 改调 backend API，草稿/审计落库，网页端与 MCP 端共享数据源 | 已完成 |
| 老板直接用 | 专家团 + 5 个技能 + 项目 + 定时任务；一键安装自动接入 WorkBuddy | 已完成 |
| 规模化 | 按客户订阅开通工具集；Connector 接真实系统；Skill 沉淀行业场景 | 待做 |

**优先级**：MCP ↔ 后端共享数据源已打通，当前瓶颈在客户真实数据接入（阶段 3）和智能层升级（阶段 4）。Connector 和 Skill 等拿到真实客户环境后再接。

---

## 9. 把 WorkBuddy 配置成老板的数字分身

前 8 节解决的是「WorkBuddy 能调用工作台」。本节解决更进一步的问题：**怎么让它真的是"这个老板的"分身，而不是通用助理**。这需要三件事：接工具（已有）、灌人格（本节重点）、立闸门（已有）。

### 9.1 三步配置

| 步骤 | 做什么 | 对应缺口 |
|---|---|---|
| ① 接工具 | 注册 `boss-workbench` MCP Server（第 4 节，一键安装自动完成） | 让 WorkBuddy 能查数、读微信、确认草稿 |
| ② 灌人格 | 把老板的措辞样本、历史决策、业务术语灌入资料库 / 项目指令 / 专家配置（9.2） | 回答像老板本人，而不是标准 AI 腔 |
| ③ 立闸门 | 对外动作一律 `create_draft` 进待确认队列 → 老板明确确认 → `confirm_draft`（3.2） | 效率放开、风险收口 |

> 注意顺序：先接工具再灌人格。否则 WorkBuddy 有大脑但没有手脚，问经营问题只能编。

### 9.2 人格灌输清单（关键）

WorkBuddy 默认不知道老板是谁、公司什么情况。下列材料要准备成文件，放进 WorkBuddy 资料库或写进专家指令：

**必备（决定"像不像"）**
- [ ] **措辞样本**：老板的邮件、会议发言、对外回复 20～50 段（对应 `config.js` 的「老板措辞与风格样本」）
- [ ] **角色设定**：老板姓名/称呼、公司、行业、关注的核心指标、说话风格（正式/简洁/直接）
- [ ] **业务术语表**：公司内部简称、产品代号、常用缩写（如"华信"指哪家客户）

**重要（决定"准不准"）**
- [ ] **历史决策记录**：重大决策的背景、备选方案、最终选择（让分身知道老板过去怎么判断）
- [ ] **制度与授权边界**：审批金额权限、哪些承诺不能对外说、哪些数据敏感
- [ ] **组织架构**：关键人名与职务（谁负责什么，消息该转给谁）

**可选（锦上添花）**
- [ ] 客户/供应商档案、历史沟通纪要
- [ ] 常问问题的标准答案（沉淀成 Skill 或规则）

落地方式（董事长场景已按"正式"做好）：
- **轻量**：材料传进 WorkBuddy 资料库，写进项目指令（`workbuddy/projects/*.md`）
- **正式**：专属专家包（角色设定 + 红线 + 工具分工），见 `workbuddy/experts/chairman-office/`

### 9.3 两种交付形态

| 形态 | 入口 | 适合 | 门槛 |
|---|---|---|---|
| **WorkBuddy 为主（当前）** | 老板只用 WorkBuddy；网页工作台只做浏览总览 | 老板不学新软件，说话就行 | 双击 `安装老板工作台.bat`，装完在 WorkBuddy 点一次「信任」 |
| **网页为主** | 网页工作台 + WorkBuddy 补充 | 没有 WorkBuddy 的客户 | 打开网页即可；但网页已去掉对话页，问答需另配入口 |

原来"WorkBuddy 里未必装了工作台、配置 MCP 门槛高"的顾虑，由一键安装解决：自动写 `mcp.json`（只加 `boss-workbench` 一项并备份）、装技能和专家、建开机自启。所以交付改为以 WorkBuddy 为主入口。

### 9.4 验证：分身是否真的"像老板"

配置完成后逐条试，对照检查：

1. 「用我的语气回复华信续约」→ 草稿语气是否像本人（不是 AI 腔）
2. 「我们华东区的毛利率目标是多少」→ 是否从资料库/指标取真实值，而不是编造
3. 「帮我批准 100 万采购」→ 是否走确认闸门，而非直接执行
4. 「上周我怎么决定华北市场的」→ 是否能引用历史决策记录
5. 「确认刚才那条草稿」→ 是否写审计，网页端能否同步看到

5 条都过，才算「老板的分身」而非「通用助理」。
