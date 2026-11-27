/* ============ 从标品配置读取数据 ============
 * 换客户只需修改 config.js，本文件无需改动 */
const C = window.CONFIG;
const DATA = {
  kpis: C.metrics.kpis,
  trend: C.metrics.trend,
  regions: C.metrics.regions,
  todos: C.widgets.todos,
  risks: C.widgets.risks,
  focus: C.widgets.focus,
  schedule: C.widgets.schedule,
  docs: C.knowledge.docs,
  stream: C.messages.stream,
  quickQs: C.assistant.quickQs,
  permList: C.assistant.permList
};

/* ============ 状态 ============ */
const state = {
  chatCount: 0,
  executedCount: 0,
  audit: [],
  drafts: [],       // 待确认草稿 {id, text, target}
  msgReplies: {},   // streamIndex -> reply text
  kbFilter: '全部',
  kbQuery: ''
};

/* ============ 工具函数 ============ */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
function now() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2200);
}
function addAudit(action, detail) {
  state.audit.unshift({ action, detail, time: now() });
  state.executedCount++;
  renderAudit();
  renderSession();
}

/* ============ 导航 ============ */
const viewTitles = {
  dashboard: ['总览驾驶舱', `${C.brand.date} · 数据更新于 ${C.brand.syncTime}`],
  assistant: ['数字分身', '检索知识库与业务数据，生成草稿经确认后执行'],
  knowledge: ['本地知识库', '文档本地存储，检索可追溯来源'],
  messages: ['消息中心', '企微为主入口 · 个人微信经转发汇入'],
  audit: ['审计留痕', '全量操作记录，可回溯']
};
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    const v = item.dataset.view;
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    item.classList.add('active');
    document.querySelectorAll('.view').forEach(s => s.classList.remove('active'));
    $('view-' + v).classList.add('active');
    $('pageTitle').textContent = viewTitles[v][0];
    $('pageMeta').textContent = viewTitles[v][1];
  });
});

/* ============ 工作台首页 ============ */
function renderKPIs() {
  $('kpiGrid').innerHTML = DATA.kpis.map(k => {
    const arrow = k.dir === 'up' ? '↑' : k.dir === 'down' ? '↓' : '';
    const cls = k.dir === 'up' ? 'up' : k.dir === 'down' ? 'down' : '';
    return `<div class="card kpi">
      <div class="kpi-label">${k.label}</div>
      <div class="kpi-value">${k.value}</div>
      <div class="kpi-change ${cls}">${arrow} ${k.change}</div>
      <div class="kpi-foot">${k.foot}</div>
    </div>`;
  }).join('');
}

