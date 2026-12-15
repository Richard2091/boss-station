/* ============ 从标品配置读取数据 ============
 * 换客户只需修改 config.js，本文件无需改动 */
let C = window.CONFIG;
const DATA = {};
let viewTitles = {};

function syncDataFromConfig() {
  DATA.kpis = C.metrics.kpis;
  DATA.trend = C.metrics.trend;
  DATA.regions = C.metrics.regions;
  DATA.todos = C.widgets.todos;
  DATA.risks = C.widgets.risks;
  DATA.focus = C.widgets.focus;
  DATA.schedule = C.widgets.schedule;
  DATA.docs = C.knowledge.docs;
  DATA.stream = C.messages.stream;
  viewTitles = {
    dashboard: ['总览驾驶舱', `${C.brand.date} · 数据更新于 ${C.brand.syncTime} · 提问请到 WorkBuddy`],
    knowledge: ['本地知识库', '文档本地存储，检索可追溯来源'],
    messages: ['消息中心', '企微为主入口 · 个人微信经转发汇入'],
    sources: ['数据接入', '业务系统经适配层统一映射为标准经营字段'],
    connectors: ['业务连接器', '外部系统接入载体 · 所有对外动作走 L2 闸门'],
    audit: ['审计留痕', '全量操作记录，可回溯']
  };
}
syncDataFromConfig();

/* ============ 状态 ============ */
const state = {
  executedCount: 0,
  audit: [],
  drafts: [],       // 待确认草稿 {id, text, origText, edited, target, source, streamIdx}
  msgReplies: {},   // streamIndex -> reply text
  uploadedDocs: [], // 用户本地上传并解析的真实文件
  proactiveItems: [],
  funnel: { total_seen: 0, ignored_count: 0, archived_count: 0, proactive_count: 0 },
  proactiveMode: 'assist',
  localApiToken: null,
  localBackendReady: false,
  presetKey: 'default',
  trendPeriod: 'month',
  kbFilter: '全部',
  kbQuery: ''
};

/* ============ 工具函数 ============ */
const $ = (id) => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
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
  if (isCloud()) {
    CloudBridge.addAudit(action, detail, state.cloudSession).catch(e => {
      toast('审计云端保存失败：' + (e.message || '未知错误'));
    });
  }
}

/* ============ 导航 ============ */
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
      ${window.FX ? FX.sparkHtml(k, i) : ''}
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

function renderMorningBrief() {
  const box = $('morningBriefCard');
  if (!box) return;
  const k0 = DATA.kpis[0] || { label: '核心营收', value: '—', change: '' };
  const sortedRegions = [...(DATA.regions || [])].sort((a, b) => a.value - b.value);
  const weakRegion = sortedRegions[0];
  const topTodo = (DATA.todos && DATA.todos.items && DATA.todos.items[0]) || '暂无待审批事项';
  const topRisk = (DATA.risks && DATA.risks.items && DATA.risks.items[0]) || '暂无重点风险';
  const fmtItem = it => (typeof it === 'object' ? `${it.t} ${it.v}` : it);

  const chips = [
    {
      k: '经营焦点',
      v: `${k0.label} ${k0.value}（${k0.change}）${weakRegion ? ` · 需关注 ${weakRegion.name} ${weakRegion.value}%` : ''}`,
      q: `请结合当前${k0.label}和${weakRegion ? weakRegion.name : '各区域'}表现做个简要经营点评`,
    },
    {
      k: `待拍板 (${DATA.todos?.tag || '0'})`,
      v: fmtItem(topTodo),
      q: `帮我评估待审批事项「${fmtItem(topTodo)}」以及需要注意的条款`,
    },
    {
      k: `头号风险 (${DATA.risks?.tag || '0'})`,
      v: fmtItem(topRisk),
      q: `展开说说当前风险预警「${fmtItem(topRisk)}」以及应对建议`,
    },
  ];
  state.briefQs = chips.map(ch => ch.q);

  box.innerHTML = `
    <div class="brief-head">
      <div class="brief-title">
        <span>AI 今日晨报 · 已为您划重点</span>
        <span class="brief-badge">点要点 → 复制问题，到 WorkBuddy 粘贴追问</span>
      </div>
      <span class="card-sub">${esc(C.brand.dataSources)} · ${esc(C.brand.syncTime)}</span>
    </div>
    <div class="brief-chips">
      ${chips.map((ch, i) => `
        <button class="brief-chip" type="button" onclick="askInWorkBuddy(state.briefQs[${i}])">
          <span class="brief-chip-k">${esc(ch.k)}</span>
          <span class="brief-chip-v">${esc(ch.v)}</span>
        </button>`).join('')}
    </div>`;
}

function getTrendSeries() {
  const t = DATA.trend;
  if (state.trendPeriod !== 'quarter') {
    return { labels: t.months, revenue: t.revenue, profit: t.profit, unit: '亿' };
  }
  const labels = ['Q1', 'Q2', 'Q3', 'Q4'];
  const revenue = [], profit = [];
  for (let q = 0; q < 4; q++) {
    const rSlice = t.revenue.slice(q * 3, q * 3 + 3);
    const pSlice = t.profit.slice(q * 3, q * 3 + 3);
    revenue.push(+rSlice.reduce((a, b) => a + b, 0).toFixed(2));
    profit.push(+pSlice.reduce((a, b) => a + b, 0).toFixed(3));
  }
  return { labels, revenue, profit, unit: '亿' };
}

function setTrendPeriod(period) {
  state.trendPeriod = period;
  document.querySelectorAll('#trendPeriodSwitch .seg-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.period === period);
  });
  renderChart();
}

