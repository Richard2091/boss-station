/* 精密光学矢量构件：空态光圈、运行仪表、KPI 遥测弧与刻度尺、资料图标与空报表刻度环。 */
'use strict';
(() => {
  const wrap = (cls, viewBox, body) =>
    `<svg class="${cls}" viewBox="${viewBox}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;

  const toneColor = tone => (
    tone === 'amber' ? 'var(--gold)' :
    tone === 'teal' ? 'var(--good)' :
    tone === 'danger' ? 'var(--danger)' :
    'var(--cyan)'
  );

  function kpiArc(ratio = 0, tone = 'blue') {
    const r = Math.max(0, Math.min(1, Number(ratio) || 0));
    const stroke = toneColor(tone);
    const total = 104.72; // 240° 弧长 (R=25 => 2*pi*25*(240/360))
    const dash = (total * r).toFixed(2);
    const ang = (-210 + 240 * r) * Math.PI / 180;
    const tx = (28 + 25 * Math.cos(ang)).toFixed(2);
    const ty = (28 + 25 * Math.sin(ang)).toFixed(2);
    return wrap('kpi-arc', '0 0 56 56', `
      <circle cx="28" cy="28" r="25" stroke="var(--line-strong)" stroke-width="1.4" stroke-dasharray="104.72 52.36" transform="rotate(150 28 28)"/>
      <circle cx="28" cy="28" r="20" stroke="var(--line)" stroke-width="2.5" stroke-dasharray="1 4.24" opacity=".85"/>
      <circle cx="28" cy="28" r="25" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="${dash} 160" transform="rotate(150 28 28)"/>
      <path d="M28 5v3M28 48v3M5 28h3M48 28h3" stroke="var(--line-strong)" stroke-width="1"/>
      <path d="M25 28h6M28 25v6" stroke="${stroke}" stroke-opacity=".5" stroke-width="0.9"/>
      ${r > 0 ? `<circle cx="${tx}" cy="${ty}" r="2.2" fill="${stroke}"/>` : ''}
    `);
  }

  function kpiScale(ratio = 0, tone = 'blue') {
    const r = Math.max(0, Math.min(1, Number(ratio) || 0));
    const lit = r <= 0 ? 0 : Math.max(1, Math.round(r * 10));
    const color = toneColor(tone);
    const segs = Array.from({length: 10}, (_, i) => {
      const on = i < lit;
      return `<rect x="${i * 10 + 1}" y="1" width="7.2" height="4" rx="0.8" fill="${on ? color : 'var(--line)'}" fill-opacity="${on ? (0.45 + 0.55 * (i + 1) / Math.max(1, lit)).toFixed(2) : '0.45'}"/>`;
    }).join('');
    return wrap('kpi-scale', '0 0 100 6', `<line x1="0" y1="5.5" x2="100" y2="5.5" stroke="var(--line)" stroke-width="0.6"/>${segs}`);
  }

  function aperture(symbol) {
    return wrap('aperture', '-76 -46 152 92', `
      <line x1="-70" y1="0" x2="-42" y2="0" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="2 3"/>
      <line x1="42" y1="0" x2="70" y2="0" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="2 3"/>
      <path d="M-70 -6v12M70 -6v12M-42 -3v6M42 -3v6" stroke="currentColor" stroke-opacity=".4" stroke-width="1"/>
      <circle r="39" fill="var(--aura)"/>
      <circle r="36" stroke="var(--line-strong)" stroke-width="0.9"/>
      <circle r="31" stroke="currentColor" stroke-opacity=".7" stroke-width="1.5" stroke-dasharray="16 7 3 7" class="orbit-slow"/>
      <circle r="27" stroke="var(--line-strong)" stroke-width="2.5" stroke-dasharray="1 4.65"/>
      <circle r="23" fill="var(--surface-solid)" stroke="currentColor" stroke-opacity=".45" stroke-width="1"/>
      <path d="M0 -43v8M0 35v8" stroke="currentColor" stroke-opacity=".75" stroke-width="1.2"/>
      <g transform="translate(-14 -14)">${symbol}</g>
    `);
  }

  function dial() {
    return wrap('runtime-dial', '0 0 220 220', `
      <defs>
        <linearGradient id="rt-arc" x1="0" y1="0" x2="1" y2="1">
          <stop stop-color="var(--cyan)"/>
          <stop offset=".55" stop-color="var(--accent)"/>
          <stop offset="1" stop-color="var(--accent)" stop-opacity=".12"/>
        </linearGradient>
        <radialGradient id="rt-core">
          <stop stop-color="var(--aura)"/>
          <stop offset="1" stop-color="transparent"/>
        </radialGradient>
      </defs>
      <g transform="translate(110 110)">
        <circle r="105" fill="url(#rt-core)"/>
        <circle r="101" stroke="var(--line-strong)" stroke-width="0.9" stroke-dasharray="22 8 3 8"/>
        <circle r="93" stroke="var(--cyan)" stroke-opacity=".45" stroke-width="4" stroke-dasharray="1 4.86"/>
        <circle r="85" stroke="var(--line-strong)" stroke-width="0.8"/>
        <circle r="77" stroke="url(#rt-arc)" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="148 336" class="orbit-slow"/>
        <circle r="69" stroke="var(--cyan)" stroke-opacity=".28" stroke-width="1" stroke-dasharray="3 5"/>
        <circle r="61" fill="var(--surface-solid)" stroke="var(--cyan)" stroke-opacity=".42" stroke-width="1"/>
        <path d="M-4 -93H4L0 -86Z" fill="var(--cyan)"/>
        <path d="M0 97v-7M-97 0h7M90 0h7M0 -106v5" stroke="var(--cyan)" stroke-opacity=".8" stroke-width="1.3"/>
        <path d="M-67 -67l5 5M67 -67l-5 5M-67 67l5 -5M67 67l-5 -5" stroke="var(--accent)" stroke-opacity=".45" stroke-width="1"/>
      </g>
    `);
  }

  function emptyGauge() {
    return wrap('dial-marks', '0 0 140 140', `
      <circle cx="70" cy="70" r="65" stroke="currentColor" stroke-opacity=".28" stroke-width="0.9"/>
      <circle cx="70" cy="70" r="59" stroke="currentColor" stroke-opacity=".6" stroke-width="4.5" stroke-dasharray="1 4.95"/>
      <circle cx="70" cy="70" r="52" stroke="currentColor" stroke-opacity=".22" stroke-width="0.9" stroke-dasharray="8 4"/>
      <path d="M24 98a54 54 0 1 1 92 0" stroke="var(--cyan)" stroke-opacity=".75" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M66 5h8l-4 6Z" fill="var(--cyan)" opacity=".92"/>
      <path d="M70 132v-5M8 70h5M127 70h5" stroke="currentColor" stroke-opacity=".55" stroke-width="1.1"/>
      <circle cx="70" cy="70" r="42" fill="var(--aura)" opacity=".55"/>
    `);
  }

  const docPaths = [
    '<path d="M4 17V9m5 8V5m5 12v-6m5 6V3"/><path d="M2 19h20"/>',
    '<path d="M8 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8 2a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM2 19v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-6a3.5 3.5 0 0 1 3.5 3.5V19" />',
    '<circle cx="12" cy="12" r="8"/><path d="M9.2 8.8 12 11.8l2.8-3M9 12.2h6M9 15h6M12 11.8v5"/>',
    '<rect x="3" y="4" width="7" height="6" rx="1"/><rect x="14" y="4" width="7" height="6" rx="1"/><rect x="8.5" y="14" width="7" height="6" rx="1"/><path d="M6.5 10v2h11v-2M12 12v2"/>',
    '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v6h6M8 13h8m-8 4h5"/>',
    '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'
  ];

  function docIcon(index = 0) {
    const body = docPaths[Math.abs(Math.trunc(index)) % docPaths.length] || docPaths[0];
    return wrap('doc-glyph', '0 0 24 24', `<g stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</g>`);
  }

  window.instruments = { kpiArc, kpiScale, aperture, dial, emptyGauge, docIcon };
})();
