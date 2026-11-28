/**
 * 宣传片配乐合成：node promo/soundtrack.mjs → promo/soundtrack.wav
 * 纯算法合成（无采样、无版权素材）。所有钉点由 timeline.js + clips/marks.json 推导（S3/S5），
 * 改镜头时长后重跑即可自动对齐。
 *
 * 声音设计（参考 video-shotcraft sound-design）：
 *  - 词汇：whoosh（运镜/转场）· impact（落地）· riser（铺垫）· sparkle（余韵）+ 真实拟音（点击/打字/键帽）
 *  - 转场只用极轻的低通气流声，不抢戏；全片仅两处 impact（品牌揭幕、片尾字标）
 *  - 音乐：钢琴为主 + 极轻的高位 pad，无低音铺底与心跳（避免嗡鸣），母带 ~150Hz 高通
 */
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
createRequire(import.meta.url)('./timeline.js');
const { SH, DUR: FILM_DUR, CLIP_IN } = globalThis.TIMELINE;
const MARKS = existsSync(join(here, 'clips/marks.json')) ? JSON.parse(readFileSync(join(here, 'clips/marks.json'), 'utf8')) : {};
const at = (shot, mark) => { const m = MARKS[shot]?.marks.find(x => x.name === mark); return m ? SH[shot].a + CLIP_IN + m.t : null; };

const SR = 44100, DUR = Math.ceil(FILM_DUR + .5), N = SR * DUR;
const L = new Float32Array(N), R = new Float32Array(N), RL = new Float32Array(N), RR = new Float32Array(N);
const TAU = Math.PI * 2;
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
function add(i, l, r, send = .3) { if (i < 0 || i >= N) return; L[i] += l; R[i] += r; RL[i] += l * send; RR[i] += r * send; }

