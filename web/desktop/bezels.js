/* 两翼投影玻璃。两侧沿中轴镜像，各实例的光学渐变独立命名。 */
(() => {
  let serial = 0;
  const ink = {
    deep: ['#000817', '#e5f5ff'],
    glass: ['#021329', '#f5fcff'],
    horizon: ['#052449', '#bddef6'],
    tint: ['#1074e8', '#0585dd'],
    blue: ['#188dff', '#137ddc'],
    ice: ['#61c8ff', '#37b5ff'],
    line: ['#a4dbff', '#e0fcff'],
    flare: ['#f1fdff', '#ffffff']
  };
  const palette = i => Object.entries(ink).map(([key, pair]) => '--cb-' + key + ':' + pair[i]).join(';');
  const color = key => 'var(--cb-' + key + ')';
  const stops = list => list.map(([at, key, alpha = 1]) =>
    `<stop offset="${at}%" stop-color="${color(key)}" stop-opacity="${alpha}"/>`).join('');

  // 固定采样位置，重绘数据时星屑不会闪动。合并成四组短笔画，减少节点。
  function stardust(seed) {
    const sample = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
    const paths = ['', '', '', ''];
    for (let i = 0; i < 325; i++) {
      const x = (sample() * 286 + 7).toFixed(1);
      const y = (sample() * 430 + 13).toFixed(1);
      const n = sample();
      paths[n < .55 ? 0 : n < .85 ? 1 : n < .97 ? 2 : 3] += 'M' + x + ' ' + y + 'h.08';
    }
    return paths.map((d, i) =>
      `<path d="${d}" stroke="${color(i === 3 ? 'line' : 'ice')}" stroke-width="${.47 + i*.26}"
        opacity="${.12 + i*.067}" stroke-linecap="round"/>`).join('');
  }
  const dust = [stardust(304), stardust(913)];
  window.consoleBezel = function consoleBezel(kind) {
    const id = 'flight-screen-' + (++serial);
    const right = kind === 'right';
    const paint = name => 'url(#' + id + '-' + name + ')';
    const linear = (name, list, x = 0, y = 1) =>
      `<linearGradient id="${id}-${name}" ${name === 'ridge' ? 'gradientUnits="userSpaceOnUse" x1="68"' : ''} x2="${x}" y2="${y}">${stops(list)}</linearGradient>`;
    const radial = (name, list) =>
      `<radialGradient id="${id}-${name}">${stops(list)}</radialGradient>`;
    const haze = (x, y, rx, ry, alpha, name = 'aura') =>
      `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" opacity="${alpha}" fill="${paint(name)}"/>`;
    const stroke = (d, fill, width, opacity = 1) =>
      `<path d="${d}" stroke="${fill}" stroke-width="${width}" opacity="${opacity}" fill="none"/>`;

    const edge = 'M5 32L26 11H67L76 5H213L221 12H273L295 34V81L292 85V350L295 354V427L274 447L27 455L5 434Z';
    const guide = 'M9 34L28 15H71L76 11H212L218 16H271L291 36V80L288 84V351L291 355V425L272 443L29 451L9 432Z';
    const inner = 'M13 36L30 19H68L74 15H210L216 20H269L287 38V78L284 82V353L287 357V423L270 439L31 447L13 430Z';
    const corners = 'M5 54V32L26 11H48M243 12H273L295 34V62M295 404V427L274 447L253 447.7M5 412V434L27 455L52 454.2';
    const etch = 'M10 50V34L29 15H44M257 16H271L290 35V49M290 410V425L272 442L255 442.6M10 416V432L29 450L47 449.4';
    const arc = (d, intensity) => `<g opacity="${intensity}">
      ${stroke(d, color('blue'), 14, .038)}
      ${stroke(d, color('blue'), 8, .1)}
      ${stroke(d, color('ice'), 4.2, .22)}
      ${stroke(d, color('line'), 1.95, .81)}
      ${stroke(d, color('flare'), .85)}
    </g>`;
    const ticks = (x,y,angle) =>
      `<path transform="translate(${x} ${y}) rotate(${angle})" d="M0 0v4.5M3 1v2M6 1v2M9 1v2M12 0v4.5"
         stroke="${color('line')}" opacity=".72" stroke-width=".59"/>`;

    return `<svg class="console-bezel" id="${id}" xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 300 460" preserveAspectRatio="none" aria-hidden="true" focusable="false" overflow="visible">
      <style>
        .console-bezel#${id}{${palette(0)}}
        html[data-theme="light"] .console-bezel#${id}{${palette(1)}}
      </style>
      <defs>
        ${linear('window', [[0,'horizon',.74],[.9,'glass',.86],[13,'deep',.86],[40,'glass',.76],[69,'deep',.83],[93,'glass',.77],[100,'horizon',.66]],.12)}
        ${linear('wash', [[0,'line',.13],[19,'ice',.03],[43,'ice',.002],[96,'line',0]],.61)}
        ${linear('rim', [[0,'line'],[6,'ice'],[9,'line'],[15,'blue',.58],[21,'line',.86],[38,'blue',.59],[54,'ice',.64],[72,'blue',.32],[80,'line',.93],[94,'ice',.69],[100,'line']])}
        ${linear('side', [[0,'ice',.31],[1.4,'blue',.17],[4,'tint',.055],[11,'tint',0],[88,'tint',0],[96,'tint',.055],[98.6,'blue',.17],[100,'ice',.29]],1,0)}
        ${linear('ridge', [[0,'blue',.09],[19,'ice',.69],[39,'ice',.24],[49,'line'],[52,'ice'],[71,'blue',.29],[87,'line',.8],[100,'blue',.19]],218,0)}
        ${radial('aura', [[0,'ice',.74],[27,'blue',.51],[61,'tint',.18],[100,'tint',0]])}
        ${radial('focus', [[0,'flare'],[9,'line',.95],[35,'ice',.59],[73,'blue',.21],[100,'blue',0]])}
        <clipPath id="${id}-pane"><path d="${guide}"/></clipPath>
      </defs>
      <g transform="${right ? 'translate(300 0) scale(-1 1)' : 'translate(0 0)'}"
         stroke-linejoin="round" stroke-linecap="round">
        <path d="${edge}" fill="${paint('window')}"/>
        <path d="${edge}" fill="${paint('side')}"/>
        <path d="${edge} ${inner}" fill-rule="evenodd" fill="${paint('rim')}" opacity=".12"/>
        <g clip-path="${paint('pane')}">
          ${dust[Number(right)]}
          <path d="M0 0H281L0 194Z" fill="${paint('wash')}"/>
          <path d="M0 201L286 0H298L0 204Z" fill="${color('ice')}" opacity=".017"/>
          ${haze(282,47,29,142,.23)}
          ${haze(14,409,21,110,.16)}
          ${haze(149,9,151,25,.38)}
          ${haze(151,453,151,39,.42)}
        </g>

        ${stroke(edge, color('blue'), 10, .03)}
        ${stroke(edge, color('blue'), 5.2, .09)}
        ${stroke(edge, paint('rim'), 1.36)}
        ${stroke(guide, paint('rim'), .73, .79)}
        ${stroke(inner, paint('rim'), .67, .65)}
        ${stroke('M5 59V217M5 357V401M295 57V81L292 85V101M292 329V350L295 354V393',color('line'),.94,.79)}
        ${stroke('M13 59V40L34 19M262 20H269L287 38V57M287 399V423L270 439H252M13 401V430L31 447H42',color('ice'),1.15,.84)}
        ${stroke(etch,color('line'),.75)}
        ${arc(corners,.92)}
        ${arc('M6 32L26 12M274 14L294 34M295 376V388M295 424V427L284 438',.67)}
        ${haze(10,28,26,27,.62)}
        ${haze(289,29,26,29,.72)}
        ${haze(295,382,11,44,.71)}
        ${haze(5,179,6,93,.29)}
        ${haze(28,454,31,12,.66)}
        ${haze(276,445,27,15,.65)}
        ${ticks(49,9,0)}${ticks(242,10,0)}${ticks(48,452,-1.9)}
        ${ticks(7,66,90)}${ticks(297,362,90)}${ticks(7,395,90)}

        <path d="M64 11L76 5H213L222 12Z" fill="${paint('ridge')}" opacity=".32"/>
        ${stroke('M40 11L70 11L76 5H213L221 12H264',color('line'),.76,.8)}
        ${stroke('M68 11H218',paint('ridge'),1.45,.96)}
        ${haze(144,6,74,9,.73)}
        ${haze(144,6,36,3.1,.91,'focus')}
        ${arc('M132 6H156',.71)}

        <g transform="translate(149 451) rotate(-1.86)">
          ${haze(0,2,139,13,.58)}
          ${haze(0,0,106,4.7,.88,'focus')}
          ${haze(0,0,35,2.3,1,'focus')}
          ${stroke('M-97 0H97',color('ice'),.75,.8)}
          ${arc('M-23 0H23',.79)}
        </g>
      </g>
    </svg>`;
  };
})();
