import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchWithRetry, buildData, statsFor, searchMembers, rowsAt, colOf, memberSummary, columnValues, fixedHistAxis, fixedScatterAxis, fixedHistMax } from '../docs/assets/data.js';
import { partyPoints, gapPoints, memberPoints } from '../docs/assets/timeseries.js';
import { correlations } from '../docs/assets/compare.js';
import { memberCSV } from '../docs/assets/member.js';
import { noteLines } from '../docs/assets/ui.js';
import { DICT } from '../docs/assets/i18n.js';
import { t } from '../docs/assets/i18n.js';
import { parseCSV, histogram, maxBinCount } from '../docs/assets/util.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'data'); // fixtures only; never depends on docs/data
const rd = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const data = buildData(JSON.parse(rd('meta.json')), rd('members.csv'), { H: rd('scores_H.csv'), S: rd('scores_S.csv') }, rd('chamber_congress.csv'), JSON.parse(rd('methods.json')));

test('buildData: sizes and indexes', () => {
  assert.equal(data.congresses.length, 74);
  assert.ok(data.scores.H.n > 30000 && data.scores.S.n > 7000);
  assert.ok(data.members.size > 5000);
  assert.equal(data.scores.H.byCongress.size, 74);
  assert.ok(data.chamberCongress.H.get(116).n_members > 400);
});

test('party grouping uses party_code', () => {
  const s = data.scores.H;
  const idx = s.byCongress.get(116);
  const set = new Set(idx.map((i) => s.party[i]));
  assert.deepEqual([...set].sort(), ['D', 'R'].concat(set.has('O') ? ['O'] : []).sort());
  for (const i of idx) assert.equal(s.party[i], s.partyCode[i] === 100 ? 'D' : s.partyCode[i] === 200 ? 'R' : 'O');
});

test('statsFor: party medians separate in the 116th House (irt1)', () => {
  const st = statsFor(data, 'H', 'irt1').get(116);
  assert.ok(st.D.med < -0.2 && st.R.med > 0.3);
  assert.ok(st.D.q1 <= st.D.med && st.D.med <= st.D.q3);
  assert.equal(statsFor(data, 'H', 'irt1'), statsFor(data, 'H', 'irt1')); // cached
});

test('partyPoints / gapPoints', () => {
  const pts = partyPoints(data, 'H', 'irt1', 'band', 'D');
  assert.equal(pts.length, 74);
  assert.ok(pts.every((p) => Number.isFinite(p.y) && p.lo <= p.y && p.y <= p.hi));
  const g = gapPoints(data, 'H', 'irt1', false).pts;
  assert.ok(g[g.length - 1].y > 0); // R - D is positive on irt1
  const gi = gapPoints(data, 'H', 'irt1', true);
  assert.equal(gi.baseCongress, 46);
  assert.ok(Math.abs(gi.pts[0].y - 100) < 1e-9);
  // br_aj only has values in 102-116
  const br = gapPoints(data, 'H', 'br_aj', true);
  assert.equal(br.baseCongress, 102);
  assert.ok(Number.isNaN(br.pts[0].y) && Number.isNaN(br.pts[73].y));
  // period: restricted range, index base = first congress with a value inside the range
  const win = gapPoints(data, 'H', 'br_aj', true, 100, 110);
  assert.equal(win.pts.length, 11);
  assert.equal(win.baseCongress, 102);
  const win2 = gapPoints(data, 'H', 'irt1', true, 100, 110);
  assert.equal(win2.baseCongress, 100);
  assert.ok(Math.abs(win2.pts[0].y - 100) < 1e-9);
  assert.equal(partyPoints(data, 'S', 'irt1', 'mean', 'R', 90, 95).length, 6);
});

test('meta from the definitions: coverage, units, bridge', () => {
  const m = data.meta;
  assert.equal(m.mock, true);
  assert.equal(m.measures.length, 8);
  assert.equal(m.chamber_series.length, 20);
  // the share of procedural votes (part F, decisions D21-D25): right after pu_vote_share, from the first classified Congress
  const ps = m.chamber_series[1];
  assert.ok(m.chamber_series[0].id === 'pu_vote_share' && ps.id === 'proc_share' && ps.unit === 'percent');
  assert.deepEqual(ps.coverage, [83, 119]);
  // the common scale (decision D17): members linked and the fit of the link, for every Congress
  for (const [id, unit] of [['cs_link_irt1', 'count'], ['cs_r2_irt1', 'percent']]) {
    const s = m.chamber_series.find((x) => x.id === id);
    assert.ok(s && s.unit === unit);
    assert.deepEqual(s.coverage, [46, 119]);
  }
  assert.deepEqual(data.measureById.get('br_aj').coverage, [102, 116]);
  assert.ok(!data.measureById.has('nom') && !data.measureById.has('np'));
  assert.ok(m.measures.every((x) => !('status' in x)) && m.chamber_series.every((x) => !('status' in x)));
  for (const id of ['aj_link_cols', 'aj_cosp_in', 'aj_bridge_votes']) assert.deepEqual(m.chamber_series.find((x) => x.id === id).coverage, [101, 117]);
  assert.ok(!('status' in data.measureById.get('irt1')));
  assert.ok(m.chamber_series.some((s) => s.unit === 'points') && m.chamber_series.some((s) => s.unit === 'sd'));
});

