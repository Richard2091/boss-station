/* 情报雷达的装饰性地球。陆地轮廓仅作示意，卫星轨道没有业务含义。 */
'use strict';
(() => {
const pi = Math.PI, turn = pi * 2, rad = pi / 180;
let geometry;
function buildGeometry() {
  const outlines = [
    [[-168,65],[-156,71],[-140,69],[-120,71],[-100,73],[-90,70],[-82,65],[-91,57],[-78,53],[-75,62],[-64,59],[-54,47],[-66,45],[-76,38],[-80,26],[-84,31],[-97,27],[-90,20],[-85,21],[-84,15],[-76,8],[-82,7],[-96,16],[-106,22],[-116,30],[-124,42],[-124,51],[-136,58],[-151,59],[-165,55],[-155,63]],
    [[-73,82],[-44,84],[-21,80],[-19,71],[-42,59],[-52,63],[-58,74]],
    [[-82,8],[-72,12],[-62,10],[-50,1],[-43,-2],[-35,-6],[-40,-19],[-49,-28],[-53,-35],[-65,-43],[-67,-56],[-74,-52],[-73,-38],[-79,-17],[-82,-6]],
    [[-17,13],[-17,23],[-9,31],[-5,36],[10,37],[12,33],[21,32],[34,31],[43,12],[51,11],[48,4],[42,-1],[40,-12],[34,-22],[28,-33],[18,-35],[12,-22],[12,-15],[7,-3],[9,4],[1,5],[-10,6]],
    [[-10,36],[-9,44],[-1,44],[-5,49],[3,51],[8,56],[5,60],[13,69],[28,71],[33,68],[27,60],[38,65],[51,69],[60,68],[72,73],[78,69],[99,77],[106,77],[112,73],[123,73],[130,71],[140,72],[145,72],[151,70],[163,69],[171,70],[179,67],[175,63],[170,61],[164,60],[162,56],[156,51],[155,56],[160,61],[151,59],[144,59],[139,55],[136,54],[140,51],[139,48],[135,44],[132,43],[130,42],[128,40],[129,37],[129,35],[126,34],[126,37],[124,39],[122,40],[121,39],[120,39],[118,38],[119,37],[122,37],[121,36],[120,36],[119,35],[121,33],[122,31],[121,30],[122,29],[120,27],[119,25],[117,24],[114,22],[112,22],[110,21],[109,21],[107,21],[106,20],[106,18],[108,16],[109,13],[109,11],[105,9],[104,10],[103,12],[101,13],[100,14],[100,10],[101,7],[103,5],[104,2],[103,1],[101,3],[100,6],[98,8],[99,12],[97,16],[95,16],[94,19],[92,21],[90,22],[88,22],[86,20],[83,18],[80,15],[80,12],[78,8],[76,9],[74,13],[73,18],[72,20],[70,21],[69,23],[67,24],[62,25],[57,26],[54,27],[50,29],[48,30],[50,26],[52,25],[54,24],[56,26],[58,23],[60,22],[58,19],[54,17],[50,15],[45,13],[43,12],[40,16],[38,22],[35,28],[35,34],[32,36],[30,36],[26,36],[23,37],[20,43],[17,44],[16,40],[12,42],[8,44],[3,42],[-1,37]],
    [[-8,50],[-5,58],[-2,59],[1,52]], [[-11,51],[-9,55],[-6,55],[-6,51]],
    [[-25,64],[-17,67],[-13,65],[-18,63]], [[43,-12],[51,-13],[47,-26],[43,-23]],
    [[130,31],[129,33],[131,34],[132,33],[131,31]],[[132,34],[134,35],[136,35],[137,37],[139,38],[140,41],[141,41],[142,39],[141,36],[140,35],[138,35],[136,34],[135,33],[134,34]],
    [[140,42],[141,44],[142,45],[145,43],[143,42],[142,43],[141,42]], [[142,46],[141,52],[143,54],[144,49],[143,47]],
    [[120,23],[122,25],[121,22]], [[109,18],[108,19],[110,20],[111,19],[110,18]], [[80,10],[81,8],[81,6],[80,6],[79,8]],
    [[95,6],[98,5],[101,2],[104,0],[105,-3],[106,-6],[103,-5],[100,-2],[98,1]],[[105,-6],[110,-6],[114,-7],[116,-9],[111,-8],[107,-7]],
    [[108,2],[111,2],[114,4],[116,7],[119,6],[118,3],[118,1],[116,-4],[114,-3],[111,-3],[110,-2]],
    [[119,-5],[119,0],[121,1],[125,2],[124,1],[121,0],[121,-2],[123,-1],[122,-3],[123,-5],[121,-4],[120,-3],[120,-5]],
    [[117,-8],[120,-8],[120,-9],[117,-9]], [[123,-10],[127,-8],[127,-9],[124,-10]],
    [[120,18],[122,19],[123,16],[121,14],[124,13],[123,12],[120,14]],[[124,10],[126,9],[126,6],[124,7],[122,8]],[[121,11],[123,12],[123,10],[122,9]],
    [[130,-1],[133,0],[134,-2],[137,-2],[141,-2],[145,-4],[148,-6],[151,-9],[150,-10],[146,-8],[143,-8],[141,-9],[139,-8],[137,-5],[134,-4]],
    [[113,-22],[115,-21],[119,-20],[122,-18],[124,-14],[127,-14],[129,-15],[130,-12],[133,-12],[136,-12],[136,-15],[138,-17],[141,-17],[142,-11],[144,-14],[146,-18],[149,-20],[151,-24],[153,-27],[153,-30],[151,-34],[149,-37],[146,-38],[143,-39],[141,-38],[138,-35],[137,-33],[135,-35],[133,-32],[129,-32],[125,-33],[122,-34],[117,-35],[115,-34],[115,-30],[113,-26]],
    [[145,-41],[149,-41],[147,-44],[144,-44]], [[166,-46],[174,-39],[177,-36],[175,-43],[169,-47]]
  ];

  // 每一纬圈只求一次与海岸线的交点。两套点距分别供桌面和窄屏使用。
  const point = (lon,lat) => [Math.sin(lon*rad)*Math.cos(lat*rad), -Math.sin(lat*rad), Math.cos(lon*rad)*Math.cos(lat*rad)];
  function continent(step) {
    const dots = [];
    for (let row = 0, lat = -57; lat < 84; lat += step, row++) {
      const gap = step / Math.cos(lat*rad);
      for (const polygon of outlines) {
        const cross = [];
        for (let i = 0, j = polygon.length-1; i < polygon.length; j = i++) {
          const [a,b] = polygon[i], [c,d] = polygon[j];
          if ((b > lat) !== (d > lat)) cross.push(a+(c-a)*(lat-b)/(d-b));
        }
        cross.sort((a,b) => a-b);
        for (let i = 0; i+1 < cross.length; i += 2) {
          const start = cross[i], end = cross[i+1];
          const shift = (row%2)*.5;
          const first = (Math.ceil(start/gap-shift)+shift)*gap;
          for (let lon = first; lon < end; lon += gap) dots.push(point(lon,lat));
        }
      }
    }
    return dots;
  }
  const coast = outlines.map(polygon => {
    const path = [];
    polygon.forEach(([x,y],i) => {
      const [a,b] = polygon[(i+1)%polygon.length];
      const length = Math.ceil(Math.hypot(a-x,b-y)/2);
      for (let n = 0; n < length; n++) path.push(point(x+(a-x)*n/length,y+(b-y)*n/length));
    });
    return [...path,path[0]];
  });
  const grid = [];
  for (let lat = -75; lat <= 75; lat += 15) grid.push(Array.from({length:91},(_,i) => point(i*4,lat)));
  for (let lon = 0; lon < 360; lon += 15) grid.push(Array.from({length:46},(_,i) => point(lon,i*4-90)));
  // 空间弧线随球体旋转。做球面插值，弧顶高度随两端夹角变化。
  const nodes = [[116,40],[106,-6],[139,36],[55,25],[121,31],[151,-34],[2,48],[77,29],[100,14],
                 [-74,41],[-122,38],[-47,-23],[31,-26],[-99,19],[-77,-12]].map(p => point(...p));
  const arcs = [[0,3],[1,5],[2,1],[4,8],[3,1],[0,2],[6,7],[5,2],[6,9],[10,9],[9,11],[12,6],[3,12],[13,14],[10,13]].map(([a,b]) => {
    const A = nodes[a], B = nodes[b], angle = Math.acos(A[0]*B[0]+A[1]*B[1]+A[2]*B[2]);
    return Array.from({length:49},(_,i) => {
      const t = i/48, scale = (1+Math.sin(t*pi)*Math.min(.36,angle*.29))/Math.sin(angle);
      return A.map((v,j) => (v*Math.sin((1-t)*angle)+B[j]*Math.sin(t*angle))*scale);
    });
  });
  return {fine:continent(1.36), coarse:continent(2.04), coast, grid, nodes, arcs};
}

function circle(ctx,x,y,r,color) {
  ctx.beginPath(); ctx.arc(x,y,r,0,turn); ctx.fillStyle=color; ctx.fill();
}
function stroke(ctx,color,width) {
  ctx.strokeStyle=color; ctx.lineWidth=width; ctx.stroke();
}
function arc(ctx,r,start,end,color,width=1) {
  ctx.beginPath(); ctx.arc(0,0,r,start*rad,end*rad); stroke(ctx,color,width);
}
function line(ctx,x,y,a,b,color,width=1) {
  ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(a,b); stroke(ctx,color,width);
}
function glow(ctx,x,y,r,color,alpha) {
  const fill=ctx.createRadialGradient(x,y,0,x,y,r);
  fill.addColorStop(0,color(alpha)); fill.addColorStop(.28,color(alpha*.48)); fill.addColorStop(1,color(0));
  circle(ctx,x,y,r,fill);
}
function halo(ctx,r,stops) {
  const fill=ctx.createRadialGradient(0,0,0,0,0,r);
  for (const [pos,color] of stops) fill.addColorStop(pos,color);
  circle(ctx,0,0,r,fill);
}
function palette(dark) {
  const tint = values => a => 'rgba('+values+','+a+')';
  return {
    dark, white:tint('255,255,255'), ice:tint(dark?'123,245,255':'166,255,255'),
    blue:tint(dark?'117,196,255':'33,103,211'), aqua:tint(dark?'43,222,255':'0,166,218'),
    strong:tint(dark?'113,241,255':'12,91,215'), gold:tint(dark?'255,197,84':'232,144,37'),
    flare:tint(dark?'25,158,255':'32,135,255'), ink:tint(dark?'2,11,56':'10,49,152')
  };
}

// 同一条轨迹分前后两段绘制，背面的部分由实心球体自然遮挡。
function orbit(ctx,ring,color,width,front) {
  const [a,b,angle] = ring;
  ctx.beginPath(); ctx.ellipse(0,0,a,b,angle,front?0:pi,front?pi:turn); stroke(ctx,color,width);
}
function dial(ctx,r,w,h,p,rings) {
  const {dark,blue,strong,aqua,gold,white,ice,flare,ink}=p;
  const small = r<75, scale = Math.max(.68,Math.min(1.2,r/118));
  glow(ctx,0,0,r*1.64,flare,dark?.55:.32);
  halo(ctx,r*1.3,[[0,flare(0)],[.72,flare(.20)],[.78,aqua(dark?.32:.2)],[.9,flare(.07)],[1,flare(0)]]);
  // 分段象限、长短分度和轨道标记在尺寸或主题改变时重绘。
  arc(ctx,r*1.055,0,360,blue(.42),.75);
  arc(ctx,r*1.088,0,360,white(.62),1);
  arc(ctx,r*1.15,0,360,blue(.28),.7);
  for (const [a,b] of [[-71,-30],[-26,4],[20,70],[75,89],[102,144],[151,176],[195,248],[251,268]]) {
    arc(ctx,r*1.174,a,b,blue(.18),4*scale);
    arc(ctx,r*1.191,a,b,blue(.52),.7);
    arc(ctx,r*1.174,a,a+(b-a)*.28,(a===20||a===195?aqua:strong)(.75),2.4*scale);
  }
  const ticks = small?96:240;
  for (let level=0;level<3;level++) {
    ctx.beginPath();
    for(let i=0;i<ticks;i++) {
      const mark = i%(ticks/12)===0?2:i%(ticks/48)===0?1:0;
      if (mark!==level) continue;
      const a = turn*i/ticks, x=Math.cos(a), y=Math.sin(a);
      const inner = 1.10*r, outer = inner + (level===2?8:level?5:2.6)*scale;
      ctx.moveTo(inner*x,inner*y); ctx.lineTo(outer*x,outer*y);
    }
    stroke(ctx,blue(level===2?.88:level?.66:.47),level===2?1.3:.8);
  }
  for(let i=0;i<8;i++) {
    ctx.save(); ctx.rotate(i*pi/4);
    const a = 1.199*r;
    ctx.beginPath(); ctx.moveTo(a,0); ctx.lineTo(a+4.5*scale,-2.4*scale);
    ctx.lineTo(a+4.5*scale,2.4*scale); ctx.closePath();
    ctx.fillStyle = i===7?gold(.96):strong(.82); ctx.fill(); ctx.restore();
  }
  if (!small) {
    for (const [a,b] of [[-45,28],[134,210],[38,60],[218,240]]) {
      arc(ctx,r*1.272,a,b,blue(.33),.75);
      ctx.setLineDash([1.3,4]); arc(ctx,r*1.31,a,b,blue(.64),1.55); ctx.setLineDash([]);
      arc(ctx,r*1.277,a,a+8,strong(.74),1.9);
    }
    // 边缘光学基准线随宽度伸缩，避免侵入标题区。
    const span = Math.min(w*.40,r*2.24);
    for (const side of [-1,1]) {
      ctx.save(); ctx.scale(side,1);
      line(ctx,1.27*r,0,span,0,blue(.35),.75);
      for (let j=0;j<3;j++) line(ctx,span-5*j,-3,span-5*j,3,blue(.7-j*.18),1);
      for(const sign of [-1,1]) {
        ctx.save(); ctx.scale(1,sign);
        const inner=1.08*r, outer=Math.min(span-4,1.55*r), y=.76*r;
        if(outer>inner+12) {
          ctx.beginPath(); ctx.moveTo(inner,y); ctx.lineTo(inner+12,y+12); ctx.lineTo(outer,y+12);
          stroke(ctx,blue(.44),.75); circle(ctx,inner,y,1.8,blue(.85));
          for(let j=0;j<5;j++) {
            ctx.fillStyle=blue(.68-.11*j);
            ctx.fillRect(outer-4*j,y+7,1.8,2.2);
          }
        }
        ctx.restore();
      }
      ctx.restore();
    }
    for (let i=0; i<76; i++) {
      const a=i*2.39996, spread=1.28+(i%11)*.115;
      const x=Math.cos(a)*r*spread, y=Math.sin(a)*r*spread;
      if(Math.abs(y)>h*.45 || Math.abs(x)>w*.4) continue;
      if(i%6===0) {
        line(ctx,x-2.2,y,x+2.2,y,blue(.53),.8); line(ctx,x,y-2.2,x,y+2.2,blue(.53),.8);
      } else circle(ctx,x,y,.85,i%3?blue(.54):white(.9));
    }
  }
  rings.forEach((ring,i)=>{
    if(i===1) ctx.setLineDash([2.4,4]);
    orbit(ctx,ring,blue(i===0?.55:.38),i===0?1:.78,false); ctx.setLineDash([]);
  });
  // 海洋与薄大气的底层。照明位置固定在左上方。
  const sea=ctx.createRadialGradient(-.47*r,-.54*r,.03*r,-.04*r,-.06*r,r*1.08);
  const colors=dark?['#117ebc','#13569f','#0c397f','#061f59','#004688']:['#51bbff','#2679ef','#144cd4','#0a338e','#156cce'];
  [0,.33,.62,.91,1].forEach((at,i)=>sea.addColorStop(at,colors[i]));
  circle(ctx,0,0,r,sea);
  halo(ctx,r,[[0,ink(0)],[.72,ink(0)],[.94,aqua(.18)],[1,ice(.58)]]);
}

function beacon(ctx,x,y,size,tone,white) {
  glow(ctx,x,y,size*4,tone,.70);
  circle(ctx,x,y,size*1.28,tone(.92)); circle(ctx,x,y,size*.69,white(1));
}
function pulse(ctx,ring,t,shade,light,scale) {
  const [a,b,angle]=ring;
  ctx.save(); ctx.rotate(angle);
  const x=a*Math.cos(t),y=b*Math.sin(t);
  for(let j=0;j<9;j++) {
    const end = t-.04*j;
    ctx.beginPath(); ctx.ellipse(0,0,a,b,0,end-.041,end);
    stroke(ctx,shade(.8-j*.085),scale*(2.4-j*.17));
  }
  beacon(ctx,x,y,2.35*scale,shade,light); ctx.restore();
}

window.createGlobe = function (canvas) {
  const ctx=canvas.getContext('2d');
  if(!ctx) return () => {};
  if(!geometry) geometry=buildGeometry();
  const {fine,coarse,grid,coast,nodes,arcs}=geometry;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const back=document.createElement('canvas'), base=back.getContext('2d');
  const surface=document.createElement('canvas'), map=surface.getContext('2d');
  if(!base || !map) return () => {};
  let mapAngle=Infinity;
  let w=0,h=0,r=0,cx=0,cy=0,ratio=0,scale=1,p,rings;
  let visible=true,destroyed=false,frame=0,last=0,time=0,offset=0,pointer=null;
  const tilt=-.23, cs=Math.cos(tilt),sn=Math.sin(tilt), pitch=.31, cp=Math.cos(pitch),sp=Math.sin(pitch);

  // 转动不足约三分之一像素时，复用上次绘制的点阵和经纬线。
  function drawSurface(ctx,project) {
    const {white,ice,dark,strong}=p;
    const dots=r<88?coarse:fine;
    function trace(paths,color,weight) {
      ctx.beginPath();
      for(const path of paths) {
        let fresh=true;
        for(const a of path) {
          const [x,y,z]=project(a);
          if(z<0) { fresh=true; continue; }
          if(fresh) ctx.moveTo(x,y); else ctx.lineTo(x,y);
          fresh=false;
        }
      }
      stroke(ctx,color,weight);
    }
    ctx.clearRect(0,0,w,h);
    ctx.save(); ctx.translate(cx,cy);
    trace(grid,ice(dark?.29:.34),.65);
    trace(coast,ice(.70),.82*scale);
    // 按深度批量绘制点阵。背面剔除，近地平线点径衰减。
    const layers = [new Path2D(),new Path2D(),new Path2D(),new Path2D()];
    const size = Math.max(.53,r*(dots===coarse?.0113:.00795));
    for(const point of dots) {
      const [x,y,z]=project(point);
      if(z<=.02) continue;
      const dot=layers[Math.min(3,Math.floor(z*4))], radius=size*(.37+.66*z);
      dot.moveTo(x+radius,y); dot.arc(x,y,radius,0,turn);
    }
    layers.forEach((layer,i)=>{
      ctx.fillStyle = i<2?ice(.46+.21*i):white((dark?.58:.69)+.09*i); ctx.fill(layer);
    });
    // 柔和的球面反光和轮廓辉光。
    halo(ctx,r,[[0,ice(0)],[.79,ice(0)],[.96,ice(.17)],[.99,white(.48)],[1,white(.73)]]);
    arc(ctx,r,0,360,ice(.92),1.5*scale);
    arc(ctx,r+1,173,298,white(.95),1.8*scale);
    arc(ctx,r+2.3,5,124,strong(.67),.8*scale);
    ctx.restore();
  }
  function draw() {
    if(destroyed || !r || !visible || document.hidden) return;
    const {white,ice,blue,aqua,strong,gold,flare,ink}=p;
    const lon=-108*rad+offset+Math.sin(time*.11)*.23, c=Math.cos(lon),s=Math.sin(lon);
    function project([x,y,z]) {
      const d=-x*s+z*c, v=y*cp+d*sp, u=x*c+z*s;
      return [(u*cs-v*sn)*r,(u*sn+v*cs)*r,d*cp-y*sp];
    }
    if(Math.abs(lon-mapAngle)*r>=.33) {
      drawSurface(map,project);
      mapAngle=lon;
    }
    ctx.clearRect(0,0,w,h); ctx.drawImage(back,0,0,w,h); ctx.drawImage(surface,0,0,w,h);
    ctx.save(); ctx.translate(cx,cy);
    const at=(i)=>time*(.12+i*.023)+[.38,3.55,4.83][i];
    // 球背的光点和尾迹只在球体轮廓以外可见。
    ctx.save(); ctx.beginPath(); ctx.rect(-cx,-cy,w,h); ctx.moveTo(r,0); ctx.arc(0,0,r,0,turn);
    ctx.clip('evenodd');
    rings.forEach((ring,i)=>{
      const t=at(i)%turn;
      if(t>=pi) pulse(ctx,ring,t,i===1?gold:strong,white,scale);
    });
    ctx.restore();
    // 抛物线投影高于地平线时，允许露出球背一侧的弧顶。
    for (let i=0;i<arcs.length;i++) {
      const path=arcs[i], light=i===1||i===8?gold:ice;
      const position=((time*.15+i*.381+.23)%1)*(path.length-1);
      const segment=Math.floor(position), fraction=position-segment;
      let fresh=true, dot=null;
      ctx.beginPath();
      for(let j=0;j<path.length;j++) {
        const [x,y,z]=project(path[j]);
        if(z<0&&x*x+y*y<r*r) { fresh=true; continue; }
        if(fresh) ctx.moveTo(x,y); else ctx.lineTo(x,y);
        fresh=false;
        if(j===segment) {
          const [nx,ny]=project(path[j+1]);
          dot=[x+(nx-x)*fraction,y+(ny-y)*fraction];
        }
      }
      stroke(ctx,ink(.28),2.35*scale); stroke(ctx,light(.91),1.06*scale);
      if(dot) beacon(ctx,...dot,1.42*scale,light,white);
    }
    nodes.forEach((node,i)=>{
      const [x,y,z]=project(node);
      if(z<.13) return;
      const accent=i===1||i===9, tone=accent?gold:ice, size=(accent?3.4:2.25)*scale;
      glow(ctx,x,y,size*4,flare,.77);
      circle(ctx,x,y,size+1.1,ink(.66));
      circle(ctx,x,y,size,tone(1)); circle(ctx,x,y,size*.53,white(1));
      if(accent||i===0||i===10) {
        ctx.beginPath(); ctx.arc(x,y,(6+2*Math.sin(time*1.65+i))*scale,0,turn); stroke(ctx,tone(.85),.96);
      }
    });
    rings.forEach((ring,i)=>{
      const gradient=ctx.createLinearGradient(-ring[0],0,ring[0],0);
      gradient.addColorStop(0,blue(.55)); gradient.addColorStop(.27,ice(.65)); gradient.addColorStop(.74,white(.75)); gradient.addColorStop(1,aqua(.72));
      if(i===1) ctx.setLineDash([2.3,4.4]);
      orbit(ctx,ring,gradient,i===0?1.25:.82,true); ctx.setLineDash([]);
      const t=at(i)%turn;
      if(t<pi) pulse(ctx,ring,t,i===1?gold:aqua,white,scale);
    });
    // 分度环沿慢速相位行进，减弱动态效果时固定。
    for(const [angle,color] of [[-1.06,ice],[2.2,blue]]) {
      const a=angle+time*.078;
      ctx.save(); ctx.rotate(a); arc(ctx,1.086*r,-19,0,color(.85),1.55*scale);
      beacon(ctx,r*1.086,0,1.9*scale,strong,white); ctx.restore();
    }
    ctx.restore();
  }
  function cache() {
    if(!r||destroyed) return;
    p=palette(document.documentElement.dataset.theme==='dark');
    mapAngle=Infinity;
    base.setTransform(ratio,0,0,ratio,0,0); base.clearRect(0,0,w,h);
    base.save(); base.translate(cx,cy); dial(base,r,w,h,p,rings); base.restore();
    draw();
  }
  function resize() {
    if(destroyed) return;
    const pixel=Math.min(window.devicePixelRatio||1,2);
    if(w===canvas.clientWidth && h===canvas.clientHeight && ratio===pixel) return;
    w=canvas.clientWidth; h=canvas.clientHeight; ratio=pixel;
    canvas.width=back.width=surface.width=Math.round(w*ratio);
    canvas.height=back.height=surface.height=Math.round(h*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    map.setTransform(ratio,0,0,ratio,0,0);
    r=Math.min(w*.277,h*.38); cx=w*(w<290?.51:.532); cy=h*.5;
    if(!r) return;
    scale=Math.min(1.35,Math.max(.61,r/118));
    const wide=Math.min(2.35,w*.436/r);
    rings=[[r*wide,r*.57,-.27],[r*wide*.935,r*.49,.32],[r*wide*.835,r*.72,-.44]];
    if(r<75) rings.length=2;
    cache();
  }
  function tick(now) {
    frame=0;
    if(destroyed || document.hidden || !visible || motion.matches) return;
    if(!last || now-last>=40) {
      if(last && !pointer) time+=Math.min(.1,(now-last)/1000);
      last=now; draw();
    }
    frame=requestAnimationFrame(tick);
  }
  function resume() {
    cancelAnimationFrame(frame); last=0;
    if(destroyed || document.hidden || !visible) return;
    if(motion.matches) draw(); else frame=requestAnimationFrame(tick);
  }
  function start(e) {
    if(pointer || e.button!==0) return;
    pointer={id:e.pointerId,x:e.clientX}; canvas.setPointerCapture(e.pointerId);
  }
  function drag(e) {
    if(!pointer || pointer.id!==e.pointerId || !r) return;
    offset+=(e.clientX-pointer.x)*1.16/r; pointer.x=e.clientX; draw();
  }
  function end(e) { if(pointer && e.pointerId===pointer.id) pointer=null; }
  const events={pointerdown:start,pointermove:drag,pointerup:end,pointercancel:end,lostpointercapture:end};
  for(const [name,fn] of Object.entries(events)) canvas.addEventListener(name,fn);
  const observer=new ResizeObserver(resize); observer.observe(canvas);
  const viewport=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;resume();}); viewport.observe(canvas);
  document.addEventListener('visibilitychange',resume); document.addEventListener('themechange',cache);
  window.addEventListener('resize',resize); motion.addEventListener('change',resume); resize();
  return () => {
    destroyed=true; cancelAnimationFrame(frame); observer.disconnect(); viewport.disconnect();
    if(pointer && canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
    for(const [name,fn] of Object.entries(events)) canvas.removeEventListener(name,fn);
    document.removeEventListener('visibilitychange',resume); document.removeEventListener('themechange',cache);
    window.removeEventListener('resize',resize); motion.removeEventListener('change',resume);
    back.width=back.height=surface.width=surface.height=0;
  };
};
})();
