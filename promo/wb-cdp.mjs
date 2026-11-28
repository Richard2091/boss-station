/**
 * 通过 CDP 在后台操作并采集本机 WorkBuddy（不移动鼠标、不抢焦点）。
 * 前提：WorkBuddy 以调试端口启动，例如 `agent-desktop launch <WorkBuddy.exe> --cdp 9333`。
 *
 *   node promo/wb-cdp.mjs info                 # 窗口尺寸、页面结构摘要、截图到 promo/out/wb_now.png
 *   node promo/wb-cdp.mjs eval "<js 表达式>"   # 调试用：在 WorkBuddy 页面里求值
 */
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { for (const id of ['playwright', 'playwright-core']) { try { return require(id); } catch { } } throw new Error('找不到 playwright'); })();
const here = dirname(fileURLToPath(import.meta.url));
export const PORT = +(process.env.WB_CDP_PORT || 9333);

export async function connect() {
  const browser = await pw.chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const page = browser.contexts().flatMap(c => c.pages()).find(p => /renderer\/index/.test(p.url())) || browser.contexts()[0].pages()[0];
  return { browser, page };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('wb-cdp.mjs')) {
  const [cmd, arg] = process.argv.slice(2);
  const { browser, page } = await connect();
  mkdirSync(join(here, 'out'), { recursive: true });
  if (cmd === 'info') {
    const info = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, title: document.title }));
    console.log(JSON.stringify(info));
    const cdp = await page.context().newCDPSession(page);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(here, 'out', 'wb_now.png'), Buffer.from(shot.data, 'base64'));
    console.log('截图 → promo/out/wb_now.png');
  } else if (cmd === 'eval') {
    console.log(JSON.stringify(await page.evaluate(arg), null, 1)?.slice(0, 6000));
  }
  await browser.close().catch(() => { });   // 只断开 CDP 连接，不会关闭 WorkBuddy
}