function renderChart() {
  const W = 620, H = 210, padL = 42, padB = 26, padT = 12, padR = 12;
  const series = getTrendSeries();
  const rev = series.revenue, prof = series.profit, labels = series.labels;
  const maxV = Math.max(1, Math.ceil(Math.max(...rev, ...prof) * 1.12));
  const denom = Math.max(1, rev.length - 1);
  const x = i => padL + i * (W - padL - padR) / denom;
  const y = v => padT + (1 - v / maxV) * (H - padT - padB);
  const pts = arr => arr.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const gridVals = Array.from({ length: 5 }, (_, i) => +(i * maxV / 4).toFixed(1));
  const hitW = (W - padL - padR) / rev.length;

  let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  gridVals.forEach(g => {
    const gy = y(g);
    svg += `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--border)" stroke-width="1"/>`;
    svg += `<text x="4" y="${gy + 4}" font-size="10" fill="var(--text-3)">${g}${series.unit}</text>`;
  });
  svg += `<line id="chartGuideLine" x1="0" y1="${padT}" x2="0" y2="${H - padB}" stroke="var(--border-strong)" stroke-dasharray="3 3" stroke-width="1" style="display:none"/>`;
  svg += `<polyline class="chart-line" pathLength="1" points="${pts(rev)}" fill="none" stroke="var(--up)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  svg += `<polyline class="chart-line lag" pathLength="1" points="${pts(prof)}" fill="none" stroke="var(--primary)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  rev.forEach((v, i) => {
    svg += `<circle class="chart-dot" style="animation-delay:${360 + i * 45}ms" cx="${x(i)}" cy="${y(v)}" r="3.2" fill="var(--surface)" stroke="var(--up)" stroke-width="1.6"/>`;
    svg += `<circle class="chart-dot" style="animation-delay:${420 + i * 45}ms" cx="${x(i)}" cy="${y(prof[i])}" r="2.8" fill="var(--surface)" stroke="var(--primary)" stroke-width="1.5"/>`;
  });
  labels.forEach((m, i) => {
    if (labels.length <= 6 || i % 2 === 0) {
      svg += `<text x="${x(i)}" y="${H - 6}" font-size="10" fill="var(--text-3)" text-anchor="middle">${esc(m)}</text>`;
    }
  });
  svg += `<circle cx="${x(rev.length - 1)}" cy="${y(rev[rev.length - 1])}" r="5" fill="var(--up)"/>`;
  rev.forEach((_, i) => {
    const hx = Math.max(padL, x(i) - hitW / 2);
    svg += `<rect class="chart-hit" data-idx="${i}" x="${hx.toFixed(1)}" y="${padT}" width="${hitW.toFixed(1)}" height="${H - padT - padB}" fill="transparent" style="cursor:crosshair"/>`;
  });
  svg += `</svg>`;
  $('trendChart').innerHTML = svg;

  const tip = $('chartTooltip');
  const guide = $('chartGuideLine');
  const stage = $('trendChart').closest('.chart-stage');
  $('trendChart').querySelectorAll('.chart-hit').forEach(rect => {
    rect.addEventListener('mouseenter', () => {
      const idx = +rect.dataset.idx;
      const rVal = rev[idx], pVal = prof[idx];
      const margin = rVal > 0 ? ((pVal / rVal) * 100).toFixed(1) : '0.0';
      if (guide) {
        const gx = x(idx).toFixed(1);
        guide.setAttribute('x1', gx);
        guide.setAttribute('x2', gx);
        guide.style.display = '';
      }
      if (tip && stage) {
        tip.innerHTML = `<div class="ct-title">${esc(labels[idx])} 经营数据</div>
          <div class="ct-row"><span>营业收入</span><b>${rVal}${series.unit}</b></div>
          <div class="ct-row"><span>净利润</span><b>${pVal}${series.unit}</b></div>
          <div class="ct-row"><span>净利率</span><b>${margin}%</b></div>`;
        const pct = x(idx) / W;
        const left = pct > 0.68 ? (pct * stage.clientWidth - 150) : (pct * stage.clientWidth + 12);
        tip.style.left = Math.max(8, left) + 'px';
        tip.style.top = '14px';
        tip.classList.add('show');
      }
    });
  });
  $('trendChart').addEventListener('mouseleave', () => {
    if (tip) tip.classList.remove('show');
    if (guide) guide.style.display = 'none';
  });
}

