// Tab 2: distribution within a Congress (House and Senate side by side).
import { h, s, makePlot, drawAxes, markerPath, attachPicker, PARTY, PARTY_TEXT, legend } from './dom.js';
import { t } from './i18n.js';
import { L, rowsAt, fixedHistAxis, fixedHistMax, fixedScatterAxis, memberName, placeLabel, vcol, measureCoverage, hasCell, variantHasCongress, variantInfo, PARTIES, CHAMBERS } from './data.js';
import { histogram, median, niceTicks, fmtNum, snapCongress } from './util.js';
import { field, measureSelect, radioGroup, congressControl, notesBox, measureLabel, chamberName, partyLabel, congLabel, procNote } from './ui.js';
import { scatterPanel } from './scatter.js';

export function renderDistribution(root, ctx) {
  const { data, S, lang, set, openMember } = ctx;
  const m = data.measureById.get(S.dm);
  const c = S.dc;
  const v = S.proc; // 'in': all roll calls, 'ex': procedural votes excluded (columns carry the @noproc suffix)
  const cov = measureCoverage(data, m, v); // the version's range (both chambers); null when it has no value at all
  const inRange = !!cov && c >= cov[0] && c <= cov[1];

  const ctl = h('div', { class: 'controls' });
  ctl.appendChild(field(t('measure', lang), measureSelect({ id: 'ds-m', data, lang, value: S.dm, onChange: (id) => set({ dm: id, dc: snapToCoverage(data, id, c, v) }) }), 'ds-m'));
  ctl.appendChild(h('div', { class: 'field grow' }, h('label', { for: 'ds-c-r' }, t('congress', lang)), congressControl({ id: 'ds-c', data, lang, value: c, onChange: (v) => set({ dc: v }) })));
  if (m.columns.length > 1) {
    ctl.appendChild(h('div', { class: 'field' }, h('span', { class: 'lab' }, t('dist.view', lang)),
      radioGroup({ name: 'ds-v', value: S.dv, onChange: (v) => set({ dv: v }), options: ['sc', 'h1', 'h2'].map((k) => ({ value: k, label: t('dist.view.' + k, lang) })) })));
  }
  root.appendChild(ctl);

  const layout = h('div', { class: 'layout' });
  const main = h('div', { class: 'main' });
  layout.appendChild(main);
  layout.appendChild(notesBox({ data, lang, measures: [m], v }));
  root.appendChild(layout);

  main.appendChild(h('div', { class: 'legend-row' },
    legend(PARTIES.map((p) => ({ label: partyLabel(data, p, lang), party: p }))),
    h('span', { class: 'hint' }, t('dist.hint', lang))));
  main.appendChild(h('p', { class: 'hint' }, t(m.columns.length === 2 && S.dv === 'sc' ? 'axis.fixed' : 'axis.fixed.hist', lang) + (variantInfo(data.meta) ? ' ' + t('axis.fixed.variant', lang) : '')));
  if (!inRange && cov) main.appendChild(h('p', { class: 'warn' }, t('out.of.coverage', lang, { a: cov[0], b: cov[1] })));

  const cols = m.columns.map((col) => vcol(col, v));
  const rowsBy = {};
  for (const ch of CHAMBERS) rowsBy[ch] = rowsAt(data, ch, c, cols);
  const grid = h('div', { class: 'panels cols-2' });
  main.appendChild(grid);
  // in the version without procedural votes a chamber may have no classification, or no value for this measure
  const missing = (ch) => (v !== 'ex' ? null : !variantHasCongress(data, ch, c) ? 'proc.nocell' : !hasCell(data, m, v, ch, c) ? 'proc.nomeasure' : null);
  const emptyCell = (cell, ch, key) => cell.appendChild(h('figure', { class: 'panel' },
    h('figcaption', null, h('strong', null, `${chamberName(ch, lang)} · ${congLabel(data, c, lang)}`)), h('p', { class: 'warn' }, t(key, lang))));
  if (v === 'ex') main.appendChild(procNote(data, lang));

  if (cols.length === 2 && S.dv === 'sc') {
    const xd = fixedScatterAxis(data, m, cols[0]), yd = fixedScatterAxis(data, m, cols[1]); // same for every Congress
    for (const ch of CHAMBERS) {
      const cell = h('div', { class: 'cell' });
      grid.appendChild(cell);
      if (missing(ch)) { emptyCell(cell, ch, missing(ch)); continue; }
      const n = rowsBy[ch].filter((r) => Number.isFinite(r[cols[0]]) && Number.isFinite(r[cols[1]])).length;
      scatterPanel({
        container: cell, data, lang, rows: rowsBy[ch], xOf: (r) => r[cols[0]], yOf: (r) => r[cols[1]],
        xTitle: measureLabel(m, lang, 0), yTitle: measureLabel(m, lang, 1), xDomain: xd, yDomain: yd, zeroLines: m.kind === 'position',
        title: `${chamberName(ch, lang)} · ${congLabel(data, c, lang)}`, subtitle: `n = ${n}`, onPick: openMember, width: cell.clientWidth, height: 360,
      });
    }
    return;
  }

  // 1-D: shared x-domain over both chambers; counts per chamber
  const dim = cols.length === 2 && S.dv === 'h2' ? 1 : 0;
  const col = cols[dim];
  const [x0, x1] = fixedHistAxis(data, m, col); // same for every Congress; extreme outliers do not stretch the axis
  const nb = m.kind === 'percent' ? 25 : 32; // percent: bins 4 points wide over [0, 100]
  for (const ch of CHAMBERS) {
    const cell = h('div', { class: 'cell' });
    grid.appendChild(cell);
    if (missing(ch)) { emptyCell(cell, ch, missing(ch)); continue; }
    histPanel(cell, { data, lang, ch, rows: rowsBy[ch], col, dim, m, x0, x1, nb, c, openMember, ymax: Math.max(1, fixedHistMax(data, m, ch, col, x0, x1, nb)) });
  }
}

