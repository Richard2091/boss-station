/**
 * 真实页面采集工具：在虚拟时钟下驱动产品前端，逐帧截图。
 *
 * - 只加载本地 index.html，全部外网与本地后端请求一律拦截 → 画面只含 config.js 中的虚构演示数据
 * - page.clock 接管 setTimeout / rAF / Date；CSS 动画与过渡通过 Web Animations API 同步步进
 *   → 同一脚本每次采集出完全相同的画面（确定性）
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
export const pw = (() => { for (const id of ['playwright', 'playwright-core']) { try { return require(id); } catch { } } throw new Error('找不到 playwright（见 promo/README.md）'); })();
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/* 录课规范：界面按 125% 缩放录制（视口 1536×864），字在成片里够大；输出仍为 2880×1620（dpr 1.875） */
export const VIEW = { w: 1536, h: 864 }, FILM_W = 1920;
export async function openApp(browser, { dpr = 2880 / VIEW.w, theme = 'light', fixedNow = '2026-11-27T09:36:00+08:00', slowAgent = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: VIEW.w, height: VIEW.h }, deviceScaleFactor: dpr, reducedMotion: 'no-preference' });
  await ctx.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.abort());
  await ctx.addInitScript(([th]) => {
    try { localStorage.setItem('boss_workbench_theme', th); sessionStorage.setItem('fx_booted', '1'); } catch (e) { }
    // 隐藏真实鼠标指针与文本光标闪烁之外的干扰；动画步进器
    window.__stepAnims = dt => {
      for (const a of document.getAnimations()) {
        if (!a.__v) { a.__v = 1; a.__t = a.currentTime || 0; a.pause(); }
        a.__t += dt; a.currentTime = a.__t;
      }
    };
  }, [theme]);
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('[app]', e.message));
  await page.clock.install({ time: new Date(fixedNow) });
  await page.goto(pathToFileURL(join(ROOT, 'index.html')).href + '?nosplash');
  await page.waitForFunction(() => document.querySelector('#kpiGrid, .kpi-grid, #view-dashboard'));
  /* 暂停虚拟时钟：时间只随 Take.tick 逐帧前进。否则截图、编码花掉的真实时间也会让页面计时器偷跑，动画在成片里被加速 */
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 50);
  /* 演示节奏：分身逐字输出放慢到约 18 字/秒、编排步骤放慢约 2.5 倍，观众能跟着读（只影响采集，不改产品代码） */
  if (slowAgent) await page.evaluate(() => {
    const origType = window.typeText;
    window.typeText = (el, text, speed, done) => origType(el, text, Math.max(speed, 55), done);
    const wait = ms => new Promise(r => setTimeout(r, ms));
    window.renderOrchestration = async function (box, steps) {
      box.innerHTML = `<div class="orch">
        <div class="orch-title"><span class="live-dot"></span>分身正在处理 · 过程可见</div>
        <div id="orchSteps">${steps.map(s => `<div class="orch-step"><span class="os-ico"></span><span>${s}</span></div>`).join('')}</div>
      </div>`;
      const rows = box.querySelectorAll('.orch-step');
      for (let i = 0; i < rows.length; i++) {
        rows[i].classList.add('running'); scrollChat();
        await wait(560);
        rows[i].classList.remove('running'); rows[i].classList.add('done');
        rows[i].querySelector('.os-ico').innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6L9 17l-5-5"/></svg>';
        await wait(200);
      }
      await wait(400);
    };
  });
  return { ctx, page };
}

/** 一个"镜次"：按虚拟时间线执行动作并逐帧截图 */
export class Take {
  constructor(page, { fps = 30, onFrame } = {}) { this.page = page; this.fps = fps; this.dt = 1000 / fps; this.frame = 0; this.onFrame = onFrame; this.marks = []; }
  get t() { return this.frame / this.fps; }
  async tick(n = 1) {
    for (let i = 0; i < n; i++) {
      await this.page.clock.runFor(this.dt);
      await this.page.evaluate(dt => window.__stepAnims(dt), this.dt);
      if (this.onFrame) await this.onFrame(await this.page.screenshot({ type: 'jpeg', quality: 93 }), this.frame);
      this.frame++;
    }
  }
  async hold(sec) { await this.tick(Math.round(sec * this.fps)); }
  /** 记录元素框，换算到成片里视频的 1920×1080 坐标（视口 1536 → ×1.25），供片子画光标/高亮 */
  async mark(name, selector) {
    const box = await this.page.locator(selector).first().boundingBox(), k = FILM_W / VIEW.w;
    this.marks.push({ name, t: +this.t.toFixed(3), box: box && { x: Math.round(box.x * k), y: Math.round(box.y * k), w: Math.round(box.width * k), h: Math.round(box.height * k) } });
    return box;
  }
  async click(selector, name = selector) { await this.mark(name, selector); await this.page.locator(selector).first().click({ noWaitAfter: true, timeout: 3000 }); }
  /** 按真人速度逐字输入（R3：观众能跟着做一遍） */
  async type(selector, text, cps = 9) {
    await this.page.locator(selector).first().focus();
    for (const ch of text) { await this.page.keyboard.insertText(ch); await this.page.locator(selector).first().dispatchEvent('input'); await this.tick(Math.max(1, Math.round(this.fps / cps))); }
  }
}
