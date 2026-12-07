// Pure helper functions (no DOM). Covered by site/tests/util.test.mjs.

/** Parse CSV text into an array of string arrays. Handles quotes, "" escapes, commas and newlines inside quotes. */
export function parseCSV(text) {
  const rows = [];
  let row = [];
  const n = text.length;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const re = /[^,\r\n]*/y;
  while (i < n) {
    let field;
    if (text[i] === '"') {
      i++;
      field = '';
      for (;;) {
        const j = text.indexOf('"', i);
        if (j < 0) { field += text.slice(i); i = n; break; }
        field += text.slice(i, j);
        if (text[j + 1] === '"') { field += '"'; i = j + 2; continue; }
        i = j + 1;
        break;
      }
      // tolerate junk between closing quote and delimiter
      re.lastIndex = i;
      re.exec(text);
      field += text.slice(i, re.lastIndex);
      i = re.lastIndex;
    } else {
      re.lastIndex = i;
      re.exec(text);
      field = text.slice(i, re.lastIndex);
      i = re.lastIndex;
    }
    row.push(field);
    const c = text[i];
    if (c === ',') { i++; if (i >= n) row.push(''); continue; }
    if (c === '\r') i++;
    if (text[i] === '\n') i++;
    rows.push(row);
    row = [];
  }
  if (row.length) rows.push(row);
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

export function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCSV(rows) {
  return rows.map((r) => r.map(csvEscape).join(',')).join('\n') + '\n';
}

/** '' -> NaN */
export function parseNum(s) {
  if (s === undefined || s === null || s === '') return NaN;
  const v = Number(s);
  return Number.isFinite(v) ? v : NaN;
}

/** Party key from Voteview party_code: 100 = D, 200 = R, others = O. */
export function partyKey(code) {
  const c = Number(code);
  if (c === 100) return 'D';
  if (c === 200) return 'R';
  return 'O';
}

export const finite = (a) => a.filter((v) => Number.isFinite(v));

/** Linear-interpolation quantile (type 7) of an ascending-sorted array. */
export function quantileSorted(sorted, p) {
  const n = sorted.length;
  if (!n) return NaN;
  if (n === 1) return sorted[0];
  const h = (n - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (h - lo);
}

export function quantile(values, p) {
  const s = finite(values).sort((a, b) => a - b);
  return quantileSorted(s, p);
}

export const median = (values) => quantile(values, 0.5);

export function mean(values) {
  const v = finite(values);
  if (!v.length) return NaN;
  let s = 0;
  for (const x of v) s += x;
  return s / v.length;
}

/** Sample standard deviation (n-1). NaN when n < 2. */
export function sd(values) {
  const v = finite(values);
  if (v.length < 2) return NaN;
  const m = mean(v);
  let s = 0;
  for (const x of v) s += (x - m) * (x - m);
  return Math.sqrt(s / (v.length - 1));
}

export function summary(values) {
  const s = finite(values).sort((a, b) => a - b);
  const n = s.length;
  if (!n) return { n: 0, mean: NaN, sd: NaN, q1: NaN, med: NaN, q3: NaN, min: NaN, max: NaN };
  return {
    n,
    mean: mean(s),
    sd: sd(s),
    q1: quantileSorted(s, 0.25),
    med: quantileSorted(s, 0.5),
    q3: quantileSorted(s, 0.75),
    min: s[0],
    max: s[n - 1],
  };
}

/** Pearson correlation over pairs where both are finite. Returns {r, n}. */
export function pearson(xs, ys) {
  let n = 0, sx = 0, sy = 0;
  for (let i = 0; i < xs.length; i++) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) { n++; sx += xs[i]; sy += ys[i]; }
  }
  if (n < 3) return { r: NaN, n };
  const mx = sx / n, my = sy / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < xs.length; i++) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) {
      const dx = xs[i] - mx, dy = ys[i] - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
  }
  if (sxx === 0 || syy === 0) return { r: NaN, n };
  return { r: sxy / Math.sqrt(sxx * syy), n };
}

/** "Nice" tick values covering [min, max] (ticks lie inside the range). */
export function niceTicks(min, max, count = 6) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) return [min];
  if (min > max) [min, max] = [max, min];
  const rough = (max - min) / Math.max(1, count);
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const f = rough / pow;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * pow;
  const out = [];
  const start = Math.ceil(min / step - 1e-9) * step;
  for (let v = start; v <= max + step * 1e-9; v += step) {
    out.push(Number(v.toFixed(10)));
  }
  return out;
}

/**
 * Tick values for a Congress axis: every 10 Congresses when they fit (about 46px each), otherwise every 20 or 40.
 * Short ranges (span <= 12) fall back to niceTicks.
 */
