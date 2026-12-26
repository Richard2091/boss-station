(() => {
  'use strict';
  let sequence = 0;

  // 同页可重复渲染，也可将图案放入不同的视图容器。
  function svg(width, height, body) {
    const prefix = 'boss-holo-' + (++sequence) + '-';
    return '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" fill="none" viewBox="0 0 ' +
      width + ' ' + height + '">' + body.replaceAll('@', prefix) + '</svg>';
  }
  function gradient(name, stops, direction) {
    const tag = direction ? 'linearGradient' : 'radialGradient';
    const vector = direction ? ' x2="' + direction[0] + '" y2="' + direction[1] + '"' : '';
    const colors = stops.map(([offset, color, alpha = 1]) =>
      '<stop offset="' + offset + '%" stop-color="#' + color + '" stop-opacity="' + alpha + '"/>').join('');
    return '<' + tag + ' id="@' + name + '"' + vector + '>' + colors + '</' + tag + '>';
  }
  const across = [1, 0], down = [0, 1], diagonal = [0.85, 1];
  const bloom = (name, color, edge) => gradient(name, [
    [0,'ffffff'], [6,'fffaff',.98], [15,color,.94], [36,edge,.5], [65,edge,.16], [100,edge,0]
  ]);
  const blur = '<filter id="@soft" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="2.3"/></filter>';

  function core() {
    return svg(100, 100, `<defs>
        ${gradient('rim', [[0,'846344'],[15,'f4be70'],[26,'493332'],[48,'1c2231'],[68,'7e512f'],[80,'fbd18a'],[100,'37292e']], diagonal)}
        ${gradient('plate', [[0,'090e1b'],[50,'17131b'],[76,'402623'],[86,'19141d'],[94,'0a0d17'],[100,'3a3031']])}
        ${gradient('gold', [[0,'fff6c8'],[22,'ffc26c'],[48,'ffdc86'],[71,'bf6521'],[92,'ffcf72'],[100,'ffe9a5']], down)}
        ${gradient('wing', [[0,'fac581'],[14,'ffe6a0'],[29,'e69238'],[44,'ffcc68'],[50,'b86525'],[58,'ffb642'],[82,'fff0ab'],[100,'b96628']], across)}
        ${bloom('flash','ffce71','ff801d')}
        ${blur}
        <g id="@prism">
          <path d="M47 16 17 68 25 65 47 30ZM53 16 83 68 75 65 53 30Z" fill="url(#@gold)"/>
          <path d="M50 37 31 65 50 56 69 65Z M50 45 57 56 50 53 43 56Z" fill="url(#@wing)" fill-rule="evenodd"/>
          <path d="M21 70 38 69 50 77 63 69 79 70 62 80 50 83 38 80Z" fill="url(#@wing)"/>
        </g>
      </defs>
      <circle cx="50" cy="50" r="47.5" fill="#070d18" stroke="url(#@rim)" stroke-width="1.4"/>
      <circle cx="50" cy="50" r="44.7" fill="url(#@plate)" stroke="url(#@rim)" stroke-width="1.4" stroke-dasharray="58.2 4 5 3" transform="rotate(-27 50 50)"/>
      <circle cx="50" cy="50" r="41.4" stroke="#fdb54c" stroke-width="1.7" stroke-dasharray=".58 3.76" opacity=".48"/>
      <path d="M11 49A39 39 0 0 1 37 13M63 13A39 39 0 0 1 89 49M33 85Q50 93 67 85" stroke="url(#@rim)" stroke-width="1.1"/>
      <ellipse cx="50" cy="53" rx="43" ry="42" fill="url(#@flash)" opacity=".21"/>
      <use href="#@prism" filter="url(#@soft)" stroke="#ff8119" stroke-width="1.6" opacity=".78"/>
      <use href="#@prism" stroke="#ffb45a" stroke-width=".7"/>
      <path d="M47 16 22 64 25 65 47 30ZM53 16 78 64 75 65 53 30Z" fill="#ffefa5" opacity=".52"/>
      <path d="M19 65 47 17M53 17 81 65M33 63 50 37 67 63M22 70 38 69 50 77 63 69 78 70" stroke="#fff3b5" stroke-width="1.05"/>
      <path d="M50 38 50 45 33 63ZM51 78 77 71 62 80 50 83Z" fill="#ffe2a1" opacity=".68"/>
      <path d="M50 45 57 56 50 53 43 56ZM29 67 50 58 71 67 60 68 50 73 40 68Z" fill="#1e1416" opacity=".82"/>
      <ellipse cx="50" cy="80" rx="17" ry="3.1" fill="url(#@flash)"/>
      <ellipse cx="51.8" cy="19" rx="4.3" ry="9.4" fill="url(#@flash)" opacity=".78"/>`);
  }

  const symbols = [
    '<path d="M-16 15V3h6v12Zm12 0V-3h6v18Zm12 0V-9h6v24Z"/><path d="m-18-1 9-8 6 2 16-11m-6 0h6v6M-19 18h37" fill="none"/>',
    '<circle cx="-10" cy="-9" r="5.5"/><circle cx="11" cy="-6.5" r="4.8"/><path d="M-20 13V6q1-7 8-7h4l5 7h7v5H-7l-4-5v7Zm40 0V8q0-7-8-7H9L5 7v6Z"/>',
    '<circle r="19" fill="none"/><path d="M-8-11 0-1 8-11M0-1v13m-7-12H7M-7 6H7" fill="none" stroke-width="3.7"/>',
    '<circle cx="-12" cy="-5" r="4.8"/><circle cx="12" cy="-5" r="4.8"/><path d="M-20 14V8q0-6 8-6t8 6v6Zm24 0V8q0-6 8-6t8 6v6Z"/><path d="M-12-12v-3H12v3M0-19v8M-12 6v8M12 6v8" fill="none"/>',
    '<path d="M-18-16h17v3h-17Z"/><path d="M-18-6h36m-36 7h32m-32 7h36m-36 7H5" fill="none" stroke-width="2.4"/>',
    '<path d="M-17-14h5v5h-5Zm0 12h5v5h-5Zm0 12h5v5h-5Z"/><path d="M-5-11.5h22M-5 .5h18M-5 12.5h21" fill="none" stroke-width="2.8"/>'
  ];

  function folder(index = 0) {
    const symbol = symbols[Math.abs(Math.trunc(index)) % symbols.length] || symbols[0];
    return svg(230, 160, `<defs>
        ${gradient('floor', [[0,'7245ff',.76],[39,'6c3bff',.44],[73,'372cf9',.16],[100,'144bff',0]])}
        ${gradient('edge', [[0,'9aa8ff'],[9,'f4f5ff'],[18,'787cff'],[44,'4846c0'],[70,'a8c6ff'],[85,'625eff'],[100,'daa4ff']], diagonal)}
        ${gradient('glass', [[0,'a8c2ff',.59],[6,'505aff',.37],[28,'203dc2',.25],[62,'101558',.49],[83,'4349da',.41],[100,'aba1ff',.66]], diagonal)}
        ${gradient('facet', [[0,'cfefff',.94],[14,'778bff',.65],[60,'423add',.09],[91,'4838ce',.2],[100,'d0baff',.83]], down)}
        ${gradient('base', [[0,'3045b6'],[26,'322f9e'],[51,'b9adff'],[75,'5443cd'],[100,'427ff9']], across)}
        ${gradient('badge', [[0,'e9e5ff'],[45,'7882f4'],[100,'a988ff']], diagonal)}
        ${bloom('spark','bc8bff','602eff')}
        ${blur}
        <pattern id="@scan" width="6" height="5" patternUnits="userSpaceOnUse"><path d="M0 .5H6" stroke="#a5b7ff" stroke-opacity=".16"/></pattern>
        <path id="@front" d="M70 30H101L107 35H164L171 42V122L166 128 70 134 64 128V36Z"/>
        <g id="@symbol" fill="url(#@badge)" stroke="#a4afff" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${symbol}</g>
      </defs>
      <ellipse cx="115" cy="130" rx="112" ry="30" fill="url(#@floor)"/>
      <g stroke="url(#@base)">
        <ellipse cx="115" cy="131" rx="92" ry="22" stroke-dasharray="1 6" opacity=".75"/>
        <ellipse cx="115" cy="126" rx="93" ry="21"/>
        <ellipse cx="115" cy="126" rx="84" ry="18.5" stroke-dasharray="62 4 5 4"/>
        <ellipse cx="115" cy="126" rx="74" ry="15" stroke-width="1.6"/>
        <ellipse cx="115" cy="126" rx="65" ry="12"/>
      </g>
      <g stroke-linejoin="round">
        <path d="M49 114V18L58 8H94L105 20H152L159 28V111L151 117 56 121Z" stroke="url(#@edge)" stroke-width="1.8" fill="#0d1653" fill-opacity=".64"/>
        <path d="M53 115V20L60 12H93L103 24H151L155 28V110L150 114Z" stroke="url(#@facet)" fill="url(#@glass)"/>
        <path d="M60 124V31L66 25H98L104 30H158L165 36V119L157 124Z" stroke="#7a8cff" fill="#192574" fill-opacity=".65"/>
        <path d="M60 31 66 25H98L104 30H158L164 35H107L101 30H70L64 36Z" fill="url(#@base)" opacity=".7"/>
        <path d="M64 128 60 124V31L64 36ZM69 133 74 126 163 120 166 128 70 134Z" fill="url(#@facet)"/>
        <path d="M53 50V114L59 119M57 57V109M60 41V79" stroke="#8298ff" stroke-opacity=".75"/>
        <use href="#@front" stroke="#564eff" stroke-width="5" filter="url(#@soft)" opacity=".48"/>
        <use href="#@front" fill="url(#@glass)" stroke="url(#@edge)" stroke-width="2.5"/>
        <use href="#@front" fill="url(#@scan)"/>
        <path d="M66 37 71 32H100L105 37H163L169 43H77L70 49 66 127Z" fill="url(#@facet)"/>
        <path d="M71 49 77 43H159L164 48V116L160 121 76 127 71 123Z" stroke="url(#@edge)" stroke-width="1.5" fill="#070f43" fill-opacity=".5"/>
        <path d="M77 121V53L81 49H155L158 52V115Z" fill="url(#@scan)" stroke="#5065c6"/>
        <path d="M78 82V53L82 49H151ZM158 92V115L97 118Z" fill="#8994ff" opacity=".09"/>
        <path d="M78 98V120L102 119M158 81V53L154 49H139M77 56V53L81 49H92M157 107V115L148 116" stroke="#a8c3ff" stroke-opacity=".7"/>
        <path d="M59 26H96M70 33H97M64 74V38M106 36H139M169 63V43L163 37M80 129 142 125" stroke="#d5e8ff" stroke-width="1.6"/>
      </g>
      <g transform="translate(118 85) skewY(-3) scale(1.22)">
        <use href="#@symbol" filter="url(#@soft)" opacity=".6"/>
        <use href="#@symbol"/>
      </g>
      <ellipse cx="86" cy="34" rx="26" ry="6" fill="url(#@spark)"/>
      <ellipse cx="167" cy="124" rx="9" ry="4.5" fill="url(#@spark)"/>
      <ellipse cx="64" cy="57" rx="4" ry="16" fill="url(#@spark)" opacity=".7"/>
      <ellipse cx="115" cy="132" rx="48" ry="4" fill="url(#@spark)" opacity=".53"/>
      <ellipse cx="116" cy="143" rx="70" ry="13" fill="url(#@spark)"/>
      <ellipse cx="116" cy="143" rx="8" ry="17" fill="url(#@spark)"/>
      <ellipse cx="116" cy="143" rx="42" ry="2" fill="url(#@spark)"/>`);
  }

  function dial() {
    return svg(260, 260, `<defs>
      ${gradient('aura', [[0,'34219a',0],[47,'201788',0],[56,'1c3399',.28],[67,'3532db',.56],[70,'b96aff',.87],[74,'331ac9',.46],[88,'162086',.13],[100,'041648',0]])}
      ${gradient('energy', [[0,'438aff'],[18,'dec6ff'],[33,'734dff'],[48,'6eb5ff'],[69,'533aff'],[89,'df8fff'],[100,'6363ff']], diagonal)}
      ${gradient('arc', [[0,'ece9ff'],[28,'4949ff'],[45,'bfacff'],[76,'7358ff'],[100,'ffffff']], across)}
      ${bloom('spark','d6b7ff','7132ff')}
      ${bloom('blue','a9eeff','145dff')}
      ${blur}
      <g id="@cross">
        <ellipse cy="-90" rx="29" ry="12" fill="url(#@spark)"/>
        <ellipse cy="-90" rx="4.6" ry="26" fill="url(#@spark)"/>
        <ellipse cy="-90" rx="20" ry="1.4" fill="url(#@spark)"/>
        <circle cy="-90" r="1.9" fill="#fff"/>
        <path d="M0-122V-113M-4-106 0-103 4-106M0-75V-66" stroke="#adc1ff" stroke-width="1"/>
      </g>
    </defs>
    <g transform="translate(130 130)">
      <circle r="130" fill="url(#@aura)"/>
      <g stroke="#425de0">
        <circle r="127" stroke-width=".65" opacity=".44" stroke-dasharray="36 6 7 7"/>
        <circle r="122" stroke-width=".6" opacity=".65"/>
        <circle r="117.5" stroke-width="5" opacity=".76" stroke-dasharray=".8 3.3015"/>
        <circle r="117" stroke-width="8" stroke-dasharray="1.2 19.22" transform="rotate(-.3)"/>
        <circle r="111" stroke="#576fff" stroke-width=".75"/>
        <circle r="106" stroke-width="1.5" stroke-dasharray="50 3 6 5 12 7.25" transform="rotate(-21)"/>
        <circle r="101" stroke-width=".55"/>
        <circle r="97.5" stroke-width="2.8" stroke-dasharray=".8 1.7525" opacity=".8"/>
      </g>
      <g stroke="url(#@energy)">
        <circle r="90" stroke-width="11" filter="url(#@soft)" opacity=".82"/>
        <circle r="94.5" stroke-width="1.1"/>
        <circle r="92" stroke-width="2"/>
        <circle r="90" stroke="#dad7ff" stroke-width="1.6"/>
        <circle r="87.4" stroke="url(#@arc)" stroke-width="2.1"/>
        <circle r="84.8" stroke-width=".7"/>
        <circle r="79.3" stroke-width="1.1"/>
        <circle r="76.5" stroke-width=".6" stroke-dasharray="31 5 2 2"/>
        <circle r="72" stroke-width="3.5" stroke-dasharray=".7 2.44" opacity=".68"/>
        <circle r="67" stroke-width=".9" opacity=".75"/>
      </g>
      <use href="#@cross"/>
      <use href="#@cross" transform="rotate(90)"/>
      <use href="#@cross" transform="rotate(180)"/>
      <use href="#@cross" transform="rotate(270)"/>
      <g fill="url(#@blue)">
        <circle cx="66.5" cy="-89" r="8"/>
        <circle cx="-74" cy="83" r="6"/>
        <circle cx="-88" cy="-68" r="5"/>
        <circle cx="93" cy="60.5" r="4"/>
      </g>
    </g>`);
  }

  window.holograms = {core, folder, dial};
})();
