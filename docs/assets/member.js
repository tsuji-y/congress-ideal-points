// Tab 4: member search and profile.
import { h, legend, PARTY, PARTY_TEXT } from './dom.js';
import { t } from './i18n.js';
import { L, searchMembers, memberSummary, statsFor, memberName, placeLabel, vcol } from './data.js';
import { toCSV, fmtNum } from './util.js';
import { measureLabel, chamberName, partyLabel, procNote } from './ui.js';
import { linePanel } from './lineplot.js';

const INK = '#1d2433';

/** CSV of one member's rows; v = 'ex' writes the values without procedural votes, under the column names with the @noproc suffix. */
export function memberCSV(data, icpsr, v = 'in') {
  const cols = [];
  for (const m of data.meta.measures) for (const c of m.columns) cols.push(vcol(c, v));
  const rows = [['congress', 'chamber', 'icpsr', 'name', 'party_code', 'state', 'district', ...cols]];
  const name = memberName(data, icpsr);
  for (const r of data.memberRows.get(icpsr) || []) {
    const s = data.scores[r.ch];
    rows.push([r.congress, r.ch, icpsr, name, s.partyCode[r.i], s.state[r.i], s.district[r.i],
      ...cols.map((c) => { const v = s.cols[c][r.i]; return Number.isFinite(v) ? String(+v.toFixed(4)) : ''; })]);
  }
  return toCSV(rows);
}

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = h('a', { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderMember(root, ctx) {
  const { data, S, lang, set } = ctx;
  const v = S.proc; // 'in': all roll calls, 'ex': procedural votes excluded (columns carry the @noproc suffix)
  // search area
  const q = ctx.session.memq || '';
  const input = h('input', { type: 'search', id: 'mem-q', class: 'search wide', value: q, autocomplete: 'off', placeholder: t('search.placeholder', lang) });
  const results = h('div', { class: 'results', id: 'mem-results' });
  const ctl = h('div', { class: 'controls' }, h('div', { class: 'field grow' }, h('label', { for: 'mem-q' }, t('member.search', lang)), input));
  root.appendChild(ctl);
  root.appendChild(results);

  const drawResults = () => {
    ctx.session.memq = input.value;
    while (results.firstChild) results.removeChild(results.firstChild);
    const list = searchMembers(data, input.value, 60);
    if (!input.value.trim()) { results.appendChild(h('p', { class: 'hint' }, t('member.hint', lang))); return; }
    if (!list.length) { results.appendChild(h('p', { class: 'hint' }, t('search.none', lang))); return; }
    const tb = h('tbody');
    for (const r of list) {
      tb.appendChild(h('tr', { class: r.icpsr === S.mem ? 'sel' : '' },
        h('th', { scope: 'row' }, h('button', { type: 'button', class: 'linkbtn', onclick: () => set({ mem: r.icpsr }) }, r.name)),
        h('td', null, r.state),
        h('td', null, h('span', { style: `color:${PARTY[r.party].color}`, 'aria-hidden': 'true' }, PARTY[r.party].symbol + ' '), partyLabel(data, r.party, lang)),
        h('td', null, `${r.first}–${r.last}`),
        h('td', null, r.chambers.map((c) => chamberName(c, lang)).join(' / '))));
    }
    results.appendChild(h('div', { class: 'table-scroll' }, h('table', { class: 'data cands-table' },
      h('caption', null, t('member.cands', lang, { n: list.length }) + (list.length >= 60 ? ' ' + t('member.cands.more', lang) : '')),
      h('thead', null, h('tr', null, ['member.name', 'state', 'party', 'member.range', 'chamber'].map((k) => h('th', { scope: 'col' }, t(k, lang))))), tb)));
  };
  input.addEventListener('input', drawResults);
  drawResults();

  if (!S.mem || !data.memberRows.has(S.mem)) {
    if (S.mem) root.appendChild(h('p', { class: 'warn' }, t('member.notfound', lang)));
    return;
  }
  const id = S.mem;
  const rows = data.memberRows.get(id);
  const sum = memberSummary(data, id);
  const mem = data.members.get(id) || {};
  const sec = h('section', { class: 'profile', 'aria-label': sum.name });
  root.appendChild(sec);
  sec.appendChild(h('h2', null, sum.name));
  const life = [mem.born ? `${mem.born}–${mem.died || ''}` : '', `${sum.state}`, partyLabel(data, sum.party, lang), `${t('congress', lang)} ${sum.first}–${sum.last}`, sum.chambers.map((c) => chamberName(c, lang)).join(' / '), `icpsr ${id}`]
    .filter(Boolean);
  sec.appendChild(h('p', { class: 'life' }, life.join(' · ')));
  sec.appendChild(h('button', { type: 'button', class: 'btn big', id: 'mem-dl', onclick: () => download(v === 'ex' ? `member_${id}_noproc.csv` : `member_${id}.csv`, memberCSV(data, id, v)) }, t('member.download', lang)));

  // small multiples
  const cmin = Math.max(data.meta.congress_min, sum.first - 1);
  const cmax = Math.min(data.meta.congress_max, sum.last + 1);
  let c0 = cmin, c1 = cmax;
  while (c1 - c0 < 6) { if (c0 > data.meta.congress_min) c0--; if (c1 - c0 < 6 && c1 < data.meta.congress_max) c1++; if (c0 === data.meta.congress_min && c1 === data.meta.congress_max) break; }
  const chs = sum.chambers;
  sec.appendChild(h('h3', { class: 'subhead' }, t('member.trajectory', lang)));
  sec.appendChild(h('div', { class: 'legend-row' }, legend([
    { label: t('member.line', lang) + (chs.length > 1 ? ' – ' + chamberName(chs[0], lang) : ''), color: INK, dash: '', shape: 'square' },
    ...(chs.length > 1 ? [{ label: t('member.line', lang) + ' – ' + chamberName(chs[1], lang), color: INK, dash: '7 4', shape: 'square' }] : []),
    { label: t('member.partymed', lang), color: PARTY[sum.party].color, dash: PARTY[sum.party].dash, marker: false },
  ])));
  sec.appendChild(h('p', { class: 'hint' }, t('member.note', lang)));
  const grid = h('div', { class: 'panels small' });
  sec.appendChild(grid);
  for (const m of data.meta.measures) {
    m.columns.forEach((col0, di) => {
      const col = vcol(col0, v);
      const cell = h('div', { class: 'cell' });
      grid.appendChild(cell);
      const series = [];
      const medPts = [];
      for (const ch of chs) {
        const s = data.scores[ch];
        const mine = new Map();
        const pmed = new Map();
        const st = statsFor(data, ch, col);
        for (const r of rows) if (r.ch === ch) { mine.set(r.congress, s.cols[col][r.i]); const e = st.get(r.congress); pmed.set(r.congress, e ? e[s.party[r.i]].med : NaN); }
        const xs = [];
        for (let c = c0; c <= c1; c++) xs.push(c);
        series.push({
          id: 'me' + ch, label: sum.name + (chs.length > 1 ? ` (${chamberName(ch, lang)})` : ''), color: INK, dash: ch === chs[0] ? '' : '7 4', shape: 'square', width: 2.4, markEvery: 1,
          fmt: m.kind === 'percent' ? (v) => fmtNum(v, 1) + '%' : undefined,
          pts: xs.map((c) => ({ x: c, y: mine.has(c) ? mine.get(c) : NaN })),
        });
        medPts.push({
          id: 'pm' + ch, label: t('member.partymed', lang) + (chs.length > 1 ? ` (${chamberName(ch, lang)})` : ''), party: sum.party, color: PARTY[sum.party].color, dash: PARTY[sum.party].dash, width: 1.8,
          fmt: m.kind === 'percent' ? (v) => fmtNum(v, 1) + '%' : undefined,
          pts: xs.map((c) => ({ x: c, y: pmed.has(c) ? pmed.get(c) : NaN })),
        });
      }
      linePanel({
        container: cell, data, lang, xDomain: [c0, c1], series: [...medPts, ...series], width: cell.clientWidth, height: 190,
        title: measureLabel(m, lang, m.columns.length > 1 ? di : undefined), clamp: m.kind === 'percent' ? [0, 100] : undefined,
        zeroLine: m.kind === 'position', table: false,
      });
    });
  }

  if (v === 'ex') sec.appendChild(procNote(data, lang));

  // table
  sec.appendChild(h('h3', { class: 'subhead' }, t('member.table', lang)));
  const cols = [];
  for (const m of data.meta.measures) m.columns.forEach((c, i) => cols.push({ c, m, i }));
  const head = h('tr', null, h('th', { scope: 'col' }, t('congress', lang)), h('th', { scope: 'col' }, t('chamber', lang)), h('th', { scope: 'col' }, t('party', lang)), h('th', { scope: 'col' }, t('state', lang)),
    cols.map((o) => h('th', { scope: 'col', title: L(o.m.label, lang) }, o.c)));
  const tb = h('tbody');
  for (const r of rows) {
    const s = data.scores[r.ch];
    tb.appendChild(h('tr', null, h('th', { scope: 'row' }, String(r.congress)), h('td', null, chamberName(r.ch, lang)),
      h('td', null, partyLabel(data, s.party[r.i], lang)), h('td', null, placeLabel(s.state[r.i], s.district[r.i], r.ch)),
      cols.map((o) => { const x = s.cols[vcol(o.c, v)][r.i]; return h('td', { class: 'num' }, Number.isFinite(x) ? fmtNum(x, o.m.kind === 'percent' ? 1 : 3) : ''); })));
  }
  sec.appendChild(h('div', { class: 'table-scroll' }, h('table', { class: 'data wide-table' }, h('thead', null, head), tb)));
}
