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
      { cat: '措辞样本', title: '老板措辞与风格样本', desc: '邮件、会议发言、对外回复的语气样本，供分身模仿表达风格。', meta: '样本 126 段', color: 'var(--down-bg)', tc: 'var(--down)' },
      { cat: '历史决策', title: '华北市场收缩决策', desc: '2024 年华北区域战略调整的决策依据与后续效果评估。', meta: '2024-06 · 5页', color: 'var(--amber-bg)', tc: 'var(--amber)' },
      { cat: '措辞样本', title: '客户拒答标准话术', desc: '价格质疑、交期投诉等敏感场景的标准回应口径。', meta: '样本 34 段', color: 'var(--down-bg)', tc: 'var(--down)' },
      { cat: '会议纪要', title: '新项目立项评审纪要', desc: '新业务线立项评审过程、风险提示与资源投入决议。', meta: '2025-09 · 11页', color: 'var(--purple-bg)', tc: 'var(--purple)' }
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
