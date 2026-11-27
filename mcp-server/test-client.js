/**
 * MCP Server 验证脚本（通过 stdio 模拟 WorkBuddy 调用）
 * 运行：node test-client.js
 * 前置：后端已启动（http://127.0.0.1:8000/health 返回 ok）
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
    const text = r.content[0].text;
    console.log(`\n=== ${name} ===`);
    console.log(text);
    return text;
  }

  await call('get_dashboard_metrics');
  await call('ask_assistant', { question: '华东上季度毛利率怎么样？' });

  // 生成草稿，从返回文本里解析 id（不再依赖 state.json）
  const askOut = await call('ask_assistant', { question: '帮我回复华信集团的续约' });
  const m = askOut.match(/id: (\d+)/);
  await call('list_pending_drafts');

  if (m) {
    await call('confirm_draft', { draftId: m[1] });
  } else {
    console.log('\n[WARN] 未能从 ask_assistant 返回中解析草稿 id，跳过确认');
  }
  await call('get_audit_log');

  await client.close();
}
main().catch(e => { console.error(e); process.exit(1); });
