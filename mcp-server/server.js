/**
 * 老板智能工作台 MCP Server（真实态）
 *
 * 让老板在 WorkBuddy 对话里直接调用工作台能力：
 *   - get_dashboard_metrics   查经营指标
 *   - ask_assistant           问数字分身
 *   - list_pending_drafts     列待确认草稿
 *   - confirm_draft           确认发送（L2 闸门）
 *   - get_audit_log           查审计记录
 *
 * 传输方式：stdio（WorkBuddy 拉起本进程，通过标准输入输出通信）
 * 数据来源：HTTP 调用 backend API（与网页端共享同一数据源和审计）
 * 启动前：确保后端已启动（uvicorn app.main:app --port 8000）
 */

const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const {
  CallToolRequestSchema,
  ListToolsRequestSchema
} = require('@modelcontextprotocol/sdk/types.js');
const api = require('./api-client');

/* ---------- 工具定义（签名与演示态完全一致） ---------- */
const TOOLS = [
  {
    name: 'get_dashboard_metrics',
    description: '获取老板工作台的经营指标：KPI 列表、趋势图数据、各大区目标达成率。用于回答"当前经营情况怎么样""营收多少"等问题。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'ask_assistant',
    description: '向数字分身提问。分身会检索知识库与业务数据后回答，并标注来源；涉及对外动作时会生成一条待确认草稿。参数 question 为老板的问题原文。',
    inputSchema: {
      type: 'object',
      properties: { question: { type: 'string', description: '老板的问题' } },
      required: ['question']
    }
  },
  {
    name: 'list_pending_drafts',
    description: '列出所有待确认的回复草稿（L2 确认闭环中的草稿）。用于回答"有哪些待确认""有什么要我处理的"。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'confirm_draft',
    description: '确认发送一条草稿。这是 L2 确认闸门：只有调用此工具后动作才执行，并写入审计日志。参数 draftId 来自 list_pending_drafts 或 ask_assistant 返回的草稿 id。',
    inputSchema: {
      type: 'object',
      properties: { draftId: { type: 'string', description: '草稿 id' } },
      required: ['draftId']
    }
  },
  {
    name: 'get_audit_log',
    description: '查看操作审计记录：谁、何时、对什么对象执行了什么动作。用于回答"最近做了哪些操作""审计记录"。',
    inputSchema: { type: 'object', properties: {} }
  }
];

const server = new Server(
  { name: 'boss-workbench', version: '0.3.0' },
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
      return txt([
        `【${brand.company} · 经营指标】`,
        ...lines,
        '',
        `大区达成率：${regions || '—'}`,
        `数据更新时间：今日`
      ].join('\n'));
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
        out.push('  请用 confirm_draft 工具确认后才会发送。');
      }
      return txt(out.join('\n'));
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
      return txt(`已确认发送草稿 [${draftId}]。\n${result.message}`);
    }

    if (name === 'get_audit_log') {
      const logs = await api.get('/api/audit');
      if (!logs.length) return txt('暂无操作记录。');
      const lines = logs.map(a =>
        `- ${fmtTime(a.created_at)}　${a.action} · ${a.detail || ''}（经老板确认后执行）`
      );
      return txt(['【审计留痕】', ...lines].join('\n'));
    }

    return txt(`未知工具：${name}`);
  } catch (err) {
    // 后端不可达时给出明确提示，而不是静默失败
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