/* ---------- 音源 ---------- */
function pad(notes, t0, t1, amp, att = 1.6, rel = 2.6, bright = .22) {
  for (const m of notes) {
    const f = mtof(m), pan = .5 + (rnd() - .5) * .6, ph = rnd() * TAU, a = amp * (m < 45 ? 1.2 : m > 72 ? .55 : 1);
    const i1 = Math.min(N, Math.floor((t1 + rel) * SR));
    for (let i = Math.max(0, Math.floor(t0 * SR)); i < i1; i++) {
      const t = i / SR, lt = t - t0;
      let env = Math.min(1, lt / att); if (t > t1) env *= Math.max(0, 1 - (t - t1) / rel); env = env * env * (3 - 2 * env);
      const w1 = TAU * f * 1.0015 * t + ph, w2 = TAU * f * .9985 * t;
      const s1 = Math.sin(w1) + bright * Math.sin(2 * w1) + bright * .3 * Math.sin(3 * w1);
      const s2 = Math.sin(w2) + bright * Math.sin(2 * w2) + bright * .3 * Math.sin(3 * w2);
      const v = a * env * (1 + .07 * Math.sin(TAU * .21 * t + ph));
      add(i, v * (s1 * (1 - pan) + s2 * .5), v * (s2 * pan + s1 * .5), .6);
    }
  }
}
function piano(m, t0, amp, pan = .5) {
  const f = mtof(m), i0 = Math.floor(t0 * SR), len = Math.floor(3.5 * SR);
  const H = [[1, 1, 2.4], [2.003, .4, 3.4], [3.01, .18, 4.8], [4.02, .08, 6.5]];
  for (let k = 0; k < len; k++) {
    const t = k / SR; let v = 0;
    for (const [hh, a, d] of H) v += a * Math.exp(-t * d) * Math.sin(TAU * f * hh * t);
    v *= amp * Math.min(1, t / .005);
    add(i0 + k, v * (1 - pan) * 1.4, v * pan * 1.4, .65);
  }
}
/* 柔和低频"心跳"（felt kick），替代游戏感的合成 pluck */
function heartbeat(t0, amp) {
  const i0 = Math.floor(t0 * SR), len = Math.floor(.45 * SR); let ph = 0;
  for (let k = 0; k < len; k++) { const t = k / SR, f = 46 + 30 * Math.exp(-t * 30); ph += TAU * f / SR; const v = amp * Math.sin(ph) * Math.exp(-t * 9) * Math.min(1, t / .004); add(i0 + k, v, v, .05); }
}
function bell(m, t0, amp, pan = .5, dec = 1.6) {
  const f = mtof(m), i0 = Math.floor(t0 * SR), len = Math.floor(4.5 * SR);
  for (let k = 0; k < len; k++) {
    const t = k / SR;
    const v = amp * Math.min(1, t / .003) * (Math.exp(-t * dec) * Math.sin(TAU * f * t) + .35 * Math.exp(-t * dec * 2) * Math.sin(TAU * f * 2.76 * t) + .15 * Math.exp(-t * dec * 3.5) * Math.sin(TAU * f * 5.4 * t));
    add(i0 + k, v * (1 - pan) * 1.4, v * pan * 1.4, .85);
  }
}
function impact(t0, amp) {
  const i0 = Math.floor(t0 * SR), len = Math.floor(3.5 * SR); let ph = 0, lp = 0;
  for (let k = 0; k < len; k++) {
    const t = k / SR, f = 40 + 60 * Math.exp(-t * 8); ph += TAU * f / SR;
    lp += (rnd() * 2 - 1 - lp) * .05;
    const v = amp * (Math.sin(ph) * Math.exp(-t * 3.2) * Math.min(1, t / .004) + lp * Math.exp(-t * 7) * 1.6);
    add(i0 + k, v, v, .4);
  }
}
/* 带通噪声扫频：riser / 气流 whoosh */
function noiseSweep(t0, t1, fA, fB, ampFn, panFn = () => .5, send = .5, q = .5) {
  let low = 0, band = 0;
  const i0 = Math.max(0, Math.floor(t0 * SR)), i1 = Math.min(N, Math.floor(t1 * SR));
  for (let i = i0; i < i1; i++) {
    const p = (i - i0) / (i1 - i0), fc = fA * Math.pow(fB / fA, p), F = 2 * Math.sin(Math.PI * Math.min(fc, SR / 6) / SR);
    low += F * band; const high = rnd() * 2 - 1 - low - q * band; band += F * high;
    const v = (band * .6 + low * .4) * ampFn(p), pn = panFn(p);
    add(i, v * (1 - pn) * 1.4, v * pn * 1.4, send);
  }
}
/* 转场气流：低通、短、轻（用户反馈"转场太吵"后整体降到原来约 1/5） */
const air = (tc, amp = .05, dur = 1.0) => noiseSweep(tc - dur * .6, tc + dur * .4, 250, 1400, p => amp * Math.pow(Math.sin(Math.PI * p), 2), p => .35 + .3 * p, .5, .8);
/* 拟音：鼠标/触控板点击（短促物理质感，不用提示音） */
function click(t0, amp = .09) {
  const i0 = Math.floor(t0 * SR), len = Math.floor(.05 * SR); let lp = 0;
  for (let k = 0; k < len; k++) { const t = k / SR; lp += (rnd() * 2 - 1 - lp) * .5; const v = amp * (lp * Math.exp(-t * 260) + .5 * Math.sin(TAU * 1900 * t) * Math.exp(-t * 180) + .35 * Math.sin(TAU * 420 * t) * Math.exp(-t * 90)); add(i0 + k, v, v, .15); }
}
/* 拟音：键盘按键（两种音色交替 + 音量轻微随机，防机枪感 S2） */
function key(t0, amp = .06, alt = 0) {
  const i0 = Math.floor(t0 * SR), len = Math.floor(.07 * SR); let lp = 0; const body = alt ? 300 : 360;
  for (let k = 0; k < len; k++) { const t = k / SR; lp += (rnd() * 2 - 1 - lp) * (alt ? .35 : .55); const v = amp * (lp * Math.exp(-t * 200) * 1.2 + .4 * Math.sin(TAU * body * t) * Math.exp(-t * 70)); add(i0 + k, v, v, .12); }
}
const typing = (t0, n, step, amp = .055) => { for (let i = 0; i < n; i++) key(t0 + i * step + (rnd() - .5) * .012, amp * (.85 + rnd() * .3), i % 2); };