test('noteLines: between_party note depends on kind', () => {
  const pos = { time_comparable: 'none', between_party: false, kind: 'position' };
  const pct = { time_comparable: 'definition', between_party: false, kind: 'percent' };
  assert.ok(noteLines(pos, 'ja').some((l) => l.includes('党内の位置だけを表す')));
  assert.ok(!noteLines(pct, 'ja').some((l) => l.includes('党内の位置だけを表す')));
  assert.ok(noteLines(pct, 'ja').some((l) => l.includes('0〜100 の割合で、位置ではない')));
  assert.ok(noteLines(pct, 'en').some((l) => l.includes('a percentage from 0 to 100, not a position')));
  assert.ok(noteLines({ time_comparable: 'none', between_party: true, kind: 'position' }, 'en').length === 1);
  // where the gap between the parties is meaningless, the sentence on its unit is left out
  for (const lang of ['ja', 'en']) {
    const within = noteLines(pos, lang);
    assert.equal(within[0], t('note.tc.none_within', lang));
    assert.ok(!within.includes(t('note.tc.none', lang)));
    assert.equal(noteLines({ ...pos, between_party: true }, lang)[0], t('note.tc.none', lang));
  }
});

test('schema 2: no status key anywhere in meta, and no provisional/mock notes', () => {
  assert.equal(data.meta.schema_version, 2);
  assert.ok(!JSON.stringify(data.meta).includes('"status"'));
  const removed = ['note.provisional', 'note.mock'];
  assert.ok(removed.every((k) => !(k in DICT.ja) && !(k in DICT.en)));
  const texts = ['暫定', 'モック（作り物）', 'provisional', 'mock (synthetic)'];
  for (const lang of ['ja', 'en']) {
    for (const m of [...data.meta.measures, { time_comparable: 'none', between_party: false, kind: 'position', status: 'provisional' }, { time_comparable: 'bills', between_party: true, kind: 'position', status: 'mock' }]) {
      const all = noteLines(m, lang).join('\n');
      for (const x of texts) assert.ok(!all.includes(x), x);
    }
  }
});

test('percent measure stays within 0-100', () => {
  for (const ch of ['H', 'S']) for (const v of data.scores[ch].cols.pu) if (Number.isFinite(v)) assert.ok(v >= 0 && v <= 100);
});

test('searchMembers: case-insensitive substring', () => {
  const a = searchMembers(data, 'sanders', 0);
  assert.ok(a.some((r) => /^SANDERS, Bernard/i.test(r.name)));
  const b = searchMembers(data, 'SANDERS', 0);
  assert.equal(a.length, b.length);
  assert.deepEqual(searchMembers(data, '   '), []);
  const s = a.find((r) => /Bernard/.test(r.name));
  assert.ok(s.chambers.includes('H') && s.chambers.includes('S'));
  assert.ok(s.first <= 102 && s.last >= 118);
});

test('rowsAt and correlations', () => {
  const rows = rowsAt(data, 'H', 116, ['irt1', 'irt2_d1']);
  assert.ok(rows.length > 400);
  const c = correlations(rows, 'irt1', 'irt2_d1');
  assert.ok(c.all.r > 0.85 && c.D.r > 0.3 && c.R.r > 0.3, JSON.stringify(c));
  assert.ok(c.all.n > 400);
});

test('memberPoints and memberCSV', () => {
  const m = searchMembers(data, 'SANDERS, Bernard', 1)[0];
  const pts = memberPoints(data, 'S', 'irt1', m.icpsr);
  assert.ok(pts.filter((p) => Number.isFinite(p.y)).length >= 8);
  const rows = parseCSV(memberCSV(data, m.icpsr));
  assert.equal(rows[0][0], 'congress');
  assert.equal(rows[0].length, 7 + data.meta.measures.reduce((a, x) => a + x.columns.length, 0));
  assert.equal(rows[1][3], m.name);
  assert.ok(rows.length - 1 >= 12);
  assert.equal(memberSummary(data, m.icpsr).icpsr, m.icpsr);
});

test('colOf clamps dimension', () => {
  const m = data.measureById.get('irt1');
  assert.equal(colOf(m, 1), 'irt1');
  assert.equal(colOf(data.measureById.get('irt2'), 1), 'irt2_d2');
});

const resp = (status, body = 'ok') => ({ ok: status >= 200 && status < 300, status, text: async () => body, json: async () => JSON.parse(body) });

