/* 看板的本地矢量图层。仅作模块识别，不把装饰线条当成经营数据。 */
'use strict';
(() => {
  const repeat = (n, draw) => Array.from({length:n}, (_,i) => draw(i)).join('');
  const pt = (x,y) => `${+x.toFixed(1)},${+y.toFixed(1)}`;
  const abs = Math.abs, sin = Math.sin, cos = Math.cos, pi = Math.PI;
  const trail = (n, fn) => 'M' + Array.from({length:n},(_,i)=>fn(i)).join(' ');
  const line = (d, stroke='currentColor', width=1, attrs='') =>
    `<path d="${d}" stroke="${stroke}" stroke-width="${width}" ${attrs}/>`;
  const dot = (x,y,r=2,fill='currentColor') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
  const ring = (r,width=1,alpha=1,dash='',extra='') => `<circle r="${r}" stroke="currentColor" stroke-width="${width}" opacity="${alpha}" ${dash?'stroke-dasharray="'+dash+'"':''} ${extra}/>`;
  const ticks = (radius,count,size,major=5) => line(repeat(count,i=>{
    const a=i*2*pi/count, r=radius-(i%major ? size*.42 : size);
    return `M${pt(cos(a)*radius,sin(a)*radius)}L${pt(cos(a)*r,sin(a)*r)}`;
  }),'currentColor',1.15,'opacity=".65"');
  const wrap = (name,view,art,preserve='xMidYMid meet') =>
    `<svg class="${name}" viewBox="${view}" preserveAspectRatio="${preserve}" aria-hidden="true" focusable="false" fill="none" xmlns="http://www.w3.org/2000/svg">${art}</svg>`;

  // 在导航下缘画一片有纵深的等高线，屏幕变窄时跟随栏宽缩放。
  function terrain() {
    const project = (i,j) => {
      const a=i/44, b=j/28;
      const ridge = Math.pow(Math.max(0,sin(a*6.6-2.9+b*1.25)),3);
      const ridge2 = Math.pow(Math.max(0,cos(a*7.5+b*3.1-.85)),4);
      return pt(-24+282*a,86+b*48-40*ridge*(1-b)-21*ridge2-8*sin(3*a+b*2.5));
    };
    const mesh = repeat(29,j=>trail(45,i=>project(i,j))) + repeat(45,i=>trail(29,j=>project(i,j)));
    return wrap('terrain','0 0 230 158',`<defs><linearGradient id="terrain-ink" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".84"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      ${line('M0 31H230M0 54H230M0 77H230M0 100H230M28 12V120M86 12V120M145 12V120M203 12V120','currentColor',.8,'stroke-dasharray="1.5 4" opacity=".38"')}
      ${line(mesh,'url(#terrain-ink)',.56)}${line('M145 48V22l12 -12h28M28 65V42','currentColor',.8,'opacity=".68"')}
      ${dot(145,48,3)}${dot(28,65)}${dot(186,10,1.7)}${dot(145,48,7,'var(--aura)')}`,'none');
  }
  // 页眉横向延展的光路。
  function field() {
    return wrap('field','0 0 1100 300',`<defs><linearGradient id="field-ink"><stop stop-color="currentColor" stop-opacity="0"/><stop offset=".53" stop-color="currentColor" stop-opacity=".45"/><stop offset="1" stop-color="currentColor" stop-opacity=".85"/></linearGradient></defs>
      <g opacity=".45">${line(repeat(22,i=>`M${i*66-160} 310L${540+i*23} 168`)+repeat(10,i=>`M0 ${168+(i*i*1.65)}H1100`),'url(#field-ink)',.65)}</g>
      ${line(repeat(13,i=>`M-16 ${245+i*5} Q210 ${296-i*2} 440 ${222+i*4} T780 ${221+i*4} T1120 ${157+i*5}`),'url(#field-ink)',.6,'opacity=".58"')}
      ${line('M345 34H610l34 34h115M392 199h155l24-24h83M850 206h117l29 29h1040M925 70h77l17-17h100','url(#field-ink)',1,'opacity=".72"')}
      ${line('M414 38H555M577 174H611M992 214h120','currentColor',2,'opacity=".32" stroke-dasharray="2 6"')}
      ${line('M615 142h10m-5 -5v10M1033 107h10m-5 -5v10M484 106h8m-4 -4v8M982 26h8m-4 -4v8','currentColor',1.2,'opacity=".65"')}
      ${dot(610,34)}${dot(547,199)}${dot(1019,53)}${dot(967,206)}`,'none');
  }
  // 三层等距投影的玻璃基座，右上光源。各视图使用不同的几何主体。
  const base = () => `<g transform="translate(0 37)">
    <ellipse rx="111" ry="33" stroke="currentColor" opacity=".32" stroke-dasharray="2 5"/>
    <ellipse rx="101" ry="29" stroke="currentColor" opacity=".64" stroke-width=".7"/>
    ${line('M-96 9Q-66 35 20 28M35 -27Q92 -23 100 -6','var(--cyan)',2.4)}
    <ellipse rx="83" ry="24" fill="url(#pool)" stroke="currentColor" stroke-opacity=".5"/>
    <ellipse rx="63" ry="18" stroke="var(--ice)" stroke-width="1.5" stroke-dasharray="2 3"/>
    ${dot(-90,-13,2.1)}${dot(82,17,2.4,'var(--gold-light)')}</g>`;
  const panel = (x,y,w,h,tilt,inner) => `<g transform="translate(${x} ${y}) skewY(${tilt})">
    <rect width="${w}" height="${h}" rx="6" fill="url(#pane)" stroke="var(--ice)" stroke-width="1.6"/>
    <rect x="4" y="4" width="${w-8}" height="${h-8}" rx="3" stroke="var(--ice)" stroke-opacity=".45"/>${inner}</g>`;
  const art = {
    agenda() {
      return `<g transform="translate(-5 -6)">${ring(61,1,.4,'4 5')}${ticks(58,60,7)}${ring(47,6,.56,'56 16 43 42')}
        ${ring(42,1,1,'','fill="url(#pane)"')}${ring(38,2,1,'1 3')}
        ${line('M-1 -26V1L19 14','var(--ice)',4,'stroke-linecap="round"')}${dot(-1,1,4,'var(--ice)')}
        ${line('M0 0L25 -19','var(--gold-light)',1.7)}${dot(25,-19,2,'var(--gold-light)')}</g>`;
    },
    metrics() {
      const bars=repeat(5,i=>{
        const x=-61+i*26,y=38-abs(2-i)*3,h=[26,43,33,60,82][i];
        return `<g transform="translate(${x} ${y})" stroke="var(--ice)" stroke-width=".9">
          <path d="M-10 -4V-${h+4}l11 4v${h}z" fill="url(#pane)"/><path d="M1 0V-${h}l10 -5v${h}z" fill="url(#side)"/><path d="M-10 -${h+4}l10 -5 11 4 -10 5z" fill="var(--ice)"/></g>`;
      });
      return `${bars}${line('M-80 7L-34 -25 -10 -16 45 -56 78 -58','var(--cyan)',2.4)}${dot(-34,-25,3)}${dot(-10,-16,3)}${dot(45,-56,3,'var(--gold-light)')}`;
    },
    intel() {
      return `<g transform="translate(0 -6)">${ring(55,1,.6,'','fill="url(#pool)"')}${ticks(65,72,7,6)}${ring(48,2,.75,'86 12 26 16')}
        ${ring(42)}${ring(30,1,.75)}${ring(17,1,.8)}${line('M-53 0H53M0 -53V53','currentColor',.7)}
        <g class="sweep"><path d="M0 0L-15 -49A51 51 0 0 1 48 -17Z" fill="url(#sweep)"/>${line('M0 0L48 -17','var(--cyan)',2.2)}</g>
        ${dot(23,-18,6,'var(--aura)')}${dot(23,-18,3,'var(--gold-light)')}${dot(-30,12,3)}${dot(9,21,2.5)}${dot(0,0,3)}</g>`;
    },
    knowledge() {
      return repeat(3,i=>`<g transform="translate(0 ${25-i*21})" stroke="var(--ice)" stroke-width="1.25">
        <path fill="url(#side)" d="M-63 0 0 25 63 0V9L0 34 -63 9Z"/><path d="M-63 0 0 -25 63 0 0 25Z" fill="url(#pane)"/>
        <path d="M-44 0 0 -17 44 0 0 17Z" stroke-dasharray="3 3"/>${i===2?'<path d="M-21 0 0 -8 21 0 0 8Z" fill="var(--ice)"/>':''}</g>`)+line('M0 -36V-62M-63 -18V-42H-88M63 -18V-42H88','currentColor',1)+dot(0,-62,2.7)+dot(-88,-42)+dot(88,-42);
    },
    drafts() {
      const text=line('M15 18H37M15 32H53M15 42H47M15 52H53M15 62H32','var(--ice)',2.5,'stroke-linecap="round"');
      return `<g opacity=".55">${panel(-51,-29,70,81,-14,'')}</g>${panel(-34,-41,70,86,-14,text)}
        <g transform="translate(34 20)">${ring(22,1,1,'','fill="url(#side)"')}${ring(17,1,.8,'2 2')}
        ${line('M-8 0l6 6 11 -12','var(--ice)',3,'stroke-linecap="round"')}</g>`;
    },
    team() {
      const refs=[[-65,5],[-42,-42],[18,-52],[62,-24],[60,19],[4,39],[-41,29]];
      return `${line(refs.map(([x,y])=>`M0 -10L${x} ${y}`).join('')+'M'+refs.join(' ')+'Z','currentColor',1.3,'opacity=".7"')}
        ${refs.map(([x,y],i)=>`<g transform="translate(${x} ${y})">${ring(9,1,.8)}${dot(0,0,5,i===3?'var(--gold-light)':'url(#pane)')}</g>`).join('')}
        <g transform="translate(0 -10)">${ring(30,1.8,.85,'33 13')}${ring(25,1,.85,'','fill="url(#pane)"')}${dot(0,-6,6,'var(--ice)')}<path d="M-12 11a12 10 0 0 1 24 0Z" fill="var(--ice)"/></g>`;
    },
    audit() {
      const discs=repeat(3,i=>`<g transform="translate(0 ${28-i*24})" stroke="var(--ice)" stroke-width="1.3">
        <path d="M-52 -13v15c0 18 104 18 104 0v-15" fill="url(#side)"/><ellipse cy="-13" rx="52" ry="13" fill="url(#pane)"/>
        <ellipse cy="-13" rx="41" ry="9" opacity=".8" stroke-dasharray="2 3"/>${dot(31,4,1.6,'white')}${dot(38,2.5,1.6,'var(--gold-light)')}</g>`);
      return `${discs}<g transform="translate(38 13)">${ring(27,2,.8,'32 9')}${ring(22,1,.9,'','fill="url(#pane)"')}
        ${line('M-13 -5a14 14 0 1 1 1 12M-14 -12v8h8M0 -8V1L6 5','var(--ice)',2.3,'stroke-linecap="round" stroke-linejoin="round"')}</g>`;
    }
  };
  function moduleArt(name) {
    const defs = `<defs>
      <linearGradient id="pane" x1=".15" y1="0" x2=".8" y2="1"><stop stop-color="var(--cyan)" stop-opacity=".78"/><stop offset=".46" stop-color="#2369ed" stop-opacity=".92"/><stop offset="1" stop-color="#073ca5"/></linearGradient>
      <linearGradient id="side"><stop stop-color="#1042ba"/><stop offset=".35" stop-color="#268bff"/><stop offset=".57" stop-color="#045bd4"/><stop offset=".85" stop-color="#10369f"/><stop offset="1" stop-color="var(--cyan)"/></linearGradient>
      <linearGradient id="sweep"><stop stop-color="var(--cyan)" stop-opacity="0"/><stop offset="1" stop-color="var(--cyan)" stop-opacity=".8"/></linearGradient>
      <radialGradient id="pool"><stop stop-color="var(--ice)"/><stop offset=".5" stop-color="currentColor" stop-opacity=".26"/><stop offset="1" stop-color="currentColor" stop-opacity=".13"/></radialGradient>
    </defs>`;
    const rails=`<g opacity=".66">${line('M-210 -48H-123l27 27h24M-215 34h70l18-18h41M75 -21h32l27-27h123M75 13h37l27 27h100M-262 -3H264','currentColor',.85)}
      ${line('M-200 -42h34M162 -42h30M-230 28h31M159 34H202','currentColor',2,'stroke-dasharray="2 4"')}
      ${dot(-123,-48)}${dot(-145,34)}${dot(134,-48)}${dot(139,40)}${ring(73,.8,.55,'2 6')}
      ${ring(81,1,.6,'34 118 47 46')}${line('M-80 -42h-8v8M-88 25v8h8M80 -42h8v8M88 25v8h-8','currentColor',1.6)}</g>`;
    return wrap('module-art','-256 -80 512 160',defs+rails+base()+art[name]());
  }
  // 空状态以半透明投影和轨道勾勒，实数为零时不绘制任何假趋势。
  function aperture(symbol) {
    return wrap('aperture','-95 -53 190 106',`<g transform="translate(0 -3)">
      ${line('M-86 -16H-57L-47 -6H-32M32 6H47L57 16H86M-77 9H-53M53 -9H77','currentColor',.9,'opacity=".48"')}
      ${dot(-77,9,1.65)}${dot(77,-9,1.65)}${dot(0,0,39,'var(--aura)')}${ring(45,.8,.45,'1 4')}${ring(40,1,.38)}
      ${ring(36,2.2,.93,'25 10 4 7 12 43 44 18 15 8 12 28','class="orbit-slow"')}${ring(30,.8,.8,'','fill="var(--surface)"')}
      ${line('M0 -46v10M0 36v10M-47 0h10M37 0h10','currentColor',1.4)}
      <g transform="translate(-14 -14)">${symbol}</g></g>`);
  }
  // 页内局部图形不监听事件，无持续重绘。只在导航栏初次挂载时计算网格。
  document.getElementById('terrain').innerHTML=terrain();
  window.instruments = {field,moduleArt,aperture};
})();