/* ---------- 编曲（v3：去嗡鸣——无低音铺底、无心跳，只留轻薄高位 pad + 稀疏钢琴） ---------- */
const CH = {
  Bm: [59, 62, 66, 71], G: [59, 62, 67, 71], D: [57, 62, 66, 69], A: [57, 61, 64, 69], Em: [59, 64, 67, 71],
  Dmaj9: [57, 61, 64, 66, 69, 76], Gmaj7: [59, 62, 66, 71]
};
const B = SH.brand.a;
const WBT = globalThis.TIMELINE.WB;

// 冷开场：一缕高音，几乎无底
pad([71, 78], 1.0, 10.6, .012, 3, 3, 0);
pad([66, 71, 74], 9.4, B - .1, .016, 2.5, .3, .05);
// riser → impact → sparkle（品牌揭幕）
noiseSweep(10.8, B - .03, 400, 7000, p => .22 * Math.pow(p, 2.8), () => .5, .5, .5);
impact(B, .4);
[86, 81, 78, 74].forEach((m, i) => bell(m, B + .03 + i * .07, .04, .3 + i * .15, 1.1));
pad(CH.Dmaj9, B + .1, SH.brand.b, .011, .8, 2.4, .08);
piano(74, B + 2.0, .05, .4); piano(78, B + 2.6, .045, .6); piano(81, B + 3.3, .045, .5);

// 功能段：钢琴为主角，高位 pad 极轻垫底，和弦每 4.8s 推进
const F0 = SH.dash.a, F1 = SH.industry.b, BAR = 4.8, BEAT = .6;
const CYC = ['D', 'A', 'Bm', 'G'];
const chordAt = t => CYC[Math.floor((t - F0) / BAR) % CYC.length];
for (let t = F0; t < F1; t += BAR) pad(CH[chordAt(t + .01)], t, Math.min(t + BAR, F1), .006, 1.8, 2.2, .04);
const MEL = [0, 2, 1, 3, 2, 1, 3, 0];
for (let t = F0 + .3, n = 0; t < F1 - .6; t += BEAT * 4, n++) {   // 2.4 秒一个音，留白更多
  const tones = CH[chordAt(t)].map(m => m + 12);
  piano(tones[MEL[n % MEL.length] % tones.length], t, n % 4 === 0 ? .032 : .024, .35 + .3 * (n % 2));
}

// 移镜转场：只有一缕很轻的气流
for (const k of ['ask', 'draft', 'cole', 'wb', 'cmdk', 'industry']) air(SH[k].a + .5, .028, .9);
air(SH.dash.a + .5, .03, 1.0);
air(SH.outro.a + .4, .026, 1.0);

// 演示镜拟音：全部来自真实操作落点
for (const [shot, names] of Object.entries({ ask: ['send'], draft: ['quick', 'confirm', 'navMessages', 'navAudit'], cole: ['simulate'], industry: ['retail'] }))
  for (const n of names) { const t = at(shot, n); if (t) click(t, n === 'confirm' ? .1 : .07); }
const tIn = at('ask', 'input'); if (tIn) { click(tIn, .06); typing(tIn + .03, 11, 4 / 30, .045); }
const cmA = SH.cmdk.a + CLIP_IN;
key(cmA + .78, .075, 0); key(cmA + .8, .075, 1);              // Ctrl + K
typing(cmA + 1.62, 3, 5 / 30, .045); key(cmA + 2.9, .08, 1);   // 输入 + Enter
typing(cmA + 4.12, 2, 8 / 30, .045);
const tc = at('draft', 'confirm'); if (tc) bell(86, tc + .12, .02, .55, 2.2);
const ts = at('cole', 'simulate'); if (ts) [79, 83, 86].forEach((m, i) => bell(m, ts + .6 + i * .22, .014, .35 + i * .15, 2.4));

