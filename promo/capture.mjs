/**
 * 采集真实产品演示片段：node promo/capture.mjs [镜次名...]
 *
 * 每个镜次 = 在真实前端（浅色标准主题、仅演示配置数据）上按虚拟时间线脚本化操作，
 * 逐帧截图编码为 promo/clips/<镜次>.webm（2880×1620，VP9），
 * 交互落点写入 promo/clips/marks.json（1920×1080 布局坐标，供片子画光标与高亮）。
 * 另截取若干元素级抠图 promo/clips/cut_*.png 供片尾"合影"使用。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pw, openApp, Take, ROOT } from './capture-lib.mjs';

const OUT = join(ROOT, 'promo', 'clips');
mkdirSync(OUT, { recursive: true });
const FPS = 30;

const nav = v => `.nav-item[data-view="${v}"]`;
const TAKES = {
  /* 驾驶舱：重播 KPI 滚动、图表生长、数据中枢 */
  async dash(tk, page) {
    await tk.hold(0.3);
    await page.evaluate(() => { renderKPIs(); renderChart(); renderProgress(); window.FX && FX.renderHero(); });
    await tk.mark('hero', '#heroCard');
    await tk.mark('brief', '#morningBriefCard');
    await tk.mark('kpis', '#kpiGrid');
    await tk.hold(6.3);
    await page.evaluate(() => renderKPIs());   // 相机推到 KPI 行时重播数字滚动
    await tk.hold(5.4);
  },
  /* 数字分身：真人速度输入 → 编排四步 → 逐字回答 → 来源溯源 */
  async ask(tk, page) {
    await page.click(nav('assistant')); await tk.hold(0.8);
    await tk.mark('input', '#chatInput');
    await tk.type('#chatInput', '华东上季度毛利率怎么样？', 7);
    await tk.hold(0.5);
    await tk.click('#sendBtn', 'send');
    await tk.hold(8.6);
    const src = page.locator('.source-item.clickable').last();
    if (await src.count()) { await tk.click('.source-item.clickable >> nth=-1', 'source'); await tk.hold(4.0); }
    else { await tk.mark('sources', '.source-box >> nth=-1'); await tk.hold(2.5); }
  },
  /* L2 闭环：生成草稿 → 确认发送 → 消息流 + 审计连锁响应 */
  async draft(tk, page) {
    await page.click(nav('assistant')); await tk.hold(0.8);
    await tk.click('#quickQs button:has-text("华信")', 'quick');
    await tk.hold(7.0);
    await tk.mark('draftCard', '#chatBody .draft-card >> nth=-1');
    await tk.hold(1.2);
    await tk.click('#chatBody .draft-card >> nth=-1 >> .btn-primary', 'confirm');
    await tk.hold(1.8);
    await tk.click(nav('messages'), 'navMessages'); await tk.hold(3.0);
    await tk.click(nav('audit'), 'navAudit'); await tk.hold(3.2);
  },
  /* 消息中心：模拟实时微信流 → Cole 三道过滤 → 主动关注 + 建议回复 */
  async cole(tk, page) {
    await page.click(nav('messages')); await tk.hold(0.8);
    await tk.mark('realtime', '#realtimeBar');
    await tk.click('#rtSimBtn', 'simulate');
    await tk.hold(2.0);
    await tk.mark('proactive', '#proactiveList');
    await tk.mark('pcard', '.proactive-card >> nth=0');
    await tk.hold(6.5);
  },
  /* WorkBuddy 联动：WorkBuddy 经 MCP confirm_draft 确认 → 网页消息流与审计实时同步 */
  async wbsync(tk, page) {
    const pre = async ms => { await page.clock.runFor(ms); await page.evaluate(dt => window.__stepAnims(dt), ms); };
    await page.click(nav('assistant'));                       // 预备（不录制）：先生成华信续约草稿
    await page.evaluate(() => quickAsk(DATA.quickQs[1])); await pre(7000);
    await page.click(nav('messages')); await pre(800);
    await tk.mark('pending', '#pendingDrafts');
    await tk.hold(1.5);
    await page.evaluate(() => confirmDraft(state.drafts[0].id));  // 与 MCP confirm_draft 同一动作
    await tk.mark('stream', '#streamBody .stream-item.flash');
    await tk.hold(3.0);
    await tk.click(nav('audit'), 'navAudit');
    await tk.hold(3.6);
  },
  /* 命令面板：Ctrl K → 输入 → 回车直达知识库 → 检索 */
  async cmdk(tk, page) {
    await tk.hold(0.8);
    await page.keyboard.press('Control+k'); await tk.hold(0.8);
    await tk.mark('palette', '#cmdkOverlay .cmdk');
    await tk.type('#cmdkInput', '知识库', 6);
    await tk.hold(0.8);
    await page.keyboard.press('Enter'); await tk.hold(1.2);
    await tk.mark('kbSearch', '#kbSearch');
    await tk.type('#kbSearch', '纪要', 4);
    await tk.hold(2.8);
  },
  /* 行业秒切：零代码切换到零售模板 */
  async industry(tk, page) {
    await tk.hold(1.2);
    await tk.click('#industrySwitch .seg-btn[data-preset="retail"]', 'retail');
    await tk.hold(6.0);
  }
};

