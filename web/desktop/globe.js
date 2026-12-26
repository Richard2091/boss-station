/* 离线全息地球。将陆地、城市图层烘焙为经纬纹理，按球体法线反查纹理。
 * 仅在画布尺寸变化时计算球面投影，拖动或自转时平移经度并插值。
 * 光路、节点和卫星使用相同的正交相机，以球面深度判断遮挡。
 */
'use strict';
(() => {
  const pi = Math.PI, tau = pi * 2, deg = pi / 180;
  const {cos, sin, min, max, sqrt} = Math;
  const clamp = n => min(1, max(0, n));
  const rgba = (rgb, a) => 'rgba(' + rgb + ',' + clamp(a) + ')';
  const atlasWidth = 2048, atlasHeight = atlasWidth / 2;
  let terrain, texture;

  function random(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  function layer(w, h, read = false) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas.getContext('2d', {willReadFrequently: read});
  }
  function disk(c, x, y, radius, color) {
    c.beginPath();
    c.arc(x, y, radius, 0, tau);
    c.fillStyle = color;
    c.fill();
  }
  function stroke(c, color, width) {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  }
  function arc(c, x, y, rx, ry, color, width, from = 0, to = tau, tilt = 0) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, tilt, from, to);
    stroke(c, color, width);
  }
  function line(c, x, y, u, v, color, width) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    stroke(c, color, width);
  }
  function wash(c, x, y, w, h, rgb, alpha) {
    c.save();
    c.translate(x, y);
    c.scale(w, h);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, rgba(rgb, alpha));
    g.addColorStop(0.32, rgba(rgb, alpha * 0.37));
    g.addColorStop(1, rgba(rgb, 0));
    c.fillStyle = g;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  function palette(mode, dark) {
    const holo = mode === 'holo', radar = mode === 'radar';
    return {
      mode, dark, holo, radar, business: mode === 'business',
      sea: dark ? holo ? [3, 25, 57] : [6, 31, 58] : [214, 237, 249],
      land: dark ? holo ? [9, 52, 98] : radar ? [7, 51, 94] : [13, 48, 74] : [132, 193, 224],
      tint: dark ? holo ? [50, 164, 255] : radar ? [32, 155, 255] : [42, 159, 196] : [8, 114, 179],
      ice: dark ? holo ? [135, 219, 255] : [102, 214, 255] : [10, 142, 185],
      glow: dark ? holo ? [18, 135, 255] : [0, 125, 253] : [38, 144, 222],
      light: dark ? [229, 255, 255] : [15, 74, 132],
      gold: dark ? [255, 184, 108] : [224, 128, 39]
    };
  }

  // 地理图层仅生成一次。红、绿、蓝分别记录陆地、海岸及城市光强。
  function bakeTerrain() {
    const w = atlasWidth, h = atlasHeight, unit = w / (360 * 32);
    const c = layer(w, h, true), rng = random(7923);
    const atlas = window.globeAtlas;
    const unpack = data => {
      const bytes = atob(data);
      const v = new Uint16Array(bytes.length / 2);
      for (let i = 0; i < v.length; i++) v[i] = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
      return v;
    };
    c.fillStyle = 'black';
    c.fillRect(0, 0, w, h);
    c.lineJoin = 'round';
    for (const key of ['land', 'lakes']) {
      const points = unpack(atlas[key]);
      c.beginPath();
      for (let i = 0; i < points.length;) {
        const n = points[i++];
        c.moveTo(points[i++] * unit, points[i++] * unit);
        for (let j = 1; j < n; j++) c.lineTo(points[i++] * unit, points[i++] * unit);
        c.closePath();
      }
      c.fillStyle = key === 'land' ? 'red' : 'black';
      c.fill('evenodd');
      c.globalCompositeOperation = 'lighter';
      stroke(c, '#002400', 3.5);
      stroke(c, '#00b000', 1.2);
      c.globalCompositeOperation = 'source-over';
    }
    const cities = unpack(atlas.cities);
    const pixels = c.getImageData(0, 0, w, h).data;
    for (let i = 0; i < cities.length; i += 2) {
      const x = cities[i] * unit, y = (cities[i + 1] & 8191) * unit;
      const density = 1 + (cities[i + 1] >> 13);
      const index = (Math.floor(y) * w + Math.floor(x)) * 4 + 2;
      pixels[index] = 100 + density * 20;
      for (let j = 0; j < density * 4; j++) {
        const a = tau * rng(), d = (2 + density * 1.6) * rng();
        const k = (Math.floor(y + sin(a) * d) * w + Math.floor(x + d * cos(a))) * 4;
        if (pixels[k]) pixels[k + 2] += rng() * 138;
      }
    }
    c.canvas.width = 0;
    return pixels;
  }

  // 全息模式的细密陆上网络使用相邻网格连边，位置固定，随球面投影变化。
  function mesh(c, p) {
    const rng = random(1987), step = 31;
    let prev = [];
    c.beginPath();
    const nodes = [];
    for (let y = 0; y < atlasHeight; y += step) {
      const row = [];
      for (let x = 0; x < atlasWidth; x += step) {
        const a = x + step * rng(), b = y + step * rng(), i = x / step;
        const land = terrain[(Math.floor(b) * atlasWidth + Math.floor(a)) * 4] > 0;
        if (!land && rng() > 0.4) continue;
        row[i] = [a, b];
        nodes.push([a, b, land]);
        for (const near of [row[i - 1], prev[i], prev[i + 1], prev[i - 1]]) {
          if (!near || Math.hypot(a - near[0], b - near[1]) > step * 1.8) continue;
          c.moveTo(a, b);
          c.lineTo(...near);
        }
      }
      prev = row;
    }
    stroke(c, rgba(p.ice, 0.37), 0.84);
    for (const [x, y, land] of nodes) {
      disk(c, x, y, land ? 2.05 : 1.13, rgba(land ? p.light : p.ice, 0.95));
      disk(c, x, y, 4.5, rgba(p.ice, land ? 0.17 : 0.09));
    }
  }
  function makeTexture(p) {
    if (!terrain) terrain = bakeTerrain();
    const w = atlasWidth, h = atlasHeight;
    const c = layer(w, h, true), plane = c.createImageData(w, h), px = plane.data;
    const {sea, land, tint, light, gold, holo, radar, business} = p;
    const lights = business ? gold : light;
    const rng = random(4682);
    for (let i = 0; i < px.length; i += 4) {
      const mass = terrain[i] / 255, coast = terrain[i + 1] / 255;
      const rnd = rng(), grain = rnd * rnd * rnd;
      const scatter = grain > 0.985 ? 0.53 : grain * 0.22;
      const intensity = (coast * (0.62 + grain) + mass * scatter) * (holo ? 1 : radar ? 0.79 : 0.55);
      const city = min(1, (terrain[i + 2] / 255) * (0.6 + rnd) + mass * (rnd > 0.987 ? 0.46 : 0)) * (business ? 0.93 : 1);
      const sparkle = holo && rnd > 0.988 ? 0.41 : rnd > 0.998 ? 0.22 : 0;
      for (let k = 0; k < 3; k++) {
        const base = sea[k] + (land[k] - sea[k]) * mass;
        const level = base + (tint[k] - base) * (intensity + sparkle);
        px[i + k] = level + (lights[k] - level) * city;
      }
      px[i + 3] = 255;
    }
    c.putImageData(plane, 0, 0);
    if (holo) mesh(c, p);
    c.beginPath();
    const interval = w / 24;
    for (let i = 0; i < w; i += interval) {
      c.moveTo(i, 0); c.lineTo(i, h);
      if (i < h) { c.moveTo(0, i); c.lineTo(w, i); }
    }
    stroke(c, rgba(tint, holo ? 0.15 : 0.14), 1.1);
    const data = c.getImageData(0, 0, w, h).data;
    c.canvas.width = 0;
    return {mode: p.mode, dark: p.dark, data};
  }

  // 反投影表。经纬度以纹理像素为单位，使用像素中心，消除慢速自转时的跳变。
  function surface(p, r) {
    if (!texture || texture.dark !== p.dark || texture.mode !== p.mode) texture = makeTexture(p);
    const map = texture.data;
    const d = min(1100, Math.ceil(r * 2)), c = layer(d, d);
    const frame = c.createImageData(d, d), pixels = frame.data;
    const u = new Float32Array(d * d), v = new Float32Array(d * d);
    const pitch = (p.holo ? 8 : p.radar ? 13 : 18.5) * deg;
    const cp = cos(pitch), sp = sin(pitch);
    for (let i = 0; i < u.length; i++) {
      const x = ((i % d) + 0.5) * 2 / d - 1, y = (Math.floor(i / d) + 0.5) * 2 / d - 1;
      const depth = 1 - x * x - y * y;
      if (depth < 0) continue;
      const z = sqrt(depth);
      u[i] = (Math.atan2(x, z * cp + y * sp) / tau + 0.5) * atlasWidth;
      v[i] = min(atlasHeight - 1.01, max(0, (Math.asin(y * cp - z * sp) / pi + 0.5) * atlasHeight));
      pixels[i * 4 + 3] = 255;
    }
    let lastAngle = Infinity;
    function paint(yaw) {
      if (Math.abs(lastAngle - yaw) * d < 0.78) return c.canvas;
      lastAngle = yaw;
      const shift = (yaw / tau - Math.floor(yaw / tau)) * atlasWidth;
      for (let i = 0; i < u.length; i++) {
        const j = i * 4;
        if (!pixels[j + 3]) continue;
        const x = u[i] + shift, y = v[i], a = x | 0, b = y | 0;
        const dx = x - a, dy = y - b;
        const index = (b * atlasWidth + a % atlasWidth) * 4;
        const next = (a + 1) % atlasWidth ? index + 4 : index + 4 - atlasWidth * 4;
        for (let k = 0; k < 3; k++) {
          const m = index + k, n = next + k, stride = atlasWidth * 4;
          const top = map[m] + dx * (map[n] - map[m]);
          const bottom = map[m + stride] + dx * (map[n + stride] - map[m + stride]);
          pixels[j + k] = top + dy * (bottom - top);
        }
      }
      c.putImageData(frame, 0, 0);
      return c.canvas;
    }
    function project(lon, lat, yaw, distance = 1) {
      const h = lon * deg - yaw, v = lat * deg;
      const x = sin(h) * cos(v), y = -sin(v), z = cos(h) * cos(v);
      return [x * distance, (y * cp + z * sp) * distance, (z * cp - y * sp) * distance];
    }
    return {paint, project, dispose() { c.canvas.width = 0; }};
  }

  // 辅助图元统一以半径 300 的设计坐标绘制，所有静态光晕、分度、光束离屏缓存。
  const R = 300;
  function beacon(c, x, y, size, rgb) {
    wash(c, x, y, size * 5, size * 5, rgb, 0.58);
    disk(c, x, y, size * 1.7, rgba(rgb, 0.18));
    disk(c, x, y, size, rgba(rgb, 0.91));
    disk(c, x, y, size * 0.58, '#f5ffff');
  }
  function stand(c, y, p) {
    const {ice, tint, glow, dark} = p;
    const rng = random(3651);
    c.save();
    c.translate(0, y);
    c.globalCompositeOperation = dark ? 'lighter' : 'source-over';
    wash(c, 0, -10, 301, 81, glow, 0.38);
    wash(c, 0, 0, 220, 29, tint, 0.55);
    for (const radius of [44, 72, 86, 101, 120, 137, 158, 165, 175, 203, 216, 235, 245, 271, 296, 328, 354, 386, 423]) {
      const ry = radius * 0.155;
      c.setLineDash(radius % 2 ? [1, 3] : []);
      arc(c, 0, 0, radius, ry, rgba(tint, radius < 250 ? 0.45 : 0.22), radius < 210 ? 1 : 0.65);
      c.setLineDash([]);
      const a = rng() * tau;
      arc(c, 0, 0, radius, ry, rgba(ice, 0.54), 1.35, a, a + rng() * 0.84);
    }
    c.beginPath();
    for (let i = 0; i < 230; i++) {
      const a = tau * i / 230, d = i % 5 ? 227 : 213;
      c.moveTo(cos(a) * d, sin(a) * d * 0.155);
      c.lineTo(cos(a) * 231, sin(a) * 231 * 0.155);
    }
    stroke(c, rgba(ice, 0.42), 0.9);
    for (let i = 0; i < 104; i++) {
      const x = (rng() - 0.5) * 272;
      const top = -y + 135, dx = x * 2.05;
      const beam = c.createLinearGradient(0, 0, 0, top);
      beam.addColorStop(0, rgba(ice, 0.09 + rng() * 0.12));
      beam.addColorStop(0.46, rgba(tint, 0.055));
      beam.addColorStop(1, rgba(tint, 0));
      line(c, x, -5 * rng(), dx, top, beam, 0.5 + 2.6 * rng());
    }
    for (let i = 0; i < 1700; i++) {
      const x = (rng() - 0.5) * 456;
      const z = rng(), dy = (rng() - 0.5) * 40 - z ** 5 * 146;
      c.fillStyle = rgba(rng() > 0.48 ? ice : tint, 0.13 + rng() * 0.5);
      c.fillRect(x, dy, rng() * 1.75, rng() * 2.6);
    }
    wash(c, 0, 0, 87, 18, ice, 0.75);
    wash(c, 0, 0, 165, 5, ice, 0.84);
    wash(c, 0, -32, 32, 98, tint, 0.39);
    wash(c, 0, -4, 3.5, 54, p.light, 0.76);
    beacon(c, 0, 0, 5.5, ice);
    c.restore();
  }
  function gauge(c, p, half, base) {
    const {holo, radar, ice, tint, light, business} = p;
    c.save();
    if (holo) {
      for (const side of [-1, 1]) {
        c.save();
        c.scale(side, 1);
        const x = half - 15;
        for (const dir of [-1, 1]) {
          c.save();
          c.scale(1, dir);
          c.beginPath();
          c.moveTo(x, 182); c.lineTo(x, 215); c.lineTo(x - 45, 260); c.lineTo(x - 116, 260);
          stroke(c, rgba(ice, 0.5), 0.88);
          beacon(c, x - 116, 260, 2.5, ice);
          c.restore();
        }
        for (let y = -170; y <= 170; y += 10) {
          line(c, x + 3, y, x - (y % 50 ? 1 : 8), y, rgba(ice, 0.53), 0.8);
        }
        const y = side * 103;
        c.beginPath();
        c.moveTo(half, y - 42); c.lineTo(377, y - 42); c.lineTo(332, y);
        stroke(c, rgba(ice, 0.6), 0.85);
        arc(c, 332, y, 8, 8, rgba(ice, 0.66), 0.75);
        beacon(c, 332, y, 3.2, ice);
        c.restore();
      }
      stand(c, base, p);
    } else if (radar) {
      for (const side of [-1, 1]) {
        const x = (half - 34) * side;
        line(c, x, -229, x, 229, rgba(tint, 0.4), 0.82);
        for (let i = -12; i <= 12; i++) {
          line(c, x, i * 19, x - side * (i % 4 ? 9 : 18), i * 19, rgba(ice, i % 4 ? 0.44 : 0.75), 1.15);
        }
        for (const y of [-309, 309]) {
          line(c, x - 8, y, x + 8, y, rgba(ice, 0.75), 1.1);
          line(c, x, y - 8, x, y + 8, rgba(ice, 0.75), 1.1);
        }
      }
    }
    const middle = holo ? 317 : radar ? 331 : 328;
    const outer = holo ? 325 : radar ? 350 : 373;
    for (const radius of [R + 9, middle, outer - 7, outer]) {
      arc(c, 0, 0, radius, radius, rgba(tint, 0.24), 0.75);
    }
    if (business) {
      c.setLineDash([1, 3]);
      arc(c, 0, 0, 354, 354, rgba(tint, 0.47), 0.95);
      c.setLineDash([]);
    }
    const count = business ? 480 : holo ? 180 : 144;
    for (let i = 0; i < count; i++) {
      const a = i / count * tau, major = i % (count / 12) === 0;
      const len = major ? (business ? 30 : 15) : i % 3 ? 3.7 : 6.8;
      const d = middle - (business ? 4 : 6);
      line(c, cos(a) * d, sin(a) * d, cos(a) * (d + len), sin(a) * (d + len),
        rgba(ice, major ? 0.76 : business ? 0.25 : 0.5), major ? 1.35 : 0.85);
    }
    if (!business) {
      c.font = (holo ? '13px' : '20px') + ' "Bahnschrift", "Arial Narrow", sans-serif';
      c.fillStyle = rgba(light, 0.76);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (let i = 0; i < 360; i += holo ? 60 : 30) {
        if (holo && i === 180) continue;
        const d = holo ? (i ? 345 : 330) : 368;
        c.fillText(String(i), sin(i * deg) * d, -cos(i * deg) * d);
      }
    }
    for (let i = 0; i < 4; i++) {
      const angle = (i * 90 + 6) * deg;
      const d = business ? 366 : holo ? 313 : 312;
      arc(c, 0, 0, d, d, rgba(ice, 0.8), 1.75, angle, angle + 0.164);
      arc(c, 0, 0, d + 2, d + 2, rgba(tint, 0.4), 0.8, angle + 0.2, angle + 0.57);
    }
    c.restore();
  }
  function backdrop(c, p, half, base) {
    const {holo, dark, glow, tint, ice} = p;
    wash(c, 0, 0, 445, 426, glow, dark ? 0.35 : 0.14);
    gauge(c, p, half, base);
    if (holo) {
      const rng = random(9301);
      for (let i = 0; i < 1350; i++) {
        const a = tau * rng(), d = R + 120 * rng() ** 2;
        const x = cos(a) * d, y = sin(a) * d;
        const size = rng() ** 3;
        c.fillStyle = rgba(tint, 0.28 + size * 0.45);
        c.fillRect(x, y, size * 1.9, size * 1.9);
        if (i % 42 === 0) beacon(c, x, y, 1 + size, ice);
      }
    }
    for (const [w, alpha] of [[42, 0.04], [22, 0.07], [12, 0.09], [6, 0.14]]) {
      arc(c, 0, 0, R, R, rgba(glow, alpha), w);
    }
  }
  function atmosphere(c, p) {
    const {dark, holo, ice, tint, glow, light, radar} = p;
    const g = c.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, rgba(glow, 0));
    g.addColorStop(0.78, rgba(glow, 0));
    g.addColorStop(0.93, rgba(glow, 0.1));
    g.addColorStop(0.974, rgba(glow, radar ? 0.44 : 0.24));
    g.addColorStop(0.994, rgba(ice, 0.66));
    g.addColorStop(1, rgba(light, 0.86));
    disk(c, 0, 0, R, g);
    const shade = c.createLinearGradient(-195, -270, 180, 250);
    shade.addColorStop(0, rgba(tint, dark ? 0.13 : 0.06));
    shade.addColorStop(0.45, rgba(tint, 0));
    shade.addColorStop(1, rgba(dark ? [0, 7, 19] : glow, 0.15));
    disk(c, 0, 0, R, shade);
    arc(c, 0, 0, R, R, rgba(ice, 0.75), radar ? 2.6 : 1.25);
    arc(c, 0, 0, R + 1, R + 1, rgba(light, 0.7), 1.4, 3.48, 4.44);
    c.save();
    c.globalCompositeOperation = dark ? 'lighter' : 'source-over';
    for (const a of [3.86, 4.23, 5.47, 2.63]) {
      c.save();
      c.rotate(a);
      wash(c, R, 0, 17, 75, ice, a < 3 ? 0.13 : 0.31);
      c.restore();
    }
    if (holo) {
      wash(c, 0, 295, 117, 23, ice, 0.48);
      wash(c, 0, R, 63, 6, light, 0.8);
      beacon(c, 0, R, 3.65, ice);
    }
    c.restore();
  }

  // 示意光路不依赖用户或业务数据。大圆插值后叠加高度，轨迹在背面被球体遮挡。
  const hubs = [
    [121.5, 31.2], [139.7, 35.7], [116.4, 39.9], [100.5, 13.7], [103.8, 1.3],
    [151.2, -33.9], [77.2, 28.6], [55.3, 25.2], [106.8, -6.2], [73, 19],
    [126.9, 37.5], [105, 30], [135, -21], [80.2, 13.1], [18.4, -34], [37.6, 55.7],
    [2.4, 48.9], [-122.4, 37.8], [-74, 40.7], [-46.6, -23.6], [-157.9, 21.3],
    [174.7, -36.9], [91.1, 29.7], [118.4, -8.4], [144.8, 13.5], [147.2, 60.1]
  ];
  function buildRoute(a, b) {
    const xyz = ([x, y]) => [cos(y * deg) * sin(x * deg), -sin(y * deg), cos(y * deg) * cos(x * deg)];
    const A = xyz(hubs[a]), B = xyz(hubs[b]);
    const angle = Math.acos(A.reduce((sum, v, i) => sum + v * B[i], 0));
    const points = [];
    for (let j = 0; j <= 48; j++) {
      const t = j / 48, u = sin((1 - t) * angle) / sin(angle), v = sin(t * angle) / sin(angle);
      const [x, y, z] = A.map((n, i) => u * n + v * B[i]);
      points.push([Math.atan2(x, z) / deg, -Math.asin(y) / deg, 1 + min(0.19, angle * 0.18) * sin(t * pi)]);
    }
    return points;
  }
  const routes = [
    [0, 1], [0, 4], [0, 6], [0, 8], [0, 11], [0, 13], [0, 9], [0, 3], [0, 10], [0, 5],
    [2, 7], [3, 6], [3, 8], [5, 21], [1, 20], [6, 15], [15, 16], [7, 14],
    [17, 18], [16, 18], [19, 18], [14, 19], [17, 20], [8, 12], [20, 21], [24, 23]
  ].map(pair => buildRoute(...pair));

  function network(c, p, project, yaw, t) {
    const {holo, radar, business, light, ice, gold} = p;
    const count = business ? 10 : routes.length;
    for (let i = business ? 0 : 7; i < count; i++) {
      const curve = routes[i], color = business && i % 2 ? gold : light;
      const at = (t * (0.084 + (i % 3) * 0.036) + i * 0.346 + 0.17) % 1 * (curve.length - 1);
      let fresh = true, dot;
      c.beginPath();
      for (let j = 0; j < curve.length; j++) {
        const [lon, lat, distance] = curve[j];
        const [x, y, z] = project(lon, lat, yaw, distance);
        if (z < 0 && x * x + y * y < 1) { fresh = true; continue; }
        if (fresh) c.moveTo(x * R, y * R);
        else c.lineTo(x * R, y * R);
        if (j === Math.floor(at)) {
          const next = curve[j + 1];
          const [u, v] = project(next[0], next[1], yaw, next[2]);
          dot = [R * (x + (u - x) * (at - j)), R * (y + (v - y) * (at - j))];
        }
        fresh = false;
      }
      stroke(c, rgba(color, business ? 0.45 : holo ? 0.22 : 0.28), business ? 0.85 : 0.65);
      if (dot) beacon(c, dot[0], dot[1], business ? 1.63 : 1.2, i % 2 ? color : ice);
    }
    hubs.forEach(([lon, lat], i) => {
      const [x, y, z] = project(lon, lat, yaw);
      if (z < 0.08 || (i > 10 && business)) return;
      const color = business || radar && i % 4 === 1 ? gold : i % 2 ? light : ice;
      const size = (i < 10 ? 2.3 : 1.66) + sin(t * 1.54 + i) * 0.23;
      beacon(c, x * R, y * R, size, color);
    });
    if (holo) return;
    const [x, y, z] = project(...hubs[0], yaw);
    const cx = business && z > 0.48 ? x * R : 0, cy = business && z > 0.48 ? y * R : 0;
    c.save();
    c.beginPath();
    c.arc(0, 0, R, 0, tau);
    c.clip();
    c.translate(cx, cy);
    c.rotate((business ? -1.24 : -0.52) + t * 0.26);
    const hue = business ? ice : p.tint, spread = business ? 1.42 : 1.025;
    const grad = c.createConicGradient(0, 0, 0);
    grad.addColorStop(0, rgba(hue, 0.51));
    grad.addColorStop(0.015, rgba(hue, 0.26));
    grad.addColorStop(spread / tau, rgba(hue, business ? 0.045 : 0.2));
    c.beginPath();
    c.moveTo(0, 0); c.arc(0, 0, R * 2, 0, spread); c.closePath();
    c.fillStyle = grad;
    c.fill();
    line(c, 0, 0, R * 2, 0, rgba(ice, 0.73), 1.35);
    if (radar) line(c, 0, 0, R * cos(spread), R * sin(spread), rgba(hue, 0.64), 1.35);
    c.restore();
    wash(c, cx, cy, 32, 32, ice, 0.68);
    wash(c, cx, cy, 26, 4, light, 0.73);
    beacon(c, cx, cy, business ? 5.6 : 4, ice);
  }
  const holoOrbits = [
    [361, 91, -0.42, 1.28], [355, 86, 0.14, 0.31], [349, 136, 0.81, 2.15],
    [347, 88, -1.11, 3.76], [362, 144, -0.27, 5.39], [345, 99, 1.26, 4.56]
  ];
  const radarOrbits = [[547, 160, -0.31, 2.68], [518, 196, 0.36, 3.8]];
  function orbits(c, p, half, t, front) {
    if (p.business) return;
    const data = p.holo ? holoOrbits : radarOrbits;
    data.forEach(([rx, ry, tilt, start], i) => {
      rx = min(rx, half * 0.89);
      const shade = i % 2 || (p.holo && i < 3) ? p.light : p.ice;
      c.save();
      c.rotate(tilt);
      if (p.holo && i > 2) c.setLineDash([1.6, 2.7]);
      const opacity = p.holo ? (front ? 0.51 : 0.45) : (front ? 0.37 : 0.27);
      arc(c, 0, 0, rx, ry, rgba(shade, opacity * (i > 1 ? 0.78 : 1)),
        p.radar ? 1.42 : 1, front ? 0 : pi, front ? pi : tau);
      c.setLineDash([]);
      const count = p.holo ? 4 : i === 0 ? 2 : 1;
      for (let j = 0; j < count; j++) {
        const a = (start + j * tau / count + t * (0.071 + i * 0.023)) % tau;
        if ((a < pi) !== front) continue;
        const x = rx * cos(a), y = ry * sin(a);
        const tone = p.radar ? p.gold : j % 3 ? shade : p.light;
        const size = p.radar ? 5.4 : j ? 2.05 : 3.15;
        if (p.holo) {
          for (let k = 0; k < 6; k++) {
            const head = a - k * 0.021;
            arc(c, 0, 0, rx, ry, rgba(tone, 0.62 - k * 0.10), 1.4, head - 0.022, head);
          }
        }
        beacon(c, x, y, size, tone);
      }
      c.restore();
    });
  }
  function projector(c, p, base, t) {
    c.save();
    c.translate(0, base);
    for (let j = 0; j < 4; j++) {
      const r = 100 + j * 45, a = j * 1.42 + t * (j % 2 ? 0.28 : -0.32);
      arc(c, 0, 0, r, r * 0.155, rgba(p.ice, 0.78), 1.21, a, a + 0.55);
      beacon(c, r * cos(a), r * 0.155 * sin(a), 1.86, p.ice);
    }
    const rng = random(4677);
    for (let i = 0; i < 106; i++) {
      const pos = (rng() + t * (0.08 + rng() * 0.2)) % 1;
      const x = (rng() - 0.5) * (230 + 180 * pos), y = -pos * (base - R + 34);
      c.globalAlpha = sin(pos * pi);
      if (i % 6) disk(c, x, y, 0.55 + rng(), rgba(p.ice, 0.75));
      else beacon(c, x, y, 1.45, p.ice);
    }
    c.restore();
  }

  window.createGlobe = function (canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};
    const mode = canvas.dataset.mode || 'radar';
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let p, globe, back, w, h, ratio, r, half, base, cy;
    const bounds = canvas.getBoundingClientRect();
    let visible = bounds.right > 0 && bounds.bottom > 0 && bounds.left < window.innerWidth && bounds.top < window.innerHeight;
    let destroyed = false, pointer = null, dirty = true;
    let frame = 0, last = 0, time = 0, offset = 0;
    function active() {
      return !destroyed && r && visible && !document.hidden && !document.documentElement.hasAttribute('data-frozen');
    }
    function draw() {
      const yaw = ((p.business ? 115 : p.radar ? 119 : 120) + sin(time * 0.09) * 6) * deg - offset;
      ctx.resetTransform();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(back.canvas, 0, 0);
      ctx.translate(canvas.width / 2, cy * ratio);
      ctx.scale(r * ratio / R, r * ratio / R);
      orbits(ctx, p, half, time, false);
      if (p.holo) projector(ctx, p, base, time);
      ctx.drawImage(globe.paint(yaw), -R, -R, R * 2, R * 2);
      atmosphere(ctx, p);
      network(ctx, p, globe.project, yaw, time);
      orbits(ctx, p, half, time, true);
    }
    function clear() {
      if (back) back.canvas.width = 0;
      if (globe) globe.dispose();
      back = globe = null;
    }
    function cache() {
      clear();
      p = palette(mode, document.documentElement.dataset.theme === 'dark');
      globe = surface(p, r * ratio);
      back = layer(canvas.width, canvas.height);
      back.translate(canvas.width / 2, cy * ratio);
      back.scale(r * ratio / R, r * ratio / R);
      backdrop(back, p, half, base);
      dirty = false;
    }
    function invalidate() {
      dirty = true;
      resume();
    }
    function resize() {
      if (destroyed) return;
      const pixel = min(2, max(window.devicePixelRatio || 1, 1.45));
      if (canvas.clientWidth === w && canvas.clientHeight === h && pixel === ratio) return;
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      ratio = pixel;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      r = mode === 'holo' ? min(w * 0.337, h * 0.383)
        : mode === 'business' ? min(w * 0.224, h * 0.385) : min(w * 0.349, h * 0.375);
      if (!r) { clear(); invalidate(); return; }
      cy = h * (mode === 'holo' ? 0.43 : 0.5);
      half = w * 0.5 * R / r;
      base = (h * 0.93 - cy) * R / r;
      invalidate();
    }
    function tick(now) {
      frame = 0;
      if (!active()) return;
      if (pointer || motion.matches) { draw(); return; }
      if (now - last >= 39) {
        time += min(0.1, (now - last) / 1000);
        last = now;
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function resume() {
      cancelAnimationFrame(frame);
      frame = 0;
      // 长页中位于折叠线以下的地球，首次进入可视区域才创建纹理和投影表。
      if (!active()) return;
      if (dirty) cache();
      draw();
      last = performance.now();
      if (!motion.matches && !pointer) frame = requestAnimationFrame(tick);
    }
    function start(e) {
      if (pointer || e.button !== 0 || !active()) return;
      pointer = {id: e.pointerId, x: e.clientX};
      canvas.setPointerCapture(e.pointerId);
      cancelAnimationFrame(frame);
      frame = 0;
    }
    function drag(e) {
      if (!pointer || pointer.id !== e.pointerId || !r) return;
      offset += (e.clientX - pointer.x) * 1.18 / r;
      pointer.x = e.clientX;
      if (!frame && active()) frame = requestAnimationFrame(tick);
    }
    function end(e) {
      if (!pointer || e.pointerId !== pointer.id) return;
      pointer = null;
      resume();
    }
    const events = {pointerdown: start, pointermove: drag, pointerup: end, pointercancel: end, lostpointercapture: end};
    for (const [name, fn] of Object.entries(events)) canvas.addEventListener(name, fn);
    // 先让布局稳定，再写入画布像素尺寸，避免在同一轮尺寸通知中改变布局。
    let resizeFrame = 0;
    function scheduleResize() {
      if (!destroyed && !resizeFrame) resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        resize();
      });
    }
    const observer = new ResizeObserver(scheduleResize);
    observer.observe(canvas);
    const viewport = new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      const next = entry.isIntersecting && entry.intersectionRatio >= 0.001;
      if (next === visible) return;
      visible = next;
      resume();
    }, {threshold: 0.001});
    viewport.observe(canvas);
    document.addEventListener('visibilitychange', resume);
    document.addEventListener('motionchange', resume);
    document.addEventListener('themechange', invalidate);
    window.addEventListener('resize', scheduleResize);
    motion.addEventListener('change', resume);
    resize();
    return () => {
      destroyed = true;
      cancelAnimationFrame(resizeFrame);
      cancelAnimationFrame(frame);
      observer.disconnect();
      viewport.disconnect();
      if (pointer && canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
      for (const [name, fn] of Object.entries(events)) canvas.removeEventListener(name, fn);
      document.removeEventListener('visibilitychange', resume);
      document.removeEventListener('motionchange', resume);
      document.removeEventListener('themechange', invalidate);
      window.removeEventListener('resize', scheduleResize);
      motion.removeEventListener('change', resume);
      clear();
    };
  };
})();