// WorkBuddy（真实录屏）：打字、发送、回答出现、确认发送、联动信号、拉远
const W0 = SH.wb.a;
typing(W0 + WBT.keys1[0], WBT.keys1[2], (WBT.keys1[1] - WBT.keys1[0]) / WBT.keys1[2], .04);
click(W0 + WBT.send1, .07);
bell(81, W0 + WBT.answer1, .018, .45, 2.4);
typing(W0 + WBT.keys2[0], WBT.keys2[2], (WBT.keys2[1] - WBT.keys2[0]) / WBT.keys2[2], .045);
click(W0 + WBT.send2, .08);
bell(86, W0 + WBT.answer2, .022, .55, 2.2);                      // ✅ 已确认发送
air(W0 + WBT.syncStart + .3, .022, 1.1);                         // 相机沿 MCP 连线移到工作台
bell(88, W0 + WBT.syncStart + 1.5, .02, .6, 2);                  // 信号抵达，工作台同步
air(W0 + WBT.pull[0] + .4, .022, 1.4);                           // 拉远

// 片尾：合影飞入（音量阶梯递减 S2）→ 字标 impact → sparkle → 收束
const O = SH.outro.a, gaps = [0, .42, .76, 1.02, 1.22, 1.38];
noiseSweep(O + .2, O + 1.88, 500, 5000, p => .1 * Math.pow(p, 2.4));
gaps.forEach((g, i) => air(O + .2 + g + .35, .03 * (1 - i * .1), .5));
impact(O + 1.9, .36);
[90, 85, 81, 78, 74].forEach((m, i) => bell(m, O + 1.92 + i * .09, .036, .2 + i * .15, 1.0));
pad(CH.Dmaj9, O + 1.9, SH.outro.b - 2, .01, .6, 2.6, .08);
piano(74, O + 3.4, .05, .4); piano(78, O + 4.0, .045, .6); piano(81, O + 4.6, .045, .5); piano(86, O + 5.4, .04, .45);

/* ---------- 混响 ---------- */
function reverb(inp, spread) {
  const out = new Float32Array(N);
  const combs = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116].map(d => ({ b: new Float32Array(Math.round((d + spread) * 1.25)), i: 0, f: 0 }));
  const aps = [556, 441, 341, 225].map(d => ({ b: new Float32Array(d + spread), i: 0 }));
  for (let n = 0; n < N; n++) {
    const x = inp[n] * .015; let y = 0;
    for (const c of combs) { const o = c.b[c.i]; c.f = o * .75 + c.f * .25; c.b[c.i] = x + c.f * .86; c.i = (c.i + 1) % c.b.length; y += o; }
    for (const a of aps) { const o = a.b[a.i]; a.b[a.i] = y + o * .5; y = o - y; a.i = (a.i + 1) % a.b.length; }
    out[n] = y;
  }
  return out;
}
const wl = reverb(RL, 0), wr = reverb(RR, 23);

/* ---------- 母带 ---------- */
let peak = 0, hpL = 0, hpR = 0, pxL = 0, pxR = 0;
const mL = new Float32Array(N), mR = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const l = L[i] + wl[i], r = R[i] + wr[i];
  hpL = .979 * (hpL + l - pxL); pxL = l; hpR = .979 * (hpR + r - pxR); pxR = r;
  const t = i / SR, fade = Math.min(1, t / .3) * Math.min(1, Math.max(0, (FILM_DUR - t) / 2.2));
  mL[i] = Math.tanh(hpL * 1.6) / 1.6 * fade; mR[i] = Math.tanh(hpR * 1.6) / 1.6 * fade;
  peak = Math.max(peak, Math.abs(mL[i]), Math.abs(mR[i]));
}
let sum = 0; for (let i = 0; i < N; i++) sum += mL[i] * mL[i] + mR[i] * mR[i];
const rms = Math.sqrt(sum / (2 * N)), g = Math.min(.89 / peak, Math.pow(10, -31 / 20) / rms), buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, mL[i] * g)) * 32767), 44 + i * 4);
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, mR[i] * g)) * 32767), 46 + i * 4);
}
writeFileSync(join(here, 'soundtrack.wav'), buf);
console.log(`✓ soundtrack.wav  ${FILM_DUR.toFixed(1)}s  增益 ${g.toFixed(2)}`);
