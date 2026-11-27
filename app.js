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
  kbQuery: '',
  busy: false
};

/* ============ 工具函数 ============ */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
/* 云能力是否启用：SDK 就绪 + 已登录会话 */
function isCloud() {
  return typeof CloudBridge !== 'undefined' && CloudBridge.ready() && !!state.cloudSession;
}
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
  if (isCloud()) {
    CloudBridge.addAudit(action, detail, state.cloudSession).catch(e => {
      toast('审计云端保存失败：' + (e.message || '未知错误'));
    });
  }
}

/* ============ 导航 ============ */
const viewTitles = {
  dashboard: ['总览驾驶舱', `${C.brand.date} · 数据更新于 ${C.brand.syncTime}`],
  assistant: ['数字分身', '检索知识库与业务数据，生成草稿经确认后执行'],
  knowledge: ['本地知识库', '文档本地存储，检索可追溯来源'],
  messages: ['消息中心', '企微为主入口 · 个人微信经转发汇入'],
  sources: ['数据接入', '业务系统经适配层统一映射为标准经营字段'],
  connectors: ['业务连接器', '外部系统接入载体 · 所有对外动作走 L2 闸门'],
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
/* 数字滚动：解析 value 中的数字部分，保留前后缀与千分位/小数位 */
function animateNumber(el, raw, duration = 700) {
  const m = String(raw).match(/^(\D*)([\d,]+(?:\.\d+)?)(.*)$/);
  if (!m) { el.textContent = raw; return; }
  const prefix = m[1], numStr = m[2], suffix = m[3];
  const target = parseFloat(numStr.replace(/,/g, ''));
  if (!isFinite(target)) { el.textContent = raw; return; }
  const decimals = (numStr.split('.')[1] || '').length;
  const grouped = numStr.includes(',');
  const fmt = v => {
    let s = v.toFixed(decimals);
    if (grouped) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return prefix + s + suffix;
  };
  const t0 = performance.now();
  el.classList.add('rolling');
  const step = t => {
    const p = Math.min(1, (t - t0) / duration);
    const ease = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(target * ease);
    if (p < 1) requestAnimationFrame(step);
    else el.classList.remove('rolling');
  };
  requestAnimationFrame(step);
}

function renderKPIs() {
  $('kpiGrid').innerHTML = DATA.kpis.map((k, i) => {
    const arrow = k.dir === 'up' ? '↑' : k.dir === 'down' ? '↓' : '';
    const cls = k.dir === 'up' ? 'up' : k.dir === 'down' ? 'down' : '';
    return `<div class="card kpi" style="animation-delay:${i * 45}ms">
      <div class="kpi-label">${k.label}</div>
      <div class="kpi-value" data-raw="${esc(k.value)}">${k.value}</div>
      <div class="kpi-change ${cls}">${arrow} ${k.change}</div>
      <div class="kpi-foot">${k.foot}</div>
    </div>`;
  }).join('');
  $('kpiGrid').querySelectorAll('.kpi-value').forEach((el, i) => {
    setTimeout(() => animateNumber(el, DATA.kpis[i].value), 180 + i * 45);
  });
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
  svg += `<polyline class="chart-line" pathLength="1" points="${pts(rev)}" fill="none" stroke="#C0392B" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  svg += `<polyline class="chart-line lag" pathLength="1" points="${pts(prof)}" fill="none" stroke="#185FA5" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  rev.forEach((v,i) => {
    svg += `<circle class="chart-dot" style="animation-delay:${450 + i * 55}ms" cx="${x(i)}" cy="${y(v)}" r="3" fill="#fff" stroke="#C0392B" stroke-width="1.6"/>`;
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
      <div class="progress-track"><div class="progress-fill" style="width:0%;background:${r.color}" data-w="${r.value}"></div></div>
    </div>`).join('');
  setTimeout(() => {
    $('progressBox').querySelectorAll('.progress-fill').forEach((el, i) => {
      setTimeout(() => { el.style.width = el.dataset.w + '%'; }, i * 90);
    });
  }, 250);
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
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 流式打字：逐字追加，带光标，结束回调 */
function typeText(el, text, speed, done) {
  let i = 0;
  el.innerHTML = '<span class="type-body"></span><span class="stream-caret"></span>';
  const bodyEl = el.firstElementChild;
  const timer = setInterval(() => {
    i++;
    bodyEl.textContent = text.slice(0, i);
    scrollChat();
    if (i >= text.length) {
      clearInterval(timer);
      el.querySelector('.stream-caret')?.remove();
      if (done) done();
    }
  }, speed);
}

/* 编排可视化：步骤逐条点亮 */
async function renderOrchestration(box, steps) {
  box.innerHTML = `<div class="orch">
    <div class="orch-title"><span class="live-dot"></span>分身正在处理 · 过程可见</div>
    <div id="orchSteps">${steps.map(s => `<div class="orch-step"><span class="os-ico"></span><span>${s}</span></div>`).join('')}</div>
  </div>`;
  const rows = box.querySelectorAll('.orch-step');
  for (let i = 0; i < rows.length; i++) {
    rows[i].classList.add('running');
    scrollChat();
    await sleep(220);
    rows[i].classList.remove('running');
    rows[i].classList.add('done');
    rows[i].querySelector('.os-ico').innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6L9 17l-5-5"/></svg>';
    await sleep(80);
  }
  await sleep(160);
}

async function botMessage(question) {
  const q = question.trim();
  if (!q || state.busy) return;
  state.busy = true;
  state.chatCount++;
  const body = $('chatBody');
  body.insertAdjacentHTML('beforeend', `
    <div class="msg user">
      <div class="msg-av">总</div>
      <div class="msg-content"><div class="bubble">${esc(q)}</div><div class="msg-time">${now()}</div></div>
    </div>`);
  $('chatInput').value = '';
  scrollChat();

  const resp = await getResponse(q);
  const steps = ['理解问题意图', '检索本地知识库', '查询业务数据', resp.draft ? '生成回复草稿' : '生成回答'];
  const botId = 'bot-' + Date.now();
  body.insertAdjacentHTML('beforeend', `
    <div class="msg bot" id="${botId}">
      <div class="msg-av">AI</div>
      <div class="msg-content">
        <div id="orch-${botId}"></div>
        <div class="bubble" id="answer-${botId}" style="display:none"></div>
        <div id="extra-${botId}"></div>
      </div>
    </div>`);
  scrollChat();

  await renderOrchestration($('orch-' + botId), steps);
  const answerEl = $('answer-' + botId);
  answerEl.style.display = '';
  typeText(answerEl, resp.answer, 16, () => {
    let html = '';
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
    html += `<div class="msg-time">${now()}</div>`;
    $('extra-' + botId).innerHTML = html;
    renderSession();
    state.busy = false;
    scrollChat();
  });
}

async function getResponse(q) {
  // 按配置中的规则顺序匹配，命中任一关键词即触发（保证 L2 草稿语义稳定）
  for (const rule of C.assistant.rules) {
    if ((rule.match || []).some(k => q.includes(k))) {
      const resp = { answer: rule.answer, sources: rule.sources };
      if (rule.draft) {
        const draft = { id: 'd' + Date.now(), ...rule.draft };
        if (isCloud()) {
          try {
            const row = await CloudBridge.addDraft(draft, state.cloudSession);
            draft.id = row.id;            // 云端数字 id，confirm 用它定位
            draft.cloud = true;
          } catch (e) {
            toast('草稿云端保存失败，已退回本地：' + (e.message || ''));
          }
        }
        state.drafts.push(draft);
        renderPending();
        resp.draft = draft;
      }
      return resp;
    }
  }
  // 未命中规则且已登录 → 云端 LLM 真问答；否则走兜底话术
  if (isCloud() && state.cloudModel) {
    try {
      const system = `你是${C.brand.company}老板的数字分身${C.assistant.botName}。用简洁、专业的中文回答，基于给定信息，不编造数据。涉及对外发消息或审批时，说明你不会直接执行，需要老板确认。`;
      const answer = await CloudBridge.chat(state.cloudModel, system, q);
      return { answer, sources: ['云端 LLM · 免密钥调用'] };
    } catch (e) {
      return { answer: '云端问答暂不可用（' + (e.message || '未知错误') + '），已切换为本地话术。', sources: [] };
    }
  }
  const fb = C.assistant.fallback;
  return { answer: fb.answer, sources: fb.sources };
}

function confirmDraft(id) {
  const idx = state.drafts.findIndex(d => String(d.id) === String(id));
  if (idx < 0) return;
  const d = state.drafts[idx];
  const card = $('draft-' + id);
  if (card) {
    card.querySelector('.draft-actions').remove();
    card.insertAdjacentHTML('beforeend', `<div class="draft-done"><svg width="14" height="14"><use href="#i-check"/></svg>已确认发送 · ${now()}</div>`);
  }
  state.drafts.splice(idx, 1);
  state.msgReplies[d.streamIdx ?? 0] = d.text;
  if (d.cloud && isCloud()) {
    CloudBridge.updateDraftStatus(d.id, 'confirmed').catch(e => toast('草稿状态云端同步失败：' + (e.message || '')));
  }
  addAudit('发送消息', `收件人：${d.target}`);
  renderPending();
  renderStream();
  // 乐观更新：消息流 + 审计最新条目高亮闪烁
  const streamReply = $('streamBody').querySelector('.stream-reply.replied:last-of-type');
  if (streamReply) { streamReply.closest('.stream-item')?.classList.add('flash'); }
  $('auditList').querySelector('.audit-item')?.classList.add('flash');
  toast('草稿已发送，操作已记入审计日志');
}

function rejectDraft(id) {
  const idx = state.drafts.findIndex(d => String(d.id) === String(id));
  if (idx < 0) return;
  const d = state.drafts[idx];
  if (d.cloud && isCloud()) {
    CloudBridge.updateDraftStatus(d.id, 'rejected').catch(e => toast('草稿状态云端同步失败：' + (e.message || '')));
  }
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

/* ============ 数据接入 ============ */
/* 运行态副本：测试连接 / 手动同步只改内存，不写回配置（换客户仍只改 config.js） */
state.sourceRuntime = {};
state.connectorRuntime = {};

function renderSources() {
  const cfg = C.dataSources;
  if (!cfg) return;
  const items = cfg.items || [];
  const count = s => items.filter(i => i.status === s).length;
  const stats = [
    { n: items.length, l: '接入系统' },
    { n: count('connected'), l: '已连接' },
    { n: items.reduce((a, i) => a + (i.fields?.length || 0), 0), l: '标准字段' },
    { n: count('ready') + count('paused'), l: '待接入 / 未启用' }
  ];
  $('sourceStats').innerHTML = stats.map(s => `
    <div class="card kb-stat"><div class="kb-stat-num">${s.n}</div><div class="kb-stat-label">${s.l}</div></div>`).join('');

  $('sourceGrid').innerHTML = items.map((s, i) => {
    const rt = state.sourceRuntime[i] || {};
    const statusText = { connected: '已连接', ready: '待接入', paused: '未启用' }[s.status] || s.status;
    const statusCls = { connected: 'st-ok', ready: 'st-ready', paused: 'st-idle' }[s.status] || 'st-idle';
    const syncTime = rt.sync || s.sync;
    return `<div class="card source-card">
      <div class="source-head">
        <div class="source-icon" style="background:${s.color};color:${s.tc}">${esc(s.short)}</div>
        <div style="min-width:0;flex:1">
          <div class="source-name">${esc(s.name)}</div>
          <div class="source-vendor">${esc(s.vendor)} · ${esc(s.adapter)}</div>
        </div>
        <span class="status-pill ${statusCls}"><i></i>${statusText}</span>
      </div>
      <div class="source-desc">${esc(s.desc)}</div>
      <div class="source-fields">${(s.fields || []).map(f => `<span class="field-chip">${esc(f)}</span>`).join('')}</div>
      <div class="source-meta">
        <div class="stat-line"><span>最近同步</span><span>${esc(syncTime)}</span></div>
        <div class="stat-line"><span>同步频率</span><span>${esc(s.cadence)}</span></div>
        <div class="stat-line"><span>已接入记录</span><span>${esc(s.records)}</span></div>
      </div>
      <div class="source-actions">
        <button class="btn btn-sm" onclick="testSource(${i}, this)">测试连接</button>
        <button class="btn btn-sm btn-primary" onclick="syncSource(${i})" ${s.status !== 'connected' ? 'disabled' : ''}>立即同步</button>
      </div>
    </div>`;
  }).join('');

  $('mappingBody').innerHTML = (cfg.mapping || []).map(m => `
    <div class="map-row">
      <div class="map-field">${esc(m.field)}</div>
      <div class="map-arrow">←</div>
      <div class="map-from">${esc(m.from)}</div>
      <span class="map-adapter">${esc(m.adapter)}</span>
    </div>`).join('');
}

async function testSource(i, btn) {
  const s = (C.dataSources?.items || [])[i];
  if (!s) return;
  if (btn) { btn.disabled = true; btn.textContent = '测试中…'; }
  await sleep(600);
  const ok = s.status === 'connected';
  toast(ok ? `${s.name} 连接正常 · 适配层响应成功` : `${s.name} 尚未启用，需先在后端完成适配器配置`);
  addAudit('测试数据源连接', `${s.name} · ${ok ? '通过' : '未启用'}`);
  if (btn) { btn.disabled = false; btn.textContent = '测试连接'; }
}

function syncSource(i) {
  const s = (C.dataSources?.items || [])[i];
  if (!s || s.status !== 'connected') return;
  state.sourceRuntime[i] = { ...(state.sourceRuntime[i] || {}), sync: now() };
  renderSources();
  addAudit('手动同步数据源', `${s.name} · 已同步至 ${now()}`);
  toast(`${s.name} 已同步，驾驶舱指标已刷新`);
}

/* ============ 业务连接器 ============ */
function renderConnectors() {
  const cfg = C.connectors;
  if (!cfg) return;
  const items = cfg.items || [];
  const count = s => items.filter(i => i.status === s).length;
  const stats = [
    { n: items.length, l: '连接器' },
    { n: count('active'), l: '已启用' },
    { n: count('pending'), l: '待启用' },
    { n: count('fallback'), l: '降级方案' }
  ];
  $('connectorStats').innerHTML = stats.map(s => `
    <div class="card kb-stat"><div class="kb-stat-num">${s.n}</div><div class="kb-stat-label">${s.l}</div></div>`).join('');

  $('connectorGrid').innerHTML = items.map((c, i) => {
    const statusText = { active: '已启用', pending: '待启用', fallback: '降级方案' }[c.status] || c.status;
    const statusCls = { active: 'st-ok', pending: 'st-ready', fallback: 'st-idle' }[c.status] || 'st-idle';
    return `<div class="card connector-card">
      <div class="source-head">
        <div class="source-icon" style="background:${c.color};color:${c.tc}">${esc(c.short.slice(0,2))}</div>
        <div style="min-width:0;flex:1">
          <div class="source-name">${esc(c.name)}</div>
          <div class="source-vendor">${esc(c.phase)} · ${c.official ? '官方接口' : '非官方接口'}</div>
        </div>
        <span class="status-pill ${statusCls}"><i></i>${statusText}</span>
      </div>
      <div class="source-desc">${esc(c.desc)}</div>
      <div class="source-fields">${(c.abilities || []).map(a => `<span class="field-chip">${esc(a)}</span>`).join('')}</div>
      <div class="source-meta">
        <div class="stat-line"><span>覆盖范围</span><span>${esc(c.scope)}</span></div>
        <div class="stat-line"><span>凭证方式</span><span>${esc(c.auth)}</span></div>
        <div class="stat-line"><span>传输方式</span><span>${esc(c.transport)}</span></div>
      </div>
      <div class="source-actions">
        <button class="btn btn-sm" onclick="testConnector(${i})">查看接入状态</button>
      </div>
    </div>`;
  }).join('');

  $('principlesBody').innerHTML = (cfg.principles || []).map((p, i) => `
    <div class="principle-row"><span class="principle-no">${i + 1}</span><span>${esc(p)}</span></div>`).join('');
}

function testConnector(i) {
  const c = (C.connectors?.items || [])[i];
  if (!c) return;
  const msg = {
    active: `${c.name} 已启用 · 出动作经 L2 闸门`,
    pending: `${c.name} 待启用 · 需客户环境授权后开通`,
    fallback: `${c.name} 为降级方案 · 仅人工转发，不碰协议`
  }[c.status] || c.name;
  toast(msg);
  addAudit('查看连接器状态', `${c.name} · ${msg.split(' · ')[0]}`);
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

/* ============ 全局命令面板（Ctrl/⌘ + K） ============ */
const cmdkCommands = [
  { group: '导航', label: '总览驾驶舱', hint: '一屏看清经营', icon: '#i-grid', run: () => goView('dashboard') },
  { group: '导航', label: '数字分身', hint: '自然语言提问', icon: '#i-bot', run: () => goView('assistant') },
  { group: '导航', label: '本地知识库', hint: '检索文档与来源', icon: '#i-book', run: () => goView('knowledge') },
  { group: '导航', label: '消息中心', hint: '企微 / 微信消息流', icon: '#i-msg', run: () => goView('messages') },
  { group: '导航', label: '数据接入', hint: '数据源与字段映射', icon: '#i-database', run: () => goView('sources') },
  { group: '导航', label: '业务连接器', hint: '系统与渠道接入', icon: '#i-plug', run: () => goView('connectors') },
  { group: '导航', label: '审计留痕', hint: '全量操作记录', icon: '#i-shield', run: () => goView('audit') },
  ...DATA.quickQs.map(q => ({ group: '快捷提问', label: q, hint: '向分身提问', icon: '#i-bot', run: () => { goView('assistant'); botMessage(q); } })),
  { group: '操作', label: '打开本地知识库搜索', hint: '聚焦搜索框', icon: '#i-search', run: () => { goView('knowledge'); $('kbSearch').focus(); } },
  { group: '操作', label: '查看待确认草稿', hint: '跳转消息中心', icon: '#i-check', run: () => goView('messages') }
];
let cmdkIndex = 0;
let cmdkFiltered = [];

function goView(v) {
  const item = document.querySelector(`.nav-item[data-view="${v}"]`);
  if (item) item.click();
}
function openCmdk() {
  $('cmdkOverlay').classList.add('open');
  $('cmdkInput').value = '';
  cmdkIndex = 0;
  renderCmdk();
  $('cmdkInput').focus();
}
function closeCmdk() { $('cmdkOverlay').classList.remove('open'); }
function renderCmdk() {
  const q = $('cmdkInput').value.trim().toLowerCase();
  cmdkFiltered = cmdkCommands.filter(c => !q || (c.label + c.hint + c.group).toLowerCase().includes(q));
  const list = $('cmdkList');
  if (!cmdkFiltered.length) {
    list.innerHTML = `<div class="cmdk-empty">没有匹配的命令</div>`;
    return;
  }
  cmdkIndex = Math.max(0, Math.min(cmdkIndex, cmdkFiltered.length - 1));
  let html = '', lastGroup = '';
  cmdkFiltered.forEach((c, i) => {
    if (c.group !== lastGroup) { html += `<div class="cmdk-group">${c.group}</div>`; lastGroup = c.group; }
    html += `<div class="cmdk-item ${i === cmdkIndex ? 'active' : ''}" data-i="${i}">
      <span class="ci-icon"><svg width="14" height="14"><use href="${c.icon}"/></svg></span>
      <span>${c.label}</span><span class="ci-key">${c.hint}</span>
    </div>`;
  });
  list.innerHTML = html;
  list.querySelectorAll('.cmdk-item').forEach(el => {
    el.addEventListener('click', () => runCmd(el.dataset.i));
    el.addEventListener('mouseenter', () => { cmdkIndex = +el.dataset.i; renderCmdk(); });
  });
  list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}
function runCmd(i) {
  const c = cmdkFiltered[i];
  if (!c) return;
  closeCmdk();
  setTimeout(c.run, 60);
}

/* ============ 协作者在线状态轮播 ============ */
function initPresence() {
  const states = [
    `<span class="presence-live"><i></i>2 人在线</span><br><b>李伟</b> 正在查看驾驶舱`,
    `<span class="presence-live"><i></i>2 人在线</span><br><b>王芳</b> 正在检索知识库`,
    `<span class="presence-live"><i></i>2 人在线</span><br><b>李伟</b> 正在审批合同`
  ];
  let i = 0;
  setInterval(() => {
    i = (i + 1) % states.length;
    $('presenceText').innerHTML = states[i];
  }, 4000);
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
  renderSources();
  renderConnectors();
  renderAudit();

  $('quickQs').innerHTML = DATA.quickQs.map((q, i) => `<button onclick="quickAsk(DATA.quickQs[${i}])">${q}</button>`).join('');
  $('sendBtn').addEventListener('click', () => botMessage($('chatInput').value));
  $('chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') botMessage($('chatInput').value); });
  $('kbSearch').addEventListener('input', e => { state.kbQuery = e.target.value; renderDocs(); });

  // 命令面板：Ctrl/⌘ + K 或点击搜索框
  $('cmdTrigger').addEventListener('click', openCmdk);
  $('cmdkOverlay').addEventListener('click', e => { if (e.target === $('cmdkOverlay')) closeCmdk(); });
  $('cmdkInput').addEventListener('input', () => { cmdkIndex = 0; renderCmdk(); });
  $('cmdkInput').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); cmdkIndex = Math.min(cmdkIndex + 1, cmdkFiltered.length - 1); renderCmdk(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cmdkIndex = Math.max(cmdkIndex - 1, 0); renderCmdk(); }
    else if (e.key === 'Enter') { e.preventDefault(); runCmd(cmdkIndex); }
    else if (e.key === 'Escape') closeCmdk();
  });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdk(); }
    else if (e.key === 'Escape' && $('cmdkOverlay').classList.contains('open')) closeCmdk();
    // 数字键 1-9 快速触发当前视图快捷问题（仅在输入框未聚焦时）
    if (/^[1-9]$/.test(e.key) && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      const q = DATA.quickQs[+e.key - 1];
      if (q) { goView('assistant'); botMessage(q); }
    }
  });
  initPresence();
  initCloud();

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

/* ============ 云服务接入 ============ */
function setLoginHint(msg, isErr) {
  const el = $('loginHint');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('err', !!isErr);
}

async function enterCloud(session) {
  state.cloudSession = session;
  // 取一个可用模型作为云端问答模型
  try {
    const models = await CloudBridge.listModels();
    state.cloudModel = models.length ? models[0].id : null;
  } catch (e) {
    state.cloudModel = null;
  }
  // 拉取云端草稿与审计，与本地合并展示
  try {
    const [drafts, audit] = await Promise.all([CloudBridge.listDrafts(), CloudBridge.listAudit()]);
    state.drafts = drafts.map(d => ({
      id: d.id, text: d.text, target: d.target, source: d.source,
      streamIdx: d.message_idx ?? 0, cloud: true,
    }));
    state.audit = audit.map(a => ({
      action: a.action, detail: a.detail,
      time: new Date(a.created_at).toTimeString().slice(0, 5),
    }));
    state.executedCount = audit.length;
    renderPending(); renderStream(); renderAudit(); renderSession();
  } catch (e) {
    toast('云端数据读取失败：' + (e.message || ''));
  }
  const overlay = $('loginOverlay');
  if (overlay) overlay.classList.add('hidden');
  const badge = $('cloudBadge');
  if (badge) badge.style.display = '';
  toast('已登录，云端分身与持久化已启用');
}

async function initCloud() {
  if (!window.CloudBridge || !CloudBridge.init()) {
    // SDK 未加载（如离线/本地演示）→ 隐藏登录入口，纯演示模式
    const overlay = $('loginOverlay');
    if (overlay) overlay.classList.add('hidden');
    return;
  }
  // 品牌套用到登录卡
  $('loginLogo').textContent = C.brand.logo;
  $('loginTitle').textContent = `${C.brand.company} · ${C.brand.workbench}`;

  let session = null;
  try { session = await CloudBridge.getSession(); } catch (e) { session = null; }
  if (session) { await enterCloud(session); return; }

  // 绑定登录交互
  $('sendCodeBtn').addEventListener('click', async () => {
    const phone = $('loginPhone').value.trim();
    if (!/^1\d{10}$/.test(phone)) { setLoginHint('请输入正确的 11 位手机号', true); return; }
    try {
      state.pendingOtp = await CloudBridge.signInWithPhone(phone);
      $('loginStep1').style.display = 'none';
      $('loginStep2').style.display = '';
      setLoginHint('验证码已发送，请输入');
    } catch (e) {
      setLoginHint('发送失败：' + (e.message || '请稍后重试'), true);
    }
  });
  $('verifyBtn').addEventListener('click', async () => {
    const code = $('loginCode').value.trim();
    if (!code || !state.pendingOtp) { setLoginHint('请先获取验证码', true); return; }
    try {
      await CloudBridge.verifyCode(state.pendingOtp, code);
      const s = await CloudBridge.getSession();
      await enterCloud(s);
    } catch (e) {
      setLoginHint('验证失败：' + (e.message || '请检查验证码'), true);
    }
  });
  $('loginSkip').addEventListener('click', () => $('loginOverlay').classList.add('hidden'));
}

init();
