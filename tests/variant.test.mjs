// Tests of the variant "noproc" (procedural votes excluded): merging, helpers, fixed axes, state and URL, fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildData, mergeVariant, loadVariant, variantInfo, vcol, colOf, measureCoverage, seriesCoverage, hasCell, variantHasCongress,
  variantOverlap, variantDownloads, fixedHistAxis, fixedScatterAxis, fixedHistMax, columnValues, VARIANT_ID,
} from '../docs/assets/data.js';
import { defaultState, applyHash, toHash, normalizeState, patchState } from '../docs/assets/state.js';
import { snapToOverlap } from '../docs/assets/compare.js';
import { variantStarts } from '../docs/assets/ui.js';
import { histAxis, scatterAxis, maxBinCount } from '../docs/assets/util.js';
import { DICT } from '../docs/assets/i18n.js';

/* ---------- a tiny default data set (House, Congress 1-2, 3 members) and a variant with 1 Congress, 2 members ---------- */
const HEAD = 'congress,icpsr,party_code,state,district,a,b1,b2';
const meta = () => ({
  congress_min: 1, congress_max: 2, congresses: [{ congress: 1, start_year: 1789, end_year: 1791 }, { congress: 2, start_year: 1791, end_year: 1793 }],
  measures: [{ id: 'a', columns: ['a'], coverage: [1, 2], kind: 'position' }, { id: 'b', columns: ['b1', 'b2'], coverage: [1, 2], kind: 'position' }],
  chamber_series: [{ id: 's1', coverage: [1, 2] }, { id: 's2', coverage: [1, 2] }],
  variants: [{ id: 'noproc', dir: 'noproc/', congresses: { H: [2], S: [] } }],
});
const MEMBERS = 'icpsr,name,bioguide,born,died\n10,"A",,,\n11,"B",,,\n12,"C",,,\n';
const H = [HEAD, '1,10,100,CA,1,0.1,1,2', '1,11,200,TX,2,0.2,3,4', '1,12,100,NY,3,0.3,5,6', '2,10,100,CA,1,0.4,7,8', '2,11,200,TX,2,0.5,9,10', '2,12,100,NY,3,0.6,11,12'].join('\n') + '\n';
const S = HEAD + '\n';
const CC = 'congress,chamber,n_members,n_rollcalls,s1,s2\n1,H,3,100,5,6\n2,H,3,110,7,8\n1,S,0,50,,\n2,S,0,60,,\n';
const mk = () => buildData(meta(), MEMBERS, { H, S }, CC, {});
const vmeta = () => ({
  variant: 'noproc', congresses: { H: [2], S: [] },
  measures: [{ id: 'a', columns: ['a'], congresses: { H: [2], S: [] } }, { id: 'b', columns: ['b1', 'b2'], congresses: { H: [2], S: [] } }],
  chamber_series: [{ id: 's1', congresses: { H: [2], S: [] } }],
});
const VH = [HEAD, '2,10,100,CA,1,0.41,7.5,', '2,12,100,NY,3,,11.5,12.5'].join('\n') + '\n';
const VCC = 'congress,chamber,n_members,n_rollcalls,s1,s2\n2,H,2,90,6.5,\n';
const merged = () => { const d = mk(); mergeVariant(d, vmeta(), { H: VH, S }, VCC); return d; };

test('mergeVariant: values go to the right rows, the others stay NaN, the default columns are untouched', () => {
  const d = merged();
  const s = d.scores.H;
  const a = s.cols['a@noproc'], b1 = s.cols['b1@noproc'], b2 = s.cols['b2@noproc'];
  assert.equal(a.length, 6);
  assert.deepEqual([...a].map((x) => (Number.isNaN(x) ? null : x)), [null, null, null, 0.41, null, null]);
  assert.deepEqual([...b1].map((x) => (Number.isNaN(x) ? null : x)), [null, null, null, 7.5, null, 11.5]);
  assert.deepEqual([...b2].map((x) => (Number.isNaN(x) ? null : x)), [null, null, null, null, null, 12.5]);
  assert.deepEqual([...s.cols.a], [0.1, 0.2, 0.3, 0.4, 0.5, 0.6]);
  assert.equal(d.scores.S.n, 0);
  assert.ok(d.scores.S.cols['a@noproc'] instanceof Float64Array);
  const v = d.variants.get(VARIANT_ID);
  assert.deepEqual([...v.congresses.H], [2]);
  assert.deepEqual([...v.measure.get('b').H], [2]);
  assert.ok(v.series.has('s1') && !v.series.has('s2'));
  assert.equal(v.measure.get('a').S.size, 0);
});

