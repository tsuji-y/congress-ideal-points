import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCSV, toCSV, parseNum, partyKey, quantile, median, mean, sd, summary, pearson, niceTicks, tickDecimals,
  linearScale, histogram, congressTicks, layoutLabels, parseHash, buildHash, congressStartYear, padDomain, robustRange, snapCongress, splitParas,
  isolatedIdx, histAxis, scatterAxis, maxBinCount,
} from '../docs/assets/util.js';
import { bandPath } from '../docs/assets/dom.js';

test('isolatedIdx: a value between gaps, or at an end next to a gap', () => {
  const P = (ys) => ys.map((y, i) => ({ x: 70 + i, y }));
  assert.deepEqual(isolatedIdx(P([1, NaN, 2, NaN, 3, 4])), [0, 2]);
  assert.deepEqual(isolatedIdx(P([NaN, 1, 2, NaN, NaN, 5])), [5]);
  assert.deepEqual(isolatedIdx(P([7])), [0]);
  assert.deepEqual(isolatedIdx(P([])), []);
  assert.deepEqual(isolatedIdx([{ x: 1, lo: 0 }, { x: 2, lo: NaN }], 'lo'), [0]);
});
test('bandPath: a single Congress between gaps is a bar 6 px wide; longer runs are polygons', () => {
  const x = (v) => v * 10; const y = (v) => 100 - v * 10;
  const pts = [{ x: 1, lo: 0, hi: 1 }, { x: 2, lo: NaN, hi: NaN }, { x: 3, lo: 0, hi: 2 }, { x: 4, lo: 1, hi: 3 }];
  assert.equal(bandPath(pts, x, y), 'M7.0,90.0L13.0,90.0L13.0,100.0L7.0,100.0Z' + 'M30.0,80.0L40.0,70.0L40.0,90.0L30.0,100.0Z');
});

