/**
 * 老板智能工作台 MCP Server（演示版）
 *
 * 让老板在 WorkBuddy 对话里直接调用工作台能力：
 *   - get_dashboard_metrics   查经营指标
 *   - ask_assistant           问数字分身
 *   - list_pending_drafts     列待确认草稿
 *   - confirm_draft           确认发送（L2 闸门）
 *   - get_audit_log           查审计记录
 *
 * 传输方式：stdio（WorkBuddy 拉起本进程，通过标准输入输出通信）
 */

const path = require('path');
const fs = require('fs');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const {
  CallToolRequestSchema,
  ListToolsRequestSchema
} = require('@modelcontextprotocol/sdk/types.js');

/* ---------- 加载工作台配置（与网页端共用 config.js） ---------- */
const CONFIG_PATH = path.resolve(__dirname, '..', 'config.js');
global.window = {};                       // config.js 用 window.CONFIG，Node 下造一个
delete require.cache[require.resolve(CONFIG_PATH)];
require(CONFIG_PATH);
const C = global.window.CONFIG;

/* ---------- 轻量状态存储（演示版用 JSON 文件，落地时换数据库） ---------- */
const STATE_PATH = path.join(__dirname, 'state.json');
function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  } catch {
    return { drafts: [], audit: [], replies: {} };
  }
}
function saveState(state) {
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), 'utf8');
}
let state = loadState();

function now() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/* ---------- 分身回答逻辑（与 app.js 的 getResponse 保持一致） ---------- */
function getResponse(q) {
  for (const rule of C.assistant.rules) {
    if ((rule.match || []).some(k => q.includes(k))) {
      const resp = { answer: rule.answer, sources: rule.sources };
      if (rule.draft) {
        const id = 'd' + Date.now();
        const draft = { id, ...rule.draft, createdAt: now() };
        state.drafts.push(draft);
        saveState(state);
        resp.draft = draft;
      }
      return resp;
    }
  }
  const fb = C.assistant.fallback;
  return { answer: fb.answer, sources: fb.sources };
}

/* ---------- MCP Server ---------- */
const server = new Server(
  { name: 'boss-workbench', version: '0.1.0' },
  { capabilities: { tools: {} } }
);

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

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    if (name === 'get_dashboard_metrics') {
      const lines = C.metrics.kpis.map(k =>
        `- ${k.label}: ${k.value}（${k.change}，${k.foot}）`
      );
      const regions = C.metrics.regions.map(r =>
        `${r.name} ${r.value}%`
      ).join('、');
      return txt([
        `【${C.brand.company} · 经营指标】`,
        ...lines,
        '',
        `大区达成率：${regions}`,
        `数据更新时间：${C.brand.syncTime}`
      ].join('\n'));
    }

    if (name === 'ask_assistant') {
      const q = (args && args.question) || '';
      if (!q) return txt('请提供问题内容。');
      const resp = getResponse(q);
      let out = [`【数字分身 · ${C.assistant.botName}】`, resp.answer];
      if (resp.sources && resp.sources.length) {
        out.push('', '检索来源：' + resp.sources.join('、'));
      }
      if (resp.draft) {
        out.push('', '◆ 已生成待确认草稿（id: ' + resp.draft.id + '）');
        out.push('  内容：' + resp.draft.text);
        out.push('  对象：' + resp.draft.target);
        out.push('  请用 confirm_draft 工具确认后才会发送。');
      }
      return txt(out.join('\n'));
    }

    if (name === 'list_pending_drafts') {
      state = loadState();
      if (!state.drafts.length) return txt('当前没有待确认的草稿。');
      const lines = state.drafts.map(d =>
        `- [${d.id}] 发送给：${d.target}\n  内容：${d.text}\n  生成时间：${d.createdAt || '—'}`
      );
      return txt(['【待确认草稿】', ...lines].join('\n'));
    }

    if (name === 'confirm_draft') {
      const draftId = args && args.draftId;
      state = loadState();
      const idx = state.drafts.findIndex(d => d.id === draftId);
      if (idx < 0) return txt(`未找到草稿 ${draftId}，请先用 list_pending_drafts 查看待确认列表。`);
      const d = state.drafts[idx];
      state.drafts.splice(idx, 1);
      state.replies[d.streamIdx || 0] = d.text;
      state.audit.unshift({ action: '发送消息', detail: `收件人：${d.target}`, time: now() });
      saveState(state);
      return txt(`已确认发送草稿 [${draftId}]。\n收件人：${d.target}\n该操作已写入审计日志。`);
    }

    if (name === 'get_audit_log') {
      state = loadState();
      if (!state.audit.length) return txt('暂无操作记录。');
      const lines = state.audit.map(a =>
        `- ${a.time}　${a.action} · ${a.detail}（经老板确认后执行）`
      );
      return txt(['【审计留痕】', ...lines].join('\n'));
    }

    return txt(`未知工具：${name}`);
  } catch (err) {
    return txt(`执行出错：${err.message}`);
  }
});

function txt(text) {
  return { content: [{ type: 'text', text }] };
}

/* ---------- 启动 ---------- */
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
main().catch(err => {
  console.error('MCP Server 启动失败:', err);
  process.exit(1);
});