function renderProgress() {
  if ($('regionsTitle')) $('regionsTitle').textContent = C.metrics.regionsTitle || '目标达成率';
  if ($('regionsSub')) $('regionsSub').textContent = C.metrics.regionsSub || '第四季度 · 按大区';
  $('progressBox').innerHTML = DATA.regions.map(r => {
    const q = `分析一下${r.name}当前达成率（${r.value}%）的表现、差距原因和建议动作`;
    return `
    <div class="progress-row clickable" onclick="askInWorkBuddy('${esc(q).replace(/'/g, '&#39;')}')">
      <div class="progress-label"><span>${esc(r.name)}<span class="progress-hint">复制去问 WorkBuddy</span></span><span style="font-weight:500">${r.value}%</span></div>
      <div class="progress-track"><div class="progress-fill" style="width:0%;background:${r.color}" data-w="${r.value}"></div></div>
    </div>`;
  }).join('');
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
      const label = typeof it === 'object' ? `${it.t} ${it.v}` : it;
      const askText = `请帮我分析一下${title}里的「${label}」`;
      if (typeof it === 'object') return `<div class="list-row clickable" onclick="askInWorkBuddy('${esc(askText).replace(/'/g, '&#39;')}')"><span class="dot ${obj.dot}"></span><span class="row-time">${esc(it.t)}</span><span>${esc(it.v)}</span></div>`;
      return `<div class="list-row clickable" onclick="askInWorkBuddy('${esc(askText).replace(/'/g, '&#39;')}')"><span class="dot ${obj.dot}"></span><span>${esc(it)}</span></div>`;
    }).join('')}`;
  $('todoCard').innerHTML = build('待我审批', DATA.todos);
  $('riskCard').innerHTML = build('风险预警', DATA.risks);
  $('focusCard').innerHTML = build('重点事项', DATA.focus);
  $('scheduleCard').innerHTML = build('今日日程', DATA.schedule);
}

/* 工作台只做浏览：想追问就把问题复制到 WorkBuddy（WorkBuddy 就是老板的助理） */
async function askInWorkBuddy(question) {
  const q = String(question || '').trim();
  if (!q) return;
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(q);
      copied = true;
    }
  } catch (e) {}
  toast(copied ? '已复制问题 · 到 WorkBuddy 粘贴即可让专家解读' : `请到 WorkBuddy 里问：${q}`);
}

/* ============ 草稿 L2 闸门（WorkBuddy 起草 → 老板在这里或 WorkBuddy 里确认） ============ */
function updateDraftText(id, val, originEl) {
  const d = state.drafts.find(x => String(x.id) === String(id));
  if (!d) return;
  d.text = val;
  d.edited = val !== d.origText;
  document.querySelectorAll(`.draft-editor[data-draft-id="${id}"]`).forEach(el => {
    if (el !== originEl && el.value !== val) el.value = val;
  });
}

async function confirmDraft(id) {
  const idx = state.drafts.findIndex(d => String(d.id) === String(id));
  if (idx < 0) return;
  const d = state.drafts[idx];
  const finalText = (d.text || '').trim();
  if (!finalText) { toast('草稿内容不能为空'); return; }
  if (d.backend) {
    if (d.edited) { toast('本机草稿暂不支持改字：请在 WorkBuddy 里让它按新措辞重拟'); return; }
    try {
      await localFetch(`/api/drafts/${d.backendId}/confirm`, { method: 'POST', body: '{}' });
    } catch (e) {
      toast('确认失败：' + (e.message || '本机后端不可用'));
      return;
    }
    await syncRealtimeFromBackend();
    toast('已确认 · WorkBuddy 会按这版发出，并记入审计');
    return;
  }
  d.text = finalText;
  state.drafts.splice(idx, 1);
  state.msgReplies[d.streamIdx ?? 0] = finalText;
  if (d.cloud && isCloud()) {
    CloudBridge.updateDraftStatus(d.id, 'confirmed', finalText).catch(e => toast('草稿状态云端同步失败：' + (e.message || '')));
  }
  addAudit('确认草稿', `收件人：${d.target}${d.edited ? '（已微调措辞）' : ''}`);
  renderPending();
  renderStream();
  $('auditList').querySelector('.audit-item')?.classList.add('flash');
  toast(d.edited ? '已按修改后文案确认，并记入审计日志' : '草稿已确认，操作已记入审计日志');
}

async function rejectDraft(id) {
  const idx = state.drafts.findIndex(d => String(d.id) === String(id));
  if (idx < 0) return;
  const d = state.drafts[idx];
  if (d.backend) {
    try {
      await localFetch(`/api/drafts/${d.backendId}/reject`, { method: 'POST', body: '{}' });
    } catch (e) {
      toast('操作失败：' + (e.message || '本机后端不可用'));
      return;
    }
    await syncRealtimeFromBackend();
    toast('已放弃草稿');
    return;
  }
  if (d.cloud && isCloud()) {
    CloudBridge.updateDraftStatus(d.id, 'rejected').catch(e => toast('草稿状态云端同步失败：' + (e.message || '')));
  }
  state.drafts.splice(idx, 1);
  renderPending();
  toast('已放弃草稿');
}

/* ============ 知识库与本地文件解析 ============ */
function allDocs() {
  return [...state.uploadedDocs, ...DATA.docs];
}

function renderKB() {
  const docs = allDocs();
  const baseFilters = C.knowledge.filters || [];
  const cats = ['全部', ...(state.uploadedDocs.length ? ['本地上传'] : []), ...baseFilters];
  if (!cats.includes(state.kbFilter)) state.kbFilter = '全部';
  $('kbTabs').innerHTML = cats.map(c => `<button class="filter-tab ${state.kbFilter===c?'active':''}" onclick="setKBFilter('${esc(c)}')">${esc(c)}</button>`).join('');
  const statCats = C.knowledge.stats || [];
  const nums = [docs.length, ...statCats.map(c => docs.filter(d => d.cat === c).length)];
  const labels = ['文档总数', ...statCats];
  $('kbStats').innerHTML = nums.map((n,i) => `<div class="card kb-stat"><div class="kb-stat-num">${n}</div><div class="kb-stat-label">${esc(labels[i])}</div></div>`).join('');
  const clearBtn = $('kbClearUploadsBtn');
  if (clearBtn) clearBtn.style.display = state.uploadedDocs.length ? '' : 'none';
  renderDocs();
  renderLiveStatus();
}

function setKBFilter(c) { state.kbFilter = c; renderKB(); }

function renderDocs() {
  const q = state.kbQuery.toLowerCase();
  const list = allDocs().filter(d => {
    const catOk = state.kbFilter === '全部' || d.cat === state.kbFilter;
    const hay = (d.title + ' ' + d.desc + ' ' + d.cat + ' ' + (d.rawText ? d.rawText.slice(0, 3000) : '')).toLowerCase();
    const qOk = !q || hay.includes(q);
    return catOk && qOk;
  });
  $('docGrid').innerHTML = list.length ? list.map(d => {
    const docId = d.id || ('builtin::' + d.title);
    const safeId = esc(docId).replace(/'/g, '&#39;');
    return `
    <div class="card doc-card" onclick="openDocModal('${safeId}')">
      <div class="doc-card-head">
        <div class="doc-icon" style="background:${d.color};color:${d.tc}">${esc(d.uploaded ? (d.ext || 'DOC').toUpperCase().slice(0, 4) : d.cat.slice(0,2))}</div>
        ${d.uploaded ? `<div style="display:flex;align-items:center;gap:6px"><span class="doc-badge-uploaded">真实上传</span><button class="doc-del-btn" type="button" onclick="event.stopPropagation();deleteUploadedDoc('${safeId}')">删除</button></div>` : ''}
      </div>
      <div class="doc-title">${esc(d.title)}</div>
      <div class="doc-desc">${esc(d.desc)}</div>
      <div class="doc-foot"><span>${esc(d.cat)}</span><span>${esc(d.meta)}</span></div>
    </div>`;
  }).join('') : `<div class="empty-hint" style="grid-column:1/-1">没有匹配的文档</div>`;
}

function deleteUploadedDoc(id) {
  if (!window.KnowledgeEngine) return;
  state.uploadedDocs = KnowledgeEngine.removeUploadedDoc(id, state.uploadedDocs);
  renderKB();
  toast('已移除上传文档');
}

function clearAllUploadedDocs() {
  if (!window.KnowledgeEngine || !state.uploadedDocs.length) return;
  state.uploadedDocs = KnowledgeEngine.clearUploadedDocs();
  renderKB();
  toast('已清空所有上传文档');
}

function triggerFileUpload() {
  const input = $('globalFileInput');
  if (!input) return;
  input.value = '';
  input.click();
}

async function handleFilesSelected(fileList) {
  if (!fileList || !fileList.length || !window.KnowledgeEngine) return;
  const added = [];
  for (const file of Array.from(fileList)) {
    try {
      const doc = await KnowledgeEngine.parseFile(file);
      state.uploadedDocs = [doc, ...state.uploadedDocs.filter(d => d.title !== doc.title)];
      added.push(doc);
      addAudit('上传本地文档', `${doc.title}（${doc.meta}）`);
    } catch (e) {
      toast(`${file.name} 解析失败：${e.message || '未知错误'}`);
    }
  }
  if (!added.length) return;
  const saved = KnowledgeEngine.saveUploadedDocs(state.uploadedDocs);
  renderKB();
  if (!saved.ok) toast(saved.reason);
  else toast(`已在本机解析 ${added.length} 份文件，点卡片可预览原文`);
}

/* ---------- 文档原文与来源溯源弹窗 ---------- */
function openDocModal(docId, highlightLoc, fallbackExcerpt, fallbackTitle) {
  let doc = state.uploadedDocs.find(d => d.id === docId);
  if (!doc && String(docId).startsWith('builtin::')) {
    const title = String(docId).slice('builtin::'.length);
    doc = DATA.docs.find(d => d.title === title);
  }
  if (!doc) {
    if (fallbackExcerpt) {
      $('docModalTitle').textContent = fallbackTitle || '来源摘要';
      $('docModalMeta').textContent = '引用摘要';
      $('docModalBody').innerHTML = `<div class="doc-chunk highlight"><div class="doc-chunk-text">${esc(fallbackExcerpt)}</div></div>`;
      $('docModalOverlay').classList.add('open');
    }
    return;
  }

  $('docModalTitle').textContent = doc.title;
  $('docModalMeta').textContent = `${doc.cat} · ${doc.meta}`;
  let html = '';

  if (doc.uploaded) {
    if (doc.tableSummary && doc.tableSummary.previewRows && doc.tableSummary.previewRows.length) {
      const [hdr, ...rows] = doc.tableSummary.previewRows;
      html += `<div style="font-size:12px;color:var(--text-2);margin-bottom:8px">表格预览（前 ${rows.length} 行，共 ${doc.tableSummary.rowCount} 行）</div>
        <div class="doc-table-wrap"><table class="doc-table">
          <thead><tr>${hdr.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map(r => `<tr>${hdr.map((_, ci) => `<td>${esc(r[ci] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>`;
    }
    html += (doc.chunks || []).map(ch => {
      const isHit = highlightLoc && ch.loc === highlightLoc;
      return `<div class="doc-chunk ${isHit ? 'highlight' : ''}">
        <div class="doc-chunk-loc">${esc(ch.loc)}${isHit ? ' · 本次引用位置' : ''}</div>
        <div class="doc-chunk-text">${esc(ch.text)}</div>
      </div>`;
    }).join('');
  } else {
    html = `<div class="doc-chunk highlight">
        <div class="doc-chunk-loc">${esc(doc.cat)} · ${esc(doc.meta)}</div>
        <div class="doc-chunk-text">${esc(doc.desc)}\n\n注：此文档为行业标品内置索引条目，真实全文在客户私有化知识库中存储。您可以直接通过「上传真实文件」导入 PDF / Word / Excel 进行原文级溯源。</div>
      </div>`;
  }

  $('docModalBody').innerHTML = html;
  $('docModalOverlay').classList.add('open');
  const hitEl = $('docModalBody').querySelector('.doc-chunk.highlight');
  if (hitEl) setTimeout(() => hitEl.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
}

function closeDocModal() {
  $('docModalOverlay')?.classList.remove('open');
}

/* ============ 消息中心 ============ */
function renderStream() {
  const replyKeys = Object.keys(state.msgReplies);
  $('streamBody').innerHTML = DATA.stream.map((m, i) => {
    const reply = state.msgReplies[i];
    return `<div class="stream-item">
      <div class="stream-av" style="background:${m.src==='企微'?'var(--down-bg)':'var(--purple-bg)'};color:${m.src==='企微'?'var(--down)':'var(--purple)'}">${esc(m.name.slice(0,1))}</div>
      <div class="stream-main">
        <div class="stream-meta"><span class="stream-name">${esc(m.name)}</span><span class="src-tag ${m.srcClass}">${esc(m.src)}</span><span class="stream-time">${esc(m.time)}</span></div>
        <div class="stream-text">${esc(m.text)}</div>
        <div style="font-size:10.5px;color:var(--text-3);margin-top:6px">来源：${esc(m.source)}</div>
        ${reply
          ? `<div class="stream-reply replied"><div class="reply-label">已发送回复 · ${now()}</div>${esc(reply)}</div>`
          : `<div class="stream-msg-actions"><button class="btn btn-sm" type="button" onclick="draftReplyForMessage(${i})">复制给 WorkBuddy 拟回复</button></div>`}
      </div>
    </div>`;
  }).join('');
  $('navMsgBadge').textContent = DATA.stream.length - replyKeys.length;
  const wecom = DATA.stream.filter(m => m.src === '企微').length;
  const wechat = DATA.stream.filter(m => m.src === '微信').length;
  $('streamSummary').textContent = `企微 ${wecom} · 微信 ${wechat}`;
}

function draftReplyForMessage(idx) {
  const m = DATA.stream[idx];
  if (!m) return;
  const pureName = m.name.replace(/（.*?）/g, '').trim();
  askInWorkBuddy(`帮我起草回复${pureName}的消息：「${m.text}」，先出草稿给我确认`);
}

function renderPending() {
  const el = $('pendingDrafts');
  renderLiveStatus();
  renderProactiveQueue();
  if (!state.drafts.length) {
    el.innerHTML = `<div class="empty-hint">暂无待确认草稿<br><span style="font-size:11px">WorkBuddy 起草的对外内容会先停在这里，等您确认</span></div>`;
    return;
  }
  el.innerHTML = state.drafts.map(d => `
    <div class="draft-card" style="margin-top:0;margin-bottom:10px">
      <div class="draft-label">◆ 待确认<span class="draft-edit-hint">可改字</span></div>
      <textarea class="draft-editor" data-draft-id="${esc(d.id)}" oninput="updateDraftText('${esc(d.id)}', this.value, this)">${esc(d.text)}</textarea>
      <div class="draft-meta">发送对象：${esc(d.target)}</div>
      <div class="draft-actions">
        <button class="btn btn-primary btn-sm" onclick="confirmDraft('${esc(d.id)}')">确认发送</button>
        <button class="btn btn-sm" onclick="rejectDraft('${esc(d.id)}')">放弃</button>
      </div>
    </div>`).join('');
}

/* ============ Cole 主动关注队列 + 本地后端实时联动 ============ */
/* 由后端直接托管时（一键安装默认）走同源；单独开静态页时连本机 8000 端口 */
const LOCAL_API_BASE = window.LOCAL_API_BASE
  || (/^https?:$/.test(location.protocol) && location.port === '8000' ? location.origin : 'http://127.0.0.1:8000');

async function localFetch(path, options = {}, timeoutMs = 1800) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.localApiToken) headers.Authorization = `Bearer ${state.localApiToken}`;
    const res = await fetch(`${LOCAL_API_BASE}${path}`, { ...options, headers, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function tryConnectLocalBackend() {
  const tenant = state.presetKey || 'default';
  try {
    await localFetch('/health', {}, 1000);
    let loginRes = null;
    try {
      // 一键安装后密码是随机的：本机页面用免密本机会话拿令牌（后端只认本机回环 + 本机页面）
      // 老板没手动切过模板时不指定租户，由后端用安装时选的租户（WECHAT_TENANT）
      const body = state.presetChosen ? { tenant } : {};
      loginRes = await localFetch('/api/auth/local-session', { method: 'POST', body: JSON.stringify(body) }, 1500);
    } catch (e) {
      // 老版本后端 / 关闭了本机会话：退回演示账号
      loginRes = await localFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'admin', password: 'admin123', tenant }),
      }, 1500);
    }
    state.localApiToken = loginRes.access_token;
    state.localUser = loginRes.user || null;
    state.localBackendReady = true;
    const slug = state.localUser && state.localUser.tenant;
    if (!state.presetChosen && slug && slug !== state.presetKey && presetConfigs()[slug]) {
      switchPreset(slug, { auto: true });  // 会重新走一遍连接
      return;
    }
    await syncRealtimeFromBackend();
  } catch (e) {
    state.localBackendReady = false;
    state.localApiToken = null;
  }
  renderRealtimeBar();
  renderProactiveQueue();
  window.Live && Live.onBackend(state.localBackendReady);
}

function fmtClock(iso) {
  const d = new Date(String(iso).endsWith('Z') || /[+-]\d\d:\d\d$/.test(iso) ? iso : iso + 'Z');
  return isNaN(d) ? '' : `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

async function syncRealtimeFromBackend() {
  if (!state.localBackendReady) return;
  try {
    const [st, items, drafts, audit] = await Promise.all([
      localFetch('/api/realtime/status'),
      localFetch('/api/realtime/proactive?status=open'),
      localFetch('/api/drafts').catch(() => null),
      localFetch('/api/audit').catch(() => null),
    ]);
    if (st.funnel) state.funnel = st.funnel;
    if (st.policy && st.policy.mode) state.proactiveMode = st.policy.mode;
    state.proactiveItems = Array.isArray(items) ? items : [];
    if (Array.isArray(drafts)) {
      const mine = drafts.map(d => ({
        id: 'b' + d.id, backendId: d.id, backend: true, text: d.text, origText: d.text, edited: false,
        target: d.target, source: 'WorkBuddy · 本机', created_at: d.created_at,
      }));
      const keepEdits = new Map(state.drafts.filter(d => d.backend).map(d => [d.id, d]));
      mine.forEach(d => { const old = keepEdits.get(d.id); if (old && old.edited) { d.text = old.text; d.edited = true; } });
      state.drafts = [...mine, ...state.drafts.filter(d => !d.backend)];
      renderPending();
    }
    if (Array.isArray(audit)) {
      state.audit = audit.map(a => ({ action: a.action, detail: a.detail || '', time: fmtClock(a.created_at), actor: a.actor_name }));
      renderAudit();
    }
    window.Live && Live.applyStatus(st);
    renderRealtimeBar();
    renderProactiveQueue();
    renderLiveStatus();
  } catch (e) {
    state.localBackendReady = false;
    renderRealtimeBar();
    window.Live && Live.onBackend(false);
  }
}

function renderRealtimeBar() {
  const badge = $('rtConnBadge');
  const funnelEl = $('rtFunnelStats');
  if (badge) {
    badge.textContent = state.localBackendReady ? '已连本地后端 · 与 WorkBuddy 实时共享' : '演示态（未连后端，本地可模拟）';
    badge.classList.toggle('connected', state.localBackendReady);
  }
  if (funnelEl) {
    const f = state.funnel || {};
    funnelEl.textContent = `总扫描 ${f.total_seen || 0} · 滤除闲聊 ${f.ignored_count || 0} · 静默归档 ${f.archived_count || 0} · 主动关注 ${f.proactive_count || 0}`;
  }
  document.querySelectorAll('#rtPolicySwitch .seg-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === state.proactiveMode);
  });
}

function renderProactiveQueue() {
  const el = $('proactiveList');
  if (!el) return;
  const openItems = (state.proactiveItems || []).filter(it => it.status === 'open');
  if (!openItems.length) {
    el.innerHTML = `<div class="empty-hint" style="padding:14px 0">暂无高价值待关注事项<br><span style="font-size:11px">点上方「模拟实时进消息」体验 Cole 三道过滤闸门</span></div>`;
    return;
  }
  el.innerHTML = openItems.map(it => {
    const prioCls = it.priority === 'urgent' ? 'prio-urgent' : (it.priority === 'high' ? 'prio-high' : '');
    const safeId = esc(it.id).replace(/'/g, '&#39;');
    return `
      <div class="proactive-card ${prioCls}">
        <div class="proactive-head">
          <span class="proactive-sender">${esc(it.sender)} · ${esc(it.channel)}</span>
          <span class="proactive-cat">${esc(it.category || '重点事项')}</span>
        </div>
        <div class="proactive-raw">原消息：${esc(it.content)}</div>
        <div class="proactive-judge">小柯判断：${esc(it.judgment)}</div>
        <div class="proactive-reason">筛选依据：${esc(it.reason)}</div>
        <textarea class="draft-editor proactive-reply" id="pro-reply-${safeId}" oninput="updateProactiveReply('${safeId}', this.value)">${esc(it.suggested_reply || '')}</textarea>
        <div class="proactive-actions">
          <button class="btn btn-primary btn-sm" type="button" onclick="actProactive('${safeId}', 'copied')">复制回复自己发</button>
          <button class="btn btn-sm" type="button" onclick="actProactive('${safeId}', 'handled')">标已处理</button>
          <button class="btn btn-sm" type="button" onclick="actProactive('${safeId}', 'dismissed')">忽略</button>
        </div>
      </div>`;
  }).join('');
}

function updateProactiveReply(id, val) {
  const it = state.proactiveItems.find(x => String(x.id) === String(id));
  if (it) it.suggested_reply = val;
}

async function actProactive(id, action) {
  const it = state.proactiveItems.find(x => String(x.id) === String(id));
  if (!it) return;
  const replyText = ($('pro-reply-' + id)?.value || it.suggested_reply || '').trim();
  if (action === 'copied' && replyText && navigator.clipboard && navigator.clipboard.writeText) {
    try { await navigator.clipboard.writeText(replyText); } catch (e) {}
  }

  if (state.localBackendReady) {
    try {
      await localFetch(`/api/realtime/proactive/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, edited_reply: replyText }),
      });
      await syncRealtimeFromBackend();
    } catch (e) {
      toast('同步后端失败：' + (e.message || ''));
      return;
    }
  } else {
    it.status = action;
    renderProactiveQueue();
    renderLiveStatus();
  }

  const label = { copied: '复制回复建议', handled: '标记主动事项已处理', dismissed: '忽略主动提醒' }[action] || action;
  addAudit(label, `${it.sender} · ${it.category}`);
  toast(action === 'copied' ? '已复制建议回复到剪贴板，请切到微信直接发送' : '已更新主动关注队列');
}

async function setProactiveMode(mode) {
  state.proactiveMode = mode;
  if (state.localBackendReady) {
    try {
      await localFetch('/api/realtime/policy', { method: 'PUT', body: JSON.stringify({ mode }) });
    } catch (e) {}
  }
  renderRealtimeBar();
  addAudit('更新主动过滤模式', `切换为 ${mode}`);
  toast(`Cole 主动模式已切换为：${mode}`);
}

async function detectLocalWechat() {
  if (!state.localBackendReady) {
    toast('探测本机微信 4.x 数据库目录需要先启动 backend 服务（127.0.0.1:8000）');
    return;
  }
  try {
    const res = await localFetch('/api/realtime/detect', { method: 'POST', body: '{}' }, 4000);
    if (!res.count) {
      toast('未检测到本地微信 db_storage 目录，可使用「模拟实时进消息」演示');
    } else {
      toast(`检测到 ${res.count} 个本地微信目录：${res.accounts.map(a => a.account).join('、')}`);
    }
  } catch (e) {
    toast('探测失败：' + (e.message || ''));
  }
}

async function simulateRealtimeWechat() {
  if (state.localBackendReady) {
    try {
      const res = await localFetch('/api/realtime/simulate', { method: 'POST', body: '{}' }, 4000);
      await syncRealtimeFromBackend();
      const b = res.batch || {};
      addAudit('实时微信流研判', `扫描 ${b.seen} 条，滤除 ${b.ignored} 条，主动提醒 ${b.proactive} 条`);
      toast(`已扫描 ${b.seen} 条微信消息：滤除闲聊 ${b.ignored} 条，筛出 ${b.proactive} 条待您关注`);
      return;
    } catch (e) {}
  }

  // 纯前端离线降级模拟（同样走 Cole 过滤漏斗语义）
  const f = state.funnel;
  f.total_seen += 6;
  f.ignored_count += 2;
  f.archived_count += (state.proactiveMode === 'assist' ? 1 : 4);
  if (state.proactiveMode === 'assist') {
    f.proactive_count += 3;
    const stamp = Date.now();
    const samples = [
      {
        id: 'sim-' + stamp + '-1', sender: '陈强（重点客户）', channel: '微信', priority: 'urgent',
        category: '风险预警与紧急客诉', content: '张总，上周说的设备交期再不给准信，我们这周就要走违约条款重新评估备选供应商了。',
        reason: '命中关键词：交期、违约、再不', judgment: '陈强在催明确口径且带违约风险，建议今天直接兜底给时间表。',
        suggested_reply: '陈总你好，问题我已盯上，今天下午3点前让交付负责人给你明确时间表，不会耽误你们节点。', status: 'open',
      },
      {
        id: 'sim-' + stamp + '-2', sender: '孙磊（核心供应商）', channel: '微信', priority: 'high',
        category: '商务决策与资金审批', content: '上游原材料涨价 12%，下月新订单按原合同价供货有困难，需要您今天给个口径。',
        reason: '命中关键词：涨价、合同', judgment: '孙磊提出涨价诉求，建议先锁死老订单价格、新单按梯度谈。',
        suggested_reply: '孙总你好，涨价情况收到。现有在途订单按原合同执行，下月新单让采购今天下午和你对接阶梯报价。', status: 'open',
      },
      {
        id: 'sim-' + stamp + '-3', sender: '李伟（销售总监）', channel: '企微', priority: 'high',
        category: '商务决策与资金审批', content: '华信集团 280 万续约审批单已到最后一步，对方催今天下午 4 点前确认用印。',
        reason: '命中关键词：续约、用印、280万', judgment: '华信续约走用印节点，核对回款条款后可直接拍板。',
        suggested_reply: '条款我这边确认没问题，按流程今天走完用印，签完同步对方财务。', status: 'open',
      },
    ];
    state.proactiveItems = [...samples, ...state.proactiveItems];
    toast('已扫描 6 条实时消息：滤除闲聊 2 条，静默归档 1 条，主动关注 3 条');
  } else {
    toast(`已扫描 6 条实时消息（当前为 ${state.proactiveMode} 模式，未弹主动提醒）`);
  }
  renderRealtimeBar();
  renderProactiveQueue();
  renderLiveStatus();
  addAudit('模拟实时微信流', '完成 Cole 过滤漏斗与主动研判');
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
      <div><div class="audit-text"><b style="font-weight:500">${esc(a.action)}</b> · ${esc(a.detail)}</div><div class="audit-time">${esc(a.time)} · ${esc(a.actor || '工作台')}</div></div>
    </div>`).join('');
}

/* ============ 品牌白标应用 / 实时状态 / 主题 / 行业切换 / 语音 ============ */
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
  const av = $('bossAvatar') || document.querySelector('.avatar');
  if (av) av.textContent = b.bossShort;
}

function renderLiveStatus() {
  const pill = $('liveStatusPill');
  if (!pill) return;
  const openProactive = (state.proactiveItems || []).filter(x => x.status === 'open').length;
  const pCount = state.drafts.length + openProactive;
  const uCount = state.uploadedDocs.length;
  pill.textContent = `待关注 ${pCount} · 真实文件 ${uCount}`;
  pill.classList.toggle('has-pending', pCount > 0);
}

function initTheme() {
  let saved = 'dark';
  try { saved = localStorage.getItem('boss_workbench_theme') || 'dark'; } catch (e) {}
  applyTheme(saved, false);
}

function applyTheme(theme, rerenderChart) {
  const isDark = theme === 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  try { localStorage.setItem('boss_workbench_theme', isDark ? 'dark' : 'light'); } catch (e) {}
  const btn = $('themeToggleBtn');
  if (btn) btn.textContent = isDark ? '☀️ 浅色标准' : '🌙 暗夜投影';
  if (rerenderChart) renderChart();
}

function toggleTheme() {
  const cur = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const run = () => applyTheme(cur === 'dark' ? 'light' : 'dark', true);
  if (window.FX) FX.themeSwitch(run, $('themeToggleBtn'));
  else run();
}

const presetConfigs = () => ({ default: window.PRESET_DEFAULT, retail: window.PRESET_RETAIL, chairman: window.PRESET_CHAIRMAN });

/* auto=true：连上本机后端后，按后端租户自动套用对应模板（不记审计、不提示，也不算老板手动选过） */
function switchPreset(key, { auto = false } = {}) {
  const nextCfg = presetConfigs()[key];
  if (!nextCfg) { toast('未找到目标行业配置模板'); return; }
  if (!auto) state.presetChosen = true;
  state.presetKey = key;
  C = window.CONFIG = nextCfg;
  syncDataFromConfig();
  state.drafts = [];
  state.msgReplies = {};
  state.kbFilter = '全部';
  state.kbQuery = '';
  if ($('kbSearch')) $('kbSearch').value = '';

  document.querySelectorAll('#industrySwitch .seg-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.preset === key);
  });

  applyBrand();
  window.FX && FX.renderHero();
  renderMorningBrief();
  renderKPIs();
  renderChart();
  renderProgress();
  renderActionCards();
  renderKB();
  renderStream();
  renderPending();
  renderSources();
  renderConnectors();
  window.Live && Live.reset();

  const activeNav = document.querySelector('.nav-item.active');
  if (activeNav) {
    const v = activeNav.dataset.view;
    if (viewTitles[v]) {
      $('pageTitle').textContent = viewTitles[v][0];
      $('pageMeta').textContent = viewTitles[v][1];
    }
  }
  if (!auto) {
    addAudit('切换行业模板', `${C.brand.company}（零代码配置化切换）`);
    toast(`已切换至「${C.brand.company}」行业模板（代码一行未改）`);
  }
  tryConnectLocalBackend();
}

/* ============ 全局命令面板（Ctrl/⌘ + K） ============ */
function getCmdkCommands() {
  return [
    { group: '导航', label: '总览驾驶舱', hint: '实时中枢 + 经营一屏', icon: '#i-grid', run: () => goView('dashboard') },
    { group: '导航', label: '消息中心', hint: '主动关注 / 待确认草稿', icon: '#i-msg', run: () => goView('messages') },
    { group: '导航', label: '本地知识库', hint: '浏览文档与原文', icon: '#i-book', run: () => goView('knowledge') },
    { group: '导航', label: '数据接入', hint: '数据源与字段映射', icon: '#i-database', run: () => goView('sources') },
    { group: '导航', label: '业务连接器', hint: '系统与渠道接入', icon: '#i-plug', run: () => goView('connectors') },
    { group: '导航', label: '审计留痕', hint: '全量操作记录', icon: '#i-shield', run: () => goView('audit') },
    { group: '实时中枢', label: '开 / 关隐私遮罩', hint: '投屏时遮住消息正文', icon: '#i-shield', run: () => { goView('dashboard'); window.Live && Live.togglePrivacy(); } },
    { group: '实时中枢', label: '去处理待拍板事项', hint: '主动关注 + 草稿', icon: '#i-check', run: () => goView('messages') },
    { group: '操作', label: '上传真实文档 / 报表', hint: '本机解析，可预览原文', icon: '#i-book', run: () => { goView('knowledge'); triggerFileUpload(); } },
    { group: '操作', label: '切换暗夜投影 / 浅色模式', hint: '会议室大屏模式', icon: '#i-grid', run: () => toggleTheme() },
    { group: '操作', label: '重播开场动画', hint: '演示开场用', icon: '#i-grid', run: () => { goView('dashboard'); window.FX && FX.boot(true); } },
    { group: '操作', label: '切换行业：制造标品（卓越公司）', hint: '零代码切配置', icon: '#i-database', run: () => switchPreset('default') },
    { group: '操作', label: '切换行业：连锁零售（悦生活）', hint: '零代码切配置', icon: '#i-database', run: () => switchPreset('retail') },
    { group: '操作', label: '切换行业：地产矿业·商会（鼎岳集团）', hint: '零代码切配置', icon: '#i-database', run: () => switchPreset('chairman') },
    { group: '操作', label: '打开本地知识库搜索', hint: '聚焦搜索框', icon: '#i-search', run: () => { goView('knowledge'); $('kbSearch').focus(); } }
  ];
}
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
  cmdkFiltered = getCmdkCommands().filter(c => !q || (c.label + c.hint + c.group).toLowerCase().includes(q));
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

/* ============ 初始化 ============ */
function init() {
  initTheme();
  // 一键安装模式（后端同源打开）：模板由安装时选定、页面自动跟随本机租户，不显示行业切换
  if (window.BOSS_SERVED_BY_BACKEND) document.body.classList.add('installed-mode');
  if (window.KnowledgeEngine) {
    state.uploadedDocs = KnowledgeEngine.loadUploadedDocs();
  }
  applyBrand();
  window.FX && FX.renderHero();
  renderMorningBrief();
  renderKPIs();
  renderChart();
  renderProgress();
  renderActionCards();
  renderKB();
  renderStream();
  renderPending();
  renderLiveStatus();
  renderRealtimeBar();
  renderProactiveQueue();
  renderSources();
  renderConnectors();
  renderAudit();

  $('kbSearch').addEventListener('input', e => { state.kbQuery = e.target.value; renderDocs(); });
  $('themeToggleBtn')?.addEventListener('click', toggleTheme);
  $('liveStatusPill')?.addEventListener('click', () => {
    const openProactive = (state.proactiveItems || []).some(x => x.status === 'open');
    goView((state.drafts.length || openProactive) ? 'messages' : 'knowledge');
  });
  $('rtSimBtn')?.addEventListener('click', simulateRealtimeWechat);
  $('rtDetectBtn')?.addEventListener('click', detectLocalWechat);
  document.querySelectorAll('#rtPolicySwitch .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => setProactiveMode(btn.dataset.mode));
  });
  document.querySelectorAll('#industrySwitch .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => switchPreset(btn.dataset.preset));
  });
  document.querySelectorAll('#trendPeriodSwitch .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => setTrendPeriod(btn.dataset.period));
  });

  // 上传交互（知识库拖拽/选择 + 清空）
  $('kbUploadBtn')?.addEventListener('click', e => { e.stopPropagation(); triggerFileUpload(); });
  $('kbClearUploadsBtn')?.addEventListener('click', e => { e.stopPropagation(); clearAllUploadedDocs(); });
  $('globalFileInput')?.addEventListener('change', e => {
    handleFilesSelected(e.target.files);
  });
  const dropZone = $('kbUploadZone');
  if (dropZone) {
    dropZone.addEventListener('click', () => triggerFileUpload());
    dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', e => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      handleFilesSelected(e.dataTransfer?.files);
    });
  }

  // 文档预览弹窗关闭
  $('docModalClose')?.addEventListener('click', closeDocModal);
  $('docModalOverlay')?.addEventListener('click', e => { if (e.target === $('docModalOverlay')) closeDocModal(); });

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
    else if (e.key === 'Escape' && $('docModalOverlay')?.classList.contains('open')) closeDocModal();
    else if (e.key === 'Escape' && $('cmdkOverlay').classList.contains('open')) closeCmdk();
  });
  window.Live && Live.init();
  state.localConnecting = tryConnectLocalBackend();
  initCloud();

  window.FX && FX.boot();
}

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
    renderPending(); renderStream(); renderAudit();
  } catch (e) {
    toast('云端数据读取失败：' + (e.message || ''));
  }
  const overlay = $('loginOverlay');
  if (overlay) overlay.classList.add('hidden');
  const badge = $('cloudBadge');
  if (badge) badge.style.display = '';
  toast('已登录，草稿与审计已云端保存');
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

  // 一键安装的本机版：数据已经存在本机后端，不弹云端登录；只有纯静态托管（没有本机后端）时才提示登录
  try { await state.localConnecting; } catch (e) {}
  if (!state.localBackendReady) $('loginOverlay')?.classList.remove('hidden');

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
