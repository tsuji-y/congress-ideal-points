import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, applyHash, toHash, browserLang, normalizeState, effectivePeriod } from '../docs/assets/state.js';

const meta = {
  congress_min: 46, congress_max: 119,
  measures: [{ id: 'pu', between_party: true }, { id: 'irt1', between_party: true }, { id: 'sg', between_party: true }, { id: 'br_aj', between_party: true }],
  chamber_series: [{ id: 'pu_vote_share' }],
};

test('browserLang: ja only for ja*', () => {
  assert.equal(browserLang('ja'), 'ja');
  assert.equal(browserLang('ja-JP'), 'ja');
  assert.equal(browserLang('en-US'), 'en');
  assert.equal(browserLang(undefined), 'en');
  assert.equal(defaultState(meta, 'ja-JP').lang, 'ja');
});

test('default state has no hash params', () => {
  const st = defaultState(meta, 'en');
  assert.equal(toHash(st, meta, 'en'), '#/ts');
});

test('round trip for each tab', () => {
  const base = defaultState(meta, 'en');
  const cases = [
    { tab: 'ts', tm: 'irt1', td: 1, tch: 'S', tstat: 'gap', tidx: true, tms: ['pu', 'sg'], tcs: ['pu_vote_share'], thl: [10563, 4], tfrom: 103, tto: 117 },
    { tab: 'dist', dm: 'pu', dc: 100, dv: 'h2' },
    { tab: 'cmp', xm: 'irt1', xd: 1, ym: 'br_aj', yd: 0, cc: 110, cch: 'S', chl: [99] },
    { tab: 'mem', mem: 14872 },
    { tab: 'about' },
  ];
  for (const c of cases) {
    for (const lang of ['en', 'ja']) {
      const st = { ...base, ...c, lang };
      const hash = toHash(st, meta, 'en');
      const back = applyHash(defaultState(meta, 'en'), hash, meta, 'en');
      assert.deepEqual(back, st, hash);
    }
  }
});

test('invalid values fall back to defaults', () => {
  const st = applyHash(defaultState(meta, 'en'), '#/ts?tm=zzz&tch=X&tstat=q&tms=pu,bogus,irt1,sg,br_aj&dc=999', meta, 'en');
  assert.equal(st.tm, 'pu');
  assert.equal(st.tch, 'B');
  assert.equal(st.tstat, 'band');
  assert.deepEqual(st.tms, ['pu', 'irt1']);
  const st2 = applyHash(st, '#/dist?dc=999&dm=pu', meta, 'en');
  assert.equal(st2.dc, 119);
  assert.equal(applyHash(st, '#/nope', meta, 'en').tab, 'ts');
});

test('other tabs keep their in-memory state', () => {
  const prev = { ...defaultState(meta, 'en'), tm: 'irt1' };
  const st = applyHash(prev, '#/dist?dm=pu', meta, 'en');
  assert.equal(st.tm, 'irt1');
  assert.equal(st.dm, 'pu');
});

test('language in hash overrides browser default', () => {
  const st = applyHash(defaultState(meta, 'en'), '#/ts?lang=ja', meta, 'en');
  assert.equal(st.lang, 'ja');
  assert.ok(toHash(st, meta, 'en').includes('lang=ja'));
  assert.ok(!toHash(st, meta, 'ja').includes('lang'));
});

test('period keys: clamped and ordered; defaults omitted', () => {
  const st = applyHash(defaultState(meta, 'en'), '#/ts?tfrom=117&tto=103', meta, 'en');
  assert.equal(st.tfrom, 103); assert.equal(st.tto, 117);
  const st2 = applyHash(defaultState(meta, 'en'), '#/ts?tfrom=1&tto=500', meta, 'en');
  assert.equal(st2.tfrom, 46); assert.equal(st2.tto, 119);
  assert.equal(toHash(st2, meta, 'en'), '#/ts?tfrom=46&tto=119'); // explicit full period is kept in the URL
  assert.equal(applyHash(defaultState(meta, 'en'), '#/dist?dv=zzz', meta, 'en').dv, 'sc');
});

test('period defaults follow the measure; explicit values win', () => {
  const st = defaultState(meta, 'en');
  assert.equal(st.tfrom, null);
  assert.deepEqual(effectivePeriod(st, meta, [103, 117]), [103, 117]);
  assert.deepEqual(effectivePeriod(st, meta), [46, 119]);
  assert.deepEqual(effectivePeriod({ ...st, tfrom: 50, tto: null }, meta, [103, 117]), [50, 117]);
  assert.deepEqual(effectivePeriod({ ...st, tfrom: 46, tto: 119 }, meta, [103, 117]), [46, 119]);
  assert.equal(toHash(st, meta, 'en'), '#/ts'); // auto period is not written
});

test('gap statistic is dropped when the measure has no between-party meaning', () => {
  const m2 = { ...meta, measures: [{ id: 'irt1', between_party: true }, { id: 'pu', between_party: false }] };
  const st = applyHash(defaultState(m2, 'en'), '#/ts?tm=pu&tstat=gap', m2, 'en');
  assert.equal(st.tstat, 'band');
  assert.equal(toHash(st, m2, 'en'), '#/ts'); // tm=pu is the default here, and the gap statistic is gone
  assert.equal(normalizeState({ ...st, tm: 'irt1', tstat: 'gap' }, m2).tstat, 'gap');
  assert.equal(normalizeState({ ...st, tm: 'pu', tstat: 'gap' }, m2).tstat, 'band');
});
