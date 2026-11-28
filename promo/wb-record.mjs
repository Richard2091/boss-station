/**
 * 后台录制本机 WorkBuddy 的真实操作：提问 → 调用 boss-workbench MCP 工具 → 回答 → 确认发送。
 * 全程走 CDP：页面内输入事件 + 屏幕推流，不移动鼠标、不抢系统焦点，窗口被遮挡也能录。
 *
 *   node promo/wb-record.mjs            # 输出 promo/clips/wb_real.mp4 与 wb_real.json（各步骤时间点）
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './wb-cdp.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, 'clips'), TMP = join(here, 'out', 'wb_frames');
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true }); mkdirSync(OUT, { recursive: true });

const Q1 = '早上好，用 boss-workbench 看看今天有什么要我拍板的，待确认的回复草稿也列一下';
const Q2 = '华信那条续约回复没问题，确认发送';

const { browser, page } = await connect();
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });   // 页面自认为聚焦，不抢系统焦点

/* ---- 出镜隐私处理（只改页面显示，不动数据；重新打开窗口即恢复） ----
 * 头像与账号区模糊；录制前已有的历史任务从侧栏隐去；页面上出现的账号名实时显示为片中称呼"张总" */
const ALIAS = process.env.WB_ALIAS || '张总';
// 需要在画面里替换掉的真实账号名，逗号分隔，只从环境变量读取，不写进仓库：WB_REAL_NAMES=你的账号名
const REAL_NAMES = (process.env.WB_REAL_NAMES || '').split(',').map(x => x.trim()).filter(Boolean);
if (!REAL_NAMES.length) console.warn('提示：未设置 WB_REAL_NAMES，WorkBuddy 回答里若出现账号名将不会被替换');
await page.evaluate(([alias, names]) => {
  const st = document.createElement('style'); st.id = '__promo_privacy';
  st.textContent = `[class*="user-menu-trigger"]{filter:blur(7px)!important}
    .conversation-item[data-promo-hide]{display:none!important}`;
  document.head.appendChild(st);
  document.querySelectorAll('.conversation-item').forEach(e => e.setAttribute('data-promo-hide', '1'));
  if (!names.length) return;   // 没有要替换的名字：空正则会匹配所有位置，必须跳过
  const re = new RegExp(names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const fix = n => { if (n.nodeType === 3 && re.test(n.nodeValue)) { re.lastIndex = 0; n.nodeValue = n.nodeValue.replace(re, alias); } else if (n.nodeType === 1) { const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) if (re.test(t.nodeValue)) { re.lastIndex = 0; t.nodeValue = t.nodeValue.replace(re, alias); } } };
  fix(document.body);
  window.__promoObs = new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') fix(m.target); m.addedNodes.forEach(fix); } });
  window.__promoObs.observe(document.body, { subtree: true, childList: true, characterData: true });
}, [ALIAS, REAL_NAMES]);

const t0 = Date.now(), now = () => (Date.now() - t0) / 1000;
const marks = [];
const mark = (name, extra = {}) => { marks.push({ name, t: +now().toFixed(3), ...extra }); console.log(`[${now().toFixed(1)}s] ${name}`); };

/* ---- 屏幕推流录制 ---- */
const frames = [];
cdp.on('Page.screencastFrame', async f => {
  const i = frames.length;
  writeFileSync(join(TMP, `f${String(i).padStart(5, '0')}.jpg`), Buffer.from(f.data, 'base64'));
  frames.push({ i, t: f.metadata.timestamp });
  cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => { });
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
// 推流只在画面变化时出帧：用一个不可见的 1px 动画元素保证稳定帧率，便于后期按真实时间重排
await page.evaluate(() => {
  const d = document.createElement('div'); d.id = '__tick';
  d.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:.004;pointer-events:none;z-index:2147483647';
  document.body.appendChild(d); let k = 0; setInterval(() => { d.style.background = (k++ % 2) ? '#fff' : '#fefefe'; }, 33);
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
const editor = page.locator('[contenteditable="true"][class*="_editable_"]').first();
const sendBtn = page.locator('button[aria-label="发送"]').first();

/* 自动处理可能出现的工具调用授权 */
async function approveIfAsked() {
  const btn = page.locator('button:has-text("允许"), button:has-text("同意"), button:has-text("始终允许"), button:has-text("Allow")').first();
  if (await btn.count() && await btn.isVisible().catch(() => false)) { mark('approve-tool'); await btn.click({ noWaitAfter: true }).catch(() => { }); }
}
/* 等回答结束：没有"停止"按钮、页面文字 5 秒不再变化 */
async function waitDone(maxSec = 150) {
  let last = '', stableSince = Date.now();
  const deadline = Date.now() + maxSec * 1000;
  while (Date.now() < deadline) {
    await approveIfAsked();
    const txt = await page.evaluate(() => document.body.innerText.length + ':' + document.body.innerText.slice(-400));
    const busy = await page.locator('button[aria-label*="停止"], button:has-text("停止"), [class*="stop"]').count();
    if (txt !== last) { last = txt; stableSince = Date.now(); }
    if (!busy && Date.now() - stableSince > 5000) return true;
    await sleep(400);
  }
  return false;
}
async function ask(text, cps) {
  await editor.click({ noWaitAfter: true });          // CDP 合成点击：只作用于页面，不动真实鼠标
  mark('type-start', { text });
  for (const ch of text) { await page.keyboard.type(ch); await sleep(1000 / cps * (0.75 + Math.random() * .5)); }
  mark('type-end');
  await sleep(450);
  mark('send');
  await sendBtn.click({ noWaitAfter: true });
}

await page.getByText('新建任务', { exact: true }).first().click({ noWaitAfter: true });
await sleep(1800); mark('ready');
await ask(Q1, 7);
const ok1 = await waitDone(); mark('answer1-done', { ok: ok1 });
await sleep(1500);
await ask(Q2, 6);
const ok2 = await waitDone(); mark('answer2-done', { ok: ok2 });
await sleep(2000);
await cdp.send('Page.stopScreencast');
await page.evaluate(() => document.getElementById('__tick')?.remove());
mark('end');

/* ---- 按真实时间戳重排为恒定 30fps ---- */
const base = frames[0].t, lines = [];
for (let k = 0; k < frames.length; k++) {
  const dur = k + 1 < frames.length ? frames[k + 1].t - frames[k].t : 1 / 30;
  lines.push(`file 'f${String(frames[k].i).padStart(5, '0')}.jpg'`, `duration ${Math.max(dur, 0.001).toFixed(4)}`);
}
lines.push(`file 'f${String(frames[frames.length - 1].i).padStart(5, '0')}.jpg'`);
writeFileSync(join(TMP, 'list.txt'), lines.join('\n'));
const shift = (base - (t0 / 1000));   // 推流时间戳与脚本计时的差（秒）
writeFileSync(join(OUT, 'wb_real.json'), JSON.stringify({ frames: frames.length, streamStartOffset: +shift.toFixed(3), marks, q1: Q1, q2: Q2 }, null, 1));
await new Promise(r => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-vf', 'fps=30,scale=2560:-2:flags=lanczos,format=yuv420p',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', join(OUT, 'wb_real.mp4')], { cwd: TMP, stdio: 'inherit' }).on('close', r));
console.log(`✓ ${frames.length} 帧 → promo/clips/wb_real.mp4`);
await browser.close().catch(() => { });
