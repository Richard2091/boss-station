# 配置说明（config.js）

`config.js` 是标品的核心配置文件。换客户、换品牌、换指标、换分身话术，**只改这一个文件**，不要动 `app.js` / `index.html` / `styles.css`。

文件结构是 `window.CONFIG = { ... }`，一个纯 JS 对象。

---

## 顶层结构

```
CONFIG
├── brand       品牌白标
├── metrics     经营指标（KPI / 趋势 / 大区）
├── widgets     行动卡（待审批 / 风险 / 重点事项 / 日程）
├── knowledge   知识库文档
├── dataSources 数据接入（数据源 / 字段映射）
├── connectors  业务连接器（渠道 / 凭证类型 / 接入纪律）
├── messages    消息流
├── efficiency  提效测算基准（人工/分身耗时、日均提问次数）
└── assistant   数字分身（名称 / 欢迎语 / 快捷问题 / 权限 / 回复规则）
```

---

## brand —— 品牌白标

| 字段 | 含义 | 示例 |
|---|---|---|
| `company` | 公司全名，显示在侧边栏和浏览器标题 | `'卓越公司'` |
| `logo` | 侧边栏 Logo 方块里的字 | `'卓'` |
| `workbench` | 工作台名称 | `'老板智能工作台'` |
| `boss` | 老板称呼（用于话术） | `'张总'` |
| `bossShort` | 右上角头像的字 | `'总'` |
| `date` | 顶部日期 | `'2026年11月27日 周五'` |
| `dataSources` | 数据源标注 | `'财务 / ERP / CRM'` |
| `syncTime` | 数据同步时间 | `'09:30'` |
| `greeting` | 首页问候语 | `'早上好，张总'` |
| `dashboardDesc` | 首页副标题 | `'今日 3 项待审批…'` |

---

## metrics —— 经营指标

### kpis（顶部 6 张卡片，可增删）

```js
{ label: '营业收入', value: '¥3.82亿', change: '+12.5%', dir: 'up', foot: '同比去年' }
```

| 字段 | 含义 |
|---|---|
| `label` | 指标名称 |
| `value` | 显示数值（字符串，可带单位） |
| `change` | 变化值文字 |
| `dir` | `'up'` 涨（红）/ `'down'` 跌（绿）/ `'flat'` 中性 |
| `foot` | 底部小字说明 |

> 注意：`dir` 遵循中国习惯——**涨用红色，跌用绿色**。

### trend（趋势图）

```js
trend: {
  months: ['1月', ..., '12月'],
  revenue: [2.1, ..., 3.82],   // 营收序列，单位亿
  profit: [0.22, ..., 0.468]   // 利润序列，单位亿
}
```

三个数组长度要一致，图表按数组长度自动排布。Y 轴上限目前写死为 4.2 亿（在 `app.js` 的 `renderChart` 里），换客户数值差距大时需同步调整。

### regions（大区达成率）

```js
{ name: '华东大区', value: 92, color: '#185FA5' }
```

`value` 是百分比数字，`color` 是进度条颜色。

不是按大区考核的客户（如按项目 / 板块），用两个可选字段改卡片标题，缺省为「目标达成率 / 第四季度 · 按大区」：

```js
regionsTitle: '年度目标达成率',
regionsSub: '2026 年度 · 按项目 / 板块',
```

---

## widgets —— 行动卡

四张卡结构相同：

```js
{ tag: '5 项', tagClass: 'tag-blue', dot: 'dot-blue', items: ['采购合同 · 82万', ...] }
```

| 字段 | 含义 |
|---|---|
| `tag` | 右上角标签文字 |
| `tagClass` | 标签样式：`tag-blue` / `tag-red` / `tag-gray` |
| `dot` | 列表圆点样式：`dot-blue` / `dot-red` / `dot-green` / `dot-amber` |
| `items` | 条目数组 |

日程卡 `schedule` 的条目带时间，格式特殊：

```js
{ t: '09:30', v: '经营例会' }
```

---

## knowledge —— 知识库文档

```js
{ cat: '制度合同', title: '采购审批管理制度', desc: '…', meta: '2025-03 · 12页',
  color: 'var(--primary-bg)', tc: 'var(--primary-strong)' }
```

| 字段 | 含义 |
|---|---|
| `cat` | 分类，用于筛选标签 |
| `title` | 文档标题 |
| `desc` | 摘要描述 |
| `meta` | 日期/页数等元信息 |
| `color` / `tc` | 图标背景色 / 文字色（用 CSS 变量） |

> 当前这些只是卡片数据，没有真实文件。要让文档可点击预览，需按 `DESIGN.md` 补真实文件并加预览逻辑。

---

## dataSources —— 数据接入

数据源卡片与字段映射表。凭证不写在前端，只放非敏感元信息。

```js
dataSources: {
  summary: '4 个系统已接入…',
  items: [{
    name: '财务系统', short: '财务', code: 'FIN',
    color: 'var(--primary-bg)', tc: 'var(--primary-strong)',
    vendor: '用友 U9 Cloud', status: 'connected', sync: '09:30',
    cadence: '每 30 分钟', records: '12,480',
    adapter: 'FinanceAdapter', desc: '总账、应收应付…',
    fields: ['营业收入', '净利润']
  }],
  mapping: [{ field: '营业收入', from: '财务系统 · 总账科目 6001', adapter: 'fetch_metrics()' }]
}
```

| 字段 | 含义 |
|---|---|
| `status` | `connected` 已连接 / `ready` 待接入 / `paused` 未启用 |
| `sync` / `cadence` / `records` | 最近同步时间 / 同步频率 / 记录数 |
| `adapter` | 后端适配器名称（真实实现见 `BACKEND_PLAN.md` 阶段三） |
| `fields` | 该数据源提供的标准字段，渲染为标签 |
| `mapping` | 客户系统字段 → 标准字段的映射，换客户时改这里 |