test('mergeVariant: chamber_congress columns get the suffix; a default row without a variant row is NaN', () => {
  const d = merged();
  const r2 = d.chamberCongress.H.get(2), r1 = d.chamberCongress.H.get(1);
  assert.equal(r2['n_members@noproc'], 2);
  assert.equal(r2['n_rollcalls@noproc'], 90);
  assert.equal(r2['s1@noproc'], 6.5);
  assert.ok(Number.isNaN(r2['s2@noproc']));
  for (const k of ['n_members@noproc', 'n_rollcalls@noproc', 's1@noproc', 's2@noproc']) assert.ok(Number.isNaN(r1[k]), k);
  assert.ok(Number.isNaN(d.chamberCongress.S.get(2)['n_members@noproc']));
  assert.equal(r2.n_members, 3); // the default values stay
  assert.equal(r2.s1, 7);
  assert.ok(!('congress@noproc' in r2) && !('chamber@noproc' in r2));
});

test('mergeVariant: throws when the variant does not fit the default data', () => {
  const run = (vm, vh = VH, vcc = VCC, d = mk()) => () => mergeVariant(d, vm, { H: vh, S }, vcc);
  const m1 = vmeta(); m1.variant = 'np';
  assert.throws(run(m1), /variant "np"/);
  const m2 = vmeta(); m2.measures.reverse();
  assert.throws(run(m2), /measure 0 is b, expected a/);
  const m3 = vmeta(); m3.measures[1].columns = ['b1'];
  assert.throws(run(m3), /measure b columns/);
  const m4 = vmeta(); m4.measures.pop();
  assert.throws(run(m4), /1 measures, the default has 2/);
  const m5 = vmeta(); m5.congresses.H = [1, 2];
  assert.throws(run(m5), /congresses of chamber H/);
  assert.throws(run(vmeta(), VH.replace('b2', 'bX')), /scores_H\.csv header/);
  assert.throws(run(vmeta(), VH.replace('2,12,100', '2,99,100')), /chamber H, congress 2, icpsr 99/);
  assert.throws(run(vmeta(), VH.replace('2,12,100', '2,12,200')), /party_code differs.*icpsr 12/);
  assert.throws(run(vmeta(), VH.replace('NY', 'NJ')), /state differs/);
  assert.throws(run(vmeta(), VH.replace(',3,,11.5', ',9,,11.5')), /district differs/);
  assert.throws(run(vmeta(), VH + '2,10,100,CA,1,0.1,1,2\n'), /duplicate row/);
  assert.throws(run(vmeta(), VH + '1,10,100,CA,1,0.1,1,2\n'), /Congress not listed.*congress 1, icpsr 10/);
  assert.throws(run(vmeta(), VH, VCC.replace('2,H', '5,H')), /chamber_congress row not in the default data/);
  const dup = mk(); dup.scores.H.icpsr[4] = 10; // a duplicated (congress, icpsr) in the default file
  assert.throws(run(vmeta(), VH, VCC, dup), /default scores_H\.csv has a duplicate row/);
  const noVariant = mk(); delete noVariant.meta.variants;
  assert.throws(run(vmeta(), VH, VCC, noVariant), /no "noproc" entry/);
});

test('vcol, colOf with a version, variantInfo', () => {
  assert.equal(vcol('irt1', 'in'), 'irt1');
  assert.equal(vcol('irt1', undefined), 'irt1');
  assert.equal(vcol('irt1', 'ex'), 'irt1@noproc');
  const m = meta().measures[1];
  assert.equal(colOf(m, 1), 'b2');
  assert.equal(colOf(m, 1, 'in'), 'b2');
  assert.equal(colOf(m, 1, 'ex'), 'b2@noproc');
  assert.equal(colOf(m, 7, 'ex'), 'b2@noproc'); // the dimension is clamped as before
  assert.equal(variantInfo(meta()).dir, 'noproc/');
  assert.equal(variantInfo({ variants: [{ id: 'other' }] }), null);
  assert.equal(variantInfo({}), null);
  assert.ok(!DICT.ja['proc.label'].includes('np_') && VARIANT_ID === 'noproc');
});

