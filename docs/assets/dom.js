// Small DOM / SVG helpers, tooltip, party styling, plot frame and axes. No external libraries.
import { linearScale, niceTicks, tickDecimals, padDomain } from './util.js';

const SVGNS = 'http://www.w3.org/2000/svg';

/** HTML element builder: h('div', {class:'x', onclick: fn}, child, 'text', ...) */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  appendAll(el, children);
  return el;
}

/** SVG element builder. */
export function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  setAttrs(el, attrs);
  appendAll(el, children);
  return el;
}

function setAttrs(el, attrs) {
  if (!attrs) return;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'text') el.textContent = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
}

function appendAll(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === undefined || c === null || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
}

export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

/* ---------- party styling ----------
   Colors validated with the dataviz validator (light surface): D #1f6fb5, R #d0452f, O #8f8f8f (O is
   intentionally gray). Parties are also told apart by marker shape and line dash, never by color alone. */
export const PARTY = {
  D: { color: '#1f6fb5', shape: 'circle', dash: '', symbol: '●' },
  R: { color: '#d0452f', shape: 'triangle', dash: '6 4', symbol: '▲' },
  O: { color: '#8f8f8f', shape: 'diamond', dash: '2 3', symbol: '◆' },
};
export const PARTY_TEXT = { D: '#17578f', R: '#a8321f', O: '#5f6670' };

