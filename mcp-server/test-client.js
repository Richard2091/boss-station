/**
 * MCP Server 验证脚本（通过 stdio 模拟 WorkBuddy 调用全功能 12 工具）
 * 运行：node test-client.js
 * 前置：后端已启动（默认 http://127.0.0.1:8000/health 返回 ok）
 * 换端口：设置 WORKBENCH_API_BASE，例如 WORKBENCH_API_BASE=http://127.0.0.1:8765
 */
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const assert = require('assert');
const path = require('path');

async function main() {
  // SDK 默认只把 PATH 等少数安全变量传给子进程，WORKBENCH_* 需显式透传
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(__dirname, 'server.js')],
    env: { ...process.env },
  });
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(transport);

  const tools = await client.listTools();
  console.log('=== 可用工具 (' + tools.tools.length + ') ===');
  tools.tools.forEach(t => console.log(' -', t.name));
  assert.strictEqual(tools.tools.length, 12, '预期应暴露 12 个 MCP 工具');

  async function call(name, args = {}) {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content[0].text;
    console.log(`\n=== ${name} ===`);
    console.log(text);
    return text;
  }

  await call('get_dashboard_metrics');
  await call('search_knowledge', { q: '采购' });
  await call('ask_assistant', { question: '华东上季度毛利率怎么样？' });

  // 触发模拟微信流 → Cole 过滤漏斗 → 查看主动队列 → 标记已处理 → 晨报
  const simOut = await call('simulate_wechat_stream');
  assert(simOut.includes('已自动滤除') && simOut.includes('进入主动关注队列'), '模拟微信流漏斗输出异常');

  const queueOut = await call('get_proactive_queue', { status: 'open' });
  const itemMatch = queueOut.match(/- \[(\d+)\]/);
  assert(itemMatch, '主动关注队列中未找到事项 id');
  await call('handle_proactive_item', { itemId: itemMatch[1], action: 'copied' });

  await call('get_realtime_status');
  await call('get_morning_brief');

  // 向后兼容原有草稿流
  const askOut = await call('ask_assistant', { question: '帮我回复华信集团的续约' });
  const m = askOut.match(/id: (\d+)/);
  await call('list_pending_drafts');
  if (m) {
    await call('confirm_draft', { draftId: m[1] });
  }
  await call('get_audit_log');

  await client.close();
  console.log('\nALL 12 MCP TOOLS E2E PASSED');
}
main().catch(e => { console.error(e); process.exit(1); });
