/* ============================================================
 * 驾驶舱 · AI 实时中枢
 * - 微信实时神经流：每条新消息 + Cole 研判结论 + 命中的 Hook
 * - 会话雷达：最近活跃的会话，新消息进来对应光点会闪
 * - 遥测：微信写盘 → AI 研判的端到端延迟、轮询间隔、已读条数、Hook 触发
 * - Cole 三道闸门漏斗：扫描 → 滤除闲聊 → 静默归档 → 主动关注
 *
 * 数据来源：
 * - 连上本机后端且微信读取在运行 → SSE 实时（/api/wechat/stream）
 * - 后端在但微信读取没开 / 没有后端 → 演示数据流（页面上明确标「演示」）
 * 隐私遮罩默认开：只显示会话和研判结果，正文用遮罩条代替（页面里也不放原文）。
 *
 * 依赖 app.js 的全局：$ esc state C DATA LOCAL_API_BASE localFetch toast goView
 *   tryConnectLocalBackend syncRealtimeFromBackend renderProactiveQueue renderLiveStatus renderRealtimeBar
 * ============================================================ */
(function () {
  const MAX_FEED = 40;
  const MAX_CHATS = 14;
  const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtInt = n => Math.round(n || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const pad = n => String(n).padStart(2, '0');
  const hhmmss = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const el = id => document.getElementById(id);

  const L = {
    mode: 'connecting', // connecting | live | idle（后端在、微信读取没开）| demo（没有后端）
    es: null,
    feed: [],
    lagHist: [],
    hooksMeta: {},
    hooksCount: 0,
    chats: [],
    counts: { total: 0, self: 0, hooks: 0 },
    demoFunnel: { total_seen: 0, ignored_count: 0, archived_count: 0, proactive_count: 0 },
    monitor: null,
    pageStartedAt: Date.now(),
    privacy: true,
    timers: { demo: null, status: null, retry: null, refresh: null, ops: null },
    inited: false,
  };
  try { L.privacy = localStorage.getItem('boss_live_privacy') !== 'off'; } catch (e) {}

  const funnel = () => (L.mode === 'live' ? (state.funnel || {}) : L.demoFunnel);
  // 微信读取在跑、且读的是当前登录租户的微信（切到别的行业模板时不算）
  const runningForMe = m => !!(m && m.running && (!state.localUser || m.tenant_id == null || m.tenant_id === state.localUser.tenant_id));
  const isDemo = () => L.mode === 'demo' || L.mode === 'idle';

  /* ---------------- 研判结论 ---------------- */
  function verdictClass(m) {
    if (m.isSelf) return 'self';
    const o = m.verdict && m.verdict.outcome;
    return { ignore: 'ignore', archive: 'archive', duplicate: 'archive', proactive: 'proactive' }[o] || 'none';
  }
  function verdictLabel(m) {
    if (m.isSelf) return '老板已回复 · 对应提醒自动关闭';
    const v = m.verdict;
    if (!v) return '已读取';
    if (v.outcome === 'ignore') return '滤除 · 闲聊/噪声';
    if (v.outcome === 'archive') return '静默归档';
    if (v.outcome === 'duplicate') return '已在关注队列';
    if (v.outcome === 'proactive') return `主动关注 · ${v.category || '重点事项'}${v.priority === 'urgent' ? ' · 紧急' : ''}`;
    return v.outcome || '已读取';
  }

  /* ---------------- 实时流 ---------------- */
  function redact(text) {
    const n = Math.max(3, Math.min(24, String(text || '').length));
    return `<span class="redact" style="width:${(n * 0.78).toFixed(1)}em"></span>`;
  }
  function rowHtml(m, fresh) {
    const cls = verdictClass(m);
    const text = String(m.text || '');
    const body = L.privacy ? redact(text) : `<span class="lf-plain">${h(text.length > 96 ? text.slice(0, 96) + '…' : text)}</span>`;
    const who = m.isSelf ? '我' : (m.sender || m.chat || '');
    const chat = m.isGroup || (m.chat && m.chat !== m.sender) ? `<span class="lf-chat">${h(m.chat)}</span>` : '';
    const hooks = (m.hooks || []).map(n => `<span class="lf-hook" title="Hook 已执行">⚡ ${h(n)}</span>`).join('');
    const lag = m.lag != null ? `<span class="lf-lag">${Math.round(m.lag)}ms</span>` : '';
    const reason = m.verdict && m.verdict.reason ? ` title="${h(m.verdict.reason)}"` : '';
    return `<div class="lf-row v-${cls}${fresh ? ' fresh' : ''}" data-key="${h(m.key)}">
      <span class="lf-time">${hhmmss(m.at)}</span>
      <span class="lf-av">${h(String(who).slice(0, 1) || '·')}</span>
      <div class="lf-main">
        <div class="lf-meta"><b>${h(who)}</b>${chat}${lag}</div>
        <div class="lf-text">${body}</div>
        <div class="lf-tags"><span class="vt vt-${cls}"${reason}>${h(verdictLabel(m))}</span>${hooks}</div>
      </div>
    </div>`;
  }
  function emptyHtml() {
    const tip = {
      live: '正在实时监听。微信里一有新消息，0.3 秒内出现在这里。',
      connecting: '正在连接本机后端…',
    }[L.mode] || '';
    return `<div class="lf-empty"><div class="lf-empty-ring"></div><div>${h(tip || '等待消息…')}</div></div>`;
  }
  function renderFeed() {
    const box = el('liveFeed');
    if (!box) return;
    box.innerHTML = L.feed.length ? L.feed.map(m => rowHtml(m, false)).join('') : emptyHtml();
  }
  function pushFeed(m, fresh) {
    L.feed.unshift(m);
    if (L.feed.length > MAX_FEED) L.feed.length = MAX_FEED;
    const box = el('liveFeed');
    if (!box) return;
    if (!fresh || box.querySelector('.lf-empty')) { renderFeed(); return; }
    box.insertAdjacentHTML('afterbegin', rowHtml(m, true));
    while (box.children.length > MAX_FEED) box.lastElementChild.remove();
  }

  /* ---------------- 会话雷达 ---------------- */
  function angleOf(name) {
    let s = 7;
    for (const ch of String(name)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
    return (s % 360) * Math.PI / 180;
  }
  function radarShell() {
    return `<svg class="radar-grid" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="47"/><circle cx="50" cy="50" r="32"/><circle cx="50" cy="50" r="17"/>
        <line x1="3" y1="50" x2="97" y2="50"/><line x1="50" y1="3" x2="50" y2="97"/>
      </svg>
      <div class="radar-sweep"></div>
      <div class="radar-blips"></div>
      <div class="radar-core"><b>微信</b><small id="radarCoreSub">只读</small></div>`;
  }
  function touchChat(name, kind) {
    if (!name) return;
    let c = L.chats.find(x => x.name === name);
    if (c) L.chats.splice(L.chats.indexOf(c), 1);
    else c = { name, hits: 0 };
    c.hits++;
    c.kind = kind || c.kind || 'none';
    L.chats.unshift(c);
    if (L.chats.length > MAX_CHATS) L.chats.length = MAX_CHATS;
    renderRadar(name);
  }
  function renderRadar(pulseName) {
    const box = el('radar');
    if (!box) return;
    if (!box.dataset.ready) { box.innerHTML = radarShell(); box.dataset.ready = '1'; }
    const layer = box.querySelector('.radar-blips');
    const old = new Map([...layer.children].map(b => [b.dataset.name, b]));
    const n = L.chats.length;
    L.chats.forEach((c, i) => {
      const r = 0.44 + 0.5 * (n > 1 ? i / (n - 1) : 0); // 越新越靠内圈；内圈留给中心的「微信」
      const a = angleOf(c.name);
      let b = old.get(c.name);
      if (!b) {
        b = document.createElement('span');
        b.dataset.name = c.name;
        b.title = c.name;
        b.innerHTML = `<i></i><em>${h(String(c.name).replace(/（.*?）|\(.*?\)/g, '').trim() || c.name)}</em>`;
        layer.appendChild(b);
      }
      old.delete(c.name);
      b.style.left = (50 + Math.cos(a) * r * 46).toFixed(2) + '%';
      b.style.top = (50 + Math.sin(a) * r * 46).toFixed(2) + '%';
      b.className = `blip k-${c.kind}${i < 4 ? ' labeled' : ''}${Math.cos(a) < 0 ? ' left' : ''}`;
      if (c.name === pulseName) { void b.offsetWidth; b.classList.add('ping'); }
    });
    old.forEach(b => b.remove());
    const sub = el('radarSub');
    if (sub) sub.textContent = n ? `${n} 个活跃会话` : '等待会话';
  }

  /* ---------------- 遥测 + 漏斗 + 状态条 + Hero ---------------- */
  function sparkline(vals) {
    if (vals.length < 2) return '';
    const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
    const span = (max - min) || 1;
    const pts = vals.map((v, i) => `${(i * 100 / (vals.length - 1)).toFixed(1)},${(26 - (v - min) / span * 22).toFixed(1)}`).join(' ');
    return `<svg class="tm-spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }
  function currentLag() {
    if (L.lagHist.length) return L.lagHist[L.lagHist.length - 1];
    return L.monitor && L.monitor.last_lag_ms != null ? L.monitor.last_lag_ms : null;
  }
  function renderTelemetry() {
    const box = el('telemetry');
    if (!box) return;
    const m = L.monitor || {};
    const lag = currentLag();
    const tiles = [
      { k: '端到端延迟', v: lag != null ? Math.round(lag) : '--', u: 'ms', extra: sparkline(L.lagHist), sub: '微信写盘 → AI 研判' },
      { k: '轮询间隔', v: m.interval_ms || 300, u: 'ms', sub: '只解密变化的页' },
      { k: isDemo() ? '演示已读' : '本次已读', v: fmtInt(L.counts.total), u: '条', sub: `其中老板发出 ${fmtInt(L.counts.self)} 条` },
      { k: 'Hook 触发', v: fmtInt(L.counts.hooks), u: '次', sub: `${L.hooksCount} 条规则生效` },
    ];
    box.innerHTML = tiles.map(t => `<div class="tm-tile">
        <div class="tm-k">${h(t.k)}</div>
        <div class="tm-v">${h(t.v)}<small>${h(t.u)}</small></div>
        ${t.extra || ''}<div class="tm-sub">${h(t.sub)}</div>
      </div>`).join('');
  }
  function renderFunnel() {
    const box = el('liveFunnel');
    if (!box) return;
    const f = funnel();
    const total = Math.max(1, f.total_seen || 0);
    const rows = [
      ['AI 扫描', f.total_seen, 'scan'],
      ['滤除闲聊', f.ignored_count, 'ignore'],
      ['静默归档', f.archived_count, 'archive'],
      ['主动关注', f.proactive_count, 'proactive'],
    ];
    box.innerHTML = `<div class="lfn-title">Cole 三道闸门 · 只把值得您看的留下</div>` + rows.map(([k, v, c]) => `
      <div class="lfn-row"><span>${k}</span><div class="lfn-bar"><i class="${c}" style="width:${Math.max(v ? 2 : 0, (v || 0) / total * 100).toFixed(1)}%"></i></div><b>${fmtInt(v)}</b></div>`).join('');
  }
  function uptimeText() {
    const started = L.mode === 'live' && L.monitor && L.monitor.started_at ? L.monitor.started_at * 1000 : L.pageStartedAt;
    const mins = Math.max(0, Math.floor((Date.now() - started) / 60000));
    if (mins < 60) return `${mins} 分钟`;
    const hrs = Math.floor(mins / 60);
    return hrs < 48 ? `${hrs} 小时 ${mins % 60} 分` : `${Math.floor(hrs / 24)} 天 ${hrs % 24} 小时`;
  }
  function renderOps() {
    const box = el('opsStrip');
    if (!box) return;
    const m = L.monitor || {};
    const pending = (state.drafts || []).length;
    const mode = {
      live: `<span class="ops-pill ok"><i></i>微信实时读取 · 运行中<em>${h(m.interval_ms || 300)}ms 轮询</em></span>`,
      idle: `<span class="ops-pill warn"><i></i>本机后端已连接 · ${m.running ? '当前模板未接入微信' : '微信读取未开启'}<em>下方为演示流</em></span>`,
      demo: `<span class="ops-pill demo"><i></i>演示模式 · 未连接本机后端</span>`,
      connecting: `<span class="ops-pill"><i></i>正在连接本机后端…</span>`,
    }[L.mode];
    box.innerHTML = [
      mode,
      `<span class="ops-pill">${L.mode === 'live' ? '已守护' : '本页已运行'} <b>${uptimeText()}</b></span>`,
      `<span class="ops-pill">Hook 规则 <b>${L.hooksCount}</b> 条</span>`,
      `<span class="ops-pill lock">微信数据只在本机 · 只读不发</span>`,
      `<span class="ops-pill gate">L2 确认闸门 · 待确认 <b>${pending}</b></span>`,
    ].join('');
  }
  function setHero(id, text) {
    const node = el(id);
    if (!node || node.dataset.v === String(text)) return;
    node.dataset.v = String(text);
    node.innerHTML = text;
    node.classList.remove('tick');
    void node.offsetWidth;
    node.classList.add('tick');
  }
  function paintHero() {
    const f = funnel();
    const lag = currentLag();
    setHero('heroMsgs', fmtInt(L.counts.total));
    setHero('heroShield', fmtInt((f.ignored_count || 0) + (f.archived_count || 0)));
    setHero('heroLag', `${lag != null ? Math.round(lag) : '--'}<small> ms</small>`);
  }
  function paintBadge() {
    const b = el('liveModeBadge');
    if (b) {
      b.textContent = { live: 'LIVE · 真实数据', idle: '演示数据', demo: '演示数据', connecting: '连接中…' }[L.mode];
      b.className = `lf-mode m-${L.mode}`;
    }
    const sub = el('radarCoreSub');
    if (sub) sub.textContent = L.mode === 'live' ? `${(L.monitor && L.monitor.interval_ms) || 300}ms` : '演示';
    const p = el('privacyBtn');
    if (p) {
      p.textContent = L.privacy ? '隐私遮罩 · 开' : '隐私遮罩 · 关';
      p.classList.toggle('on', L.privacy);
    }
    const c = el('liveDecisionCount');
    if (c) c.textContent = (state.proactiveItems || []).filter(x => x.status === 'open').length + (state.drafts || []).length;
  }
  function paint() {
    renderTelemetry();
    renderFunnel();
    renderOps();
    paintHero();
    paintBadge();
  }

  /* ---------------- 真实数据：后端状态 + SSE ---------------- */
  function applyStatus(st) {
    if (!st || !st.monitor) return;
    const m = st.monitor;
    L.monitor = m;
    if (st.funnel) state.funnel = st.funnel;
    L.hooksCount = m.hooks || 0;
    const mine = runningForMe(m);
    if (mine) {
      L.counts = { total: m.messages_total || 0, self: m.messages_self || 0, hooks: m.hooks_fired || 0 };
    }
    const want = mine ? 'live' : 'idle';
    if (L.mode !== want && (L.mode === 'live' || L.mode === 'idle')) switchMode(want);
    else paint();
  }

  async function loadHooks() {
    try {
      const res = await localFetch('/api/wechat/hooks');
      L.hooksMeta = {};
      (res.hooks || []).forEach(x => { L.hooksMeta[x.id] = x; });
      L.hooksCount = (res.hooks || []).filter(x => x.enabled !== false).length;
    } catch (e) {}
  }

  function fromEvent(ev) {
    const d = ev.data || {};
    return {
      key: 'e' + ev.seq,
      at: (ev.at || Date.now() / 1000) * 1000,
      chat: d.chat_name || d.chat_id || '',
      sender: d.sender_name || '',
      isGroup: !!d.is_group,
      isSelf: !!d.is_self,
      text: d.text || '',
      verdict: d.triage || null,
      hooks: (d.hooks || []).map(id => (L.hooksMeta[id] && L.hooksMeta[id].name) || id),
      lag: d.lag_ms,
    };
  }

  function onEvent(ev, fresh) {
    if (!ev || !/^message\./.test(ev.kind)) return;
    const m = fromEvent(ev);
    pushFeed(m, fresh);
    if (!fresh) return;
    L.counts.total++;
    if (m.isSelf) L.counts.self++;
    L.counts.hooks += m.hooks.length;
    if (m.lag != null) { L.lagHist.push(m.lag); if (L.lagHist.length > 30) L.lagHist.shift(); }
    const o = m.verdict && m.verdict.outcome;
    if (!m.isSelf && o) {  // 漏斗先在本地累加，8 秒一次的状态轮询再用后端权威值校正
      const f = state.funnel = state.funnel || {};
      f.total_seen = (f.total_seen || 0) + 1;
      const k = { ignore: 'ignored_count', archive: 'archived_count', proactive: 'proactive_count' }[o];
      if (k) f[k] = (f[k] || 0) + 1;
    }
    touchChat(m.chat, verdictClass(m));
    paint();
    // 研判出主动事项 / hook 建了事项或草稿 / 老板自己回了 → 稍后拉一次权威状态（队列、草稿、审计）
    if (m.isSelf || m.hooks.length || o === 'proactive') scheduleRefresh(500);
  }

  function scheduleRefresh(ms) {
    clearTimeout(L.timers.refresh);
    L.timers.refresh = setTimeout(() => { syncRealtimeFromBackend().then(paint); }, ms);
  }

  async function preload(seq) {
    try {
      const res = await localFetch(`/api/wechat/events?after=${Math.max(0, (seq || 0) - 30)}&limit=30`);
      (res.events || []).forEach(ev => onEvent(ev, false));
    } catch (e) {}
    try {
      const res = await localFetch('/api/wechat/chats?limit=12');
      const chats = Array.isArray(res) ? res : (res.chats || []);
      chats.slice().reverse().forEach(c => touchChat(c.chat_name || c.chat_id, 'none'));
    } catch (e) {}
  }

  function openStream(after) {
    closeStream();
    if (!window.EventSource || !state.localApiToken) return;
    const url = `${LOCAL_API_BASE}/api/wechat/stream?after=${after || 0}&access_token=${encodeURIComponent(state.localApiToken)}`;
    const es = new EventSource(url);
    L.es = es;
    ['message.received', 'message.sent'].forEach(k => es.addEventListener(k, e => {
      try { onEvent(JSON.parse(e.data), true); } catch (err) {}
    }));
    es.addEventListener('monitor.stopped', () => switchMode('idle'));
    es.onerror = () => {
      // 网络抖动 EventSource 会自己重连；被关掉（令牌过期 / 后端重启）就重新走一遍连接流程
      if (es.readyState === 2) {
        closeStream();
        clearTimeout(L.timers.retry);
        L.timers.retry = setTimeout(() => tryConnectLocalBackend(), 3000);
      }
    };
  }
  function closeStream() {
    if (L.es) { try { L.es.close(); } catch (e) {} }
    L.es = null;
  }

  async function switchMode(mode) {
    const prev = L.mode;
    L.mode = mode;
    if (mode === 'live') {
      stopDemo();
      if (prev !== 'live') {
        L.feed = [];
        L.chats = [];
        L.lagHist = [];
        const box = el('radar');
        if (box) { delete box.dataset.ready; }
        renderFeed();
        renderRadar();
        const seq = (L.monitor && L.monitor.event_seq) || 0;
        await preload(seq);
        openStream(seq);
      }
    } else {
      closeStream();
      if (prev === 'live') {
        // 真实数据和演示数据不混在一屏里：离开实时模式时清空，演示流从基线重新开始
        L.feed = [];
        L.chats = [];
        L.lagHist = [];
        L.demoFunnel.total_seen = 0;
        const box = el('radar');
        if (box) { box.innerHTML = ''; delete box.dataset.ready; }
      }
      if (prev === 'live' || !L.timers.demo) startDemo();
    }
    renderFeed();
    paint();
  }

  /* 后端连上 / 断开都会调用 */
  async function onBackend(ready) {
    clearInterval(L.timers.status);
    clearTimeout(L.timers.retry);
    if (!ready) {
      closeStream();
      if (L.mode !== 'demo') switchMode('demo');
      // 后端晚于页面启动（开机自启）时，自动切到真实数据
      L.timers.retry = setTimeout(() => tryConnectLocalBackend(), 15000);
      return;
    }
    await loadHooks();
    let st = null;
    try { st = await localFetch('/api/realtime/status'); } catch (e) {}
    L.monitor = st && st.monitor ? st.monitor : null;
    const running = runningForMe(L.monitor);
    if (running) L.counts = { total: L.monitor.messages_total || 0, self: L.monitor.messages_self || 0, hooks: L.monitor.hooks_fired || 0 };
    await switchMode(running ? 'live' : 'idle');
    L.timers.status = setInterval(async () => {
      if (document.hidden || !state.localBackendReady) return;
      try { applyStatus(await localFetch('/api/realtime/status')); } catch (e) {}
    }, 8000);
  }

  /* ---------------- 演示数据流（没有真实微信时） ---------------- */
  const NOISE = ['收到👌', '好的好的', '[动画表情]', '哈哈哈哈', '早上好☀️', '[图片]', '辛苦了', '明天见', '👍👍', '[红包] 恭喜发财'];
  const ROUTINE = ['周报已发群里，请查收', '下午的会改到 3 点，地点不变', '资料已上传共享盘', '明天的接待安排已确认', '车已安排好，8 点楼下等', '会议纪要稍后发您'];
  const GROUPS = ['高管群', '项目协调群', '老同学群', '家族群', '球友群'];
  const FOCUS = /合同|付款|打款|回款|审批|用印|签字|违约|交期|涨价|报价|续约|安全|事故|停工|罚款|诉讼|律师|批文|贷款|融资|股权|投资|中标|验收/;
  const URGENT = /违约|事故|停工|诉讼|罚款|紧急|今天|马上/;
  const DEMO_HOOKS = [
    { re: /合同|付款|打款|回款|报价|涨价/, name: '资金往来 → 推送老板手机' },
    { re: /安全|事故|停工/, name: '安全事件 → 直报 + 紧急提醒' },
    { re: /续约|用印|签字/, name: '用印签约 → 生成草稿待确认' },
  ];

  function demoPool() {
    const stream = (typeof DATA !== 'undefined' && DATA.stream) || [];
    return stream.map(m => ({ name: String(m.name || '').replace(/（.*?）/g, '').trim(), text: m.text })).filter(x => x.name && x.text);
  }
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  function demoMessage(backdate) {
    const pool = demoPool();
    const r = Math.random();
    let m;
    if (r < 0.42 || !pool.length) {
      const g = pick(GROUPS);
      m = { chat: g, sender: pick(['老周', '小李', '王姐', '阿强', '陈哥']), isGroup: true, text: pick(NOISE) };
    } else if (r < 0.66) {
      const p = pick(pool);
      m = { chat: p.name, sender: p.name, isGroup: false, text: pick(ROUTINE) };
    } else if (r < 0.93) {
      const p = pick(pool);
      m = { chat: p.name, sender: p.name, isGroup: false, text: p.text };
    } else {
      const p = L.chats.find(c => c.kind === 'proactive');
      m = { chat: p ? p.name : (pool[0] && pool[0].name) || '高管群', sender: '我', isSelf: true, isGroup: false, text: '收到，我这边今天给你答复。' };
    }
    m.key = 'd' + Date.now() + Math.random().toString(36).slice(2, 6);
    m.at = Date.now() - (backdate || 0);
    m.lag = 18 + Math.random() * 42;
    m.hooks = [];
    if (!m.isSelf) {
      const f = L.demoFunnel;
      f.total_seen++;
      if (NOISE.includes(m.text)) {
        f.ignored_count++;
        m.verdict = { outcome: 'ignore', reason: '表情 / 寒暄类闲聊' };
      } else if (FOCUS.test(m.text)) {
        const hit = (m.text.match(FOCUS) || [''])[0];
        const urgent = URGENT.test(m.text);
        f.proactive_count++;
        m.verdict = { outcome: 'proactive', priority: urgent ? 'urgent' : 'high', category: urgent ? '风险预警' : '商务决策', reason: `命中关键词：${hit}` };
        m.hooks = DEMO_HOOKS.filter(x => x.re.test(m.text)).map(x => x.name);
        if (L.mode === 'demo') addDemoProactive(m, hit, urgent);
      } else {
        f.archived_count++;
        m.verdict = { outcome: 'archive', reason: '常规同步信息，静默归档不打扰' };
      }
    }
    return m;
  }

  /* 纯演示（没有后端）时，主动事项也进消息中心队列，让整套演示连贯 */
  function addDemoProactive(m, hit, urgent) {
    const open = (state.proactiveItems || []).filter(x => x.status === 'open');
    if (open.length >= 6 || open.some(x => x.sender === m.sender)) return;
    state.proactiveItems = [{
      id: 'live-' + m.key, sender: m.sender, channel: '微信', priority: urgent ? 'urgent' : 'high',
      category: urgent ? '风险预警与紧急客诉' : '商务决策与资金审批', content: m.text,
      reason: `命中关键词：${hit}`, judgment: `${m.sender}的消息涉及「${hit}」，建议今天给明确口径。`,
      suggested_reply: '收到，我这边今天给你明确答复。', status: 'open',
    }, ...(state.proactiveItems || [])];
    if (typeof renderProactiveQueue === 'function') renderProactiveQueue();
    if (typeof renderLiveStatus === 'function') renderLiveStatus();
  }

  function demoTick() {
    if (!document.hidden) {
      const m = demoMessage(0);
      L.counts.total++;
      if (m.isSelf) L.counts.self++;
      L.counts.hooks += m.hooks.length;
      L.lagHist.push(m.lag);
      if (L.lagHist.length > 30) L.lagHist.shift();
      pushFeed(m, true);
      touchChat(m.chat, verdictClass(m));
      paint();
    }
    L.timers.demo = setTimeout(demoTick, 1600 + Math.random() * 2400);
  }

  function startDemo() {
    stopDemo();
    if (!L.demoFunnel.total_seen) {
      // 演示起点：一位老板一天大约的消息量级（页面上标了「演示数据」）
      Object.assign(L.demoFunnel, { total_seen: 1186, ignored_count: 842, archived_count: 311, proactive_count: 33 });
      L.counts = { total: 1286, self: 100, hooks: 41 };
      if (!L.hooksCount) L.hooksCount = 6;
    }
    if (!L.feed.length) {
      for (let i = 7; i >= 0; i--) {
        const m = demoMessage(i * 47000 + Math.random() * 20000);
        L.feed.unshift(m);
        L.lagHist.push(m.lag);
        touchChat(m.chat, verdictClass(m));
      }
    }
    renderFeed();
    paint();
    L.timers.demo = setTimeout(demoTick, 1200);
  }
  function stopDemo() {
    clearTimeout(L.timers.demo);
    L.timers.demo = null;
  }

  /* ---------------- 交互 ---------------- */
  function togglePrivacy() {
    L.privacy = !L.privacy;
    try { localStorage.setItem('boss_live_privacy', L.privacy ? 'on' : 'off'); } catch (e) {}
    renderFeed();
    paintBadge();
    if (typeof toast === 'function') toast(L.privacy ? '已开启隐私遮罩：只显示 AI 研判结果，不显示消息正文' : '已关闭隐私遮罩：显示消息正文（投屏前记得打开）');
  }

  function reset() {
    // 换行业模板：演示流换成新模板的人物，真实模式不受影响
    if (L.mode === 'live') { paint(); return; }
    stopDemo();
    L.feed = [];
    L.chats = [];
    L.lagHist = [];
    const box = el('radar');
    if (box) { box.innerHTML = ''; delete box.dataset.ready; }
    Object.assign(L.demoFunnel, { total_seen: 0 });
    startDemo();
  }

  function init() {
    if (L.inited) return;
    L.inited = true;
    el('privacyBtn')?.addEventListener('click', togglePrivacy);
    el('liveDecideBtn')?.addEventListener('click', () => goView('messages'));
    renderRadar();
    renderFeed();
    paint();
    L.timers.ops = setInterval(() => { if (!document.hidden) renderOps(); }, 20000);
  }

  window.Live = { init, onBackend, applyStatus, paintHero, togglePrivacy, reset, paint, _state: L };
})();
