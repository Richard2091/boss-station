/* 静态层在换肤或变更尺寸时重建。只有少量光点需要间歇更新。 */
'use strict';
(() => {
  const tau = Math.PI * 2;
  function rng(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function wash(ctx, x, y, rx, ry, inner, outer = 'rgba(0,0,0,0)') {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function drawLattice(ctx, w, h, dark) {
    const step = 22;
    const cx = w * 0.5, cy = h * 0.22;
    const maxR = Math.hypot(w * 0.72, h * 0.88);
    const dots = new Path2D();
    const crosses = new Path2D();
    const startX = (cx % step) - step;
    for (let y = step * 0.5, row = 0; y < h; y += step, row++) {
      for (let x = startX, col = 0; x < w + step; x += step, col++) {
        const d = Math.hypot(x - cx, (y - cy) * 1.1) / maxR;
        if (d > 1) continue;
        if (!document.documentElement.dataset.view && row % 4 === 0 && col % 4 === 0 && d < 0.78) {
          crosses.moveTo(x - 3.5, y); crosses.lineTo(x + 3.5, y);
          crosses.moveTo(x, y - 3.5); crosses.lineTo(x, y + 3.5);
        } else {
          dots.rect(x - 0.5, y - 0.5, 1, 1);
        }
      }
    }
    ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.10)' : 'rgba(29, 78, 216, 0.06)';
    ctx.fill(dots);
    ctx.strokeStyle = dark ? 'rgba(34, 211, 238, 0.16)' : 'rgba(29, 78, 216, 0.09)';
    ctx.lineWidth = 0.8;
    ctx.stroke(crosses);

  }

  function network(ctx, w, h, dark) {
    const rand = rng(7928);
    const count = Math.min(245, Math.round(w * h / 6900));
    const reach = Math.min(146, Math.max(72, w * .09));
    const points = Array.from({length:count}, () => [rand()*w, rand()*h]);
    ctx.save();
    ctx.lineWidth=.75;
    ctx.strokeStyle = dark ? '#2fbcd7' : '#2180a8';
    ctx.fillStyle = dark ? '#6cecff' : '#2681a4';
    for (let i=0; i<count; i++) {
      const [x, y]=points[i];
      const weight = (dark ? 1 : .62) * (Math.abs(.5 - x/w)<.2 || y/h<.30 || y/h>.75 ? 1 : .55);
      for (let j=i+1; j<count; j++) {
        const [a,b]=points[j], d=Math.hypot(a-x,b-y);
        if(d>reach) continue;
        ctx.globalAlpha=weight * .26 * (1-d/reach);
        ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(a,b); ctx.stroke();
      }
      ctx.globalAlpha=weight * (.11 + rand()*.26);
      ctx.beginPath(); ctx.arc(x,y,.48+rand()*.91,0,tau); ctx.fill();
    }
    ctx.restore();
  }

  function drawStarfield(ctx, w, h) {
    const rand = rng(42017);
    const count = Math.min(72, Math.max(24, Math.round((w * h) / 22000)));
    ctx.save();
    for (let i = 0; i < count; i++) {
      const x = rand() * w;
      const y = rand() * h * 0.76;
      const r = 0.45 + rand() * 0.95;
      const a = 0.12 + rand() * 0.28;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, tau);
      ctx.fillStyle = i % 9 === 0 ? `rgba(186, 230, 253, ${a + 0.1})` : `rgba(226, 232, 240, ${a})`;
      ctx.fill();
    }
    ctx.restore();
  }

  window.mountAtmosphere = function (canvas) {
    const ctx = canvas?.getContext('2d');
    if (!ctx) return () => {};
    const still = document.createElement('canvas');
    const base = still.getContext('2d');
    if (!base) return () => {};
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0, height = 0, scale = 0, dark = null, view = null, motes = [];
    let timer = 0, resizeFrame = 0, elapsed = 0, visible = true, disposed = false;

    const active = () => !disposed && visible && !document.hidden && width > 0 && height > 0;

    function buildMotes(w, h) {
      const rand = rng(90421);
      const count = Math.min(24, Math.max(10, Math.round((w * h) / 76000)));
      const list = [];
      for (let i = 0; i < count; i++) {
        list.push({
          x: rand() * w,
          y: rand() * h,
          r: 1.0 + rand() * 1.15,
          phase: rand() * tau,
          speed: 0.4 + rand() * 0.5,
          amber: i % 11 === 0
        });
      }
      return list;
    }

    function paint() {
      timer = 0;
      if (!active()) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(still, 0, 0);
      if (dark) {
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        for (const m of motes) {
          const alpha = 0.06 + 0.12 * (0.5 + 0.5 * Math.sin(m.phase + elapsed * m.speed));
          const color = m.amber ? `rgba(245, 158, 11, ${alpha})` : `rgba(34, 211, 238, ${alpha})`;
          const glowR = m.r * 4.2;
          const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, glowR);
          g.addColorStop(0, color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(m.x - glowR, m.y - glowR, glowR * 2, glowR * 2);
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.r * 0.48, 0, tau);
          ctx.fillStyle = m.amber ? `rgba(253, 224, 71, ${alpha * 1.8})` : `rgba(186, 230, 253, ${alpha * 1.9})`;
          ctx.fill();
        }
        if (!motion.matches && !document.documentElement.hasAttribute('data-frozen')) {
          elapsed += 0.14;
          timer = setTimeout(paint, 140);
        }
      }
    }

    function refresh() {
      clearTimeout(timer);
      timer = 0;
      if (disposed || !visible || document.hidden) return;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const look = document.documentElement.dataset.view;
      const night = document.documentElement.dataset.theme === 'dark';
      const ratio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(2600000 / Math.max(1, w * h)));
      if (width !== w || height !== h || scale !== ratio || dark !== night || look !== view) {
        view = look;
        width = w; height = h; scale = ratio; dark = night;
        canvas.width = still.width = Math.round(w * scale);
        canvas.height = still.height = Math.round(h * scale);
        if (!w || !h) return;
        base.setTransform(scale, 0, 0, scale, 0, 0);
        if (dark) {
          const bg = base.createLinearGradient(0, 0, 0, h);
          bg.addColorStop(0, view==='holo'?'#031824':'#061426');
          bg.addColorStop(0.55, view==='holo'?'#010c15':'#04101d');
          bg.addColorStop(1, '#010b14');
          base.fillStyle = bg;
          base.fillRect(0, 0, w, h);
          wash(base, w * 0.5, h * 0.49, w * 0.39, h * 0.56, 'rgba(11, 163, 196, 0.15)');
          wash(base, w * 0.5, -h * 0.05, w * 0.54, h * 0.40, 'rgba(34, 211, 238, 0.085)');
          wash(base, w * 0.86, h * 0.24, w * 0.30, h * 0.34, 'rgba(29, 78, 216, 0.06)');
          wash(base, w * 0.14, h * 0.24, w * 0.30, h * 0.34, 'rgba(29, 78, 216, 0.06)');
          if(view!=='panel') drawStarfield(base, w, h);
        } else {
          const bg = base.createLinearGradient(0, 0, w * 0.4, h);
          bg.addColorStop(0, '#F2F6FC');
          bg.addColorStop(0.52, '#EBF1F8');
          bg.addColorStop(1, '#E8F0FA');
          base.fillStyle = bg;
          base.fillRect(0, 0, w, h);
          wash(base, w * 0.5, h * 0.48, w * 0.48, h * 0.42, 'rgba(2, 132, 199, 0.08)');
          wash(base, w * 0.52, -h * 0.06, w * 0.56, h * 0.44, 'rgba(29, 78, 216, 0.065)');
        }
        if(view==='holo') network(base, w, h, dark);
        else drawLattice(base, w, h, dark);
        motes = buildMotes(w, h);
      }
      paint();
    }

    function resize() {
      if (!resizeFrame && !disposed) {
        resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; refresh(); });
      }
    }
    const observer = new ResizeObserver(resize);
    const viewport = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting;
      refresh();
    });
    observer.observe(canvas);
    viewport.observe(canvas);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', refresh);
    document.addEventListener('themechange', refresh);
    document.addEventListener('viewchange', refresh);
    document.addEventListener('motionchange', refresh);
    motion.addEventListener('change', refresh);
    refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
      cancelAnimationFrame(resizeFrame);
      observer.disconnect();
      viewport.disconnect();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', refresh);
      document.removeEventListener('themechange', refresh);
      document.removeEventListener('viewchange', refresh);
      document.removeEventListener('motionchange', refresh);
      motion.removeEventListener('change', refresh);
      still.width = still.height = 0;
      motes = [];
    };
  };
})();
