/* 首页的全息星盘。星体、轨道和投影台均为装饰，不表示业务数据。 */
'use strict';
(() => {
  const {PI:pi,sin,cos}=Math, tau=2*pi;
  const clamp=(lo,n,hi)=>Math.max(lo,Math.min(n,hi));
  const radians=n=>n*pi/180;
  function randomSequence() {
    let seed=70291;
    return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  }
  function tint(hex,opacity) {
    return hex+Math.round(clamp(0,opacity,1)*255).toString(16).padStart(2,'0');
  }
  function ring(c,x,y,rx,ry,stroke,width=1,from=0,to=tau) {
    c.beginPath(); c.ellipse(x,y,rx,ry,0,from,to);
    c.lineWidth=width; c.strokeStyle=stroke; c.stroke();
  }
  function line(c,x0,y0,x1,y1,stroke,width=1) {
    c.beginPath(); c.moveTo(x0,y0); c.lineTo(x1,y1);
    c.lineWidth=width; c.strokeStyle=stroke; c.stroke();
  }
  function dot(c,x,y,size,color) {
    c.beginPath(); c.arc(x,y,size,0,tau); c.fillStyle=color; c.fill();
  }
  function fillStops(g,stops) {
    for (const [at,color] of stops) g.addColorStop(at,color);
    return g;
  }
  // 长短轴可以独立缩放，Retina 屏按物理像素渲染光晕和刻度。
  function haze(c,x,y,rx,ry,stops) {
    c.save(); c.translate(x,y); c.scale(rx,ry);
    c.fillStyle=fillStops(c.createRadialGradient(0,0,0,0,0,1),stops);
    c.fillRect(-1,-1,2,2); c.restore();
  }
  function glow(c,x,y,rx,ry,color,alpha) {
    haze(c,x,y,rx,ry,[[0,tint(color,alpha)],[.26,tint(color,alpha*.6)],[.62,tint(color,alpha*.17)],[1,tint(color,0)]]);
  }
  function glint(c,x,y,s,shade,light) {
    glow(c,x,y,4*s,4*s,shade,.88);
    glow(c,x,y,9*s,.68*s,light,.9);
    glow(c,x,y,.52*s,7*s,light,.8);
    dot(c,x,y,.78*s,light);
  }
  function colorScheme(dark) {
    return dark?{
      dark,blue:'#267bff',aqua:'#36bcff',rim:'#81daff',ice:'#c1faff',soft:'#0878ff',hot:'#ffffff',gold:'#ffbd57',glare:'#ffffdc'
    }:{
      dark,blue:'#175ed7',aqua:'#0074da',rim:'#0c6ec9',ice:'#1252bf',soft:'#2088f9',hot:'#0053b7',gold:'#d57a07',glare:'#fff0a7'
    };
  }
  // 大气投影台。环形刻度分布在不同高度，外侧舱壁及反射延展到画布边缘。
  function platform(c,g,p,rand) {
    const {w,h,a,b,foot,s}=g;
    const {dark,blue,aqua,rim,ice,soft}=p;
    const rx=a*.55, ry=h*.049;
    c.save(); c.translate(0,foot);
    glow(c,0,0,w*.58,.13*h,blue,dark?.47:.25);
    glow(c,0,-.032*h,w*.29,.16*h,soft,dark?.36:.17);
    const fade=fillStops(c.createLinearGradient(-w*.5,0,w*.5,0),[
      [0,tint(blue,0)],[.14,tint(aqua,.52)],[.42,tint(ice,.74)],[.58,tint(ice,.74)],[.86,tint(aqua,.52)],[1,tint(blue,0)]]);
    // 透视放射线和不连续反光层。
    for(let j=0;j<152;j++) {
      const t=tau*j/152, r=.85+rand()*.95, end=r+.1+rand()*.9;
      line(c,rx*r*cos(t),ry*r*sin(t),rx*end*cos(t),ry*end*sin(t),tint(j%4?blue:rim,.07+.32*rand()),j%6?.58*s:1.3*s);
    }
    for(let j=0;j<21;j++) {
      const r=.8+j*.075;
      if(j%3===1) { c.globalAlpha=.62; ring(c,0,0,rx*r,ry*r,fade,.76*s); c.globalAlpha=1; }
      for(let k=0;k<8;k++) {
        const t=rand()*tau;
        ring(c,0,0,rx*r,ry*r,tint(k%5?blue:rim,.09+rand()*.53),(.5+rand()*1.9)*s,t,t+.02+.22*rand());
      }
    }
    // 机台底座与分段金属内圈。
    for(let j=5;j>=0;j--) {
      const r=.92-.013*j;
      c.beginPath(); c.ellipse(0,j*s,rx*r,ry*r,0,0,tau);
      c.fillStyle=dark?'#041938':'#d9f2ff'; c.fill();
      c.lineWidth=.86*s; c.strokeStyle=j%2?tint(blue,.78):fade; c.stroke();
    }
    for(const [r,lineWidth,opacity] of [[.93,1,.76],[.89,1.5,.75],[.83,.7,.44],[.78,2,.8],[.73,.75,.92],[.64,1,.88],[.54,2.2,.68],[.47,.84,.96],[.36,1.65,.86],[.29,1.1,.67]]) {
      ring(c,0,0,rx*r,ry*r,tint(rim,opacity*.23),lineWidth*s*3.1);
      ring(c,0,0,rx*r,ry*r,tint(r>.6?rim:ice,opacity),lineWidth*s);
    }
    for(let j=0;j<132;j++) {
      const t=tau*j/132;
      ring(c,0,0,.86*rx,.86*ry,tint(j%5===0?ice:blue,.4+.58*rand()),2.5*s,t,t+.036);
    }
    for(let j=0;j<20;j++) {
      const t=j*tau/20;
      ring(c,0,0,.585*rx,.585*ry,tint(j%5===0?ice:aqua,.58),2.5*s,t+.045,t+.23);
    }
    // 束光中心和光源在台面上的反射。
    glow(c,0,0,rx*1.35,ry*2,blue,.76);
    glow(c,0,0,rx*.82,ry*1.5,aqua,.86);
    glow(c,0,0,rx*.53,ry*.63,dark?ice:'#b7faff',.97);
    for(const j of [-1,1]) {
      glint(c,j*rx*.74,ry*.29,s*1.7,soft,ice);
      glow(c,j*rx*.94,-ry*.15,rx*.72,ry*.23,aqua,.55);
    }
    glow(c,0,0,w*.48,3.3*s,dark?ice:rim,.86);
    glow(c,0,0,rx*.29,ry*.38,'#ffffff',1);
    c.restore();
    // 两边的投射光锥随半径变化，光束的远端渐隐在盘面内。
    const beam=(span,offset,color,alpha)=>{
      const top=offset*b, left=span*a, start=span*.095*a;
      c.beginPath(); c.moveTo(-start,foot); c.lineTo(-left,top); c.lineTo(left,top); c.lineTo(start,foot); c.closePath();
      c.fillStyle=fillStops(c.createLinearGradient(0,top,0,foot),[
        [0,tint(color,0)],[.47,tint(color,alpha*.14)],[.85,tint(color,alpha*.68)],[1,tint(color,alpha)]]); c.fill();
    };
    beam(.88,.18,blue,.21); beam(.64,.04,soft,.19); beam(.35,.12,aqua,.34); beam(.18,.02,dark?ice:'#adcfff',.37);
    for(let j=0;j<90;j++) {
      const u=2*rand()-1, spread=u*u*u, end=b*(.36+rand()*.58);
      const color=j%4?blue:ice;
      const k=rand()*.25, t=spread*a*.72;
      const source=c.createLinearGradient(0,foot,0,end);
      source.addColorStop(0,tint(color,.16+k)); source.addColorStop(.66,tint(aqua,.1+k)); source.addColorStop(1,tint(color,0));
      line(c,t*.08,foot,t,end,source,(.45+rand()*.82)*s);
    }
    beam(.4,.7,aqua,.34);
    beam(.16,.45,dark?ice:'#eefaff',.54);
    glow(c,0,foot-4*s,a*.26,b*.55,dark?'#76edff':'#66ccff',.84);
    glow(c,0,foot-2*s,a*.12,b*.28,'#edffff',1);
    glow(c,0,foot-3*s,a*.058,b*.64,dark?ice:'#ffffff',.8);
  }
  function stardust(c,{a,b,s},p,rand) {
    // 粉尘密度偏向内盘和外环，留出暗带以分隔相邻的轨道。
    const particles=Math.min(4400,Math.max(1150,Math.ceil(a*b/13)));
    // 按色温和亮度合并绘图，避免窗口缩放时大量切换画笔状态。
    const dust=Array.from({length:24},()=>new Path2D());
    for(let i=0;i<particles;i++) {
      const t=rand()*tau, r=i%4?Math.sqrt(rand())*1.025:.28+.073*Math.sin(rand()*tau);
      const x=cos(t)*a*r, y=sin(t)*b*r;
      const brightness=rand()**3;
      const q=(.42+brightness*.9)*s;
      const group=i%4===0?0:i%2===0?1:2;
      dust[group*8+Math.floor(8*brightness)].rect(x-q/2,y-q/2,q,q);
    }
    const colors=[p.ice,p.aqua,p.blue];
    for(const [i,dots] of dust.entries()) {
      c.fillStyle=tint(colors[Math.floor(i/8)],.17+.1*(i%8));
      c.fill(dots);
    }
  }
  // 环轨和星云只在尺寸或主题改变时重绘。
  const orbits=[.072,.124,.186,.249,.312,.376,.438,.513,.577,.648,.713,.786,.86,.923,1];
  function starChart(c,g,p,rand) {
    const {a,b,s,foot}=g;
    const {dark,blue,aqua,rim,ice,soft,hot}=p;
    const cx=dark?.6:.38;
    // 三组弧线分别经过近、远侧，保留玻璃内的空间感。
    haze(c,0,0,a*1.13,b*1.24,[[0,tint(soft,.5)],[.47,tint(blue,.21)],[.7,tint(soft,.05)],[.81,tint(soft,.14)],[1,tint(blue,0)]]);
    haze(c,0,0,a,b,[[0,tint(dark?'#124bac':'#c9eaff',.6)],[.54,tint(dark?'#042467':'#a4d6ff',.39)],[.89,tint(dark?'#001639':'#ccefff',.66)],[.98,tint(soft,.18)],[1,tint(soft,0)]]);
    stardust(c,g,p,rand);
    for(let i=0;i<300;i++) {
      const t=rand()*tau, r=.22+rand()*.85;
      ring(c,0,0,a*r,b*r,tint(i%4?blue:rim,.09+rand()*.29),(.35+rand()*.54)*s,t,t+rand()*.32);
    }
    // 极坐标辐线、方位分度和磁场球面的经纬线。
    for(let j=0;j<48;j++) {
      const t=tau*j/48, x=cos(t)*a,y=sin(t)*b;
      if(j%2) c.setLineDash([1.5*s,4*s]);
      line(c,x*.069,y*.069,x,y,tint(j%6?rim:ice,j%6?.22:.5),j%6?.63*s:.98*s);
      c.setLineDash([]);
    }
    for(const k of [-.87,-.66,-.38,.38,.66,.87]) {
      c.beginPath();
      c.moveTo(0,-b);
      c.bezierCurveTo(k*a*1.33,-b*.82,k*a*1.33,b*.82,0,b);
      c.strokeStyle=tint(rim,.28);
      c.lineWidth=.78*s; c.stroke();
    }
    for(const [scale,tilt,phase] of [[.86,-.23,.58],[.71,.29,.9],[.95,.17,1.53]]) {
      c.save(); c.scale(a,b); c.rotate(tilt);
      c.beginPath(); c.ellipse(0,0,scale,scale*.73,0,phase,phase+tau);
      c.restore();
      c.lineWidth=.78*s; c.strokeStyle=tint(ice,.58); c.stroke();
      for(let i=0;i<4;i++) {
        const t=phase+i*pi*.5, u=scale*cos(t), v=scale*.73*sin(t);
        glint(c,a*(u*cos(tilt)-v*sin(tilt)),b*(u*sin(tilt)+v*cos(tilt)),1.95*s,aqua,dark?hot:rim);
      }
    }
    for(let j=0;j<312;j++) {
      const t=tau*j/312,x=a*cos(t),y=b*sin(t), mark=j%13===0;
      const r=mark?.969:.987;
      line(c,x*r,y*r,x*.996,y*.996,tint(mark?ice:rim,mark?.83:.56),mark?1.15*s:.66*s);
    }
    for(const [i,r] of orbits.entries()) {
      const light=i<4||i===14?ice:i%3?rim:aqua;
      const level=i<4?.9:i===14?.95:i%3?.52:.72;
      ring(c,0,0,a*r,b*r,tint(soft,.19),3.1*s);
      ring(c,0,0,a*r,b*r,tint(light,level),i<4||i===14?1.1*s:.86*s);
      if(i>3) {
        c.setLineDash([1.13*s,4.2*s]);
        ring(c,0,0,a*(r-.031),b*(r-.031),tint(rim,.53),.95*s);
        c.setLineDash([]);
      }
    }
    // 近身一侧的双层弧边向下错开，产生立体玻璃厚度。
    for(let i=1;i<=5;i++) {
      const span=1-.008*i;
      ring(c,0,b*.026*i,a*span,b*span,tint(i===3?rim:blue,i===3?.6:.32),.85*s,0,pi);
    }
    for(let i=0;i<88;i++) {
      const t=i*pi/88,x=a*cos(t),y=b*sin(t);
      line(c,x,y,x*.97,y*.97+b*.092,tint(rim,.19),.65*s);
    }
    for(let i=0;i<12;i++) {
      const t=i*tau/12;
      ring(c,0,0,a,b,tint(soft,.28),5.5*s,t+.031,t+.25);
      ring(c,0,0,a,b,tint(ice,.95),1.56*s,t+.031,t+.25);
      if(i%2===0) glint(c,a*cos(t),b*sin(t),s*2.4,soft,hot);
    }
    // 从能量焦点垂直投射到下方的光轴。
    glow(c,0,b*.26,s*12,foot*.91,soft,.48);
    glow(c,0,b*.18,s*2.2,foot*.92,ice,.92);
    line(c,0,-b*.96,0,foot,tint(ice,cx),.78*s);
    glow(c,0,0,a*.71,b*.84,soft,.73);
    glow(c,0,0,a*.4,b*.54,aqua,.72);
    glow(c,0,0,a*.24,b*.39,dark?'#80e0ff':'#69d5ff',.68);
    glow(c,0,0,a*.64,2*s,dark?ice:rim,.94);
    glow(c,0,0,a*.31,5*s,'#e9fdff',.74);
    for(const [r,level] of [[.047,.95],[.099,.54],[.124,.88],[.186,.87],[.249,.58]]) {
      ring(c,0,0,a*r,b*r,tint(ice,level),1.04*s);
    }
    glow(c,0,0,a*.11,b*.18,'#ffffff',1);
    glint(c,0,0,4*s,dark?ice:aqua,dark?hot:'#ffffff');
    glint(c,0,b*1.06,2.5*s,blue,hot);
    for(let i=0;i<37;i++) {
      const r=orbits[4+Math.floor(rand()*11)], t=tau*rand();
      const x=a*cos(t)*r,y=b*sin(t)*r;
      glint(c,x,y,(.53+rand()**2*1.35)*s,blue,hot);
    }
  }
  // 静态光轨按两套主题各绘制一次，调整窗口时只更新投影比例。
  // 轨道与活动星体共享同一组椭圆参数，避免切换尺寸时反复细分路径。
  const textures=new Map();
  function orbitTexture(p) {
    if(textures.has(p.dark)) return textures.get(p.dark);
    const plate=document.createElement('canvas');
    plate.width=1680; plate.height=756;
    const context=plate.getContext('2d');
    if(!context) return null;
    context.setTransform(2,0,0,2,840,270);
    starChart(context,{a:360,b:112,s:1,foot:183},p,randomSequence());
    textures.set(p.dark,plate);
    return plate;
  }
  // 每颗星的轨道、初始角度、半径、角速度和色温。拖动时联动全部星体。
  const bodies=[
    [14,-71,4,.036],[13,-38,7.3,.029],[12,4,3.6,.046],[14,33,3.7,.032],
    [12,61,6,.039],[13,114,7.4,.031],[13,160,5.9,.031],[14,203,2.2,.029],
    [12,231,3.7,.038],[10,194,2.9,.049],[10,268,4.2,.049],[9,-63,5.3,.061],
    [10,28,3.5,.05,true],[8,101,5.4,.069],[8,168,3.1,.069],[7,222,3.4,.078,true],
    [7,308,6.2,.077],[5,12,2.9,.094],[5,133,4.1,.095],[4,241,2.9,.106]
  ].map(([index,theta,r,rate,warm])=>({radius:orbits[index],start:radians(theta),size:r,rate,warm}));
  // 星体预绘为带光晕的透明精灵，避免每帧重复生成径向渐变。
  function orb(p,warm) {
    const sprite=document.createElement('canvas'); sprite.width=sprite.height=192;
    const c=sprite.getContext('2d');
    if(!c) return sprite;
    c.translate(96,96);
    const rim=warm?p.gold:p.rim, center=warm?p.glare:'#ffffff', shade=warm?p.gold:p.soft;
    glow(c,0,0,96,96,shade,.88);
    glow(c,0,0,72,52,rim,.66);
    glow(c,0,0,91,4.5,center,.84);
    glow(c,0,0,5,73,center,.66);
    glow(c,0,0,33,33,rim,.9);
    ring(c,0,0,22,22,tint(rim,.51),1.35);
    ring(c,0,0,17.5,17.5,tint(center,.66),1.62);
    haze(c,0,0,15.6,15.6,[[0,center],[.41,center],[.7,warm?'#ffd165':'#59e7ff'],[.87,shade],[.98,rim],[1,rim]]);
    ring(c,0,0,15.6,15.6,tint(center,.96),1.45);
    dot(c,-4,-4,4.6,'#ffffff');
    return sprite;
  }
  window.createOrbit=function(canvas) {
    const ctx=canvas.getContext('2d');
    const back=document.createElement('canvas'), base=back.getContext('2d');
    if(!ctx || !base) return ()=>{};
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    let g,p,stars=[],visible=true,disposed=false,frame=0,last=0,time=0,angle=0,pointer=null;
    function draw() {
      if(disposed || !g || !visible || document.hidden) return;
      const {w,h,a,b,foot,s}=g;
      ctx.clearRect(-w/2,-g.top,w,h); ctx.drawImage(back,-w/2,-g.top,w,h);
      for(const {radius,start,size,rate,warm} of bodies) {
        const t=start+time*rate+angle, rx=radius*a,ry=radius*b;
        const x=rx*cos(t),y=ry*sin(t);
        const r=s*size*(1+.09*sin(t)+.06*sin(time*1.55+t*3));
        const trail=warm?p.gold:p.ice;
        ring(ctx,0,0,rx,ry,tint(trail,.34),s*1.25,t-.26,t-.075);
        ring(ctx,0,0,rx,ry,tint(trail,.8),s*1.65,t-.075,t);
        const extent=6.8*r;
        ctx.drawImage(stars[warm?1:0],x-extent,y-extent,extent*2,extent*2);
      }
      // 投影台上的短弧和上升光点速度与星盘分离。
      for(let i=0;i<8;i++) {
        const t=tau*i/8+time*.22;
        ring(ctx,0,foot,a*.43,h*.038,tint(p.ice,.92),1.22*s,t,t+.34);
      }
      for(let j=0;j<34;j++) {
        const u=(time*(.16+.027*(j%5))+j*.4142)%1;
        const y=foot-u*b*.98, x=(.034+u*.36)*a*sin(j*2.39996);
        dot(ctx,x,y,s*(j%4?.77:1.14),tint(p.ice,.85*sin(u*pi)));
      }
    }
    function tick(now) {
      frame=0;
      if(disposed || !g || document.hidden || !visible || motion.matches || pointer) return;
      if(!last || now-last>=41) {
        if(last) time+=Math.min(.1,(now-last)/1000);
        last=now; draw();
      }
      frame=requestAnimationFrame(tick);
    }
    function resume() {
      cancelAnimationFrame(frame); frame=last=0;
      if(disposed || !visible || document.hidden || !g) return;
      draw();
      if(!motion.matches && !pointer) frame=requestAnimationFrame(tick);
    }
    function resize() {
      if(disposed) return;
      const w=canvas.clientWidth,h=canvas.clientHeight;
      const ratio=Math.min(window.devicePixelRatio||1,2,Math.sqrt(2200000/Math.max(1,w*h)));
      const dark=document.documentElement.dataset.theme==='dark';
      if(g && g.w===w && g.h===h && g.ratio===ratio && p.dark===dark) return;
      canvas.width=back.width=Math.round(w*ratio); canvas.height=back.height=Math.round(h*ratio);
      if(!w || !h) { g=null; resume(); return; }
      const a=Math.min(.451*w,1.18*h),b=Math.min(.335*h,.63*a),top=.375*h;
      const s=clamp(.62,Math.sqrt(a*b/38500),1.55);
      g={w,h,ratio,a,b,top,foot:h*.89-top,s};
      p=colorScheme(dark);
      stars=[orb(p,false),orb(p,true)];
      const random=randomSequence();
      for(const c of [base,ctx]) c.setTransform(ratio,0,0,ratio,w*ratio/2,top*ratio);
      platform(base,g,p,random);
      const texture=orbitTexture(p);
      if(texture) base.drawImage(texture,-420*a/360,-135*b/112,840*a/360,378*b/112);
      resume();
    }
    function start(e) {
      if(pointer || e.button!==0) return;
      pointer={id:e.pointerId,x:e.clientX}; canvas.setPointerCapture(e.pointerId);
      cancelAnimationFrame(frame); frame=0;
    }
    function drag(e) {
      if(!g || !pointer || pointer.id!==e.pointerId) return;
      angle+=(e.clientX-pointer.x)*1.25/g.a; pointer.x=e.clientX; draw();
    }
    function end(e) {
      if(pointer && e.pointerId===pointer.id) {pointer=null; resume();}
    }
    const events={pointerdown:start,pointermove:drag,pointerup:end,pointercancel:end,lostpointercapture:end};
    for(const [name,fn] of Object.entries(events)) canvas.addEventListener(name,fn);
    const observer=new ResizeObserver(resize); observer.observe(canvas);
    const viewport=new IntersectionObserver(entries=>{visible=entries[entries.length-1].isIntersecting;resume();}); viewport.observe(canvas);
    document.addEventListener('visibilitychange',resume); document.addEventListener('themechange',resize);
    window.addEventListener('resize',resize); motion.addEventListener('change',resume); resize();
    return ()=>{
      disposed=true; cancelAnimationFrame(frame); observer.disconnect(); viewport.disconnect();
      if(pointer && canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
      for(const [name,fn] of Object.entries(events)) canvas.removeEventListener(name,fn);
      document.removeEventListener('visibilitychange',resume); document.removeEventListener('themechange',resize);
      window.removeEventListener('resize',resize); motion.removeEventListener('change',resume);
      back.width=back.height=0; stars=[];
    };
  };
})();
