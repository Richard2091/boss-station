/**
 * 老板智能工作台 MCP Server（WorkBuddy 主入口 · 全功能 12 工具）
 *
 * 让老板直接在 WorkBuddy 对话里完成工作台全部核心能力：
 *   1. get_dashboard_metrics     查经营指标与大区达成率
 *   2. get_morning_brief         看 AI 今日晨报（经营 + 微信高价值事项）
 *   3. ask_assistant             向数字分身提问
 *   4. search_knowledge          检索知识库文档
 *   5. get_proactive_queue       查看 Cole 筛出的高价值主动关注队列（附判断与可复制回复）
 *   6. handle_proactive_item     处理主动关注事项（复制/已处理/忽略/延后）
 *   7. get_realtime_status       查看微信实时读取状态与过滤漏斗统计
 *   8. configure_proactive_policy 配置 Cole 主动过滤策略（mode/关键词/冷却）
 *   9. simulate_wechat_stream    触发演示实时微信流（展示闲聊滤除 + 主动研判）
 *  10. list_pending_drafts       列待确认草稿
 *  11. confirm_draft             确认发送草稿（L2 闸门）
 *  12. get_audit_log             查全量审计留痕
 */

const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const {
  CallToolRequestSchema,
  ListToolsRequestSchema
} = require('@modelcontextprotocol/sdk/types.js');
const api = require('./api-client');

const TOOLS = [
  {
    name: 'get_dashboard_metrics',
    description: '获取老板工作台的经营指标：KPI 列表、趋势图数据、各大区目标达成率。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'get_morning_brief',
    description: '获取 AI 今日晨报：融合经营关键指标、薄弱区域与微信实时筛出的高价值主动事项。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'ask_assistant',
    description: '向数字分身提问。分身检索知识库与业务数据后回答并标注来源。参数 question 为老板问题原文。',
    inputSchema: {
      type: 'object',
      properties: { question: { type: 'string', description: '老板的问题' } },
      required: ['question']
    }
  },
  {
    name: 'search_knowledge',
    description: '检索企业本地知识库（制度合同、会议纪要、历史决策、措辞样本）。',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: '检索关键词（可选）' },
        category: { type: 'string', description: '分类筛选（可选）' }
      }
    }
  },
  {
    name: 'get_proactive_queue',
    description: '获取 Cole 主动关注队列：只列出已过滤闲聊噪声后的高价值微信/企微事项，附判断理由与可复制回复建议。',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'open（默认，仅待处理）或 all' }
      }
    }
  },
  {
    name: 'handle_proactive_item',
    description: '处理一条主动关注事项（如标记已复制自己发、已处理、忽略或延后），写入审计日志。',
    inputSchema: {
      type: 'object',
      properties: {
        itemId: { type: 'string', description: '主动事项 id' },
        action: { type: 'string', description: 'copied | handled | dismissed | snoozed' },
        editedReply: { type: 'string', description: '可选，老板微调后的回复建议文本' }
      },
      required: ['itemId', 'action']
    }
  },
  {
    name: 'get_realtime_status',
    description: '查看微信 4.x 实时读取监听状态、Cole 过滤漏斗统计（扫描/滤除/归档/主动关注）及当前策略配置。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'configure_proactive_policy',
    description: '更新 Cole 主动过滤策略：mode（off/observe/assist）、冷却分钟数或关注关键词。',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', description: 'off | observe | assist' },
        cooldown_minutes: { type: 'number', description: '同会话冷却分钟数' },
        focus_keywords: { type: 'array', items: { type: 'string' }, description: '高价值关注词列表' },
        whitelist: { type: 'array', items: { type: 'string' }, description: '监听白名单联系人/群' }
      }
    }
  },
  {
    name: 'simulate_wechat_stream',
    description: '注入一批演示实时微信消息（含闲聊广告、常规同步、风险与合同），立即验证过滤漏斗与主动研判结果。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'list_pending_drafts',
    description: '列出所有待确认的回复草稿（L2 确认闭环）。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'confirm_draft',
    description: '确认一条草稿（L2 确认闸门），写入审计日志。',
    inputSchema: {
      type: 'object',
      properties: { draftId: { type: 'string', description: '草稿 id' } },
      required: ['draftId']
    }
  },
  {
    name: 'get_audit_log',
    description: '查看全量操作审计记录。',
    inputSchema: { type: 'object', properties: {} }
  }
];

