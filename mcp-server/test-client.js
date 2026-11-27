/**
 * MCP Server 验证脚本（通过 stdio 模拟 WorkBuddy 调用）
 * 运行：node test-client.js
 */
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const path = require('path');

async function main() {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [path.join(__dirname, 'server.js')]
  });
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(transport);

  const tools = await client.listTools();
  console.log('=== 可用工具 ===');
  tools.tools.forEach(t => console.log(' -', t.name));

  async function call(name, args = {}) {
    const r = await client.callTool({ name, arguments: args });
    console.log(`\n=== ${name} ===`);
    console.log(r.content[0].text);
  }

  await call('get_dashboard_metrics');
  await call('ask_assistant', { question: '华东上季度毛利率怎么样？' });
  await call('ask_assistant', { question: '帮我回复华信集团的续约' });
  await call('list_pending_drafts');

  // 取草稿 id 并确认
  const fs = require('fs');
  const state = JSON.parse(fs.readFileSync(path.join(__dirname, 'state.json'), 'utf8'));
  if (state.drafts.length) {
    await call('confirm_draft', { draftId: state.drafts[0].id });
  }
  await call('get_audit_log');

  await client.close();
}
main().catch(e => { console.error(e); process.exit(1); });
