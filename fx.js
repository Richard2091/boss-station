/* ============================================================
 * 视觉炫技层（纯表现，不含业务逻辑）
 * - 开场启动序列（首次打开 / 命令面板可重播）
 * - 驾驶舱 Hero：AI 数据中枢流光图 + 实时处理计数
 * - KPI 背景迷你走势线
 * - 卡片鼠标光晕 + KPI 3D 微倾斜
 * - 分身动态光球（思考 / 输出状态）
 * - 暗夜投影圆形扩散切换（View Transitions）
 * 依赖：app.js 中的全局 C / DATA / goView / renderKPIs / renderChart / renderProgress
 * 降级：prefers-reduced-motion 或不支持的浏览器自动关闭动画，功能不受影响
 * ============================================================ */
(function () {
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const escHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtInt = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const wait = ms => new Promise(r => setTimeout(r, ms));

  function connectedSources() {
    // C 是 app.js 中的 let 全局绑定，不挂在 window 上，需直接引用
    const cfg = typeof C !== 'undefined' ? C : window.CONFIG;
    const items = (cfg && cfg.dataSources && cfg.dataSources.items) || [];
    return items.filter(s => s.status === 'connected');
  }
  function totalRecords() {
    return connectedSources().reduce((sum, s) => sum + (parseInt(String(s.records || '').replace(/,/g, ''), 10) || 0), 0) || 12480;
  }

  /* ---------------- 开场启动序列 ---------------- */
  let bootRunning = false;
  async function boot(force) {
    let el = document.getElementById('fxBoot');
    if (!el && !force) return;
    if (bootRunning) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'fxBoot';
      el.className = 'fx-boot';
      document.body.appendChild(el);
    }
    bootRunning = true;
    const b = C.brand;
    const steps = [
      '建立本地加密通道',
      `接入 ${b.dataSources}`,
      `同步经营数据 · <b data-roll="${totalRecords()}">0</b> 条记录`,
      `加载本地知识库 · ${(DATA.docs || []).length} 份文档`,
      `唤醒数字分身 · ${escHtml(C.assistant.botName || 'AI')}`
    ];
    el.innerHTML = `
      <div class="fx-boot-grid"></div>
      <div class="fx-boot-glow"></div>
      <div class="fx-boot-center">
        <div class="fx-boot-logo"><span>${escHtml(b.logo)}</span><i></i></div>
        <div class="fx-boot-title">${escHtml(b.company)} · ${escHtml(b.workbench)}</div>
        <div class="fx-boot-sub">AI 经营中枢正在启动</div>
        <div class="fx-boot-steps">${steps.map(s => `<div class="fx-boot-step"><span class="fbs-ico"></span><span>${s}</span></div>`).join('')}</div>
        <div class="fx-boot-bar"><i id="fxBootBar"></i></div>
      </div>
      <div class="fx-boot-skip">按任意键或点击跳过</div>`;
    el.classList.remove('out');
    el.classList.add('run');

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', finish, true);
      el.removeEventListener('click', finish);
      try { sessionStorage.setItem('fx_booted', '1'); } catch (e) {}
      el.classList.add('out');
      setTimeout(() => { el.remove(); bootRunning = false; }, 650);
      // 启动结束后重播驾驶舱入场动画，让受众看到数字滚动与图表生长
      if (document.getElementById('view-dashboard')?.classList.contains('active')) {
        setTimeout(() => {
          try { renderKPIs(); renderChart(); renderProgress(); } catch (e) {}
        }, 220);
      }
    };
    document.addEventListener('keydown', finish, true);
    el.addEventListener('click', finish);

    const rows = el.querySelectorAll('.fx-boot-step');
    const bar = el.querySelector('#fxBootBar');
    for (let i = 0; i < rows.length && !done; i++) {
      rows[i].classList.add('running');
      const roll = rows[i].querySelector('[data-roll]');
      if (roll) rollNumber(roll, +roll.dataset.roll, 420);
      await wait(i === 2 ? 460 : 300);
      if (done) break;
      rows[i].classList.remove('running');
      rows[i].classList.add('done');
      bar.style.width = ((i + 1) / rows.length * 100) + '%';
    }
    if (!done) {
      await wait(380);
      finish();
    }
  }

  function rollNumber(el, target, duration) {
    const t0 = performance.now();
    const step = t => {
      const p = Math.min(1, (t - t0) / duration);
      el.textContent = fmtInt(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------------- Hero：AI 数据中枢 ---------------- */
  let tickTimer = null;
  function renderHero() {
    const stats = document.getElementById('heroStats');
    const viz = document.getElementById('heroViz');
    if (!stats || !viz) return;
    const srcCount = connectedSources().length || 3;
    let processed = totalRecords();

    stats.innerHTML = `
      <div class="hero-stat"><div class="hs-v" id="heroTick">${fmtInt(processed)}</div><div class="hs-k">今日已处理记录</div></div>
      <div class="hero-stat"><div class="hs-v">${srcCount}<small> 个</small></div><div class="hs-k">业务系统已接入</div></div>
      <div class="hero-stat"><div class="hs-v">${(DATA.docs || []).length}<small> 份</small></div><div class="hs-k">知识库文档</div></div>
      <div class="hero-stat"><div class="hs-v">0.8<small> 秒</small></div><div class="hs-k">分身平均响应</div></div>`;

    clearInterval(tickTimer);
    if (!reduceMotion()) {
      tickTimer = setInterval(() => {
        const el = document.getElementById('heroTick');
        if (!el || document.hidden) return;
        processed += 3 + Math.floor(Math.random() * 17);
        el.textContent = fmtInt(processed);
        el.classList.remove('tick');
        void el.offsetWidth;
        el.classList.add('tick');
      }, 1300);
    }

    viz.innerHTML = hubSvg();
    viz.querySelectorAll('[data-go]').forEach(n => n.addEventListener('click', () => goView(n.dataset.go)));
  }

  function hubSvg() {
    const W = 560, H = 176, cx = 280, cy = 88;
    const srcs = connectedSources().map(s => s.short || s.name).slice(0, 4);
    const left = srcs.length ? srcs : ['财务', 'ERP', 'CRM'];
    const right = [['数字分身', 'assistant'], ['消息研判', 'messages'], ['知识检索', 'knowledge'], ['审计留痕', 'audit']];
    const ys = n => Array.from({ length: n }, (_, i) => H / (n + 1) * (i + 1));
    const motion = !reduceMotion();
    let defs = `<defs>
      <radialGradient id="fxCoreHalo"><stop offset="0" stop-color="var(--primary)" stop-opacity=".45"/><stop offset="1" stop-color="var(--primary)" stop-opacity="0"/></radialGradient>
      <linearGradient id="fxCoreFill" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3B82F6"/><stop offset=".55" stop-color="#6366F1"/><stop offset="1" stop-color="#A855F7"/></linearGradient>
      <filter id="fxGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
    let paths = '', particles = '', nodes = '';

    ys(left.length).forEach((y, i) => {
      const id = `fxpL${i}`;
      defs += `<path id="${id}" d="M92,${y} C170,${y} 190,${cy} ${cx - 34},${cy}"/>`;
      paths += `<use href="#${id}" class="fx-wire"/><use href="#${id}" class="fx-wire-flow" style="animation-delay:${-i * .4}s"/>`;
      if (motion) {
        [0, 1].forEach(k => {
          particles += `<circle r="2.6" fill="var(--primary)" filter="url(#fxGlow)"><animateMotion dur="2.4s" begin="${(i * .55 + k * 1.2).toFixed(2)}s" repeatCount="indefinite"><mpath href="#${id}"/></animateMotion></circle>`;
        });
      }
      nodes += `<g class="fx-node" data-go="sources"><rect x="8" y="${y - 13}" width="84" height="26" rx="13"/><circle cx="22" cy="${y}" r="3" class="fx-node-dot"/><text x="54" y="${y + 4}" text-anchor="middle">${escHtml(left[i])}</text></g>`;
    });
    ys(right.length).forEach((y, i) => {
      const id = `fxpR${i}`;
      defs += `<path id="${id}" d="M${cx + 34},${cy} C370,${cy} 390,${y} 468,${y}"/>`;
      paths += `<use href="#${id}" class="fx-wire"/><use href="#${id}" class="fx-wire-flow purple" style="animation-delay:${-i * .5}s"/>`;
      if (motion) {
        particles += `<circle r="2.4" fill="var(--purple)" filter="url(#fxGlow)"><animateMotion dur="2.1s" begin="${(1 + i * .5).toFixed(2)}s" repeatCount="indefinite"><mpath href="#${id}"/></animateMotion></circle>`;
      }
      nodes += `<g class="fx-node out" data-go="${right[i][1]}"><rect x="468" y="${y - 13}" width="84" height="26" rx="13"/><text x="510" y="${y + 4}" text-anchor="middle">${right[i][0]}</text></g>`;
    });
    defs += `</defs>`;

    const core = `<g class="fx-core">
      <circle class="fx-core-halo" cx="${cx}" cy="${cy}" r="52" fill="url(#fxCoreHalo)"/>
      <circle class="fx-core-ring" cx="${cx}" cy="${cy}" r="40" fill="none" stroke="var(--primary)" stroke-width="1.2" stroke-dasharray="3 7" opacity=".7"/>
      <circle class="fx-core-ring rev" cx="${cx}" cy="${cy}" r="46" fill="none" stroke="var(--purple)" stroke-width="1" stroke-dasharray="26 14" opacity=".45"/>
      <circle cx="${cx}" cy="${cy}" r="30" fill="url(#fxCoreFill)"/>
      <circle cx="${cx - 9}" cy="${cy - 10}" r="12" fill="#fff" opacity=".18"/>
      <text x="${cx}" y="${cy + 5}" text-anchor="middle" class="fx-core-text">AI</text>
    </g>`;
    return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" class="fx-hub" role="img" aria-label="AI 数据中枢：业务系统数据汇入分身，输出到各个应用">${defs}${paths}${particles}${core}${nodes}</svg>`;
  }

  /* ---------------- KPI 背景迷你走势线 ---------------- */
  function sparkHtml(k, i) {
    let vals = Array.isArray(k.spark) && k.spark.length > 1 ? k.spark.slice() : null;
    if (!vals) {
      // 无真实序列时按趋势方向生成稳定的示意曲线（同一指标每次一致）
      let seed = 0;
      for (const ch of String(k.label)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const trend = k.dir === 'up' ? 2.4 : k.dir === 'down' ? -1.8 : 0.6;
      vals = Array.from({ length: 14 }, (_, j) => 50 + trend * j + (rnd() - 0.5) * 12);
    }
    const min = Math.min(...vals), max = Math.max(...vals), span = (max - min) || 1;
    const pts = vals.map((v, j) => [j * 100 / (vals.length - 1), 36 - (v - min) / span * 28]);
    const line = pts.map((p, j) => `${j ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const area = `${line} L100,40 L0,40 Z`;
    const color = k.dir === 'up' ? 'var(--up)' : k.dir === 'down' ? 'var(--down)' : 'var(--primary)';
    return `<svg class="kpi-spark" style="animation-delay:${260 + i * 60}ms" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="fxSpark${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".26"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <path d="${area}" fill="url(#fxSpark${i})"/>
      <path d="${line}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" opacity=".85"/>
    </svg>`;
  }

  /* ---------------- 卡片光晕 + KPI 微倾斜 ---------------- */
  function initPointerFx() {
    if (!window.matchMedia || !window.matchMedia('(hover: hover)').matches) return;
    let pending = null, queued = false;
    document.addEventListener('pointermove', e => {
      pending = e;
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        const ev = pending;
        queued = false;
        const card = ev.target.closest && ev.target.closest('.card');
        if (!card) return;
        const r = card.getBoundingClientRect();
        const px = ev.clientX - r.left, py = ev.clientY - r.top;
        card.style.setProperty('--mx', px + 'px');
        card.style.setProperty('--my', py + 'px');
        if (card.classList.contains('kpi') && card.classList.contains('fx-settled') && !reduceMotion()) {
          const rx = (0.5 - py / r.height) * 7, ry = (px / r.width - 0.5) * 9;
          card.style.transform = `perspective(700px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-2px)`;
        }
      });
    }, { passive: true });
    document.addEventListener('pointerout', e => {
      const card = e.target.closest && e.target.closest('.kpi');
      if (card && !card.contains(e.relatedTarget)) card.style.transform = '';
    });
    // 入场动画结束后解除 animation，让 transform 可用于倾斜
    document.addEventListener('animationend', e => {
      if (e.target.classList && e.target.classList.contains('kpi')) e.target.classList.add('fx-settled');
    });
  }

  /* ---------------- 分身光球状态 ---------------- */
  function orb(stateName) {
    const el = document.getElementById('aiOrb');
    if (!el) return;
    el.classList.remove('thinking', 'speaking');
    if (stateName === 'thinking' || stateName === 'speaking') el.classList.add(stateName);
  }

  /* ---------------- 暗夜投影：圆形扩散切换 ---------------- */
  function themeSwitch(apply, originEl) {
    if (!document.startViewTransition || reduceMotion()) { apply(); return; }
    const r = originEl ? originEl.getBoundingClientRect() : { left: innerWidth - 80, top: 30, width: 0, height: 0 };
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const t = document.startViewTransition(apply);
    t.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'cubic-bezier(.22,.8,.28,1)', pseudoElement: '::view-transition-new(root)' }
      );
    }).catch(() => {});
  }

  window.FX = { boot, renderHero, sparkHtml, orb, themeSwitch };
  initPointerFx();
})();