test('measureCoverage, seriesCoverage, hasCell, variantHasCongress', () => {
  const d = merged();
  const a = d.measureById.get('a'), s1 = d.seriesById.get('s1'), s2 = d.seriesById.get('s2');
  assert.deepEqual(measureCoverage(d, a, 'in'), [1, 2]);
  assert.deepEqual(measureCoverage(d, a, 'in', 'H'), [1, 2]);
  assert.deepEqual(measureCoverage(d, a, 'ex'), [2, 2]);
  assert.deepEqual(measureCoverage(d, a, 'ex', 'B'), [2, 2]);
  assert.deepEqual(measureCoverage(d, a, 'ex', 'H'), [2, 2]);
  assert.equal(measureCoverage(d, a, 'ex', 'S'), null); // no value in the Senate
  assert.deepEqual(seriesCoverage(d, s1, 'in'), [1, 2]);
  assert.deepEqual(seriesCoverage(d, s1, 'ex'), [2, 2]);
  assert.equal(seriesCoverage(d, s2, 'ex'), null); // not in the variant
  assert.equal(hasCell(d, a, 'in', 'H', 1), true);
  assert.equal(hasCell(d, a, 'in', 'H', 3), false);
  assert.equal(hasCell(d, a, 'ex', 'H', 1), false);
  assert.equal(hasCell(d, a, 'ex', 'H', 2), true);
  assert.equal(hasCell(d, a, 'ex', 'S', 2), false);
  assert.equal(variantHasCongress(d, 'H', 2), true);
  assert.equal(variantHasCongress(d, 'H', 1), false);
  assert.equal(variantHasCongress(d, 'S', 2), false);
  // before the variant is loaded
  const raw = mk();
  assert.equal(measureCoverage(raw, raw.measureById.get('a'), 'ex'), null);
  assert.equal(hasCell(raw, raw.measureById.get('a'), 'ex', 'H', 2), false);
  assert.equal(variantHasCongress(raw, 'H', 2), false);
  assert.deepEqual(variantOverlap(meta(), { coverage: [1, 2] }), { H: [2, 2], S: null });
  assert.deepEqual(variantOverlap(meta(), { coverage: [1, 1] }), { H: null, S: null });
  assert.deepEqual(variantOverlap({}, { coverage: [1, 2] }), { H: null, S: null });
});

test('snapToOverlap: uses both axes in their versions', () => {
  const d = merged();
  assert.equal(snapToOverlap(d, 'a', 'in', 'b', 'in', 1), 1);
  assert.equal(snapToOverlap(d, 'a', 'ex', 'b', 'in', 1), 2); // the variant starts at 2
  assert.equal(snapToOverlap(d, 'a', 'in', 'b', 'ex', 1), 2);
  assert.equal(snapToOverlap(d, 'zzz', 'ex', 'b', 'ex', 1), 1); // unknown measure: unchanged
  const raw = mk();
  assert.equal(snapToOverlap(raw, 'a', 'ex', 'b', 'ex', 1), 1); // variant not loaded: unchanged
});

/* ---------- fixtures: the generated mock data with its noproc folder ---------- */
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'data');
const rd = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const loadFx = () => buildData(JSON.parse(rd('meta.json')), rd('members.csv'), { H: rd('scores_H.csv'), S: rd('scores_S.csv') }, rd('chamber_congress.csv'), JSON.parse(rd('methods.json')));
const readVariant = () => ({ vmeta: JSON.parse(rd('noproc/meta.json')), scores: { H: rd('noproc/scores_H.csv'), S: rd('noproc/scores_S.csv') }, cc: rd('noproc/chamber_congress.csv') });
const fx = loadFx();
{ const v = readVariant(); mergeVariant(fx, v.vmeta, v.scores, v.cc); }

