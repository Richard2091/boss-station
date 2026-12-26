/* 总览、底部导航和仪表。 */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const small = matchMedia('(max-width: 980px)');
  const text = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[c]);
  const quantity = n => Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 8 });
  const paths = {
    home:'M2 11 12 2l10 9M5 9v12h5v-7h4v7h5V9',
    calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M8 14h.01m3.99 0h.01m3.99 0h.01M8 17h.01m3.99 0h.01m3.99 0h.01',
    brief:'M6 6V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v14a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V8h4v10M9 7h7v4H9zM9 15h7M9 18h5',
    command:'M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3Z',
    shield:'m12 2 9 4v5q0 7-9 11-9-4-9-11V6zm-4 10 3 3 5-6',
    message:'M3 5q0-2 2-2h14q2 0 2 2v11q0 2-2 2H8l-5 4ZM7 8h10M7 12h7',
    priority:'M4 21V4q3-3 8 0t8 0v10q-3 3-8 0t-8 0',
    draft:'M12 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8l5 5v1M13 3v5h5M8 16H7m5 5 1-4 7-7q2-2 3 1l-8 9Z',
    bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21q2 2 4 0',
    team:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 3.4a4 4 0 0 1 0 7.3m2 4a5 5 0 0 1 4 5V21',
    network:'M15 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm14 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM10.5 7.5l-4 8m7-8 4 8M8 18h8',
    trend:'M3 21v-5m5 5v-8m5 8v-5m5 5V9M2 12l6-6 5 5 9-9m-6 0h6v6',
    todo:'m2 6 2 2 4-5m-6 10 2 2 4-5m-6 10 2 2 4-5m4-11h10m-10 7h10m-10 7h10',
    radar:'M21.6 10a10 10 0 1 1-7-7.65M18 11a6 6 0 1 1-5.3-5M12 12l9-9M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
    inbox:'M2 13 6 4h12l4 9v6q0 2-2 2H4q-2 0-2-2ZM2 13h6l2 3h4l2-3h6',
    globe:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM2 12h20M12 2C6 6 6 18 12 22 18 18 18 6 12 2Z',
    gauge:'M4 19a10 10 0 1 1 16 0H4ZM12 14l5-6M14 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    location:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    video:'M3 6h11q2 0 2 2v8q0 2-2 2H3q-1 0-1-1V7q0-1 1-1ZM16 10l6-3v10l-6-3Z',
    menu:'M3 5h18M3 12h18M3 19h18',
    up:'m5 15 7-7 7 7', right:'m9 6 6 6-6 6', close:'M5 5l14 14M5 19 19 5',
    copy:'M9 8h10q2 0 2 2v9q0 2-2 2H9q-2 0-2-2v-9q0-2 2-2ZM3 15V5q0-2 2-2h10',
    refresh:'M21 4v6h-6M3 20v-6h6M4.5 9a8 8 0 0 1 14.3-3L21 10M3 14l2.2 4a8 8 0 0 0 14.3-3',
    settings:'M10 2h4l.7 2.6 2 .99 2.6-.8L22 9l-2.1 1.8v2.4L22 15l-2.7 4.2-2.6-.8-2 1L14 22h-4l-.7-2.6-2-1-2.6.8L2 15l2.1-1.8v-2.4L2 9l2.7-4.2 2.6.8 2-1ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
    theme:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 2v20M16 6v12m3-9v6',
    screen:'M4 3h16q2 0 2 2v11H2V5q0-2 2-2ZM8 21h8m-4-5v5',
    expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
    layers:'m2 7 10-5 10 5-10 5zm0 5 10 5 10-5M2 17l10 5 10-5',
    replay:'M3 5v6h6m-6 0a9 9 0 1 1 1 6m8-10v6l3 2', pause:'M8 5v14M16 5v14',play:'M6 4v16l14-8Z'
  };
  const icon = name => `<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const actionLink = (target, label) => `<a class="inline-route" href="${target}">${text(label)}${icon('right')}</a>`;
  const tick = (x,y) => `${x.toFixed(2)},${y.toFixed(2)}`;
  // 半环只呈现可解释的度量。首页环为计数刻度，经营指标环为本期占历史峰值或原报表百分比。
  function gauge(fraction, symbol, label = '', note = '') {
    const a = t => (140 + 260*t) * Math.PI / 180;
    const p = (t,r) => tick(60 + r*Math.cos(a(t)), 60 + r*Math.sin(a(t)));
    const part = Math.min(1, Math.max(0,fraction || 0));
    const arc = t => `M${p(0,41)} A41 41 0 ${t>180/260?1:0} 1 ${p(t,41)}`;
    const ticks = Array.from({length:51},(_,i)=>`M${p(i/50,i%5?50:48)} L${p(i/50,i%5?54:56)}`);
    const used = part ? Math.ceil(50*part) + 1 : 0;
    return `<span class="dial" aria-hidden="true"><svg viewBox="0 0 120 112" fill="none" stroke="currentColor">
      <path d="${ticks.join(' ')}" opacity=".23" stroke-width="1.1"/><path d="${ticks.slice(0,used).join(' ')}" stroke-width="1.1"/>
      <path d="${arc(1)}" opacity=".14" stroke-width="4"/>
      <path d="${arc(1)}" opacity=".28" stroke-width=".65" transform="translate(60 60) scale(1.13) translate(-60 -60)"/>
      <circle cx="60" cy="60" r="${symbol?26:35}" stroke-opacity=".26" stroke-width=".8" fill="currentColor" fill-opacity=".035"/>
      ${part?`<path class="dial-progress" d="${arc(part)}" stroke-width="3.4" pathLength="1"/><circle class="dial-light" cx="${p(part,41).split(',')[0]}" cy="${p(part,41).split(',')[1]}" r="2.1" fill="white"/>`:''}
      <path d="M49 98h22" stroke-dasharray="2 3" stroke-width="4" opacity=".6"/></svg>
      ${symbol?icon(symbol):`<span class="dial-key">${text(label)}<small>${text(note)}</small></span>`}</span>`;
  }

  function mount({state, changed, agendaToday, copy, refresh, follow, full, boot, palette}) {
    document.querySelectorAll('[data-icon]').forEach(node=>node.innerHTML=icon(node.dataset.icon));
    const nav = $('boardNav'), settings = $('preferences'), sections = [...document.querySelectorAll('main > section')];
    const items = [...nav.querySelectorAll('a')];
    const board = $('sec-hero');
    let stopWorld, stopBusiness, focusMonth, selectedMetric = 0;
    let manualPause = false;
    const dialogs = ['hubDialog','briefDialog','itemDialog'].map($);
    const sourceNames = {indonesia:'印尼',global:'全球',china:'中国',property:'地产',mining:'矿产',policy:'政策',fx:'汇率',chamber:'侨社',other:'其他'};

    function placeGlobe() {
      stopWorld?.();
      const globe = $('globe');
      globe.dataset.mode = root.dataset.view==='panel'?'radar':'holo';
      stopWorld = window.createGlobe(globe);
    }
    function setLook(look) {
      root.dataset.view=look;
      document.dispatchEvent(new Event('viewchange'));
      try { localStorage.setItem('boss_workbench_view',look); } catch {}
      settings.querySelectorAll('[data-look]').forEach(el=>el.setAttribute('aria-pressed',String(look===el.dataset.look)));
      placeGlobe();
      if (!motion.matches && board.getBoundingClientRect().bottom>0)
        board.animate?.([{opacity:.6},{opacity:1}],{duration:320,easing:'ease-out'});
    }
    function toggleSettings(value) {
      settings.hidden=!value;
      $('settingsBtn').setAttribute('aria-expanded',String(value));
    }
    function dismissMenus() { toggleSettings(false); }
    if ('scrollRestoration' in history) history.scrollRestoration='manual';
    const main = document.querySelector('main');
    const turn = $('turnScreen');
    const twoScreens = () => main.scrollHeight > main.clientHeight * 1.5;
    function syncTurn() {
      turn.hidden = !twoScreens();
      const label = main.scrollTop > main.clientHeight / 2 ? '上一屏' : '下一屏';
      if (turn.textContent !== label) turn.textContent = label;
    }
    function flip(down) {
      main.scrollTo({top:down ? main.clientHeight : 0, behavior:motion.matches?'instant':'smooth'});
    }
    turn.onclick = () => flip(main.scrollTop < main.clientHeight / 2);
    main.addEventListener('scroll', syncTurn, {passive:true});
    let lastWheel = 0;
    main.addEventListener('wheel', e=>{
      if (!twoScreens() || e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const down = e.deltaY > 0;
      for (let el=e.target; el && el!==main; el=el.parentElement) {
        if (el.scrollHeight <= el.clientHeight+1 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue;
        if (down ? el.scrollTop+el.clientHeight < el.scrollHeight-1 : el.scrollTop>1) return;
      }
      e.preventDefault();
      const now = performance.now();
      if (now-lastWheel > 160 || !lastWheel) flip(down);
      lastWheel = now;
    }, {passive:false});
    main.addEventListener('click', e=>{
      if (!twoScreens()) return;
      if (e.target.closest('#blips button,#radarLegend button')) flip(false);
      if (e.target.closest('#vGrid button:enabled')) flip(true);
    });
    const screenObserver = new ResizeObserver(syncTurn);
    screenObserver.observe(main);
    sections.forEach(section=>screenObserver.observe(section));
    document.addEventListener('keydown', e=>{
      if (!twoScreens() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey ||
          document.querySelector('dialog[open]') || !['PageUp','PageDown'].includes(e.key)) return;
      e.preventDefault();
      flip(e.key==='PageDown');
    });
    const cursor = document.createElement('span');
    cursor.className='nav-light';
    cursor.setAttribute('aria-hidden','true');
    nav.append(cursor);
    let current, entrance;
    function showPage(id, navigate=false) {
      const target = $(id);
      const page = target?.closest('main > section') || board;
      const active = items.find(link=>link.hash==='#'+page.id);
      if (navigate && location.hash!=='#'+id) history.pushState(null,'','#'+id);
      const index = items.indexOf(active);
      const previous = current;
      current = index;
      const start = previous !== undefined && previous !== index && !motion.matches
        ? cursor.getBoundingClientRect() : null;
      cursor.getAnimations().forEach(animation=>animation.cancel());
      cursor.style.gridColumn = (index+1)+' / span 1';
      if(start?.width) {
        const end = cursor.getBoundingClientRect();
        const dx = start.left + (start.width-end.width)/2 - end.left;
        if(Math.sign(index-3)!==Math.sign(previous-3)) {
          cursor.animate([{opacity:0,transform:'scaleX(.1)'},{opacity:1,transform:'none'}],{duration:320,easing:'ease-out'});
        } else cursor.animate([{transform:'translateX('+dx+'px) scaleX('+(start.width/end.width)+')'},
          {transform:'translateX('+dx*.32+'px) scaleX(1.45)',offset:.38},
          {transform:'none'}],{duration:340,easing:'cubic-bezier(.22,.64,.25,1)'});
      }
      const changed = previous !== undefined && index !== previous;
      sections.forEach(section=>section.hidden=section!==page);
      $('ticker').hidden=page!==board;
      document.querySelector('.foot').hidden=page.id!=='sec-audit';
      items.forEach(link=>{
        if(link===active) link.setAttribute('aria-current','page');
        else link.removeAttribute('aria-current');
      });
      $('pageName').textContent=active.title;
      main.scrollTop=0;
      if(target && target!==page && page.contains(target)) {
        main.scrollTop=target.getBoundingClientRect().top-main.getBoundingClientRect().top-12;
      }
      syncTurn();
      if(navigate) page.focus({preventScroll:true});
      if(changed) {
        entrance?.cancel();
        if(!motion.matches) {
          const direction = Math.sign(index-previous);
          const easing = 'cubic-bezier(.2,.75,.25,1)';
          entrance = page.animate([
            {opacity:.45,transform:'translateX('+direction*12+'px)'},
            {opacity:1,transform:'none'}
          ],{duration:240,easing});
          $('pageName').animate([{opacity:.4},{opacity:1}],{duration:280,easing});
        }
      }
    }
    window.addEventListener('hashchange',()=>showPage(location.hash.slice(1)));
    small.addEventListener('change',dismissMenus);

    function status(ok) {
      $('refreshBtn').classList.remove('busy');
      $('onlineLabel').textContent=ok?'本机已连接':'连接中断';
      $('connectDot').className='dot '+(ok?'on':'bad');
      $('syncError').hidden=ok;
      document.body.classList.toggle('is-offline',!ok);
      board.setAttribute('aria-busy','false');
    }
    function modal(id) {
      if(id==='briefDialog') {
        $('briefCopy').innerHTML=$('brief').innerHTML||'<p>暂无晨报记录</p>';
      }
      const dialog=$(id);
      const read=dialog.querySelector('[data-read]');
      if(read) {
        dialog.classList.remove('reading');
        read.hidden=state.reveal || !dialog.querySelector('.sens');
        read.textContent='显示本次正文';
        read.setAttribute('aria-pressed','false');
      }
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop=0;
    }
    function showItem(title,body) {
      focusMonth=null;
      $('itemTitle').textContent=title;
      $('itemBody').innerHTML=body;
      modal('itemDialog');
    }
    function newsItems(ov) {
      const intel=ov.intel||{};
      return (intel.today_top?.length?intel.today_top:intel.recent||[]).slice(0,2);
    }
    function updateNews(ov) {
      const news=newsItems(ov);
      if(!changed('headlines',[ov.intel?.error,news])) return;
      $('intelPreview').innerHTML=news.length?news.map((item,i)=>{
        const stamp=(item.created_at||'').slice(11,16)||item.published||'';
        return `<button type="button" data-news="${i}" title="${text(item.title)}">${icon(item.kind==='industry'?'trend':'globe')}<span>${text(item.title)}</span><small>${text(sourceNames[item.sector]||'其他')}</small><time>${text(stamp)}</time>${icon('right')}</button>`;
      }).join(''):actionLink('#sec-intel',ov.intel?.error?'情报读取失败':'要闻与行业动态');
    }
    function previewNews(i) {
      const item=newsItems(state.ov)[i];
      if(!item)return;
      showItem(item.title,`<div class="item-meta">${icon('radar')}${text([item.source,item.published||item.brief_date].filter(Boolean).join(' · '))}</div>
        <p>${text(item.summary)}</p>${item.why?`<p>${text(item.why)}</p>`:''}${actionLink('#sec-intel','情报雷达')}`);
    }
    function updateSchedule(ov) {
      const a=ov.agenda||{}, {items,live,next}=agendaToday(ov);
      if(!changed('dailyPreview',[a.date,a.error,items,a.tomorrow,live?.id,next?.id,a.conflicts]))return;
      if(a.error || !a.date) {
        $('dailyPreview').innerHTML=`<div class="preview-empty">${icon('calendar')}日程读取失败${actionLink('#sec-agenda','今日议程')}</div>`;
        return;
      }
      const d=new Date(a.date+'T12:00:00Z');
      const week=Array.from({length:7},(_,i)=>{
        const date=new Date(d);
        date.setUTCDate(date.getUTCDate()+i-(d.getUTCDay()+6)%7);
        const val=date.toISOString().slice(0,10);
        const label=`${date.getUTCMonth()+1}月${date.getUTCDate()}日，星期${'一二三四五六日'[i]}`;
        return `<button type="button" data-day="${val}" title="${label}" aria-label="${label}" ${val===a.date?'aria-current="date"':''}><span>${'一二三四五六日'[i]}</span><b>${date.getUTCDate()}</b></button>`;
      }).join('');
      const current = live || next, conflicts=new Set((a.conflicts||[]).flat());
      const start = Math.min(Math.max(0,items.findIndex(x=>x.id===current?.id)),Math.max(0,items.length-4));
      const events=items.slice(start,start+4).map((event,i)=>{
        const flagged=conflicts.has(event.id), highlight=current?.id===event.id;
        const tag = flagged?'时间冲突':highlight?(live?'进行中':'下一场'):event.status==='done'?'已开完':'';
        return `<button type="button" class="brief-event${highlight?' next-event':''}${flagged?' collision':''}" data-event="${start+i}" title="${text([event.time,event.title,event.place].filter(Boolean).join(' · '))}">
            <time>${text(event.time||'全天')}<small>${text(event.end)}</small></time>
            <i class="time-pin"></i>
            <span class="event-copy"><strong>${text(event.title)}</strong>
            ${event.place?`<small>${icon(/线上|视频|网络/.test(event.place)?'video':'location')}<span>${text(event.place)}</span></small>`:''}</span>
            ${tag?`<em>${tag}</em>`:icon('right')}</button>`;
      }).join('');
      const tomorrow=(a.tomorrow||[]).slice(0,2);
      const empty=`<div class="preview-empty">${icon('calendar')}<b>今天没有登记的日程</b>${tomorrow.length?tomorrow.map(it=>`<small>明天　${text(it.time)}　${text(it.title)}</small>`).join(''):'<button data-say="帮我添加日程">帮我添加日程</button>'}</div>`;
      $('dailyPreview').innerHTML=`<div class="calendar-line">${week}</div><div class="preview-events">${events||empty}</div>`;
    }
    async function previewDate(date) {
      const ov=state.ov;
      showItem(date.replace(/-(\d{2})-(\d{2})$/,'年$1月$2日')+' · 日程','<p>正在读取日程…</p>');
      const key=focusMonth=Symbol();
      try {
        let rows=ov?.agenda?.date===date?ov.agenda.today:null;
        if(!rows) {
          const response=await fetch('/api/agenda?date='+encodeURIComponent(date),{cache:'no-store'});
          if(!response.ok) throw Error();
          rows=(await response.json()).today;
        }
        if(key!==focusMonth||!$('itemDialog').open)return;
        $('itemBody').innerHTML=rows.filter(x=>x.status!=='cancelled').map(x=>`<p class="agenda-note"><b>${text(x.time||'全天')}${x.end?' – '+text(x.end):''}</b><strong>${text(x.title)}</strong><small>${text(x.place)}</small></p>`).join('')||'<p>这一天没有登记的日程。</p>';
        $('itemBody').innerHTML+=actionLink('#sec-agenda','今日议程');
      } catch {
        if(key===focusMonth)$('itemBody').innerHTML='<p>日程读取失败，请稍后重试。</p>';
      }
    }
    function previewEvent(i) {
      focusMonth=null;
      const item = agendaToday(state.ov).items[i];
      if(!item)return;
      showItem(item.title,`<div class="item-meta">${icon('calendar')}${text([item.date,item.time||'全天',item.end].filter(Boolean).join('　'))}</div>
        ${item.place?`<p>${text(item.place)}</p>`:''}${[item.people,item.note].filter(Boolean).map(t=>`<p class="sens">${text(t)}</p>`).join('')}${actionLink('#sec-agenda','今日议程')}`);
    }

    function renderOverview(ov) {
      updateSchedule(ov);
      updateNews(ov);
      const msgOn = !!ov.wechat?.running && !ov.wechat?.key_invalid && !ov.local_only;
      const counts=[msgOn?ov.wechat.messages_total??0:null,(ov.proactive||[]).length,(ov.pending_drafts||[]).length,
        ov.agenda?.error?null:agendaToday(ov).items.length];
      document.body.classList.toggle('local-only',!!ov.local_only);
      document.querySelectorAll('.detail-link').forEach(el=>el.hidden=!ov.local_only);
      if (changed('overviewMarks',counts)) {
        board.querySelectorAll('.stat').forEach((el,i)=>{
          const n=counts[i], elValue=el.querySelector('b');
          el.classList.toggle('with-zero',n!=null && n<10);
          el.classList.toggle('many',n>=1000);
          el.classList.toggle('huge',n>=1000000);
          el.classList.toggle('absent',n==null);
          if(n==null)elValue.textContent='—';
          el.querySelector('.dial')?.remove();
          const marks = n>0?Math.min(1,n/10**Math.ceil(Math.log10(Math.max(n,10)))):0;
          el.style.setProperty('--level',marks*100+'%');
          el.insertAdjacentHTML('beforeend',gauge(marks,el.querySelector('[data-icon]').dataset.icon));
        });
      }

      const rows=ov.metrics?.kpis||[];
      if(changed('overviewTrends',[rows,ov.agenda?.date])) {
        $('metricPreview').innerHTML=window.BossTrends.overview(rows,{
          day:ov.agenda?.date, href:'#sec-metrics',
          emptyAction:'<button class="preview-cta" type="button" data-say="接入经营数据">接入经营数据</button>'
        });
      }
      if(ov.local_only && !document.querySelector('.section-action')) {
        const details = {
          'sec-agenda':['agenda','日程待办'], 'sec-intel':['intel','全部情报'],
          'sec-live':['feed','信息流'], 'sec-metrics':['metrics','经营分析'], 'sec-decide':['drafts','草稿决策'],
          'sec-audit':['audit','操作记录']
        };
        for (const [id,[page,title]] of Object.entries(details))
          $(id).querySelector('.block-head').insertAdjacentHTML('beforeend',`<a class="section-action" href="/details.html#${page}">${title}${icon('right')}</a>`);
        $('teamPanel').querySelector('.card-head').insertAdjacentHTML('beforeend','<a class="section-action" href="/details.html#team">团队详情'+icon('right')+'</a>');
        $('caps').insertAdjacentHTML('afterend','<a class="section-action" href="/details.html#knowledge">公司知识库'+icon('right')+'</a>');
      }
    }

    function metricFace(kpi,i) {
      const raw=String(kpi.value??'—');
      const unit=kpi.unit && raw.endsWith(kpi.unit)?kpi.unit:'';
      const figure=window.BossTrends.groupValue(unit?raw.slice(0,-unit.length):raw);
      const series=(kpi.spark||[]).filter(Number.isFinite);
      const last=series.at(-1), peak=Math.max(0,...series);
      const percent=unit==='%'&&last>=0&&last<=100;
      const relative=series.length>=2 && last>=0 && peak>0;
      const ratio=percent?last/100:relative?last/peak:null;
      const label=ratio==null?'':quantity(+(ratio*100).toFixed(1))+'%';
      const note=percent?'本期比例':relative?'占区间峰值':'';
      const klass=figure.length>11?' long':figure.length>7?' medium':'';
      const description=[kpi.label,raw,kpi.period,kpi.basis,kpi.source,kpi.change,note+label].filter(Boolean).join(' · ');
      return `<button type="button" class="card metric-face${klass}" data-metric="${i}" aria-pressed="${i===selectedMetric}" title="${text(description)}">
        <span>${text(kpi.label)}</span><strong>${text(figure)}<small>${text(unit)}</small></strong>
        <em class="${kpi.dir==='down'?'less':kpi.dir==='up'?'more':''}">${text(kpi.change||kpi.period||'暂无可比期间')}</em>
        ${gauge(ratio,ratio==null?'trend':'',label,note)}</button>`;
    }
    function visualMetrics(ov) {
      const m=ov.metrics||{}, rows=m.kpis||[], sources=ov.data_sources||[];
      selectedMetric=Math.min(selectedMetric,Math.max(0,rows.length-1));
      stopBusiness?.(); stopBusiness=null;
      if(!rows.length)return '';
      const selected=rows[selectedMetric];
      const marks=[['layers','数据源',sources.length,'个'],['trend','经营指标',rows.length,'项'],
        ['calendar','统计期间',selected.periods?.length??(selected.period?1:0),'期'],m.regions?.length?['globe','分布',m.regions.length,'项']:['brief','知识条目',ov.knowledge?.count??0,'条']];
      const face=(i)=> {
        const [symbol,title,value,unit]=marks[i];
        return `<div class="world-value"><span>${icon(symbol)}${title}</span><strong>${quantity(value)}<small>${unit}</small></strong></div>`;
      };
      return `<div class="metric-grid">${rows.map(metricFace).join('')}</div>
      <div class="metric-stage">
        <section class="card analytic">
          <div class="card-head"><h3>${icon('trend')}经营走势</h3><span class="mini" id="activePeriod">${text(selected.period)}</span></div>
          <div id="analyticsPlot">${window.BossTrends.analysis(rows,{active:selectedMetric})}</div>
        </section>
        <section class="card business-world">
          <div class="card-head"><h3>${icon('globe')}经营数据</h3><span class="mini">本机存储</span></div>
          <canvas id="businessGlobe" aria-hidden="true" data-mode="business" title="左右拖动旋转地球"></canvas>
          <div class="callout left">${face(0)}${face(1)}</div><div class="callout right">${face(2)}${face(3)}</div>
        </section>
      </div><div class="metric-footnote" id="metricSource">${sourceMeta(selected)}</div>`;
    }
    function sourceMeta(kpi) {
      return [kpi.label,kpi.period,kpi.basis,kpi.source].filter(Boolean).map(v=>`<span>${text(v)}</span>`).join('') || text(kpi.foot);
    }
    function selectMetric(index) {
      const rows=state.ov?.metrics?.kpis||[];
      if(!rows[index]||!$('analyticsPlot'))return;
      selectedMetric=index;
      document.querySelectorAll('[data-metric]').forEach(el=>el.setAttribute('aria-pressed',String(+el.dataset.metric===index)));
      $('analyticsPlot').innerHTML=window.BossTrends.analysis(rows,{active:index});
      $('metricSource').innerHTML=sourceMeta(rows[index]);
      $('activePeriod').textContent=rows[index].period||'';
      const amount=rows[index].periods?.length??(rows[index].period?1:0);
      const label=document.querySelector('.callout.right .world-value strong');
      if(label)label.innerHTML=quantity(amount)+'<small>期</small>';
    }
    function mountMetricGlobe() {
      if($('businessGlobe'))stopBusiness=window.createGlobe($('businessGlobe'));
    }
    function freeze() {
      const frozen = !!document.querySelector('dialog[open], #boot:not([hidden]):not(.out)');
      if (root.hasAttribute('data-frozen')===frozen) return;
      root.toggleAttribute('data-frozen',frozen);
      document.dispatchEvent(new Event('motionchange'));
    }
    const overlays=new MutationObserver(freeze);
    [...dialogs,$('palette'),$('boot')].forEach(el=>overlays.observe(el,{attributes:true,attributeFilter:['open','hidden','class']}));
    function reload() {
      $('refreshBtn').classList.add('busy');
      refresh(true).finally(()=>$('refreshBtn').classList.remove('busy'));
    }
    $('refreshBtn').addEventListener('click',reload);
    $('retry').addEventListener('click',reload);
    $('autoTheme').addEventListener('click',follow);
    $('replay').addEventListener('click',()=>boot(true));
    $('fullscreen').hidden=!document.fullscreenEnabled;
    $('fullscreen').addEventListener('click',full);
    document.addEventListener('fullscreenchange',()=> {
      $('fullscreen').querySelector('span').textContent=document.fullscreenElement?'退出全屏':'全屏显示';
    });
    const tickerWindow=$('tickerTrack').parentElement;
    function ticker() {
      state.tkHover=manualPause || tickerWindow.matches(':hover') || motion.matches;
      if(state.tkHover)state.tkAnim?.pause();
      else state.tkAnim?.play();
    }
    tickerWindow.addEventListener('mouseenter',ticker);
    tickerWindow.addEventListener('mouseleave',ticker);
    $('pauseTicker').addEventListener('click',event=>{
      manualPause=!manualPause;
      const b=event.currentTarget;
      b.title=manualPause?'继续滚动':'暂停滚动';
      b.setAttribute('aria-label',b.title);
      b.innerHTML=icon(manualPause?'play':'pause');
      ticker();
    });
    document.addEventListener('click',event=>{
      const button=event.target.closest('button,a');
      const configToggle=button===$('settingsBtn');
      if(!configToggle && (!event.target.closest('#preferences') || button?.matches('#replay,#fullscreen,[data-open],[data-command],a')))toggleSettings(false);
      if (event.target.matches('.board-dialog[open]')) {
        const r=event.target.getBoundingClientRect();
        if(event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)
          event.target.close();
      }
      if(!button)return;

      if(configToggle)toggleSettings(settings.hidden);
      const data=button.dataset;
      if(data.look && data.look!==root.dataset.view)setLook(data.look);
      if(data.open)modal(data.open);
      if(data.close!==undefined)button.closest('dialog')?.close();
      if(data.read!==undefined) {
        const active=button.closest('dialog').classList.toggle('reading');
        button.textContent=active?'遮罩正文':'显示本次正文';
        button.setAttribute('aria-pressed',String(active));
      }
      if(data.command!==undefined)palette();
      if(data.day)previewDate(data.day);
      if(data.event!==undefined)previewEvent(+data.event);
      if(data.news!==undefined)previewNews(+data.news);
      if(data.metric!==undefined)selectMetric(+data.metric);
      if(data.series!==undefined)selectMetric(+data.series);
      if(data.say) {
        button.closest('dialog')?.close();
        copy(data.say);
      }
      if(button.matches('a[href^="#"]')) {
        const target=$(button.hash.slice(1));
        if(target?.closest('main > section') && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
          event.preventDefault();
          button.closest('dialog')?.close();
          showPage(target.id,true);
        }
      }
    });
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape' && !settings.hidden) {
        toggleSettings(false); $('settingsBtn').focus();
      }
    });
    document.addEventListener('focusin',e=>{
      if(!e.target.closest('#top'))dismissMenus();
    });
    motion.addEventListener('change',ticker);
    const observer=new MutationObserver(()=>{
      document.dispatchEvent(new Event('themechange'));
      const title=$('themeBtn').title;
      $('themeBtn').querySelector('span').textContent=title;
    });
    observer.observe(root,{attributes:true,attributeFilter:['data-theme']});
    $('themeBtn').querySelector('span').textContent=$('themeBtn').title;
    window.mountAtmosphere($('atmosphere'));
    settings.querySelectorAll('[data-look]').forEach(el=>el.setAttribute('aria-pressed',String(root.dataset.view===el.dataset.look)));
    placeGlobe();
    showPage(location.hash.slice(1));
    return {showPage, renderOverview, visualMetrics, mountMetricGlobe, status, showItem};
  }
  window.mountCockpit=mount;
})();
