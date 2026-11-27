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
      { cat: '措辞样本', title: '老板措辞与风格样本', desc: '对门店、供应商、会员的沟通语气样本，供分身模仿。', meta: '样本 98 段', color: 'var(--down-bg)', tc: 'var(--down)' },
      { cat: '措辞样本', title: '客诉回应标准话术', desc: '退换货、延迟配送、会员积分争议的标准回应口径。', meta: '样本 41 段', color: 'var(--down-bg)', tc: 'var(--down)' }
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
