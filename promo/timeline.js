/* 全片时间线（film.html 与 soundtrack.mjs 共用）
 * 镜头起止由时长表推导；改任一镜头时长，画面与音效钉点一起跟着走（S3/S5）。
 * 演示镜之间用"相机移镜"转场（拉远 → 横移 → 推近），相邻镜头重叠 OV 秒。
 * CLIP 为 capture.mjs 实测的真实演示片段时长（秒），重新采集后按 clips/marks.json 更新。 */
(function (g) {
  const CLIP = { dash: 12.0, ask: 14.0, draft: 17.0, cole: 9.3, cmdk: 7.43, industry: 7.2, wbsync: 8.1 };
  const IN = 1.0;           // 移镜入场，片段从 a + IN 开始播放
  const HOLD = 0.5;         // 片段结束后停留
  const OV = 1.2;           // 转场重叠（= 入场/出场时长）
  const seq = [['open', 0, 6.4], ['flood', 5.8, 14.45], ['brand', 14.45, 22.1]];
  let t = 20.9;
  const push = (name, dur) => { seq.push([name, t, t + dur]); t += dur - OV; };
  const demo = name => push(name, IN + CLIP[name] + HOLD + OV);
  demo('dash'); demo('ask'); demo('draft'); demo('cole');
  push('wb', 43.4);                       // WorkBuddy 主入口：本机真实录屏 + 真实工作台同步
  demo('cmdk'); demo('industry');
  push('outro', 10.5 + OV);
  const SH = {}; for (const [n, a, b] of seq) SH[n] = { a: +a.toFixed(3), b: +b.toFixed(3) };
  /* WorkBuddy 镜内事件（镜内时间）。真实录屏片段 clips/wb_edit.webm 从 clipIn 开始播放，
   * 片段内各事件时间来自 wb-edit.mjs 的剪辑映射（见 clips/wb_edit.json） */
  const WB = {
    clipIn: 1.0,
    keys1: [1.0 + 1.05, 1.0 + 6.37, 40], send1: 1.0 + 6.68,       // 打字提问（40 字）与发送
    answer1: 1.0 + 10.4,                                          // 回答开始展开
    keys2: [1.0 + 19.11, 1.0 + 21.73, 16], send2: 1.0 + 22.06,    // 打"确认发送"（16 字）与发送
    answer2: 1.0 + 26.96,                                         // ✅ 已确认发送
    syncStart: 33.4,                                              // 镜头沿 MCP 连线移到网页工作台（wbsync 片段起点，联动在 +1.5s）
    pull: [38.8, 40.4]                                            // 拉远：其他 MCP 客户端
  };
  g.TIMELINE = { CLIP, IN, OV, SH, WB, DUR: +SH.outro.b.toFixed(3), CLIP_IN: IN };
})(typeof window !== 'undefined' ? window : globalThis);