test('parseCSV: plain, quoted commas, escaped quotes, CRLF, empty fields', () => {
  const t = 'a,b,c\r\n1,"SANDERS, Bernard",\n2,"say ""hi""",x\n';
  assert.deepEqual(parseCSV(t), [['a', 'b', 'c'], ['1', 'SANDERS, Bernard', ''], ['2', 'say "hi"', 'x']]);
});
test('parseCSV: no trailing newline, trailing empty field, newline inside quotes', () => {
  assert.deepEqual(parseCSV('a,b\n1,'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(parseCSV('a\n"x\ny"'), [['a'], ['x\ny']]);
  assert.deepEqual(parseCSV(''), []);
});
test('parseCSV: members.csv style rows', () => {
  const r = parseCSV('icpsr,name,bioguide,born,died\n99,"O\'BRIEN, Tim",O000001,1950,\n');
  assert.equal(r[1][1], "O'BRIEN, Tim");
  assert.equal(r[1].length, 5);
  assert.equal(r[1][4], '');
});
test('toCSV round trip', () => {
  const rows = [['a', 'b'], ['x,y', 'q"r'], ['', '1']];
  assert.deepEqual(parseCSV(toCSV(rows)), rows);
});
test('parseNum / partyKey', () => {
  assert.ok(Number.isNaN(parseNum('')));
  assert.equal(parseNum('-0.25'), -0.25);
  assert.equal(partyKey(100), 'D');
  assert.equal(partyKey('200'), 'R');
  assert.equal(partyKey(328), 'O');
  assert.equal(partyKey(''), 'O');
});
test('quantile / median / mean / sd', () => {
  const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(median(v), 5.5);
  assert.equal(quantile(v, 0.25), 3.25);
  assert.equal(quantile(v, 0.75), 7.75);
  assert.equal(median([3, 1, 2]), 2);
  assert.ok(Number.isNaN(median([])));
  assert.equal(median([NaN, 1, 3]), 2);
  assert.equal(mean([1, 2, 3, NaN]), 2);
  assert.ok(Math.abs(sd([2, 4, 4, 4, 5, 5, 7, 9]) - 2.138089935) < 1e-8);
  assert.ok(Number.isNaN(sd([1])));
  const s = summary([1, 2, 3, 4]);
  assert.equal(s.n, 4); assert.equal(s.med, 2.5); assert.equal(s.min, 1); assert.equal(s.max, 4);
});
test('pearson', () => {
  const a = pearson([1, 2, 3, 4], [2, 4, 6, 8]);
  assert.ok(Math.abs(a.r - 1) < 1e-12); assert.equal(a.n, 4);
  assert.ok(Math.abs(pearson([1, 2, 3, 4], [8, 6, 4, 2]).r + 1) < 1e-12);
  const b = pearson([1, 2, NaN, 4, 5], [1, 3, 9, 2, 5]);
  assert.equal(b.n, 4);
  assert.ok(Number.isNaN(pearson([1, 1, 1], [1, 2, 3]).r));
  assert.ok(Number.isNaN(pearson([1, 2], [1, 2]).r));
});
test('niceTicks', () => {
  assert.deepEqual(niceTicks(0, 1, 5), [0, 0.2, 0.4, 0.6, 0.8, 1]);
  assert.deepEqual(niceTicks(46, 119, 7), [50, 60, 70, 80, 90, 100, 110]);
  assert.deepEqual(niceTicks(-1.04, 1.04, 5), [-1, -0.5, 0, 0.5, 1]);
  assert.deepEqual(niceTicks(0, 100, 4), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(niceTicks(3, 3), [3]);
  const t = niceTicks(0.1, 0.35, 5);
  assert.ok(t.every((v) => v >= 0.1 - 1e-9 && v <= 0.35 + 1e-9));
  assert.equal(tickDecimals([0, 0.5, 1]), 1);
  assert.equal(tickDecimals([0, 20, 40]), 0);
  assert.equal(tickDecimals([0, 0.25, 0.5]), 2);
});
test('linearScale + invert, padDomain', () => {
  const f = linearScale(0, 10, 100, 200);
  assert.equal(f(5), 150); assert.equal(f.invert(150), 5);
  const g = linearScale(0, 1, 50, 0);
  assert.equal(g(1), 0);
  assert.deepEqual(padDomain(0, 10, 0.1), [-1, 11]);
});
test('histogram', () => {
  assert.deepEqual(histogram([0, 0.1, 0.5, 0.99, 1, NaN, 2], 0, 1, 2), [2, 3]);
});
test('hash read/write round trip', () => {
  assert.deepEqual(parseHash('#/dist?dm=irt1&dc=116'), { tab: 'dist', params: { dm: 'irt1', dc: '116' } });
  assert.deepEqual(parseHash(''), { tab: '', params: {} });
  assert.deepEqual(parseHash('#/about'), { tab: 'about', params: {} });
  const h = buildHash('ts', { tm: 'irt1', thl: '1,2', lang: 'ja', empty: '', n: undefined });
  assert.equal(h, '#/ts?tm=irt1&thl=1%2C2&lang=ja');
  assert.deepEqual(parseHash(h), { tab: 'ts', params: { tm: 'irt1', thl: '1,2', lang: 'ja' } });
  assert.equal(buildHash('about', {}), '#/about');
  const u = buildHash('mem', { q: '日本 語&=' });
  assert.equal(parseHash(u).params.q, '日本 語&=');
});
test('congressStartYear', () => {
  assert.equal(congressStartYear(46), 1879);
  assert.equal(congressStartYear(119), 2025);
});

test('congressTicks: every 10 when they fit, sparser when narrow, nice ticks for short spans', () => {
  assert.deepEqual(congressTicks(46, 119, 700), [50, 60, 70, 80, 90, 100, 110]);
  assert.deepEqual(congressTicks(46, 119, 300), [60, 80, 100]);
  assert.deepEqual(congressTicks(103, 117, 700), [105, 110, 115]);
  const short = congressTicks(100, 106, 600);
  assert.ok(short.every((v) => v >= 100 && v <= 106 && Number.isInteger(v)));
});

const minGapOk = (ys, gap) => { const s = ys.slice().sort((a, b) => a - b); return s.every((v, i) => i === 0 || v - s[i - 1] >= gap - 1e-9); };
test('layoutLabels: far apart labels stay put', () => {
  assert.deepEqual(layoutLabels([20, 60, 100], { gap: 13, minY: 0, maxY: 200 }), [20, 60, 100]);
  assert.deepEqual(layoutLabels([], {}), []);
  assert.deepEqual(layoutLabels([50], { gap: 13, minY: 0, maxY: 100 }), [50]);
});
test('layoutLabels: two overlapping labels are separated symmetrically, order kept', () => {
  const r = layoutLabels([50, 52], { gap: 13, minY: 0, maxY: 200 });
  assert.ok(r[1] - r[0] >= 13 - 1e-9);
  assert.ok(Math.abs((r[0] + r[1]) / 2 - 51) < 1e-9);
  const same = layoutLabels([80, 80], { gap: 13, minY: 0, maxY: 200 });
  assert.ok(same[0] < same[1] && Math.abs(same[1] - same[0] - 13) < 1e-9);
});
test('layoutLabels: three or more overlapping labels, input order not sorted', () => {
  const t = [100, 98, 101, 99];
  const r = layoutLabels(t, { gap: 13, minY: 0, maxY: 300 });
  assert.ok(minGapOk(r, 13));
  // value order preserved: sorting targets and positions gives the same permutation
  const byT = t.map((v, i) => i).sort((a, b) => t[a] - t[b] || a - b);
  const byR = r.map((v, i) => i).sort((a, b) => r[a] - r[b]);
  assert.deepEqual(byT, byR);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(Math.abs(mean(r) - mean(t)) < 1e-9); // cluster stays centred
});
test('layoutLabels: stays inside the range at the top and the bottom', () => {
  const top = layoutLabels([2, 3, 4], { gap: 13, minY: 6, maxY: 200 });
  assert.equal(top[0], 6); assert.ok(minGapOk(top, 13));
  const bot = layoutLabels([198, 199, 200], { gap: 13, minY: 6, maxY: 194 });
  assert.equal(bot[2], 194); assert.ok(minGapOk(bot, 13)); assert.ok(bot[0] >= 6);
  // a cluster pushed to the bottom must merge with a label above it
  const chain = layoutLabels([150, 183, 190], { gap: 13, minY: 0, maxY: 194 });
  assert.ok(minGapOk(chain, 13) && Math.max(...chain) <= 194 + 1e-9 && chain[0] < 150 + 1e-9);
  // not enough room: packed from the top with the gap
  const tight = layoutLabels([5, 5, 5], { gap: 13, minY: 0, maxY: 20 });
  assert.deepEqual(tight.map((v) => Math.round(v)), [0, 13, 26]);
});

test('robustRange: no outliers keeps min and max', () => {
  const r = robustRange([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(r, { lo: 1, hi: 10, min: 1, max: 10, nBelow: 0, nAbove: 0 });
});
test('robustRange: one extreme value is cut', () => {
  const r = robustRange([-14.8, -0.5, -0.4, -0.3, -0.2, 0.1, 0.3, 0.5, 0.6, 0.7]);
  assert.equal(r.nBelow, 1);
  assert.equal(r.nAbove, 0);
  assert.equal(r.lo, -0.5);
  assert.equal(r.hi, 0.7);
  assert.equal(r.min, -14.8);
  const u = robustRange([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]);
  assert.equal(u.nAbove, 1);
  assert.equal(u.hi, 9);
  assert.equal(u.max, 100);
});
test('robustRange: fewer than 8 values or zero IQR cuts nothing', () => {
  assert.deepEqual(robustRange([1, 2, 3, 4, 5, 6, 1000]), { lo: 1, hi: 1000, min: 1, max: 1000, nBelow: 0, nAbove: 0 });
  assert.deepEqual(robustRange([5, 5, 5, 5, 5, 5, 5, 5, 5, 99]), { lo: 5, hi: 99, min: 5, max: 99, nBelow: 0, nAbove: 0 });
});
test('robustRange: non-finite values ignored; empty gives NaN', () => {
  const r = robustRange([NaN, Infinity, 1, 2, 3, 4, 5, 6, 7, 8, undefined, null].filter((v) => v !== null));
  assert.equal(r.min, 1);
  assert.equal(r.max, 8);
  assert.equal(r.nBelow + r.nAbove, 0);
  const e = robustRange([NaN, Infinity]);
  assert.ok(Number.isNaN(e.lo) && Number.isNaN(e.hi) && Number.isNaN(e.min) && Number.isNaN(e.max));
  assert.equal(e.nBelow, 0);
});
test('snapCongress: nearest Congress inside the range; empty range leaves it', () => {
  assert.equal(snapCongress(119, 103, 117), 117);
  assert.equal(snapCongress(50, 103, 117), 103);
  assert.equal(snapCongress(110, 103, 117), 110);
  assert.equal(snapCongress(119, 120, 110), 119);
  assert.equal(snapCongress(119, NaN, 5), 119);
});
test('splitParas: blank lines separate paragraphs; single newlines and empty input do not', () => {
  assert.deepEqual(splitParas('one\n\ntwo\n \nthree'), ['one', 'two', 'three']);
  assert.deepEqual(splitParas('a line\nstill the same paragraph'), ['a line\nstill the same paragraph']);
  assert.deepEqual(splitParas('  padded  \r\n\r\n next '), ['padded', 'next']);
  assert.deepEqual(splitParas(''), []);
  assert.deepEqual(splitParas(undefined), []);
  assert.deepEqual(splitParas('\n\n\n'), []);
});

test('histAxis / scatterAxis: percent measures use the whole [0, 100]; no values gives a default', () => {
  const v = [0, 2, 50, 98, 100];
  assert.deepEqual(histAxis(v, true), [0, 100]);
  assert.deepEqual(scatterAxis(v, true), [0, 100]);
  // a tail far below the bulk (outside the outer fences) stays inside the percent axis
  const tail = [...Array(40).fill(0).map((_, i) => 85 + (i % 15)), 8, 12, 20];
  assert.deepEqual(histAxis(tail, true), [0, 100]);
  assert.deepEqual(scatterAxis(tail, true), [0, 100]);
  assert.ok(histAxis(tail, false)[0] > 20); // a position-type axis still ignores such outliers
  assert.deepEqual(histAxis([], true), [0, 100]);
  const [a, b] = histAxis(v, false);
  assert.ok(a < 0 && b > 100);
  assert.deepEqual(histAxis([], false), [-1, 1]);
  assert.deepEqual(scatterAxis([], false), [0, 1]);
});
test('maxBinCount: the largest bin count over groups', () => {
  assert.equal(maxBinCount([[0.1, 0.2, 0.3, 0.9], [0.5, 0.6]], 0, 1, 2), 3);
  assert.equal(maxBinCount([], 0, 1, 2), 0);
});