test('fixtures: noproc merges into the mock data', () => {
  const v = fx.variants.get('noproc');
  assert.deepEqual([...v.congresses.H].slice(0, 2), [83, 84]);
  assert.equal(Math.min(...v.congresses.S), 91);
  assert.equal(Math.max(...v.congresses.H), 119);
  assert.equal(variantStarts(fx).h, 83);
  assert.equal(variantStarts(fx).s, 91);
  const sg = fx.measureById.get('sg');
  assert.deepEqual(measureCoverage(fx, sg, 'ex', 'H'), [83, 119]);
  assert.deepEqual(measureCoverage(fx, fx.measureById.get('irt1'), 'ex', 'S'), [91, 119]);
  assert.deepEqual(measureCoverage(fx, fx.measureById.get('irt1'), 'ex'), [83, 119]);
  // classified, but no value for this measure (the mock leaves sg empty there)
  assert.equal(variantHasCongress(fx, 'H', 100), true);
  assert.equal(hasCell(fx, sg, 'ex', 'H', 100), false);
  assert.equal(hasCell(fx, sg, 'ex', 'H', 101), true);
  assert.equal(hasCell(fx, sg, 'in', 'H', 100), true);
  // values: about the default's, rows missing from the variant are NaN, Congresses before the classification are all NaN
  const s = fx.scores.H, ex = s.cols['irt1@noproc'], inc = s.cols.irt1;
  let both = 0, onlyDefault = 0, maxDiff = 0;
  for (let i = 0; i < s.n; i++) {
    if (s.congress[i] < 83) assert.ok(Number.isNaN(ex[i]));
    if (Number.isFinite(ex[i])) { both++; maxDiff = Math.max(maxDiff, Math.abs(ex[i] - inc[i])); assert.ok(Number.isFinite(inc[i])); } else if (s.congress[i] >= 83 && Number.isFinite(inc[i])) onlyDefault++;
  }
  assert.ok(both > 10000 && onlyDefault > 100 && onlyDefault < both * 0.1, `${both} ${onlyDefault}`);
  assert.ok(maxDiff > 0 && maxDiff < 0.8, String(maxDiff));
  for (const x of s.cols['pu@noproc']) if (Number.isFinite(x)) assert.ok(x >= 0 && x <= 100);
  const e = fx.chamberCongress.H.get(100);
  assert.ok(Number.isFinite(e['n_members@noproc']) && e['n_members@noproc'] <= e.n_members);
  assert.ok(Number.isNaN(fx.chamberCongress.H.get(60)['n_members@noproc']));
  assert.ok(!fx.seriesById.get('aj_link_cols') || seriesCoverage(fx, fx.seriesById.get('aj_link_cols'), 'ex') === null);
});

test('fixtures: loading twice on a fresh data set gives the same result as merging directly', () => {
  const again = loadFx();
  const v = readVariant();
  mergeVariant(again, v.vmeta, v.scores, v.cc);
  assert.deepEqual([...again.scores.S.cols['hier@noproc']].map(String), [...fx.scores.S.cols['hier@noproc']].map(String));
});