async function encode(name) {
  const file = join(OUT, name + '.webm');
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libvpx-vp9', '-crf', '26', '-b:v', '0', '-deadline', 'good', '-cpu-used', '3', '-row-mt', '1', '-g', '10', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  return { ff, file, done: new Promise(r => ff.on('close', r)) };
}

const want = process.argv.slice(2);
const marksFile = join(OUT, 'marks.json');
const marks = existsSync(marksFile) ? JSON.parse(readFileSync(marksFile, 'utf8')) : {};
const saveMarks = () => { writeFileSync(marksFile, JSON.stringify(marks, null, 1)); writeFileSync(join(OUT, 'marks.js'), 'window.MARKS = ' + JSON.stringify(marks) + ';\n'); };
const browser = await pw.chromium.launch();
for (const [name, fn] of Object.entries(TAKES)) {
  if (want.length && !want.includes(name)) continue;
  const { ctx, page } = await openApp(browser, { theme: 'light' });
  const enc = await encode(name);
  const tk = new Take(page, { fps: FPS, onFrame: async buf => { if (!enc.ff.stdin.write(buf)) await new Promise(r => enc.ff.stdin.once('drain', r)); } });
  const t0 = Date.now();
  await fn(tk, page);
  enc.ff.stdin.end(); await enc.done;
  marks[name] = { duration: +(tk.frame / FPS).toFixed(3), marks: tk.marks };
  saveMarks();
  console.log(`✓ ${name}  ${tk.frame} 帧  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  await ctx.close();
}

/* 片尾合影用的元素抠图（2x） */
if (!want.length || want.includes('cuts')) {
  const { ctx, page } = await openApp(browser, { dpr: 2, theme: 'light' });
  const tk = new Take(page);
  await tk.hold(2);
  const cut = async (n, sel) => { const l = page.locator(sel).first(); if (await l.count()) await l.screenshot({ path: join(OUT, `cut_${n}.png`), omitBackground: true }); };
  await cut('hub', '#heroCard .hero-viz');
  await cut('kpi', '#kpiGrid .kpi >> nth=0');
  await cut('kpi2', '#kpiGrid .kpi >> nth=1');
  await page.click(nav('assistant')); await tk.hold(0.5);
  await page.evaluate(() => quickAsk(DATA.quickQs[0])); await tk.hold(6);
  await cut('answer', '#chatBody .msg.bot >> nth=-1');
  await page.locator('#quickQs button:has-text("华信")').click(); await tk.hold(6);
  await cut('draft', '#chatBody .draft-card >> nth=-1');
  await page.click(nav('messages')); await tk.hold(0.5);
  await page.click('#rtSimBtn'); await tk.hold(3);
  await cut('proactive', '.proactive-card >> nth=0');
  await page.keyboard.press('Control+k'); await tk.hold(1);
  await cut('cmdk', '#cmdkOverlay .cmdk');
  console.log('✓ cuts');
  await ctx.close();
}
saveMarks();
await browser.close();
