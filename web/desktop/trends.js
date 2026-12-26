(() => {
  'use strict';

  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 10 });
  const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });
  const stamp = (year, month, day) => Date.UTC(year, month - 1, day) / 86400000;
  const axisNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 12 });
  const format = value => number.format(value);
  const shortNumber = value => format(value).length > 8 && Math.abs(value) >= 10000 ? compact.format(value) : format(value);
  const validNumeric = value => (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') && Number.isFinite(Number(value));

  function periodInfo(period) {
    const fields = /^(\d{4})(?:-Q([1-4])|-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?)?$/.exec(period);
    if (!fields) return null;
    const [, year, quarter, month, day] = fields;
    if (day) return { kind: 'day', slot: stamp(+year, +month, +day) };
    if (month) return { kind: 'month', slot: +year * 12 + +month - 1 };
    if (quarter) return { kind: 'quarter', slot: +year * 4 + +quarter - 1 };
    return { kind: 'year', slot: +year };
  }

  function seriesOf(item, index) {
    const periods = Array.isArray(item.periods) ? item.periods : [];
    const values = Array.isArray(item.spark) ? item.spark : [];
    const latest = item.period || periods.at(-1) || '';
    const kind = periodInfo(latest)?.kind;
    const observed = new Map();
    periods.forEach((period, i) => {
      const date = periodInfo(period);
      if (date && date.kind === kind && validNumeric(values[i])) {
        observed.set(period, { period, slot: date.slot, value: Number(values[i]) });
      }
    });
    const points = [...observed.values()].sort((a, b) => a.slot - b.slot);
    const unit = String(item.unit ?? '');
    const fullValue = String(item.value ?? (points.length ? format(points.at(-1).value) + unit : '—'));
    const hasUnit = unit && fullValue.endsWith(unit);
    return {
      index, kind, label: item.label || '经营指标', unit, latest, points,
      value: hasUnit ? fullValue.slice(0, -unit.length).trimEnd() : fullValue,
      shownUnit: hasUnit ? unit : '', change: item.change || '', direction: item.dir || ''
    };
  }

  function seriesList(kpis) {
    return Array.isArray(kpis) ? kpis.map(seriesOf) : [];
  }

  function yearEarlier(period) {
    return `${Number(period.slice(0, 4)) - 1}${period.slice(4)}`;
  }

  function comparison(series) {
    const byPeriod = new Map(series.points.map(point => [point.period, point]));
    return series.points.flatMap(point => {
      const earlier = byPeriod.get(yearEarlier(point.period));
      return earlier ? [{ ...earlier, slot: point.slot }] : [];
    });
  }

  function metricLabel(series, day) {
    if (series.kind === 'month' && series.latest === day?.slice(0, 7) && !/^本月/.test(series.label)) {
      return `本月${series.label}`;
    }
    return series.label;
  }

  // 只给整数部分加千分位。保留报表的精度、符号与单位。
  function groupValue(value) {
    return String(value).replace(/^([+-]?)(\d+)(?=\.|$)/, (_,sign,digits)=>
      sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  }

  function valueMarkup(series) {
    return `<b>${escape(groupValue(series.value))}${series.shownUnit ? `<small>${escape(series.shownUnit)}</small>` : ''}</b>`;
  }

  function miniGraph(series) {
    if (series.points.length < 2) return '';
    const { points } = series;
    const low = Math.min(...points.map(p => p.value));
    const high = Math.max(...points.map(p => p.value));
    const first = points[0].slot;
    const span = points.at(-1).slot - first || 1;
    const position = point => [3 + (point.slot - first) / span * 94, high === low ? 19 : 32 - (point.value - low) / (high - low) * 25];
    const segments = splitLine(points).map(line => line.map(position));
    const [x, y] = position(points.at(-1));
    const fill = `boss-trends-mini-${++nextId}`;
    return `<svg class="boss-trends__spark" viewBox="0 0 100 36" aria-hidden="true">
      <defs><linearGradient id="${fill}" x2="0" y2="100%"><stop stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      ${segments.map(coords => lineMarkup(coords, fill, false, true)).join('')}
      ${segments.flat().filter(point => point[0] !== x).map(([px, py]) => `<circle cx="${px}" cy="${py}" r="1.25"/>`).join('')}
      <circle class="boss-trends__spark-end" cx="${x}" cy="${y}" r="2.1"/>
    </svg>`;
  }

  function miniTiles(series, main, day, href) {
    const available = series.filter(item => item !== main);
    const collected = available.find(item => /回款|回收款|到账/.test(item.label));
    const margin = available.find(item => /毛利率|利润率/.test(item.label));
    const chosen = [...new Set([collected, margin, ...available].filter(Boolean))].slice(0, 2);
    if (!chosen.length) return '';
    return `<div class="boss-trends__minis">${chosen.map(item => `
      <a class="wing-metric boss-trends__mini" href="${href}" data-series="${item.index}" title="${escape([item.label, item.latest].filter(Boolean).join(' · '))}">
        <span>${escape(metricLabel(item, day))}</span>${valueMarkup(item)}${miniGraph(item)}
      </a>`).join('')}</div>`;
  }

  function empty(label, message, action) {
    return `<div class="boss-trends__empty">
      <svg width="38" height="38" viewBox="0 0 38 38" fill="none" aria-hidden="true"><circle cx="19" cy="19" r="17" stroke="currentColor" opacity=".25"/><path d="M10 11v16h18M15 23v-4m5 4v-7m5 7V12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.4"/></svg>
      <strong>${escape(label)}</strong><p>${escape(message)}</p>${action || ''}
    </div>`;
  }

  function plot(primary, secondary, mode) {
    if (!primary.points.length) return empty('暂无可绘制的趋势', '补充统计期间后即可绘制。');
    const model = { primary, secondary, mode };
    return `<boss-trend-plot data-trend="${escape(JSON.stringify(model))}"></boss-trend-plot>`;
  }

  function overview(kpis, { emptyAction, day, href = '#metrics' } = {}) {
    const series = seriesList(kpis);
    const revenue = series.find(item => /营收|营业收入|销售额/.test(item.label) && !/率|占比|目标/.test(item.label));
    const main = revenue || series.find(item => item.points.length) || series[0];
    if (!main) return `<div class="boss-trends boss-trends--overview">${empty('暂无经营报表', '导入报表后查看指标变化。', emptyAction)}</div>`;
    const previous = comparison(main);
    const earlier = previous.find(point => point.period === yearEarlier(main.latest));
    const current = main.points.find(point => point.period === main.latest);
    const delta = current && earlier && earlier.value > 0 ? (current.value / earlier.value - 1) * 100 : null;
    const relative = delta === null ? main.change : `同比 ${delta > 0 ? '+' : ''}${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(delta)}%`;
    const direction = delta === null ? main.direction : delta < 0 ? 'down' : delta > 0 ? 'up' : '';
    const target = escape(/^#[\w-]+$/.test(href) ? href : '#metrics');
    return `<div class="boss-trends boss-trends--overview">
      <div class="boss-trends__readout">
        <a class="wing-metric boss-trends__primary" href="${target}" data-series="${main.index}">
          <span>${escape(metricLabel(main, day))}</span>${valueMarkup(main)}
        </a>
        ${relative ? `<span class="boss-trends__change" data-direction="${escape(direction)}">${escape(relative)}</span>` : ''}
        ${main.latest ? `<span class="boss-trends__period">${escape(main.latest)}</span>` : ''}
      </div>
      ${plot(main, previous.length ? { label: '上年同期', points: previous } : null, 'overview')}
      ${miniTiles(series, main, day, target)}
    </div>`;
  }

  function analysis(kpis, { active = 0, emptyAction } = {}) {
    const series = seriesList(kpis);
    const main = series[active] || series[0];
    if (!main) return `<div class="boss-trends boss-trends--analysis">${empty('准备第一份经营报表', '导入报表后查看各期指标的变化。', emptyAction)}</div>`;
    const slots = new Set(main.points.map(point => point.slot));
    const candidates = series.filter(item => item !== main && item.label !== main.label && item.kind === main.kind &&
      main.unit && item.unit === main.unit && item.points.some(point => slots.has(point.slot)));
    const second = candidates.find(item => /利润|毛利|营收|营业收入/.test(item.label)) || candidates[0];
    return `<div class="boss-trends boss-trends--analysis">${plot(main, second, 'analysis')}</div>`;
  }

  function splitLine(points) {
    const segments = [];
    let last;
    for (const point of points) {
      if (!last || point.slot - last.slot > 1) segments.push([]);
      segments.at(-1).push(point);
      last = point;
    }
    return segments;
  }

  function lineMarkup(coords, gradient, comparison = false, mini = false, bottom = 36) {
    if (coords.length < 2) return '';
    const path = 'M' + coords.map(point => point.map(v => v.toFixed(2)).join(' ')).join('L');
    const solid = comparison ? '' : `<path d="${path} V${bottom} H${coords[0][0]}Z" fill="url(#${gradient})"/>`;
    return `${solid}${!comparison && !mini ? `<path class="boss-trends__trace-halo" d="${path}"/>` : ''}<path class="boss-trends__trace" d="${path}"/>`;
  }

  function axisFor(values) {
    const low = Math.min(...values);
    const high = Math.max(...values);
    const padding = high === low ? Math.abs(high) * .16 || 1 : (high - low) * .10;
    const min = low >= 0 ? Math.max(0, low - padding) : low - padding;
    const max = high <= 0 && high !== low ? Math.min(0, high + padding) : high + padding;
    const roughStep = (max - min) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(roughStep));
    const step = ([1, 2, 2.5, 5, 10].find(multiplier => magnitude * multiplier >= roughStep) || 10) * magnitude;
    const base = Math.floor(min / step) * step;
    const count = Math.round((Math.ceil(max / step) * step - base) / step);
    return Array.from({ length: count + 1 }, (_, i) => Number((base + step * i).toPrecision(13)));
  }

  const rangeNames = { month: '个月', day: '天', quarter: '个季度', year: '年' };
  const activeRanges = {};
  let nextId = 0;

  class TrendPlot extends HTMLElement {
    connectedCallback() {
      if (this.model) {
        this.observer.observe(this.chart);
        return;
      }
      this.model = JSON.parse(this.dataset.trend);
      const { primary, secondary, mode } = this.model;
      this.unique = `boss-trends-${++nextId}`;
      this.classList.toggle('boss-trends__plot--year', mode === 'overview' && !!secondary);
      const extent = primary.points.at(-1).slot - primary.points[0].slot + 1;
      const options = (primary.kind === 'day' ? [7, 14, 30] : primary.kind === 'quarter' ? [4, 8] : primary.kind === 'year' ? [3, 5] : [6, 12])
        .filter(range => range < extent && primary.points.filter(p => p.slot > primary.points.at(-1).slot - range).length >= 2);
      const preferred = mode === 'overview' && primary.kind === 'month' && options.includes(12) ? 12 : 0;
      this.range = options.includes(activeRanges[mode]) ? activeRanges[mode] : activeRanges[mode] === 0 ? 0 : preferred;
      this.innerHTML = `<div class="boss-trends__bar">
        <span class="boss-trends__unit">${primary.unit ? `单位 ${escape(primary.unit)}` : ''}</span>
        <div class="boss-trends__legend"><span>${escape(primary.label)}</span>${secondary ? `<span data-secondary>${escape(secondary.label)}</span>` : ''}</div>
        ${options.length ? `<label class="boss-trends__range"><select aria-label="趋势时间范围">${[0, ...options].map(range => `<option value="${range}"${this.range === range ? ' selected' : ''}>${range === 0 ? '全部期间' : `近${range}${rangeNames[primary.kind]}`}</option>`).join('')}</select></label>` : ''}
      </div>
      <div class="chart boss-trends__chart" role="group" aria-label="${escape(primary.label)}走势图，可用左右方向键切换期间" tabindex="0"></div>
      <output class="boss-trends__sr" aria-live="polite"></output>`;
      this.chart = this.querySelector('.boss-trends__chart');
      this.legendSecondary = this.querySelector('[data-secondary]');
      this.live = this.querySelector('output');
      this.querySelector('select')?.addEventListener('change', event => {
        this.range = Number(event.target.value);
        activeRanges[mode] = this.range;
        this.draw();
      });
      this.chart.addEventListener('keydown', event => this.navigate(event));
      this.chart.addEventListener('focus', () => this.highlight(this.index < 0 ? this.slots.length - 1 : this.index, true));
      this.chart.addEventListener('blur', () => this.highlight(-1));
      this.chart.addEventListener('pointermove', event => this.track(event));
      this.chart.addEventListener('pointerdown', event => this.track(event));
      this.chart.addEventListener('pointerleave', event => {
        if (event.pointerType !== 'touch' && document.activeElement !== this.chart) this.highlight(-1);
      });
      this.observer = new ResizeObserver(() => {
        const { clientWidth, clientHeight } = this.chart;
        if (clientWidth > 0 && clientHeight > 0 && (clientWidth !== this.width || clientHeight !== this.height)) this.draw();
      });
      this.draw();
      this.observer.observe(this.chart);
    }

    disconnectedCallback() {
      this.observer?.disconnect();
    }

    draw() {
      const { primary, secondary, mode } = this.model;
      const end = primary.points.at(-1).slot;
      const minimum = this.range ? end - this.range + 1 : primary.points[0].slot;
      const main = primary.points.filter(point => point.slot >= minimum);
      const spanStart = main[0].slot;
      const alternate = secondary?.points.filter(point => point.slot >= spanStart && point.slot <= end) || [];
      this.slots = [...new Set([...main, ...alternate].map(point => point.slot))].sort((a, b) => a - b);
      if (this.legendSecondary) this.legendSecondary.hidden = !alternate.length;
      const values = [...main, ...alternate].map(point => point.value);
      const ticks = axisFor(values);
      const shortTicks = ticks.map(shortNumber);
      const ticksLabel = new Set(shortTicks).size === ticks.length ? shortTicks : ticks.map(v => axisNumber.format(v));
      const width = this.width = this.chart.clientWidth || 420;
      const height = this.height = this.chart.clientHeight || (mode === 'analysis' ? 178 : 215);
      const left = Math.max(37, Math.max(...ticksLabel.map(label => label.length)) * 6.3 + 12);
      const right = width - 15;
      const top = 19;
      const bottom = height - 24;
      const x = slot => end === spanStart ? (left + right) / 2 : left + (slot - spanStart) / (end - spanStart) * (right - left);
      const y = value => bottom - (value - ticks[0]) / (ticks.at(-1) - ticks[0]) * (bottom - top);
      this.x = x;
      this.y = y;
      this.bounds = { left, right, top, bottom };
      this.current = new Map(main.map(p => [p.slot, p]));
      this.alternate = new Map(alternate.map(p => [p.slot, p]));
      const gridX = this.slots.filter((slot, i) => i === 0 || i === this.slots.length - 1 ||
        x(slot) - x(this.slots[i - 1]) >= 14);
      const tickCount = Math.max(2, Math.floor((right - left) / 51));
      const labelled = new Set();
      for (let i = 0; i < Math.min(this.slots.length, tickCount); i++) {
        const step = tickCount > 1 ? Math.min(tickCount, this.slots.length) - 1 : 0;
        labelled.add(this.slots[step ? Math.round(i * (this.slots.length - 1) / step) : 0]);
      }
      const yearSpan = main[0].period.slice(0, 4) !== main.at(-1).period.slice(0, 4);
      const axisText = point => {
        if (primary.kind === 'year') return point.period;
        if (primary.kind === 'quarter') return yearSpan ? `${point.period.slice(2, 4)}年第${point.period.at(-1)}季` : `第${point.period.at(-1)}季`;
        if (primary.kind === 'day') return point.period.slice(5).replace('-', '/');
        return yearSpan ? point.period.slice(2) : `${Number(point.period.slice(5))}月`;
      };
      const last = main.at(-1);
      const coord = point => [x(point.slot), y(point.value)];
      const gradient = `${this.unique}-main`;
      const secondFill = `${this.unique}-second`;
      const renderSeries = (points, fill, cls, previous = false) => `<g class="${cls}">
        ${splitLine(points).map(line => lineMarkup(line.map(coord), fill, previous, false, bottom)).join('')}
        ${points.map(point => `<circle class="boss-trends__dot${point === last ? ' boss-trends__dot--end' : ''}" cx="${x(point.slot)}" cy="${y(point.value)}" r="${previous ? 2 : 3}"><title>${escape(`${point.period} · ${format(point.value)}${primary.unit}`)}</title></circle>`).join('')}
      </g>`;
      const endX = x(last.slot);
      const endY = y(last.value);
      this.chart.innerHTML = `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="${gradient}" x2="0" y2="100%"><stop stop-color="var(--trend-primary)" stop-opacity=".26"/><stop offset=".65" stop-color="var(--trend-primary)" stop-opacity=".07"/><stop offset="1" stop-color="var(--trend-primary)" stop-opacity=".01"/></linearGradient>
          <linearGradient id="${secondFill}" x2="0" y2="100%"><stop stop-color="var(--trend-secondary)" stop-opacity=".13"/><stop offset="1" stop-color="var(--trend-secondary)" stop-opacity="0"/></linearGradient>
        </defs>
        <g class="boss-trends__grid">
          ${gridX.map(slot => `<path d="M${x(slot)} ${top}V${bottom}"/>`).join('')}
          ${ticks.map(v => `<path d="M${left} ${y(v)}H${right}" stroke-dasharray="3 5"/>`).join('')}
        </g>
        <path class="boss-trends__baseline" d="M${left} ${top}V${bottom}H${right}"/>
        <g class="boss-trends__labels">
          ${ticks.map((v, i) => `<text x="${left - 8}" y="${y(v)}" text-anchor="end" dominant-baseline="central">${escape(ticksLabel[i])}</text>`).join('')}
          ${[...labelled].map(slot => {
            const point = this.current.get(slot) || this.alternate.get(slot);
            return `<text x="${x(slot)}" y="${height - 6}" text-anchor="middle"${slot === end ? ' class="boss-trends__axis-end"' : ''}>${escape(axisText(point))}</text>`;
          }).join('')}
        </g>
        ${alternate.length ? renderSeries(alternate, secondFill, `boss-trends__secondary${mode === 'overview' ? ' boss-trends__previous' : ''}`, mode === 'overview') : ''}
        <path class="boss-trends__guide" d="M${left} ${endY}H${endX} V${bottom}"/>
        ${renderSeries(main, gradient, 'boss-trends__main')}
        <path class="boss-trends__end-halo" d="M${endX - 8} ${endY}a8 8 0 1 0 16 0a8 8 0 1 0 -16 0"/>
        <path class="boss-trends__focus-line" d=""/>
      </svg>
      <span class="boss-trends__badge" style="--tip-x:${Math.min(endX - 10, right - 3)}px;--tip-y:${endY}px">${escape(shortNumber(last.value))}</span>
      <div class="boss-trends__tooltip" aria-hidden="true" hidden></div>`;
      this.tooltip = this.chart.querySelector('.boss-trends__tooltip');
      this.focusLine = this.chart.querySelector('.boss-trends__focus-line');
      this.index = -1;
      this.chart.classList.remove('is-inspecting');
    }

    track(event) {
      const { left, top } = this.chart.getBoundingClientRect();
      const cursor = event.clientX - left;
      const y = event.clientY - top;
      if (cursor < this.bounds.left - 10 || y < this.bounds.top - 6 || y > this.bounds.bottom + 6) {
        this.highlight(-1);
        return;
      }
      const index = this.slots.reduce((best, slot, i) =>
        Math.abs(this.x(slot) - cursor) < Math.abs(this.x(this.slots[best]) - cursor) ? i : best, 0);
      this.highlight(index);
    }

    navigate(event) {
      const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      let target;
      if (direction) target = (this.index < 0 ? this.slots.length - 1 : this.index) + direction;
      else if (event.key === 'Home') target = 0;
      else if (event.key === 'End') target = this.slots.length - 1;
      else if (event.key === 'Escape') return this.highlight(-1);
      else return;
      event.preventDefault();
      this.highlight(Math.max(0, Math.min(target, this.slots.length - 1)), true);
    }

    highlight(index, announce = false) {
      if (index === this.index && !announce) return;
      this.index = index;
      this.chart.classList.toggle('is-inspecting', index >= 0);
      this.tooltip.hidden = index < 0;
      if (index < 0) {
        this.focusLine.setAttribute('d', '');
        this.live.textContent = '';
        return;
      }
      const { primary, secondary, mode } = this.model;
      const slot = this.slots[index];
      const main = this.current.get(slot);
      const alternate = this.alternate.get(slot);
      const entries = [[primary.label, main], [secondary?.label, alternate]].filter(([, point]) => point);
      const date = (main || alternate).period;
      const lines = entries.map(([label, point]) => {
        const period = point === alternate && mode === 'overview' ? ` ${point.period}` : '';
        return `${label}${period} ${format(point.value)}${primary.unit}`;
      });
      const x = this.x(slot);
      this.focusLine.setAttribute('d', `M${x} ${this.bounds.top}V${this.bounds.bottom}`);
      this.tooltip.innerHTML = `<time>${escape(date)}</time>${lines.map(line => `<span>${escape(line)}</span>`).join('')}`;
      this.tooltip.style.left = `${Math.max(3, Math.min(x - 12, this.width - this.tooltip.offsetWidth - 3))}px`;
      this.tooltip.style.top = `${Math.max(4, Math.min(this.y((main || alternate).value) - this.tooltip.offsetHeight - 10, this.bounds.bottom - this.tooltip.offsetHeight))}px`;
      if (announce) this.live.textContent = [date, ...lines].join('，');
    }
  }

  customElements.define('boss-trend-plot', TrendPlot);
  window.BossTrends = { overview, analysis, groupValue };
})();