test('fixed axes: the default and the @noproc column are remembered separately and never mixed', () => {
  const m = fx.measureById.get('irt1');
  const [a0, a1] = fixedHistAxis(fx, m, 'irt1'), [b0, b1] = fixedHistAxis(fx, m, 'irt1@noproc');
  assert.deepEqual([a0, a1], histAxis(columnValues(fx, m, 'irt1'), false));
  assert.deepEqual([b0, b1], histAxis(columnValues(fx, m, 'irt1@noproc'), false));
  assert.notDeepEqual([a0, a1], [b0, b1]);
  assert.equal(fixedHistAxis(fx, m, 'irt1'), fixedHistAxis(fx, m, 'irt1')); // cached
  assert.notEqual(fixedHistAxis(fx, m, 'irt1'), fixedHistAxis(fx, m, 'irt1@noproc'));
  const sa = fixedScatterAxis(fx, m, 'irt1'), sb = fixedScatterAxis(fx, m, 'irt1@noproc');
  assert.deepEqual(sa, scatterAxis(columnValues(fx, m, 'irt1'), false));
  assert.deepEqual(sb, scatterAxis(columnValues(fx, m, 'irt1@noproc'), false));
  assert.notDeepEqual(sa, sb);
  // the variant's column only has values from the 83rd on: its counts are over those Congresses only
  const nb = 32;
  const ya = fixedHistMax(fx, m, 'H', 'irt1', a0, a1, nb), yb = fixedHistMax(fx, m, 'H', 'irt1@noproc', b0, b1, nb);
  const s = fx.scores.H;
  let want = 0;
  for (const [cg, idxs] of s.byCongress) {
    const g = { D: [], R: [], O: [] };
    for (const i of idxs) if (Number.isFinite(s.cols['irt1@noproc'][i])) g[s.party[i]].push(s.cols['irt1@noproc'][i]);
    want = Math.max(want, maxBinCount([g.D, g.R, g.O], b0, b1, nb));
  }
  assert.equal(yb, want);
  assert.ok(ya > 0 && yb > 0 && ya > yb); // 74 Congresses vs 37: the default's tallest bin is larger
  // a percent measure: still clamped to 0-100 for the variant's column
  const pu = fx.measureById.get('pu');
  for (const ax of [fixedHistAxis(fx, pu, 'pu@noproc'), fixedScatterAxis(fx, pu, 'pu@noproc')]) assert.ok(ax[0] >= 0 && ax[1] <= 100);
});

