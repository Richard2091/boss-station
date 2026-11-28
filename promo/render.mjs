/**
 * 宣传片逐帧导出
 *
 *   node promo/render.mjs                    # 导出 1080p30 MP4 → promo/out/
 *   node promo/render.mjs --fps 60           # 60 帧更顺滑（耗时翻倍）
 *   node promo/render.mjs --stills 3,15,26   # 只截取若干时刻的静帧（调试用）
 *   node promo/render.mjs --from 20 --to 30  # 只导出片段
 *
 * 原理：film.html 的画面完全由 render(t) 决定，这里用无头 Chromium 逐帧调用
 * __render(t) 并截图，经管道喂给 ffmpeg 编码，再混入 soundtrack.wav。
 * 需要：Node 18+、playwright（或 playwright-core + 已安装的 Chromium）、ffmpeg。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };

const require = createRequire(import.meta.url);
let pw;
for (const id of ['playwright', 'playwright-core']) { try { pw = require(id); break; } catch { } }
if (!pw) { console.error('找不到 playwright：在 promo/ 下执行 npm install，或设置 NODE_PATH 指向已有的 node_modules'); process.exit(1); }

const fps = +opt('fps', 30);
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });

const browser = await pw.chromium.launch({ args: ['--force-device-scale-factor=1', '--hide-scrollbars'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('pageerror', e => console.error('[page]', e.message));
await page.goto(pathToFileURL(join(here, 'film.html')).href + '?render');
await page.evaluate(() => window.__ready);
const DUR = await page.evaluate(() => window.__DURATION);

const shot = async t => { await page.evaluate(x => window.__render(x), t); return page.screenshot({ type: 'png', animations: 'allow', caret: 'initial' }); };

if (opt('stills')) {
  for (const t of opt('stills').split(',').map(Number)) {
    const f = join(outDir, `still_${String(t).replace('.', '_')}.png`);
    writeFileSync(f, await shot(t)); console.log('→', f);
  }
  await browser.close(); process.exit(0);
}

const from = +opt('from', 0), to = +opt('to', DUR);
const frames = Math.round((to - from) * fps);
const silent = join(outDir, '_video.mp4');
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', opt('crf', '17'), '-pix_fmt', 'yuv420p', '-tune', 'film', '-movflags', '+faststart', silent], { stdio: ['pipe', 'inherit', 'inherit'] });
const started = Date.now();
for (let i = 0; i < frames; i++) {
  const buf = await shot(from + i / fps);
  if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  if (i % fps === 0) {
    const el = (Date.now() - started) / 1000, eta = el / (i + 1) * (frames - i - 1);
    process.stdout.write(`\r帧 ${i + 1}/${frames}  已用 ${el.toFixed(0)}s  剩余约 ${eta.toFixed(0)}s   `);
  }
}
ff.stdin.end();
await new Promise(r => ff.on('close', r));
await browser.close();
console.log('\n画面编码完成');

const wav = join(here, 'soundtrack.wav');
const final = join(outDir, from === 0 && to === DUR ? `boss-station-promo-${fps}fps.mp4` : `clip_${from}-${to}.mp4`);
if (existsSync(wav)) {
  await new Promise(r => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-ss', String(from), '-t', String(to - from), '-i', wav,
    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', final], { stdio: 'inherit' }).on('close', r));
} else {
  console.warn('未找到 soundtrack.wav（先运行 node promo/soundtrack.mjs），导出无声版');
  await new Promise(r => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-c', 'copy', final], { stdio: 'inherit' }).on('close', r));
}
console.log('✓', final);
