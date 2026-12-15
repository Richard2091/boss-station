/* ============================================================
 * 标品配置文件
 * 换客户只需修改本文件，无需改动 index.html / styles.css / app.js
 * ============================================================ */
window.CONFIG = {
  /* 品牌白标 —— 公司名、老板称呼、日期、数据来源 */
  brand: {
    company: '卓越公司',
    logo: '卓',
    workbench: '老板智能工作台',
    boss: '张总',
    bossShort: '总',
    date: '2026年11月27日 周五',
    dataSources: '财务 / ERP / CRM',
    syncTime: '09:30',
    greeting: '早上好，张总',
    dashboardDesc: '今日 3 项待审批，2 条风险预警需要您关注。'
  },

  /* 经营指标 —— KPI 卡片、趋势图、大区达成率 */
  metrics: {
    kpis: [
      { label: '营业收入', value: '¥3.82亿', change: '+12.5%', dir: 'up', foot: '同比去年' },
      { label: '净利润', value: '¥4,680万', change: '+8.2%', dir: 'up', foot: '净利率 12.3%' },
      { label: '经营现金流', value: '¥2.1亿', change: '-3.4%', dir: 'down', foot: '同比去年' },
      { label: '回款率', value: '86%', change: '+5.1pct', dir: 'up', foot: '本月' },
      { label: '新增订单', value: '214', change: '+18%', dir: 'up', foot: '本月累计' },
      { label: '目标达成率', value: '78%', change: '季度过半', dir: 'flat', foot: 'Q4 目标' }
    ],
    trend: {
      months: ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'],
      revenue: [2.1,2.3,2.0,2.6,2.8,2.7,3.0,2.9,3.2,3.4,3.6,3.82],
      profit:  [0.22,0.25,0.19,0.29,0.33,0.31,0.36,0.34,0.38,0.41,0.44,0.468]
    },
    regions: [
      { name: '华东大区', value: 92, color: '#185FA5' },
      { name: '华南大区', value: 78, color: '#185FA5' },
      { name: '华北大区', value: 65, color: '#B25E09' },
      { name: '西南大区', value: 71, color: '#185FA5' }
    ]
  },

  /* 行动卡片 —— 待审批、风险、重点事项、日程 */
  widgets: {
    todos: { tag: '5 项', tagClass: 'tag-blue', dot: 'dot-blue', items: ['采购合同 · 82万','差旅报销 · 6笔','用印申请 · 2件'] },
    risks: { tag: '3 项', tagClass: 'tag-red', dot: 'dot-red', items: ['应收逾期 · 3笔','华北库存低于安全线','大客户续约待跟进'] },
    focus: { tag: '里程碑', tagClass: 'tag-gray', dot: 'dot-green', items: ['新工厂投产 · 12/15','年度审计 · 12/01','核心岗位招聘中'] },
    schedule: { tag: '3 场', tagClass: 'tag-gray', dot: 'dot-blue', items: [
      { t: '09:30', v: '经营例会' }, { t: '11:00', v: '重点客户拜访' }, { t: '15:00', v: '董事会材料评审' }
    ]}
  },

  /* 本地知识库文档 */
  knowledge: {
    /* 统计卡片显示的分类（顺序即展示顺序），数量由 docs 自动计算 */
    stats: ['制度合同', '会议纪要', '历史决策'],
    /* 知识库筛选标签，'全部' 固定置首 */
    filters: ['制度合同', '会议纪要', '历史决策', '措辞样本'],
    docs: [
      { cat: '制度合同', title: '采购审批管理制度', desc: '采购合同审批流程、金额分级权限与用印规范，2025 修订版。', meta: '2025-03 · 12页', color: 'var(--primary-bg)', tc: 'var(--primary-strong)' },
      { cat: '制度合同', title: '客户合同模板库', desc: '标准销售合同、服务协议、保密协议模板及常见条款说明。', meta: '2025-08 · 28页', color: 'var(--primary-bg)', tc: 'var(--primary-strong)' },
      { cat: '会议纪要', title: 'Q3 经营分析会纪要', desc: '三季度经营复盘、各区目标差距与四季度重点举措决议。', meta: '2025-10 · 8页', color: 'var(--purple-bg)', tc: 'var(--purple)' },
      { cat: '会议纪要', title: '董事会会议纪要', desc: '年度预算审议、新工厂投资决议与高管任命事项记录。', meta: '2025-11 · 6页', color: 'var(--purple-bg)', tc: 'var(--purple)' },
      { cat: '历史决策', title: '历史决策记录库', desc: '历年重大决策的背景、备选方案、最终选择与结果复盘。', meta: '累计 47 条', color: 'var(--amber-bg)', tc: 'var(--amber)' },
      { cat: '措辞样本', title: '老板措辞与风格样本', desc: '邮件、会议发言、对外回复的语气样本，供 WorkBuddy 模仿表达风格。', meta: '样本 126 段', color: 'var(--down-bg)', tc: 'var(--down)' },
      { cat: '历史决策', title: '华北市场收缩决策', desc: '2024 年华北区域战略调整的决策依据与后续效果评估。', meta: '2024-06 · 5页', color: 'var(--amber-bg)', tc: 'var(--amber)' },
      { cat: '措辞样本', title: '客户拒答标准话术', desc: '价格质疑、交期投诉等敏感场景的标准回应口径。', meta: '样本 34 段', color: 'var(--down-bg)', tc: 'var(--down)' },
      { cat: '会议纪要', title: '新项目立项评审纪要', desc: '新业务线立项评审过程、风险提示与资源投入决议。', meta: '2025-09 · 11页', color: 'var(--purple-bg)', tc: 'var(--purple)' }
    ]
  },

  /* 数据接入 —— 客户业务系统数据源，经 DataSourceAdapter 统一映射
   * status: connected 已连接 / ready 待接入 / paused 未启用
   * 注意：真实连接凭证只在后端租户配置中，前端只展示非敏感元信息 */
  dataSources: {
    summary: '4 个系统已接入，经适配层统一映射为标准经营字段',
    items: [
      { name: '财务系统', short: '财务', code: 'FIN', color: 'var(--primary-bg)', tc: 'var(--primary-strong)',
        vendor: '用友 U9 Cloud', status: 'connected', sync: '09:30', cadence: '每 30 分钟', records: '12,480',
        adapter: 'FinanceAdapter', desc: '总账、应收应付、现金流月报',
        fields: ['营业收入', '净利润', '经营现金流', '回款率'] },
      { name: 'ERP 系统', short: 'ERP', code: 'ERP', color: 'var(--purple-bg)', tc: 'var(--purple)',
        vendor: 'SAP S/4HANA', status: 'connected', sync: '09:30', cadence: '每 30 分钟', records: '38,152',
        adapter: 'ErpAdapter', desc: '订单、库存、供应链与交付进度',
        fields: ['新增订单', '库存预警', '交付进度'] },
      { name: 'CRM 系统', short: 'CRM', code: 'CRM', color: 'var(--down-bg)', tc: 'var(--down)',
        vendor: '纷享销客', status: 'connected', sync: '09:28', cadence: '每 15 分钟', records: '6,904',
        adapter: 'CrmAdapter', desc: '客户、商机、跟进记录与回款计划',
        fields: ['商机编号', '客户续约', '大区达成率'] },
      { name: '项目管理系统', short: '项目', code: 'PMS', color: 'var(--amber-bg)', tc: 'var(--amber)',
        vendor: '内部自研', status: 'connected', sync: '09:00', cadence: '每小时', records: '1,236',
        adapter: 'ProjectAdapter', desc: '项目里程碑、任务与风险台账',
        fields: ['投产进度', '里程碑', '风险事项'] },
      { name: '人力系统', short: 'HR', code: 'HR', color: 'var(--surface-2)', tc: 'var(--text-2)',
        vendor: '北森 HCM', status: 'ready', sync: '—', cadence: '待配置', records: '—',
        adapter: 'HrAdapter（待实现）', desc: '组织架构、招聘审批与薪资方案',
        fields: ['招聘审批', '组织架构'] }
    ],
    /* 字段映射：客户系统字段 → 标准字段，换客户只改映射不改代码 */
    mapping: [
      { field: '营业收入', from: '财务系统 · 总账科目 6001/6002', adapter: 'fetch_metrics()' },
      { field: '回款率', from: '财务系统 · 应收账龄表 + ERP · 收款单', adapter: 'fetch_metrics()' },
      { field: '新增订单', from: 'ERP · 销售订单主表', adapter: 'fetch_metrics()' },
      { field: '大区达成率', from: 'CRM · 商机金额按大区汇总', adapter: 'fetch_metrics()' },
      { field: '消息来源', from: '企微 / 微信客服回调', adapter: 'fetch_messages()' }
    ]
  },

  /* 业务连接器 —— 外部系统与渠道的接入载体
   * status: active 已启用 / pending 待启用 / fallback 降级方案
   * 凭证不进前端：auth 字段只写凭证类型说明，不写具体值 */
  connectors: {
    summary: '5 个连接器已启用，所有对外动作统一走 L2 确认闸门',
    items: [
      { name: '企业微信 · 智能机器人', short: '企微机器人', code: 'WB', color: 'var(--down-bg)', tc: 'var(--down)',
        status: 'active', phase: '阶段 1', official: true, scope: '企业内部单聊 / 内部群',
        auth: 'BotID + Secret（仅存后端）', transport: 'WebSocket 长连接，无需公网 IP',
        desc: '老板在企微直接问 WorkBuddy，流式回答，回复仍走 L2 确认',
        abilities: ['收发消息', '流式问答', '模板卡片确认'] },
      { name: '企业微信 · 自建应用', short: '企微应用', code: 'WA', color: 'var(--down-bg)', tc: 'var(--down)',
        status: 'active', phase: '阶段 2', official: true, scope: '企业内部成员',
        auth: 'corpid + corpsecret（仅存后端）', transport: '回调 URL + Token / EncodingAESKey',
        desc: '把行动卡（待审批 / 风险 / 日程）推送到企微应用消息',
        abilities: ['审批推送', '日程待办', '通讯录同步'] },
      { name: 'WorkBuddy MCP Server', short: 'WorkBuddy', code: 'WB', color: 'var(--purple-bg)', tc: 'var(--purple)',
        status: 'active', phase: '已上线', official: true, scope: 'WorkBuddy 对话',
        auth: '用户在平台侧授权', transport: 'MCP over HTTP，调用后端 /api/*',
        desc: '在 WorkBuddy 对话中查数、问 WorkBuddy、确认草稿，与网页端共用数据源',
        abilities: ['经营指标查询', 'WorkBuddy 问答', '草稿确认'] },
      { name: '群机器人 Webhook', short: '群通知', code: 'WK', color: 'var(--amber-bg)', tc: 'var(--amber)',
        status: 'active', phase: '通知出口', official: true, scope: '内部群',
        auth: 'Webhook Key（仅存后端）', transport: '单向 HTTP POST',
        desc: '定时推送待确认草稿数、风险事项与当日审计摘要，仅通知不收发业务消息',
        abilities: ['风险播报', '待办提醒', '审计摘要'] },
      { name: '微信客服', short: '微信客服', code: 'KF', color: 'var(--primary-bg)', tc: 'var(--primary-strong)',
        status: 'pending', phase: '阶段 4', official: true, scope: '外部微信客户',
        auth: '客服账号 + 自建应用授权', transport: '官方 API，由企微接管',
        desc: '外部客户咨询汇入消息中心，确认后经客服会话回复；按客户需求启用',
        abilities: ['外部客户咨询', '来源归一', '确认后回发'] },
      { name: '个人微信', short: '个人微信', code: 'WX', color: 'var(--surface-2)', tc: 'var(--text-2)',
        status: 'fallback', phase: '降级方案', official: false, scope: '—',
        auth: '无官方 API', transport: '人工转发 / 粘贴到企微',
        desc: '个人微信无合法程序化收发接口，只做人工转发降级，不用外挂、不碰协议',
        abilities: ['人工转发', '粘贴汇入'] }
    ],
    principles: [
      '凭证只存后端环境变量 / 加密字段，绝不进前端 config.js',
      '所有渠道入站消息先落库再交给 AI 研判，保证消息中心与审计完整',
      '回复只能由确认草稿触发，连接器不允许绕过 L2 闸门直接发送',
      'external_id 幂等去重，企微回调重试不产生重复消息'
    ]
  },

  /* 消息流 */
  messages: {
    stream: [
      { name: '李伟（销售总监）', src: '企微', srcClass: 'src-wecom', time: '09:12', text: '张总，华东大客户华信集团续约合同已拟好，金额 280 万，是否批准用印？', source: 'CRM · 商机编号 OP-2026-0188' },
      { name: '王芳（财务经理）', src: '企微', srcClass: 'src-wecom', time: '09:26', text: '10 月经营现金流环比下降 3.4%，主要因应收账款回款延后，详见附件。', source: '财务系统 · 现金流月报' },
      { name: '陈强（客户）', src: '微信', srcClass: 'src-wechat', time: '10:03', text: '张总，上次提的交期问题什么时候能给个答复？我们这边等得比较着急。', source: '个人微信 · 转发至企微' },
      { name: '赵敏（HR总监）', src: '企微', srcClass: 'src-wecom', time: '10:41', text: '核心技术岗位的候选人已通过终面，薪资方案需要您确认。', source: '人力系统 · 招聘审批' },
      { name: '孙磊（供应商）', src: '微信', srcClass: 'src-wechat', time: '11:15', text: '原材料价格上涨，希望重新商议下季度供货价格。', source: '个人微信 · 转发至企微' }
    ]
  },

  /* 提效测算基准（分钟）—— 用于演示 AI 带来的效率提升，按实际提问轮次累计
   * manualMinutes: 人工完成同类任务（查数+拟回复）的平均耗时
   * botMinutes:    分身完成同类任务的平均耗时
   * dailyQuestions: 老板日均提问次数，用于测算每日/每月节省 */
  efficiency: {
    manualMinutes: 12,
    botMinutes: 1,
    dailyQuestions: 20,
    note: '按查经营数据 + 拟对外回复的同类任务估算，仅供参考'
  },

  /* 数字分身 —— 快捷问题、权限、回复规则、兜底话术
   * 规则匹配：match 中任一关键词命中即触发；draft 存在时生成待确认草稿 */
  assistant: {
    botName: '小卓',
    botHeadSub: '已接入知识库、财务与 CRM 数据',
    welcome: '张总您好，我是您的数字分身小卓。我已接入本地知识库、财务与 CRM 数据，可以帮您查指标、找依据、拟回复。涉及发消息或审批的动作，我会先生成草稿，经您确认后才执行。',
    quickQs: ['华东上季度毛利率怎么样？','帮我回复华信集团的续约','最近有什么风险？','新工厂投产进度如何？'],
    permList: ['查询业务数据','检索知识库','草拟对外回复','执行审批','安排日程','发送消息'],
    rules: [
      {
        match: ['毛利率', '华东'],
        answer: '华东大区上季度毛利率为 24.6%，环比提升 1.8 个百分点，主要得益于高毛利产品线占比上升。目标达成率 92%，居各大区首位。需要我展开各产品线明细吗？',
        sources: ['财务系统 · 大区毛利表 Q3','CRM · 华东区订单明细']
      },
      {
        match: ['回复', '华信'],
        answer: '已根据您此前的措辞风格拟好回复草稿。这是一条对外消息，需要您确认后才会发送。',
        sources: ['老板措辞与风格样本','CRM · 商机 OP-2026-0188'],
        draft: {
          text: '李总您好，续约合同我们已收到，280 万的合作方案我方认可。请按流程推进用印，本周内可完成签署。感谢信任！',
          target: '李伟（销售总监）· 转发华信集团',
          source: '老板措辞样本',
          streamIdx: 0
        }
      },
      {
        match: ['风险', '预警'],
        answer: '当前有 3 条风险需要关注：① 应收账款逾期 3 笔，合计 460 万；② 华北库存低于安全线，预计影响 12 月交付；③ 华信集团续约 30 天未敲定。建议优先处理逾期应收。',
        sources: ['财务系统 · 应收账龄表','ERP · 库存预警','CRM · 商机跟进记录']
      },
      {
        match: ['新工厂', '投产'],
        answer: '新工厂投产项目整体进度 78%，设备调试已完成，预计 12 月 15 日投产。关键里程碑：环评验收已通过，产线试运行完成 92%。当前无重大风险。',
        sources: ['项目管理系统 · 新工厂投产计划','会议纪要 · Q3 经营分析会']
      }
    ],
    fallback: {
      answer: '这个问题我需要先确认一下数据来源。目前可以帮您分析：经营指标（营收、利润、现金流）、各大区达成情况、风险预警、以及知识库中的制度与决策记录。您可以换个问法试试。',
      sources: ['本地知识库 · 已索引文档']
    }
  }
};