/** Congress to show after the measure changes: snapped into the new measure's coverage (nearest Congress). */
function snapToCoverage(data, measureId, c, v) {
  const m = data.measureById.get(measureId);
  const cov = m && measureCoverage(data, m, v);
  return cov ? snapCongress(c, cov[0], cov[1]) : c;
}

function histPanel(container, o) {
  const { data, lang, ch, rows, col, m, x0, x1, nb } = o;
  const fig = h('figure', { class: 'panel' });
  const byP = { D: [], R: [], O: [] };
  for (const r of rows) if (Number.isFinite(r[col])) byP[r.party].push(r);
  const nTot = byP.D.length + byP.R.length + byP.O.length;
  const meds = {};
  for (const p of PARTIES) meds[p] = byP[p].length ? median(byP[p].map((r) => r[col])) : NaN;
  const fmtv = (v) => (m.kind === 'percent' ? fmtNum(v, 1) + '%' : fmtNum(v, 3));
  fig.appendChild(h('figcaption', null, h('strong', null, `${chamberName(ch, lang)} · ${congLabel(data, o.c, lang)}`), h('span', { class: 'sub' }, ` n = ${nTot}`)));
  if (nTot > 0) {
    fig.appendChild(h('p', { class: 'meds' }, t('median', lang) + ': ',
      ['D', 'R', 'O'].filter((p) => byP[p].length).map((p) => h('span', { class: 'med', style: `color:${PARTY_TEXT[p]}` }, `${PARTY[p].symbol} ${partyLabel(data, p, lang)} ${fmtv(meds[p])}`))));
  }
  const holder = h('div', { class: 'plot-holder' });
  fig.appendChild(holder);
  container.appendChild(fig);

  const counts = {};
  for (const p of PARTIES) counts[p] = histogram(byP[p].map((r) => r[col]), x0, x1, nb);
  const ymax = o.ymax; // fixed over all Congresses, per chamber
  const height = 330, rugH = 42, mt = 10, mb = 46;
  const histH = height - mt - mb - rugH;
  // y domain such that 0 maps to the top of the rug band
  const yMin = -ymax * 1.06 * (rugH / histH);
  const plot = makePlot({
    container: holder, width: holder.clientWidth, height, margin: { t: mt, r: 14, b: mb, l: 50 },
    xDomain: [x0, x1], yDomain: [yMin, ymax * 1.06], label: `${chamberName(ch, lang)} ${congLabel(data, o.c, lang)}`,
  });
  const { x, y, iw, ih, root } = plot;
  const yt = niceTicks(0, ymax, 4);
  drawAxes(plot, { yTicks: yt, xTitle: measureLabel(m, lang, o.dim), yTitle: t('count', lang), zeroLine: false });
  root.appendChild(s('line', { class: 'axis', x1: 0, x2: iw, y1: y(0), y2: y(0) }));
  const bw = (x1 - x0) / nb;
  for (const p of ['O', 'R', 'D']) {
    let d = '';
    counts[p].forEach((n, i) => {
      if (!n) return;
      const xa = x(x0 + i * bw), xb = x(x0 + (i + 1) * bw);
      d += `M${xa.toFixed(1)},${y(0).toFixed(1)}V${y(n).toFixed(1)}H${xb.toFixed(1)}V${y(0).toFixed(1)}Z`;
    });
    if (d) root.appendChild(s('path', { d, fill: PARTY[p].color, 'fill-opacity': 0.34, stroke: PARTY[p].color, 'stroke-width': 1.4, 'stroke-linejoin': 'round' }));
  }
  const top = y(ymax * 1.06);
  for (const p of PARTIES) {
    if (!Number.isFinite(meds[p])) continue;
    root.appendChild(s('line', { x1: x(meds[p]), x2: x(meds[p]), y1: top, y2: y(0), stroke: PARTY_TEXT[p], 'stroke-width': 1.8, 'stroke-dasharray': PARTY[p].dash || null }));
  }
  // rug: one row per party, shape = party
  const picks = [];
  let nOut = 0, nLo = 0, nHi = 0, outMin = Infinity, outMax = -Infinity;
  const rowY = (k) => y(0) + (rugH / 3) * (k + 0.5) + 2;
  PARTIES.forEach((p, k) => {
    let d = '';
    for (const r of byP[p]) {
      const v = r[col], py = rowY(k);
      if (v < x0 || v > x1) {
        // outside the axis: triangle pointing outward, drawn at the edge (tip on the edge)
        const left = v < x0, px = left ? 0 : iw, a = 3.6, dir = left ? 1 : -1;
        d += `M${px},${py}L${px + dir * 2 * a},${py - a}L${px + dir * 2 * a},${py + a}Z`;
        nOut++; if (left) { nLo++; outMin = Math.min(outMin, v); } else { nHi++; outMax = Math.max(outMax, v); }
        picks.push({ px, py, r });
        continue;
      }
      const px = x(v);
      d += markerPath(PARTY[p].shape, px, py, 2.6);
      picks.push({ px, py, r });
    }
    if (d) root.appendChild(s('path', { d, fill: PARTY[p].color, 'fill-opacity': 0.6 }));
  });
  attachPicker({
    plot, points: picks, maxDist: 9,
    tipLines: (q) => [
      { text: memberName(data, q.r.icpsr), strong: true },
      { party: q.r.party, text: `${partyLabel(data, q.r.party, lang)} · ${placeLabel(q.r.state, q.r.district, q.r.ch)}` },
      { text: `${measureLabel(m, lang, o.dim)}: ${fmtv(q.r[col])}` },
      { text: t('click.open', lang), muted: true },
    ],
    onPick: (q) => o.openMember(q.r.icpsr),
  });
  if (nOut > 0) {
    const key = nLo && nHi ? 'out.axis.both' : nLo ? 'out.axis.lo' : 'out.axis.hi';
    fig.appendChild(h('p', { class: 'note-out' }, t(key, lang, { n: nOut, min: fmtv(outMin), max: fmtv(outMax) })));
  }
}
