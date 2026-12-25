/* 经营总览的装饰性地球。陆地轮廓仅作示意，卫星轨道没有业务含义。 */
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
    [[-10,36],[-9,44],[-1,44],[-5,49],[3,51],[8,56],[5,60],[13,69],[28,71],[33,68],[27,60],[38,65],[51,69],[60,68],[72,73],[78,69],[99,77],[122,73],[145,72],[162,69],[179,67],[175,59],[163,61],[156,51],[151,47],[151,57],[139,54],[137,47],[130,42],[128,35],[124,38],[120,33],[122,30],[118,24],[110,20],[106,20],[109,12],[105,8],[101,14],[103,2],[99,6],[97,15],[94,20],[90,22],[85,19],[78,7],[74,12],[71,21],[65,25],[57,26],[54,27],[57,22],[50,16],[43,12],[35,29],[30,34],[23,37],[20,43],[17,44],[16,40],[12,42],[8,44],[3,42],[-1,37]],
    [[-8,50],[-5,58],[-2,59],[1,52]], [[-11,51],[-9,55],[-6,55],[-6,51]],
    [[-25,64],[-17,67],[-13,65],[-18,63]], [[43,-12],[51,-13],[47,-26],[43,-23]],
    [[130,31],[136,34],[140,40],[141,44],[145,44],[142,36],[136,32]],[[120,22],[122,25],[121,21]],
    [[95,6],[100,4],[106,-6],[102,-6],[96,0]],[[105,-5],[114,-7],[116,-9],[107,-8]],
    [[108,2],[117,7],[119,1],[116,-5],[110,-3]], [[119,0],[125,2],[123,-5],[119,-5]],
    [[120,18],[123,18],[126,8],[124,6],[121,11]],[[131,-2],[140,-2],[152,-7],[150,-11],[141,-8],[135,-5]],
    [[112,-23],[118,-19],[128,-14],[136,-12],[139,-17],[144,-11],[153,-25],[150,-35],[140,-39],[131,-32],[123,-34],[114,-35]],
    [[145,-41],[149,-41],[147,-44],[144,-44]], [[166,-46],[174,-39],[177,-36],[175,-43],[169,-47]]
  ];
  function land(x, y) {
    return outlines.some(poly => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [a,b] = poly[i], [c,d] = poly[j];
        if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) inside = !inside;
      }
      return inside;
    });
  }
  const point = (lon,lat) => [Math.sin(lon*rad)*Math.cos(lat*rad), -Math.sin(lat*rad), Math.cos(lon*rad)*Math.cos(lat*rad)];
  const dots = [];
  for (let lat = -65; lat < 85; lat += 1.6) {
    const step = 1.65 / Math.cos(lat * rad);
    for (let lon = -180; lon < 180; lon += step) if (land(lon,lat)) dots.push(point(lon,lat));
  }
  const paths = [];
  for (let lat = -75; lat <= 75; lat += 15) paths.push(Array.from({length: 91}, (_,i) => point(i*4,lat)));
  for (let lon = 0; lon < 360; lon += 15) paths.push(Array.from({length: 46}, (_,i) => point(lon,i*4-90)));
  // 航线使用球面上的连线和按距离抬升的弧顶。
  const cities = [[116,40],[106,-6],[139,36],[55,25],[104,1],[121,31],[151,-34],[2,48],[77,29],[115,-8],[72,19],[100,14]].map(p => point(...p));
  const arcs = [[0,1],[1,6],[2,5],[0,3],[4,8],[2,4],[5,9],[3,7],[11,10]].map(([a,b]) =>
    Array.from({length: 49}, (_,i) => {
      const t = i / 48, v = cities[a].map((x,j) => x*(1-t)+cities[b][j]*t);
      const scale = (1 + .21 * Math.sin(t*pi)) / Math.hypot(...v);
      return v.map(x => x * scale);
    }));
  return {dots, paths, cities, arcs};
}
window.createGlobe = function (canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (!geometry) geometry = buildGeometry();
  const {dots, paths, cities, arcs} = geometry;
  let width = 0, height = 0, rot = -107*rad, phase = 0, last = 0, frame = 0, pointer = null;
  let visible = true, destroyed = false;
  const slant = -.27, cs = Math.cos(slant), sn = Math.sin(slant);
  function draw() {
    if (!width || !height) return;
    const dark = document.documentElement.dataset.theme === 'dark';
    const blue = dark ? '71,175,255' : '39,108,236';
    const cyan = dark ? '#7effff' : '#00aedf';
    const tone = a => 'rgba('+blue+','+a+')';
    const r = Math.min(width*.28, height*.405);
    const c = Math.cos(rot), s = Math.sin(rot);
    function project([x,y,z]) {
      const d = -x*s + z*c, v = y*.954 + d*.3, u = x*c + z*s;
      return [(u*cs - v*sn)*r,(u*sn + v*cs)*r,d*.954 - y*.3];
    }
    const disk = (x,y,r,fill) => { ctx.beginPath(); ctx.arc(x,y,r,0,turn); ctx.fillStyle = fill; ctx.fill(); };
    const orbit = (a,b,angle,color,line=.8) => {
      ctx.beginPath(); ctx.ellipse(0,0,a,b,angle,0,turn); ctx.strokeStyle = color; ctx.lineWidth = line; ctx.stroke();
    };
    const trace = (path,color,line) => {
      ctx.beginPath(); let pending = true;
      for (const p of path) {
        const [x,y,z] = project(p);
        if (z < -.035) { pending = true; continue; }
        if (pending) ctx.moveTo(x,y); else ctx.lineTo(x,y);
        pending = false;
      }
      ctx.lineWidth = line; ctx.strokeStyle = color; ctx.stroke();
    };
    ctx.clearRect(0,0,width,height);
    ctx.save(); ctx.translate(width*.532,height*.52);
    let glow = ctx.createRadialGradient(0,0,r*.76,0,0,r*1.62);
    glow.addColorStop(0,tone(.16)); glow.addColorStop(.56,tone(.06)); glow.addColorStop(1,tone(0));
    disk(0,0,r*1.62,glow);
    ctx.setLineDash([2,7]); orbit(r*1.18,r*1.18,0,tone(.39)); orbit(r*1.99,r*.7,-.27,tone(.42)); ctx.setLineDash([]);
    orbit(r*1.068,r*1.068,0,tone(.22)); orbit(r*2.42,r*.62,-.22,tone(.33)); orbit(r*1.8,r*.61,.29,tone(.27));
    for (let i=0; i<128; i++) {
      const a = i*turn/128, t=(i%8===0 ? 1.155 : 1.12)*r;
      ctx.beginPath(); ctx.moveTo(r*1.095*Math.sin(a), r*1.095*Math.cos(a)); ctx.lineTo(t*Math.sin(a), t*Math.cos(a));
      ctx.strokeStyle=tone(.42); ctx.lineWidth=.84; ctx.stroke();
    }
    const fill=ctx.createRadialGradient(-r*.4,-r*.36,0,0,0,r);
    fill.addColorStop(0,dark?'#194e8b':'#f9feff'); fill.addColorStop(.72,dark?'#103872':'#d2eeff');
    fill.addColorStop(.97,dark?'#165293':'#a9d6ff'); fill.addColorStop(1,dark?'#3095d1':'#e9fbff');
    disk(0,0,r,fill); orbit(r,r,0,tone(.55),1.2);
    for (const p of paths) trace(p,tone(dark?.38:.26),.58);
    const size = Math.max(.55, r/102);
    for (const [x,y,z] of dots) {
      const d = -x*s + z*c, v = y*.954 + d*.3, u = x*c + z*s, depth=d*.954-y*.3;
      if (depth < 0) continue;
      ctx.globalAlpha = .38+.57*depth;
      disk((u*cs-v*sn)*r,(u*sn+v*cs)*r,size*(.46+depth*.58),dark?'#6bd5ff':'#2671ef');
    }
    ctx.globalAlpha = 1;
    for (let i=0; i<arcs.length; i++) {
      const path = arcs[i]; trace(path, i%3 ? tone(.76) : cyan,1.12);
      const [x,y,z]=project(path[Math.floor(((phase*.16+i*.43)%1)*48)]);
      if (z>0) { disk(x,y,3.1,tone(.24)); disk(x,y,1.5,'#fff'); }
    }
    for (const p of cities) {
      const [x,y,z]=project(p);
      if (z<.1) continue;
      disk(x,y,6+1.5*Math.sin(phase*1.8+x),tone(.2)); disk(x,y,3.6,'#fff'); disk(x,y,2.4,dark?'#13cdff':'#1554e1');
    }
    for (const [a,b,k,o] of [[2.42,.62,-.22,.21],[1.8,.61,.29,3],[1.99,.7,-.27,4.8]]) {
      const angle = phase*.115+o, x=r*a*Math.cos(angle), y=r*b*Math.sin(angle);
      if (x*x+y*y<r*r && y<0) continue;
      ctx.save(); ctx.rotate(k); disk(x,y,7,tone(.13)); disk(x,y,3.5,'#fff'); disk(x,y,2.5,cyan); ctx.restore();
    }
    ctx.restore();
  }
  function tick(time) {
    frame = 0;
    if (document.hidden || !visible || motion.matches || destroyed) return;
    if (!last || time - last >= 40) {
      const dt = Math.min(.1,(time-last)/1000); last = time; phase += dt;
      if (pointer === null) rot = -107*rad + Math.sin(phase*.105)*.245 + offset;
      draw();
    }
    frame = requestAnimationFrame(tick);
  }
  let offset = 0;
  function resume() {
    cancelAnimationFrame(frame); last = 0;
    if (document.hidden || !visible || destroyed) return;
    if (motion.matches) draw(); else frame = requestAnimationFrame(tick);
  }
  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (width===canvas.clientWidth && height===canvas.clientHeight && canvas.width===Math.round(width*ratio)) return;
    width=canvas.clientWidth; height=canvas.clientHeight;
    canvas.width=Math.round(width*ratio); canvas.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0); draw();
  }
  canvas.onpointerdown = e => { pointer=e.clientX; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => {
    if (pointer === null) return;
    const diff=(e.clientX-pointer)*.009; pointer=e.clientX; offset+=diff; rot+=diff; draw();
  };
  canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = () => { pointer=null; };
  const observer = new ResizeObserver(resize); observer.observe(canvas);
  const viewport = new IntersectionObserver(entries => { visible = entries[0].isIntersecting; resume(); }); viewport.observe(canvas);
  document.addEventListener('visibilitychange',resume); document.addEventListener('themechange',draw);
  motion.addEventListener('change',resume); resize();
  return () => {
    destroyed=true; cancelAnimationFrame(frame); observer.disconnect(); viewport.disconnect();
    document.removeEventListener('visibilitychange',resume); document.removeEventListener('themechange',draw);
    motion.removeEventListener('change',resume);
  };
};
})();