> 页面上的「测试连接」「立即同步」是演示交互：只改浏览器内存状态并写审计日志，不连接真实系统。

---

## connectors —— 业务连接器

```js
connectors: {
  summary: '5 个连接器已启用…',
  items: [{
    name: '企业微信 · 智能机器人', short: '企微机器人', code: 'WB',
    color: 'var(--down-bg)', tc: 'var(--down)',
    status: 'active', phase: '阶段 1', official: true, scope: '企业内部单聊 / 内部群',
    auth: 'BotID + Secret（仅存后端）', transport: 'WebSocket 长连接',
    desc: '老板在企微直接问分身…', abilities: ['收发消息', '流式问答']
  }],
  principles: ['凭证只存后端…', '回复只能由确认草稿触发…']
}
```

| 字段 | 含义 |
|---|---|
| `status` | `active` 已启用 / `pending` 待启用 / `fallback` 降级方案 |
| `phase` / `official` | 落地阶段 / 是否官方接口 |
| `auth` / `transport` | 凭证类型说明 / 传输方式（**不写真实密钥**） |
| `abilities` | 能力标签 |
| `principles` | 接入纪律清单，详见 `CHANNEL_INTEGRATION.md` 第 6 节 |

---

## messages —— 消息流

```js
{ name: '李伟（销售总监）', src: '企微', srcClass: 'src-wecom', time: '09:12',
  text: '张总，…', source: 'CRM · 商机编号 OP-2026-0188' }
```

| 字段 | 含义 |
|---|---|
| `name` | 发送人 |
| `src` | 渠道标识文字：`企微` / `微信` |
| `srcClass` | 渠道标签样式：`src-wecom` / `src-wechat` |
| `time` | 时间 |
| `text` | 消息正文 |
| `source` | 数据来源标注 |

---

## assistant —— 数字分身 ★ 最重要

> 工作台网页已去掉对话页（对话都在 WorkBuddy 里）。这一节的规则仍然有用：后端 `seed.py` 把它导入租户，MCP 工具 `ask_assistant` 用它做本地兜底问答和生成草稿；`welcome` / 快捷问题等纯页面字段保留不报错。

### 基础字段

| 字段 | 含义 |
|---|---|
| `botName` | 分身名字，显示为「分身 · XXX」 |
| `botHeadSub` | 分身头部副标题 |
| `welcome` | 首次进入的欢迎语 |
| `quickQs` | 快捷问题按钮数组 |
| `permList` | 权限清单（侧边面板展示） |

### rules —— 回复规则（核心）

分身的回答由规则驱动。**按顺序匹配，`match` 里任一关键词命中即触发**：

```js
{
  match: ['毛利率', '华东'],
  answer: '华东大区上季度毛利率为 24.6%…',
  sources: ['财务系统 · 大区毛利表 Q3', 'CRM · 华东区订单明细']
}
```

| 字段 | 含义 |
|---|---|
| `match` | 关键词数组，命中任一即触发该规则 |
| `answer` | 回答正文 |
| `sources` | 检索来源标注（显示在回答下方） |
| `draft` | 可选。存在则生成待确认草稿 |

**带 draft 的规则**（会触发 L2 确认流程）：

```js
{
  match: ['回复', '华信'],
  answer: '已根据您此前的措辞风格拟好回复草稿…',
  sources: ['老板措辞与风格样本', ...],
  draft: {
    text: '李总您好，续约合同我们已收到…',
    target: '李伟（销售总监）· 转发华信集团',
    source: '老板措辞样本',
    streamIdx: 0        // 确认后写入消息流第几条（从 0 开始）
  }
}
```

> `streamIdx` 要对应 `messages.stream` 里的条目顺序，确认发送后回复会出现在那条消息下面。

### fallback —— 兜底话术

所有规则都没命中时使用：

```js
fallback: { answer: '这个问题我需要先确认一下数据来源…', sources: [...] }
```

---

## efficiency —— 提效测算（演示卖点）

> 已停用：原先显示在数字分身页右侧的「提效测算」卡片，随对话页一起移除。字段保留不报错，可删。

原「提效测算」卡片的基准值：

```js
efficiency: {
  manualMinutes: 12,      // 人工完成同类任务（查数+拟回复）平均耗时
  botMinutes: 1,          // 分身完成同类任务平均耗时
  dailyQuestions: 20,     // 日均提问次数，用于估算每日/每月节省
  note: '按查经营数据 + 拟对外回复的同类任务估算，仅供参考'
}
```

- 「本次已节省」= 提问轮次 × (manualMinutes − botMinutes)，随对话实时更新
- 「每日/每月」按 `dailyQuestions` 和 22 个工作日估算
- 换行业时按该行业实际耗时调整（如零售模板设为 10→1 分钟）

---

## 换客户完整步骤

1. 复制整个项目目录
2. 打开 `config.js`
3. 改 `brand` 全部字段（公司名、称呼、日期）
4. 改 `metrics.kpis` / `trend` / `regions`（真实经营数据）
5. 改 `widgets` 四张卡（真实待办、风险、日程）
6. 改 `knowledge.docs`（客户的制度、合同、纪要清单）
7. 改 `messages.stream`（真实消息样例）
8. 改 `assistant` 的 `botName`、`welcome`、`rules`（客户常见问答）
9. 刷新页面验证

**不要改** `app.js`、`index.html`、`styles.css`——那是标品核心代码，所有客户共用。如果某客户需要改代码才能满足需求，说明该需求应该抽象成新的配置项，这是标品化过程中要持续做的事。