/** Path data for a marker of radius r at (cx, cy). */
export function markerPath(shape, cx, cy, r) {
  if (shape === 'triangle') {
    const a = r * 1.25;
    return `M${cx},${cy - a}L${cx + a},${cy + a * 0.8}L${cx - a},${cy + a * 0.8}Z`;
  }
  if (shape === 'diamond') {
    const a = r * 1.25;
    return `M${cx},${cy - a}L${cx + a},${cy}L${cx},${cy + a}L${cx - a},${cy}Z`;
  }
  if (shape === 'square') {
    return `M${cx - r},${cy - r}h${2 * r}v${2 * r}h${-2 * r}Z`;
  }
  return `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
}

/* ---------- tooltip ---------- */
let tipEl = null;
function tip() {
  if (!tipEl) {
    tipEl = h('div', { class: 'tip', role: 'status', hidden: true });
    document.body.appendChild(tipEl);
  }
  return tipEl;
}

/** lines: [{party?:'D'|'R'|'O', text, strong?:bool, muted?:bool}] */
export function showTip(lines, clientX, clientY) {
  const el = tip();
  clear(el);
  for (const ln of lines) {
    const row = h('div', { class: 'tip-row' + (ln.strong ? ' tip-strong' : '') + (ln.muted ? ' tip-muted' : '') });
    if (ln.party) row.appendChild(h('span', { class: 'tip-sym', style: `color:${PARTY[ln.party].color}`, 'aria-hidden': 'true' }, PARTY[ln.party].symbol));
    row.appendChild(document.createTextNode(ln.text));
    el.appendChild(row);
  }
  el.hidden = false;
  const pad = 14;
  const w = el.offsetWidth, hgt = el.offsetHeight;
  let x = clientX + pad, y = clientY + pad;
  if (x + w > window.innerWidth - 4) x = clientX - w - pad;
  if (x < 4) x = 4;
  if (y + hgt > window.innerHeight - 4) y = clientY - hgt - pad;
  if (y < 4) y = 4;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

export function hideTip() {
  if (tipEl) tipEl.hidden = true;
}

/* ---------- plot frame ---------- */
/**
 * opts: {container, width, height, margin:{t,r,b,l}, xDomain, yDomain, label}
 * returns {svg, root, x, y, iw, ih, m, width, height}  (root = <g> translated to the plot origin)
 */
export function makePlot(opts) {
  const width = Math.max(260, Math.floor(opts.width || opts.container.clientWidth || 600));
  const height = opts.height || 300;
  const m = Object.assign({ t: 10, r: 14, b: 40, l: 52 }, opts.margin || {});
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const x = linearScale(opts.xDomain[0], opts.xDomain[1], 0, iw);
  const y = linearScale(opts.yDomain[0], opts.yDomain[1], ih, 0);
  const svg = s('svg', {
    class: 'plot', width, height, viewBox: `0 0 ${width} ${height}`, role: 'img',
    'aria-label': opts.label || '', tabindex: opts.focusable === false ? null : '0',
  });
  const root = s('g', { transform: `translate(${m.l},${m.t})` });
  svg.appendChild(root);
  opts.container.appendChild(svg);
  return { svg, root, x, y, iw, ih, m, width, height };
}

/**
 * Axes + light grid.
 * o: {xTicks, xFmt(v)->string|string[], yTicks, yFmt, xTitle, yTitle, grid:true, zeroLine:bool}
 */
export function drawAxes(plot, o) {
  const { root, x, y, iw, ih } = plot;
  const g = s('g', { class: 'axes' });
  const xT = o.xTicks || niceTicks(x.domain[0], x.domain[1], Math.max(3, Math.floor(iw / 80)));
  const yT = o.yTicks || niceTicks(y.domain[0], y.domain[1], Math.max(3, Math.floor(ih / 45)));
  const yDec = tickDecimals(yT);
  const xDec = tickDecimals(xT);
  const yFmt = o.yFmt || ((v) => v.toFixed(yDec));
  const xFmt = o.xFmt || ((v) => v.toFixed(xDec));
  if (o.grid !== false) {
    for (const v of yT) g.appendChild(s('line', { class: 'grid', x1: 0, x2: iw, y1: y(v), y2: y(v) }));
    if (o.xGrid) for (const v of xT) g.appendChild(s('line', { class: 'grid', y1: 0, y2: ih, x1: x(v), x2: x(v) }));
  }
  if (o.zeroLine && y.domain[0] <= 0 && y.domain[1] >= 0) {
    g.appendChild(s('line', { class: 'zero', x1: 0, x2: iw, y1: y(0), y2: y(0) }));
  }
  if (o.zeroLineX && x.domain[0] < 0 && x.domain[1] > 0) {
    g.appendChild(s('line', { class: 'zero', y1: 0, y2: ih, x1: x(0), x2: x(0) }));
  }
  g.appendChild(s('line', { class: 'axis', x1: 0, x2: iw, y1: ih, y2: ih }));
  g.appendChild(s('line', { class: 'axis', x1: 0, x2: 0, y1: 0, y2: ih }));
  for (const v of xT) {
    const lab = xFmt(v);
    const lines = Array.isArray(lab) ? lab : [lab];
    g.appendChild(s('line', { class: 'axis', x1: x(v), x2: x(v), y1: ih, y2: ih + 4 }));
    lines.forEach((t, i) => g.appendChild(s('text', { class: 'tick' + (i ? ' tick2' : ''), x: x(v), y: ih + 16 + i * 12, 'text-anchor': 'middle' }, t)));
  }
  for (const v of yT) {
    g.appendChild(s('line', { class: 'axis', x1: -4, x2: 0, y1: y(v), y2: y(v) }));
    g.appendChild(s('text', { class: 'tick', x: -8, y: y(v) + 4, 'text-anchor': 'end' }, yFmt(v)));
  }
  if (o.xTitle) g.appendChild(s('text', { class: 'axis-title', x: iw / 2, y: ih + (o.xTitleDy || 38), 'text-anchor': 'middle' }, o.xTitle));
  if (o.yTitle) {
    g.appendChild(s('text', { class: 'axis-title', transform: `translate(${-(plot.m.l - 12)},${ih / 2}) rotate(-90)`, 'text-anchor': 'middle' }, o.yTitle));
  }
  root.appendChild(g);
  return g;
}

/** Domain covering values with padding, optionally clamped to [lo, hi]. */
export function domainOf(values, { pad = 0.05, clamp } = {}) {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!Number.isFinite(lo)) return clamp ? clamp.slice() : [0, 1];
  let d = padDomain(lo, hi, pad);
  if (clamp) d = [Math.max(clamp[0], d[0]), Math.min(clamp[1], d[1])];
  return d;
}

/** Line path with breaks at non-finite y. pts: [{x,y}] in data space. */
export function linePath(pts, x, y) {
  let d = '';
  let pen = false;
  for (const p of pts) {
    if (!Number.isFinite(p.y)) { pen = false; continue; }
    d += (pen ? 'L' : 'M') + x(p.x).toFixed(1) + ',' + y(p.y).toFixed(1);
    pen = true;
  }
  return d;
}

/** Band polygon(s) between lo and hi, broken at gaps. pts: [{x, lo, hi}] */
export function bandPath(pts, x, y) {
  let d = '';
  let run = [];
  const flush = () => {
    if (run.length === 1) {
      // a single Congress between gaps has no width: draw it as a narrow bar 6 px wide so its range stays visible
      const p = run[0]; const cx = x(p.x); const yh = y(p.hi).toFixed(1); const yl = y(p.lo).toFixed(1);
      d += `M${(cx - 3).toFixed(1)},${yh}L${(cx + 3).toFixed(1)},${yh}L${(cx + 3).toFixed(1)},${yl}L${(cx - 3).toFixed(1)},${yl}Z`;
    } else if (run.length > 0) {
      d += 'M' + run.map((p) => x(p.x).toFixed(1) + ',' + y(p.hi).toFixed(1)).join('L') +
        'L' + run.slice().reverse().map((p) => x(p.x).toFixed(1) + ',' + y(p.lo).toFixed(1)).join('L') + 'Z';
    }
    run = [];
  };
  for (const p of pts) {
    if (Number.isFinite(p.lo) && Number.isFinite(p.hi)) run.push(p); else flush();
  }
  flush();
  return d;
}

/**
 * Nearest-point picker for scatter-like panels (pointer + keyboard).
 * points: [{px, py, ...}] in plot pixel coordinates (relative to plot.root).
 * opts: {plot, points, tipLines(p)->lines, onPick(p), maxDist}
 */
export function attachPicker(o) {
  const { plot, points } = o;
  const maxDist = o.maxDist || 12;
  const ring = s('circle', { class: 'pick-ring', r: 7, cx: 0, cy: 0, display: 'none' });
  const hit = s('rect', { class: 'hit', x: 0, y: 0, width: plot.iw, height: plot.ih, fill: 'transparent' });
  plot.root.appendChild(hit);
  plot.root.appendChild(ring);
  const order = points.slice().sort((a, b) => a.px - b.px || a.py - b.py);
  let kb = -1;

  const find = (mx, my) => {
    let best = null, bd = maxDist * maxDist;
    for (const p of points) {
      const dx = p.px - mx, dy = p.py - my, d = dx * dx + dy * dy;
      if (d <= bd) { bd = d; best = p; }
    }
    return best;
  };
  const show = (p, cx, cy) => {
    ring.setAttribute('cx', p.px); ring.setAttribute('cy', p.py); ring.setAttribute('display', 'block');
    showTip(o.tipLines(p), cx, cy);
  };
  const off = () => { ring.setAttribute('display', 'none'); hideTip(); };
  const local = (ev) => {
    const r = plot.svg.getBoundingClientRect();
    const k = plot.width / r.width;
    return [(ev.clientX - r.left) * k - plot.m.l, (ev.clientY - r.top) * k - plot.m.t];
  };
  hit.addEventListener('pointermove', (ev) => {
    const [mx, my] = local(ev);
    const p = find(mx, my);
    hit.style.cursor = p && o.onPick ? 'pointer' : 'default';
    if (p) show(p, ev.clientX, ev.clientY); else off();
  });
  hit.addEventListener('pointerleave', off);
  hit.addEventListener('click', (ev) => {
    const [mx, my] = local(ev);
    const p = find(mx, my);
    if (p && o.onPick) o.onPick(p);
  });
  plot.svg.addEventListener('keydown', (ev) => {
    if (!order.length) return;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
      ev.preventDefault();
      kb = kb < 0 ? (ev.key === 'ArrowRight' ? 0 : order.length - 1) : Math.min(order.length - 1, Math.max(0, kb + (ev.key === 'ArrowRight' ? 1 : -1)));
      const p = order[kb];
      const r = plot.svg.getBoundingClientRect();
      show(p, r.left + (p.px + plot.m.l) * (r.width / plot.width), r.top + (p.py + plot.m.t) * (r.width / plot.width));
    } else if (ev.key === 'Enter' && kb >= 0 && o.onPick) {
      o.onPick(order[kb]);
    } else if (ev.key === 'Escape') { kb = -1; off(); }
  });
  plot.svg.addEventListener('blur', off);
  return { ring };
}

/** Legend row element: items [{label, party?, color?, dash?, symbol?, shape?}] */
export function legend(items) {
  const wrap = h('ul', { class: 'legend' });
  for (const it of items) {
    const color = it.color || (it.party && PARTY[it.party].color) || '#444';
    const dash = it.dash !== undefined ? it.dash : (it.party ? PARTY[it.party].dash : '');
    const shape = it.shape || (it.party && PARTY[it.party].shape) || 'circle';
    const sw = s('svg', { width: 34, height: 14, viewBox: '0 0 34 14', 'aria-hidden': 'true' });
    if (it.line !== false) sw.appendChild(s('line', { x1: 2, x2: 32, y1: 7, y2: 7, stroke: color, 'stroke-width': 2, 'stroke-dasharray': dash || null }));
    if (it.marker !== false) sw.appendChild(s('path', { d: markerPath(shape, 17, 7, 4), fill: color, stroke: '#fff', 'stroke-width': 1 }));
    wrap.appendChild(h('li', null, sw, h('span', null, it.label)));
  }
  return wrap;
}
