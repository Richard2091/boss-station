// 老板工作台 · 经营指挥舱（只读大屏）
// - 只发 GET：/api/overview（15 秒刷新）+ /api/wechat/events（长轮询实时事件）+ /api/team（专家团队，5 分钟一次）
// - 所有数字都来自本机服务；没有数据就显示“等待接入”，绝不填演示数字
// - 写操作（确认/放弃草稿等）只在工作助手对话里做
'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const prefersStill = matchMedia('(prefers-reduced-motion: reduce)');
  let RM = prefersStill.matches;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString('zh-CN');
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const p2 = (n) => String(n).padStart(2, '0');

  const S = {
    ov: null, skew: 0, tz: null, startedAt: null,
    seq: 0, seen: new Set(), streamN: 0, sysN: 0,
    chats: new Map(), lags: [],
    reveal: (()=>{try{return localStorage.getItem('bw_reveal')==='1';}catch{return false;}})(),
    online: null, sig: {}, lastPulse: 0, booting: false,
    team: null, intelTab: 'all', tkAnim: null, tkHover: false,
  };
  const nowS = () => Date.now() / 1000 + S.skew;
  // 以本机服务的时区为准（日程按服务所在电脑的时间记录）；拿不到偏移时用浏览器时区
  const serverDate = ts => { const t = ts * 1000; return S.tz == null ? new Date(t) : new Date(t + (S.tz + new Date(t).getTimezoneOffset()) * 60000); };

  const srvNow = () => serverDate(nowS());

  // 共享渐变 / 滤镜
  // 渐变颜色取主题变量（style 里的 var() 会随深浅色切换自动更新）
  const stp = (o, v, a) => `<stop offset="${o}" style="stop-color:var(${v});stop-opacity:${a}"/>`;
  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <linearGradient id="gLink" gradientUnits="userSpaceOnUse" x1="60" y1="0" x2="580" y2="0">${stp(0, '--gold', .3)}${stp(.48, '--gold', .8)}${stp(.52, '--cyan', .8)}${stp(1, '--cyan', .35)}</linearGradient>
    <radialGradient id="gCore">${stp(0, '--gold', .38)}${stp(.6, '--gold', .07)}${stp(1, '--gold', 0)}</radialGradient>
    <linearGradient id="gSpark" x1="0" y1="0" x2="0" y2="1">${stp(0, '--cyan', .35)}${stp(1, '--cyan', 0)}</linearGradient>
    <linearGradient id="gKpi" x1="0" y1="0" x2="0" y2="1">${stp(0, '--gold', .32)}${stp(1, '--gold', 0)}</linearGradient>
    <linearGradient id="gRing" x1="0" y1="0" x2="1" y2="1">${stp(0, '--gold', 1)}${stp(1, '--cyan', 1)}</linearGradient>
    <linearGradient id="gSweep" x1="0" y1="1" x2="1" y2="0">${stp(0, '--cyan', 0)}${stp(1, '--cyan', .35)}</linearGradient>
    <filter id="fGlow" x="-300%" y="-300%" width="700%" height="700%"><feGaussianBlur stdDeviation="2.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs></svg>`);

  // ---------------------------------------------------------------- 工具
  async function getJSON(url, ms = 10000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { cache: 'no-store', signal: ctl.signal });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const parseTs = (v) => {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v;
    const t = Date.parse(String(v).replace(' ', 'T'));
    return Number.isFinite(t) ? t / 1000 : null;
  };
  function ago(ts) {
    const t = parseTs(ts);
    if (t == null) return '';
    const d = Math.max(0, nowS() - t);
    if (d < 60) return '刚刚';
    if (d < 3600) return `${Math.floor(d / 60)} 分钟前`;
    if (d < 86400) return `${Math.floor(d / 3600)} 小时前`;
    return `${Math.floor(d / 86400)} 天前`;
  }
  function dur(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    if (d) return `${d}天${h}时`;
    if (h) return `${h}时${p2(m)}分`;
    return `${m}分${p2(sec % 60)}秒`;
  }
  const hms = (ts) => { const d = serverDate(ts); return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
  const hm = (ts) => { const d = serverDate(ts); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  const AV = ['#d8b26a', '#55d6e8', '#9b8cff', '#3ddc97', '#f5a3b5', '#f5b454', '#7cc4ff'];
  const compact = (n) => {
    const a = Math.abs(n), r = (x, d) => String(parseFloat(x.toFixed(d)));
    if (a >= 1e8) return r(n / 1e8, 2) + '亿';
    if (a >= 1e4) return r(n / 1e4, 1) + '万';
    return r(n, 2);
  };
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw || 1))), f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  function changed(key, data) {
    const s = JSON.stringify(data);
    if (S.sig[key] === s) return false;
    S.sig[key] = s;
    return true;
  }
  let toastT;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove('show'), 2600);
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = t; document.body.appendChild(ta); ta.select();
      let done=false;
      try { done=document.execCommand('copy'); } catch {}
      ta.remove();
      if(!done) {
        cockpit.showItem('手动复制指令',`<p>复制下方文字，粘贴到工作助手对话中。</p><textarea id="manualCopy" readonly>${esc(t)}</textarea>`);
        $('manualCopy').select();
        return;
      }
    }
    toast(`已复制「${t}」，到工作助手对话里粘贴即可`);
  }

  // 同一读数若在刷新或整分钟切换时再次出现，不从头播放。
  const counters = new WeakMap();
  function countTo(el, value) {
    const n = Number(value);
    if (counters.has(el)) {
      if (value!=null && +el.dataset.num===n && !RM) return;
      cancelAnimationFrame(counters.get(el));
      counters.delete(el);
    }
    const from = Number(el.dataset.num || 0);
    if(value==null || !Number.isFinite(n)) {
      el.textContent='—';
      delete el.dataset.num;
      return;
    }
    el.dataset.num = n;
    if (from===n || RM || !el.isConnected) { el.textContent=fmt(n); return; }
    const start=performance.now();
    const update=t=>{
      const progress=RM ? 1 : Math.max(0,Math.min(1,(t-start)/760));
      const eased=1-Math.pow(1-progress,3);
      el.textContent=fmt(Math.round(from+(n-from)*eased));
      if(progress<1 && el.isConnected) counters.set(el,requestAnimationFrame(update));
      else counters.delete(el);
    };
    update(start);
  }
  function sparkPath(vals, w = 100, h = 24, pad = 2) {
    const v = vals.map(Number).filter(Number.isFinite);
    if (v.length < 2) return null;
    const mn = Math.min(...v), mx = Math.max(...v), rg = mx - mn || 1;
    const pts = v.map((x, i) => [i / (v.length - 1) * w, h - pad - (x - mn) / rg * (h - pad * 2)]);
    const l = 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L');
    return { l, a: `${l} L${w} ${h} L0 ${h} Z`, e: pts[pts.length - 1].map(n => +n.toFixed(1)) };
  }

  // 情报 / 行情 / 技能的中文名与配色
  const D2R = Math.PI / 180;
  const SECTOR_CN = { indonesia: '印尼', global: '全球', china: '中国', property: '地产', mining: '矿产', policy: '政策', fx: '汇率', chamber: '侨社', other: '其他' };
  const SECTOR_COL = { indonesia: 'var(--s5)', global: 'var(--s2)', china: 'var(--s6)', property: 'var(--s1)', mining: 'var(--s3)', policy: 'var(--s4)', fx: 'var(--ink-2)', chamber: 'var(--gold-2)', other: 'var(--ink-3)' };
  const SECTORS = ['indonesia', 'global', 'china', 'property', 'mining', 'policy', 'fx', 'chamber'];
  const IMP_CN = { high: '● 高影响', mid: '值得知道', low: '背景' };
  const TAB_CN = { all: '全部', news: '新闻', industry: '行业' };
  const SKILL_CN = {
    'boss-station':'工作台总览','boss-knowledge':'知识与报表',
    'boss-draft-confirm': '草稿闸门', 'boss-intel-brief': '每日情报', 'boss-investment-memo': '投资备忘录', 'boss-morning-brief': '董事长晨报',
    'boss-schedule': '日程待办', 'boss-wechat-lookup': '微信查询', 'chamber-trilingual-speech': '三语致辞', 'chamber-weekly-digest': '商会周报',
  };
  const md = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? `${+m[2]}/${+m[3]}` : ''; };
  const numFmt = (v) => { const n = Number(v); return Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }) : esc(v); };
  function chgHTML(p, cls = '') {
    if (p == null || !Number.isFinite(Number(p))) return '';
    const dir = p > 0 ? 'up' : p < 0 ? 'down' : 'flat';
    return `<em class="${cls} ${dir}">${p > 0 ? '▲' : p < 0 ? '▼' : '■'}${Math.abs(p).toFixed(2)}%</em>`;
  }
  const metricsEmpty = (m) => !((m?.kpis || []).length || (m?.regions || []).length || Object.keys(m?.trend || {}).length);
  function wxState(w) {
    if (S.ov?.local_only) return { on:false, cls:'off', text:'微信只读通道未接入', short:'未接入' };
    if (!w) return { on: false, cls: 'off', text: '微信：检测中', short: '检测中' };
    if (w.running && !w.key_invalid) return { on: true, cls: 'on', text: '微信只读 · 运行中', short: '运行中' };
    if (w.key_invalid) return { on: false, cls: 'bad', text: '微信密钥失效', short: '密钥失效' };
    if (w.configured) return { on: false, cls: 'warn', text: '微信已配置 · 未运行', short: '未运行' };
    return { on: false, cls: 'off', text: '微信读取未配置', short: '未配置' };
  }
  function bossTitle(b) { return b.boss || b.title || (b.logo === '董' ? '董事长' : '老板'); }
  function greetWord(h) {
    return h < 5 ? '夜深了' : h < 9 ? '早上好' : h < 12 ? '上午好' : h < 14 ? '中午好' : h < 18 ? '下午好' : h < 23 ? '晚上好' : '夜深了';
  }

  // ---------------------------------------------------------------- 顶栏 / 时钟
  function tick() {
    const d = srvNow();
    $('clockTime').textContent = [d.getHours(),d.getMinutes(),d.getSeconds()].map(p2).join(':');
    $('clockDate').textContent = `${d.getFullYear()}年${d.getMonth()+1}月${d.getDate()}日`;
    $('weekday').textContent = '星期'+'日一二三四五六'[d.getDay()];
    const ov = S.ov;
    if (!ov) return;
    const w = ov.wechat || {};
    const up = w.running && w.started_at ? `守护 ${dur(nowS() - w.started_at)}` : `服务 ${dur(nowS() - ov.started_at)}`;
    $('chipUp').lastElementChild.textContent = up;
    if (S.minute !== Math.floor(nowS()/60)) {
      S.minute = Math.floor(nowS()/60);
      renderAgenda(ov);
      renderHero(ov);
    }
    moveNow();
  }

  function renderTop(ov) {
    const b = ov.brand || {};
    $('company').textContent = b.workbench || b.company || '老板工作台';
    document.title = `${b.workbench || b.company || '老板工作台'} · 经营指挥舱`;
    const ws = wxState(ov.wechat);
    $('chipWx').innerHTML = `<i class="dot ${ws.cls}"></i><span>${esc(ws.text)}</span>`;
    $('chipWx').title = ov.wechat?.last_error || ov.wechat?.key_invalid_reason || '';
    $('chipRules').hidden=ov.local_only;
    $('chipRules').lastElementChild.textContent = `规则 ${ov.hooks || 0} 条`;
    $('footVer').textContent = `老板工作台 ${ov.version} · 只读视图 · 写操作请回工作助手对话（草稿闸门）`;
    $('heroEyebrow').textContent = `本机智能经营中枢 · ${ov.version}`;
  }

  // ---------------------------------------------------------------- 主视觉
  function renderGreeting(ov) {
    const b = ov.brand || {};
    $('greet').textContent = `${greetWord(srvNow().getHours())}，${bossTitle(b)}`;
  }
  function renderHero(ov) {
    renderGreeting(ov);
    const w = ov.wechat || {}, ws = wxState(w);
    const pro = ov.proactive || [], urgent = pro.filter(p => p.priority === 'urgent').length;
    const drafts = (ov.pending_drafts || []).length;
    const parts = [];
    if (ov.local_only) parts.push('微信只读通道未接入');
    else if (ws.on) parts.push(`<span class="hl-ok">●</span> 微信只读监听运行中，已守护 <b>${dur(nowS() - w.started_at)}</b>`);
    else if (w.key_invalid) parts.push(`<span class="hl-bad">●</span> 微信密钥已失效，监听暂停`);
    else if (w.configured) parts.push(`<span class="hl-warn">●</span> 微信已配置，但监听没在运行`);
    else parts.push(`<span class="hl-warn">●</span> 微信读取还没配置`);
    const ag = agendaToday(ov);
    if (ag.live) parts.push(`正在进行：<b>${esc(ag.live.title)}</b>`);
    else if (ag.next) parts.push(`今天 <b>${ag.items.length}</b> 场日程，下一场 <b>${esc(ag.next.time)}</b> ${esc(ag.next.title)}`);
    else if (ag.items.length) parts.push(`今天 <b>${ag.items.length}</b> 场日程都已结束`);
    if (ag.overdue) parts.push(`<span class="hl-bad">${ag.overdue} 条待办已逾期</span>`);
    const itl = ov.intel || {};
    if (itl.today_count) parts.push(`今晨情报 <b>${itl.today_count}</b> 条${itl.today_high ? `（<span class="hl-bad">${itl.today_high} 条高影响</span>）` : ''}`);
    if (pro.length) parts.push(`有 <b>${pro.length}</b> 件要紧事待您过目${urgent ? `（<span class="hl-bad">${urgent} 件紧急</span>）` : ''}`);
    else parts.push('暂时没有要紧事');
    parts.push(drafts ? `<b>${drafts}</b> 条草稿等您确认` : '没有待确认的草稿');
    const m = ov.metrics || {};
    if (metricsEmpty(m)) parts.push((ov.data_sources || []).length ? `已登记 <b>${ov.data_sources.length}</b> 个数据源，等待导入` : '经营数据尚未接入');
    else parts.push(`经营指标 <b>${(m.kpis || []).length}</b> 项已就绪`);
    $('heroLine').innerHTML = parts.join('；') + '。';

    const st = (k) => document.querySelector(`.stat[data-k="${k}"] b`);
    countTo(st('msgs'),ws.on ? w.messages_total : null);
    countTo(st('pro'), pro.length);
    countTo(st('drafts'), drafts);
    countTo(st('agenda'),ov.agenda?.error ? null : ag.items.length);
    cockpit.renderOverview(ov);
    $('statMsgsSub').textContent = ov.local_only ? '微信只读通道未接入' : ws.on ? `其中我发出 ${fmt(w.messages_self || 0)} 条` : '微信监听未运行';
    const proTot = Math.max(ov.value?.counts?.proactive || 0, ov.funnel_total?.proactive_count || 0);
    $('statProSub').textContent = ov.local_only ? (urgent ? `${urgent} 件紧急` : '待您过目') : urgent ? `${urgent} 件紧急 · 累计 ${fmt(proTot)}` : `累计筛出 ${fmt(proTot)} 件`;
    $('statAgendaSub').textContent = ov.agenda?.error ? '日程读取失败' : ag.live ? `进行中 · ${ag.live.title}` : ag.next ? `下一场 ${ag.next.time} · ${ag.next.title}`
      : ag.items.length ? '今天的安排都结束了' : (ag.todos ? `${ag.todos} 条待办未办` : '说一句就能记进日程');
  }

  // 数据中枢 SVG：左侧输入 → 本机中枢 → 右侧输出；未接通的节点变暗、连线为虚线
  const YR = [37, 101, 165, 229, 293];
  function hubModel(ov) {
    const w = ov.wechat || {}, ws = wxState(w), m = ov.metrics || {}, ds = ov.data_sources || [];
    const empty = metricsEmpty(m);
    const kc = ov.knowledge?.count || 0, it = ov.intel || {};
    return {
      left: [
        { n: '微信只读', on: ws.on, v: ws.on ? `${fmt(w.messages_total || 0)} 条 · ${w.tracked_chats ?? 0} 会话` : ws.short },
        { n: '联网情报', on: (it.total || 0) > 0, v: it.total ? `今日 ${it.today_count || 0} 条 · ${(it.quotes || []).length} 项行情` : '暂无简报' },
        { n: '经营数据', on: !empty, v: !empty ? `${(m.kpis || []).length} 项指标` : (ds.length ? `${ds.length} 个源 · 待导入` : '等待接入') },
        { n: '知识库', on: kc > 0, v: kc ? `${fmt(kc)} 条` : '空' },
        { n: '提醒规则', on: (ov.hooks || 0) > 0, v: ov.local_only?'未接入':`${ov.hooks || 0} 条启用` },
      ],
      right: [
        { n: '要紧提醒', on: ws.on, v: `${(ov.proactive || []).length} 件待看` },
        { n: '草稿闸门', on: true, v: `${(ov.pending_drafts || []).length} 条待确认` },
        { n: '日程待办', on: true, v: `${agendaToday(ov).items.length} 场 · ${ov.agenda?.todos_open || 0} 待办` },
        { n: '审计留痕', on: true, v: (ov.audit || []).length ? `最近 ${(ov.audit || []).length} 条` : '暂无记录' },
        { n: '晨报简报', on: !!ov.brief?.data_ready, v: ov.brief?.data_ready ? '数据就绪' : '待经营数据' },
      ],
    };
  }
  function renderHub(ov) {
    const md = hubModel(ov);
    if (!changed('hub', md)) return;
    const node = (x, y, it, side, i) => `
      <g class="node ${it.on ? '' : 'off'}" data-side="${side}" data-i="${i}">
        <rect x="${x}" y="${y - 23}" width="128" height="46" rx="11"/>
        <circle class="pip" cx="${x + 15}" cy="${y}" r="3.5"/>
        <text class="nm" x="${x + 27}" y="${y - 3}">${esc(it.n)}</text>
        <text class="vl" x="${x + 27}" y="${y + 14}">${esc(it.v)}</text>
      </g>`;
    let links = '', flows = '';
    md.left.forEach((it, i) => {
      const y = YR[i], d = `M136 ${y} C 200 ${y}, 205 165, 262 165`;
      links += `<path id="hp-l${i}" class="link ${it.on ? '' : 'off'}" d="${d}"/>`;
      if (it.on && !RM) flows += `<path class="flow" d="${d}" style="animation-delay:${-i * .37}s"/>`;
    });
    md.right.forEach((it, i) => {
      const y = YR[i], d = `M378 165 C 435 165, 440 ${y}, 504 ${y}`;
      links += `<path id="hp-r${i}" class="link ${it.on ? '' : 'off'}" d="${d}"/>`;
      if (it.on && !RM) flows += `<path class="flow out" d="${d}" style="animation-delay:${-i * .29}s"/>`;
    });
    $('hub').innerHTML = `
      ${links}${flows}
      <circle class="core-fill" cx="320" cy="165" r="96"/>
      <circle class="core-ring r1" cx="320" cy="165" r="61"/>
      <circle class="core-ring r2" cx="320" cy="165" r="69"/>
      <circle class="core-ring r3" cx="320" cy="165" r="61"/>
      <rect class="core-plate" x="270" y="246" width="100" height="28" rx="9"/>
      <text class="core-t1" x="320" y="265" text-anchor="middle">本机中枢</text>
      ${md.left.map((it, i) => node(8, YR[i], it, 'l', i)).join('')}
      ${md.right.map((it, i) => node(504, YR[i], it, 'r', i)).join('')}`;
    const all = [...md.left, ...md.right], offN = all.filter(x => !x.on).length;
    $('hubNote').textContent = offN ? `${all.length - offN}/${all.length} 已接通 · 虚线 = 待接入` : `${all.length}/${all.length} 全部接通`;
  }
  function pulse(pathId, hot = false, delay = 0) {
    if (RM || document.hidden || !$('hubDialog').open) return;
    const svg = $('hub');
    if (!svg.querySelector('#' + pathId)) return;
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('r', hot ? '4.2' : '3.2');
    c.setAttribute('class', 'pulse' + (hot ? ' hot' : ''));
    c.style.opacity = '0';
    const am = document.createElementNS(NS, 'animateMotion');
    am.setAttribute('dur', '1s');
    am.setAttribute('begin', 'indefinite');
    am.setAttribute('fill', 'freeze');
    const mp = document.createElementNS(NS, 'mpath');
    mp.setAttribute('href', '#' + pathId);
    mp.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#' + pathId);
    am.appendChild(mp);
    c.appendChild(am);
    svg.appendChild(c);
    setTimeout(() => { c.style.opacity = '1'; try { am.beginElement(); } catch { c.remove(); } }, delay);
    setTimeout(() => c.remove(), delay + 1150);
  }

  // ---------------------------------------------------------------- 微信神经流
  function applyMask() {
    document.body.classList.toggle('masked', !S.reveal);
    $('maskBtn').textContent = S.reveal ? '遮罩正文' : '显示正文';
  }
  function toggleMask() {
    S.reveal = !S.reveal;
    try {localStorage.setItem('bw_reveal', S.reveal ? '1' : '0');} catch {}
    applyMask();
    toast(S.reveal ? '已显示消息正文（再次点击即可遮罩）' : '已遮罩消息正文');
  }
  const VERDICT = { ignore: '忽略', archived: '归档', proactive: '要紧' };
  const streamFilter = { stage: '', chat: '' };
  const stageNames = { received: '收到消息', ignore: '噪声过滤', archived: '归档留查', proactive: '要紧事项', filtered: '过滤及归档' };
  function applyStreamFilter(resetScroll = false) {
    const st = $('stream'), { stage, chat } = streamFilter;
    const active = !!(stage || chat);
    let count = 0;
    for (const row of st.querySelectorAll('.msg, .sys')) {
      const verdict = row.dataset.verdict;
      const match = !stage || (stage === 'received' ? verdict !== 'self'
        : stage === 'filtered' ? verdict === 'ignore' || verdict === 'archived' : verdict === stage);
      row.hidden = verdict == null ? active : !match || !!chat && row.dataset.chat !== chat;
      if (!row.hidden && verdict != null) count++;
    }
    $('streamCount').textContent = active ? '本页匹配 ' + count + ' / ' + S.streamN + ' 条' : '本页 ' + S.streamN + ' 条';
    let filters = $('streamFilters');
    if (!filters) {
      st.insertAdjacentHTML('beforebegin', '<div id="streamFilters"><span role="status"></span><button type="button" class="tbtn">清除筛选</button></div>');
      filters = $('streamFilters');
      filters.querySelector('button').onclick = () => {
        streamFilter.stage = streamFilter.chat = '';
        applyStreamFilter(true);
        $('maskBtn').focus({ preventScroll: true });
      };
    }
    filters.hidden = !active;
    filters.firstElementChild.textContent = [stageNames[stage], chat, active && !count && '本页暂无匹配消息'].filter(Boolean).join(' · ');
    for (const button of $('gates').querySelectorAll('[data-stage]')) button.setAttribute('aria-pressed', String(button.dataset.stage === stage));
    for (const button of $('radar').parentElement.querySelectorAll('button[data-chat]')) button.setAttribute('aria-pressed', String(button.dataset.chat === chat));
    if (resetScroll) st.scrollTop = 0;
  }
  function toggleStreamFilter(key, value) {
    streamFilter[key] = streamFilter[key] === value ? '' : value;
    applyStreamFilter(true);
  }
  const MODE_CN = { encrypted_db_storage: '加密库直读', encrypted: '加密库直读', decrypted: '解密目录', decrypted_dir: '解密目录' };
  function msgHTML(e, fresh) {
    const chat = e.chat || '（未知会话）';
    const ch = Array.from(chat.replace(/^[\s\p{P}\p{S}]+/u, ''))[0] || '·';
    const col = AV[hash(chat) % AV.length];
    const tags = [];
    if (e.is_self) tags.push('<span class="tag self">我发出</span>');
    else if (e.verdict) tags.push(`<span class="tag ${esc(e.verdict)}" title="${esc(e.reason)}">${esc(VERDICT[e.verdict] || e.verdict)}</span>`);
    (e.hooks || []).slice(0, 2).forEach(h => tags.push(`<span class="tag hook" title="触发提醒规则">⚡${esc(h)}</span>`));
    const lag = e.lag_ms != null ? `<span class="lag">${Math.round(e.lag_ms)} 毫秒</span>` : '';
    return `<div class="msg ${fresh ? 'new' : ''} v-${esc(e.verdict || 'none')}" data-chat="${esc(chat)}" data-verdict="${e.is_self ? 'self' : esc(e.verdict || 'none')}">
      <span class="t">${hms(e.at)}</span>
      <span class="av ${e.is_group ? 'grp' : ''}" style="background:${col};color:${col}"><span style="color:#0b0d14">${esc(ch)}</span></span>
      <div class="body">
        <div class="who">${esc(chat)}${e.is_group && e.sender ? `<small>${esc(e.sender)}</small>` : ''}</div>
        <div class="txt sens">${esc(e.text || '（非文本消息）')}</div>
      </div>
      <div class="meta">${tags.join('')}${lag}</div>
    </div>`;
  }
  function sysHTML(e) {
    const map = {
      'monitor.started': ['', '微信只读监听已启动'],
      'monitor.stopped': ['', '微信只读监听已停止'],
      'monitor.key_invalid': ['bad', `微信密钥失效：${e.reason || '需要重新授权'}`],
    };
    const [cls, txt] = map[e.kind] || ['', e.kind];
    return `<div class="sys ${cls}"><span>${hms(e.at)}</span><b>${esc(txt)}</b></div>`;
  }
  function streamEmptyHTML() {
    const ov = S.ov;
    if (!ov) return `<div class="stream-empty"><div><div class="wave idle"><i></i><i></i><i></i><i></i><i></i></div><h4>正在连接本机服务…</h4></div></div>`;
    const w = ov.wechat || {}, ws = wxState(w);
    if (ws.on) {
      return `<div class="stream-empty"><div><div class="wave"><i></i><i></i><i></i><i></i><i></i></div>
        <h4>监听中，等待新消息</h4>
        <p>每 ${fmt(w.interval_ms || 0)} 毫秒读取一次本机微信数据库（只读）。新消息会实时出现在这里，并标出研判结果。</p>
        <p>正文默认遮罩，点「显示正文」查看。</p></div></div>`;
    }
    if (ov.local_only) return `<div class="stream-empty"><div>
      <div class="wave idle"><i></i><i></i><i></i><i></i><i></i></div>
      <h4>微信只读通道未接入</h4><p>本机版仅展示您确认收录的消息摘要。</p>
      <a class="inline-route" href="/details.html#feed">查看信息流</a></div></div>`;
    const why = w.key_invalid ? '微信数据库密钥已失效（通常是微信升级或重新登录）。'
      : w.configured ? `监听没在运行${w.last_error ? `：${esc(w.last_error)}` : '。'}`
        : '还没有配置微信只读读取。';
    return `<div class="stream-empty"><div><div class="wave idle"><i></i><i></i><i></i><i></i><i></i></div>
      <h4>${esc(ws.text)}</h4><p>${why}</p>
      <p>登录电脑版微信后，在工作助手里说 <code>重新安装老板工作台</code>，会自动配好；已有数据保留。</p>
      ${w.configured ? '<p>日志：<code>data/logs/backend.log</code></p>' : ''}</div></div>`;
  }
  function refreshStreamEmpty() {
    // 还没有消息时，在系统事件下方保留“等待/未运行”的说明
    const st = $('stream');
    let empty = st.querySelector('.stream-empty');
    if (S.streamN === 0) {
      const html = streamEmptyHTML();
      if (!empty) { st.insertAdjacentHTML('beforeend', html); }
      else if (S.sig.streamEmpty !== html) { empty.outerHTML = html; }
      S.sig.streamEmpty = html;
    } else if (empty) { empty.remove(); S.sig.streamEmpty = ''; }
  }
  function ingest(events, initial) {
    const st = $('stream');
    let gotMsg = false, gotHot = false;
    for (const e of events) {
      if (S.seen.has(e.seq)) continue;
      S.seen.add(e.seq);
      if (e.kind.startsWith('message.')) {
        st.insertAdjacentHTML('afterbegin', msgHTML(e, !initial));
        S.streamN++;
        trackChat(e, !initial);
        if (e.lag_ms != null) { S.lags.push(e.lag_ms); if (S.lags.length > 40) S.lags.shift(); }
        if (!initial && !e.is_self) {
          gotMsg = true;
          const hot = e.verdict === 'proactive';
          if (hot) gotHot = true;
          const t = performance.now();
          if (t - S.lastPulse > 220) {
            S.lastPulse = t;
            pulse('hp-l0', hot);
            if (hot) pulse('hp-r0', true, 950);
            if ((e.hooks || []).length) pulse('hp-l4', false, 120);
          }
          if (hot) toast(`新的要紧事项 · ${e.chat}`);
        }
      } else {
        st.insertAdjacentHTML('afterbegin', sysHTML(e));
        S.sysN++;
        if (!initial) refreshSoon();
      }
    }
    const rows = st.querySelectorAll('.msg, .sys');
    for (let i = 80; i < rows.length; i++) rows[i].remove();
    S.streamN=st.querySelectorAll('.msg').length;
    applyStreamFilter();
    refreshStreamEmpty();
    renderRadar();
    renderTele();
    if (gotMsg) refreshSoon(gotHot ? 300 : 1500);
  }
  async function pump() {
    while (S.ov?.local_only === false) {
      try {
        const r = await getJSON(`/api/wechat/events?after=${S.seq}&wait=20`, 30000);
        if (r.available === false) return;
        const reset = r.seq < S.seq;
        if (reset) S.seen.clear();
        ingest(r.events || [], S.seq === 0 || reset);
        S.seq = r.seq;
        setOnline(true);
      } catch {
        setOnline(false);
        await sleep(5000);
      }
    }
  }

  // ---------------------------------------------------------------- 会话雷达
  function trackChat(e, fresh) {
    const name = e.chat || '（未知会话）';
    const c = S.chats.get(name) || { n: 0, last: 0, grp: !!e.is_group, hot: false, flash: 0 };
    c.last = Math.max(c.last, e.at);
    c.grp = !!e.is_group;
    if (fresh) c.flash = Date.now();
    S.chats.set(name, c);
  }
  async function seedRadar() {
    if (!S.ov?.wechat?.running) return;
    try {
      const r = await getJSON('/api/wechat/chats?limit=24', 8000);
      for (const ch of r.chats || []) {
        const name = ch.chat_name || ch.chat_id;
        if (!name || S.chats.has(name)) continue;
        const lt = Number(ch.last_time) || 0;
        S.chats.set(name, { n: 0, last: lt > 1e9 ? lt : 0, grp: !!ch.is_group, hot: false, flash: 0 });
      }
      renderRadar();
    } catch { /* 监听未启动时 409，忽略 */ }
  }
  function renderRadar() {
    const on = !!S.ov && wxState(S.ov.wechat).on;
    $('radar').classList.toggle('off', !on);
    for (const c of S.chats.values()) { c.n = 0; c.hot = false; }
    for (const row of $('stream').querySelectorAll('.msg')) {
      const c = S.chats.get(row.dataset.chat);
      if (c) { c.n++; c.hot ||= row.dataset.verdict === 'proactive'; }
    }
    const list = [...S.chats.entries()].filter(([, c]) => c.last).sort((a, b) => b[1].last - a[1].last).slice(0, 16);
    const box = $('blips');
    const keep = new Set();
    for (const [name, c] of list) {
      const id = 'b' + hash(name);
      keep.add(id);
      const age = Math.max(0, nowS() - c.last) / 60;            // 分钟
      const r = 14 + 80 * Math.min(1, Math.sqrt(age / 720));     // 越新越靠中心（12 小时外贴边）
      const a = (hash(name) % 360) * Math.PI / 180;
      let el = box.querySelector('#' + id);
      if (!el) { el = document.createElement('button'); el.type = 'button'; el.id = id; box.appendChild(el); }
      el.className = `blip ${c.grp ? 'grp' : ''} ${c.hot ? 'hot' : ''}`;
      if (Date.now() - c.flash < 1500 && el.dataset.flash !== String(c.flash)) {
        el.dataset.flash = String(c.flash);
        void el.offsetWidth;
        el.classList.add('flash');
      }
      el.style.left = (50 + r * Math.cos(a) / 2) + '%';
      el.style.top = (50 + r * Math.sin(a) / 2) + '%';
      el.dataset.chat = name;
      el.setAttribute('aria-pressed', String(streamFilter.chat === name));
      el.onclick = () => toggleStreamFilter('chat', name);
      el.title = `${name} · ${ago(c.last)}`;
    }
    [...box.children].forEach(el => { if (!keep.has(el.id)) el.remove(); });

    const focused = $('radarLegend').contains(document.activeElement) && document.activeElement.dataset.chat;
    const anyN = list.some(([, c]) => c.n);
    const top = [...list].sort((a, b) => (b[1].n - a[1].n) || (b[1].last - a[1].last)).slice(0, 5);
    const mx = Math.max(1, ...top.map(([, c]) => c.n));
    $('radarLegend').innerHTML = top.length ? top.map(([name, c]) => `<li><button type="button" data-chat="${esc(name)}" aria-pressed="${streamFilter.chat === name}" class="${Date.now() - c.flash < 1500 ? 'flash' : ''}">
        <span class="n" title="${esc(name)}">${c.hot ? '<i class="hot-marker" aria-label="要紧事项"></i>' : ''}${esc(name)}</span>
        <span class="c">${anyN ? `${c.n} 条` : ago(c.last)}</span>
        <span class="bar"><i style="width:${anyN ? c.n / mx * 100 : Math.max(8, 100 - Math.min(92, (nowS() - c.last) / 864))}%"></i></span>
      </button></li>`).join('') : `<li><span class="n" style="color:var(--ink-3)">${on ? '等待会话活动…' : S.ov?.local_only?'未接入':'监听未运行'}</span></li>`;
    for (const button of $('radarLegend').querySelectorAll('button')) {
      button.onclick = () => toggleStreamFilter('chat', button.dataset.chat);
      if (button.dataset.chat === focused) button.focus({ preventScroll: true });
    }
    $('radarHint').textContent = list.length ? `${list.length} 个会话 · ${anyN ? '本页条数' : '最近活跃'} · 越靠中心越新` : '近期活跃会话';
  }

  // ---------------------------------------------------------------- 遥测
  function renderTele() {
    const ov = S.ov;
    if (!ov) return;
    const w = ov.wechat || {}, on = wxState(w).on;
    const lag = w.last_lag_ms, unavailable=ov.local_only?'未接入':'监听未运行';
    $('tLag').innerHTML = on && lag != null ? `${fmt(Math.round(lag))}<small>毫秒</small>` : '—';
    const sp = sparkPath(S.lags);
    $('tLagSpark').innerHTML = sp ? `<path class="a" d="${sp.a}"/><path class="l" d="${sp.l}"/>` : '';
    $('tPoll').innerHTML = on ? `${fmt(w.interval_ms || 0)}<small>毫秒</small>` : '—';
    $('tPollSub').textContent = on && w.last_poll_at ? `上次读取 ${ago(w.last_poll_at)}` : unavailable;
    $('tHooks').textContent = ov.local_only ? '—' : fmt(w.hooks_fired || 0);
    $('tHooksSub').textContent = ov.local_only ? '未接入' : `${ov.hooks || 0} 条规则启用`;
    $('tChats').textContent = on && w.tracked_chats != null ? fmt(w.tracked_chats) : '—';
    $('tChatsSub').textContent = on && w.contacts ? `${fmt(w.contacts)} 位联系人` : (on ? '—' : unavailable);
  }

  // ---------------------------------------------------------------- 今日议程（本机日程 / 待办，只读）
  const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const nowMin = () => { const d = srvNow(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
  const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const span = (m) => { m = Math.max(0, Math.round(m)); return m >= 60 ? `${Math.floor(m / 60)} 时 ${p2(m % 60)} 分` : `${m} 分钟`; };
  function agendaToday(ov) {
    const ag = ov?.agenda || {};
    const items = (ag.today || []).filter(x => x.status !== 'cancelled');
    const nm = nowMin();
    let live = null, next = null;
    for (const it of items) {
      if (it.status !== 'planned') continue;
      const s0 = toMin(it.time);
      if (s0 == null) continue;
      const e0 = toMin(it.end) ?? s0 + 60;
      if (s0 <= nm && nm < e0 && !live) live = { ...it, s0, e0 };
      else if (s0 > nm && (!next || s0 < next.s0)) next = { ...it, s0, e0 };
    }
    return { items, live, next, todos: ag.todos_open || 0, overdue: ag.todos_overdue || 0 };
  }
  function itemState(it, nm, clash) {
    if (it.status === 'cancelled') return ['cancelled', '已取消'];
    if (it.status === 'done') return ['done', '已开完'];
    const s0 = toMin(it.time);
    if (s0 == null) return ['', '全天'];
    const e0 = toMin(it.end) ?? s0 + 60;
    if (nm >= e0) return ['past', '已结束'];
    if (nm >= s0) return ['live', `进行中 · 还剩 ${span(e0 - nm)}`];
    if (clash) return ['clash', '⚠ 时间冲突'];
    if (s0 - nm <= 60) return ['soon', `${span(s0 - nm)}后`];
    return ['', `${span(s0 - nm)}后`];
  }
  let rib = null;  // 当前时间轴的起止（分钟），给“现在”指针用
  function moveNow() {
    if (!rib) return;
    const nm = nowMin(), el = $('ribNow'), past = $('ribPast');
    if (!el) return;
    const k = (nm - rib.rs) / (rib.re - rib.rs);
    el.style.display = k >= 0 && k <= 1 ? '' : 'none';
    el.style.left = `${Math.max(0, Math.min(1, k)) * 100}%`;
    const d = srvNow();
    el.firstElementChild.textContent = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    if (past) past.style.width = `${Math.max(0, Math.min(1, k)) * 100}%`;
  }
  function renderAgenda(ov) {
    const ag = ov?.agenda;
    if (!ag) return;
    if (!changed('agenda', [ag.today, ag.week, ag.todos, ag.conflicts, Math.floor(nowMin()), document.documentElement.dataset.theme])) return;
    if (ag.error) { $('dayBody').innerHTML = `<div class="muted">日程读取失败：${esc(ag.error)}</div>`; return; }
    const nm = nowMin();
    const clashIds = new Set((ag.conflicts || []).flat());
    const all = (ag.today || []).slice().sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    const timed = all.filter(x => x.time && x.status !== 'cancelled');
    const allday = all.filter(x => !x.time && x.status !== 'cancelled');
    const A = agendaToday(ov);

    // 下一场
    $('nextUp').innerHTML = A.live ? `<span class="lv">● 进行中</span> ${esc(A.live.title)} · 还剩 <b>${span(A.live.e0 - nm)}</b>`
      : A.next ? `下一场 <b>${esc(A.next.time)}</b> ${esc(A.next.title)} · 还有 <b>${span(A.next.s0 - nm)}</b>`
        : all.length ? '今天的安排都结束了' : '';

    let html = '';
    if (!all.length) {
      rib = null;
      html = `<div class="agenda-empty">
        <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="o" cx="60" cy="60" r="56"/><circle class="f" cx="60" cy="60" r="38"/>
          <path class="h" d="M60 60V38"/><path class="h m" d="M60 60h20"/><circle cx="60" cy="60" r="3" style="fill:var(--gold)"/></svg>
        <div><h4>今天没有登记的日程</h4>
          <p>在工作助手里说 <q>帮我添加日程</q>，这里就会出现当天的时间轴，冲突会标红。</p>
          <p>会议纪要发给我，行动项经您点头后转进右边的待办。${ag.week_count ? `未来 7 天已有 <b>${ag.week_count}</b> 场安排。` : ''}</p></div></div>`;
    } else {
      if (allday.length) html += `<div class="allday">${allday.map(x => `<span>全天 · ${esc(x.title)}</span>`).join('')}</div>`;
      if (timed.length) {
        const ss = timed.map(x => toMin(x.time)), ee = timed.map(x => toMin(x.end) ?? toMin(x.time) + 60);
        let rs = Math.min(8 * 60, Math.floor(Math.min(...ss) / 60) * 60);
        let re = Math.max(20 * 60, Math.ceil(Math.max(...ee) / 60) * 60);
        if (nm >= 6 * 60) { rs = Math.min(rs, Math.floor(nm / 60) * 60); re = Math.max(re, Math.ceil((nm + 1) / 60) * 60); }
        rs = Math.max(0, rs); re = Math.min(24 * 60, re);
        rib = { rs, re };
        const pct = (m) => ((m - rs) / (re - rs) * 100).toFixed(3) + '%';
        const lanes = [];
        const evs = timed.map((x, i) => {
          const s0 = ss[i], e0 = Math.max(ee[i], s0 + 15);
          let ln = lanes.findIndex(end => end <= s0);
          if (ln < 0) { ln = lanes.length; lanes.push(0); }
          lanes[ln] = e0;
          const [st] = itemState(x, nm, clashIds.has(x.id));
          return `<div class="ev k${i % 3} ${st} ${clashIds.has(x.id) ? 'clash' : ''}" style="left:${pct(s0)};width:calc(${pct(e0)} - ${pct(s0)});top:${ln * 34}px"
            title="${esc(`${x.time}${x.end ? '–' + x.end : ''} ${x.title}${x.place ? ' · ' + x.place : ''}`)}"><b>${esc(x.time)}</b> ${esc(x.title)}</div>`;
        }).join('');
        const hrs = (re - rs) / 60, every = hrs > 12 ? 2 : 1;
        let ticks = '', labels = '';
        for (let h = rs / 60; h <= re / 60; h++) {
          const at = pct(h * 60);
          if (h > rs / 60 && h < re / 60) ticks += `<i class="tick" style="left:${at}"></i>`;
          if ((h - rs / 60) % every === 0) labels += `<span class="hl" style="left:${at}">${p2(h)}:00</span>`;
        }
        html += `<div class="ribbon" style="--lanes:${Math.max(1, lanes.length)}">
          <div class="track"><div class="past" id="ribPast"></div>${ticks}${evs}</div>${labels}
          <div class="now" id="ribNow"><span></span></div></div>`;
      } else rib = null;
      html += `<div class="day-list">${all.map(x => {
        const [st, label] = itemState(x, nm, clashIds.has(x.id));
        const sub = [esc(x.place), x.people ? `<span class="sens">${esc(x.people)}</span>` : '', x.note ? `<span class="sens">${esc(x.note)}</span>` : ''];
        return `<div class="de ${st}">
          <span class="tm">${x.time ? `${esc(x.time)}${x.end ? `<small>–${esc(x.end)}</small>` : ''}` : '全天'}</span>
          <span class="pt"></span>
          <div style="min-width:0"><div class="ti">${esc(x.title)}</div>${sub.some(Boolean) ? `<div class="sub">${sub.filter(Boolean).join(' · ')}</div>` : ''}</div>
          <span class="st">${esc(label)}</span></div>`;
      }).join('')}</div>`;
    }
    $('dayBody').innerHTML = html;
    moveNow();

    // 未来 7 天
    const base = new Date(`${ag.date}T00:00:00`);
    const WK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const byDay = {};
    (ag.week || []).forEach(x => { (byDay[x.date] = byDay[x.date] || []).push(x); });
    $('weekStrip').innerHTML = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base); d.setDate(base.getDate() + i);
      const key = ymd(d), list = byDay[key] || [], n = list.length;
      const nm2 = i === 0 ? '今天' : i === 1 ? '明天' : WK[d.getDay()];
      const bars = list.slice(0, 6).map(x => `<i class="${clashIds.has(x.id) ? 'x' : ''}"></i>`).join('');
      return `<button type="button" data-day="${key}" class="wd ${i === 0 ? 'today' : ''} ${n ? '' : 'zero'}" title="${esc(list.map(x => `${x.time || '全天'} ${x.title}`).join('\n'))}">
        <div class="wn"><span>${nm2}</span><span>${d.getMonth() + 1}/${d.getDate()}</span></div>
        <div class="wc">${n}<small>场</small></div><div class="wb">${bars}</div></button>`;
    }).join('');
    $('agendaHint').textContent = ag.week_count ? `未来 7 天 ${ag.week_count} 场 · 只读展示 · 记会改期请在工作助手里说` : '本机日程 · 只读展示 · 记会改期请在工作助手里说';

    // 待办
    const todos = ag.todos || [], today = ag.date;
    $('todoCount').textContent = ag.todos_open || 0;
    $('todoCount').classList.toggle('hot', (ag.todos_overdue || 0) > 0);
    $('todoSum').innerHTML = [
      `未办 <b>${ag.todos_open || 0}</b>`,
      ag.todos_overdue ? `<span class="bad">逾期 <b>${ag.todos_overdue}</b></span>` : '',
      `今天办完 <b>${ag.todos_done_today || 0}</b>`,
    ].filter(Boolean).map(x => `<span>${x}</span>`).join('');
    const dueTxt = (t) => {
      if (!t.due) return '';
      const days = Math.round((new Date(`${t.due}T00:00:00`) - new Date(`${today}T00:00:00`)) / 864e5);
      return days < 0 ? `逾期 ${-days} 天` : days === 0 ? '今天到期' : days === 1 ? '明天到期' : `${+t.due.slice(5, 7)}/${+t.due.slice(8, 10)} 到期`;
    };
    $('todoList').innerHTML = todos.length ? todos.map(t => `<div class="todo ${t.priority === 'high' ? 'high' : ''} ${t.overdue ? 'overdue' : ''} ${t.due === today ? 'today' : ''}">
        <span class="box"></span>
        <div><div class="tt">${t.priority === 'high' ? '<span style="color:var(--gold)">★ </span>' : ''}${esc(t.title)}</div>
          <div class="ts">${esc(t.source || '')}${t.created_at ? ` · ${ago(t.created_at)}记下` : ''} · ${esc(t.id)}</div></div>
        <span class="due">${esc(dueTxt(t))}</span></div>`).join('')
      : `<div class="todo-empty">${emptyIcon}<div>没有待办</div><div class="hint">说 <q>提醒我月底前审完 年度工作计划与预算材料</q> 就会记在这里；办完说一声即可划掉</div></div>`;
  }

  // ---------------------------------------------------------------- 深浅色
  const THEME_KEY = 'boss_workbench_theme';  // 与旧版工作台同一个键，旧的选择会被沿用
  const mqLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  const curTheme = () => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
  const savedTheme = () => { try { const t = localStorage.getItem(THEME_KEY); return t === 'auto' ? null : (t || 'dark'); } catch { return null; } };
  function themeTitle() { $('themeBtn').title = curTheme() === 'dark' ? '切换到浅色' : '切换到深色'; }
  function setTheme(t, origin) {
    if (t === curTheme()) { themeTitle(); return; }
    const apply = () => { document.documentElement.setAttribute('data-theme', t); themeTitle(); };
    if (RM || document.hidden || !document.startViewTransition) { apply(); return; }
    const r = origin && origin.getBoundingClientRect ? origin.getBoundingClientRect() : null;
    const x = r ? r.left + r.width / 2 : innerWidth - 60, y = r ? r.top + r.height / 2 : 30;
    const st = document.documentElement.style;
    st.setProperty('--vx', `${x}px`);
    st.setProperty('--vy', `${y}px`);
    st.setProperty('--vr', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
    document.startViewTransition(apply);
  }
  function toggleTheme(origin) {
    const t = curTheme() === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, t); } catch { /* 忽略 */ }
    setTheme(t, origin || $('themeBtn'));
    toast(t === 'light' ? '已切换到浅色' : '已切换到深色');
  }
  function followSystemTheme() {
    try { localStorage.setItem(THEME_KEY,'auto'); } catch { /* 忽略 */ }
    setTheme(mqLight && mqLight.matches ? 'light' : 'dark', $('themeBtn'));
    toast('深浅色已改为跟随系统');
  }
  if (mqLight) {
    const onSys = (ev) => { if (!savedTheme()) setTheme(ev.matches ? 'light' : 'dark'); };
    if (mqLight.addEventListener) mqLight.addEventListener('change', onSys); else if (mqLight.addListener) mqLight.addListener(onSys);
  }
  themeTitle();


  // ---------------------------------------------------------------- 滚动条（只放本机真实数据）
  const TK_SPEED = 58;  // px/s
  function renderTicker(ov) {
    const it = ov.intel || {}, w = ov.wechat || {}, ws = wxState(w), v = ov.value?.counts || {}, ag = agendaToday(ov);
    const items = [];
    (it.quotes || []).forEach(q => items.push(`<span class="tk q"><b>${esc(q.name)}</b><span class="num">${numFmt(q.value)}</span><span class="u">${esc(q.unit)}</span>${chgHTML(q.change_pct)}<span class="src">${esc(md(q.date))} · ${esc(q.source)}</span></span>`));
    (it.recent || []).slice(0, 10).forEach(x => items.push(`<span class="tk n ${x.impact === 'high' ? 'hi' : ''}"><span class="sec">${esc(SECTOR_CN[x.sector] || '情报')}</span>${esc(x.title)}<span class="src">${esc(x.source)} · ${esc(md(x.published) || md(x.created_at))}</span></span>`));
    if (!items.length) items.push('<span class="tk sys">暂无情报记录</span>');
    items.push(`<span class="tk sys">◆ ${esc(ws.text)}</span>`);
    if (v.seen) items.push(`<span class="tk sys">◆ 累计研判 <span class="num">${fmt(v.seen)}</span> 条消息 · 过滤及归档 <span class="num">${Math.round((v.filtered || 0) / v.seen * 100)}%</span></span>`);
    if (v.proactive) items.push(`<span class="tk sys">◆ 累计筛出要紧事项 <span class="num">${fmt(v.proactive)}</span> 件</span>`);
    items.push(`<span class="tk sys">◆ 今日日程 <span class="num">${ag.items.length}</span> 场 · 待办 <span class="num">${ag.todos}</span> 条${ag.overdue ? ` · 逾期 <span class="num">${ag.overdue}</span> 条` : ''}</span>`);
    const nd = (ov.pending_drafts || []).length;
    items.push(`<span class="tk sys">◆ ${nd ? `<span class="num">${nd}</span> 条草稿等您确认` : '没有待确认的草稿'} · 没确认的永不发出</span>`);
    const unit = items.join('');
    if (S.sig.ticker === unit) return;
    S.sig.ticker = unit;
    const tr = $('tickerTrack'), view = tr.parentElement;
    let frac = 0;
    if (S.tkAnim) {
      const d = S.tkAnim.effect.getTiming().duration;
      frac = d ? ((S.tkAnim.currentTime || 0) % d) / d : 0;
      S.tkAnim.cancel();
      S.tkAnim = null;
    }
    tr.innerHTML = unit;
    const w1 = tr.scrollWidth || 1, reps = Math.max(1, Math.ceil((view.clientWidth || 1) / w1));
    tr.innerHTML = unit.repeat(reps * 2);
    if (RM || !tr.animate) { tr.innerHTML=unit; return; }
    const dist = w1 * reps, dur = dist / TK_SPEED * 1000;
    S.tkAnim = tr.animate([{ transform: 'translateX(0)' }, { transform: `translateX(-${dist}px)` }], { duration: dur, iterations: Infinity });
    S.tkAnim.currentTime = frac * dur;
    if (S.tkHover) S.tkAnim.pause();
  }

  // 累计值取概览。分时统计仅采用有明确日期和数量的记录。
  const resultTypes = [
    ['filtered', '过滤归档', /归档消息摘要|过滤消息/, '消息过滤与归档'],
    ['proactive', '筛出要紧', /主动事项|要紧提醒/, '筛出的关注事项'],
    ['drafts', '起草内容', /^生成草稿$/, '已生成草稿'],
    ['schedule', '记下日程', /^记入日程$/, '已登记日程'],
    ['todos_done', '办结待办', /^完成待办$/, '已完成待办'],
    ['intel', '情报条目', /^录入情报$/, '已收录情报'],
    ['knowledge', '知识条目', /^新增公司资料$/, '现有资料，含内置指南'],
    ['audit', '留痕记录', null, '全部保留的操作记录'],
  ];
  function resultNumbers(ov, items, counts, period, status, missingDates) {
    const c = ov.value?.counts || {}, d = ov.draft_counts || {};
    const drafts = [d.pending,d.confirmed,d.rejected];
    const known = {
      drafts: drafts.every(Number.isFinite) ? drafts.reduce((a,b) => a+b,0) : null,
      schedule: ov.agenda?.total_schedule, intel: ov.intel?.total, knowledge: ov.knowledge?.count,
      audit: ov.audit_count ?? counts.audit, ...c,
    };
    const values = {};
    for (const [key, , , note] of resultTypes) {
      let n = known[key], hint = note;
      if (period !== 'all' || (key === 'todos_done' && n == null)) {
        n = counts[key] || 0;
        hint = key === 'knowledge' ? '新增公司资料' : key === 'audit' ? '有日期的操作记录' : '按保留的操作次数';
        if (key === 'intel') {
          const additions = items.filter(x => x.key === key).map(x => /^新增 (\d+) 条$/.exec(x.row.detail)?.[1]);
          n = additions.every(Boolean) ? additions.reduce((sum,x) => sum + Number(x), 0) : null;
          hint = '按留痕中的新增条数';
        }
        if (key === 'filtered' || key === 'proactive') n = null;
        if (n == null) hint = '无分时统计';
        if (status && n != null) hint = '仅计已加载记录';
        if (period !== 'all' && missingDates.has(key)) {
          n = null;
          hint = '记录缺少日期';
        }
      } else if (n == null) hint = ov.local_only && ['filtered','proactive'].includes(key) ? '微信只读未接入' : '暂无累计统计';
      values[key] = [n,hint];
    }
    return values;
  }
  const periods = {today:'今日', week:'近七天', month:'本月', all:'累计'};
  const results = {period:'all', kind:'audit', rows:[], status:'', source:null};
  function auditDay(stamp) {
    const day = /^(\d{4}-\d{2}-\d{2})(?:[ T]|$)/.exec(stamp)?.[1];
    if (!day) return '';
    const date = new Date(day + 'T00:00:00Z');
    return Number.isFinite(+date) && date.toISOString().slice(0,10) === day ? day : '';
  }
  function renderValue(ov) {
    if (!$('resultRange')) {
      const grid = $('vGrid');
      const bar = document.createElement('div');
      bar.className = 'result-bar';
      bar.innerHTML = `<div id="resultRange" class="seg" role="group" aria-label="统计时段">${Object.entries(periods).map(([key, label]) =>
        `<button type="button" data-period="${key}">${label}</button>`).join('')}</div>`;
      grid.before(bar);
      bar.prepend($('valueHint'));
      grid.innerHTML = resultTypes.map(([key, label, , note]) =>
        `<button type="button" class="vc-cell" data-k="${key}" aria-controls="timeline"><span>${label}</span><b>—</b><em>${note}</em></button>`).join('');
      $('timeline').insertAdjacentHTML('beforebegin','<div id="auditDistribution"></div>');
      $('auditHint').setAttribute('aria-live','polite');
      $('resultRange').onclick = event => {
        const target = event.target.closest('[data-period]');
        if (!target) return;
        results.period = target.dataset.period;
        renderAudit();
      };
      grid.onclick = event => {
        const target = event.target.closest('[data-k]');
        if (!target) return;
        results.kind = results.kind === target.dataset.k ? 'audit' : target.dataset.k;
        renderAudit();
      };
    }
    const recent = ov.audit || [], total = ov.audit_count ?? ov.value?.counts?.audit;
    const source = JSON.stringify([total, recent]);
    if (source === results.source) return;
    results.source = source;
    results.rows = recent;
    results.status = '';
    if (total <= recent.length || (total == null && recent.length < 30)) return;
    results.status = '正在读取完整留痕';
    getJSON('/api/audit').then(({audit}) => {
      if (source !== results.source) return;
      if (!Array.isArray(audit) || audit.length < total) throw Error();
      results.rows = audit;
      results.status = '';
      renderAudit();
    }).catch(() => {
      if (source !== results.source) return;
      results.status = '完整留痕读取失败';
      results.source = null; // 下一次概览刷新时重试
      renderAudit();
    });
  }

  // ---------------------------------------------------------------- 专家团队（读本机安装情况）
  async function loadTeam() {
    try { S.team = await getJSON('/api/team', 8000); renderTeam(S.team); } catch { /* 旧版服务没有这个接口，忽略 */ }
  }
  function renderTeam(t) {
    if (!t || !changed('team', t)) return;
    const ms = t.members || [];
    $('teamTitle').textContent = t.team ? `您的${t.team}` : '您的专家团队';
    const upd = t.installed && t.installed_version && t.version && t.installed_version !== t.version;
    $('teamHint').textContent = !ms.length ? '名单读取失败' : t.installed
      ? `${ms.length} 位专家 · 已在工作助手待命${upd ? ` · 可从 v${t.installed_version} 更新到 v${t.version}` : ''}`
      : `${ms.length} 位专家 · 尚未装进 工作助手`;
    const av = (m) => (m.avatar ? `<img src="${esc(m.avatar)}" alt="" loading="lazy">` : `<span class="ph">${esc(Array.from(m.name || '·')[0])}</span>`);
    $('team').innerHTML = ms.map(m => `<div class="mem ${m.role === 'lead' ? 'lead' : ''}" title="${esc(`${m.name} · ${m.title}`)}">${av(m)}
        <div><div class="mn">${esc(m.name)}</div><div class="mt">${esc(m.title)}${m.role === 'lead' ? ` · 统一调度 ${ms.length - 1} 位成员` : ''}</div></div>
        <i class="st ${t.installed ? 'on' : ''}"></i></div>`).join('');
    const sk = t.skills || [], ok = sk.filter(x => x.installed).length;
    $('skills').innerHTML = sk.length ? `<div class="sk-h">工作助手 技能 <b>${ok}/${sk.length}</b> 已安装${ok < sk.length ? ' · 虚线的在工作助手里说「重新安装老板工作台」即可补上' : ''}</div>`
      + sk.map(x => `<span class="${x.installed ? 'ok' : 'no'}" title="${esc(SKILL_CN[x.name] || "工作台技能")}">${esc(SKILL_CN[x.name] || "工作台技能")}</span>`).join('') : '';
  }

  // ---------------------------------------------------------------- 情报雷达
  function intelEmptyHTML() {
    return `<div class="intel-empty">
      <svg viewBox="0 0 140 140" aria-hidden="true"><circle class="o" cx="70" cy="70" r="66"/><circle class="o" cx="70" cy="70" r="44"/><circle class="o" cx="70" cy="70" r="22"/>
        <path class="o" d="M70 4v132M4 70h132"/><g class="sw"><path d="M70 70 L70 4 A66 66 0 0 1 116.7 23.3 Z"/></g></svg>
      <div><h4>情报库还没有内容</h4>
        <p>录入新闻或行业情报后，这里会显示内容、来源和日期。</p></div></div>`;
  }
  function renderIntel(ov) {
    const it = ov.intel || {};
    if (!changed('intel', [it, S.intelTab])) return;
    if (it.error) { $('intelList').innerHTML = `<div class="muted">情报读取失败：${esc(it.error)}</div>`; return; }
    const lu = it.last_update || {};
    const luTxt = (k, label) => (!lu[k] ? `${label}暂无记录` : `${label} ${String(lu[k]).slice(0, 10) === it.today ? String(lu[k]).slice(11, 16) : md(lu[k])} 更新`);
    $('intelHint').textContent = `${luTxt('news', '新闻简报')} · ${luTxt('industry', '行业情报')} · 公开来源，每条带出处`;

    const all = it.recent || [];
    const list = S.intelTab === 'all' ? all : all.filter(x => x.kind === S.intelTab);
    $('intelTabs').querySelectorAll('button[data-k]').forEach(b => {
      const k = b.dataset.k, n = k === 'all' ? all.length : all.filter(x => x.kind === k).length;
      b.classList.toggle('on', k === S.intelTab);
      b.setAttribute('aria-pressed',String(k===S.intelTab));
      b.textContent = `${TAB_CN[k]}${n ? ` ${n}` : ''}`;
    });
    $('intelList').innerHTML = !it.total ? intelEmptyHTML()
      : !list.length ? `<div class="empty-mini">${emptyIcon}<div>近 3 天没有${S.intelTab === 'news' ? '新闻' : '行业'}条目</div></div>`
        : list.map(x => {
          const href = /^https?:\/\//i.test(x.url || '') ? x.url : '';
          const tag = href ? 'a' : 'div';
          return `<${tag} class="ii ${esc(x.impact || 'mid')}"${href ? ` href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="打开来源网页"` : ''}>
            <div class="it2"><span class="sec" style="color:${SECTOR_COL[x.sector] || 'var(--ink-3)'}">${esc(SECTOR_CN[x.sector] || '其他')}</span>${x.brief_date === it.today ? '<span class="fresh">今日</span>' : ''}<span class="imp">${IMP_CN[x.impact] || ''}</span><span>${x.kind === 'industry' ? '行业' : '新闻'}</span><span class="src">${esc(x.source)} · ${esc(md(x.published) || md(x.created_at))}</span></div>
            <div class="tt">${esc(x.title)}</div>
            ${x.summary ? `<div class="sm">${esc(x.summary)}</div>` : ''}
            ${x.why ? `<div class="why">→ ${esc(x.why)}</div>` : ''}
          </${tag}>`;
        }).join('');

    const qs = it.quotes || [];
    $('quotesHint').textContent = qs.length ? `${qs.length} 项 · 只记有出处和数据日期的数值` : '等待首次记录';
    $('quotes').innerHTML = qs.length ? qs.map(q => {
      const pc = q.change_pct, dir = pc > 0 ? 'up' : pc < 0 ? 'down' : 'flat';
      const sp = sparkPath((q.history || []).map(h => h.value), 92, 30, 3);
      const stale = q.stale_days > 7;
      return `<div class="qt ${dir}" title="${esc(`${q.name}：${(q.history || []).length} 个数据点 · 来源 ${q.source}`)}">
        <div style="min-width:0"><div class="qn">${esc(q.name)}</div><div class="qs ${stale ? 'stale' : ''}">${esc(md(q.date))} · ${esc(q.source)}${stale ? ` · ${q.stale_days} 天前` : ''}</div></div>
        ${sp ? `<svg viewBox="0 0 92 30" preserveAspectRatio="none" aria-hidden="true"><path class="a" d="${sp.a}"/><path class="l" d="${sp.l}"/><circle class="e" cx="${sp.e[0]}" cy="${sp.e[1]}" r="2.2"/></svg>` : '<span></span>'}
        <div class="qv"><b>${numFmt(q.value)}<small>${esc(q.unit)}</small></b>${chgHTML(pc, 'chg')}</div></div>`;
    }).join('') : '<div class="quotes-empty">暂无行情记录。录入数据后可查看走势。</div>';

    const by = it.by_sector_7d || {}, vals = SECTORS.map(k => by[k] || 0), mx = Math.max(0, ...vals);
    const tot7 = Object.values(by).reduce((a, b) => a + b, 0);
    $('sectorHint').textContent = tot7 ? `共 ${tot7} 条` : '暂无';
    const R = 80, pt = (i, r) => { const a = -Math.PI / 2 + i / SECTORS.length * 2 * Math.PI; return [110 + r * Math.cos(a), 110 + r * Math.sin(a)]; };
    const pts = (arr) => arr.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    let g = [0.33, 0.66, 1].map(f => `<polygon class="ring" points="${pts(SECTORS.map((_, i) => pt(i, R * f)))}"/>`).join('');
    SECTORS.forEach((k, i) => {
      const [x, y] = pt(i, R), [lx, ly] = pt(i, R + 16);
      g += `<line class="spoke" x1="110" y1="110" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/><text class="lb" x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle">${vals[i] ? SECTOR_CN[k] : ""}</text>`;
    });
    if (!RM) g += '<g class="sw"><path d="M110 110 L110 30 A80 80 0 0 1 166.6 53.4 Z"/></g>';
    if (mx) {
      const poly = vals.map((v, i) => pt(i, 10 + (R - 10) * v / mx));
      g += `<polygon class="area" points="${pts(poly)}"/>` + poly.map((p, i) => (vals[i] ? `<circle class="pt" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6"/>` : '')).join('');
    }
    $('sectorPolar').innerHTML = g;
    const ord = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6);
    $('sectorLegend').innerHTML = ord.length ? ord.map(([k, n]) => `<li><span>${esc(SECTOR_CN[k] || k)}</span><b>${n}</b>
        <span class="bar"><i style="width:${(n / ord[0][1] * 100).toFixed(0)}%;background:${SECTOR_COL[k] || 'var(--ink-3)'}"></i></span></li>`).join('')
      : '<li><span style="color:var(--ink-3)">近 7 天还没有情报</span></li>';
  }
  $('intelTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b || b.dataset.k === S.intelTab) return;
    S.intelTab = b.dataset.k;
    if (S.ov) renderIntel(S.ov);
  });

  // ---------------------------------------------------------------- 消息研判
  function renderGates(ov) {
    const f = ov.funnel;
    if (!changed('gates', f || null)) return;
    const total = f?.total_seen || 0, filtered = (f?.ignored_count || 0) + (f?.archived_count || 0);
    const pct = n => total ? Math.min(100, Math.max(0, n * 100 / total)) : 0;
    const rows = [
      ['received', total, '仅统计他人发来的消息'],
      ['ignore', f?.ignored_count || 0, '寒暄、广告及重复消息'],
      ['archived', f?.archived_count || 0, '保留供日后查阅'],
      ['proactive', f?.proactive_count || 0, '需关注的消息'],
    ];
    const gates = $('gates');
    const focused = gates.contains(document.activeElement) && document.activeElement.dataset.stage;
    gates.innerHTML = `<button type="button" class="filter-dial" data-stage="filtered" title="过滤与归档条数之和占收到消息的比例" ${f ? '' : 'disabled'}>
      <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="55" class="ticks"/>
        <circle cx="60" cy="60" r="47"/><circle class="rate" cx="60" cy="60" r="47" pathLength="100" stroke-dasharray="${pct(filtered)} 100"/></svg>
      <strong>${total ? Math.round(pct(filtered)) + '%' : '—'}</strong><span>过滤归档率</span></button>` +
      rows.map(([key, n, desc], i) => `<button type="button" class="gate g${i}" data-stage="${key}" ${f ? '' : 'disabled'}>
        <span class="gl"><span>${stageNames[key]}</span><span>${i && total ? Math.round(pct(n)) + '%' : ''}</span></span>
        <span class="gn">${f ? fmt(n) : '—'}</span><span class="gb"><i style="width:${pct(n)}%"></i></span>
        <span class="gd">${desc}</span></button>`).join('');
    for (const button of gates.querySelectorAll('[data-stage]')) {
      button.onclick = () => toggleStreamFilter('stage', button.dataset.stage);
      button.setAttribute('aria-pressed', String(streamFilter.stage === button.dataset.stage));
      if (button.dataset.stage === focused) button.focus({ preventScroll: true });
    }
    const since = f?.since ? serverDate(f.since) : null;
    const period = since ? `自 ${since.getMonth()+1} 月 ${since.getDate()} 日 ${hm(f.since)} 起` : '本次守护';
    $('gatesFoot').innerHTML = f ? `<span>${period} · 各项占收到消息的比例</span><span>过滤及归档 <b>${fmt(filtered)}</b> 条</span><span>点击统计或会话筛选本页消息</span>`
      : '<span>微信只读通道未接入</span><span>暂无研判统计</span>';
    if ($('gateHint')) $('gateHint').textContent = f ? '本次守护 · 只研判、不代发' : '暂无研判统计';
  }

  // ---------------------------------------------------------------- 经营指标
  const SERIES_CN = { revenue: '营收', profit: '利润', cost: '成本', cash: '现金流', cashflow: '现金流', orders: '订单', target: '目标', gmv: '交易总额', sales: '销售额', expense: '费用', margin: '毛利', receivable: '应收', collection: '回款' };
  const LABEL_KEYS = ['months', 'labels', 'periods', 'dates', 'x', 'quarters', 'years'];
  function pickTrend(t) {
    if (!t || typeof t !== 'object') return null;
    const isSeries = (o) => o && typeof o === 'object' && !Array.isArray(o) && Object.values(o).some(Array.isArray);
    if (isSeries(t)) return t;
    for (const v of Object.values(t)) if (isSeries(v)) return v;
    return null;
  }
  // 旧版趋势可单独录入。只保留未被上方报表完整覆盖的序列。
  function supplementaryTrend(tr, rows) {
    if (!tr || !rows.length) return tr;
    const key=LABEL_KEYS.find(k=>Array.isArray(tr[k]));
    if(!key || !tr[key].length) return tr;
    const extra=Object.entries(tr).filter(([name,series])=>{
      if (name===key || !Array.isArray(series)) return false;
      return !rows.some(row=>{
        const title=SERIES_CN[name] || name;
        if(!(row.label||'').includes(title) || !row.periods || series.length!==tr[key].length) return false;
        return series.every((value,i)=>{
          const at=row.periods.indexOf(tr[key][i]);
          return at>=0 && value!=null && Number(value)===row.spark?.[at];
        });
      });
    });
    return extra.length?{[key]:tr[key],...Object.fromEntries(extra)}:null;
  }
  function renderMetrics(ov) {
    const m = ov.metrics || {}, ds = ov.data_sources || [];
    if (!changed('metrics', { m, ds: ds.map(s => s.name + s.kind), knowledge:m.regions?.length?null:ov.knowledge?.count })) return;
    const wrap = $('metricsWrap');
    const visual = cockpit.visualMetrics(ov);
    if (metricsEmpty(m)) {
      $('metricsHint').textContent = ds.length ? `已登记 ${ds.length} 个数据源，等待导入` : '等待接入业务数据';
      const reg = ds.map(s => `<span class="reg">已登记：${esc(s.name)}（${esc(s.kind)}）</span>`).join('');
      wrap.innerHTML = `<div class="card dock">
        <div class="dock-orb"><svg viewBox="0 0 200 200" aria-hidden="true">
          <circle class="o1" cx="100" cy="100" r="92"/><circle class="o2" cx="100" cy="100" r="72"/>
          <circle class="o3" cx="100" cy="100" r="44"/><path class="plus" d="M100 84v32M84 100h32"/>
          <circle class="sat" cx="100" cy="28" r="4"/>
        </svg></div>
        <div>
          <h3>经营数据尚未接入</h3>
          <p>工作台<strong>不会编造任何数字</strong>。想看营收、回款、利润时，直接在工作助手对话里说要接哪个系统，或把报表发给我：我会登记数据源、导入分析并记住口径，这块大屏随即点亮。</p>
          <div class="steps">
            <div class="step"><b>步骤 01</b>在工作助手里说 <q>接入经营数据</q></div>
            <div class="step"><b>步骤 02</b>告诉我系统（企业管理系统 / 财务 / 销售），或直接发来报表</div>
            <div class="step"><b>步骤 03</b>自动分析、记住口径，指标与走势出现在这里</div>
          </div>
          <div class="fmt">${reg}<span>电子表格</span><span>逗号分隔表格</span><span>便携文档</span><span>截图</span><span>企业管理系统</span><span>财务系统</span><span>数据库</span></div>
        </div></div>`;
      return;
    }
    const kpis = m.kpis || [];
    $('metricsHint').textContent = `${kpis.length} 项指标 · 来自本机数据${ds.length ? ` · ${ds.length} 个数据源` : ''}`;
    const tr = supplementaryTrend(pickTrend(m.trend), kpis);
    const regions = (m.regions || []).filter(r => Number.isFinite(parseFloat(String(r.value).replace(/,/g, ''))));
    const parts = [];
    if (tr) parts.push(`<div class="card"><div class="card-head"><h3>经营走势</h3><div class="legend" id="trendLegend"></div></div><div class="chart-wrap" id="trendWrap"></div></div>`);
    if (regions.length) parts.push(`<div class="card"><div class="card-head"><h3>分布</h3><span class="mini">${regions.length} 项</span></div><div class="regions" id="regions"></div></div>`);
    wrap.innerHTML = visual + (parts.length ? `<div class="metric-row" style="${parts.length === 1 ? 'grid-template-columns:1fr' : ''}">${parts.join('')}</div>` : '');
    cockpit.mountMetricGlobe();
    if (tr) renderTrend(tr);
    if (regions.length) renderRegions(regions);
  }
  function renderTrend(tr) {
    const lk = LABEL_KEYS.find(k => Array.isArray(tr[k]));
    const series = Object.entries(tr)
      .filter(([k, v]) => k !== lk && Array.isArray(v) && v.some(x => Number.isFinite(Number(x))))
      .slice(0, 4).map(([k, v]) => ({ k, name: SERIES_CN[k] || k, v: v.map(Number) }));
    if (!series.length) { $('trendWrap').innerHTML = '<p class="muted">走势数据格式无法识别</p>'; return; }
    const n = Math.max(...series.map(s => s.v.length));
    const labels = lk ? tr[lk].map(String) : Array.from({ length: n }, (_, i) => String(i + 1));
    const COL = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
    const W = 640, H = 260, L = 46, R = 14, T = 14, B = 28;
    const all = series.flatMap(s => s.v.filter(Number.isFinite));
    let mn = Math.min(0, ...all), mx = Math.max(...all);
    if (mx === mn) mx = mn + 1;
    const stp = niceStep((mx - mn) / 4);
    mn = Math.floor(mn / stp) * stp;
    mx = Math.ceil(mx / stp) * stp;
    const ticks = [];
    for (let v = mn; v <= mx + stp / 2; v += stp) ticks.push(v);
    const X = (i) => L + (n === 1 ? (W - L - R) / 2 : i / (n - 1) * (W - L - R));
    const Y = (v) => T + (1 - (v - mn) / (mx - mn)) * (H - T - B);
    let g = '<g class="grid">';
    ticks.forEach(v => { g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/>`; });
    g += '</g><g class="ax">';
    ticks.forEach(v => { g += `<text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${compact(v)}</text>`; });
    const every = Math.ceil(n / 12);
    labels.forEach((l, i) => { if (i % every === 0 || i === n - 1) g += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`; });
    g += '</g>';
    let paths = '';
    series.forEach((s, si) => {
      const pts = s.v.map((v, i) => Number.isFinite(v) ? [X(i), Y(v)] : null).filter(Boolean);
      if (pts.length < 1) return;
      const d = 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L');
      if (si === 0 && pts.length > 1) paths += `<path d="${d} L${pts[pts.length - 1][0]} ${Y(Math.max(mn, 0))} L${pts[0][0]} ${Y(Math.max(mn, 0))} Z" fill="url(#gKpi)" opacity=".8"/>`;
      paths += `<path class="ln ${RM ? '' : 'draw'}" pathLength="1" d="${d}" style="stroke:${COL[si]};animation-delay:${si * .2}s"/>`;
      paths += pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="2.6" style="fill:${COL[si]}"/>`).join('');
    });
    $('trendLegend').innerHTML = series.map((s, i) => `<span><i style="background:${COL[i]}"></i>${esc(s.name)}</span>`).join('');
    $('trendWrap').innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}${paths}
      <line class="cross" id="trCross" x1="0" x2="0" y1="${T}" y2="${H - B}" style="display:none"/>
      <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="trHit"/></svg><div class="chart-tip" id="trTip"></div>`;
    const svg = $('trendWrap').querySelector('svg'), tip = $('trTip'), cross = $('trCross');
    $('trHit').addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      const x = (ev.clientX - r.left) / r.width * W;
      const i = Math.max(0, Math.min(n - 1, Math.round((x - L) / ((W - L - R) / Math.max(1, n - 1)))));
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.style.display = '';
      tip.innerHTML = `<div style="color:var(--ink-3);margin-bottom:4px">${esc(labels[i] ?? '')}</div>` +
        series.map((s, si) => `<div><span style="color:${COL[si]}">●</span> ${esc(s.name)} <b>${Number.isFinite(s.v[i]) ? fmt(s.v[i]) : '—'}</b></div>`).join('');
      tip.style.left = (X(i) / W * r.width) + 'px';
      tip.style.top = '40px';
      tip.style.opacity = '1';
    });
    $('trHit').addEventListener('mouseleave', () => { tip.style.opacity = '0'; cross.style.display = 'none'; });
  }
  function renderRegions(regions) {
    const COL = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];
    const vals = regions.map(r => parseFloat(String(r.value).replace(/,/g, '')));
    const mx = Math.max(...vals.map(Math.abs), 1);
    const sorted = regions.map((r, i) => ({ r, v: vals[i] })).sort((a, b) => b.v - a.v);
    $('regions').innerHTML = sorted.map(({ r, v }, i) => `<div class="region">
      <div class="rl"><span>${esc(r.name)}</span><b>${esc(r.value)}${esc(r.unit || '')}</b></div>
      <div class="rb"><i data-w="${Math.abs(v) / mx * 100}" style="background:${esc(r.color || COL[i % COL.length])}"></i></div></div>`).join('');
    requestAnimationFrame(() => requestAnimationFrame(() => $('regions').querySelectorAll('.rb i').forEach(el => { el.style.width = el.dataset.w + '%'; })));
  }

  // ---------------------------------------------------------------- 决策台
  const emptyIcon = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17"/><path d="M13 20.5l5 5 9-10"/></svg>';
  function renderDecisions(ov) {
    const pro = ov.proactive || [], drafts = ov.pending_drafts || [], w = ov.wechat || {};
    if (changed('pro', pro.map(p => [p.id, p.created_at]))) {
      $('proCount').textContent = pro.length;
      $('proCount').classList.toggle('hot', pro.some(p => p.priority === 'urgent'));
      $('proList').innerHTML = pro.length ? pro.slice(0, 12).map(p => `<div class="item ${p.priority === 'urgent' ? 'urgent' : ''}">
          <div class="it"><span class="tag ${p.priority === 'urgent' ? 'urgent' : 'high'}">${p.priority === 'urgent' ? '紧急' : '重要'}</span>
            <span>${esc(p.category || '')}</span><span class="when" title="${esc(p.created_at)}">${ago(p.created_at)}</span></div>
          <div class="ib"><span style="color:var(--ink-2)">${esc(p.conversation)}${p.sender && p.sender !== p.conversation ? ' · ' + esc(p.sender) : ''}：</span><span class="sens">${esc(String(p.content || '').slice(0, 140))}</span></div>
          <div class="ij"><b>研判</b> ${esc(p.judgment || '')}${p.reason ? ' · ' + esc(p.reason) : ''}</div>
        </div>`).join('') + '<div class="hint">处理请在工作助手里说 <q>看看要紧事项</q>，我会给出建议回复（只给你复制，不代发）。</div>'
        : `<div class="empty-mini">${emptyIcon}<div>暂无要紧事项</div><div class="hint">${wxState(w).on ? '微信监听在跑：命中合同、回款、安全等关注词会出现在这里' : '微信监听未运行，要紧事项暂时不会更新'}</div></div>`;
    }
    if (changed('drafts', drafts.map(d => [d.id, d.first_line]))) {
      $('draftCount').textContent = drafts.length;
      $('draftList').innerHTML = drafts.length ? drafts.slice(0, 12).map(d => `<div class="item">
          <div class="it"><span class="id">${esc(d.id)}</span><span>发给 ${esc(d.target || '—')}</span><span class="when" title="${esc(d.created_at)}">${ago(d.created_at)}</span></div>
          <div class="ib sens">${esc(d.first_line)}</div>
          ${d.source ? `<div class="ij">来源：${esc(d.source)}</div>` : ''}
        </div>`).join('') + `<div class="hint">在工作助手里说 <q>确认 ${esc(drafts[0].id)}</q> 或 <q>放弃 ${esc(drafts[0].id)}</q>；没确认的草稿永远不会发出。</div>`
        : `<div class="empty-mini">${emptyIcon}<div>暂无待确认草稿</div><div class="hint">说 <q>帮我拟一段回复</q>，草稿会先停在这里等你确认</div></div>`;
    }
    const b = ov.brief || {};
    if (changed('brief', b)) {
      $('briefAt').textContent = b.generated_at ? String(b.generated_at).slice(11, 16) + ' 生成' : '';
      const sec = (t, body) => `<div class="brief-sec"><h4>${t}</h4>${body}</div>`;
      const focus = (b.today_focus || []);
      const pend = (b.pending_drafts || []);
      const kp = (b.kpi_snapshot || []);
      $('brief').innerHTML = [
        sec('今日关注', focus.length ? `<ul>${focus.map(f => `<li><b>${esc(f.conversation)}</b>：<span class="sens">${esc(f.content)}</span></li>`).join('')}</ul>` : '<div class="muted">暂无需要您关注的事项</div>'),
        sec('今日日程', (b.agenda?.schedule || []).length ? `<ul>${b.agenda.schedule.map(x => `<li><b>${esc(x.time || '全天')}</b> ${esc(x.title)}${x.place ? ` <span style="color:var(--ink-3)">· ${esc(x.place)}</span>` : ''}</li>`).join('')}</ul>` : '<div class="muted">今天没有登记的日程</div>'),
        sec('待您确认', pend.length ? `<ul>${pend.map(d => `<li><b>${esc(d.id)}</b> 发给 ${esc(d.target)}：<span class="sens">${esc(d.first_line)}</span></li>`).join('')}</ul>` : '<div class="muted">没有待确认的草稿</div>'),
        sec('经营快照', kp.length ? `<ul>${kp.map(k => `<li><b>${esc(k.label)}</b> ${esc(k.value)} <span style="color:var(--ink-3)">${esc(k.change || '')}</span></li>`).join('')}</ul>` : `<div class="brief-note">经营数据尚未接入：晨报不会编数字，接入后自动带上。</div>`),
        '<div class="hint">完整晨报：在工作助手里说 <q>给我今天的晨报</q></div>',
      ].join('');
    }
  }

  // ---------------------------------------------------------------- 审计 / 能力
  function auditIcon(a) {
    if (/放弃|驳回|移除/.test(a)) return ['no', '✕'];
    if (/完成待办|开完/.test(a)) return ['ok', '✓'];
    if (/日程|待办/.test(a)) return ['cal', '◷'];
    if (/确认/.test(a)) return ['ok', '✓'];
    if (/数据源|导入|指标/.test(a)) return ['data', '◆'];
    if (/草稿/.test(a)) return ['', '✎'];
    if (/主动|要紧/.test(a)) return ['', '◎'];
    if (/策略|规则|配置/.test(a)) return ['', '⚙'];
    return ['', '•'];
  }
  function renderAudit() {
    const now = srvNow(), today = ymd(now), {period, rows, status} = results;
    const ov = S.ov;
    if (!changed('audit', [today, period, results.kind, rows, status, ov.value?.counts, ov.draft_counts, ov.audit_count,
      ov.agenda?.total_schedule, ov.intel?.total, ov.knowledge?.count, ov.local_only])) return;
    now.setDate(now.getDate() - 6);
    const start = {today, week:ymd(now), month:today.slice(0,8) + '01'}[period];
    const counts = {other:0}, items = [], missingDates = new Set();
    let undated = 0;
    for (const row of rows) {
      const day = auditDay(row.created_at);
      const key = resultTypes.find(([, , re]) => re?.test(row.action))?.[0] || 'other';
      if (!day) { undated++; missingDates.add(key); }
      if (start && (!day || day < start || day > today)) continue;
      counts[key] = (counts[key] || 0) + 1;
      items.push({row, key, day});
    }
    counts.audit = items.length;
    if (!counts[results.kind]) results.kind = 'audit';
    const kind = results.kind;
    const values = resultNumbers(ov, items, counts, period, status, missingDates);
    $('valueHint').textContent = [status ? `${status}，时间线仅含最近 ${rows.length} 条` : '选择成果查看对应留痕',
      undated ? `${undated} 条日期不详${start ? '已排除' : '仅计入累计'}` : ''].filter(Boolean).join(' · ');
    for (const button of $('resultRange').children) {
      const pressed = period === button.dataset.period;
      button.classList.toggle('on', pressed);
      button.setAttribute('aria-pressed', pressed);
    }
    for (const cell of $('vGrid').children) {
      const key = cell.dataset.k;
      const [n, hint] = values[key];
      cell.querySelector('b').textContent = n == null ? '—' : fmt(n);
      cell.querySelector('em').textContent = hint;
      cell.disabled = !counts[key];
      cell.setAttribute('aria-pressed', kind === key);
    }
    const groups = [['filtered','消息归档'], ['proactive','主动事项'], ['drafts','生成草稿'], ['schedule','记入日程'],
      ['todos_done','完成待办'], ['intel','录入情报'], ['knowledge','新增资料'], ['other','其他']].filter(([key]) => counts[key]);
    $('auditDistribution').innerHTML = groups.length ? '<h4>操作分布</h4>' + groups.map(([key, label]) =>
      `<div><span>${label}</span><i><b style="width:${counts[key] / items.length * 100}%"></b></i><strong>${fmt(counts[key])} 次</strong></div>`).join('') : '';
    const visible = kind === 'audit' ? items : items.filter(item => item.key === kind);
    const label = resultTypes.find(([key]) => key === kind)[1];
    const limit = 30;
    $('auditHint').textContent = `${periods[period]} · ${label} ${fmt(visible.length)} 条${visible.length > limit ? '，显示最近 30 条' : ''}`;
    $('timeline').innerHTML = visible.length ? visible.slice(0,limit).map(({row:x, day}) => {
      const [cls, ic] = auditIcon(x.action || '');
      const clock = /[ T](\d\d:\d\d(?::\d\d)?)/.exec(x.created_at)?.[1];
      return `<li><span class="ic ${cls}" aria-hidden="true">${ic}</span>
        <div class="ta">${esc(x.action || '未标明操作')}<small>${day ? [day,clock].filter(Boolean).join(' ') : '日期不详'}</small></div>
        <div class="td sens">${[x.detail, x.actor].filter(Boolean).map(esc).join(' · ')}</div></li>`;
    }).join('') : `<li style="padding-left:0"><div class="empty-mini">${emptyIcon}<div>${status || (periods[period] + '暂无操作记录')}</div></div></li>`;
    $('timeline').scrollTop = 0;
  }
  function renderCaps(ov) {
    const wx = wxState(ov.wechat), docs = ov.knowledge?.count, sources = ov.data_sources?.length;
    const states = [
      ['知识库', docs == null ? '未知' : docs ? '已收录' : '暂无资料', docs == null ? '' : fmt(docs) + ' 条资料', docs > 0],
      ['业务数据源', sources == null ? '未知' : sources ? '已登记' : '待接入', sources == null ? '' : fmt(sources) + ' 个来源', sources > 0],
      ['微信提醒规则', ov.local_only ? '未接入' : ov.hooks == null ? '未知' : ov.hooks ? '已启用' : '未启用', ov.local_only || ov.hooks == null ? '' : fmt(ov.hooks) + ' 条启用', !ov.local_only && ov.hooks > 0],
      ['微信只读', wx.short, wx.on && ov.wechat.tracked_chats != null ? fmt(ov.wechat.tracked_chats) + ' 个会话' : '', wx.on],
    ];
    if (!changed('caps', states)) return;
    $('caps').innerHTML = '<div class="caps">' + states.map(([name, state, note, on]) =>
      `<div class="cap${on ? ' available' : ''}"><h4>${name}</h4><div class="cv">${esc(state)}<small>${esc(note)}</small></div></div>`).join('') +
      '</div><div class="rules"><div>看板只读</div><div>对外草稿需确认</div><div>微信不代发</div><div>操作留痕保存在本机</div></div>';
  }

  // ---------------------------------------------------------------- 刷新
  function setOnline(ok) {
    cockpit.status(ok);
    if (S.online === ok) return;
    S.online = ok;
    $('liveDot').classList.toggle('on', ok && !!S.ov && wxState(S.ov.wechat).on);
    if (!ok) $('footSync').textContent = '与本机服务的连接中断，重试中…';
  }
  async function refresh(manual) {
    try {
      const ov = await getJSON('/api/overview');
      S.skew = ov.now - Date.now() / 1000;
      S.tz = Number.isFinite(ov.tz_offset_min) ? ov.tz_offset_min : null;
      if (S.startedAt && S.startedAt !== ov.started_at) { S.seq = 0; S.seen.clear(); }  // 服务重启过
      S.startedAt = ov.started_at;
      const first = !S.ov;
      S.ov = ov;
      S.minute = Math.floor(nowS()/60);
      renderTop(ov);
      renderHero(ov);
      renderHub(ov);
      renderTicker(ov);
      renderValue(ov);
      renderIntel(ov);
      renderTele();
      renderAgenda(ov);
      renderGates(ov);
      renderMetrics(ov);
      renderDecisions(ov);
      renderAudit(ov);
      renderCaps(ov);
      refreshStreamEmpty();
      renderRadar();
      $('liveDot').classList.toggle('on', wxState(ov.wechat).on);
      $('footSync').textContent = `已同步 ${hms(ov.now)}`;
      setOnline(true);
      tick();
      if (first && ov.local_only === false) { seedRadar(); pump(); }
      if (manual) toast('已刷新');
      return ov;
    } catch (e) {
      setOnline(false);
      if (!S.ov) {
        $('heroLine').innerHTML = '<span class="hl-bad">●</span> 连不上本机服务。请双击桌面「老板工作台」图标，或在工作助手里说「检查工作台」。';
      }
      if (manual) toast('刷新失败：本机服务未响应');
      return null;
    }
  }
  let soonT;
  function refreshSoon(ms = 1500) { clearTimeout(soonT); soonT = setTimeout(() => refresh(), ms); }

  // ---------------------------------------------------------------- 开场自检（每个会话一次）
  async function boot(force) {
    if (S.booting) return;
    const el = $('boot');
    S.booting = true;
    const ov = S.ov;
    const b = ov?.brand || {};
    $('bootLogo').textContent = b.logo || '董';
    $('bootTitle').textContent = b.workbench || b.company || '老板工作台';
    const w = ov?.wechat || {}, ws = wxState(w), m = ov?.metrics || {}, ds = ov?.data_sources || [];
    const steps = ov ? [
      ['连接本机服务', true, `v${ov.version}`],
      ['微信只读通道', ws.on, ws.on ? `${fmt(w.tracked_chats || 0)} 个会话` : ws.short],
      ['联网情报库', (ov.intel?.total || 0) > 0, ov.intel?.total ? `${fmt(ov.intel.total)} 条 · ${(ov.intel.quotes || []).length} 项行情` : '暂无简报'],
      ['专家团队', !!S.team?.installed, S.team?.members?.length ? `${S.team.members.length} 位 · 技能 ${(S.team.skills || []).filter(x => x.installed).length}/${(S.team.skills || []).length}` : '未读取到'],
      ['提醒规则引擎', (ov.hooks || 0) > 0, ov.local_only?'未接入':`${ov.hooks || 0} 条`],
      ['草稿闸门', true, `${(ov.pending_drafts || []).length} 条待确认`],
      ['今日议程', true, (() => { const a = agendaToday(ov); return a.items.length ? `${a.items.length} 场 · ${a.todos} 待办` : (a.todos ? `${a.todos} 条待办` : '今天无日程'); })()],
      ['经营数据', !metricsEmpty(m), !metricsEmpty(m) ? `${(m.kpis || []).length} 项指标` : (ds.length ? `${ds.length} 个源待导入` : '等待接入')],
      ['本机知识库', (ov.knowledge?.count || 0) > 0, `${fmt(ov.knowledge?.count || 0)} 条`],
    ] : [['连接本机服务', false, '未连接']];
    $('bootSteps').innerHTML = steps.map(([t]) => `<li><span class="bi"></span><span>${esc(t)}</span><span class="bv"></span></li>`).join('');
    $('bootBar').style.width = '0';
    el.hidden = false;
    el.classList.remove('out');
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', finish, true);
      el.removeEventListener('click', finish);
      try { sessionStorage.setItem('bw_booted', '1'); } catch { /* 忽略 */ }
      el.classList.add('out');
      setTimeout(() => { el.hidden = true; S.booting = false; }, RM ? 0 : 340);
      revealAll();
    };
    document.addEventListener('keydown', finish, true);
    el.addEventListener('click', finish);
    const lis = $('bootSteps').children;
    for (let i = 0; i < steps.length && !done; i++) {
      lis[i].classList.add('show');
      await sleep(force ? 150 : 50);
      const [, ok, v] = steps[i];
      lis[i].classList.add(ok ? 'ok' : 'pend');
      lis[i].querySelector('.bi').textContent = ok ? '✓' : '○';
      lis[i].querySelector('.bv').textContent = v;
      $('bootBar').style.width = `${(i + 1) / steps.length * 100}%`;
      await sleep(force ? 70 : 20);
    }
    await sleep(force ? 600 : 160);
    finish();
  }
  function revealAll() {
    document.body.classList.add('board-ready');
  }

  // ---------------------------------------------------------------- 交互：光晕 / 倾斜 / 命令面板
  document.addEventListener('pointermove', (e) => {
    if(RM || e.pointerType==='touch')return;
    const c = e.target.closest && e.target.closest('.card');
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', `${e.clientX - r.left}px`);
    c.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });

  const jump = id => () => cockpit.showPage(id,true);
  const toggleFull = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen?.(); }
    catch { toast('无法切换全屏显示'); }
  };
  const SAY = ['今天有什么新闻？', '有哪些最新行情？', '商会这周有什么事？', '谁最近给我发过消息？', '今天有什么要紧事？', '帮我添加日程', '这周怎么安排？', '我还有哪些待办？', '帮我拟一段回复', '给我今天的晨报', '接入经营数据', '群里谁提到回款？'];
  const CMDS = [
    { g: '跳转', t: '今日总览', run: jump('sec-hero') },
    { g: '跳转', t: '专家团队', run: jump('teamPanel') },
    { g: '跳转', t: '今日议程（日程时间轴 / 待办）', run: jump('sec-agenda') },
    { g: '跳转', t: '情报雷达（要闻 / 行情 / 关注分布）', run: jump('sec-intel') },
    { g: '跳转', t: '消息中枢（微信消息 / 筛选 / 会话雷达）', run: jump('sec-live') },
    { g: '跳转', t: '经营指标', run: jump('sec-metrics') },
    { g: '跳转', t: '决策台（要紧事项 / 草稿 / 晨报）', run: jump('sec-decide') },
    { g: '跳转', t: '工作留痕（工作成果 / 审计时间线 / 本机能力）', run: jump('sec-audit') },
    { g: '视图', t: () => (S.reveal ? '遮罩消息正文' : '显示消息正文'), run: toggleMask },
    { g: '视图', t: () => (curTheme() === 'dark' ? '切换到浅色' : '切换到深色'), run: () => toggleTheme() },
    { g: '视图', t: '深浅色跟随系统', run: followSystemTheme },
    { g: '视图', t: '全屏 / 退出全屏', run: toggleFull },
    { g: '视图', t: '立即刷新', run: () => refresh(true) },
    { g: '视图', t: '重播开场自检', run: () => boot(true) },
    ...SAY.map(s => ({ g: '例句', t: `复制到 工作助手：${s}`, run: () => copyText(s) })),
    { g: '链接', t: '打开健康检查', run: () => window.open('/health', '_blank', 'noopener') },
  ];
  let pal = { list: [], i: 0 };
  function palRender() {
    const q = $('paletteInput').value.trim().toLowerCase();
    pal.list = CMDS.filter(c => !q || (typeof c.t === 'function' ? c.t() : c.t).toLowerCase().includes(q) || c.g.includes(q));
    pal.i = Math.max(0, Math.min(pal.i, pal.list.length - 1));
    $('paletteList').innerHTML = pal.list.map((c, i) => `<li role="option" aria-selected="${i===pal.i}" id="option-${i}" class="${i === pal.i ? 'on' : ''}" data-i="${i}">
      <span class="pg">${c.g}</span><span>${esc(typeof c.t === 'function' ? c.t() : c.t)}</span></li>`).join('') || '<li><span class="pg"></span>没有匹配的命令</li>';
    if(pal.list.length) $('paletteInput').setAttribute('aria-activedescendant','option-'+pal.i);
    else $('paletteInput').removeAttribute('aria-activedescendant');
    $('paletteList').querySelector('.on')?.scrollIntoView({block:'nearest',behavior:'instant'});
  }
  function palOpen() {
    const d=$('palette');
    d.hidden=false;
    $('paletteInput').value='';
    pal.i=0;
    palRender();
    d.showModal();
    $('paletteInput').focus();
  }
  function palClose() { $('palette').close(); $('palette').hidden=true; }
  $('palette').addEventListener('close',()=>{$('palette').hidden=true;});
  function palRun(i) { const c = pal.list[i]; palClose(); if (c) c.run(); }
  $('palette').addEventListener('click', (e) => { if (e.target.id === 'palette') palClose(); const li = e.target.closest('li[data-i]'); if (li) palRun(+li.dataset.i); });
  $('paletteInput').addEventListener('input', () => { pal.i = 0; palRender(); });
  $('paletteInput').addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode===229) return;
    if (e.key === 'ArrowDown') { pal.i = Math.min(pal.list.length - 1, pal.i + 1); palRender(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { pal.i = Math.max(0, pal.i - 1); palRender(); e.preventDefault(); }
    else if (e.key === 'Enter') { if (pal.list.length) palRun(pal.i); e.preventDefault(); }
    else if (e.key === 'Escape') { e.preventDefault(); palClose(); }
  });
  document.addEventListener('keydown', (e) => {
    if (!document.querySelector('.board-dialog[open]') && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('palette').hidden ? palOpen() : palClose(); return; }
    if (document.querySelector('dialog[open]') || S.booting || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/input|textarea/i.test(document.activeElement?.tagName || '')) return;
    const k = e.key.toLowerCase();
    if (k === 'm') toggleMask();
    else if (k === 'f') toggleFull();
    else if (k === 'r') refresh(true);
    else if (k === 't') toggleTheme();
  });
  $('themeBtn').addEventListener('click', (e) => toggleTheme(e.currentTarget));
  $('maskBtn').addEventListener('click', toggleMask);

  // ---------------------------------------------------------------- 启动
  applyMask();
  const cockpit=window.mountCockpit({state:S,changed,agendaToday,copy:copyText,refresh,follow:followSystemTheme,
    full:toggleFull,boot,palette:palOpen});
  prefersStill.addEventListener('change', ev=>{
    RM=ev.matches;
    S.sig.ticker='';
    if (S.ov) renderTicker(S.ov);
    if (RM) document.querySelectorAll('.reveal').forEach(el=>el.classList.add('in'));
  });
  let tkRt;
  addEventListener('resize', () => { clearTimeout(tkRt); tkRt = setTimeout(() => { S.sig.ticker = ''; if (S.ov) renderTicker(S.ov); }, 250); });
  tick();
  setInterval(tick, 1000);
  setInterval(() => { renderRadar(); renderTele(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  window.__BW__ = { refresh, boot, state: S, setTheme, toggleTheme };  // 仅供本机调试

  (async () => {
    let wantBoot = !RM && !/[?&]nosplash\b/.test(location.search);
    try { wantBoot = wantBoot && !sessionStorage.getItem('bw_booted'); } catch {}
    if (wantBoot) { $('boot').hidden = false; }
    await Promise.all([refresh(), loadTeam()]);
    // 来自旧书签的分项页仍能到达，保留总览与八个业务页的旧链接。
    if(S.ov?.local_only && /^#(feed|agenda|intel|metrics|knowledge|drafts|team|audit)(?:[?]|$)/.test(location.hash)) {
      location.replace('/details.html'+location.hash);
      return;
    }
    if (wantBoot) boot(false); else revealAll();
    setInterval(() => refresh(), 15000);
    setInterval(loadTeam, 300000);

  })();
})();