export function congressTicks(c0, c1, width) {
  const nice = () => niceTicks(c0, c1, Math.max(2, Math.floor(width / 50))).filter(Number.isInteger);
  if (c1 - c0 <= 12) return niceTicks(c0, c1, Math.max(2, Math.floor(width / 50))).filter(Number.isInteger);
  for (const step of [10, 20, 40]) {
    const out = [];
    for (let v = Math.ceil(c0 / step) * step; v <= c1; v += step) out.push(v);
    if (step === 10 && out.length < 3) {
      const five = [];
      for (let v = Math.ceil(c0 / 5) * 5; v <= c1; v += 5) five.push(v);
      return five.length * 46 <= width ? five : nice();
    }
    if (out.length * 46 <= width || step === 40) return out;
  }
  return [];
}

/** Decimal places needed to print ticks of the given list. */
export function tickDecimals(ticks) {
  if (ticks.length < 2) return 0;
  const step = Math.abs(ticks[1] - ticks[0]);
  if (step >= 1) return 0;
  for (let d = 1; d <= 6; d++) {
    const k = step * Math.pow(10, d);
    if (Math.abs(k - Math.round(k)) < 1e-6) return d;
  }
  return 6;
}

export function linearScale(d0, d1, r0, r1) {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  const f = (v) => r0 + (v - d0) * k;
  f.invert = (p) => (k === 0 ? d0 : d0 + (p - r0) / k);
  f.domain = [d0, d1];
  f.range = [r0, r1];
  return f;
}

/** Expand [lo, hi] by a fraction on both sides; degenerate ranges get +-1. */
export function padDomain(lo, hi, frac = 0.05) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo === hi) return [lo - 1, hi + 1];
  const p = (hi - lo) * frac;
  return [lo - p, hi + p];
}

/**
 * Axis range that ignores extreme outliers (Tukey outer fences, k * IQR beyond the quartiles).
 * Returns {lo, hi, min, max, nBelow, nAbove}: lo/hi = most extreme values inside the fences; min/max = overall.
 * With fewer than 8 finite values or IQR = 0, nothing is cut (lo = min, hi = max).
 */
export function robustRange(values, k = 3) {
  const s = finite(values).sort((a, b) => a - b);
  const n = s.length;
  if (!n) return { lo: NaN, hi: NaN, min: NaN, max: NaN, nBelow: 0, nAbove: 0 };
  const min = s[0], max = s[n - 1];
  const q1 = quantileSorted(s, 0.25), q3 = quantileSorted(s, 0.75);
  const iqr = q3 - q1;
  if (n < 8 || !(iqr > 0)) return { lo: min, hi: max, min, max, nBelow: 0, nAbove: 0 };
  const fLo = q1 - k * iqr, fHi = q3 + k * iqr;
  let lo = max, hi = min, nBelow = 0, nAbove = 0;
  for (const v of s) {
    if (v < fLo) nBelow++;
    else if (v > fHi) nAbove++;
    else { if (v < lo) lo = v; if (v > hi) hi = v; }
  }
  return { lo, hi, min, max, nBelow, nAbove };
}

/** Histogram counts over [x0, x1] with nbins equal bins (x1 included in last bin). */
export function histogram(values, x0, x1, nbins) {
  const counts = new Array(nbins).fill(0);
  const w = (x1 - x0) / nbins;
  for (const v of values) {
    if (!Number.isFinite(v) || v < x0 || v > x1) continue;
    let b = Math.floor((v - x0) / w);
    if (b >= nbins) b = nbins - 1;
    counts[b]++;
  }
  return counts;
}

/**
 * Fixed axis for a histogram, the same for every Congress. Percent measures: the whole [0, 100] (a range fitted to the
 * pooled values cut off up to a tenth of a chamber in the Congresses where many members sit far below the rest).
 * Other measures: robustRange of the values, padded by 4% of the width; no finite values -> [-1, 1].
 */
export function histAxis(values, percent = false) {
  if (percent) return [0, 100];
  const rr = robustRange(values);
  if (!Number.isFinite(rr.lo)) return [-1, 1];
  const p = (rr.hi - rr.lo || 1) * 0.04;
  return [rr.lo - p, rr.hi + p];
}

/**
 * Fixed axis for a scatter, the same for every Congress. Percent measures: the whole [0, 100] (as histAxis).
 * Other measures: robustRange of the values, padDomain(lo, hi, 0.06); no finite values -> [0, 1].
 */
export function scatterAxis(values, percent = false) {
  if (percent) return [0, 100];
  const rr = robustRange(values);
  if (!Number.isFinite(rr.lo)) return [0, 1];
  return padDomain(rr.lo, rr.hi, 0.06);
}

