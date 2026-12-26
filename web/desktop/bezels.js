/* 驾驶舱两翼仪表壳。每个实例独立引用自身的渐变和裁剪路径。 */
(() => {
  let serial = 0;
  window.consoleBezel = function consoleBezel(kind) {
    const id = 'flight-screen-' + (++serial);
    const paint = name => 'url(#' + id + '-' + name + ')';
    const token = name => 'var(--cb-' + name + ')';
    const colors = {
      gap:   ['#010306', '#42586e'],
      seal:  ['#060a0e', '#637e96'],
      dark:  ['#0c131b', '#8ca0b2'],
      low:   ['#17212c', '#a1b4c7'],
      mid:   ['#293746', '#cedce8'],
      high:  ['#46586b', '#ebf3fa'],
      edge:  ['#798da0', '#f9fdff'],
      glint: ['#c0d2de', '#ffffff'],
      black: ['#010813', '#c8e3f6'],
      glass: ['#061629', '#e6f5ff'],
      sky:   ['#0b253e', '#ffffff'],
      tint:  ['#416f9e', '#ffffff'],
      shade: ['#000207', '#496f98'],
      beam:  ['#188bff', '#007cd9'],
      light: ['#9de4ff', '#e6ffff'],
      warm:  ['#ff9d35', '#2ebfff'],
      spark: ['#ffe4a9', '#f5ffff']
    };
    const palette = n => Object.entries(colors).map(([k,v]) => '--cb-' + k + ':' + v[n]).join(';');
    const stops = list => list.map(([offset, color, alpha = 1]) =>
      '<stop offset="' + offset + '%" stop-color="' + token(color) + '" stop-opacity="' + alpha + '"/>').join('');
    const linear = (name, list, x = 0, y = 1) =>
      `<linearGradient id="${id}-${name}" x2="${x}" y2="${y}">${stops(list)}</linearGradient>`;
    const radial = (name, list) =>
      `<radialGradient id="${id}-${name}">${stops(list)}</radialGradient>`;
    const repeat = (count, draw) => Array.from({length:count}, (_, i) => draw(i)).join('');
    const copy = (name, transform) =>
      `<use href="#${id}-${name}" transform="${transform}"/>`;

    // 略微收窄的下沿与四段斜切角共用法线位置，避免相邻倒角露底。
    const rim = (inset, top, bottom, cut) => {
      const l = inset, r = 300 - inset, b = 460 - bottom;
      return `M${l+cut} ${top} H${r-cut} L${r} ${top+cut}
        L${r-2} ${b-cut} L${r-cut-2} ${b} H${l+cut+2}
        L${l+2} ${b-cut} L${l} ${top+cut} Z`;
    };
    const windowPath = rim(15.5, 20, 19, 9);
    const layer = (d, fill, stroke, width = .6) =>
      `<path d="${d}" fill="${paint(fill)}" stroke="${token(stroke)}" stroke-width="${width}" stroke-linejoin="round"/>`;

    return `<svg class="console-bezel" id="${id}" xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 300 460" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <style>
        .console-bezel#${id}{${palette(0)}}
        html[data-theme="light"] .console-bezel#${id}{${palette(1)}}
      </style>
      <defs>
        ${linear('casting', [[0,'edge'],[1,'high'],[4,'mid'],[13,'low'],[34,'dark'],[56,'mid'],[69,'low'],[88,'dark'],[98,'low'],[100,'gap']], .14)}
        ${linear('facet', [[0,'glint'],[3,'edge'],[20,'mid'],[42,'high'],[49,'low'],[72,'dark'],[92,'gap'],[100,'high']], .62)}
        ${linear('body', [[0,'dark'],[2,'high'],[4,'mid'],[11,'low'],[28,'mid'],[57,'low'],[75,'mid'],[92,'low'],[96,'mid'],[98,'high'],[100,'dark']], 1, 0)}
        ${linear('inset', [[0,'gap'],[10,'dark'],[30,'low'],[56,'seal'],[85,'mid'],[97,'high'],[100,'edge']], .35)}
        ${linear('roller', [[0,'seal'],[7,'high'],[13,'edge'],[20,'glint'],[26,'edge'],[43,'high'],[63,'mid'],[81,'low'],[93,'dark'],[100,'mid']])}
        ${linear('shaft', [[0,'gap'],[16,'mid'],[30,'edge'],[44,'high'],[70,'low'],[90,'dark'],[100,'gap']], 1, 0)}
        ${linear('rail', [[0,'gap'],[12,'low'],[22,'edge'],[27,'high'],[41,'mid'],[76,'low'],[85,'dark'],[97,'mid'],[100,'seal']], 1, 0)}
        ${linear('screw', [[0,'edge'],[21,'high'],[44,'mid'],[66,'low'],[92,'mid'],[100,'high']], .65)}
        ${linear('lcd', [[0,'sky'],[18,'glass'],[54,'black'],[81,'black'],[100,'glass']], .14)}
        ${linear('reflection', [[0,'glint',.14],[22,'tint',.06],[63,'tint',.025],[98,'sky',0]], .53)}
        ${linear('hShadow', [[0,'shade',.86],[1.1,'shade',.5],[3.5,'shade',.11],[7,'shade',0],[94,'shade',0],[98,'shade',.14],[100,'shade',.74]], 1, 0)}
        ${linear('vShadow', [[0,'shade',.94],[1.2,'shade',.52],[4.3,'shade',.06],[7,'shade',0],[96,'shade',0],[100,'shade',.66]])}
        ${radial('blue', [[0,'light',.92],[21,'beam',.57],[100,'beam',0]])}
        ${radial('amber', [[0,'spark'],[22,'warm',.65],[100,'warm',0]])}
        ${radial('bounce', [[0,'tint',.16],[100,'tint',0]])}
        <clipPath id="${id}-aperture"><path d="${windowPath}"/></clipPath>
        <pattern id="${id}-grain" width="5" height="2.4" patternUnits="userSpaceOnUse">
          <path d="M0 .3H5M1 1.7H4" fill="none" stroke="${token('glint')}" stroke-width=".24" opacity=".16"/>
          <path d="M0 1H5" fill="none" stroke="${token('gap')}" stroke-width=".3" opacity=".2"/>
        </pattern>
        <g id="${id}-bolt">
          <circle r="4.15" fill="${paint('inset')}"/>
          <circle r="3.5" fill="${token('gap')}"/>
          <circle r="2.95" fill="${paint('screw')}" stroke="${token('high')}" stroke-width=".33"/>
          <path d="M-1.5 0L-.75-1.3H.75L1.5 0 .75 1.3H-.75Z" fill="${token('gap')}" stroke="${token('dark')}" stroke-width=".3"/>
          <path d="M-1 1L-.75 1.36H.75L1 1" fill="none" stroke="${token('edge')}" stroke-width=".4"/>
        </g>
        <g id="${id}-grip">
          <path d="M-61 1H61L55 11 49 15H-49L-55 11Z" fill="${paint('inset')}" stroke="${token('high')}" stroke-width=".55"/>
          <rect x="-50" y="3" width="100" height="10.5" rx="3" fill="${token('gap')}"/>
          <rect x="-47" y="3.3" width="94" height="8.2" rx="2.4" fill="${paint('roller')}"/>
          <rect x="-32" y="3.4" width="64" height="8" rx="1.3" fill="${token('seal')}" opacity=".55"/>
          ${repeat(27, i => `<path d="M${i*2.2-28.6} 4v6.7" stroke="${token('dark')}" stroke-width=".85"/>`)}
          ${[-42,-35,35,42].map(x => `<rect x="${x-1}" y="3.2" width="2" height="8.6" fill="${token('seal')}"/>`).join('')}
          <path d="M-52 2H-44V12L-48 13H-53ZM52 2H44V12L48 13H53Z" fill="${paint('casting')}" stroke="${token('low')}" stroke-width=".5"/>
        </g>
        <g id="${id}-dock">
          <path d="M0 4L4 0H12V40H4L0 36Z" fill="${paint('rail')}" stroke="${token('gap')}" stroke-width="1"/>
          <rect x="1" y="5" width="10.5" height="30" rx="1" fill="${paint('shaft')}"/>
          ${[6,26].map(y => `<rect x=".5" y="${y}" width="12" height="8" rx="1" fill="${paint('roller')}" stroke="${token('seal')}" stroke-width=".65"/>`).join('')}
          <path d="M2 15H11V25H2Z" fill="${token('seal')}"/>
          <path d="M3 16H10V24H3Z" fill="${paint('shaft')}"/>
        </g>
        <g id="${id}-lamp">
          <rect x="-14" y="-2.3" width="28" height="4.6" rx="1.8" fill="${token('gap')}" stroke="${token('high')}" stroke-width=".45"/>
          <ellipse rx="24" ry="6.2" fill="${paint('blue')}"/>
          <rect x="-11.5" y="-1" width="23" height="2" rx=".8" fill="${token('beam')}"/>
          <path d="M-11 0H11" stroke="${token('light')}" stroke-width=".95"/>
        </g>
      </defs>
      <g transform="${kind === 'right' ? 'translate(300 0) scale(-1 1)' : 'translate(0 0)'}">
        ${layer(rim(1,1,1,17),'casting','gap',1.6)}
        ${layer(rim(2.5,2.5,3.5,16),'facet','low')}
        ${layer(rim(4.3,4.4,5.8,15),'body','dark')}
        <path d="${rim(4.3,4.4,5.8,15)}" fill="${paint('grain')}"/>
        <path d="M4.8 53L6.5 398M295.2 53L293.5 398" fill="none" stroke="${token('edge')}" stroke-width=".45" opacity=".66"/>
        <path d="M7 69L8.4 370M293 69L291.6 370" fill="none" stroke="${token('seal')}" stroke-width="1.5"/>
        <path d="M7.9 69L9.3 370M293.9 69L292.5 370" fill="none" stroke="${token('high')}" stroke-width=".52"/>
        <path d="M1 45H11M289 45H299M3 413H13M287 413H297M76 2L83 13M224 2L217 13M76 457L83 447M224 457L217 447"
          stroke="${token('seal')}" stroke-width="1.25" fill="none"/>
        ${layer(rim(9.8,12.8,12.8,13.5),'inset','high')}
        <path d="${rim(11.1,14.2,14.3,12.5)}" fill="${token('seal')}" stroke="${token('gap')}" stroke-width="1.35"/>
        ${layer(rim(13.5,17.5,17.3,10.5),'inset','dark')}
        ${layer(windowPath,'lcd','gap',1)}
        <g clip-path="${paint('aperture')}">
          <ellipse cx="86" cy="30" rx="194" ry="169" fill="${paint('bounce')}"/>
          <path d="M15 20H264L15 245Z" fill="${paint('reflection')}"/>
          <path d="M268 20H276L15 251V248Z" fill="${token('glint')}" opacity=".019"/>
          <path d="${windowPath}" fill="${paint('hShadow')}"/>
          <path d="${windowPath}" fill="${paint('vShadow')}"/>
          <path d="M16 44V30L25 21H274L283 30V39" fill="none" stroke="${token('edge')}" stroke-width=".68" opacity=".65"/>
          <path d="M25 440H274" fill="none" stroke="${token('tint')}" stroke-width=".75" opacity=".5"/>
        </g>
        ${copy('grip','translate(150 0)')}
        ${copy('grip','translate(150 460) scale(1 -1)')}
        ${copy('dock','translate(.7 74)')}
        ${copy('dock','translate(1.8 345)')}
        ${copy('dock','translate(298.5 205) scale(-.88 1)')}
        ${[[14,14],[286,14],[16,445],[284,445]].map(([x,y],i) =>
          copy('bolt',`translate(${x} ${y}) rotate(${[16,38,43,9][i]})`)).join('')}
        ${copy('lamp','translate(52 8.2) scale(.95 .88)')}
        ${copy('lamp','translate(247 8.2) scale(.95 .88)')}
        ${copy('lamp','translate(292.5 141) rotate(90.26) scale(1.37 .72)')}
        <g transform="translate(49 451)">
          <rect x="-8" y="-2.15" width="16" height="4.3" rx="1.4" fill="${token('seal')}"/>
          <ellipse rx="14" ry="5.6" fill="${paint('amber')}"/>
          <rect x="-5" y="-.8" width="10" height="1.6" rx=".5" fill="${token('warm')}"/>
          <path d="M-4.5 0H4.5" stroke="${token('spark')}" stroke-width=".72"/>
        </g>
        ${repeat(8,i => `<path d="M${232+i*4} 454l2-5" stroke="${token('seal')}" stroke-width="1.8"/>
          <path d="M${233+i*4} 454l2-5" stroke="${token('high')}" stroke-width=".55"/>`)}
      </g>
    </svg>`;
  };
})();