test('fetchWithRetry: network errors and 5xx are retried (300 ms, 900 ms), then succeed', async () => {
  const waits = [];
  let n = 0;
  const fetchFn = async () => { n++; if (n === 1) throw new TypeError('Failed to fetch'); if (n === 2) return resp(503); return resp(200, 'data'); };
  const out = await fetchWithRetry('x.csv', { fetchFn, sleep: async (ms) => { waits.push(ms); } });
  assert.equal(out, 'data'); assert.equal(n, 3); assert.deepEqual(waits, [300, 900]);
});
test('fetchWithRetry: gives up after 2 retries with the last error', async () => {
  let n = 0;
  await assert.rejects(fetchWithRetry('x', { fetchFn: async () => { n++; throw new TypeError('reset ' + n); }, sleep: async () => {} }), /reset 3/);
  assert.equal(n, 3);
  n = 0;
  await assert.rejects(fetchWithRetry('x', { fetchFn: async () => { n++; return resp(502); }, sleep: async () => {} }), /502/);
  assert.equal(n, 3);
});
test('fetchWithRetry: 4xx is not retried; json parsing; body read failure is retried', async () => {
  let n = 0;
  await assert.rejects(fetchWithRetry('x', { fetchFn: async () => { n++; return resp(404); }, sleep: async () => { throw new Error('no wait'); } }), /404/);
  assert.equal(n, 1);
  assert.deepEqual(await fetchWithRetry('m.json', { json: true, fetchFn: async () => resp(200, '{"a":1}'), sleep: async () => {} }), { a: 1 });
  let k = 0;
  const flaky = async () => ({ ok: true, status: 200, text: async () => { if (++k === 1) throw new TypeError('body reset'); return 'later'; } });
  assert.equal(await fetchWithRetry('x', { fetchFn: flaky, sleep: async () => {} }), 'later');
});

test('fixed axes: the same for every Congress, counts max equals the max over Congresses, percent clamped', () => {
  const m = data.measureById.get('irt1') || data.measureById.get([...data.measureById.keys()][0]);
  const col = m.columns[0];
  const [x0, x1] = fixedHistAxis(data, m, col);
  assert.deepEqual(fixedHistAxis(data, m, col), [x0, x1]);
  assert.equal(fixedHistAxis(data, m, col), fixedHistAxis(data, m, col)); // cached
  // all values in coverage, both chambers
  const all = columnValues(data, m, col);
  assert.ok(all.length > 0);
  assert.ok(x0 < x1);
  const sd = fixedScatterAxis(data, m, col);
  assert.ok(sd[0] < sd[1]);
  // (b) ymax = max over Congresses of per-party bin counts, computed independently
  const nb = 32;
  for (const ch of ['H', 'S']) {
    const s = data.scores[ch];
    let want = 0;
    for (const [cg, idxs] of s.byCongress) {
      if (cg < m.coverage[0] || cg > m.coverage[1]) continue;
      const g = { D: [], R: [], O: [] };
      for (const i of idxs) g[s.party[i]].push(s.cols[col][i]);
      for (const p of ['D', 'R', 'O']) want = Math.max(want, ...histogram(g[p], x0, x1, nb));
    }
    assert.equal(fixedHistMax(data, m, ch, col, x0, x1, nb), want);
    assert.ok(want > 0);
  }
});

test('fixed axes: range does not depend on the Congress (two Congresses with different spread)', () => {
  // synthetic data: Congress 1 narrow, Congress 2 wide; a percent measure with out-of-range padding
  const mk = (vals, party) => ({ cols: { v: vals }, party, byCongress: new Map([[1, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]], [2, [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]]]) });
  const narrow = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  const wide = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((x) => x * 10);
  const party = new Array(20).fill('D');
  const d = { scores: { H: mk([...narrow, ...wide], party), S: mk([], []) } };
  d.scores.S = { cols: { v: [] }, party: [], byCongress: new Map() };
  const m = { id: 'x', kind: 'position', coverage: [1, 2], columns: ['v'] };
  const ax = fixedHistAxis(d, m, 'v');
  const both = columnValues(d, m, 'v');
  assert.equal(both.length, 20);
  assert.ok(ax[0] < 0 && ax[1] > 89);
  // (b) the narrow Congress packs everything in few bins, the wide one spreads: ymax is the max of the two
  const y = fixedHistMax(d, m, 'H', 'v', ax[0], ax[1], 4);
  const c1 = maxBinCount([narrow], ax[0], ax[1], 4), c2 = maxBinCount([wide], ax[0], ax[1], 4);
  assert.equal(y, Math.max(c1, c2));
  assert.ok(c1 > c2);
  // coverage limits which Congresses count
  const m1 = { ...m, id: 'x1', coverage: [1, 1] };
  assert.equal(columnValues(d, m1, 'v').length, 10);
  // (c) percent is clamped to [0, 100]
  const mp = { ...m, id: 'p', kind: 'percent' };
  for (const a of [fixedHistAxis(d, mp, 'v'), fixedScatterAxis(d, mp, 'v')]) assert.ok(a[0] === 0 && a[1] <= 100 && a[1] > 89);
  assert.ok(ax[0] < 0); // the same values on a non-percent measure are padded below 0
});