/** Largest bin count over several groups of values (each group is histogrammed over [x0, x1] with nbins bins). 0 when empty. */
export function maxBinCount(groups, x0, x1, nbins) {
  let mx = 0;
  for (const g of groups) for (const n of histogram(g, x0, x1, nbins)) if (n > mx) mx = n;
  return mx;
}

/** Indexes of the points with a finite value whose neighbours in the array (where they exist) have none.
 *  A line through such a point draws nothing (see linePath), so the chart marks it instead. */
export function isolatedIdx(pts, key = 'y') {
  const ok = pts.map((p) => p != null && Number.isFinite(p[key]));
  const out = [];
  ok.forEach((v, i) => { if (v && !(i > 0 && ok[i - 1]) && !(i < ok.length - 1 && ok[i + 1])) out.push(i); });
  return out;
}

/** Move Congress c to the nearest Congress in [lo, hi]; unchanged when the range is empty (lo > hi) or invalid. */
export function snapCongress(c, lo, hi) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi) return c;
  return Math.min(hi, Math.max(lo, c));
}

export function fmtNum(v, digits = 3) {
  if (!Number.isFinite(v)) return '–';
  return v.toFixed(digits);
}

/** Split a long note into paragraphs: a blank line starts a new paragraph. */
export const splitParas = (text) => String(text == null ? '' : text).split(/\r?\n[ \t]*\r?\n/).map((p) => p.trim()).filter(Boolean);

/** Split a string list stored in the hash ("a,b,c") */
export const splitList = (s) => (s ? String(s).split(',').filter(Boolean) : []);

/**
 * Hash <-> state.  Format: #/<tab>?key=value&key=value
 * parseHash("#/dist?dm=irt1&dc=100") -> { tab: 'dist', params: { dm: 'irt1', dc: '100' } }
 */
export function parseHash(hash) {
  let h = String(hash || '').replace(/^#/, '');
  if (h.startsWith('/')) h = h.slice(1);
  const q = h.indexOf('?');
  const tab = (q < 0 ? h : h.slice(0, q)) || '';
  const params = {};
  if (q >= 0) {
    for (const part of h.slice(q + 1).split('&')) {
      if (!part) continue;
      const e = part.indexOf('=');
      const k = decodeURIComponent(e < 0 ? part : part.slice(0, e));
      const v = e < 0 ? '' : decodeURIComponent(part.slice(e + 1).replace(/\+/g, ' '));
      params[k] = v;
    }
  }
  return { tab, params };
}

export function buildHash(tab, params = {}) {
  const parts = [];
  for (const k of Object.keys(params)) {
    const v = params[k];
    if (v === undefined || v === null || v === '') continue;
    parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
  }
  return '#/' + tab + (parts.length ? '?' + parts.join('&') : '');
}

/** Congress -> start year (1789 + 2(n-1)). */
export const congressStartYear = (n) => 1789 + 2 * (n - 1);

/**
 * Vertical placement of labels at the end of lines so that they do not overlap.
 * targets: array of preferred y positions (label centres). Returns positions in the same order.
 * Order of values is preserved; neighbours are at least `gap` apart; everything stays inside [minY, maxY]
 * (if the labels cannot all fit, they are packed from minY with the given gap).
 * Overlapping labels form clusters that are centred on their targets (least squares).
 */
export function layoutLabels(targets, { gap = 13, minY = 0, maxY = Infinity } = {}) {
  const n = targets.length;
  if (!n) return [];
  const order = targets.map((y, i) => i).sort((a, b) => targets[a] - targets[b] || a - b);
  let cl = order.map((i) => ({ idx: [i], top: targets[i] }));
  const topOf = (c) => {
    let s = 0;
    c.idx.forEach((i, k) => { s += targets[i] - k * gap; });
    let top = s / c.idx.length;
    top = Math.min(top, maxY - (c.idx.length - 1) * gap);
    return Math.max(top, minY);
  };
  for (let guard = 0; guard < n + 2; guard++) {
    cl.forEach((c) => { c.top = topOf(c); });
    let merged = false;
    for (let k = 1; k < cl.length; k++) {
      const p = cl[k - 1], c = cl[k];
      if (p.top + p.idx.length * gap > c.top + 1e-9) {
        cl.splice(k - 1, 2, { idx: p.idx.concat(c.idx), top: p.top });
        merged = true;
        break;
      }
    }
    if (!merged) break;
  }
  const out = new Array(n);
  for (const c of cl) c.idx.forEach((i, k) => { out[i] = c.top + k * gap; });
  return out;
}
