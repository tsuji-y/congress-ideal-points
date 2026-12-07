// Reusable time-series panel (x = Congress). Used by the time-series and member tabs.
import { h, s, makePlot, drawAxes, domainOf, linePath, bandPath, showTip, hideTip, markerPath, legend } from './dom.js';
import { congressTicks, fmtNum, layoutLabels, isolatedIdx } from './util.js';
import { t } from './i18n.js';
import { congLabel } from './ui.js';

/**
 * opts:
 *  container, data, lang, width, height, title, subtitle, yTitle, yDomain, yFmt(v)->string, zeroLine, refY,
 *  xDomain:[c0,c1],
 *  series: [{id,label,color,dash,shape,width,pts:[{x,y,lo?,hi?,n?}],band:bool,markEvery:number,endLabel:string,fmt(v)}]
 *  legendItems (optional), table:bool
 */
export function linePanel(o) {
  const { data, lang } = o;
  const wrap = h('figure', { class: 'panel' });
  if (o.title) wrap.appendChild(h('figcaption', null, h('strong', null, o.title), o.subtitle ? h('span', { class: 'sub' }, ' ' + o.subtitle) : null));
  if (o.legendItems && o.legendItems.length) wrap.appendChild(legend(o.legendItems));
  const holder = h('div', { class: 'plot-holder' });
  wrap.appendChild(holder);
  o.container.appendChild(wrap);

  const [c0, c1] = o.xDomain;
  const vals = [];
  for (const sr of o.series) for (const p of sr.pts) { vals.push(p.y); if (sr.band) { vals.push(p.lo, p.hi); } }
  if (o.refY !== undefined) vals.push(o.refY);
  if (o.includeZero) vals.push(0);
  const yDomain = o.yDomain || domainOf(vals, { pad: 0.06, clamp: o.clamp });
  const hasEnd = o.series.some((x) => x.endLabel);
  const plot = makePlot({
    container: holder, width: o.width || holder.clientWidth, height: o.height || 250,
    margin: { t: 10, r: hasEnd ? 62 : 14, b: 46, l: 54 }, xDomain: [c0 - 0.5, c1 + 0.5], yDomain,
    label: (o.title || '') + (o.subtitle ? ' ' + o.subtitle : ''),
  });
  const { x, y, iw, ih, root } = plot;
  const xt = congressTicks(c0, c1, iw);
  drawAxes(plot, {
    xTicks: xt, xFmt: (v) => [String(v), String(data.yearOf(v).start_year)], yTitle: o.yTitle, yFmt: o.yFmt, zeroLine: o.zeroLine,
  });
  if (!vals.some(Number.isFinite)) {
    root.appendChild(s('text', { class: 'tick', x: iw / 2, y: ih / 2, 'text-anchor': 'middle' }, t('na', lang)));
  }
  if (o.refY !== undefined) {
    root.appendChild(s('line', { class: 'ref', x1: 0, x2: iw, y1: y(o.refY), y2: y(o.refY) }));
  }
  for (const sr of o.series) {
    if (sr.band) root.appendChild(s('path', { class: 'band', d: bandPath(sr.pts, x, y), fill: sr.color }));
  }
  for (const sr of o.series) {
    root.appendChild(s('path', {
      class: 'line', d: linePath(sr.pts, x, y), stroke: sr.color, 'stroke-width': sr.width || 2,
      'stroke-dasharray': sr.dash || null, fill: 'none',
    }));
    if (sr.markEvery) {
      let d = '';
      sr.pts.forEach((p, i) => { if (Number.isFinite(p.y) && (p.x - c0) % sr.markEvery === 0) d += markerPath(sr.shape || 'circle', x(p.x), y(p.y), 4); });
      root.appendChild(s('path', { d, fill: sr.color, stroke: '#fff', 'stroke-width': 1.5 }));
    }
    // a value whose neighbouring Congresses have none draws nothing as a line: give it a marker (unless markEvery already did)
    const iso = isolatedIdx(sr.pts).filter((i) => !(sr.markEvery && (sr.pts[i].x - c0) % sr.markEvery === 0));
    if (iso.length) {
      let d = '';
      for (const i of iso) d += markerPath(sr.shape || 'circle', x(sr.pts[i].x), y(sr.pts[i].y), 3.5);
      root.appendChild(s('path', { class: 'iso', d, fill: sr.color, stroke: '#fff', 'stroke-width': 1.5 }));
    }
  }
  // right-end labels: spread vertically so they never overlap; leader line when moved more than 4px
  const ends = [];
  for (const sr of o.series) {
    if (!sr.endLabel) continue;
    let last = null;
    for (const p of sr.pts) if (Number.isFinite(p.y)) last = p;
    if (last) ends.push({ sr, px: x(last.x), py: y(last.y) });
  }
  const ys = layoutLabels(ends.map((e) => e.py), { gap: 13, minY: 6, maxY: ih - 6 });
  ends.forEach((e, i) => {
    const ly = ys[i];
    if (Math.abs(ly - e.py) > 4) {
      root.appendChild(s('path', { class: 'leader', d: `M${(e.px + 1).toFixed(1)},${e.py.toFixed(1)}L${(e.px + 5).toFixed(1)},${ly.toFixed(1)}`, stroke: e.sr.color }));
    }
    root.appendChild(s('text', { class: 'endlabel', x: e.px + 6, y: ly + 4, fill: e.sr.textColor || e.sr.color }, e.sr.endLabel));
  });

  // crosshair + tooltip
  const cross = s('line', { class: 'cross', y1: 0, y2: ih, display: 'none' });
  const hit = s('rect', { class: 'hit', x: 0, y: 0, width: iw, height: ih, fill: 'transparent' });
  root.appendChild(cross);
  root.appendChild(hit);
  const lines = (c) => {
    const out = [{ text: congLabel(data, c, lang), strong: true }];
    for (const sr of o.series) {
      const p = sr.pts.find((q) => q.x === c);
      const f = sr.fmt || ((v) => fmtNum(v, 3));
      let txt = p && Number.isFinite(p.y) ? f(p.y) : t('na', lang);
      if (sr.band && p && Number.isFinite(p.lo)) txt += `  [${f(p.lo)} – ${f(p.hi)}]`;
      if (p && Number.isFinite(p.n) && p.n > 0) txt += `  (n=${p.n})`;
      out.push({ party: sr.party, text: `${sr.label}: ${txt}` });
    }
    return out;
  };
  const at = (c, cx, cy) => {
    cross.setAttribute('x1', x(c)); cross.setAttribute('x2', x(c)); cross.setAttribute('display', 'block');
    showTip(lines(c), cx, cy);
  };
  const off = () => { cross.setAttribute('display', 'none'); hideTip(); };
  const toC = (clientX) => {
    const r = plot.svg.getBoundingClientRect();
    const px = (clientX - r.left) * (plot.width / r.width) - plot.m.l;
    return Math.min(c1, Math.max(c0, Math.round(x.invert(px))));
  };
  hit.addEventListener('pointermove', (ev) => at(toC(ev.clientX), ev.clientX, ev.clientY));
  hit.addEventListener('pointerleave', off);
  let kc = null;
  plot.svg.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') { if (ev.key === 'Escape') { kc = null; off(); } return; }
    ev.preventDefault();
    kc = kc === null ? Math.round((c0 + c1) / 2) : Math.min(c1, Math.max(c0, kc + (ev.key === 'ArrowRight' ? 1 : -1)));
    const r = plot.svg.getBoundingClientRect();
    at(kc, r.left + (x(kc) + plot.m.l) * (r.width / plot.width), r.top + r.height * 0.35);
  });
  plot.svg.addEventListener('blur', off);

  if (o.table !== false) {
    const det = h('details', { class: 'tableview' }, h('summary', null, t('table.view', lang)));
    let built = false;
    det.addEventListener('toggle', () => {
      if (!det.open || built) return;
      built = true;
      const f0 = (sr) => sr.fmt || ((v) => fmtNum(v, 3));
      const head = [t('congress', lang)];
      for (const sr of o.series) {
        head.push(sr.label);
        if (sr.band) head.push(sr.label + ' Q1', sr.label + ' Q3');
      }
      const tbl = h('table', { class: 'data' }, h('thead', null, h('tr', null, head.map((x2) => h('th', { scope: 'col' }, x2)))));
      const tb = h('tbody');
      for (let c = c0; c <= c1; c++) {
        const cells = [h('th', { scope: 'row' }, String(c))];
        let any = false;
        for (const sr of o.series) {
          const p = sr.pts.find((q) => q.x === c);
          const f = f0(sr);
          const ok = p && Number.isFinite(p.y);
          if (ok) any = true;
          cells.push(h('td', null, ok ? f(p.y) : ''));
          if (sr.band) cells.push(h('td', null, ok && Number.isFinite(p.lo) ? f(p.lo) : ''), h('td', null, ok && Number.isFinite(p.hi) ? f(p.hi) : ''));
        }
        if (any) tb.appendChild(h('tr', null, cells));
      }
      tbl.appendChild(tb);
      det.appendChild(h('div', { class: 'table-scroll' }, tbl));
    });
    wrap.appendChild(det);
  }
  return wrap;
}
