// Tab 1: time series by Congress.
import { h } from './dom.js';
import { PARTY, PARTY_TEXT } from './dom.js';
import { t } from './i18n.js';
import { L, colOf, vcol, measureCoverage, statsFor, memberName, CHAMBERS } from './data.js';
import { MAX_OVERLAY, effectivePeriod } from './state.js';
import { fmtNum } from './util.js';
import {
  field, selectEl, measureSelect, dimSelect, radioGroup, checkbox, memberSearch, memberChips, notesBox,
  measureLabel, chamberName, partyLabel, procNote,
} from './ui.js';
import { linePanel } from './lineplot.js';

// styles for overlaid measures (gap statistic) and chamber series; never color alone: dash + marker too
const MSTYLE = [
  { color: '#5b3f8c', dash: '', shape: 'circle' },
  { color: '#00897b', dash: '7 4', shape: 'square' },
  { color: '#a86a00', dash: '2 3', shape: 'diamond' },
];
const CHSTYLE = { H: { color: '#2b3445', dash: '', shape: 'circle' }, S: { color: '#5e6b80', dash: '7 4', shape: 'square' } };
const MEMSTYLE = [
  { color: '#1d2433', dash: '', shape: 'square' },
  { color: '#6b4f1d', dash: '8 3', shape: 'circle' },
  { color: '#3d4b63', dash: '2 3', shape: 'diamond' },
  { color: '#1d2433', dash: '8 3 2 3', shape: 'triangle' },
  { color: '#6b4f1d', dash: '1 3', shape: 'square' },
];

export function valueFmt(kind) {
  if (kind === 'percent') return (v) => fmtNum(v, 1) + '%';
  return (v) => fmtNum(v, 3);
}

/** Value formatter and axis title for a chamber-level series unit. */
export function unitFmt(unit) {
  if (unit === 'percent') return (v) => fmtNum(v, 1) + '%';
  if (unit === 'points') return (v) => fmtNum(v, 1);
  if (unit === 'sd') return (v) => fmtNum(v, 2);
  if (unit === 'count') return (v) => fmtNum(v, 0);
  return (v) => fmtNum(v, 3);
}

/** Party statistic series for one column in one chamber. stat: band|mean|sd */
export function partyPoints(data, ch, col, stat, party, from = -Infinity, to = Infinity) {
  const st = statsFor(data, ch, col);
  return data.congresses.filter((c) => c >= from && c <= to).map((c) => {
    const e = st.get(c);
    const q = e && e[party];
    if (!q || q.n === 0) return { x: c, y: NaN };
    if (stat === 'mean') return { x: c, y: q.mean, n: q.n };
    if (stat === 'sd') return { x: c, y: q.sd, n: q.n };
    return { x: c, y: q.med, lo: q.q1, hi: q.q3, n: q.n };
  });
}

/** Difference of party medians (R - D); index: first congress with a value inside [from, to] = 100. */
export function gapPoints(data, ch, col, index, from = -Infinity, to = Infinity) {
  const st = statsFor(data, ch, col);
  const pts = data.congresses.filter((c) => c >= from && c <= to).map((c) => {
    const e = st.get(c);
    if (!e || e.D.n === 0 || e.R.n === 0) return { x: c, y: NaN };
    return { x: c, y: e.R.med - e.D.med, n: e.D.n + e.R.n };
  });
  if (!index) return { pts, baseCongress: null };
  const first = pts.find((p) => Number.isFinite(p.y));
  if (!first || Math.abs(first.y) < 1e-9) return { pts: pts.map((p) => ({ x: p.x, y: NaN })), baseCongress: null };
  return { pts: pts.map((p) => ({ x: p.x, y: Number.isFinite(p.y) ? (p.y / first.y) * 100 : NaN, n: p.n })), baseCongress: first.x };
}