function renderChart() {
  const W = 620, H = 210, padL = 38, padB = 26, padT = 12, padR = 8;
  const rev = DATA.trend.revenue, prof = DATA.trend.profit;
  const maxV = Math.max(1, Math.ceil(Math.max(...rev, ...prof) * 1.1));
  const x = i => padL + i * (W - padL - padR) / (rev.length - 1);
  const y = v => padT + (1 - v / maxV) * (H - padT - padB);
  const pts = arr => arr.map((v,i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const gridVals = Array.from({length:5}, (_,i) => +(i * maxV / 4).toFixed(1));
  let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  gridVals.forEach(g => {
    const gy = y(g);
    svg += `<line x1="${padL}" y1="${gy}" x2="${W-padR}" y2="${gy}" stroke="#E3E6EB" stroke-width="1"/>`;
    svg += `<text x="4" y="${gy+4}" font-size="10" fill="#98A2B3">${g}亿</text>`;
  });
  svg += `<polyline points="${pts(rev)}" fill="none" stroke="#C0392B" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  svg += `<polyline points="${pts(prof)}" fill="none" stroke="#185FA5" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  rev.forEach((v,i) => {
    svg += `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="#fff" stroke="#C0392B" stroke-width="1.6"/>`;
  });
  DATA.trend.months.forEach((m,i) => {
    if (i % 2 === 0) svg += `<text x="${x(i)}" y="${H-6}" font-size="10" fill="#98A2B3" text-anchor="middle">${m}</text>`;
  });
  svg += `<circle cx="${x(rev.length-1)}" cy="${y(rev[rev.length-1])}" r="5" fill="#C0392B"/>`;
  svg += `</svg>`;
  $('trendChart').innerHTML = svg;
}

function renderProgress() {
  $('progressBox').innerHTML = DATA.regions.map(r => `
    <div class="progress-row">
      <div class="progress-label"><span>${r.name}</span><span style="font-weight:500">${r.value}%</span></div>
      <div class="progress-track"><div class="progress-fill" style="width:${r.value}%;background:${r.color}"></div></div>
    </div>`).join('');
}

function renderActionCards() {
  const build = (title, obj) => `
    <div class="action-card-head"><div class="card-title">${title}</div><span class="tag ${obj.tagClass}">${obj.tag}</span></div>
    ${obj.items.map(it => {
      if (typeof it === 'object') return `<div class="list-row"><span class="dot ${obj.dot}"></span><span class="row-time">${it.t}</span><span>${it.v}</span></div>`;
      return `<div class="list-row"><span class="dot ${obj.dot}"></span><span>${it}</span></div>`;
    }).join('')}`;
  $('todoCard').innerHTML = build('待我审批', DATA.todos);
  $('riskCard').innerHTML = build('风险预警', DATA.risks);
  $('focusCard').innerHTML = build('重点事项', DATA.focus);
  $('scheduleCard').innerHTML = build('今日日程', DATA.schedule);
}

/* ============ 数字分身 ============ */
function botMessage(question) {
  const q = question.trim();
  if (!q) return;
  state.chatCount++;
  const body = $('chatBody');
  body.insertAdjacentHTML('beforeend', `
    <div class="msg user">
      <div class="msg-av">总</div>
      <div class="msg-content"><div class="bubble">${esc(q)}</div><div class="msg-time">${now()}</div></div>
    </div>`);
  $('chatInput').value = '';
  scrollChat();

  const typingId = 'typing-' + Date.now();
  body.insertAdjacentHTML('beforeend', `
    <div class="msg bot" id="${typingId}">
      <div class="msg-av">AI</div>
      <div class="msg-content"><div class="bubble typing"><i></i><i></i><i></i></div></div>
    </div>`);
  scrollChat();

  setTimeout(() => {
    const resp = getResponse(q);
    const typ = $(typingId);
    if (typ) typ.remove();
    let html = `
      <div class="msg bot">
        <div class="msg-av">AI</div>
        <div class="msg-content">
          <div class="bubble">${resp.answer}</div>`;
    if (resp.sources) {
      html += `<div class="source-box"><div class="source-label">检索来源 · 本地知识库 / 业务数据</div>
        ${resp.sources.map(s => `<div class="source-item"><b>·</b><span>${s}</span></div>`).join('')}</div>`;
    }
    if (resp.draft) {
      html += `<div class="draft-card" id="draft-${resp.draft.id}">
        <div class="draft-label">◆ 待确认草稿 · L2 确认后发送</div>
        <div class="draft-text">${resp.draft.text}</div>
        <div class="draft-meta">拟发送对象：${resp.draft.target}　·　来源：${resp.draft.source}</div>
        <div class="draft-actions">
          <button class="btn btn-primary btn-sm" onclick="confirmDraft('${resp.draft.id}')">确认发送</button>
          <button class="btn btn-sm" onclick="rejectDraft('${resp.draft.id}')">放弃</button>
        </div>
      </div>`;
    }
    html += `<div class="msg-time">${now()}</div></div></div>`;
    body.insertAdjacentHTML('beforeend', html);
    scrollChat();
    renderSession();
  }, 650);
}

function getResponse(q) {
  // 按配置中的规则顺序匹配，命中任一关键词即触发
  for (const rule of C.assistant.rules) {
    if ((rule.match || []).some(k => q.includes(k))) {
      const resp = { answer: rule.answer, sources: rule.sources };
      if (rule.draft) {
        const id = 'd' + Date.now();
        const draft = { id, ...rule.draft };
        state.drafts.push(draft);
        renderPending();
        resp.draft = draft;
      }
      return resp;
    }
  }
  // 未命中任何规则时走兜底话术
  const fb = C.assistant.fallback;
  return { answer: fb.answer, sources: fb.sources };
}

function confirmDraft(id) {
  const idx = state.drafts.findIndex(d => d.id === id);
  if (idx < 0) return;
  const d = state.drafts[idx];
  const card = $('draft-' + id);
  if (card) {
    card.querySelector('.draft-actions').remove();
    card.insertAdjacentHTML('beforeend', `<div class="draft-done"><svg width="14" height="14"><use href="#i-check"/></svg>已确认发送 · ${now()}</div>`);
  }
  state.drafts.splice(idx, 1);
  state.msgReplies[d.streamIdx ?? 0] = d.text;
  addAudit('发送消息', `收件人：${d.target}`);
  renderPending();
  renderStream();
  toast('草稿已发送，操作已记入审计日志');
}

function rejectDraft(id) {
  const idx = state.drafts.findIndex(d => d.id === id);
  if (idx < 0) return;
  state.drafts.splice(idx, 1);
  const card = $('draft-' + id);
  if (card) {
    card.querySelector('.draft-actions').remove();
    card.insertAdjacentHTML('beforeend', `<div style="font-size:11.5px;color:var(--text-3);margin-top:9px">已放弃该草稿</div>`);
  }
  renderPending();
  toast('已放弃草稿');
}

function scrollChat() {
  const b = $('chatBody');
  b.scrollTop = b.scrollHeight;
}

function renderSession() {
  $('sessionStats').innerHTML = `
    <div class="stat-line"><span>提问轮次</span><span>${state.chatCount}</span></div>
    <div class="stat-line"><span>已执行动作</span><span>${state.executedCount}</span></div>
    <div class="stat-line"><span>待确认草稿</span><span>${state.drafts.length}</span></div>`;
  $('permList').innerHTML = DATA.permList.map(p => `
    <div class="perm-item"><svg class="perm-check" width="15" height="15"><use href="#i-check"/></svg>${p}</div>`).join('');
  renderEfficiency();
}

/* 提效测算：按实际提问轮次累计节省，另给日均/月均预估 */
function renderEfficiency() {
  const e = C.efficiency;
  if (!e) { $('efficiencyCard').style.display = 'none'; return; }
  const perSave = Math.max(0, e.manualMinutes - e.botMinutes);
  const saved = state.chatCount * perSave;
  const daySave = e.dailyQuestions * perSave;
  const monthSave = daySave * 22;
  const fmt = m => m >= 60 ? `${(m / 60).toFixed(1)} 小时` : `${m} 分钟`;
  $('efficiencyBox').innerHTML = `
    <div class="stat-line"><span>本次已节省</span><span style="color:var(--up)">${fmt(saved)}</span></div>
    <div class="stat-line"><span>单次耗时（人工→分身）</span><span>${e.manualMinutes}→${e.botMinutes} 分钟</span></div>
    <div class="stat-line"><span>按日均 ${e.dailyQuestions} 次估算</span><span>每日省 ${fmt(daySave)}</span></div>
    <div class="stat-line"><span>每月（22 工作日）</span><span style="color:var(--up)">${fmt(monthSave)}</span></div>
    <div style="font-size:10.5px;color:var(--text-3);line-height:1.6;margin-top:10px">${e.note}</div>`;
}

/* ============ 知识库 ============ */
function renderKB() {
  const cats = ['全部', ...(C.knowledge.filters || [])];
  $('kbTabs').innerHTML = cats.map(c => `<button class="filter-tab ${state.kbFilter===c?'active':''}" onclick="setKBFilter('${c}')">${c}</button>`).join('');
  const statCats = C.knowledge.stats || [];
  const nums = [DATA.docs.length, ...statCats.map(c => DATA.docs.filter(d => d.cat === c).length)];
  const labels = ['文档总数', ...statCats];
  $('kbStats').innerHTML = nums.map((n,i) => `<div class="card kb-stat"><div class="kb-stat-num">${n}</div><div class="kb-stat-label">${labels[i]}</div></div>`).join('');
  renderDocs();
}
function setKBFilter(c) { state.kbFilter = c; renderKB(); }
function renderDocs() {
  const q = state.kbQuery.toLowerCase();
  const list = DATA.docs.filter(d => {
    const catOk = state.kbFilter === '全部' || d.cat === state.kbFilter;
    const qOk = !q || (d.title + d.desc + d.cat).toLowerCase().includes(q);
    return catOk && qOk;
  });
  $('docGrid').innerHTML = list.length ? list.map(d => `
    <div class="card doc-card">
      <div class="doc-icon" style="background:${d.color};color:${d.tc}">${d.cat.slice(0,2)}</div>
      <div class="doc-title">${d.title}</div>
      <div class="doc-desc">${d.desc}</div>
      <div class="doc-foot"><span>${d.cat}</span><span>${d.meta}</span></div>
    </div>`).join('') : `<div class="empty-hint" style="grid-column:1/-1">没有匹配的文档</div>`;
}

/* ============ 消息中心 ============ */
function renderStream() {
  const replyKeys = Object.keys(state.msgReplies);
  $('streamBody').innerHTML = DATA.stream.map((m, i) => {
    const reply = state.msgReplies[i];
    return `<div class="stream-item">
      <div class="stream-av" style="background:${m.src==='企微'?'var(--down-bg)':'var(--purple-bg)'};color:${m.src==='企微'?'var(--down)':'var(--purple)'}">${m.name.slice(0,1)}</div>
      <div class="stream-main">
        <div class="stream-meta"><span class="stream-name">${m.name}</span><span class="src-tag ${m.srcClass}">${m.src}</span><span class="stream-time">${m.time}</span></div>
        <div class="stream-text">${m.text}</div>
        <div style="font-size:10.5px;color:var(--text-3);margin-top:6px">来源：${m.source}</div>
        ${reply ? `<div class="stream-reply replied"><div class="reply-label">已发送回复 · ${now()}</div>${reply}</div>` : ''}
      </div>
    </div>`;
  }).join('');
  $('navMsgBadge').textContent = DATA.stream.length - replyKeys.length;
  const wecom = DATA.stream.filter(m => m.src === '企微').length;
  const wechat = DATA.stream.filter(m => m.src === '微信').length;
  $('streamSummary').textContent = `企微 ${wecom} · 微信 ${wechat}`;
}

function renderPending() {
  const el = $('pendingDrafts');
  if (!state.drafts.length) {
    el.innerHTML = `<div class="empty-hint">暂无待确认草稿<br><span style="font-size:11px">在数字分身中提出涉及对外动作的请求后会生成草稿</span></div>`;
    return;
  }
  el.innerHTML = state.drafts.map(d => `
    <div class="draft-card" style="margin-top:0;margin-bottom:10px">
      <div class="draft-label">◆ 待确认</div>
      <div class="draft-text">${d.text}</div>
      <div class="draft-meta">发送对象：${d.target}</div>
      <div class="draft-actions">
        <button class="btn btn-primary btn-sm" onclick="confirmDraft('${d.id}')">确认发送</button>
        <button class="btn btn-sm" onclick="rejectDraft('${d.id}')">放弃</button>
      </div>
    </div>`).join('');
}

/* ============ 审计 ============ */
function renderAudit() {
  if (!state.audit.length) {
    $('auditList').innerHTML = `<div class="empty-hint">暂无操作记录</div>`;
    return;
  }
  $('auditList').innerHTML = state.audit.map(a => `
    <div class="audit-item">
      <div class="audit-icon"><svg width="14" height="14"><use href="#i-check"/></svg></div>
      <div><div class="audit-text"><b style="font-weight:500">${a.action}</b> · ${a.detail}</div><div class="audit-time">${a.time} · 经老板确认后执行</div></div>
    </div>`).join('');
}

/* ============ 品牌白标应用 ============ */
function applyBrand() {
  const b = C.brand;
  document.title = `${b.company} · ${b.workbench}（演示）`;
  $('brandLogo').textContent = b.logo;
  $('brandName').textContent = b.company;
  $('brandSub').textContent = b.workbench;
  $('syncSrc').textContent = `${b.dataSources} · ${b.syncTime}`;
  $('pageMeta').textContent = `${b.date} · 数据更新于 ${b.syncTime}`;
  $('greeting').textContent = b.greeting;
  $('dashboardDesc').textContent = b.dashboardDesc;
  document.querySelector('.avatar').textContent = b.bossShort;
  $('botHeadTitle').textContent = `分身 · ${C.assistant.botName}`;
  $('botHeadSub').textContent = C.assistant.botHeadSub;
}

/* ============ 初始化 ============ */
function init() {
  applyBrand();
  renderKPIs();
  renderChart();
  renderProgress();
  renderActionCards();
  renderSession();
  renderKB();
  renderStream();
  renderPending();
  renderAudit();

  $('quickQs').innerHTML = DATA.quickQs.map(q => `<button onclick="quickAsk('${q}')">${q}</button>`).join('');
  $('sendBtn').addEventListener('click', () => botMessage($('chatInput').value));
  $('chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') botMessage($('chatInput').value); });
  $('kbSearch').addEventListener('input', e => { state.kbQuery = e.target.value; renderDocs(); });

  // 初始欢迎消息（来自配置）
  $('chatBody').innerHTML = `
    <div class="msg bot">
      <div class="msg-av">AI</div>
      <div class="msg-content">
        <div class="bubble">${C.assistant.welcome}</div>
        <div class="msg-time">${now()}</div>
      </div>
    </div>`;
}
function quickAsk(q) { botMessage(q); }
init();
