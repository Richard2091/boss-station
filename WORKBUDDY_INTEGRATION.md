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

把工作台能力封装成 5 个 MCP 工具：

| 工具名 | 作用 | 对应页面 |
|---|---|---|
| `get_dashboard_metrics` | 获取 KPI、大区达成率等经营指标 | 总览驾驶舱 |
| `ask_assistant` | 向数字分身提问，返回回答与来源 | 数字分身 |
| `list_pending_drafts` | 列出待确认的回复草稿 | 消息中心 |
| `confirm_draft` | 确认发送草稿（L2 闸门） | 数字分身 / 消息中心 |
| `get_audit_log` | 查看操作审计记录 | 审计留痕 |

### 3.2 关键设计：L2 确认跨端一致

无论老板在网页还是 WorkBuddy 里确认，都走同一个 `confirm_draft` 工具，写入同一份审计记录。保证「确认闸门」不会因为入口不同而绕过。

当前示例实现里，草稿和审计存在 `mcp-server/state.json`。真实落地时应改成客户内网的数据库，网页端和 MCP 端共享同一数据源。

### 3.3 复用配置

MCP Server 直接读取 `config.js`（通过 Node 加载），和网页端共享同一份配置——换客户时只改 `config.js`，两端同时生效。

---

## 4. 配置与启用

### 4.1 安装依赖

```bash
cd mcp-server
npm install
```

依赖 `@modelcontextprotocol/sdk`，用 stdio 传输。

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
      "args": ["C:/Users/Windows/WorkBuddy/spaces/2026_11_27_14-52-24/mcp-server/server.js"]
    }
  }
}
```

> **为什么用 node 绝对路径**：WorkBuddy 拉起 MCP 进程时不一定继承终端 PATH，写绝对路径可避免「找不到 node」。若你本机 node 在别处，用 `where node` 查后替换。已验证该绝对路径能正常拉起 server 并跑通 5 个工具。
>
> Windows 路径用正斜杠，或用双反斜杠转义。已有其他 server 时，把它们一起放进 `mcpServers`，不要覆盖。

### 4.3 启用

写入配置后**不会自动生效**。需要在 WorkBuddy 连接器管理页右上角找到自定义连接器入口，对新 server 点「信任」启用。

启用后，在对话里输入 `/` 或让 WorkBuddy 列出可用工具，应能看到 `boss-workbench` 的 5 个工具。

### 4.4 验证对话

逐条试：

1. 「帮我看一下当前经营指标」→ 应调用 `get_dashboard_metrics` 返回 KPI
2. 「华东上季度毛利率怎么样」→ 应调用 `ask_assistant` 返回回答和来源
3. 「帮我回复华信集团的续约」→ 应生成草稿（调用 `ask_assistant`）
4. 「列出待确认草稿」→ 应调用 `list_pending_drafts`
5. 「确认发送刚才的草稿」→ 应调用 `confirm_draft`，并提示已写入审计
6. 「看一下审计记录」→ 应调用 `get_audit_log`

---

## 5. 目录结构

```
mcp-server/
├── package.json     # 依赖声明
└── server.js        # MCP Server 实现（5 个工具）
```

示例server用 stdio 与 WorkBuddy 通信，状态存在同级 `state.json`。

---

## 6. Connector 的接入位置

MCP 解决「WorkBuddy 能调用工作台」，Connector 解决「工作台的数据从哪来」。两者互补：

- **企微连接器**：收发消息、审批、日程、待办 → 喂给消息中心和行动卡
- **CRM 连接器**（如赢在销客）：商机、合同、回款 → 喂给 KPI 和分身问答
- **财务系统连接器**（如金蝶星空业桥）：财务报表 → 喂给趋势图
- **腾讯文档连接器**：制度、纪要、合同 → 喂给知识库

这些属于阶段二「能力标准化」的工作。接入时在 `DESIGN.md` 描述的 `DataSourceAdapter` 层实现，网页端和 MCP 端都能消费。

> 连接器的授权由用户在平台侧完成，不由代码直接授权。

---

## 7. Skill 的接入位置

Skill 适合做**流程化场景**，比如「生成月度经营报告」：

1. 调 `get_dashboard_metrics` 拿指标
2. 调 `ask_assistant` 拿分析结论
3. 用内置文档技能生成 Word/PPT
4. 交付给老板

这类场景不需要写 MCP 工具，用 WorkBuddy 的 Skill 编排现有工具即可。

---

## 8. 落地建议

| 阶段 | 动作 |
|---|---|
| 演示期（当前） | 跑通 MCP Server 示例，给客户演示「在 WorkBuddy 里查数+确认」 |
| 真实落地 | state.json 换成客户内网数据库；网页端与 MCP 端共享数据源 |
| 规模化 | 按客户订阅开通工具集；Connector 接真实系统；Skill 沉淀行业场景 |

**优先级**：先把 MCP Server 跑通（半天可验证），这是 WorkBuddy 办公场景的关键拼图；Connector 和 Skill 等拿到真实客户环境后再接。
