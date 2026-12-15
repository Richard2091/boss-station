/* ============================================================
 * 标品配置模板 · 连锁零售行业
 * 用法：cp config.retail.example.js config.js
 * 换客户只需改本文件，index.html / styles.css / app.js 均不用动
 * ============================================================ */
window.CONFIG = {
  brand: {
    company: '悦生活连锁',
    logo: '悦',
    workbench: '老板智能工作台',
    boss: '陈总',
    bossShort: '总',
    date: '2026年11月27日 周五',
    dataSources: 'POS / ERP / 会员系统',
    syncTime: '10:15',
    greeting: '陈总，上午好',
    dashboardDesc: '今日 2 项待审批，3 条门店风险需要您关注。'
  },

  metrics: {
    kpis: [
      { label: '本周GMV', value: '¥1,260万', change: '+9.8%', dir: 'up', foot: '同比上周' },
      { label: '客单价', value: '¥186', change: '+2.1%', dir: 'up', foot: '全渠道' },
      { label: '毛利率', value: '32.4%', change: '-0.6%', dir: 'down', foot: '同比上月' },
      { label: '会员复购率', value: '41%', change: '+3.2pct', dir: 'up', foot: '近 90 天' },
      { label: '在营业门店', value: '138', change: '+3', dir: 'up', foot: '本月新开 3 家' },
      { label: '库存周转天数', value: '28天', change: '目标 ≤25', dir: 'flat', foot: '需关注' }
    ],
    trend: {
      months: ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'],
      revenue: [0.78,0.92,0.85,1.01,1.08,1.12,1.15,1.09,1.18,1.21,1.26,1.30],
      profit:  [0.25,0.29,0.26,0.31,0.33,0.36,0.37,0.34,0.38,0.39,0.41,0.43]
    },
    regions: [
      { name: '华东门店群', value: 94, color: '#185FA5' },
      { name: '华南门店群', value: 87, color: '#185FA5' },
      { name: '华北门店群', value: 72, color: '#B25E09' },
      { name: '西南门店群', value: 68, color: '#B25E09' }
    ]
  },

  widgets: {
    todos: { tag: '2 项', tagClass: 'tag-blue', dot: 'dot-blue', items: ['新门店选址审批 · 3 处','供应商年度框架合同 · 1 份'] },
    risks: { tag: '3 项', tagClass: 'tag-red', dot: 'dot-red', items: ['华北 2 店连续两周客流下滑','临期库存超阈值 · 12 SKU','会员投诉响应超 24h · 4 单'] },
    focus: { tag: '里程碑', tagClass: 'tag-gray', dot: 'dot-green', items: ['双十二大促 · 12/12','会员系统升级 · 12/05','冬季新品铺货中'] },
    schedule: { tag: '3 场', tagClass: 'tag-gray', dot: 'dot-blue', items: [
      { t: '10:00', v: '门店经营周会' }, { t: '13:30', v: '大促方案评审' }, { t: '16:00', v: '供应商洽谈' }
    ]}
  },

  knowledge: {
    stats: ['制度流程', '会议纪要', '门店档案'],
    filters: ['制度流程', '会议纪要', '门店档案', '措辞样本'],
    docs: [
      { cat: '制度流程', title: '门店运营手册', desc: '开店流程、陈列标准、盘点规范与异常处理指引。', meta: '2026-01 · 36页', color: 'var(--primary-bg)', tc: 'var(--primary-strong)' },
      { cat: '制度流程', title: '促销审批管理制度', desc: '折扣权限、大促资源申请与核销流程。', meta: '2026-03 · 14页', color: 'var(--primary-bg)', tc: 'var(--primary-strong)' },
      { cat: '会议纪要', title: 'Q3 门店经营复盘会', desc: '各门店坪效排名、客流下滑原因与改进举措决议。', meta: '2026-10 · 9页', color: 'var(--purple-bg)', tc: 'var(--purple)' },
      { cat: '会议纪要', title: '双十一大促总结会', desc: '大促 GMV、履约问题与明年资源投入决议。', meta: '2026-11 · 7页', color: 'var(--purple-bg)', tc: 'var(--purple)' },
      { cat: '门店档案', title: '华北区域门店档案', desc: '12 家门店的面积、租约、店长与近 6 月经营数据。', meta: '12 家门店', color: 'var(--amber-bg)', tc: 'var(--amber)' },
      { cat: '门店档案', title: '新店选址评估模型', desc: '商圈客流、租金占比、竞品密度的评分标准与历史案例。', meta: '2026-05 · 11页', color: 'var(--amber-bg)', tc: 'var(--amber)' },
      { cat: '措辞样本', title: '老板措辞与风格样本', desc: '对门店、供应商、会员的沟通语气样本，供 WorkBuddy 模仿。', meta: '样本 98 段', color: 'var(--down-bg)', tc: 'var(--down)' },
      { cat: '措辞样本', title: '客诉回应标准话术', desc: '退换货、延迟配送、会员积分争议的标准回应口径。', meta: '样本 41 段', color: 'var(--down-bg)', tc: 'var(--down)' }
    ]
  },

  /* 数据接入 —— 连锁零售行业的数据源（换客户只改本块） */
  dataSources: {
    summary: '4 个系统已接入，经适配层统一映射为零售经营字段',
    items: [
      { name: 'POS 系统', short: 'POS', code: 'POS', color: 'var(--primary-bg)', tc: 'var(--primary-strong)',
        vendor: '银豹连锁版', status: 'connected', sync: '10:15', cadence: '每 15 分钟', records: '86,240',
        adapter: 'PosAdapter', desc: '门店交易、客单价、支付方式与门店坪效',
        fields: ['本周GMV', '客单价', '门店客流'] },
      { name: 'ERP 系统', short: 'ERP', code: 'ERP', color: 'var(--purple-bg)', tc: 'var(--purple)',
        vendor: '金蝶云星空', status: 'connected', sync: '10:15', cadence: '每 30 分钟', records: '42,718',
        adapter: 'ErpAdapter', desc: '采购、库存、调拨与临期商品预警',
        fields: ['库存周转天数', '临期库存', '新品铺货'] },
      { name: '会员系统', short: '会员', code: 'CRM', color: 'var(--down-bg)', tc: 'var(--down)',
        vendor: '微盟会员', status: 'connected', sync: '10:12', cadence: '每 15 分钟', records: '213,506',
        adapter: 'MemberAdapter', desc: '会员画像、积分、复购率与工单',
        fields: ['会员复购率', '积分工单', '会员投诉'] },
      { name: '财务系统', short: '财务', code: 'FIN', color: 'var(--amber-bg)', tc: 'var(--amber)',
        vendor: '用友 T+Cloud', status: 'connected', sync: '09:30', cadence: '每小时', records: '9,862',
        adapter: 'FinanceAdapter', desc: '门店毛利、费用核销与促销预算',
        fields: ['毛利率', '促销费用', '门店损益'] },
      { name: '营运系统', short: '营运', code: 'OPS', color: 'var(--surface-2)', tc: 'var(--text-2)',
        vendor: '内部自研', status: 'ready', sync: '—', cadence: '待配置', records: '—',
        adapter: 'OpsAdapter（待实现）', desc: '活动申请、店长日报与巡店记录',
        fields: ['活动审批', '巡店记录'] }
    ],
    mapping: [
      { field: '本周GMV', from: 'POS · 门店交易汇总', adapter: 'fetch_metrics()' },
      { field: '毛利率', from: '财务 · 门店毛利周报 + POS · 折扣明细', adapter: 'fetch_metrics()' },
      { field: '库存周转天数', from: 'ERP · 库存台账', adapter: 'fetch_metrics()' },
      { field: '会员复购率', from: '会员系统 · 近 90 天订单', adapter: 'fetch_metrics()' },
      { field: '消息来源', from: '企微 / 微信客服回调', adapter: 'fetch_messages()' }
    ]
  },

  /* 业务连接器 —— 凭证不进前端，auth 只写类型说明 */
  connectors: {
    summary: '4 个连接器已启用，所有对外动作统一走 L2 确认闸门',
    items: [
      { name: '企业微信 · 智能机器人', short: '企微机器人', code: 'WB', color: 'var(--down-bg)', tc: 'var(--down)',
        status: 'active', phase: '阶段 1', official: true, scope: '企业内部单聊 / 内部群',
        auth: 'BotID + Secret（仅存后端）', transport: 'WebSocket 长连接，无需公网 IP',
        desc: '店长在企微直接问 WorkBuddy，流式回答，回复仍走 L2 确认',
        abilities: ['收发消息', '流式问答', '模板卡片确认'] },
      { name: '企业微信 · 自建应用', short: '企微应用', code: 'WA', color: 'var(--down-bg)', tc: 'var(--down)',
        status: 'active', phase: '阶段 2', official: true, scope: '企业内部成员',
        auth: 'corpid + corpsecret（仅存后端）', transport: '回调 URL + Token / EncodingAESKey',
        desc: '把行动卡（待审批 / 门店风险 / 日程）推送到企微应用消息',
        abilities: ['审批推送', '日程待办', '通讯录同步'] },
      { name: 'WorkBuddy MCP Server', short: 'WorkBuddy', code: 'WB', color: 'var(--purple-bg)', tc: 'var(--purple)',
        status: 'active', phase: '已上线', official: true, scope: 'WorkBuddy 对话',
        auth: '用户在平台侧授权', transport: 'MCP over HTTP，调用后端 /api/*',
        desc: '在 WorkBuddy 对话中查数、问 WorkBuddy、确认草稿，与网页端共用数据源',
        abilities: ['经营指标查询', 'WorkBuddy 问答', '草稿确认'] },
      { name: '群机器人 Webhook', short: '群通知', code: 'WK', color: 'var(--amber-bg)', tc: 'var(--amber)',
        status: 'active', phase: '通知出口', official: true, scope: '内部群',
        auth: 'Webhook Key（仅存后端）', transport: '单向 HTTP POST',
        desc: '定时推送待确认草稿数、门店风险与当日审计摘要，仅通知不收发业务消息',
        abilities: ['风险播报', '待办提醒', '审计摘要'] },
      { name: '微信客服', short: '微信客服', code: 'KF', color: 'var(--primary-bg)', tc: 'var(--primary-strong)',
        status: 'pending', phase: '阶段 4', official: true, scope: '外部微信客户',
        auth: '客服账号 + 自建应用授权', transport: '官方 API，由企微接管',
        desc: '会员咨询汇入消息中心，确认后经客服会话回复；按客户需求启用',
        abilities: ['会员咨询', '来源归一', '确认后回发'] },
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

  messages: {
    stream: [
      { name: '刘洋（营运总监）', src: '企微', srcClass: 'src-wecom', time: '09:20', text: '陈总，华东 3 家门店申请周末快闪活动，预算 18 万，是否批准？', source: '营运系统 · 活动申请 AC-118' },
      { name: '周敏（财务经理）', src: '企微', srcClass: 'src-wecom', time: '09:45', text: '上周毛利率环比下降 0.6%，主因华北门店临期商品折扣增加。', source: '财务系统 · 门店毛利周报' },
      { name: '吴女士（会员）', src: '微信', srcClass: 'src-wechat', time: '10:12', text: '上次反映的积分未到账问题还没解决，能不能尽快回复？', source: '个人微信 · 转发至企微' },
      { name: '孙浩（供应商）', src: '微信', srcClass: 'src-wechat', time: '11:05', text: '冬季新品的价格我们重新报了一版，麻烦您看下。', source: '个人微信 · 转发至企微' }
    ]
  },

  efficiency: {
    manualMinutes: 10,
    botMinutes: 1,
    dailyQuestions: 25,
    note: '按查门店数据 + 拟会员回复的同类任务估算，仅供参考'
  },

  assistant: {
    botName: '小悦',
    botHeadSub: '已接入知识库、POS 与会员数据',
    welcome: '陈总您好，我是您的数字分身小悦。我已接入本地知识库、POS 与会员数据，可以帮您查门店指标、找依据、拟回复。涉及发消息或审批的动作，我会先生成草稿，经您确认后才执行。',
    quickQs: ['华北门店客流怎么样？','帮我回复会员的积分投诉','最近有什么风险？','双十二大促准备得如何？'],
    permList: ['查询经营数据','检索知识库','草拟对外回复','执行审批','安排日程','发送消息'],
    rules: [
      {
        match: ['客流', '华北'],
        answer: '华北区域近两周平均客流环比下降 8.3%，其中 2 家门店连续两周低于目标。初步原因是周边新开竞品分流，以及冬季新品铺货延迟。建议先看这两店的会员复购数据。',
        sources: ['会员系统 · 门店客流周报','ERP · 新品铺货记录']
      },
      {
        match: ['回复', '积分', '投诉'],
        answer: '已按您常用语气拟好回复草稿。这是对会员的对外消息，需您确认后才会发送。',
        sources: ['客诉回应标准话术','会员系统 · 工单 TK-2093'],
        draft: {
          text: '您好，积分未到账的问题我们已经查到原因，正在补登，预计今天 18:00 前到账。给您带来不便非常抱歉，稍后我再跟您确认。',
          target: '吴女士（会员）· 工单 TK-2093',
          source: '客诉回应标准话术',
          streamIdx: 2
        }
      },
      {
        match: ['风险', '预警'],
        answer: '当前 3 条风险：① 华北 2 店连续两周客流下滑；② 临期库存超阈值 12 个 SKU；③ 会员投诉响应超 24 小时 4 单。建议优先处理临期库存止损。',
        sources: ['会员系统 · 客流周报','ERP · 库存临期表','客服系统 · 工单统计']
      },
      {
        match: ['双十二', '大促'],
        answer: '双十二大促筹备进度 71%：货品已锁定 86%，主播排期完成，会员短信名单待确认。主要风险是华北仓配送运力，建议提前与物流确认。',
        sources: ['营销系统 · 大促项目计划','会议纪要 · 双十一总结会']
      }
    ],
    fallback: {
      answer: '这个问题我需要先确认数据来源。目前可以帮您分析：门店经营指标（GMV、客单价、毛利、复购）、各区域达成、风险预警，以及知识库中的制度与决策记录。您可以换个问法试试。',
      sources: ['本地知识库 · 已索引文档']
    }
  }
};
