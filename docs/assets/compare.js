// Tab 3: compare two measures in one Congress / chamber.
import { h, legend } from './dom.js';
import { t } from './i18n.js';
import { colOf, rowsAt, memberName, PARTIES } from './data.js';
import { pearson, fmtNum, snapCongress } from './util.js';
import {
  field, measureSelect, dimSelect, radioGroup, congressControl, memberSearch, memberChips, notesBox,
  measureLabel, chamberName, partyLabel, congLabel,
} from './ui.js';
import { scatterPanel } from './scatter.js';

export function correlations(rows, xc, yc) {
  const out = {};
  const sel = (f) => rows.filter(f);
  const calc = (rs) => pearson(rs.map((r) => r[xc]), rs.map((r) => r[yc]));
  out.all = calc(rows);
  out.D = calc(sel((r) => r.party === 'D'));
  out.R = calc(sel((r) => r.party === 'R'));
  return out;
}

/** Congress after an axis measure changes: snapped into the overlap of both measures' coverage (unchanged if empty). */
function snapToOverlap(data, xm, ym, c) {
  const a = data.measureById.get(xm), b = data.measureById.get(ym);
  if (!a || !b) return c;
  return snapCongress(c, Math.max(a.coverage[0], b.coverage[0]), Math.min(a.coverage[1], b.coverage[1]));
}

export function renderCompare(root, ctx) {
  const { data, S, lang, set, openMember } = ctx;
  const mx = data.measureById.get(S.xm), my = data.measureById.get(S.ym);
  const xc = colOf(mx, S.xd), yc = colOf(my, S.yd);
  const c = S.cc, ch = S.cch;

  const ctl = h('div', { class: 'controls' });
  ctl.appendChild(field(t('axis.x', lang), measureSelect({ id: 'cp-xm', data, lang, value: S.xm, onChange: (v) => set({ xm: v, xd: 0, cc: snapToOverlap(data, v, S.ym, c) }) }), 'cp-xm'));
  if (mx.columns.length > 1) ctl.appendChild(field(t('dimension', lang), dimSelect({ id: 'cp-xd', measure: mx, lang, value: S.xd, onChange: (v) => set({ xd: v }) }), 'cp-xd'));
  ctl.appendChild(field(t('axis.y', lang), measureSelect({ id: 'cp-ym', data, lang, value: S.ym, onChange: (v) => set({ ym: v, yd: 0, cc: snapToOverlap(data, S.xm, v, c) }) }), 'cp-ym'));
  if (my.columns.length > 1) ctl.appendChild(field(t('dimension', lang), dimSelect({ id: 'cp-yd', measure: my, lang, value: S.yd, onChange: (v) => set({ yd: v }) }), 'cp-yd'));
  ctl.appendChild(h('div', { class: 'field' }, h('span', { class: 'lab' }, t('chamber', lang)),
    radioGroup({ name: 'cp-ch', value: ch, onChange: (v) => set({ cch: v }), options: [{ value: 'H', label: chamberName('H', lang) }, { value: 'S', label: chamberName('S', lang) }] })));
  root.appendChild(ctl);
  const ctl2 = h('div', { class: 'controls' });
  ctl2.appendChild(h('div', { class: 'field grow' }, h('label', { for: 'cp-c-r' }, t('congress', lang)), congressControl({ id: 'cp-c', data, lang, value: c, onChange: (v) => set({ cc: v }) })));
  ctl2.appendChild(h('div', { class: 'field grow' }, h('label', { for: 'cp-q' }, t('member.highlight', lang)),
    memberSearch({ id: 'cp-q', data, lang, onPick: (id) => set({ chl: S.chl.includes(id) ? S.chl : [...S.chl, id].slice(0, 5) }) }),
    memberChips({ data, lang, ids: S.chl, onRemove: (id) => set({ chl: S.chl.filter((x) => x !== id) }) })));
  root.appendChild(ctl2);

  const layout = h('div', { class: 'layout' });
  const main = h('div', { class: 'main' });
  layout.appendChild(main);
  const ms = mx.id === my.id ? [mx] : [mx, my];
  layout.appendChild(notesBox({ data, lang, measures: ms }));
  root.appendChild(layout);

  main.appendChild(h('div', { class: 'legend-row' }, legend(PARTIES.map((p) => ({ label: partyLabel(data, p, lang), party: p, line: false }))), h('span', { class: 'hint' }, t('dist.hint', lang))));
  for (const mm of ms) {
    if (c < mm.coverage[0] || c > mm.coverage[1]) main.appendChild(h('p', { class: 'warn' }, `${measureLabel(mm, lang)}: ` + t('out.of.coverage', lang, { a: mm.coverage[0], b: mm.coverage[1] })));
  }
  const rows = rowsAt(data, ch, c, [...new Set([xc, yc])]);
  const cell = h('div', { class: 'cell wide' });
  main.appendChild(cell);
  scatterPanel({
    container: cell, data, lang, rows, xOf: (r) => r[xc], yOf: (r) => r[yc], xTitle: measureLabel(mx, lang, S.xd), yTitle: measureLabel(my, lang, S.yd),
    zeroLines: mx.kind === 'position' && my.kind === 'position', title: `${chamberName(ch, lang)} · ${congLabel(data, c, lang)}`,
    xClamp: mx.kind === 'percent' ? [0, 100] : undefined, yClamp: my.kind === 'percent' ? [0, 100] : undefined,
    highlight: new Set(S.chl), onPick: openMember, width: cell.clientWidth, height: 440,
    fmtX: mx.kind === 'percent' ? (v) => fmtNum(v, 1) + '%' : undefined, fmtY: my.kind === 'percent' ? (v) => fmtNum(v, 1) + '%' : undefined,
  });

  const present = new Set(rows.filter((r) => Number.isFinite(r[xc]) && Number.isFinite(r[yc])).map((r) => r.icpsr));
  for (const id of S.chl) {
    if (!present.has(id)) main.appendChild(h('p', { class: 'hint' }, memberName(data, id) + ': ' + t('cmp.nohl', lang)));
  }
  const cor = correlations(rows, xc, yc);
  const tbl = h('table', { class: 'data cor' },
    h('caption', null, t('cor.title', lang)),
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, ''), h('th', { scope: 'col' }, 'r'), h('th', { scope: 'col' }, 'n'))),
    h('tbody', null,
      corRow(t('cor.all', lang), cor.all),
      corRow(partyLabel(data, 'D', lang), cor.D, 'D'),
      corRow(partyLabel(data, 'R', lang), cor.R, 'R')));
  main.appendChild(tbl);
  if (mx.between_party === false || my.between_party === false) main.appendChild(h('p', { class: 'hint' }, t('cor.bp.note', lang)));
}

function corRow(label, o, party) {
  return h('tr', null, h('th', { scope: 'row' }, party ? h('span', { class: 'sym-' + party }, label) : label),
    h('td', null, Number.isFinite(o.r) ? fmtNum(o.r, 3) : '–'), h('td', null, String(o.n)));
}