/* ---------- loadVariant with a fake fetch ---------- */
test('loadVariant: loads once, shares the running load, forgets a failed load', async () => {
  const realFetch = globalThis.fetch;
  const calls = [];
  let failing = true;
  globalThis.fetch = async (url) => {
    calls.push(url);
    const f = url.replace(/^data\//, '');
    if (failing && f === 'noproc/scores_S.csv') return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    const body = rd(f);
    return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
  };
  try {
    const d = loadFx();
    await assert.rejects(loadVariant(d), /404/);
    assert.equal(d.variants.has('noproc'), false);
    failing = false;
    calls.length = 0;
    const [p1, p2] = [loadVariant(d), loadVariant(d)];
    assert.equal(p1, p2); // the same running load
    await Promise.all([p1, p2]);
    assert.equal(calls.length, 4);
    assert.ok(calls.every((u) => u.startsWith('data/noproc/')), calls.join());
    assert.ok(d.variants.has('noproc'));
    await loadVariant(d); // done: nothing more to fetch
    assert.equal(calls.length, 4);
    // the data has no variant: an error, nothing fetched
    const plain = loadFx(); delete plain.meta.variants;
    await assert.rejects(loadVariant(plain), /no "noproc" entry/);
  } finally { globalThis.fetch = realFetch; }
});

/* ---------- state and URL ---------- */
const smeta = {
  congress_min: 46, congress_max: 119,
  measures: [{ id: 'pu', between_party: true }, { id: 'irt1', between_party: true }, { id: 'sg', between_party: true }],
  chamber_series: [{ id: 'pu_vote_share' }],
  variants: [{ id: 'noproc', dir: 'noproc/', congresses: { H: [83, 84], S: [91] } }],
};
const plainMeta = { ...smeta, variants: undefined };
delete plainMeta.variants;

test('state: proc=ex round trip on every tab; no proc means included, whatever the previous state', () => {
  const base = defaultState(smeta, 'en');
  assert.equal(base.proc, 'in'); assert.equal(base.xp, 'in'); assert.equal(base.yp, 'in');
  assert.equal(toHash(base, smeta, 'en'), '#/ts');
  const tabs = [
    { tab: 'ts', tm: 'irt1' }, { tab: 'dist', dm: 'pu', dc: 100 }, { tab: 'mem', mem: 14872 }, { tab: 'about' },
    { tab: 'cmp', xm: 'irt1', ym: 'irt1', cch: 'S' },
  ];
  for (const c of tabs) for (const lang of ['en', 'ja']) {
    const st = { ...base, ...c, lang, proc: 'ex', xp: 'ex', yp: 'ex' };
    const hash = toHash(st, smeta, 'en');
    assert.ok(hash.includes('proc=ex'), hash);
    assert.ok(!hash.includes('xp=') && !hash.includes('yp='), hash);
    assert.deepEqual(applyHash(defaultState(smeta, 'en'), hash, smeta, 'en'), st, hash);
  }
  // proc is not carried over from the previous state (unlike lang)
  const prev = { ...base, proc: 'ex', xp: 'ex', yp: 'ex', lang: 'ja' };
  for (const h of ['#/ts', '#/dist?dm=pu', '#/cmp', '#/mem', '#/about', '#/ts?proc=zzz']) {
    const st = applyHash(prev, h, smeta, 'en');
    assert.equal(st.proc, 'in', h);
    assert.equal(st.lang, 'ja'); // lang still follows the previous state
    if (h.startsWith('#/cmp')) assert.deepEqual([st.xp, st.yp], ['in', 'in']);
  }
  assert.equal(toHash({ ...base, proc: 'ex', lang: 'ja', tm: 'irt1' }, smeta, 'en'), '#/ts?lang=ja&proc=ex&tm=irt1');
});

test('state: compare axes follow proc unless they differ', () => {
  const base = { ...defaultState(smeta, 'en'), tab: 'cmp' };
  const back = (st) => applyHash(defaultState(smeta, 'en'), toHash(st, smeta, 'en'), smeta, 'en');
  // same as proc: not written
  assert.equal(toHash({ ...base, proc: 'in', xp: 'in', yp: 'in' }, smeta, 'en'), '#/cmp');
  assert.equal(toHash({ ...base, proc: 'ex', xp: 'ex', yp: 'ex' }, smeta, 'en'), '#/cmp?proc=ex');
  // different from proc: written
  assert.equal(toHash({ ...base, proc: 'in', xp: 'ex', yp: 'in' }, smeta, 'en'), '#/cmp?xp=ex');
  assert.equal(toHash({ ...base, proc: 'ex', xp: 'ex', yp: 'in' }, smeta, 'en'), '#/cmp?proc=ex&yp=in');
  assert.equal(toHash({ ...base, proc: 'in', xp: 'in', yp: 'ex', xm: 'irt1', ym: 'irt1' }, smeta, 'en'), '#/cmp?xm=irt1&yp=ex');
  for (const [proc, xp, yp] of [['in', 'in', 'ex'], ['in', 'ex', 'ex'], ['ex', 'in', 'ex'], ['ex', 'ex', 'in'], ['ex', 'in', 'in']]) {
    const st = { ...base, proc, xp, yp, xm: 'irt1', ym: 'irt1' }; // the same measure with and without procedural votes
    assert.deepEqual(back(st), st, `${proc} ${xp} ${yp}`);
  }
  // absent -> proc; invalid -> proc
  const st = applyHash(defaultState(smeta, 'en'), '#/cmp?proc=ex', smeta, 'en');
  assert.deepEqual([st.proc, st.xp, st.yp], ['ex', 'ex', 'ex']);
  const st2 = applyHash(defaultState(smeta, 'en'), '#/cmp?proc=ex&xp=zzz&yp=in', smeta, 'en');
  assert.deepEqual([st2.proc, st2.xp, st2.yp], ['ex', 'ex', 'in']);
  // xp / yp are not part of the other tabs' URLs
  assert.ok(!toHash({ ...defaultState(smeta, 'en'), tab: 'dist', xp: 'ex' }, smeta, 'en').includes('xp'));
});

test('patchState: changing proc moves xp and yp with it; an explicit xp / yp wins', () => {
  const st = { ...defaultState(smeta, 'en'), tab: 'cmp', proc: 'in', xp: 'in', yp: 'ex' };
  const a = patchState(st, { proc: 'ex' }, smeta);
  assert.deepEqual([a.proc, a.xp, a.yp], ['ex', 'ex', 'ex']);
  const b = patchState(st, { proc: 'ex', xp: 'in' }, smeta);
  assert.deepEqual([b.proc, b.xp, b.yp], ['ex', 'in', 'ex']);
  const c = patchState(st, { proc: 'ex', yp: 'in' }, smeta);
  assert.deepEqual([c.proc, c.xp, c.yp], ['ex', 'ex', 'in']);
  const d = patchState(st, { xp: 'ex' }, smeta); // an axis alone: proc stays
  assert.deepEqual([d.proc, d.xp, d.yp], ['in', 'ex', 'ex']);
  const e = patchState({ ...st, proc: 'ex', xp: 'ex' }, { tm: 'irt1' }, smeta);
  assert.deepEqual([e.proc, e.xp, e.yp, e.tm], ['ex', 'ex', 'ex', 'irt1']);
  assert.equal(st.xp, 'in'); // the old state is not changed
  // the gap statistic is still normalized
  assert.equal(patchState({ ...st, tstat: 'band' }, { tstat: 'gap', tm: 'pu' }, { ...smeta, measures: [{ id: 'pu', between_party: false }] }).tstat, 'band');
});

test('state: without variants in meta.json everything stays included and the URL is unchanged', () => {
  const st = applyHash(defaultState(plainMeta, 'en'), '#/cmp?proc=ex&xp=ex&yp=ex&xm=irt1', plainMeta, 'en');
  assert.deepEqual([st.proc, st.xp, st.yp], ['in', 'in', 'in']);
  assert.equal(toHash(st, plainMeta, 'en'), '#/cmp?xm=irt1');
  const p = patchState(st, { proc: 'ex' }, plainMeta);
  assert.deepEqual([p.proc, p.xp, p.yp], ['in', 'in', 'in']);
  assert.deepEqual([normalizeState({ ...st, proc: 'ex', xp: 'ex' }, plainMeta).proc, normalizeState({ ...st, yp: 'ex' }, plainMeta).yp], ['in', 'in']);
  // a variant entry with another id does not switch it on
  const other = { ...plainMeta, variants: [{ id: 'other' }] };
  assert.equal(applyHash(defaultState(other, 'en'), '#/ts?proc=ex', other, 'en').proc, 'in');
  // the default URLs are exactly the old ones
  for (const c of [{ tab: 'ts', tm: 'irt1', tstat: 'gap', tms: ['pu'] }, { tab: 'dist', dm: 'pu', dc: 100 }, { tab: 'cmp', xm: 'irt1', ym: 'sg', cc: 100 }]) {
    assert.equal(toHash({ ...defaultState(plainMeta, 'en'), ...c }, plainMeta, 'en'), toHash({ ...defaultState(smeta, 'en'), ...c }, smeta, 'en'));
  }
});

test('variantDownloads: four files with a prefixed download name; none without variants', () => {
  assert.deepEqual(variantDownloads(meta()), [
    { href: 'data/noproc/meta.json', name: 'noproc_meta.json' }, { href: 'data/noproc/scores_H.csv', name: 'noproc_scores_H.csv' },
    { href: 'data/noproc/scores_S.csv', name: 'noproc_scores_S.csv' }, { href: 'data/noproc/chamber_congress.csv', name: 'noproc_chamber_congress.csv' }]);
  assert.deepEqual(variantDownloads({}), []);
  assert.ok(DICT.ja['about.files.variant'] && DICT.en['about.files.variant']);
});

test('i18n: every proc / variant key exists in both languages', () => {
  const keys = ['proc.label', 'proc.in', 'proc.ex', 'proc.tag.ex', 'proc.loading', 'proc.error', 'proc.note', 'proc.note.full', 'proc.nocell', 'proc.nomeasure', 'axis.fixed.variant', 'about.variant.cov', 'about.variant.cov.H', 'about.variant.cov.S'];
  for (const k of keys) for (const lang of ['ja', 'en']) assert.ok(DICT[lang][k], `${lang} ${k}`);
  assert.ok(DICT.en['proc.tag.ex'].startsWith(' ('));
  assert.ok(DICT.ja['proc.note'].includes('{h}') && DICT.ja['proc.note'].includes('{s}') && DICT.en['proc.note'].includes('{h}'));
  assert.ok(['h1', 'h2', 's1', 's2'].every((p) => DICT.ja['about.variant.cov'].includes('{' + p + '}') && DICT.en['about.variant.cov'].includes('{' + p + '}')));
});
