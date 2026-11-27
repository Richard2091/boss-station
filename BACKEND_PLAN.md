# 后端补齐方案

> 目标：把标品从「静态演示」演进为「客户可真实使用」的私有化系统。
> 原则：延续 `DESIGN.md` 的五层架构与配置优先，分阶段补，不推倒重来。

---

## 1. 两条路线（先选一条）

| 路线 | 做法 | 优点 | 代价 | 适用 |
|---|---|---|---|---|
| **A. 私有化自建**（推荐） | FastAPI + PostgreSQL + 本地向量库，部署在客户内网 | 数据不出内网，符合标品定位；可控、可定制 | 要自己运维、要服务器 | 正式客户交付 |
| **B. WorkBuddy 云服务** | 用内置云数据库/认证/LLM，免运维 | 几天可跑通，无需服务器 | 数据在 WorkBuddy 侧，**违背"私有化优先"** | 快速验证、轻量试用 |

> 本方案按 **路线 A** 展开。若只是想尽早上线验证，可先用 B 做原型，验证后再迁 A。

---

## 2. 技术栈（Python 栈，沿用团队习惯）

| 层 | 选型 | 理由 |
|---|---|---|
| Web 框架 | FastAPI | 异步、自带 OpenAPI 文档、Pydantic 校验 |
| ORM / 迁移 | SQLAlchemy + Alembic | 表结构变更可追溯 |
| 数据库 | PostgreSQL | 支持行级安全（RLS），天然做租户隔离 |
| 向量库 | pgvector（先复用 PG） | 少一个组件；量大再换 Qdrant/Milvus |
| 缓存 / 队列 | Redis + Celery | 文档异步解析、草稿状态缓存 |
| LLM | Claude API / 本地模型 | 已有 API 调用经验；私有化可切本地模型 |
| 部署 | Docker Compose | Nginx + FastAPI + PG + Redis 一键起 |

---

## 3. 数据库核心表

```text
tenants          租户（一客户一行）
users            用户（老板 / 管理员），含 role
tenant_members   用户-租户关系，多租户隔离 basis

documents        知识库文档（标题、分类、路径、状态）
doc_chunks       文档切片 + 向量（pgvector）

messages         消息流（来源渠道、原文、时间、来源系统）
drafts           草稿（内容、对象、状态 pending/confirmed/rejected）
audit_logs       审计（谁、何时、动作、对象、前后值）

data_sources     数据源配置（客户 ERP/CRM 连接信息，加密存储）
channel_bindings 渠道绑定（企微/微信账号映射）
```

**关键约束**：所有业务表都带 `tenant_id`，查询强制带租户条件；用 PG 行级安全兜底，防止越权。

---

## 4. API 设计（对齐现有前端与 MCP）

先复用演示阶段已验证的语义，前端与 MCP 都改成调这些接口：

| 接口 | 方法 | 说明 | 对应演示功能 |
|---|---|---|---|
| `/api/metrics` | GET | KPI / 趋势 / 大区达成 | 总览驾驶舱 |
| `/api/chat` | POST | 提问 → 回答 + 来源 + 可选草稿 | 数字分身 |
| `/api/drafts` | GET | 待确认草稿列表 | 待确认区 / MCP list |
| `/api/drafts/{id}/confirm` | POST | 确认发送（写审计） | L2 闸门 / MCP confirm |
| `/api/drafts/{id}/reject` | POST | 放弃草稿 | 放弃按钮 |
| `/api/messages` | GET | 消息流 | 消息中心 |
| `/api/audit` | GET | 审计日志 | 审计留痕 |
| `/api/knowledge/search` | POST | 知识库语义检索 | 知识库搜索 |
| `/api/documents` | POST | 上传/解析文档（异步） | 知识库扩充 |

> MCP Server 从「读 config.js + 本地 state.json」改为「HTTP 调后端」，5 个工具签名不变，老板用法不变。

---

## 5. 分阶段实施（依赖优先，先稳后智）

### 阶段 1：地基（必须先做）
- FastAPI 骨架 + PostgreSQL + Docker Compose
- 登录鉴权（JWT）+ 租户隔离 + 审计中间件
- **产出**：能登录、能按租户隔离的空壳服务

### 阶段 2：持久化（把演示内存状态搬进 DB）
- 草稿 / 审计 / 消息 / 会话落库
- 前端从 `config.js` 静态数据改为调 API
- **产出**：刷新不丢数据，L2 闭环走真实后端

### 阶段 3：数据适配层
- 定义 `DataSourceAdapter` 接口：`fetch_metrics()` / `fetch_messages()`
- 每个客户实现自己的 ERP/CRM 适配器，统一映射成标准字段
- **产出**：接上客户真实经营数据

### 阶段 4：智能层（分身从规则升级为真 AI）
- 文档解析 → 切片 → pgvector 索引 → 语义检索（RAG）
- LLM 接入：检索结果 + 业务数据作为上下文生成回答
- 关键词规则保留为兜底和可控场景（延续设计原则）
- **产出**：分身能回答知识库里的真实问题，答案带来源

### 阶段 5：渠道层
- 企微官方 API：收发消息、审批、日程（三条接入路径 + ChannelAdapter 设计见 `CHANNEL_INTEGRATION.md`）
- WorkBuddy MCP 升级为调后端 API（工具签名不变，5 个工具对接 `/api/*`）
- **WorkBuddy 角色**：入口 + 大脑，不是完整分身。人格灌输（措辞样本 / 历史决策 / 术语表）按 `WORKBUDDY_INTEGRATION.md` 第 9 节配置；L2 闸门与审计由本后端提供，两者分工不可互相替代
- **产出**：老板在企微 / WorkBuddy 里直接用；标品交付仍以网页工作台为主入口，WorkBuddy 为补充入口

### 阶段 6：加固
- 金额 / 对外承诺类动作强制二次确认
- 敏感信息拦截、权限分级、审计完备
- 一键部署包 + 交付文档

---

## 6. 配置如何延续到后端

前端 `config.js` 的品牌与话术配置，后端改为 **tenant 配置表**（按租户从 DB 拉取）：

- `brand` / `assistant.rules` / `metrics.kpis` → 存 tenant 配置 JSON
- 换客户 = 插入一条 tenant 记录，仍不改代码
- 阶段 1 可先保留 config.js，阶段 3 再迁到 DB

---

## 7. 风险提示

1. **私有化与云的冲突**：选 A 就要客户有服务器和运维能力；选 B 要接受数据托管。
2. **数据源对接是主要工作量**：客户 ERP/CRM 千差万别，适配器要按客户逐个写。
3. **LLM 合规**：私有化客户可能要求本地模型，需提前确认 token 与硬件预算。
4. **企微个人微信**：个人微信仍无官方接口，保持转发降级方案，不碰第三方协议。

---

## 8. 建议起手式

先做 **阶段 1 + 阶段 2**：把地基和持久化打通，让演示里的 L2 闭环跑在真实后端上。
这一步风险最低、收益最直接（数据不再刷新即丢），且后续所有能力都依赖它。