/** Coverage of a measure: meta coverage, else first/last Congress with a value in either chamber. */
export function measureRange(data, m) {
  if (Array.isArray(m.coverage) && m.coverage.length === 2) return m.coverage;
  let lo = Infinity, hi = -Infinity;
  for (const ch of CHAMBERS) for (const col of m.columns) {
    for (const [c, e] of statsFor(data, ch, col)) if (e.ALL.n > 0) { lo = Math.min(lo, c); hi = Math.max(hi, c); }
  }
  return Number.isFinite(lo) ? [lo, hi] : [data.meta.congress_min, data.meta.congress_max];
}

export function memberPoints(data, ch, col, icpsr, from = -Infinity, to = Infinity) {
  const s = data.scores[ch];
  const rows = (data.memberRows.get(icpsr) || []).filter((r) => r.ch === ch);
  const byC = new Map(rows.map((r) => [r.congress, s.cols[col][r.i]]));
  return data.congresses.filter((c) => c >= from && c <= to).map((c) => ({ x: c, y: byC.has(c) ? byC.get(c) : NaN }));
}

export function renderTimeseries(root, ctx) {
  const { data, S, lang, set } = ctx;
  const meta = data.meta;
  const v = S.proc; // 'in': all roll calls, 'ex': procedural votes excluded (columns carry the @noproc suffix)
  const m = data.measureById.get(S.tm);
  const gapOk = m.between_party;
  const stat = S.tstat === 'gap' && !gapOk ? 'band' : S.tstat;
  const chambers = S.tch === 'B' ? CHAMBERS : [S.tch];
  const lbl = (mm) => measureLabel(mm, lang, S.td);

  const measuresShown = [m];
  if (stat === 'gap') for (const id of S.tms) { const mm = data.measureById.get(id); if (mm && mm.between_party && mm.id !== m.id && measuresShown.length < MAX_OVERLAY) measuresShown.push(mm); }
  const covOf = (mm) => measureCoverage(data, mm, v) || [meta.congress_min, meta.congress_max]; // the version's range (both chambers)
  const [from, to] = effectivePeriod(S, meta, v === 'ex' ? covOf(m) : measureRange(data, m)); // main measure's coverage unless tfrom/tto are in the URL
  const cov = [Math.min(...measuresShown.map((x) => covOf(x)[0])), Math.max(...measuresShown.map((x) => covOf(x)[1]))];

  /* ---- controls ---- */
  const ctl = h('div', { class: 'controls' });
  ctl.appendChild(field(t('measure', lang), measureSelect({ id: 'ts-m', data, lang, value: S.tm, onChange: (v) => set({ tm: v, tms: S.tms.filter((x) => x !== v) }) }), 'ts-m'));
  if (m.columns.length > 1) ctl.appendChild(field(t('dimension', lang), dimSelect({ id: 'ts-d', measure: m, lang, value: S.td, onChange: (v) => set({ td: v }) }), 'ts-d'));
  ctl.appendChild(h('div', { class: 'field' }, h('span', { class: 'lab', id: 'ts-ch-l' }, t('chamber', lang)),
    radioGroup({ name: 'ts-ch', value: S.tch, onChange: (v) => set({ tch: v }), options: [
      { value: 'H', label: chamberName('H', lang) }, { value: 'S', label: chamberName('S', lang) }, { value: 'B', label: t('chamber.B', lang) }] })));
  ctl.appendChild(field(t('stat', lang), selectEl({
    id: 'ts-s', value: stat, onChange: (v) => set({ tstat: v }),
    options: [
      { value: 'band', label: t('stat.band', lang) }, { value: 'mean', label: t('stat.mean', lang) },
      ...(gapOk ? [{ value: 'gap', label: t('stat.gap', lang) }] : []),
      { value: 'sd', label: t('stat.sd', lang) },
    ],
  }), 'ts-s'));
  if (stat === 'gap') {
    ctl.appendChild(h('div', { class: 'field' }, checkbox({ id: 'ts-idx', checked: S.tidx, label: t('stat.index', lang), onChange: (v) => set({ tidx: v }) })));
    const sel = new Set(S.tms);
    const full = sel.size >= MAX_OVERLAY - 1;
    const box = h('fieldset', { class: 'overlay' }, h('legend', null, t('overlay', lang) + ' (' + t('overlay.max', lang, { n: MAX_OVERLAY }) + ')'));
    for (const mm of meta.measures) {
      if (!mm.between_party || mm.id === S.tm) continue;
      box.appendChild(checkbox({
        id: 'ts-o-' + mm.id, checked: sel.has(mm.id), disabled: !sel.has(mm.id) && full, label: L(mm.label, lang),
        onChange: (v) => set({ tms: v ? [...S.tms, mm.id] : S.tms.filter((x) => x !== mm.id) }),
      }));
    }
    ctl.appendChild(box);
  }
  root.appendChild(ctl);
  // period
  const cOpts = data.congresses.map((c) => ({ value: c, label: lang === 'ja' ? `第${c}議会（${data.yearOf(c).start_year}）` : `${c} (${data.yearOf(c).start_year})` }));
  const per = h('div', { class: 'controls' },
    field(t('period.from', lang), selectEl({ id: 'ts-from', value: from, options: cOpts, onChange: (v) => set({ tfrom: Number(v), tto: Math.max(Number(v), to) }) }), 'ts-from'),
    field(t('period.to', lang), selectEl({ id: 'ts-to', value: to, options: cOpts, onChange: (v) => set({ tto: Number(v), tfrom: Math.min(Number(v), from) }) }), 'ts-to'),
    h('div', { class: 'field' }, h('span', { class: 'lab' }, t('period', lang)),
      h('span', { class: 'btnrow' },
        h('button', { type: 'button', class: 'btn', id: 'ts-all', onclick: () => set({ tfrom: meta.congress_min, tto: meta.congress_max }) }, t('period.all', lang)),
        h('button', { type: 'button', class: 'btn', id: 'ts-fit', onclick: () => set({ tfrom: Math.max(meta.congress_min, cov[0]), tto: Math.min(meta.congress_max, cov[1]) }) }, t('period.fit', lang)))));
  root.appendChild(per);
  const ctl2 = h('div', { class: 'controls' });
  if (meta.chamber_series && meta.chamber_series.length) {
    // closed unless a series is selected; the user's own open/close choice is kept for this page view
    const open = ctx.session.seriesOpen !== undefined ? ctx.session.seriesOpen : S.tcs.length > 0;
    const box = h('details', { class: 'overlay series-pick', open }, h('summary', null, t('series.pick', lang) + ' — ' + t('series.count', lang, { n: S.tcs.length, m: meta.chamber_series.length })));
    box.querySelector('summary').addEventListener('click', () => { ctx.session.seriesOpen = !box.open; });
    for (const sr of meta.chamber_series) {
      box.appendChild(checkbox({
        id: 'ts-c-' + sr.id, checked: S.tcs.includes(sr.id), label: L(sr.label, lang),
        onChange: (v) => set({ tcs: v ? [...S.tcs, sr.id] : S.tcs.filter((x) => x !== sr.id) }),
      }));
    }
    ctl2.appendChild(box);
  }
  const canOverlayMembers = stat === 'band' || stat === 'mean';
  if (canOverlayMembers) {
    ctl2.appendChild(h('div', { class: 'field grow' }, h('label', { for: 'ts-q' }, t('member.overlay', lang)),
      memberSearch({ id: 'ts-q', data, lang, onPick: (id) => set({ thl: S.thl.includes(id) ? S.thl : [...S.thl, id].slice(0, 5) }) }),
      memberChips({ data, lang, ids: S.thl, onRemove: (id) => set({ thl: S.thl.filter((x) => x !== id) }) })));
  } else if (S.thl.length) {
    ctl2.appendChild(h('p', { class: 'hint' }, t('member.overlay.off', lang)));
  }
  root.appendChild(ctl2);

  /* ---- layout ---- */
  const layout = h('div', { class: 'layout' });
  const main = h('div', { class: 'main' });
  layout.appendChild(main);
  root.appendChild(layout);

  layout.appendChild(notesBox({ data, lang, measures: measuresShown, v }));

  const grid = h('div', { class: 'panels cols-' + chambers.length });
  main.appendChild(grid);
  const xDomain = [from, to];
  const partyKeys = ['D', 'R'];

  // build panel specs first so chambers of one measure share a y-domain
  const specs = [];
  if (stat === 'gap') {
    const idx = S.tidx;
    const each = measuresShown.map((mm, k) => ({ mm, k, col: colOf(mm, S.td, v) }));
    const groups = idx ? [each] : each.map((e) => [e]);
    for (const grp of groups) {
      for (const ch of chambers) {
        const series = grp.map((e) => {
          const g = gapPoints(data, ch, e.col, idx, from, to);
          const stl = MSTYLE[e.k];
          const baseTxt = idx ? (g.baseCongress ? ` (${t('index.base', lang, { c: g.baseCongress })})` : ` (${t('na', lang)})`) : '';
          return { id: e.mm.id, label: measureLabel(e.mm, lang, S.td) + baseTxt, pts: g.pts, color: stl.color, dash: stl.dash, shape: stl.shape, markEvery: idx ? 8 : 0, fmt: idx ? (v) => fmtNum(v, 1) : valueFmt(e.mm.kind), width: 2.2 };
        });
        const title = (idx ? t('stat.gap', lang) : lbl(grp[0].mm)) + ' · ' + chamberName(ch, lang);
        specs.push({
          key: idx ? 'idx' : grp[0].mm.id, ch, series, title,
          subtitle: idx ? t('stat.index.sub', lang) : t('stat.gap.sub', lang),
          yTitle: idx ? t('index.axis', lang) : (grp[0].mm.kind === 'percent' ? t('gap.axis.pct', lang) : t('gap.axis', lang)),
          refY: idx ? 100 : undefined, includeZero: !idx, zeroLine: !idx,
          legendItems: series.map((x) => ({ label: x.label, color: x.color, dash: x.dash, shape: x.shape })),
        });
      }
    }
  } else {
    const col = colOf(m, S.td, v);
    for (const ch of chambers) {
      const series = [];
      const band = stat === 'band';
      for (const p of partyKeys) {
        const pts = partyPoints(data, ch, col, stat, p, from, to);
        series.push({
          id: p, party: p, label: partyLabel(data, p, lang) + ' ' + t(stat === 'band' ? 'median' : stat === 'mean' ? 'mean' : 'sdev', lang), pts, color: PARTY[p].color, dash: PARTY[p].dash, band,
          endLabel: partyLabel(data, p, lang), textColor: PARTY_TEXT[p], fmt: stat === 'sd' ? (v) => fmtNum(v, m.kind === 'percent' ? 1 : 3) : valueFmt(m.kind),
        });
      }
      if (canOverlayMembers) {
        S.thl.forEach((id, i) => {
          const stl = MEMSTYLE[i % MEMSTYLE.length];
          const pts = memberPoints(data, ch, col, id, from, to);
          if (!pts.some((p) => Number.isFinite(p.y))) return;
          series.push({ id: 'm' + id, label: memberName(data, id), pts, color: stl.color, dash: stl.dash, shape: stl.shape, markEvery: 4, width: 2.4, fmt: valueFmt(m.kind) });
        });
      }
      const sdNote = stat === 'sd' ? t('stat.sd.sub', lang) : stat === 'band' ? t('stat.band.sub', lang) : t('stat.mean.sub', lang);
      specs.push({
        key: m.id, ch, series, title: lbl(m) + ' · ' + chamberName(ch, lang), subtitle: sdNote,
        yTitle: lbl(m), includeZero: stat === 'sd', zeroLine: m.kind === 'position' && stat !== 'sd',
        clamp: m.kind === 'percent' && stat !== 'sd' ? [0, 100] : undefined,
        legendItems: series.map((x) => (x.party
          ? { label: x.label, party: x.party }
          : { label: x.label, color: x.color, dash: x.dash, shape: x.shape })),
      });
    }
  }
  // share y-domain between chambers of the same measure
  const dom = new Map();
  for (const sp of specs) {
    if (sp.yDomain) continue;
    const vs = [];
    for (const sr of sp.series) for (const p of sr.pts) { vs.push(p.y); if (sr.band) vs.push(p.lo, p.hi); }
    if (sp.includeZero) vs.push(0);
    if (sp.refY !== undefined) vs.push(sp.refY);
    const f = vs.filter(Number.isFinite);
    if (!f.length) continue;
    const cur = dom.get(sp.key);
    const lo = Math.min(...f), hi = Math.max(...f);
    dom.set(sp.key, cur ? [Math.min(cur[0], lo), Math.max(cur[1], hi)] : [lo, hi]);
  }
  for (const sp of specs) {
    let yd = sp.yDomain;
    if (!yd && dom.has(sp.key)) {
      const [lo, hi] = dom.get(sp.key); const p = (hi - lo || 1) * 0.06; yd = [lo - p, hi + p];
      if (sp.includeZero && lo >= 0) yd[0] = Math.min(0, lo);
      if (sp.clamp) yd = [Math.max(sp.clamp[0], yd[0]), Math.min(sp.clamp[1], yd[1])];
    }
    const cell = h('div', { class: 'cell' });
    grid.appendChild(cell);
    linePanel({ container: cell, data, lang, xDomain, yDomain: yd, series: sp.series, title: sp.title, subtitle: sp.subtitle, yTitle: sp.yTitle, refY: sp.refY, includeZero: sp.includeZero, zeroLine: sp.zeroLine, clamp: sp.clamp, legendItems: sp.legendItems, width: cell.clientWidth });
  }
  if (stat !== 'gap' && S.tidx) { /* index option only applies to the gap statistic */ }

  /* ---- chamber-level series (chamber_congress.csv) ---- */
  const picked = S.tcs.map((id) => data.seriesById.get(id)).filter(Boolean);
  if (picked.length) {
    main.appendChild(h('h3', { class: 'subhead' }, t('series.title', lang)));
    const g2 = h('div', { class: 'panels cols-' + Math.min(2, picked.length) });
    main.appendChild(g2);
    for (const sr of picked) {
      const f = unitFmt(sr.unit);
      const zeroU = sr.unit === 'points' || sr.unit === 'sd' || sr.unit === 'count';
      const series = chambers.map((ch) => {
        const stl = CHSTYLE[ch];
        const map = data.chamberCongress[ch];
        return {
          id: ch, label: chamberName(ch, lang), endLabel: chamberName(ch, lang), textColor: stl.color, color: stl.color, dash: stl.dash, shape: stl.shape, markEvery: 8, width: 2.2, fmt: f,
          pts: data.congresses.filter((c) => c >= from && c <= to).map((c) => { const e = map.get(c); const val = e ? e[vcol(sr.id, v)] : NaN; return { x: c, y: Number.isFinite(val) ? val : NaN, n: e ? e[vcol('n_members', v)] : NaN }; }),
        };
      });
      const cell = h('div', { class: 'cell' });
      g2.appendChild(cell);
      linePanel({
        container: cell, data, lang, xDomain, series, title: L(sr.label, lang), subtitle: L(sr.desc, lang),
        yTitle: sr.unit === 'percent' ? '%' : t('unit.' + sr.unit, lang), clamp: sr.unit === 'percent' ? [0, 100] : undefined, includeZero: zeroU, zeroLine: zeroU,
        legendItems: series.map((x) => ({ label: x.label, color: x.color, dash: x.dash, shape: x.shape })), width: cell.clientWidth,
      });
    }
  }
  if (v === 'ex') main.appendChild(procNote(data, lang));
}
