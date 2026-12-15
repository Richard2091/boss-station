/* ============================================================
 * 标品配置模板 · 地产开发 + 矿山 + 海外商会（董事长场景）
 * 画像：传统行业集团董事长，业务横跨国内地产与印尼镍矿，
 *       同时担任印尼华人商会会长；跨境、三语（中 / 英 / 印尼语）。
 * 用法：cp config.chairman.example.js config.js
 *       或在顶栏「行业切换」里一键切到「地产矿业·商会」
 * 场景依据与差距分析见 CHAIRMAN_SCENARIO.md
 * 换客户只需改本文件，index.html / styles.css / app.js 均不用动
 * ============================================================ */
window.CONFIG = {
  brand: {
    company: '鼎岳集团',
    logo: '鼎',
    workbench: '董事长智能工作台',
    boss: '林董',
    bossShort: '董',
    date: '2026年12月15日 周二',
    dataSources: '地产ERP / 矿区生产 / 财务 / 商会',
    syncTime: '07:30',
    greeting: '林董，早上好',
    dashboardDesc: '今日 3 项待拍板，3 条风险预警；矿区 RKAB 申报 12/31 截止。'
  },

  metrics: {
    kpis: [
      { label: '地产销售回款', value: '¥2.46亿', change: '+6.8%', dir: 'up', foot: '本年累计' },
      { label: '项目去化率', value: '68%', change: '-4.2pct', dir: 'down', foot: '在售 3 个项目' },
      { label: '镍矿产量', value: '18.6万湿吨', change: '+11.3%', dir: 'up', foot: '本季度累计' },
      { label: '吨矿完全成本', value: '$24.8', change: '+7.5%', dir: 'up', foot: '柴油与驳船运费上涨' },
      { label: '集团融资余额', value: '¥9.3亿', change: '-0.8亿', dir: 'down', foot: '本月到期归还' },
      { label: '安全生产天数', value: '412天', change: '零事故', dir: 'flat', foot: '矿区连续' }
    ],
    trend: {
      months: ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'],
      revenue: [1.2,1.4,1.1,1.6,1.8,1.7,2.0,1.9,2.2,2.3,2.5,2.6],
      profit:  [0.14,0.17,0.12,0.2,0.23,0.21,0.26,0.24,0.29,0.31,0.34,0.36]
    },
    /* 达成率卡片标题：可选字段，缺省为「目标达成率 / 第四季度 · 按大区」 */
    regionsTitle: '年度目标达成率',
    regionsSub: '2026 年度 · 按项目 / 板块',
    regions: [
      { name: '苏拉威西·镍矿采区', value: 91, color: '#185FA5' },
      { name: '雅加达·滨海住宅', value: 74, color: '#185FA5' },
      { name: '国内·存量项目', value: 66, color: '#185FA5' },
      { name: '泗水·商业综合体', value: 58, color: '#B25E09' }
    ]
  },

  widgets: {
    todos: { tag: '3 项', tagClass: 'tag-blue', dot: 'dot-blue', items: ['泗水项目三期工程款 · 1,850万','2027 RKAB 申报材料 · 待批','商会年会预算 · 46万'] },
    risks: { tag: '3 项', tagClass: 'tag-red', dot: 'dot-red', items: ['泗水综合体去化 58%，低于目标','RKAB 申报 12/31 截止，影响明年开采量','柴油与驳船运费推高吨矿成本'] },
    focus: { tag: '里程碑', tagClass: 'tag-gray', dot: 'dot-green', items: ['滨海住宅主体封顶 · 12/28','RKAB 申报截止 · 12/31','商会年会 · 01/10'] },
    schedule: { tag: '3 场', tagClass: 'tag-gray', dot: 'dot-blue', items: [
      { t: '09:00', v: '集团经营晨会（雅加达 / 国内视频）' }, { t: '11:00', v: '接待福建企业考察团（商会）' }, { t: '16:00', v: '矿区月度生产会' }
    ]}
  },

  /* 知识库：集团资料与商会资料分开归类（对应「企业与商会知识库分别建立」）
   * meta 中标注数据分级：一级公开 / 二级内部 / 三级机密（三级资料只应走本地模型） */
  knowledge: {
    stats: ['集团制度合同', '项目与矿区', '商会事务'],
    filters: ['集团制度合同', '项目与矿区', '商会事务', '措辞样本'],
    docs: [
      { cat: '集团制度合同', title: '集团投资与付款审批权限表', desc: '各级审批金额上限、董事长拍板事项清单与用印规范，2026 修订版。', meta: '2026-03 · 9页 · 二级内部', color: 'var(--primary-bg)', tc: 'var(--primary-strong)' },
      { cat: '集团制度合同', title: '滨海住宅土地合作开发协议', desc: '与当地合作方的土地合作条款、分成比例、违约责任及补充协议。', meta: '2025-06 · 46页 · 三级机密', color: 'var(--primary-bg)', tc: 'var(--primary-strong)' },
      { cat: '项目与矿区', title: '泗水商业综合体可行性研究', desc: '市场调研、竞品楼盘、投资回报测算与乐观 / 中性 / 悲观三情景分析。', meta: '2025-11 · 38页 · 二级内部', color: 'var(--purple-bg)', tc: 'var(--purple)' },
      { cat: '项目与矿区', title: '苏拉威西镍矿区月度生产报表', desc: '产量、品位、剥采比、吨矿成本（油料 / 人工 / 运输 / 维修）逐月明细。', meta: '2026-11 · 月报 · 二级内部', color: 'var(--purple-bg)', tc: 'var(--purple)' },
      { cat: '项目与矿区', title: '矿区安全检查与隐患台账', desc: '月度安全检查记录、隐患整改闭环与设备故障趋势。', meta: '累计 186 条 · 二级内部', color: 'var(--purple-bg)', tc: 'var(--purple)' },
      { cat: '商会事务', title: '商会章程与理事会名单', desc: '商会章程、理事会及各专委会构成、换届与议事规则。', meta: '2025-01 · 14页 · 一级公开', color: 'var(--amber-bg)', tc: 'var(--amber)' },
      { cat: '商会事务', title: '会员企业名录与产业分布', desc: '会员企业按行业、地区、规模分类，标注镍产业链上下游企业。', meta: '286 家 · 二级内部', color: 'var(--amber-bg)', tc: 'var(--amber)' },
      { cat: '商会事务', title: '2025 商会年会会长致辞', desc: '年会致辞全文及中 / 英 / 印尼语三语版本，供起草讲话稿参考。', meta: '2025-01 · 3页 · 一级公开', color: 'var(--amber-bg)', tc: 'var(--amber)' },
      { cat: '措辞样本', title: '董事长讲话与批示风格样本', desc: '集团会议讲话、项目批示、商会致辞的语气样本，供 WorkBuddy 模仿表达风格。', meta: '样本 152 段', color: 'var(--down-bg)', tc: 'var(--down)' },
      { cat: '措辞样本', title: '英文 / 印尼语对外函件样本', desc: '与印尼合作方、政府部门、银行往来函件的标准口径与称谓。', meta: '样本 48 段', color: 'var(--down-bg)', tc: 'var(--down)' }
    ]
  },

  dataSources: {
    summary: '4 个系统已接入，外部行情与政策情报由定时任务供数',
    items: [
      { name: '地产 ERP', short: '地产', code: 'RE', color: 'var(--primary-bg)', tc: 'var(--primary-strong)',
        vendor: '明源云 ERP', status: 'connected', sync: '07:30', cadence: '每小时', records: '24,316',
        adapter: 'RealEstateAdapter', desc: '项目、货值、签约回款、去化与付款申请',
        fields: ['地产销售回款', '项目去化率', '付款申请'] },
      { name: '矿区生产系统', short: '矿区', code: 'MIN', color: 'var(--purple-bg)', tc: 'var(--purple)',
        vendor: '矿区生产调度（自研）', status: 'connected', sync: '07:00', cadence: '每日', records: '8,742',
        adapter: 'MiningAdapter', desc: '产量、品位、剥采比、吨矿成本与安全天数',
        fields: ['镍矿产量', '吨矿完全成本', '安全生产天数'] },
      { name: '财务系统', short: '财务', code: 'FIN', color: 'var(--down-bg)', tc: 'var(--down)',
        vendor: '金蝶云星空', status: 'connected', sync: '07:30', cadence: '每 30 分钟', records: '15,208',
        adapter: 'FinanceAdapter', desc: '资金日报、融资台账、合并报表',
        fields: ['集团融资余额', '可用资金', '营业收入'] },
      { name: '商会会员档案', short: '商会', code: 'CC', color: 'var(--amber-bg)', tc: 'var(--amber)',
        vendor: 'Excel 名录（秘书处维护）', status: 'connected', sync: '12/12', cadence: '手动导入', records: '286',
        adapter: 'ChamberAdapter', desc: '会员企业、理事会、活动与合作意向（与集团数据隔离）',
        fields: ['会员企业', '产业分布', '活动日程'] },
      { name: '外部行情与政策', short: '情报', code: 'INT', color: 'var(--surface-2)', tc: 'var(--text-2)',
        vendor: 'WorkBuddy 定时任务联网检索', status: 'ready', sync: '—', cadence: '每日 07:30', records: '—',
        adapter: 'IntelAdapter（待实现）', desc: '镍矿参考价、印尼盾汇率、印尼矿业与投资政策（中 / 英 / 印尼语来源）',
        fields: ['镍矿参考价', 'IDR/CNY 汇率', '政策动态'] }
    ],
    mapping: [
      { field: '地产销售回款', from: '地产 ERP · 签约回款台账', adapter: 'fetch_metrics()' },
      { field: '项目去化率', from: '地产 ERP · 货值与已售面积', adapter: 'fetch_metrics()' },
      { field: '吨矿完全成本', from: '矿区生产 · 成本月报（油料 / 人工 / 运输 / 维修）', adapter: 'fetch_metrics()' },
      { field: '集团融资余额', from: '财务系统 · 融资台账', adapter: 'fetch_metrics()' },
      { field: '消息来源', from: '企微 / 微信只读读取 / 商会群', adapter: 'fetch_messages()' }
    ]
  },

  connectors: {
    summary: '5 个连接器已启用，所有对外动作统一走 L2 确认闸门；付款转账类动作一律不执行',
    items: [
      { name: '企业微信 · 智能机器人', short: '企微机器人', code: 'WB', color: 'var(--down-bg)', tc: 'var(--down)',
        status: 'active', phase: '阶段 1', official: true, scope: '集团内部单聊 / 内部群',
        auth: 'BotID + Secret（仅存后端）', transport: 'WebSocket 长连接，无需公网 IP',
        desc: '林董在手机企微里直接语音 / 文字问 WorkBuddy，回复仍走 L2 确认',
        abilities: ['语音转文字提问', '流式问答', '模板卡片确认'] },
      { name: '企业微信 · 自建应用', short: '企微应用', code: 'WA', color: 'var(--down-bg)', tc: 'var(--down)',
        status: 'active', phase: '阶段 1', official: true, scope: '董事长 + 秘书',
        auth: 'corpid + corpsecret（仅存后端）', transport: '回调 URL + Token / EncodingAESKey',
        desc: '每天 07:30 把晨报推到林董手机，待拍板事项以卡片按钮确认',
        abilities: ['晨报推送', '审批卡片', '日程待办'] },
      { name: 'WorkBuddy MCP Server', short: 'WorkBuddy', code: 'WB', color: 'var(--purple-bg)', tc: 'var(--purple)',
        status: 'active', phase: '已上线', official: true, scope: 'WorkBuddy 对话 / 定时任务',
        auth: '用户在平台侧授权', transport: 'MCP over stdio，调用后端 /api/*',
        desc: 'WorkBuddy 负责联网情报与文档生成，取私有数据、确认草稿走本工作台',
        abilities: ['经营指标查询', '晨报取数', '草稿确认'] },
      { name: '微信只读读取', short: '微信', code: 'WX', color: 'var(--primary-bg)', tc: 'var(--primary-strong)',
        status: 'active', phase: '已上线', official: false, scope: '本机登录的董事长微信',
        auth: '本机数据库密钥（仅存后端）', transport: '本地只读解密 + 增量读取（Windows）',
        desc: '商会群、合作方私聊经三道闸门过滤，只把高价值事项推给林董；只读不代发',
        abilities: ['只读读取', '噪声过滤', '主动研判'] },
      { name: '群机器人 Webhook', short: '群通知', code: 'WK', color: 'var(--amber-bg)', tc: 'var(--amber)',
        status: 'active', phase: '通知出口', official: true, scope: '董事长办公室群',
        auth: 'Webhook Key（仅存后端）', transport: '单向 HTTP POST',
        desc: '18:00 推送经营日报、待确认草稿数与当日审计摘要，仅通知不收发业务消息',
        abilities: ['经营日报', '待办提醒', '审计摘要'] }
    ],
    principles: [
      '凭证只存后端环境变量 / 加密字段，绝不进前端 config.js',
      'AI 不执行付款、转账、网银操作，不签署合同、不作对外承诺，只拟草稿提醒人工处理',
      '回复只能由确认草稿触发，连接器不允许绕过 L2 闸门直接发送',
      '集团资料与商会资料分库存放；三级机密资料不进云端模型'
    ]
  },

  messages: {
    stream: [
      { name: '黄建国（泗水项目总经理）', src: '企微', srcClass: 'src-wecom', time: '08:05', text: '林董，总包催第三期工程款 1,850 万，合同约定 12 月 20 日前付。财务说本月资金偏紧，是否先付一半？', source: '地产 ERP · 付款申请 PAY-2612-031' },
      { name: 'Budi Santoso（矿区运营经理）', src: '企微', srcClass: 'src-wecom', time: '08:40', text: 'Pak Lin, dokumen RKAB 2027 sudah siap. Mohon persetujuan Bapak sebelum tanggal 20.（译：林董，2027 年 RKAB 申报材料已备好，请在 20 日前批准。）', source: '企微 · 印尼语原文 + 中文译文' },
      { name: '周文华（商会秘书长）', src: '微信', srcClass: 'src-wechat', time: '09:30', text: '会长，福建企业考察团明天 11 点到。致辞稿和商会介绍 PPT 我先按去年的改，要不要加上今年镍产业链合作的内容？', source: '微信只读读取 · 商会私聊' },
      { name: '陈明（法律顾问）', src: '企微', srcClass: 'src-wecom', time: '10:12', text: '滨海住宅土地合作协议补充条款已审完，第 7 条违约责任对我方不利，建议谈判时要求修改。', source: '知识库 · 滨海住宅土地合作开发协议' },
      { name: '刘总（银行客户经理）', src: '微信', srcClass: 'src-wechat', time: '10:50', text: '林董，明年到期的 3 亿开发贷续贷，需要您这边月底前提供最新销售回款和去化数据。', source: '微信只读读取 · 银行私聊' }
    ]
  },

  efficiency: {
    manualMinutes: 15,
    botMinutes: 1,
    dailyQuestions: 15,
    note: '按查经营数据 + 拟对外回复 + 中印尼语往来翻译的同类任务估算，仅供参考'
  },

  assistant: {
    botName: '小鼎',
    botHeadSub: '已接入集团知识库、地产 / 矿区数据与商会档案',
    welcome: '林董您好，我是您的数字分身小鼎。集团经营、项目矿区、商会事务都可以直接问我，说话就行。涉及发消息、审批的事，我只拟草稿，您点确认才执行；付款转账我一律不碰，只提醒您走财务流程。',
    quickQs: ['镍矿区这个季度成本为什么上涨？','帮我回复商会秘书长考察团致辞的事','最近有什么风险？','帮我用印尼语回复 Budi'],
    permList: ['查询经营数据','检索集团 / 商会知识库','草拟对外回复','中 / 英 / 印尼语翻译','执行审批（需确认）','安排日程'],
    rules: [
      {
        match: ['致辞', '考察团', '秘书长'],
        answer: '已按您以往商会讲话的风格拟好回复。这条会发给商会秘书长，需要您确认后发送。致辞稿全文可以让 WorkBuddy 基于「2025 商会年会会长致辞」起草三语版本。',
        sources: ['董事长讲话与批示风格样本', '商会事务 · 2025 商会年会会长致辞', '会员企业名录与产业分布'],
        draft: {
          text: '文华你好，致辞稿按去年框架改，补充两点：一是今年会员企业在镍产业链上下游的合作进展，二是欢迎福建企业来苏拉威西实地考察。PPT 加一页会员企业分布图。明早 9 点前发我过目。',
          target: '周文华（商会秘书长）',
          source: '董事长讲话风格样本',
          streamIdx: 2
        }
      },
      {
        match: ['工程款'],
        answer: '泗水综合体三期工程款 1,850 万，合同约定 12 月 20 日前支付。目前集团可用资金约 1.12 亿，本月另有 0.8 亿贷款到期归还。建议先付 50%（925 万），剩余部分与总包约定月底结清。注意：付款必须走财务审批流程，我只帮您拟回复，不会也不能直接付款。',
        sources: ['地产 ERP · 付款申请 PAY-2612-031', '财务系统 · 资金日报', '集团投资与付款审批权限表'],
        draft: {
          text: '建国，三期工程款先付 50%（925 万），剩余部分月底前结清。你跟总包当面沟通，拿到书面确认后报财务走审批。',
          target: '黄建国（泗水项目总经理）',
          source: '董事长讲话风格样本',
          streamIdx: 0
        }
      },
      {
        match: ['Budi', '印尼语回复'],
        answer: 'Budi 的消息是印尼语，意思是：2027 年 RKAB 申报材料已备好，请在 20 日前批准。我按您对外函件的口径拟了印尼语回复，附中文对照，确认后发送。',
        sources: ['企微 · Budi Santoso 原文', '英文 / 印尼语对外函件样本'],
        draft: {
          text: 'Pak Budi, terima kasih. Saya akan memeriksa dokumen RKAB 2027 dan memberikan persetujuan sebelum tanggal 18. Mohon kirimkan ringkasan target produksi dan anggaran terlebih dahulu.\n（中文对照：Budi 你好，谢谢。我会审阅 2027 年 RKAB 材料，18 日前批复。请先发我生产目标与预算摘要。）',
          target: 'Budi Santoso（矿区运营经理）',
          source: '英文 / 印尼语对外函件样本',
          streamIdx: 1
        }
      },
      {
        match: ['吨矿', '镍矿区', '矿区成本'],
        answer: '苏拉威西镍矿区本季度吨矿完全成本 $24.8，环比上升 7.5%。拆开看：① 柴油价格上涨，贡献约 4.1 个百分点；② 新采区驳船运距增加，贡献约 2.2 个百分点；③ 人工与设备维修基本持平。建议评估新采区就近堆场方案，预计可降低约 $1.2/吨运输成本。需要我把测算明细整理成表格吗？',
        sources: ['矿区生产系统 · 11 月成本月报', '知识库 · 苏拉威西镍矿区月度生产报表']
      },
      {
        match: ['风险', '预警'],
        answer: '当前有 3 条风险需要关注：① 泗水综合体去化 58%，低于年度目标，会影响明年 3 亿开发贷续贷；② 2027 年 RKAB 申报 12/31 截止，材料待您审批，逾期影响明年开采量；③ 柴油与驳船运费上涨，吨矿成本环比上升 7.5%。建议先批 RKAB，再约银行沟通续贷材料。',
        sources: ['地产 ERP · 项目去化表', '企微 · 矿区运营经理', '矿区生产系统 · 成本月报']
      },
      {
        match: ['去化', '续贷', '开发贷'],
        answer: '在售 3 个项目整体去化 68%：滨海住宅 74%、国内存量 66%、泗水综合体 58%。银行续贷要求月底前提供回款与去化数据，建议秘书从地产 ERP 导出 11 月台账，我来整理成续贷说明，突出滨海住宅封顶节点和回款节奏。',
        sources: ['地产 ERP · 货值与去化台账', '微信 · 银行客户经理']
      }
    ],
    fallback: {
      answer: '这个问题我需要先确认数据来源。目前可以帮您分析：地产回款与去化、矿区产量与成本、集团资金与融资、风险预警、商会事务，以及知识库里的制度、可研和会议资料。外部行情和印尼政策动态由每日 07:30 晨报汇总。您可以换个问法试试。',
      sources: ['本地知识库 · 已索引文档']
    }
  }
};
