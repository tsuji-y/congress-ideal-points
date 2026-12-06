// Scatter panel (party markers, hover/click picker, member highlight). Used by distribution (2-D) and compare tabs.
import { h, s, makePlot, drawAxes, markerPath, attachPicker, PARTY } from './dom.js';
import { t } from './i18n.js';
import { memberName, placeLabel, PARTIES } from './data.js';
import { fmtNum, robustRange, padDomain } from './util.js';
import { partyLabel } from './ui.js';

/**
 * o: {container, data, lang, rows:[{icpsr,party,state,district,ch}], xOf(r), yOf(r), xTitle, yTitle,
 *     xDomain, yDomain, title, subtitle, highlight:Set<number>, onPick(icpsr), height, zeroLines, fmtX, fmtY}
 */
export function scatterPanel(o) {
  const { data, lang } = o;
  const fig = h('figure', { class: 'panel' });
  if (o.title) fig.appendChild(h('figcaption', null, h('strong', null, o.title), o.subtitle ? h('span', { class: 'sub' }, ' ' + o.subtitle) : null));
  const holder = h('div', { class: 'plot-holder' });
  fig.appendChild(holder);
  o.container.appendChild(fig);

  const pts = [];
  for (const r of o.rows) {
    const xv = o.xOf(r), yv = o.yOf(r);
    if (Number.isFinite(xv) && Number.isFinite(yv)) pts.push({ r, xv, yv });
  }
  // default axis range ignores extreme outliers (they are drawn hollow at the edge)
  const robustDomain = (vals, clamp) => {
    const rr = robustRange(vals);
    if (!Number.isFinite(rr.lo)) return clamp ? clamp.slice() : [0, 1];
    const d = padDomain(rr.lo, rr.hi, 0.06);
    return clamp ? [Math.max(clamp[0], d[0]), Math.min(clamp[1], d[1])] : d;
  };
  const xDomain = o.xDomain || robustDomain(pts.map((p) => p.xv), o.xClamp);
  const yDomain = o.yDomain || robustDomain(pts.map((p) => p.yv), o.yClamp);
  const plot = makePlot({
    container: holder, width: o.width || holder.clientWidth, height: o.height || 340, margin: { t: 10, r: 14, b: 46, l: 54 },
    xDomain, yDomain, label: o.title || '',
  });
  drawAxes(plot, { xTitle: o.xTitle, yTitle: o.yTitle, zeroLine: o.zeroLines, zeroLineX: o.zeroLines, xGrid: true });
  const { x, y, root } = plot;
  const outOf = (v, d) => v < Math.min(d[0], d[1]) || v > Math.max(d[0], d[1]);
  const edge = (v, f, n) => Math.min(n, Math.max(0, f(v)));
  let nOut = 0;
  const hollow = { D: '', R: '', O: '' };
  const byParty = { D: '', R: '', O: '' };
  const picks = [];
  for (const p of pts) {
    if (outOf(p.xv, xDomain) || outOf(p.yv, yDomain)) {
      const px = edge(p.xv, x, plot.iw), py = edge(p.yv, y, plot.ih);
      hollow[p.r.party] += markerPath(PARTY[p.r.party].shape, px, py, 3.4);
      picks.push({ px, py, p });
      nOut++;
      continue;
    }
    const px = x(p.xv), py = y(p.yv);
    byParty[p.r.party] += markerPath(PARTY[p.r.party].shape, px, py, 3.4);
    picks.push({ px, py, p });
  }
  for (const k of ['O', 'R', 'D']) {
    if (byParty[k]) root.appendChild(s('path', { d: byParty[k], fill: PARTY[k].color, 'fill-opacity': 0.72, stroke: '#fff', 'stroke-width': 0.6 }));
  }
  for (const k of ['O', 'R', 'D']) {
    if (hollow[k]) root.appendChild(s('path', { d: hollow[k], fill: 'none', stroke: PARTY[k].color, 'stroke-width': 1.4 }));
  }
  if (nOut > 0) fig.appendChild(h('p', { class: 'note-out' }, t('out.scatter', lang, { n: nOut })));
  // highlighted members
  if (o.highlight && o.highlight.size) {
    for (const q of picks) {
      if (!o.highlight.has(q.p.r.icpsr)) continue;
      const k = q.p.r.party;
      root.appendChild(s('path', { d: markerPath(PARTY[k].shape, q.px, q.py, 6.5), fill: PARTY[k].color, stroke: '#111', 'stroke-width': 2 }));
      const name = memberName(data, q.p.r.icpsr);
      const right = q.px < plot.iw - 120;
      root.appendChild(s('text', { class: 'halo-label', x: q.px + (right ? 10 : -10), y: q.py - 8, 'text-anchor': right ? 'start' : 'end' }, name));
    }
  }
  const fx = o.fmtX || ((v) => fmtNum(v, 3));
  const fy = o.fmtY || ((v) => fmtNum(v, 3));
  attachPicker({
    plot, points: picks.map((q) => ({ px: q.px, py: q.py, p: q.p })),
    tipLines: (q) => {
      const r = q.p.r;
      return [
        { text: memberName(data, r.icpsr), strong: true },
        { party: r.party, text: `${partyLabel(data, r.party, lang)} · ${placeLabel(r.state, r.district, r.ch)}` },
        { text: `${o.xTitle}: ${fx(q.p.xv)}` },
        ...(o.yIsValue === false ? [] : [{ text: `${o.yTitle}: ${fy(q.p.yv)}` }]),
        ...(o.onPick ? [{ text: t('click.open', lang), muted: true }] : []),
      ];
    },
    onPick: o.onPick ? (q) => o.onPick(q.p.r.icpsr) : null,
  });
  return { fig, pts, plot };
}

export { PARTIES };
