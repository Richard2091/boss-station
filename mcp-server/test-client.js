/**
 * MCP Server 验证脚本（通过 stdio 模拟 WorkBuddy 调用全部工具）
 * 运行：node test-client.js
 * 前置：后端已启动（默认 http://127.0.0.1:8000/health 返回 ok）
 * 换端口：设置 WORKBENCH_API_BASE，例如 WORKBENCH_API_BASE=http://127.0.0.1:8765
 */
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const assert = require('assert');
const path = require('path');

const EXPECTED_TOOLS = 16;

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
  assert.strictEqual(tools.tools.length, EXPECTED_TOOLS, `预期应暴露 ${EXPECTED_TOOLS} 个 MCP 工具`);

  async function call(name, args = {}) {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content[0].text;
    console.log(`\n=== ${name} ===`);
    console.log(text);
    return text;
  }

  await call('get_dashboard_metrics');
  await call('search_knowledge', { q: '采购' });
  // 三级机密正文不出本机（董事长模板有 3 篇；其他模板没有三级文档，此项自然通过）
  const allDocs = await call('search_knowledge', {});
  for (const line of allDocs.split('\n').filter(l => l.includes('三级'))) {
    assert(line.includes('不发给 AI'), `三级机密正文被发给了 AI：${line.slice(0, 60)}`);
  }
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

  // 专家写稿 → 进队列（不发送）→ 老板说「不发」→ 放弃
  const createOut = await call('create_draft', {
    text: '周秘书长您好，考察团致辞稿我已看过，按此稿准备即可。',
    target: '周文华（商会秘书长）',
    source: 'MCP 测试 · 专家写稿',
  });
  const cm = createOut.match(/草稿 id: (\d+)/);
  assert(cm && createOut.includes('尚未发送'), 'create_draft 未返回草稿 id 或未声明未发送');
  const pendingOut = await call('list_pending_drafts');
  assert(pendingOut.includes(`[${cm[1]}]`), '新建草稿未出现在待确认队列');
  const rejectOut = await call('reject_draft', { draftId: cm[1] });
  assert(rejectOut.includes('已放弃'), 'reject_draft 输出异常');
  const afterOut = await call('list_pending_drafts');
  assert(!afterOut.includes(`[${cm[1]}]`), '放弃后草稿仍在待确认队列');

  const auditOut = await call('get_audit_log');
  assert(auditOut.includes('生成草稿') && auditOut.includes('放弃草稿'), '审计日志缺少生成/放弃记录');

  // 微信 hook：试跑 → 新增 → 列表 → 不能加本机命令 → 删除（读取需要绑定微信目录，见 test_api.py）
  const listOut = await call('wechat_hooks', { action: 'list' });
  assert(listOut.includes('微信 hook'), 'wechat_hooks list 输出异常');
  const upOut = await call('wechat_hooks', { action: 'upsert', hook: {
    id: 'mcp-test', name: '提到尾款就进主动关注', match: { keywords: ['尾款'] },
    actions: [{ type: 'proactive', priority: 'high' }] } });
  assert(upOut.includes('已保存'), 'wechat_hooks upsert 失败');
  const testOut = await call('wechat_hooks', { action: 'test', text: '华信尾款周五到' });
  assert(testOut.includes('mcp-test'), 'wechat_hooks test 未命中');
  const evilOut = await call('wechat_hooks', { action: 'upsert', hook: {
    id: 'evil', actions: [{ type: 'command', run: 'calc.exe' }] } });
  assert(evilOut.includes('执行出错') && evilOut.includes('400'), 'Agent 不应能添加本机命令 hook');
  const delOut = await call('wechat_hooks', { action: 'delete', id: 'mcp-test' });
  assert(delOut.includes('已删除'), 'wechat_hooks delete 失败');
  const wxOut = await call('wechat_messages', { mode: 'chats' });
  assert(wxOut.includes('409') || wxOut.includes('微信最近会话'), 'wechat_messages 输出异常');

  await client.close();
  console.log(`\nALL ${EXPECTED_TOOLS} MCP TOOLS E2E PASSED`);
}
main().catch(e => { console.error(e); process.exit(1); });
