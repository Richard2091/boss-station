/* 工作台的深空背景。这里的星图和轨迹仅作装饰，不承载业务数据。 */
'use strict';
(() => {
  const tau = Math.PI * 2;
  function generator(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  // 低分辨率、可复用的多尺度云气。扰动采样位置，避免出现规则的噪声格。
  function makeCloud() {
    const cloud = document.createElement('canvas');
    const width = cloud.width = 384, height = cloud.height = 224;
    const ctx = cloud.getContext('2d');
    if (!ctx) return null;
    const random = generator(74931);
    const noise = Float32Array.from({length:16384}, random);
    function sample(x,y) {
      const i=Math.floor(x), j=Math.floor(y);
      const x0=i&127, x1=(i+1)&127, y0=(j&127)*128, y1=((j+1)&127)*128;
      let u=x-i, v=y-j;
      u*=u*(3-2*u); v*=v*(3-2*v);
      return (noise[y0+x0]*(1-u)+noise[y0+x1]*u)*(1-v)+(noise[y1+x0]*(1-u)+noise[y1+x1]*u)*v;
    }
    const image = ctx.createImageData(width,height), pixels=image.data;
    for (let row=0, n=0; row<height; row++) {
      const v=row/height;
      for (let col=0; col<width; col++) {
        const u=col/width;
        const x=u*7 + 1.4*sample(u*4,v*4), y=v*5 + .92*sample(12+u*5,v*4);
        const swirl=sample(x,y)*.48 + sample(x*2.1,y*2.1)*.25 + sample(x*4.4,y*4.4)*.15
          + sample(x*9.3,y*9.3)*.08 + sample(x*19,y*19)*.04;
        const ridge = Math.abs(v-.68+u*.7+.22*(swirl-.5));
        const edge = Math.abs(u-.52)*1.9;
        const glow = 1/(1+ridge*ridge*31) + .42*edge*edge;
        const volume = glow * Math.max(0,swirl-.24);
        const tint = sample(5+x*.64, y*.64);
        pixels[n++]=7+24*tint;
        pixels[n++]=73+129*tint;
        pixels[n++]=235+20*tint;
        pixels[n++]=102*volume+158*volume*volume;
      }
    }
    ctx.putImageData(image,0,0);
    return cloud;
  }

  function mist(ctx,x,y,w,h,color) {
    ctx.save(); ctx.translate(x,y); ctx.scale(w,h);
    const g=ctx.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,color); g.addColorStop(1,'transparent');
    ctx.fillStyle=g; ctx.fillRect(-1,-1,2,2); ctx.restore();
  }

  function grid(ctx,w,h,dark) {
    const horizon=h*.69, center=w*.54;
    const fade=ctx.createLinearGradient(0,horizon,0,h);
    fade.addColorStop(0,'transparent');
    fade.addColorStop(.25,dark?'#36beff0d':'#2375ce06');
    fade.addColorStop(1,dark?'#47cfff39':'#2180cb16');
    ctx.beginPath();
    const spacing=Math.max(70,Math.min(135,w*.087));
    for(let x=center%spacing-spacing*3; x<w+spacing*3; x+=spacing) {
      ctx.moveTo(center,horizon); ctx.lineTo(x,h);
    }
    for(let i=0;i<15;i++) {
      const y=horizon+(h-horizon)/(1.08+.33*i);
      ctx.moveTo(0,y); ctx.lineTo(w,y);
    }
    ctx.lineWidth=.8; ctx.strokeStyle=fade; ctx.stroke();
  }

  function shine(ctx,x,y,r,color,spikes) {
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color+'ff'); g.addColorStop(.12,color+'80');
    g.addColorStop(.34,color+'2d'); g.addColorStop(1,color+'00');
    ctx.fillStyle=g; ctx.fillRect(x-r,y-r,2*r,2*r);
    if (spikes) {
      const ray=ctx.createLinearGradient(x-r*2,y,x+r*2,y);
      ray.addColorStop(0,color+'00'); ray.addColorStop(.5,color+'f0'); ray.addColorStop(1,color+'00');
      ctx.fillStyle=ray; ctx.fillRect(x-r*2,y-.38,r*4,.76);
      ctx.fillStyle=color+'77'; ctx.fillRect(x-.36,y-r*.64,.72,r*1.28);
    }
    ctx.beginPath(); ctx.arc(x,y,r*.12,0,tau); ctx.fillStyle='#f0fcff'; ctx.fill();
  }

  // 使用相对位置布置边缘星群。短边决定星群尺寸，宽屏中央始终保留暗区。
  function constellations(ctx,w,h,dark,lights) {
    const size=Math.min(w*.47,h*.77,610);
    const cyan=dark?'#5bdeff':'#438be7', gold=dark?'#ffbb67':'#dc8b4a';
    const groups = [
      [w,h*.09,-1,1, [[-.07,.17],[.046,.11],[.153,.235],[.081,.404],[.22,.026],[.326,.105],[.49,-.027],[.27,.317]]],
      [0,h*.79,1,-1, [[-.058,.013],[.097,.207],[.196,.114],[.302,.32],[.359,.058],[.46,.18],[.603,.155],[.19,.403]]],
      [w,h*.93,-1,-1, [[-.12,.02],[.035,.105],[.149,.025],[.295,.143],[.145,.221],[.27,.308],[.404,.196],[.049,.365]]]
    ];
    groups.forEach(([x,y,sx,sy,points],index)=>{
      const stars=points.map(([a,b])=>[x+a*size*sx,y+b*size*sy]);
      ctx.beginPath();
      for(const [a,b] of [[0,1],[1,2],[1,4],[2,3],[2,4],[2,7],[4,5],[5,6],[5,7]]) {
        ctx.moveTo(...stars[a]); ctx.lineTo(...stars[b]);
      }
      ctx.lineWidth=.78; ctx.strokeStyle=dark?'#6cdcff4a':'#2684d31f'; ctx.stroke();
      stars.forEach(([px,py],i)=>{
        if(px<0||py<0||px>w||py>h) return;
        const color=i===2&&index!==1 ? gold : cyan;
        lights.push({x:px,y:py,r:i===1||i===2?11:6,color,phase:i+index*2,spikes:i===1||i===2});
      });
    });
    // 两条从屏外掠过的弧线，细实线和虚线形成远近层次。
    for(const side of [-1,1]) {
      ctx.save(); ctx.translate(side===1?w:0,side===1?h*.31:h*.87); ctx.scale(side,1);
      for(let i=0;i<2;i++) {
        ctx.beginPath(); ctx.setLineDash(i?[2,7]:[]);
        ctx.ellipse(.25*size,.31*size,(1.32+.035*i)*size,(.59+.025*i)*size,-.61,Math.PI,1.83*Math.PI);
        ctx.strokeStyle=dark?'#57beff42':'#3083d421'; ctx.lineWidth=i?1:.7; ctx.stroke();
      }
      ctx.restore();
    }
  }

  function dust(ctx,w,h,dark,lights) {
    const random=generator(23704), count=Math.min(2600,Math.round(w*h/940));
    for(let i=0;i<count;i++) {
      const x=random()*w, y=random()*h, d=random();
      const edge=Math.max(Math.abs(x/w-.51)*2,Math.abs(y/h-.47)*2);
      const color=i%23===0?'#ffbf74':i%3===0?'#80eaff':'#afd3ff';
      if(d>.969 && edge>.64) {
        lights.push({x,y,r:3+random()*6,color,phase:random()*tau,spikes:d>.994});
      } else {
        const size=.45+1.2*d*d*d;
        ctx.globalAlpha=(.19+.64*random())*(.39+edge*.61)*(dark?1:.38);
        ctx.fillStyle=dark?color:'#3485d3'; ctx.fillRect(x,y,size,size);
      }
    }
    // 风挡内的远星只在重建静态背景时绘制，沿窗框边缘渐隐。
    if(dark) {
      const stars=generator(41897), bands=Array.from({length:12},()=>new Path2D());
      for(let i=0;i<count;i++) {
        const u=stars(), v=stars(), x=w*(.12+.76*u), y=h*(.06+.51*v);
        const fade=Math.min(1,u*8,(1-u)*8,v*7,(1-v)*7);
        const r=stars()**5;
        const level=Math.floor(6*fade*(.25+.69*r));
        bands[(i%5?0:6)+level].rect(x,y,.7+r,.7+r);
        if(r>.969) {
          ctx.globalAlpha=fade;
          shine(ctx,x,y,3+r*4,'#96cbff',i%3===0);
        }
      }
      bands.forEach((band,i)=>{
        ctx.globalAlpha=(.5+i%6)/6;
        ctx.fillStyle=i<6?'#8cbaff':'#effaff';
        ctx.fill(band);
      });
    }
    ctx.globalAlpha=1;
  }

  window.mountAtmosphere = function (canvas) {
    const ctx=canvas?.getContext('2d');
    if(!ctx) return () => {};
    const still=document.createElement('canvas'), base=still.getContext('2d');
    if(!base) return () => {};
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    let width=0,height=0,scale=0,dark=false,cloud=null,lights=[];
    let timer=0,resizeFrame=0,elapsed=0,visible=true,disposed=false;
    const active=()=>!disposed && visible && !document.hidden && width>0 && height>0;
    function paint() {
      timer=0;
      if(!active()) return;
      // 光点位置固定，只清理它们覆盖的小片区域，不逐帧重画整个视口。
      ctx.setTransform(1,0,0,1,0,0);
      for(const {x,y,r,spikes} of lights) {
        const rx=Math.ceil(r*scale*(spikes?2:1))+2, ry=Math.ceil(r*scale)+2;
        const sx=Math.floor(x*scale)-rx, sy=Math.floor(y*scale)-ry;
        ctx.drawImage(still,sx,sy,rx*2,ry*2,sx,sy,rx*2,ry*2);
      }
      ctx.setTransform(scale,0,0,scale,0,0);
      for(const {x,y,r,color,phase,spikes} of lights) {
        ctx.globalAlpha=(dark?1:.37)*(.69+.28*Math.sin(phase+elapsed*(.58+r*.053)));
        shine(ctx,x,y,r,color,spikes);
      }
      ctx.globalAlpha=1;
      if(!motion.matches) {
        const interval=canvas.width*canvas.height>1800000?160:125;
        elapsed+=interval/1000;
        timer=setTimeout(paint,interval);
      }
    }
    function refresh() {
      clearTimeout(timer); timer=0;
      if(disposed || !visible || document.hidden || document.documentElement.dataset.theme!=='dark') return;
      const w=canvas.clientWidth, h=canvas.clientHeight;
      const night=document.documentElement.dataset.theme==='dark';
      const ratio=Math.min(devicePixelRatio||1,1.5,Math.sqrt(2400000/Math.max(1,w*h)));
      if(width!==w || height!==h || scale!==ratio || dark!==night) {
        width=w; height=h; scale=ratio; dark=night;
        canvas.width=still.width=Math.round(w*scale); canvas.height=still.height=Math.round(h*scale);
        if(!w || !h) return;
        base.setTransform(scale,0,0,scale,0,0);
        base.fillStyle=dark?'#030b19':'#edf4fc'; base.fillRect(0,0,w+1,h+1);
        mist(base,w*.98,h*.08,w*.54,h*.65,dark?'#005ba360':'#7ed9ff40');
        mist(base,0,h*.62,w*.41,h*.8,dark?'#0552a15c':'#a2c8ff52');
        mist(base,w*.93,h,w*.5,h*.36,dark?'#07699f55':'#7ddbff2b');
        if(dark) {
          if(!cloud) cloud=makeCloud();
          if(cloud) base.drawImage(cloud,0,0,w,h);
        }
        lights=[];
        grid(base,w,h,dark); dust(base,w,h,dark,lights); constellations(base,w,h,dark,lights);
        ctx.setTransform(1,0,0,1,0,0); ctx.drawImage(still,0,0);
      }
      paint();
    }
    function resize() {
      if(!resizeFrame && !disposed) resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;refresh();});
    }
    const observer=new ResizeObserver(resize);
    const viewport=new IntersectionObserver(entries=>{
      visible=entries[entries.length-1].isIntersecting;
      refresh();
    });
    observer.observe(canvas); viewport.observe(canvas);
    window.addEventListener('resize',resize);
    document.addEventListener('visibilitychange',refresh);
    document.addEventListener('themechange',refresh);
    motion.addEventListener('change',refresh);
    refresh();
    return () => {
      disposed=true; clearTimeout(timer); cancelAnimationFrame(resizeFrame);
      observer.disconnect(); viewport.disconnect();
      window.removeEventListener('resize',resize);
      document.removeEventListener('visibilitychange',refresh);
      document.removeEventListener('themechange',refresh);
      motion.removeEventListener('change',refresh);
      still.width=still.height=0; cloud=null; lights=[];
    };
  };
})();
