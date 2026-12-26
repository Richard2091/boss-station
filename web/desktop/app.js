/* 客户版只读工作台。所有写入都在工作助手对话中由用户核对。 */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
  const num = n => Number(n || 0).toLocaleString('zh-CN', {maximumFractionDigits: 8});
  const pad = n => String(n).padStart(2,'0');
  const icons = {
    home: 'm12 2 9 5v10l-9 5-9-5V7l9-5ZM3.5 7.5 12 12l8.5-4.5M12 12v10m-4-17 9 5',
    orbit: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM5.7 5.7a9 9 0 0 1 14.9 4m-2.3 8.6a9 9 0 0 1-14.9-4M2 12h3m14 0h3M12 2v3m0 14v3',
    pulse: 'M2 12h4l3-8 5 16 3-8h5',
    scan: 'M3 9V5q0-2 2-2h4m6 0h4q2 0 2 2v4m0 6v4q0 2-2 2h-4M9 21H5q-2 0-2-2v-4M2 12h20',
    compass: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM7 17l3-7 7-3-3 7Z',
    layers: 'M2 7l10-5 10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5',
    server: 'M3 4h18v6H3zm0 10h18v6H3zM7 7h.1M7 17h.1M15 7h3m-3 10h3',
    calendar: 'M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM7 3v4m10-4v4M3 10h18M8 15h2m4 0h2',
    graph: 'M3 3v17a1 1 0 0 0 1 1h17M7 16l4-6 4 3 6-8m-5 0h5v5',
    radar: 'M21.7 10a10 10 0 1 1-7.3-7.7M17.9 11A6 6 0 1 1 13 6.1M12 12l9-9M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    book: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v14',
    draft: 'M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h7m5-1 3 3M9 16l4-1 8-8a2.15 2.15 0 0 0-3-3l-8 8z',
    team: 'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 3.4a4 4 0 0 1 0 7.3m2 4a5 5 0 0 1 4 5V21',
    history: 'M3 5v5h5M3.4 10a9 9 0 1 1 1 7M12 7v5l3 2',
    shield: 'M12 2 3.5 5.5v5.6c0 5.1 4.7 9 8.5 10.9 3.8-1.9 8.5-5.8 8.5-10.9V5.5ZM8.5 12l2.2 2.2L15.8 9',
    help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 5.1 2.1C13 12 12 12 12 14m0 3h.01',
    right: 'm9 6 6 6-6 6', left: 'm15 6-6 6 6 6', down: 'm6 9 6 6 6-6', arrow: 'M4 12h16m-6-6 6 6-6 6',
    jump: 'M6 18 18 6M6 6h12v12', menu: 'M4 6h16M4 12h16M4 18h16',
    panel: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 4v16',
    search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5 5.5 5.5',
    refresh: 'M21 4v6h-6M3 20v-6h6M4.5 9a8.5 8.5 0 0 1 14.3-3L21 10M3 14l2.2 4a8.5 8.5 0 0 0 14.3-3',
    sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    moon: 'M20.7 14.6A9 9 0 0 1 9.4 3.3 9 9 0 1 0 20.7 14.6Z',
    copy: 'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 15a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 1',
    todo: 'M21 11v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h9m-7 8 4 4L22 4',
    check: 'm5 12 4.5 4.5L20 6', close: 'M6 6l12 12M6 18 18 6',
    file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v6h6M8 13h8m-8 4h6',
    spark: 'M10 3c-.8 6.2-2 7.5-8 9 6 1.5 7.2 2.8 8 9 1-6.2 2.3-7.5 8-9-5.7-1.5-7-2.8-8-9ZM19 2v6m-3-3h6m-3 11v5m-2.5-2.5h5',
    inbox: 'M3 12 6.5 5h11l3.5 7v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 12h5l1.5 3h5l1.5-3h5',
    clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2',
    plus: 'M12 4v16M4 12h16', bolt: 'M14 2 4 14h7l-1 8 10-12h-7Z',
    command: 'M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3Z',
    info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6m0-10h.01',
    rotate:'M3 12c0-3 4-5 9-5s9 2 9 5-4 5-9 5H8m2-3-3 3 3 3',
  };
  const icon = (name, size=19) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name] || icons.file}"/></svg>`;
  const pages = {
    home: ['今日总览','home','首页 经营总览 总控台'],
    feed: ['信息流','inbox','按时间查看消息摘要、日程待办、情报和文稿动态。'],
    agenda: ['日程待办','calendar','按日查看安排，优先处理时间冲突与逾期待办。'],
    metrics: ['经营分析','graph','同口径对比各期指标，追溯报表来源。'],
    intel: ['情报雷达','radar','聚焦政经、行业与行情，研判业务影响。'],
    knowledge: ['公司知识库','book','检索公司资料，查阅来源与内置指南。'],
    drafts: ['草稿决策','draft','请在工作助手中核对全文。定稿后由您亲自发送。'],
    team: ['专家团队','team','选择专家，将任务指令交给工作助手。'],
    audit: ['操作记录','history','回溯工作变更，核对本机服务状态。']
  };
  const sectionKeys=Object.keys(pages);
  const single=()=>document.documentElement.dataset.layout==='single';
  const sectionFor=page=>$('workspace').querySelector(`[data-section="${page}"]`);
  const {kpiArc, kpiScale, aperture, dial: runtimeDial, emptyGauge, docIcon} = window.instruments;
  const reducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bootStart=performance.now();
  let bootPromise=null, bootStageTimer=0;
  function runBootSequence() {
    const screen=$('boot-screen');
    if (!screen || reducedMotion()) return;
    const bar=$('boot-bar'), stage=$('boot-stage'), n2=$('boot-n2');
    requestAnimationFrame(()=>{ if (bar) bar.style.width='34%'; });
    bootStageTimer=setTimeout(()=>{
      if (bootPromise) return;
      if (bar) bar.style.width='72%';
      if (stage) stage.textContent='正在校验本机只读资料…';
      n2?.classList.add('is-on');
    }, 200);
  }
  function finishBoot() {
    if (bootPromise) return bootPromise;
    clearTimeout(bootStageTimer);
    const screen=$('boot-screen');
    if (!screen) return (bootPromise=Promise.resolve());
    if (reducedMotion()) {
      screen.hidden=true;
      return (bootPromise=Promise.resolve());
    }
    const bar=$('boot-bar'), stage=$('boot-stage'), n2=$('boot-n2'), n3=$('boot-n3');
    const wait=Math.max(0, 520-(performance.now()-bootStart));
    bootPromise=new Promise(resolve=>{
      setTimeout(()=>{
        n2?.classList.add('is-on');
        n3?.classList.add('is-on');
        if (bar) bar.style.width='100%';
        if (stage) stage.textContent='指挥舱就绪';
        setTimeout(()=>{
          screen.classList.add('is-leaving');
          setTimeout(()=>{ screen.hidden=true; resolve(); }, 260);
        }, 80);
      }, wait);
    });
    return bootPromise;
  }
  const commands = {
    morning: ['今日晨报','spark','请读取老板工作台的晨报，按重要程度列出今天的日程、待办、待定稿和经营变化。没有资料的地方请直说。'],
    feed: ['收录消息','inbox','请只整理我主动提供的消息，列出来源、标题、摘要和优先级。等我逐项确认后，再用老板工作台的 feed add 命令收录到信息流。不读取其他会话，不代发回复。'],
    add: ['安排日程','calendar','请帮我在老板工作台记一项日程。先问我日期、时间和事项，核对冲突后再记录，不发送邀请。'],
    todo: ['登记待办','todo','请帮我在老板工作台记一项待办，先问我具体内容、截止日期和优先级。'],
    report: ['导入报表','graph','请核对我提供的经营报表，列出拟导入老板工作台的指标、期间、单位、口径、来源和变更。等我确认后再保存。'],
    knowledge: ['收录资料','book','请把我指定的资料整理成老板工作台的知识条目，列出标题、分类、来源和正文供我核对，等我确认后再入库。'],
    intel: ['更新情报','radar','请按老板工作台的关注清单整理近期政经和行业要闻。逐条附上来源、发布日期与影响，先给我核对，再记录。'],
    draft: ['起草文稿','draft','请先问我文稿的对象、目的和要点，再起草文稿，存入老板工作台待我核对，不要发送。'],
    evening: ['晚间回顾','moon','请读取老板工作台，整理今日已完成、仍需处理的事项，以及明天的安排。'],
    week: ['每周安排','clock','请查看老板工作台未来七天日程，标出时间重叠、待准备事项和逾期待办。'],
    memo: ['投资备忘','file','请根据我提供的资料起草投资备忘录，分别列出已知事实、计算假设、风险和待核实的问题。'],
    speech: ['三语致辞','team','请先确认场合、对象和时长，再为商会活动准备中文、印尼语与英文致辞草稿。'],
    diagnose: ['检查配置','shield','请运行老板工作台的本机诊断，核对服务、内置指南、技能和专家登记情况，报告需要我处理的事项。请保留所有现有配置。'],
  };
  const commandSkills = {
    morning:'boss-morning-brief', evening:'boss-morning-brief', week:'boss-morning-brief',
    add:'boss-schedule', todo:'boss-schedule', report:'boss-knowledge', knowledge:'boss-knowledge',
    draft:'boss-draft-confirm', intel:'boss-intel-brief', memo:'boss-investment-memo',
    speech:'chamber-trilingual-speech', diagnose:'boss-station'
  };
  const experts = {
    'chairman-office-team-lead':'从工作台汇总今天需要我决定的事项，逐项给出可选方案和建议。',
    'executive-secretary':commands.week[2], 'message-gatekeeper':'核对所有待定稿的时点、对象、数字和未授权承诺，逐项提示风险。',
    'property-advisor':'结合我提供的地产项目资料，分析去化、回款、交付节点和需要补充的数据。',
    'mining-advisor':'根据我提供的矿山资料梳理生产进度、成本和许可到期事项，标明来源。',
    'strategy-advisor':'请先问我正在考虑的业务决策，再列出主要方案、判断依据和取舍。',
    'indonesia-business-advisor':'请根据指定项目整理印尼商务沟通要点，核对资料日期和待确认事项。',
    'investment-analyst':commands.memo[2], 'legal-compliance':'请核对我指定的合同，列出义务、截止日期及需要专业律师复核的条款。',
    'chamber-secretary':'请读取老板工作台的商会周报，梳理活动安排、待回复事项和本周需要协调的人。',
    'trilingual-translator':commands.speech[2]
  };
  const skills = {'boss-station':'工作台总览','boss-draft-confirm':'草稿确认','boss-knowledge':'知识与报表',
    'boss-intel-brief':'行业情报','boss-schedule':'日程待办','boss-investment-memo':'投资备忘',
    'boss-morning-brief':'经营简报','chamber-weekly-digest':'商会周报','chamber-trilingual-speech':'三语致辞'};
  const sectors = {indonesia:'印尼',global:'全球',china:'中国',property:'地产',mining:'矿产',policy:'政策',fx:'汇率',chamber:'侨社',other:'其他'};
  const state = {page:'', ov:null, extra:null, skew:0, team:null, teamTime:0, request:0, refresh:null, offline:false,
    filters: {q:'', cat:'', offset:0, intel:'all', draft:'all', auditPage:0, auditDate:'', auditKind:'all', selected:'', week:'', todo:'all', series:0,
      todoPage:0, weekPage:0, dayPage:0, intelPage:0, draftPage:0, feedPage:0, feedKind:'all'},
    stopGlobes:[], signature:'', toastTimeout:0, nextUpdate:0, lastDay:''};
  const f = state.filters;
  const today = () => state.ov?.agenda?.date || state.ov?.intel?.today || new Date().toLocaleDateString('sv-SE');
  function shift(day, n) {
    const time = new Date(day+'T12:00:00Z'); time.setUTCDate(time.getUTCDate()+n);
    return time.toISOString().slice(0,10);
  }
  const weekday = day => '日一二三四五六'[new Date(day+'T12:00:00Z').getUTCDay()];
  const dayText = day => `${+day.slice(5,7)}月${+day.slice(8)}日`;
  const clock = () => new Date(Date.now() + state.skew + (state.ov?.tz_offset_min ?? -new Date().getTimezoneOffset())*60000);
  const timeText = d => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  const tag = (label,type='') => `<span class="tag ${type}">${esc(label)}</span>`;
  const badge = (name, tint='blue') => `<span class="badge ${tint}">${icon(name,21)}</span>`;
  const link = (label,page) => `<a class="link" href="#${page}">${label}${icon('right',15)}</a>`;
  const act = (label,action,name,cls='btn',attrs='') => `<button type="button" class="${cls}" data-action="${action}" ${attrs}>${name ? icon(name,17) : ''}${esc(label)}</button>`;
  const copy = (label,prompt,cls='btn') => act(label,'copy','copy',cls,`data-prompt="${esc(prompt)}"`);
  const use = (key,label='',cls='btn primary') => copy(label||commands[key][0],instruction(key),cls);
  const title = (name, extra='', idx='') => `<div class="card-head"><h2>${idx?`<span class="hud-idx" aria-hidden="true">${esc(idx)}</span>`:''}${name}</h2>${extra}</div>`;
  const card = (h,content,cls='') => `<section class="card ${cls}">${h}${content}</section>`;
  function heading(key,action='',description='') {
    const number=single()?`<span class="section-number">${pad(sectionKeys.indexOf(key))}</span>`:'';
    return `<div class="heading"><div class="head-copy">${number}${icon(pages[key][1],22)}<h1>${pages[key][0]}</h1><p>${esc(description||pages[key][2])}</p></div>${action}</div>`;
  }
  const blank = (name, headline, detail='', action='') => `<div class="blank">${aperture(icon(name,28))}<strong>${headline}</strong>${detail?`<p>${detail}</p>`:''}${action}</div>`;
  const tabs = (action,values,active) => `<div class="tabs">${Object.entries(values).map(([k,v])=>act(v,action,'','tab',`data-value="${esc(k)}" aria-pressed="${active===k}"`)).join('')}</div>`;
  const notice = (text, type='') => `<div class="notice ${type}">${icon('info',17)}<span>${esc(text)}</span></div>`;
  const warning = kind => notice(`${kind}暂时无法读取，请运行本机诊断并检查资料。`,'warn');
  const content = x => `<span class="sub">${esc(x)}</span>`;
  const count = n => `<span class="count">${num(n)}</span>`;
  function updateTheme() {
    const dark = document.documentElement.dataset.theme === 'dark';
    $('theme').innerHTML=icon(dark?'sun':'moon'); $('theme').title=dark?'切换浅色':'切换深色';
    $('theme').setAttribute('aria-label',$('theme').title);
    document.dispatchEvent(new Event('themechange'));
  }
  function navigation() {
    const tile=key=>{
      const [name,symbol]=pages[key];
      return `<a href="#${key}" data-page="${key}">${icon(symbol,16)}<span>${name}</span>${key==='drafts'?'<b id="pending" hidden></b>':''}</a>`;
    };
    const core=['home','feed','agenda','metrics','intel'].map(tile).join('');
    const collab=['knowledge','drafts','team','audit'].map(tile).join('');
    $('navigation').innerHTML=`${core}<span class="nav-divider" aria-hidden="true"></span>${collab}`;
    document.querySelectorAll('[data-icon]').forEach(node=>node.innerHTML=icon(node.dataset.icon)); updateTheme();
  }
  function toast(text) {
    clearTimeout(state.toastTimeout); $('toast').textContent=text; $('toast').hidden=false;
    state.toastTimeout = setTimeout(()=>{$('toast').hidden=true;},3400);
  }
  function setDialog(name,html) {
    const d=$('dialog'); $('dialog-body').innerHTML=`<div class="modal-title"><h2 id="dialog-title">${esc(name)}</h2>${act('','close','close','icon-button','aria-label="关闭窗口"')}</div>${html}`;
    if (!d.open) {
      if (d.showModal) d.showModal();
      else { d.setAttribute('open',''); d.querySelector('button')?.focus(); }
    }
    d.scrollTop=0;
  }
  function closeDialog() {
    const d=$('dialog');
    if (d.close) d.close(); else d.removeAttribute('open');
    $('dialog-body').replaceChildren();
  }
  // 复制内容要能在尚未识别技能的新对话里独立使用。仅拼入内置命令和格式受限的记录编号。
  function instruction(key, request=commands[key]?.[2], id='') {
    const base='$HOME/Library/Application Support/老板工作台';
    const cli=`"${base}/工作台"`;
    const fixed={morning:'brief --kind morning',evening:'brief --kind evening',week:'brief --kind weekly'};
    const single={add:['s','schedule list --id'],todo:['t','todo list --id'],draft:['d','draft list --draft-id'],knowledge:['k','knowledge list --id']};
    let query=fixed[key];
    if (id && single[key] && new RegExp('^'+single[key][0]+'-[0-9]+(?:-[0-9]+)*$').test(id)) query=single[key][1]+' '+id;
    let action='';
    if (key==='diagnose') action=`请运行 /bin/bash "${base}/诊断老板工作台.command"。`;
    else if (query) action=`请先在本机执行 ${cli} ${query}。`;
    else {
      const profile=Object.prototype.hasOwnProperty.call(experts,key)?'experts/chairman-office/agents/'+key+'.md':'skills/'+(commandSkills[key]||'boss-station')+'/SKILL.md';
      action=`若尚未加载，请阅读 "${base}/current/workbuddy/${profile}"，执行示例时将 __BOSS_CLI__ 替换为 ${cli}。`;
    }
    return request+'\n\n'+action+'如未能执行，请说明原因。';
  }
  async function clipboard(prompt) {
    try {
      await navigator.clipboard.writeText(prompt);
      closeDialog(); toast('指令已复制，请粘贴到 WorkBuddy 的本机对话中');
    } catch {
      setDialog('手动复制指令',`<p>浏览器未允许自动复制。请复制下方文字，粘贴到 WorkBuddy 的本机对话中。</p><textarea id="manual" rows="5" readonly>${esc(prompt)}</textarea>`);
      $('manual').focus(); $('manual').select();
    }
  }
  function palette(q='') {
    const item=([key, [name,symbol,prompt]],isPage)=> {
      if (!(name+' '+(prompt||'')).includes(q.trim())) return '';
      const row=`${icon(symbol)}<b>${isPage&&key==='home'?'首页 · 今日总览':name}</b>${icon(isPage?'right':'copy',16)}`;
      return isPage?`<a href="#${key}" class="picker">${row}</a>`:`<button type="button" class="picker" data-action="copy" data-prompt="${esc(instruction(key))}">${row}</button>`;
    };
    const rows=(list,p)=>Object.entries(list).map(x=>item(x,p)).join('');
    const p=rows(pages,true), c=rows(commands,false);
    $('choices').innerHTML=(p?`<h3>打开页面</h3>${p}`:'')+(c?`<h3>复制指令给工作助手</h3>${c}`:'') || blank('search','没有匹配项','请换一个关键词。');
  }
  function help() {
    setDialog('工作台使用指南',`<ol class="instructions"><li><b>查看本机记录</b><p>右上角可切换「单屏」和「分页」。单屏可从首页向下浏览全部八个分区。使用顶部导航直达各区，点击「今日总览」返回首页。窄屏时点左上角展开导航。看板每 15 秒自动读取一次，也可点右上角刷新。</p></li>
      <li><b>将指令交给工作助手</b><p>点一下指令即可复制。回到 WorkBuddy 桌面端，粘贴到本机对话中发送。涉及附件时，只附上您同意处理的文件。</p></li>
      <li><b>确认后再保存</b><p>导入资料前核对来源与内容，定稿前核对全文。工作台不会替您向外发送。</p></li></ol>
      <div class="notice">${icon('shield')}<span>工作台资料保存在这台电脑。交给工作助手的内容按其账号和服务设置处理。</span></div>
      <div class="buttons">${use('morning','复制晨报指令')}${link('查看使用指南','knowledge?category=使用指南')}</div>`);
  }
  function morning() {
    const o=state.ov, a=o.agenda, i=o.intel;
    const block=(label,rows,empty)=>`<section class="brief-part"><h3>${label}</h3>${rows.length?`<ul>${rows.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:content(empty)}</section>`;
    const planned=(a.today||[]).filter(x=>x.status==='planned');
    const overlaps=new Set((o.brief.agenda?.conflicts||[]).flat());
    setDialog('今日晨报',`<p>${esc(o.brief.generated_at)} · 本机记录</p>${a.error?warning('日程'):block('今日安排',planned.map(x=>[overlaps.has(x.id)?'时间冲突':'',x.time||'全天',x.title,x.place].filter(Boolean).join(' · ')),'今天没有待参加的日程。')+
      block('待办事项'+(a.todos_open>5?`（共 ${a.todos_open} 项，显示前 5 项）`:''),focusTodos(o).slice(0,5).map(x=>(x.overdue?'已逾期 · ':'')+(x.priority==='high'?'重要 · ':'')+x.title+(x.due?' · 截止 '+x.due:'')),'暂无待办。')}
      ${block('待确认草稿'+(o.pending_drafts.length>5?`（共 ${o.pending_drafts.length} 份，显示前 5 份）`:''),o.pending_drafts.slice(0,5).map(x=>x.target+' · '+x.first_line),'暂无待确认文稿。')}
      ${block('经营指标',o.brief.kpi_snapshot.map(x=>[x.label,x.value,x.period,x.basis,x.change,x.source].filter(Boolean).join(' · ')),'尚未导入经营报表。')}
      ${i.error?warning('情报'):block('今日情报'+(i.today_count>4?`（共 ${i.today_count} 条，显示前 4 条）`:''),i.today_top.map(x=>x.title+' · '+x.source),'今日简报中暂无情报。')}
      <div class="buttons">${use('morning','复制晨报指令')}${act('关闭','close','','btn')}</div>`);
  }
  function agendaRows(rows,clashes,compact=false) {
    return `<div class="schedule-list">${rows.map(row=>{
      const conflict=clashes.has(row.id), planned=row.status==='planned';
      const info=[row.place,row.people,compact?'':row.note].filter(Boolean).join(' · ');
      return `<div class="event ${planned?'':'closed'}"><div class="hour">${esc(row.time||'全天')}${row.end?`<small>${esc(row.end)}</small>`:''}</div><div class="track"></div>
        <div class="expand"><strong>${esc(row.title)}</strong>${info?content(info):''}</div>
        ${conflict?tag('时间冲突','danger'):!planned?tag(row.status==='done'?'已完成':'已取消'):''}
        ${!compact && planned ? copy('',instruction('add',`请调出老板工作台 ${row.date} 的日程 ${row.id}，与我核对后再调整时间或状态。`,row.id),'icon-button'):''}</div>`;
    }).join('')}</div>`;
  }
  function todoRows(rows,compact=false) {
    return `<div class="todo-list">${rows.map(item=>`<div class="todo-row">
      <span class="priority ${item.overdue?'danger':item.priority==='high'?'high':''}"></span>
      <div class="expand"><strong>${esc(item.title)}</strong>${content([item.due?'截止 '+item.due:'未设期限',!compact?item.note:''].filter(Boolean).join(' · '))}</div>
      ${item.overdue?tag('逾期','danger'):item.priority==='high'?tag('重要','gold'):''}
      ${compact?'':copy('',instruction('todo','请调出老板工作台的待办 '+item.id+'，先核对该事项，再询问我如何处理。',item.id),'icon-button')}</div>`).join('')}</div>`;
  }
  function focusTodos(o) {
    const rows=o.brief.agenda?.todos||o.agenda.todos||[];
    const rank=x=>x.overdue?0:x.due===today()?1:x.priority==='high'?2:3;
    return [...rows].sort((a,b)=>rank(a)-rank(b));
  }
  function greeting(h) {
    return (h<5?'夜深了':h<9?'早上好':h<12?'上午好':h<14?'中午好':h<18?'下午好':'晚上好')+'，董事长';
  }
  function monthGrid(day) {
    const first=day.slice(0,8)+'01', start=shift(first,-((new Date(first+'T12:00:00Z').getUTCDay()+6)%7));
    const days=Array.from({length:42},(_,n)=>shift(start,n));
    if (days[35].slice(5,7)!==day.slice(5,7)) days.length=35;
    return `<div class="month-grid">${[...'一二三四五六日'].map(d=>`<span>${d}</span>`).join('')}${days.map(d=>
      `<a href="#agenda?date=${d}" aria-label="${d.slice(0,4)}年${dayText(d)}" ${d===day?'aria-current="date"':''} class="${d.slice(5,7)===day.slice(5,7)?'':'adjacent'}">${+d.slice(8)}</a>`).join('')}</div>`;
  }
  function miniTrend(series,index) {
    if (!series || series.length<2) return '';
    const data=series.slice(-18), low=Math.min(...data), high=Math.max(...data);
    const coords=data.map((n,i)=>[+(i*200/(data.length-1)).toFixed(1), +(high===low?22:(38-32*(n-low)/(high-low))).toFixed(1)]);
    const points=coords.map(([x,y])=>`${x},${y}`).join(' ');
    const last=coords[coords.length-1];
    return `<svg class="mini-trend" viewBox="0 0 200 44" aria-hidden="true" preserveAspectRatio="none">
      <defs><linearGradient id="spark-${index}" x2="0" y2="1"><stop stop-color="var(--cyan)" stop-opacity=".36"/><stop offset="1" stop-color="var(--cyan)" stop-opacity="0"/></linearGradient></defs>
      <path d="M0 11H200M0 22H200M0 33H200M50 0V44M100 0V44M150 0V44" stroke="var(--line)" stroke-width="0.6" stroke-dasharray="2 4"/>
      <path fill="url(#spark-${index})" d="M${points}V44H0Z"/>
      <polyline points="${points}" fill="none" stroke="var(--cyan)" stroke-opacity=".3" stroke-width="4" stroke-linejoin="round"/>
      <polyline points="${points}" fill="none" stroke="var(--cyan)" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M${last[0]-4} ${last[1]}H${last[0]+4}M${last[0]} ${last[1]-4}V${last[1]+4}" stroke="var(--cyan)" stroke-width="0.9" stroke-opacity=".75"/>
      <circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="var(--surface-solid)" stroke="var(--cyan)" stroke-width="1.6"/></svg>`;
  }
  function home(o,team) {
    const a=o.agenda, i=o.intel, day=today();
    const planned=(a.today||[]).filter(x=>x.status==='planned'), pending=o.draft_counts.pending;
    const conflicts = new Set((a.conflicts||[]).flat());
    const focus=[planned.filter(x=>conflicts.has(x.id)).length?'今天有日程冲突':null,
      a.todos_overdue?`${a.todos_overdue} 项待办已逾期`:null, pending ? `${pending} 份文稿待您确认`:null].filter(Boolean);
    const fresh=!(a.total_schedule||a.todos_open||o.audit_count||o.knowledge.count>o.knowledge.builtin||i.total||o.metrics.kpis.length||pending);
    const summary=a.error||i.error?'部分资料读取失败，请查看操作记录。':focus.length?focus.join('，')+'。':planned.length?`今天有 ${planned.length} 项日程待参加，详情见今日晨报。`:fresh?'从一份晨报开始，或请工作助手安排今天的日程。':'今天没有待参加的日程，可继续处理待办或查看经营动态。';
    const indicators=[
      ['待参加日程',a.error?null:planned.length,'项','calendar','agenda','blue','今日安排'],
      ['未完成待办',a.error?null:a.todos_open,'项','todo','agenda','teal',a.todos_overdue?`${a.todos_overdue} 项已逾期`:'全部待办'],
      ['待确认草稿',pending,'份','draft','drafts',pending?'amber':'blue',pending?'待您定稿':'暂无待办文稿'],
      ['今日情报',i.error?null:i.today_count,'条','radar','intel','blue','政经与行业']
    ];
    const hero=`<a class="hero-wing-stat is-left" href="#agenda"><b>${a.error?'—':num(a.week_count)}</b><span>七日日程</span><i aria-hidden="true"></i></a>
      <div class="hero">
        <div class="hero-date"><i aria-hidden="true"></i><time datetime="${day}">${day.slice(0,4)}年${dayText(day)} · 星期${weekday(day)}</time><i aria-hidden="true"></i></div>
        <h1 id="greeting">${greeting(clock().getUTCHours())}</h1>
        <p>${esc(summary)}</p>
        <div class="hero-actions">
          <button type="button" data-action="morning" class="btn primary hero-cta">${icon('spark',15)}查看今日晨报</button>
        </div>
      </div>
      <a class="hero-wing-stat is-right" href="#knowledge"><i aria-hidden="true"></i><b>${num(o.knowledge.count)}</b><span>资料总数</span></a>`;
    const ratioOf=n=>(n==null?0:n===0?0.08:Math.min(1,0.25+Math.log10(n+1)*0.55));
    const stats=`<div class="stats-dock"><section class="stats" aria-label="今日概览">${indicators.map(([label,n,unit,ic,page,tint,note],idx)=>{
      const ratio=ratioOf(n);
      return `<a class="stat ${tint}" href="#${page}${ic==='todo'?'?view=todo':''}" title="${esc(note)}">
        <span class="stat-label">${label}</span>
        <div class="stat-main">${icon(ic,15)}<strong class="${n>=1000?'large-count':''}">${n==null?'—':num(n)}<small>${n==null?'暂不可用':unit}</small></strong></div>
        ${kpiScale(ratio,tint)}
      </a>`;
    }).join('')}</section></div>`;
    const wing=(cls,idx,name,icName,page,cta,body,foot='')=>`<section class="bento-card hud-wing ${cls}"><div class="hud-wing-in">
      <div class="bento-head"><h2><span class="hud-idx" aria-hidden="true">${idx}</span>${icon(icName,16)}${name}</h2>${link(cta,page)}</div>
      <div class="bento-body">${body}</div>${foot?`<div class="bento-foot">${foot}</div>`:''}</div></section>`;
    const agendaBody=a.error?warning('日程'):(planned.length?`<div class="wing-list">${planned.slice(0,4).map(x=>
      `<a class="wing-event${conflicts.has(x.id)?' is-conflict':''}" href="#agenda">
        <time>${esc(x.time||'全天')}${x.end?'–'+esc(x.end):''}${conflicts.has(x.id)?tag('时间冲突','danger'):''}</time>
        <b>${esc(x.title)}</b>${x.place?`<small>${esc(x.place)}</small>`:''}</a>`).join('')}</div>`:
      monthGrid(day)+`<p class="agenda-empty-note">今日暂无日程${a.tomorrow?.length?`，明天有 ${a.tomorrow.length} 项安排`:''}</p>`);
    const schedule=wing('bento-agenda','01','今日安排','calendar','agenda','全部',agendaBody,
      `<span class="sub">${a.error?'日程暂不可用':planned.length?`共 ${planned.length} 项待参加`:'点击日期查看安排'}</span>${link(planned.length?'打开日程表':'七天安排','agenda')}`);
    const kpis=o.metrics.kpis;
    const metricsBody=kpis.length?`<div class="wing-list">${kpis.slice(0,3).map((k,n)=>{
      const changeCls=k.dir==='down'?'down':k.dir==='up'?'up':'';
      return `<a class="wing-metric" href="#metrics" data-series="${n}">
        <span>${esc(k.label)}</span>
        <b>${esc(k.value)}</b>
        ${k.change?`<em class="wing-change ${changeCls}">${esc(k.change)}</em>`:''}
        ${miniTrend(k.spark,n)}
        <small>${esc([k.period,k.basis].filter(Boolean).join(' · '))}</small></a>`;
    }).join('')}</div>`:
      `<div class="no-metrics"><div class="source-meter">${emptyGauge()}<div class="meter-core">${icon('graph',24)}<strong>暂无报表</strong></div></div>
        <div class="source-count"><span>数据源<b>${num(o.data_sources.length)}</b></span><span>经营指标<b>${num(kpis.length)}</b></span></div>
        ${use('report','复制导入指令','btn small')}</div>`;
    const overview=wing('bento-metrics','02','经营概览','graph','metrics','经营分析',metricsBody,
      `<span class="sub">${kpis.length?`已接入 ${o.data_sources.length} 份数据源`:'同口径导入后自动绘线'}</span>${link('查看详情','metrics')}`);
    const intelItems=(i.today_top&&i.today_top.length?i.today_top:[]).slice(0,2);
    const intelBody=`<div class="globe-stage astrolabe-stage"><canvas class="globe-canvas" aria-hidden="true" title="左右拖动旋转地球"></canvas>
      <span class="globe-badge">${icon('shield',12)}本机只读</span>
      <span class="globe-hint">${icon('rotate',12)}拖动旋转</span></div>`+
      (i.error?warning('情报'):intelItems.length?`<div class="intel-mini">${intelItems.map(x=>
        `<a href="#intel"><span>${esc(x.title)}</span>${tag(sectors[x.sector]||x.source||'简报')}</a>`).join('')}</div>`:
        `<div class="intel-mini"><a href="#intel"><span>${i.total?`已收录 ${num(i.total)} 条情报记录`:'情报库暂未收录最新简报'}</span>${tag('雷达')}</a></div>`)+stats;
    const radar=`<section class="bento-intel" aria-label="全息情报中枢与今日指标">${intelBody}</section>`;
    const keys=list=>`<div class="key-bank">${list.map(key=>{
      const [label,ic]=commands[key];
      return `<button type="button" class="quick" data-action="copy" title="复制${label}指令" aria-label="复制${label}指令" data-prompt="${esc(instruction(key))}">${icon(ic,14)}<span>${label}</span></button>`;
    }).join('')}</div>`;
    const panel=`<div class="control-strip"><div class="control-strip-in">${keys(['add','todo','feed'])}
      <span class="strip-divider" aria-hidden="true"></span>
      <div class="readout-keys">
        <button type="button" data-action="priority">${icon('inbox',14)}待您处理<b>${a.error?'—':num(a.todos_open+pending)}</b></button>
        <a href="#team">${icon('team',14)}专家团队<b>${team?.members?.length||'—'}</b></a>
        <button type="button" data-action="palette">${icon('command',14)}全部指令</button>
      </div>
      <span class="strip-divider" aria-hidden="true"></span>
      ${keys(['report','intel','draft'])}</div></div>`;
    return `<div class="cockpit-home"><div class="home-top">${hero}</div><div class="bento-deck">${schedule}${radar}${overview}</div>${panel}</div>`;
  }
  function priorityPanel(){
    const o=state.ov, a=o.agenda;
    const list=a.error?warning('待办'):a.todos_open?todoRows(focusTodos(o).slice(0,5),true):'';
    const drafts=o.pending_drafts.slice(0,5).map(x=>`<a class="decision" href="#drafts">${icon('draft')}<b>${esc(x.target)}</b>${icon('right',16)}</a>`).join('');
    setDialog('待您处理',`<h3>未来七天</h3>${a.error?warning('日程'):`<div class="week-strip mini">${weekStrip(today(),today(),a.week_by_day)}</div>`}
      <h3>未完成待办</h3>${list||content('暂无未完成的待办。')}${link('查看全部待办','agenda?view=todo')}
      <h3>待确认草稿</h3>${drafts||content('暂无待确认的草稿。')}${link('查看全部草稿','drafts')}`);
  }
  // 消息只展示核对后收录的摘要。其他条目沿用各业务页的只读字段，按记录时间合并。
  function feed(o,data) {
    const kinds={all:'全部',high:'重点',messages:'消息',agenda:'日程待办',intel:'情报',drafts:'草稿',knowledge:'资料'};
    const entries=[];
    const add=(kind,at,headline,summary,source,target,high=false,id='')=>{
      entries.push({kind,at:String(at||''),headline,summary,source,target,high,id});
    };
    for (const row of data.messages) add('messages',row.created_at,row.title,row.summary,row.source,'',row.priority==='high',row.id);
    const a=data.agenda, overlaps=new Set((a.conflicts||[]).flat());
    for (const row of a.week||[]) add('agenda',row.updated_at||row.created_at,row.title,
      [row.date,row.time||'全天',row.place,overlaps.has(row.id)?'时间冲突':''].filter(Boolean).join(' · '),row.source||'七天安排',
      'agenda?date='+encodeURIComponent(row.date),overlaps.has(row.id));
    for (const row of a.todos||[]) add('agenda',row.created_at,row.title,
      [row.overdue?'已逾期':'待办',row.due?'截止 '+row.due:'未设期限'].join(' · '),row.source||'待办事项','agenda?view=todo',row.overdue||row.priority==='high');
    for (const row of data.intel.recent||[]) add('intel',row.created_at,row.title,row.summary,row.source,'intel',row.impact==='high');
    for (const row of data.drafts) add('drafts',row.decided_at||row.created_at,row.target,row.first_line,
      {pending:'待确认',confirmed:'已定稿',rejected:'已放弃'}[row.status]||'草稿','drafts',row.status==='pending',row.id);
    for (const row of o.knowledge.recent.filter(x=>!x.builtin)) add('knowledge',row.updated_at,row.title,
      row.category,row.source||'公司资料','knowledge',false,row.id);
    entries.sort((a,b)=>b.at.localeCompare(a.at));
    const countHigh=entries.filter(x=>x.high).length;
    const matches=entries.filter(x=>f.feedKind==='all'||(f.feedKind==='high'?x.high:x.kind===f.feedKind));
    const {rows,controls}=paginate(matches,'feedPage',12);
    const labels=Object.fromEntries(Object.entries(kinds).map(([k,v])=>[k,v+' '+(k==='all'?entries.length:k==='high'?countHigh:entries.filter(x=>x.kind===k).length)]));
    const channels=card(title('信息来源','','01'),`<div class="feed-tabs">${tabs('feedFilter',labels,f.feedKind)}</div>
      <div class="card-foot">消息由您通过工作助手确认收录。这里也会汇总七天日程、未完成待办、情报、草稿和最近资料。</div>`,'feed-tuner');
    const items=rows.map(x=>{
      const when=x.at.startsWith(today())?'今天 '+x.at.slice(11,16):x.at.slice(0,16);
      let action;
      if(x.kind==='messages') {
        action=/^f-[0-9-]+$/.test(x.id)?copy('复制处理指令',instruction('feed','请在老板工作台用 feed list 调出编号 '+x.id+' 的消息摘要，先与我核对，再按我的要求起草回复、登记待办或归档。不要自动发送或归档。'),'link'):'';
      } else if(x.kind==='knowledge') {
        action=copy('复制查阅指令',instruction('knowledge','请向我展示这条资料的来源和内容。',x.id),'link');
      } else {
        action=`<a class="link" href="#${esc(x.target)}" ${x.kind==='drafts'?`data-open-draft="${esc(x.id)}"`:''}>查看${kinds[x.kind]}${icon('right',15)}</a>`;
      }
      return `<article class="feed-item">${badge(pages[x.kind]?.[1]||'inbox',x.high?'amber':'blue')}
        <div class="expand"><div class="feed-meta">${tag(kinds[x.kind])}${x.high?tag('重点','gold'):''}<span>${esc(x.source)}</span><time>${esc(when)}</time></div>
        <h3>${esc(x.headline)}</h3>${x.summary?`<p>${esc(x.summary)}</p>`:''}${action}</div></article>`;
    }).join('');
    const empty=entries.length?'该分类暂无动态':'还没有业务动态';
    const body=card(title(kinds[f.feedKind]+'动态',content('共 '+matches.length+' 条'),'02'),
      (a.error?warning('日程'):'')+(data.intel.error?warning('情报'):'')+
      (items||blank('inbox',empty,'将需要跟进的消息交给工作助手，核对来源和摘要后就能在这里查看。',use('feed','复制收录指令','btn small')))+controls,'feed-list');
    return heading('feed',use('feed','复制收录消息指令'))+`<div class="feed-layout">${channels}${body}</div>`;
  }
  function weekStrip(start,chosen,counts) {
    return Array.from({length:7},(_,n)=>{
      const day=shift(start,n), events=counts[day]||0;
      const label=`${dayText(day)}，星期${weekday(day)}，${events}项待参加`;
      return `<a href="#agenda?date=${day}&amp;start=${start}" class="day ${events?'busy':''}" aria-label="${label}" title="${label}" ${day===chosen?'aria-current="date"':''}><span>${day===today()?'今天':'周'+weekday(day)}</span><b>${+day.slice(8)}</b><i></i></a>`;
    }).join('');
  }
  function agenda(o,a) {
    if (o.agenda.error || !a || a.error) return heading('agenda')+warning('日程');
    const day=a.date, start=a.week_start;
    const daily=paginate(a.today,'dayPage',10), weekly=paginate(a.week,'weekPage',12);
    const tasks=paginate(a.todos.filter(x=>f.todo==='all'||(f.todo==='overdue'?x.overdue:x.priority==='high')),'todoPage',10);
    const head=`<div class="week-nav">${act('','prev','left','icon-button','aria-label="上一周"')}<span>${dayText(start)} 至 ${dayText(shift(start,6))}</span>${act('','next','right','icon-button','aria-label="下一周"')}${act('今天','today','','btn small')}</div>`;
    const month=`<div class="date-pick"><label for="date">选择日期</label><input id="date" aria-label="选择日期" type="date" min="1900-01-01" max="2199-12-24" value="${day}"></div>`;
    const clashes=new Set(a.conflicts.flat());
    const agendaCard=card(title('日程表',month,'01'),head+`<div class="week-strip">${weekStrip(start,day,a.week_by_day)}</div>
      <div class="section-title"><h3>${dayText(day)} · 星期${weekday(day)}</h3>${content(`待参加 ${a.week_by_day[day]||0} 项`)}</div>`+
      (daily.rows.length?agendaRows(daily.rows,clashes)+daily.controls:blank('calendar','这一天暂无安排','您可以选择其他日期，或请工作助手登记日程。',copy('复制日程指令',instruction('add',`请帮我在老板工作台记录 ${day} 的日程，先请我补充时间、事项和地点，再检查冲突。`),'btn small'))),'daily');
    const todos=card(title('未完成待办 '+count(a.todos_open),use('todo','复制待办指令','link'),'02'),tabs('todoFilter',{all:'全部',high:'重要 '+a.todos_high,overdue:'已逾期 '+a.todos_overdue},f.todo)+
      (tasks.rows.length?todoRows(tasks.rows)+tasks.controls:blank('todo',f.todo==='all'?'暂无未完成的待办':'没有符合条件的待办','工作助手登记的待办会显示在这里。'))+
      `<div class="card-foot">今天已完成 ${a.todos_done_today} 项</div>`,'todos');
    const week=card(title('七天安排概览',content(`待参加 ${a.week_count} 项`),'03'),
      (a.conflicts.length?notice(`有 ${a.conflicts.length} 组安排时间重叠，请与工作助手核对。`,'warn'):'')+
      (weekly.rows.length?`<div class="week-rows">${weekly.rows.map(x=>`<a href="#agenda?date=${x.date}&amp;start=${start}"><time>${dayText(x.date)} 周${weekday(x.date)}</time><b>${esc(x.time||'全天')}</b><span>${esc(x.title)}</span>${clashes.has(x.id)?tag('时间冲突','danger'):''}${icon('right',15)}</a>`).join('')}</div>`+weekly.controls:`<p class="sub">这七天暂无已安排的日程。</p>`),'weekly');
    return heading('agenda',use('add','复制日程指令'))+`<div class="columns">${agendaCard}${todos}</div>`+week;
  }
  function chart(values,labels,unit,id) {
    if (!values.length) return '';
    const w=700,h=188,padX=32,padY=22, low=Math.min(...values), high=Math.max(...values), span=high-low||1;
    const xy=values.map((v,i)=>[values.length===1?w/2:padX+i*(w-padX*2)/(values.length-1),high===low?h/2:padY+(high-v)*(h-padY*2)/span]);
    const path=xy.map(([x,y],i)=>(i?'L':'M')+x.toFixed(2)+' '+y.toFixed(2)).join(' ');
    const hGrid=[0,1,2,3,4].map(i=>{
      const y=(padY+i*(h-padY*2)/4).toFixed(1);
      return `<path d="M${padX} ${y}H${w-padX}" stroke="var(--line)" stroke-width="${i===4?1:0.8}" stroke-dasharray="${i===4?'none':'3 5'}"/>`+
        `<path d="M${padX-5} ${y}H${padX}M${w-padX} ${y}H${w-padX+5}" stroke="var(--cyan)" stroke-opacity=".55" stroke-width="1"/>`;
    }).join('');
    const vCount=Math.min(8,Math.max(4,values.length+2));
    const vGrid=Array.from({length:vCount},(_,i)=>{
      const x=(padX+i*(w-padX*2)/(vCount-1)).toFixed(1);
      return `<path d="M${x} ${padY}V${h-padY}" stroke="var(--line)" stroke-opacity=".55" stroke-width="0.7" stroke-dasharray="2 6"/>`;
    }).join('');
    const reticles=xy.map(([x,y])=>`<path d="M${(x-9).toFixed(1)} ${y.toFixed(1)}H${(x-6).toFixed(1)}M${(x+6).toFixed(1)} ${y.toFixed(1)}H${(x+9).toFixed(1)}M${x.toFixed(1)} ${(y-9).toFixed(1)}V${(y-6).toFixed(1)}M${x.toFixed(1)} ${(y+6).toFixed(1)}V${(y+9).toFixed(1)}" stroke="var(--cyan)" stroke-opacity=".62" stroke-width="1"/>`).join('');
    return `<div class="chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(`共 ${values.length} 个记录，最低 ${num(low)}${unit}，最高 ${num(high)}${unit}`)}">
      <defs>
        <linearGradient id="fill-${id}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--cyan)" stop-opacity=".24"/><stop offset=".65" stop-color="var(--accent)" stop-opacity=".06"/><stop offset="1" stop-color="var(--blue)" stop-opacity="0"/></linearGradient>
        <filter id="glow-${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      </defs>
      ${vGrid}${hGrid}
      <path d="${path} L${xy[xy.length-1][0].toFixed(2)} ${(h-padY).toFixed(1)} H${xy[0][0].toFixed(2)} Z" fill="url(#fill-${id})"/>
      <path d="${path}" fill="none" stroke="var(--cyan)" stroke-opacity=".24" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      <path class="trendline" d="${path}" fill="none" stroke="var(--cyan)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      ${reticles}
      ${xy.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="4.2" fill="var(--surface-solid)" stroke="var(--cyan)" stroke-width="2.2" filter="url(#glow-${id})"><title>${esc(labels[i])} · ${num(values[i])}${esc(unit)}</title></circle>`).join('')}</svg>
      <div class="chart-labels"><span>${esc(labels[0])}</span>${values.length>1?`<span>${esc(labels[labels.length-1])}</span>`:''}</div></div>`;
  }
  function metrics(o) {
    const rows=o.metrics.kpis||[];
    const intro=heading('metrics',use('report','复制导入指令'));
    if (!rows.length) return intro+card('',blank('graph','准备第一份经营报表','把报表交给工作助手，核对后就能在这里查看每项指标的走势和来源。',use('report','复制报表导入指令')),'large-empty')+
      card(title('报表需要哪些信息'),`<div class="field-grid">${[['指标名称','要跟踪的经营数据'],['统计期间','年、季度、月或日'],['数值与单位','保留原币种和单位'],['统计口径','核对范围与计算方式'],['数据来源','注明原始报表和出处']].map(([h,p],i)=>`<div><em>${pad(i+1)}</em><h3>${h}</h3>${content(p)}</div>`).join('')}</div>`);
    f.series=Math.min(f.series,rows.length-1); const k=rows[f.series];
    const tiles=`<section class="kpi-grid">${rows.map((item,n)=>`<button type="button" data-action="series" data-value="${n}" class="kpi card" aria-pressed="${n===f.series}"><span>${esc(item.label)}</span><strong>${esc(item.value)}</strong><span class="change ${item.dir==='down'?'lower':item.dir==='up'?'higher':''}">${esc(item.change||'暂无可比期间')}</span>${content([item.period,item.basis].filter(Boolean).join(' · '))}</button>`).join('')}</section>`;
    const data=k.spark||[], periods=k.periods||[];
    const trend=card(title(esc(k.label)+' · 走势',tag(k.unit||'原表单位'),'01'),`<div class="chart-meta">${content([k.basis,k.period,k.source].filter(Boolean).join(' · '))}</div>`+
      (data.length>1?chart(data,periods,k.unit,'metric'):notice('仅有一期记录，导入其他同口径期间后即可对比。'))+
      `<div class="series-data">${periods.map((p,n)=>`<div><span>${esc(p)}</span><b>${num(data[n])}${esc(k.unit)}</b></div>`).reverse().join('')}</div>`);
    const sources=card(title('报表来源',count(o.data_sources.length),'02'),o.data_sources.map(s=>`<div class="source-row">${badge('file')}<div>${esc(s.name)}${content(s.created_at)}</div></div>`).join('')||content('尚未登记来源。'));
    return intro+tiles+`<div class="columns">${trend}${sources}</div>`;
  }
  function sourceLink(url,source) {
    try {
      const u=new URL(url);
      if (['http:','https:'].includes(u.protocol) && !u.username && !u.password) return `<a href="${esc(u.href)}" class="link" rel="noopener noreferrer" target="_blank">${esc(source)}${icon('jump',14)}</a>`;
    } catch {}
    return esc(source);
  }
  function intel(o,i) {
    const intro=heading('intel',use('intel','复制更新指令'));
    if (i.error) return intro+warning('情报');
    const matches=i.recent.filter(x=>f.intel==='all'||(f.intel==='high'?x.impact==='high':x.kind===f.intel));
    const {rows,controls}=paginate(matches,'intelPage',10);
    const recent=card(title('情报记录',content(`共 ${matches.length} 条`),'03'),tabs('intelFilter',{all:'全部', news:'政经要闻',industry:'行业动态',high:'重点关注'},f.intel)+
      (rows.length?rows.map(x=>`<article class="story"><div class="between"><div class="tags">${tag(sectors[x.sector]||'其他')}${x.impact==='high'?tag('重点','gold'):''}</div>${content(x.published?x.published+' 发布':(x.brief_date?x.brief_date+' 简报':'未注明发布日期'))}</div><h3>${esc(x.title)}</h3>
      ${x.summary?`<p>${esc(x.summary)}</p>`:''}${x.why?`<p class="why"><strong>影响</strong> ${esc(x.why)}</p>`:''}<div class="source">来源　${sourceLink(x.url,x.source)}</div></article>`).join(''):
        blank('radar',i.recent.length?'该分类暂无情报':'暂无情报记录','工作助手可根据关注清单整理公开资料，核对来源后再记录。',use('intel','复制更新指令','btn small')))+controls,'stories');
    const topics=card(title('关注清单',count(i.topics.news.length+i.topics.industry.length),'02'),['news','industry'].map(k=>
      `<details class="topic" ${k==='news'?'open':''}><summary>${k==='news'?'政经要闻':'地产与矿产'}${icon('down',15)}</summary><ul>${i.topics[k].map(t=>`<li>${esc(t)}</li>`).join('')||'<li>暂无关注主题</li>'}</ul></details>`).join('')+
      copy('调整关注清单',instruction('intel','请列出老板工作台当前关注的情报主题，询问我希望增减的内容，等我确认后再调整。'),'link'));
    const quotes=card(title('已记录行情',content('按资料日期展示'),'04'),i.quotes.length?`<div class="quotes">${i.quotes.map((q,n)=>
      `<div class="quote"><div class="between"><h3>${esc(q.name)}</h3>${q.stale_days<0?tag('日期在未来，请核对','danger'):q.stale_days>0?tag(`${q.stale_days} 天前`,'gold'):tag('今日','success')}</div><strong>${num(q.value)} <small>${esc(q.unit)}</small></strong>
      ${q.change_pct!=null?content(`变动 ${q.change_pct>0?'+':''}${num(q.change_pct)}% · ${q.change_pct_source==='auto'?'较上一笔计算':q.change_pct_source==='manual'?'手工录入':'历史记录'}`):''}
      ${q.history.length>1?chart(q.history.map(p=>p.value),q.history.map(p=>p.date),q.unit,'quote'+n):''}${content(q.date+' · '+q.source)}</div>`).join('')}</div>`:content('暂无行情。工作助手记录价格或汇率时，请同时提供来源、日期和计量单位。'));
    const sectors7=Object.entries(i.by_sector_7d||{}).sort((a,b)=>b[1]-a[1]);
    const breakdown=sectors7.length?card(title('近七天分布','','01'),sectors7.map(([name,n])=>`<div class="bar"><span>${sectors[name]||'其他'}</span><i style="--length:${100*n/sectors7[0][1]}%"></i><b>${num(n)}</b></div>`).join('')):'';
    return intro+`<div class="columns radar-grid"><div class="vstack"><canvas id="globe" class="globe-canvas" aria-hidden="true" title="左右拖动旋转地球"></canvas>${breakdown}${topics}</div>${recent}</div>`+quotes;
  }
  function pager(action, offset, total, size) {
    if (total<=size) return '';
    return `<div class="pager">${act('上一页',action,'left','btn small',`data-value="${offset-size}" ${offset===0?'disabled':''}`)}${content(`第 ${Math.floor(offset/size)+1} 页，共 ${Math.ceil(total/size)} 页`)}${act('下一页',action,'right','btn small',`data-value="${offset+size}" ${offset+size>=total?'disabled':''}`)}</div>`;
  }
  // 先在完整列表上筛选，刷新后如末页已清空则回到有效页。
  function paginate(items,key,size) {
    const last=Math.max(0,Math.ceil(items.length/size)-1)*size;
    const offset=f[key]=Math.min(last,Math.max(0,f[key]));
    return {rows:items.slice(offset,offset+size),controls:pager(key,offset,items.length,size)};
  }
  function knowledge(o,k) {
    const cats=Object.entries(o.knowledge.categories).sort(([a],[b])=>a.localeCompare(b,'zh'));
    const input=`<form id="knowledge-search" class="search-form"><label class="search-field">${icon('search')}<input id="query" type="search" aria-label="搜索知识库" placeholder="搜索标题、正文或来源" value="${esc(f.q)}" maxlength="160"></label><button class="btn primary" type="submit">搜索</button></form>`;
    const cat=(key,label,total)=>`<button type="button" class="category" data-action="category" data-value="${esc(key)}" aria-pressed="${f.cat===key}"><span>${esc(label)}</span>${count(total)}</button>`;
    const category=card(title('资料分类','','01'),`<div class="categories">${cat('','全部资料',o.knowledge.count)}${cats.map(([key,n])=>cat(key,key,n)).join('')}</div><div class="card-foot">公司资料 ${o.knowledge.count-o.knowledge.builtin} 份 · 内置指南 ${o.knowledge.builtin} 篇</div>`,'category-list');
    const docs=[...k.documents].sort((a,b)=>Number(!!a.builtin)-Number(!!b.builtin)||(a.id==='guide-start'?-1:b.id==='guide-start'?1:0));
    const items=docs.map((x,index)=>{
      const follow=`请查阅老板工作台知识库中编号为 ${x.id} 的资料，告诉我来源、主要内容和需要核实的地方。`;
      const symbol=[/经营|计划|报表/,/会议|纪要|合作/,/财务|预算|资金/,/团队|组织|人事/].findIndex(pattern=>pattern.test(x.title));
      return `<details class="document" data-doc="${esc(x.id)}"><summary><span class="folder-art">${docIcon(symbol<0?index:symbol)}</span><strong>${esc(x.title)}</strong></summary>
        <div class="doc-body">${content([x.category,x.source,x.updated_at?.slice(0,10)].filter(Boolean).join(' · '))}${x.builtin?`<p>${esc(x.content)}</p>`:`<p>资料正文可在工作助手对话中查阅。编号 ${esc(x.id)}</p>${copy('复制查阅指令',instruction('knowledge',follow,x.id),'link')}`}</div></details>`;
    }).join('');
    return heading('knowledge',use('knowledge','复制收录指令'))+`<div class="library">${category}${card(input,`<div class="section-title"><h2>${esc(f.cat||'全部资料')} ${count(k.count)}</h2>${f.q||f.cat?act('清除筛选','reset','','link'):''}</div>${items?`<div class="folders">${items}</div>`:blank('search','没有找到匹配的资料','换一个关键词，或清除分类筛选后再试。')}${pager('knowledgePage',f.offset,k.count,12)}`,'results')}</div>`;
  }
  function drafts(o,data) {
    const names={all:'全部',pending:'待确认',confirmed:'已定稿',rejected:'已放弃'};
    const counts=o.draft_counts;
    const {rows,controls}=paginate(data.drafts.filter(x=>f.draft==='all'||x.status===f.draft),'draftPage',10);
    const selected=rows.find(x=>x.id===f.draftId)||rows[0];
    const list=rows.map(x=>{
      const active=x===selected;
      const prompt=instruction('draft',`请在老板工作台查阅草稿 ${x.id}，展示对象、完整原文和当前状态，先不要修改、定稿或发送。`,x.id);
      const preview=active?`<section class="paper card" id="draft-preview" aria-live="polite">
        <h2>${esc(x.target)}</h2>${content([x.id,x.source,x.decided_at?'处理于 '+x.decided_at:''].filter(Boolean).join(' · '))}
        <p>${esc(x.first_line)}${x.first_line.length===80?'…':''}</p>
        ${copy('复制查阅指令',prompt,'btn primary')}${content('这里只显示摘要，请向工作助手核对全文。')}</section>`:'';
      return `<article class="draft-row"><button class="draft-choice" type="button" data-action="draftSelect" data-value="${esc(x.id)}" aria-pressed="${active}" aria-controls="draft-preview">
        <strong>${esc(x.target)}</strong><span class="between">${content('创建于 '+x.created_at)}${tag(names[x.status]||'待核对',x.status==='confirmed'?'success':x.status==='pending'?'gold':'')}</span>
        </button>${preview}</article>`;
    }).join('');
    const statuses=Object.fromEntries(Object.entries(names).map(([k,label])=>[k,`${label} ${k==='all'?data.drafts.length:counts[k]}`]));
    const empty=f.draft==='all'?'还没有草稿':`暂无${names[f.draft]}的草稿`;
    const filters=tabs('draftFilter',statuses,f.draft);
    return heading('drafts',use('draft','复制起草指令'))+(list?`<section class="card drafts review" style="--rows:${rows.length}">${filters}${list}${controls}</section>`:
      card(filters,blank('draft',empty,'请告诉工作助手写给谁、想表达什么，再来这里核对草稿。',use('draft','复制起草指令','btn')),'drafts'));
  }
  function team(o,t) {
    if (!t) return heading('team')+warning('团队配置');
    const ready=t.skills.filter(x=>x.installed).length;
    // 肖像图为四列三行，按岗位映射，避免登记顺序改变时出现错配。
    const roster=['chairman-office-team-lead','executive-secretary','investment-analyst','legal-compliance','mining-advisor','strategy-advisor','property-advisor','message-gatekeeper','indonesia-business-advisor','chamber-secretary','trilingual-translator'];
    const portraits=[0,1,7,2,4,5,8,3,9,6,10];
    const rank=m=>roster.includes(m.id)?roster.indexOf(m.id):roster.length;
    const people=[...t.members].sort((a,b)=>rank(a)-rank(b)).map(m=>{
      const n=portraits[rank(m)];
      const photo=n===undefined?(m.avatar?`<img class="fallback" src="${esc(m.avatar)}" alt="">`:badge('team')):
        `<img src="/advisors.png" alt="" style="left:-${n%4*100}%;top:-${Math.floor(n/4)*100}%">`;
      const prompt=instruction(m.id,`请以${m.title}的角度协助我。${experts[m.id]||'先询问我的需求。'}`);
      return `<article class="person card">
        <details data-doc="${esc(m.id)}"><summary><span class="portrait"><span>${photo}</span></span>
          <span class="role-name"><strong>${esc(m.title)}</strong>${icon('down',15)}</span></summary>
          <p><strong>${esc(m.name)}</strong> · ${esc(experts[m.id]||'向工作助手了解这位专家的分工。')}</p>
        </details>${act('复制任务指令','copy','copy','person-copy',`aria-label="复制${esc(m.title)}任务指令" data-prompt="${esc(prompt)}"`)}</article>`;
    }).join('');
    const status=`<section class="team-status">${badge('team')}<h2>${esc(t.team||'董事长办公室')}</h2>
      ${content(`${t.members.length} 位专家`)}${content(`技能核对 ${ready} / ${t.skills.length}`)}${tag(t.installed?'团队配置已核对':'团队配置待核对',t.installed?'success':'gold')}</section>`;
    return heading('team',use('diagnose','复制诊断指令'),`点击肖像查看分工，复制任务指令交给工作助手。${t.preview?'当前仅核对独立预览配置。':''}`)+
      `<div class="experts">${people}${status}</div>`+
      card(title('技能配置',content('本机文件与登记校验'),'01'),`<div class="skill-list">${t.skills.map(s=>`<div>${icon(s.installed?'check':'info',17)}${skills[s.name]||'工作台技能'}${tag(s.installed?'已配置':'待核对',s.installed?'success':'gold')}</div>`).join('')}</div>`+
        notice('实际启用状态请在工作助手内查看。若新技能暂未出现，可以新建本机对话，或请助手按安装说明直接调用工作台。'));
  }
  // 只归类工作台已有的记录。未认识的旧动作保留在「其他」里，避免静默丢失。
  const auditKinds={all:'全部',feed:'消息',agenda:'日程待办',metrics:'经营',knowledge:'资料',intel:'情报',drafts:'草稿',other:'其他'};
  function auditKind(action) {
    if (/消息摘要/.test(action)) return 'feed';
    if (/日程|待办/.test(action)) return 'agenda';
    if (/报表|数据源|指标/.test(action)) return 'metrics';
    if (/公司资料|知识库/.test(action)) return 'knowledge';
    if (/情报|行情/.test(action)) return 'intel';
    if (/草稿/.test(action)) return 'drafts';
    return 'other';
  }
  function logStamp(item) {
    const date=String(item.created_at||'');
    return /^\d{4}-\d\d-\d\d(?: |T|$)/.test(date)?date.slice(0,10):'';
  }
  function elapsed() {
    if (state.offline) return '暂不可用';
    const seconds=Math.floor((Date.now()+state.skew)/1000-state.ov.started_at);
    if (!Number.isFinite(seconds)||seconds<0) return '暂不可用';
    return [Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60].map(pad).join(':');
  }
  function updateRuntime() {
    const time=$('uptime');
    if (!time) return;
    const value=elapsed();
    if(time.textContent!==value) time.textContent=value;
    const label=state.offline?'连接中断':'已连接';
    if ($('service-label').textContent!==label) $('service-label').textContent=label;
  }
  function audit(o,extra) {
    const logs=extra.audit, day=today();
    const days=Array.from({length:7},(_,i)=>shift(day,i-6));
    if (!days.includes(f.auditDate)) f.auditDate='';
    const labels=Object.fromEntries(Object.entries(auditKinds).filter(([key])=>key!=='other'||logs.some(x=>auditKind(x.action)==='other')));
    if (!Object.prototype.hasOwnProperty.call(labels,f.auditKind)) f.auditKind='all';
    const scoped=logs.filter(x=>f.auditKind==='all'||auditKind(x.action)===f.auditKind);
    const byDay=days.map(date=>scoped.filter(x=>logStamp(x)===date).length);
    const max=Math.max(1,...byDay), weekTotal=byDay.reduce((a,b)=>a+b,0);
    const rows=f.auditDate?scoped.filter(x=>logStamp(x)===f.auditDate):scoped;
    const filtered=!!f.auditDate||f.auditKind!=='all';
    const {rows:shown,controls}=paginate(rows,'auditPage',20);
    const bars=days.map((date,i)=>{
      const n=byDay[i],label=date===day?'今天':date.slice(5).replace('-','/');
      return `<button type="button" class="activity-day${date===day?' current':''}" data-action="auditDate" data-value="${date}" aria-pressed="${f.auditDate===date}" aria-label="${dayText(date)}，${n} 条变更" title="${dayText(date)} · ${n} 条变更">
        <i aria-hidden="true" style="--level:${100*n/max}%"><b>${num(n)}</b><span></span></i><span>${label}</span></button>`;
    }).join('');
    const activity=card(title('七日变更统计',`<div class="activity-total">${labels[f.auditKind]} · <strong>${num(weekTotal)}</strong> 条</div>`,'01'),`<div class="activity-inner">
      <div class="activity-plot" role="group" aria-label="按日期筛选变更，再次选择可取消">${bars}</div></div>`,'activity');
    let last=null;
    const timeline=shown.map(x=>{
      const date=logStamp(x),group=auditKind(x.action);
      const stamp=date===day?'今天':date===shift(day,-1)?'昨天':'';
      const groupHead=date===last?'':`<h3 class="log-day">${stamp?`<span>${stamp}</span>`:''}${esc(date||'日期未登记')}</h3>`;
      last=date;
      return `${groupHead}<article class="log-row"><time>${esc(date?String(x.created_at).slice(11,19):'—')}</time>
        <span class="log-pin ${group}">${icon(pages[group]?.[1]||'history',16)}</span><div class="expand"><strong>${esc(x.action)}</strong>${x.detail?`<p>${esc(x.detail)}</p>`:''}</div></article>`;
    }).join('');
    const list=card(title('操作时间轴',filtered?act('清除筛选','auditReset','close','link'):content(`已保留 ${num(logs.length)} 条`),'02'),
      (logs.length?tabs('auditFilter',labels,f.auditKind):'')+
      (filtered?`<div class="active-filter">${icon('scan',16)}${f.auditDate?dayText(f.auditDate):'所有日期'} · ${labels[f.auditKind]} · ${num(rows.length)} 条</div>`:'')+
      (timeline||blank('history',filtered?'没有符合条件的记录':'暂无操作记录',filtered?'请选择其他日期或清除筛选。':'记录日程、导入报表或确认草稿后，变更会按时间排列。'))+controls,'timeline');
    const info=[['工作台版本',o.version],['本机地址',location.host],['访问范围','仅限本机 · 只读']];
    const serviceCard=card(title('本机服务状态','<span class="service-tag"><i class="online-dot"></i><span id="service-label">'+(state.offline?'连接中断':'已连接')+'</span></span>','03'),
      `<div class="runtime">${runtimeDial()}<div><span>运行时长</span><strong id="uptime">${elapsed()}</strong></div></div>
        ${use('diagnose','复制诊断指令')}<dl>${info.map(([key,value])=>`<div><dt>${key}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`,'service-panel');
    const data=card(title('本机资料',link('使用指南','knowledge?category=使用指南'),'04'),
      `<div class="vault-summary">${badge('shield','teal')}<div><strong>${num(o.knowledge.count-o.knowledge.builtin)} 份公司资料</strong>${content(`内置指南 ${o.knowledge.builtin} 篇`)}</div></div>
        <p>重装或正常卸载时保留工作资料。更换电脑前，请先备份工作台的数据目录。</p>`,'vault');
    return heading('audit',act('使用帮助','help','help','btn'))+`<div class="columns audit-grid"><div class="vstack">${activity}${list}</div><div class="vstack">${serviceCard}${data}</div></div>`;
  }
  const renderers={home,feed,agenda,metrics,intel,knowledge,drafts,team,audit};
  function stopVisuals() {
    for (const stop of state.stopGlobes) stop();
    state.stopGlobes = [];
  }
  function render(keep=false,part='') {
    const target=single() && part && sectionFor(part);
    const view=target || $('workspace'), pos=window.scrollY, old=view.querySelector('#query');
    const anchor=keep && single() && sectionFor(state.page);
    const top=anchor && anchor.getBoundingClientRect().top;
    const input=old?{value:old.value,focus:old===document.activeElement,from:old.selectionStart,to:old.selectionEnd}:null;
    const opened=keep?[...view.querySelectorAll('details[open]')].map(x=>x.dataset.doc || x.querySelector('summary')?.textContent):[];
    const focus=document.activeElement;
    const key=keep && view.contains(focus) && focus.dataset.action ? [focus.dataset.action,focus.dataset.value,focus.dataset.prompt] : null;
    const body=page=>renderers[page](state.ov,state.extra[page]);
    if (target) {
      view.innerHTML=body(part);
    } else {
      stopVisuals();
      view.innerHTML=single()?sectionKeys.map(page=>
        `<section class="deck-section" data-section="${page}" tabindex="-1" aria-label="${pages[page][0]}">${body(page)}</section>`
      ).join(''):body(state.page);
    }
    view.querySelectorAll('.icon-button[data-action="copy"]').forEach(b=>{b.title='复制处理指令'; b.setAttribute('aria-label',b.title);});
    if (target) {
      view.querySelectorAll('canvas.globe-canvas').forEach(canvas=>state.stopGlobes.push(window.createGlobe(canvas)));
    } else {
      $('workspace').querySelectorAll('canvas.globe-canvas').forEach(canvas=>state.stopGlobes.push(window.createGlobe(canvas)));
    }
    if (keep) {
      view.querySelectorAll('details').forEach(x=>x.open=opened.includes(x.dataset.doc||x.querySelector('summary')?.textContent));
      if (input && $('query')) {
        $('query').value=input.value;
        if (input.focus) { $('query').focus({preventScroll:true}); $('query').setSelectionRange(input.from,input.to); }
      }
      if (key) [...view.querySelectorAll('[data-action]')].find(b=>b.dataset.action===key[0] && b.dataset.value===key[1] && b.dataset.prompt===key[2])?.focus({preventScroll:true});
      if (anchor) window.scrollBy(0,sectionFor(state.page).getBoundingClientRect().top-top);
      else window.scrollTo(0,pos);
    }
  }
  async function read(path,signal) {
    const r=await fetch(path,{cache:'no-store',signal});
    if (!r.ok) throw new Error('资料读取失败 '+r.status);
    return r.json();
  }
  function selectedDay(value, fallback) {
    if (!/^\d{4}-\d\d-\d\d$/.test(value)||value<'1900-01-01'||value>'2199-12-24') return fallback;
    try {return shift(value,0)===value?value:fallback;} catch {return fallback;}
  }
  async function loadPage(page,o,get,signal,manual) {
    switch(page) {
      case 'home': case 'team': {
        if (manual || !state.team || Date.now()-state.teamTime>180000 || page==='team' && !state.signature) {
          try {const data=await get('team'); if (!signal.aborted) { state.team=data; state.teamTime=Date.now(); }}
          catch (err) { if (signal.aborted || (page==='team' && !single())) throw err; return null; }
        }
        return state.team;
      }
      case 'agenda': {
        const d=o.agenda.date;
        if (!d) return null;
        const day=selectedDay(f.selected,d); let start=selectedDay(f.week,d);
        if (day<start || day>shift(start,6)) start=day;
        return day===d && start===d ? get('agenda') : get('agenda?'+new URLSearchParams({date:day,start}));
      }
      case 'knowledge': {
        const getDocs=()=>get('knowledge?'+new URLSearchParams({q:f.q,category:f.cat,offset:f.offset,limit:12}));
        const data=await getDocs();
        if (!signal.aborted && !data.documents.length && f.offset) {f.offset=0;return getDocs();}
        return data;
      }
      case 'feed': {
        const [messages,agenda,intel,drafts]=await Promise.all([get('feed'),get('agenda'),get('intel'),get('drafts?status=all')]);
        return {messages:messages.items,agenda,intel,drafts:drafts.drafts};
      }
      case 'intel':return get('intel');
      case 'drafts':return get('drafts?status=all');
      case 'audit':return get('audit');
      default: return null;
    }
  }
  function service(ok) {
    state.offline=!ok;
    document.documentElement.classList.toggle('offline',!ok);
    $('status').classList.toggle('disconnected',!ok);
    if ($('status').textContent!==(ok?'本机已连接':'更新失败')) $('status').innerHTML=ok?'<i></i>本机已连接':'<i></i>更新失败';
    updateRuntime();
    $('problem').hidden=ok;
    if (!ok) $('problem').innerHTML=`<span>${state.signature?'更新失败，当前显示上次读取的资料。':'暂时无法读取本机资料。'}请检查工作台是否已打开，或请工作助手运行诊断。</span>${act('重新连接','refresh','refresh','btn small')}`;
  }
  // 切换筛选或页码后，焦点随替换后的结果移动，防止键盘用户被送回页首。
  function focusSection(selector) {
    const section=$('workspace').querySelector(selector);
    if (!section || $('dialog').open || document.body.classList.contains('nav-open')) return;
    const control=section.matches('button, input')?section:section.querySelector('h2,[aria-pressed=true]');
    if (!control) return;
    if (control.tagName==='H2') control.tabIndex=-1;
    section.scrollIntoView({block:control===section?'nearest':'start'});
    control.focus({preventScroll:true});
  }
  async function update({manual=false,enter=false,force=false,focusAfter=''}={}) {
    if (state.refresh && !manual && !enter && !force) return;
    state.refresh?.abort(); const controller=state.refresh=new AbortController();
    const signal=controller.signal, id=++state.request;
    const timer=setTimeout(()=>controller.abort(),9000);
    state.lastDay=clock().toISOString().slice(0,10);
    $('refresh').classList.add('spinning'); $('workspace').setAttribute('aria-busy','true');
    try {
      // 信息流与业务区共用同一轮读取，避免单屏重复获取日程、情报和草稿。
      const requests=new Map();
      const get=path=>{
        if (!requests.has(path)) requests.set(path,read('/api/'+path,signal));
        return requests.get(path);
      };
      const keys=single()?sectionKeys:[state.page];
      const o=await get('overview');
      if (id!==state.request) return;
      const extra=Object.fromEntries(await Promise.all(keys.map(async page=>
        [page,await loadPage(page,o,get,signal,manual)])));
      if (id!==state.request) return;
      state.skew=o.now*1000-Date.now();
      const {now,brief,...stable}=o;
      const sig=JSON.stringify([keys,stable,extra]);
      state.ov=o; state.extra=extra;
      $('pending').hidden=!o.draft_counts.pending; $('pending').textContent=num(o.draft_counts.pending);
      $('brand').textContent=o.brand?.workbench||'老板工作台';
      $('version').textContent='老板工作台 · '+o.version;
      $('updated').textContent='上次读取 '+timeText(clock())+' · 每 15 秒刷新';
      const initial=!state.signature;
      if (force || enter || sig!==state.signature) {
        render(!initial && !force);
        state.signature=sig;
      }
      service(true); tick();
      if (enter || initial) {
        if (!single() && !matchMedia('(prefers-reduced-motion: reduce)').matches) $('workspace').animate?.([{opacity:.52,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:240,easing:'ease-out'});
        focusPage();
      }
      if (focusAfter) focusSection(focusAfter);
      if (manual) toast('已读取本机记录');
    } catch (err) {
      if (id!==state.request) return;
      controller.abort();
      service(false);
      if (!state.signature) $('workspace').innerHTML=blank('info','看板尚未就绪','重新打开桌面的「打开老板工作台」后重试。',use('diagnose','复制诊断指令'));
      if (err.name!=='AbortError') console.warn('工作台更新未完成',err);
    } finally {
      clearTimeout(timer);
      if (id===state.request) {
        if (!bootPromise) await finishBoot();
        else await bootPromise;
        state.nextUpdate=Date.now()+15000; state.refresh=null; state.locating=false; $('refresh').classList.remove('spinning'); $('workspace').setAttribute('aria-busy','false');
      }
    }
  }
  function menu(open) {
    const closing=!open && document.body.classList.contains('nav-open');
    document.body.classList.toggle('nav-open',open); $('shade').hidden=!open;
    const toggle=document.querySelector('.hamburger');toggle.setAttribute('aria-expanded',String(open));
    $('rail').inert=!open && matchMedia('(max-width: 900px)').matches;
    // 窄屏抽屉也是外壳的子节点，打开时仅暂停其余区域的交互。
    document.querySelectorAll('.shell > :not(#rail,#shade)').forEach(el=>{el.inert=open;});
    if (open) $('navigation').querySelector('[aria-current]')?.focus();
    if (closing && toggle.offsetWidth) toggle.focus({preventScroll:true});
  }
  function markPage(page) {
    state.page=page;
    $('location').textContent=pages[page][0]; document.title=pages[page][0]+' · 老板工作台';
    $('navigation').querySelectorAll('a').forEach(a=>{
      if (a.dataset.page===page) a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    });
  }
  function focusPage() {
    const section=single()?sectionFor(state.page):$('workspace');
    if (single() && state.page!=='home') section.scrollIntoView({block:'start'});
    else window.scrollTo(0,0);
    section.focus({preventScroll:true});
    if (state.page==='agenda' && new URLSearchParams(location.hash.split('?')[1]).get('view')==='todo') {
      section.querySelector('.todos')?.scrollIntoView({block:'nearest'});
    }
  }
  // 滚动只更新当前分区，不向历史记录写入搜索词、资料分类或记录编号。
  function sectionHash(page) {
    const args=new URLSearchParams();
    if (page==='agenda') {
      if (selectedDay(f.selected,'')) args.set('date',f.selected);
      if (selectedDay(f.week,'')) args.set('start',f.week);
    }
    if (page==='knowledge' && f.cat==='使用指南') args.set('category',f.cat);
    return '#'+page+(args.toString()?'?'+args:'');
  }
  let scrollFrame=0;
  function trackSection() {
    scrollFrame=0;
    if (!single() || !state.signature || state.locating || document.body.classList.contains('nav-open')) return;
    const bar=matchMedia('(max-width: 900px)').matches?$('top'):$('rail');
    const line=bar.getBoundingClientRect().bottom+40;
    let page='home';
    for (const section of $('workspace').children) {
      if (section.getBoundingClientRect().top>line) break;
      page=section.dataset.section;
    }
    if (window.scrollY+window.innerHeight>=document.documentElement.scrollHeight-2) page='audit';
    if (page && page!==state.page) {
      markPage(page);
      history.replaceState(null,'',sectionHash(page));
    }
  }
  function route({layoutChange=false}={}) {
    const [key,query='']=location.hash.slice(1).split('?');
    const page=Object.prototype.hasOwnProperty.call(pages,key)?key:'home';
    const args=new URLSearchParams(query);
    if (key && key!==page) history.replaceState(null,'','#home');
    menu(false); closeDialog();
    const continuous=single() && !layoutChange && !!sectionFor(page);
    let reload=false;
    if (!layoutChange && page==='agenda') {
      const date=selectedDay(args.get('date'),''), start=selectedDay(args.get('start'),'');
      reload=f.selected!==date || f.week!==start;
      if (f.week!==start) f.weekPage=0;
      if (reload || !continuous) f.dayPage=0;
      f.selected=date; f.week=start;
    }
    if (!layoutChange && page==='knowledge') {
      const cat=args.get('category')==='使用指南'?'使用指南':'';
      if (!continuous || cat || f.cat==='使用指南') {
        reload=!!f.q || f.cat!==cat || !!f.offset;
        Object.assign(f,{q:'',cat,offset:0});
      }
    }
    if (!single() && state.page!==page) {
      if (page==='feed') Object.assign(f,{feedKind:'all',feedPage:0});
      if (page==='agenda') Object.assign(f,{todo:'all',todoPage:0,weekPage:0});
      if (page==='audit') Object.assign(f,{auditPage:0,auditDate:'',auditKind:'all'});
      if (page==='drafts') Object.assign(f,{draft:'all',draftPage:state.draftOffset||0});
      if (page==='intel') Object.assign(f,{intel:'all',intelPage:0});
    }
    if (page==='drafts') state.draftOffset=0;
    markPage(page);
    if (continuous && !reload && !state.locating) {
      focusPage();
      return;
    }
    if (!continuous) {
      state.signature='';
      $('workspace').dataset.page=single()?'single':page;
      stopVisuals();
      $('workspace').innerHTML='<div class="waiting"><span class="waiting-ring" aria-hidden="true"></span><span>正在扫描并装载本机资料…</span></div>';
      window.scrollTo(0,0);
    }
    state.locating=true;
    update({enter:true,force:reload});
  }
  function layoutLabel() {
    const label=single()?'切换为分页浏览':'切换为单屏浏览';
    $('layout').title=label;
    $('layout').setAttribute('aria-label',label);
  }
  function tick() {
    if (document.hidden) return;
    const d=clock(); $('clock').textContent=timeText(d); updateRuntime();
    const hello=$('greeting');
    if (hello && hello.textContent!==greeting(d.getUTCHours())) hello.textContent=greeting(d.getUTCHours());
    if (!state.refresh && (state.lastDay!==d.toISOString().slice(0,10) || Date.now()>=state.nextUpdate)) update();
  }
  function jumpDay(day) {
    const value=selectedDay(day,'');
    if (!value) return toast('请选择有效的日期');
    location.hash='agenda?date='+value+'&start='+value;
  }
  function showPalette() {
    setDialog('指令中心',`<label class="search-field">${icon('search')}<input type="search" id="lookup" placeholder="输入页面名称或任务关键词" aria-label="搜索页面和指令" autocomplete="off"></label><div id="choices"></div>`);
    palette(); $('lookup').focus();
  }
  document.addEventListener('click',e=>{
    const a=e.target.closest('a');
    if (a && a.getAttribute('href')?.startsWith('#')) {
      if (a.dataset.openDraft) {
        f.draftId=a.dataset.openDraft;
        state.draftOffset=Math.floor(Math.max(0,state.extra.feed.drafts.findIndex(x=>x.id===f.draftId))/10)*10;
        if (single()) {
          Object.assign(f,{draft:'all',draftPage:state.draftOffset});
          render(true,'drafts');
        }
      }
      if (a.dataset.series!==undefined) {
        f.series=Number(a.dataset.series);
        if (single()) render(true,'metrics');
      }
      closeDialog(); menu(false);
      if (a.classList.contains('skip')) {e.preventDefault(); $('workspace').focus();return;}
      if (location.hash===a.hash) {e.preventDefault();route();} return;
    }
    const b=e.target.closest('[data-action]');
    if (!b) return;
    const v=b.dataset.value, part=b.closest('[data-section]')?.dataset.section;
    switch(b.dataset.action) {
      case 'menu': menu(!document.body.classList.contains('nav-open')); return;
      case 'layout': {
        const root=document.documentElement;
        root.dataset.layout=single()?'pages':'single';
        try {localStorage.setItem('boss_workbench_layout',root.dataset.layout);} catch {}
        layoutLabel(); route({layoutChange:true});return;
      }
      case 'theme': {
        const root=document.documentElement;
        root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';
        try {localStorage.setItem('boss_workbench_theme',root.dataset.theme);} catch {}
        updateTheme();return;
      }
      case 'refresh': update({manual:true});return;
      case 'palette': menu(false);showPalette();return;
      case 'morning': morning();return;
      case 'help': menu(false); help();return;
      case 'copy': clipboard(b.dataset.prompt);return;
      case 'close': closeDialog();return;
      case 'prev': case 'next': jumpDay(shift(state.extra.agenda.week_start,b.dataset.action==='prev'?-7:7));return;
      case 'today': if (location.hash==='#agenda') route(); else location.hash='agenda';return;
      case 'todoFilter':f.todo=v;f.todoPage=0;break;
      case 'dayPage':case 'weekPage':case 'todoPage':case 'intelPage':case 'draftPage':case 'auditPage': {
        const section={dayPage:'.daily',weekPage:'.weekly',todoPage:'.todos',intelPage:'.stories',draftPage:'.drafts',auditPage:'.timeline'}[b.dataset.action];
        f[b.dataset.action]=Number(v);
        render(true,part);
        focusSection(section);
        return;
      }
      case 'series':f.series=Number(v);break;
      case 'feedFilter':f.feedKind=v;f.feedPage=0;break;
      case 'feedPage':f.feedPage=Number(v);render(true,part);focusSection('.feed-list');return;
      case 'priority':priorityPanel();return;
      case 'draftSelect':f.draftId=v;break;
      case 'draftFilter':f.draftId='';f.draft=v;f.draftPage=0;break;
      case 'intelFilter':f.intel=v;f.intelPage=0;break;
      case 'auditFilter':f.auditKind=v;f.auditPage=0;break;
      case 'auditDate':f.auditDate=f.auditDate===v?'':v;f.auditPage=0;break;
      case 'auditReset':Object.assign(f,{auditPage:0,auditKind:'all',auditDate:''});render(false,part);focusSection('.timeline');return;
      case 'category': case 'reset': {
        if (b.dataset.action==='reset') f.q='';
        f.cat=v||''; f.offset=0;
        // 仅将公开的指南入口放进地址栏，不把公司分类和搜索词写入浏览历史。
        history.replaceState(null,'',f.cat==='使用指南'?'#knowledge?category=使用指南':'#knowledge');
        update({force:true,focusAfter:b.dataset.action==='reset'?'#query':'.category[aria-pressed=true]'});return;
      }
      case 'knowledgePage': f.offset=Number(v);update({force:true,focusAfter:'.results'});return;
      default:return;
    }
    render(true,part);
  });
  $('dialog').addEventListener('click',e=>{if (e.target===$('dialog')) closeDialog();});
  document.addEventListener('input',e=>{if (e.target.id==='lookup') palette(e.target.value);});
  document.addEventListener('change',e=>{if (e.target.id==='date'&&e.target.value) jumpDay(e.target.value);});
  document.addEventListener('submit',e=>{
    if (e.target.id==='knowledge-search') {e.preventDefault();f.q=$('query').value.trim();f.offset=0;update({force:true,focusAfter:'#query'});}
  });
  document.addEventListener('keydown',e=>{
    if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='k') {e.preventDefault();menu(false);showPalette();return;}
    if (e.key==='Escape' && $('dialog').hasAttribute('open')) {e.preventDefault();closeDialog();return;}
    if (e.key==='Escape' && document.body.classList.contains('nav-open')) {menu(false);document.querySelector('.hamburger').focus();}
    if (e.target.id==='lookup' && e.key==='Enter' && !e.isComposing) { e.preventDefault();$('choices').querySelector('.picker')?.click(); }
  });
  document.addEventListener('visibilitychange',()=>{
    document.documentElement.classList.toggle('inactive',document.hidden);
    if (!document.hidden) {tick();update();}
  });
  history.scrollRestoration='manual';
  window.addEventListener('hashchange',route);
  window.addEventListener('scroll',()=>{
    if (single() && !scrollFrame) scrollFrame=requestAnimationFrame(trackSection);
  },{passive:true});
  matchMedia('(max-width: 900px)').addEventListener('change', e=>{
    // 引擎切换到窄屏时，媒体查询通知有时会晚于首次按键。
    if (!e.matches || !document.body.classList.contains('nav-open')) menu(false);
  });
  navigation(); layoutLabel(); runBootSequence(); route(); setInterval(tick,1000);
  window.mountAtmosphere($('atmosphere'));
})();
