/**
 * 把真实录屏 clips/wb_real.mp4 剪成片中用的 clips/wb_edit.webm：
 * 打字适度提速，AI 等待时间加速并在片中标注，关键画面（工具调用、回答展开、已确认发送）保持原速。
 * 同时输出 clips/wb_edit.js（window.WB_EDIT：各段在成片片段里的起止与倍速），供 film.html 和配乐对齐。
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, 'clips', 'wb_real.mp4');
// [原片入点, 原片出点, 倍速, 说明]
const SEGS = [
  [0.5, 10.6, 1.5, 'type1'],      // 打字提问 + 发送
  [10.6, 31.4, 6, 'wait1'],       // 等待模型、工具调用（加速）
  [31.4, 39.5, 1, 'answer1'],     // 回答逐段展开
  [39.5, 43.6, 8, 'idle'],        // 空档（加速）
  [43.6, 48.3, 1.2, 'type2'],     // 打字"确认发送" + 发送
  [48.3, 82.6, 10, 'wait2'],      // 等待 + confirm_draft（加速）
  [82.6, 88.6, 1, 'answer2']      // ✅ 已确认发送
];
let t = 0; const map = [];
const parts = SEGS.map(([a, b, sp, name], i) => {
  const out = (b - a) / sp; map.push({ name, srcA: a, srcB: b, speed: sp, a: +t.toFixed(3), b: +(t + out).toFixed(3) }); t += out;
  return `[0:v]trim=${a}:${b},setpts=(PTS-STARTPTS)/${sp},fps=30[v${i}]`;
});
const fc = parts.join(';') + ';' + SEGS.map((_, i) => `[v${i}]`).join('') + `concat=n=${SEGS.length}:v=1:a=0,scale=2560:1440:flags=lanczos,format=yuv420p[out]`;
writeFileSync(join(here, 'clips', 'wb_edit.js'), 'window.WB_EDIT = ' + JSON.stringify({ duration: +t.toFixed(3), segs: map }) + ';\n');
writeFileSync(join(here, 'clips', 'wb_edit.json'), JSON.stringify({ duration: +t.toFixed(3), segs: map }, null, 1));
console.log('成片片段时长', t.toFixed(2), 's');
await new Promise(r => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', SRC, '-filter_complex', fc, '-map', '[out]',
  '-c:v', 'libvpx-vp9', '-crf', '24', '-b:v', '0', '-deadline', 'good', '-cpu-used', '2', '-row-mt', '1', '-g', '10', join(here, 'clips', 'wb_edit.webm')], { stdio: 'inherit' }).on('close', r));
console.log('✓ clips/wb_edit.webm');