const server = new Server(
  { name: 'boss-workbench', version: '0.4.0' },
  { capabilities: { tools: {} } }
);
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  try {
    if (name === 'get_dashboard_metrics') {
      const [m, brand] = await Promise.all([api.get('/api/metrics'), api.get('/api/brand')]);
      const lines = m.kpis.map(k => `- ${k.label}: ${k.value}（${k.change}，${k.foot}）`);
      const regions = (m.regions || []).map(r => `${r.name} ${r.value}%`).join('、');
      return txt([`【${brand.company} · 经营指标】`, ...lines, '', `大区达成率：${regions || '—'}`].join('\n'));
    }

    if (name === 'get_morning_brief') {
      const b = await api.get('/api/brief');
      const kpis = (b.top_kpis || []).map(k => `- ${k.label}: ${k.value}（${k.change}）`);
      const items = (b.open_proactive_items || []).map(
        it => `- [${it.id}][${it.priority}] ${it.sender}：${it.judgment}\n  建议回复：${it.suggested_reply}`
      );
      const f = b.funnel || {};
      return txt([
        `【${b.company} · 今日晨报（${b.date || '今日'}）】`,
        ...kpis,
        b.weak_region ? `薄弱区域：${b.weak_region.name}（${b.weak_region.value}%）` : '',
        '',
        `微信实时过滤漏斗：共扫描 ${f.total_seen || 0} 条，滤除噪声 ${f.ignored_count || 0} 条，归档 ${f.archived_count || 0} 条，主动提醒 ${f.proactive_count || 0} 条`,
        '',
        items.length ? '需要您亲自拍板/回复的高价值事项：' : '当前暂无待拍板的高价值微信事项。',
        ...items
      ].filter(Boolean).join('\n'));
    }

    if (name === 'ask_assistant') {
      const q = (args && args.question) || '';
      if (!q) return txt('请提供问题内容。');
      const [resp, brand] = await Promise.all([
        api.post('/api/chat', { question: q }),
        api.get('/api/brand'),
      ]);
      const out = [`【数字分身 · ${brand.botName}】`, resp.answer];
      if (resp.sources && resp.sources.length) out.push('', '检索来源：' + resp.sources.join('、'));
      if (resp.draft) {
        out.push('', '◆ 已生成待确认草稿（id: ' + resp.draft.id + '）');
        out.push('  内容：' + resp.draft.text);
        out.push('  对象：' + resp.draft.target);
        out.push('  请用 confirm_draft 工具确认或修改后使用。');
      }
      return txt(out.join('\n'));
    }

    if (name === 'search_knowledge') {
      const params = new URLSearchParams();
      if (args && args.q) params.set('q', args.q);
      if (args && args.category) params.set('category', args.category);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const docs = await api.get(`/api/knowledge${qs}`);
      if (!docs.length) return txt('未检索到匹配的本地知识库文档。');
      const lines = docs.map(d => `- 《${d.title}》（${d.category} · ${d.meta || ''}）：${d.content || ''}`);
      return txt([`【本地知识库（共 ${docs.length} 篇）】`, ...lines].join('\n'));
    }

    if (name === 'get_proactive_queue') {
      const st = (args && args.status) || 'open';
      const items = await api.get(`/api/realtime/proactive?status=${encodeURIComponent(st)}`);
      if (!items.length) return txt('当前没有需要您亲自处理的微信高价值事项（无关闲聊已自动滤除）。');
      const lines = items.map(it => [
        `- [${it.id}][${it.priority.toUpperCase()}][${it.status}] ${it.sender}（${it.channel}）`,
        `  原消息：${it.content}`,
        `  判断依据：${it.reason}`,
        `  小柯研判：${it.judgment}`,
        `  回复建议（可复制自发）：${it.suggested_reply}`,
      ].join('\n'));
      return txt([`【Cole 主动关注队列 · ${items.length} 条】`, ...lines].join('\n\n'));
    }

    if (name === 'handle_proactive_item') {
      const itemId = args && args.itemId;
      const action = args && args.action;
      if (!itemId || !action) return txt('请提供 itemId 和 action（copied/handled/dismissed/snoozed）。');
      const res = await api.post(`/api/realtime/proactive/${itemId}/action`, {
        action,
        edited_reply: args.editedReply,
      });
      return txt(`已处理主动事项 [${itemId}]（状态：${res.item.status}），已记录审计。`);
    }

    if (name === 'get_realtime_status') {
      const st = await api.get('/api/realtime/status');
      const m = st.monitor || {};
      const f = st.funnel || {};
      const p = st.policy || {};
      return txt([
        '【微信实时读取与 Cole 过滤状态】',
        `监听状态：${m.running ? `运行中（${m.mode}）` : '待命（未绑定本地微信目录，可调 simulate_wechat_stream 演示）'}`,
        `主动模式：${p.mode} · 冷却窗口：${p.cooldown_minutes} 分钟 · 安静时段：${p.quiet_hours}`,
        `过滤漏斗：总扫描 ${f.total_seen} 条 → 滤除闲聊/噪声 ${f.ignored_count} 条 → 静默归档 ${f.archived_count} 条 → 主动关注 ${f.proactive_count} 条（待处理 ${f.open_proactive_count} 条）`,
        `监听白名单：${(p.whitelist && p.whitelist.length) ? p.whitelist.join('、') : '全部（按高价值规则过滤）'}`,
      ].join('\n'));
    }

    if (name === 'configure_proactive_policy') {
      const payload = {};
      if (args && args.mode !== undefined) payload.mode = args.mode;
      if (args && args.cooldown_minutes !== undefined) payload.cooldown_minutes = args.cooldown_minutes;
      if (args && args.focus_keywords !== undefined) payload.focus_keywords = args.focus_keywords;
      if (args && args.whitelist !== undefined) payload.whitelist = args.whitelist;
      const p = await api.put('/api/realtime/policy', payload);
      return txt(`策略已更新：mode=${p.mode}，冷却=${p.cooldown_minutes}分钟，关注词=${(p.focus_keywords || []).length} 个。`);
    }

    if (name === 'simulate_wechat_stream') {
      const res = await api.post('/api/realtime/simulate', {});
      const b = res.batch || {};
      const items = (b.items || []).map(it =>
        `  • [${it.id}] ${it.sender}：${it.judgment}\n    建议回复：${it.suggested_reply}`
      );
      return txt([
        '【已模拟实时微信消息流并经过 Cole 三道闸门】',
        `本批扫描 ${b.seen} 条：已自动滤除闲聊/广告 ${b.ignored} 条，静默归档 ${b.archived} 条，进入主动关注队列 ${b.proactive} 条：`,
        ...items,
      ].join('\n'));
    }

    if (name === 'list_pending_drafts') {
      const drafts = await api.get('/api/drafts');
      if (!drafts.length) return txt('当前没有待确认的草稿。');
      const lines = drafts.map(d =>
        `- [${d.id}] 发送给：${d.target}\n  内容：${d.text}\n  生成时间：${fmtTime(d.created_at)}`
      );
      return txt(['【待确认草稿】', ...lines].join('\n'));
    }

    if (name === 'confirm_draft') {
      const draftId = args && args.draftId;
      if (!draftId) return txt('请提供草稿 id。');
      const result = await api.post(`/api/drafts/${draftId}/confirm`);
      return txt(`已确认草稿 [${draftId}]。\n${result.message}`);
    }

    if (name === 'get_audit_log') {
      const logs = await api.get('/api/audit');
      if (!logs.length) return txt('暂无操作记录。');
      const lines = logs.slice(0, 20).map(a =>
        `- ${fmtTime(a.created_at)}　${a.action} · ${a.detail || ''}`
      );
      return txt(['【审计留痕】', ...lines].join('\n'));
    }

    return txt(`未知工具：${name}`);
  } catch (err) {
    return txt(`执行出错：${err.message}\n请确认后端服务已启动（http://127.0.0.1:8000/health）。`);
  }
});

function txt(text) {
  return { content: [{ type: 'text', text }] };
}

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
main().catch(err => {
  console.error('MCP Server 启动失败:', err);
  process.exit(1);
});
