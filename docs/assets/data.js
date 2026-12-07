// Data loading and indexing. buildData() is pure (testable in node); loadAll() uses fetch.
import { parseCSV, parseNum, partyKey, summary, median, finite, histAxis, scatterAxis, maxBinCount } from './util.js';

export const PARTIES = ['D', 'R', 'O'];
export const CHAMBERS = ['H', 'S'];
export const DATA_FILES = ['meta.json', 'scores_H.csv', 'scores_S.csv', 'members.csv', 'chamber_congress.csv', 'methods.json'];

// Variant of the estimates computed without procedural votes. Its columns are merged into the default data under
// the suffix "@noproc" (never "np": that is Voteview's Nokken-Poole).
export const VARIANT_ID = 'noproc';
const VSUFFIX = '@' + VARIANT_ID;

export const L = (obj, lang) => (obj && (obj[lang] ?? obj.en ?? obj.ja)) || '';

/**
 * fetch + read the body, retrying on network errors and 5xx (not on 4xx).
 * delays: waits (ms) before each retry, i.e. [300, 900] = up to 2 retries. fetchFn / sleep are injectable for tests.
 */
export async function fetchWithRetry(url, { json = false, fetchFn = (u) => fetch(u), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), delays = [300, 900] } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (attempt > 0) await sleep(delays[attempt - 1]);
    try {
      const r = await fetchFn(url);
      if (!r.ok) {
        const e = new Error(url + ' ' + r.status);
        e.status = r.status;
        if (r.status < 500) { e.noRetry = true; throw e; }
        throw e;
      }
      return json ? await r.json() : await r.text();
    } catch (e) {
      lastErr = e;
      if (e && e.noRetry) throw e;
    }
  }
  throw lastErr;
}

export async function loadAll(base = 'data/') {
  const get = (f, json) => fetchWithRetry(base + f, { json });
  const [meta, members, h, s, cc, methods] = await Promise.all([
    get('meta.json', true), get('members.csv'), get('scores_H.csv'), get('scores_S.csv'),
    get('chamber_congress.csv'), get('methods.json', true),
  ]);
  return buildData(meta, members, { H: h, S: s }, cc, methods);
}

function parseScores(text, cols) {
  const rows = parseCSV(text);
  const head = rows[0] || [];
  const idx = {};
  head.forEach((h, i) => { idx[h] = i; });
  const n = Math.max(0, rows.length - 1);
  const t = {
    n,
    header: head,
    congress: new Int16Array(n),
    icpsr: new Int32Array(n),
    partyCode: new Int32Array(n),
    party: new Array(n),
    state: new Array(n),
    district: new Array(n),
    cols: {},
    byCongress: new Map(),
  };
  for (const c of cols) t.cols[c] = new Float64Array(n).fill(NaN);
  const colIdx = cols.map((c) => idx[c]);
  for (let r = 1; r <= n; r++) {
    const row = rows[r];
    const i = r - 1;
    const cg = Number(row[idx.congress]);
    t.congress[i] = cg;
    t.icpsr[i] = Number(row[idx.icpsr]);
    const pc = row[idx.party_code] === '' ? NaN : Number(row[idx.party_code]);
    t.partyCode[i] = Number.isFinite(pc) ? pc : 0;
    t.party[i] = partyKey(pc);
    t.state[i] = row[idx.state] || '';
    t.district[i] = row[idx.district] || '';
    for (let k = 0; k < cols.length; k++) {
      if (colIdx[k] !== undefined) t.cols[cols[k]][i] = parseNum(row[colIdx[k]]);
    }
    let a = t.byCongress.get(cg);
    if (!a) { a = []; t.byCongress.set(cg, a); }
    a.push(i);
  }
  return t;
}

export function buildData(meta, membersTxt, scoresTxt, ccTxt, methods) {
  const cols = [];
  for (const m of meta.measures) for (const c of m.columns) if (!cols.includes(c)) cols.push(c);
  const scores = {};
  for (const ch of CHAMBERS) scores[ch] = parseScores(scoresTxt[ch], cols);

  const members = new Map();
  const mrows = parseCSV(membersTxt);
  const mh = mrows[0] || [];
  const mi = {};
  mh.forEach((h, i) => { mi[h] = i; });
  for (let r = 1; r < mrows.length; r++) {
    const row = mrows[r];
    const id = Number(row[mi.icpsr]);
    members.set(id, {
      icpsr: id, name: row[mi.name] || '', bioguide: row[mi.bioguide] || '',
      born: row[mi.born] || '', died: row[mi.died] || '',
    });
  }

  // member -> rows (both chambers), sorted by congress
  const memberRows = new Map();
  for (const ch of CHAMBERS) {
    const s = scores[ch];
    for (let i = 0; i < s.n; i++) {
      let a = memberRows.get(s.icpsr[i]);
      if (!a) { a = []; memberRows.set(s.icpsr[i], a); }
      a.push({ ch, i, congress: s.congress[i] });
    }
  }
  for (const a of memberRows.values()) a.sort((x, y) => x.congress - y.congress || (x.ch < y.ch ? -1 : 1));

  // chamber_congress.csv
  const cc = { H: new Map(), S: new Map() };
  const crow = parseCSV(ccTxt);
  const ch0 = crow[0] || [];
  for (let r = 1; r < crow.length; r++) {
    const o = {};
    ch0.forEach((h, i) => { o[h] = h === 'chamber' ? crow[r][i] : parseNum(crow[r][i]); });
    if (cc[o.chamber]) cc[o.chamber].set(o.congress, o);
  }

  const data = {
    meta, scores, members, memberRows, chamberCongress: cc, methods,
    measureById: new Map(meta.measures.map((m) => [m.id, m])),
    seriesById: new Map((meta.chamber_series || []).map((s) => [s.id, s])),
    _stats: new Map(),
    variants: new Map(), // variant id -> { meta, congresses, measure, series }; filled by mergeVariant()
  };
  data.congresses = [];
  for (let c = meta.congress_min; c <= meta.congress_max; c++) data.congresses.push(c);
  data.yearOf = (c) => {
    const e = meta.congresses.find((x) => x.congress === c);
    return e ? e : { congress: c, start_year: 1789 + 2 * (c - 1), end_year: 1791 + 2 * (c - 1) };
  };
  return data;
}

export const VARIANT_FILES = ['meta.json', 'scores_H.csv', 'scores_S.csv', 'chamber_congress.csv'];

/** Download list of the variant's files: [{ href, name }] (name = the download attribute, prefixed so it never clashes with a default file); [] without variant. */
export function variantDownloads(meta, base = 'data/') {
  const info = variantInfo(meta);
  if (!info) return [];
  return VARIANT_FILES.map((f) => ({ href: base + info.dir + f, name: info.id + '_' + f }));
}

/** Entry of the variant in the default meta.json (`variants`), or null when the data has no such variant. */
export function variantInfo(meta) {
  return ((meta && meta.variants) || []).find((x) => x && x.id === VARIANT_ID) || null;
}

/** Column name in a version: v is 'in' (all roll calls) or 'ex' (procedural votes excluded). */
export function vcol(col, v) {
  return v === 'ex' ? col + VSUFFIX : col;
}

/** Column name for (measure, dimension index [, version]). */
export function colOf(measure, dim, v) {
  return vcol(measure.columns[Math.min(Math.max(0, dim | 0), measure.columns.length - 1)], v);
}

const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Merge the variant's files into the default data (pure: no fetch). Throws an Error naming the chamber / Congress /
 * icpsr / column when the variant does not fit the default data.
 * vmeta: the variant's meta.json (parsed); scoresTxt: {H, S} CSV texts; ccTxt: chamber_congress.csv text.
 */
export function mergeVariant(data, vmeta, scoresTxt, ccTxt) {
  const info = variantInfo(data.meta);
  if (!info) throw new Error('variant: the default meta.json has no "' + VARIANT_ID + '" entry in variants');
  if (!vmeta || vmeta.variant !== VARIANT_ID) throw new Error('variant: meta.json has variant "' + (vmeta && vmeta.variant) + '", expected "' + VARIANT_ID + '"');
  const dm = data.meta.measures, vm = vmeta.measures || [];
  if (dm.length !== vm.length) throw new Error('variant: ' + vm.length + ' measures, the default has ' + dm.length);
  dm.forEach((m, k) => {
    if (vm[k].id !== m.id) throw new Error('variant: measure ' + k + ' is ' + vm[k].id + ', expected ' + m.id);
    if (!sameList(vm[k].columns, m.columns)) throw new Error('variant: measure ' + m.id + ' columns differ from the default');
  });
  for (const ch of CHAMBERS) {
    if (!sameList(vmeta.congresses && vmeta.congresses[ch], info.congresses && info.congresses[ch])) throw new Error('variant: congresses of chamber ' + ch + ' differ from the default meta.json');
  }
  const cols = [];
  for (const m of dm) for (const c of m.columns) if (!cols.includes(c)) cols.push(c);
  const vcongress = { H: new Set(vmeta.congresses.H), S: new Set(vmeta.congresses.S) };

  for (const ch of CHAMBERS) {
    const d = data.scores[ch];
    const v = parseScores(scoresTxt[ch], cols);
    if (!sameList(v.header, d.header)) throw new Error('variant: scores_' + ch + '.csv header differs from the default');
    const pos = new Map();
    for (let i = 0; i < d.n; i++) {
      const key = d.congress[i] + '|' + d.icpsr[i];
      if (pos.has(key)) throw new Error('variant: the default scores_' + ch + '.csv has a duplicate row (congress ' + d.congress[i] + ', icpsr ' + d.icpsr[i] + ')');
      pos.set(key, i);
    }
    const out = {};
    for (const c of cols) out[c] = new Float64Array(d.n).fill(NaN);
    const seen = new Set();
    for (let j = 0; j < v.n; j++) {
      const key = v.congress[j] + '|' + v.icpsr[j];
      const where = 'chamber ' + ch + ', congress ' + v.congress[j] + ', icpsr ' + v.icpsr[j];
      const i = pos.get(key);
      if (i === undefined) throw new Error('variant: row not in the default data (' + where + ')');
      if (seen.has(key)) throw new Error('variant: duplicate row (' + where + ')');
      seen.add(key);
      if (!vcongress[ch].has(v.congress[j])) throw new Error('variant: Congress not listed in the variant (' + where + ')');
      if (v.partyCode[j] !== d.partyCode[i]) throw new Error('variant: party_code differs (' + where + ')');
      if (v.state[j] !== d.state[i]) throw new Error('variant: state differs (' + where + ')');
      if (v.district[j] !== d.district[i]) throw new Error('variant: district differs (' + where + ')');
      for (const c of cols) out[c][i] = v.cols[c][j];
    }
    for (const c of cols) d.cols[c + VSUFFIX] = out[c];
  }

  // chamber_congress.csv: the variant's columns are added to the default row of the same (chamber, Congress)
  const crow = parseCSV(ccTxt);
  const head = crow[0] || [];
  const vcolsCC = head.filter((h) => h !== 'congress' && h !== 'chamber');
  const got = { H: new Set(), S: new Set() };
  for (let r = 1; r < crow.length; r++) {
    const o = {};
    head.forEach((h, i) => { o[h] = h === 'chamber' ? crow[r][i] : parseNum(crow[r][i]); });
    const e = data.chamberCongress[o.chamber] && data.chamberCongress[o.chamber].get(o.congress);
    if (!e) throw new Error('variant: chamber_congress row not in the default data (chamber ' + o.chamber + ', congress ' + o.congress + ')');
    for (const h of vcolsCC) e[h + VSUFFIX] = o[h];
    got[o.chamber].add(o.congress);
  }
  for (const ch of CHAMBERS) {
    for (const [cg, e] of data.chamberCongress[ch]) if (!got[ch].has(cg)) for (const h of vcolsCC) e[h + VSUFFIX] = NaN;
  }

  const sets = (o) => ({ H: new Set((o.congresses && o.congresses.H) || []), S: new Set((o.congresses && o.congresses.S) || []) });
  data.variants.set(VARIANT_ID, {
    meta: vmeta,
    congresses: vcongress,
    measure: new Map(vm.map((m) => [m.id, sets(m)])),
    series: new Map((vmeta.chamber_series || []).map((x) => [x.id, sets(x)])),
  });
  return data;
}

const VLOADING = new WeakMap(); // data -> Promise of the running / finished variant load

/** Load the variant's files and merge them. Loads once; a failed load can be retried. */
export function loadVariant(data, base = 'data/') {
  if (data.variants.has(VARIANT_ID)) return Promise.resolve(data);
  let p = VLOADING.get(data);
  if (p) return p;
  p = (async () => {
    const info = variantInfo(data.meta);
    if (!info) throw new Error('variant: the data has no "' + VARIANT_ID + '" entry in meta.json');
    const dir = base + info.dir;
    const get = (f, json) => fetchWithRetry(dir + f, { json });
    const [vmeta, h, s, cc] = await Promise.all([get('meta.json', true), get('scores_H.csv'), get('scores_S.csv'), get('chamber_congress.csv')]);
    return mergeVariant(data, vmeta, { H: h, S: s }, cc);
  })();
  VLOADING.set(data, p);
  p.catch(() => { if (VLOADING.get(data) === p) VLOADING.delete(data); });
  return p;
}

function variantRange(data, which, id, ch) {
  const v = data.variants.get(VARIANT_ID);
  const e = v && v[which].get(id);
  if (!e) return null;
  const sets = ch === 'H' || ch === 'S' ? [e[ch]] : [e.H, e.S];
  let lo = Infinity, hi = -Infinity;
  for (const st of sets) for (const c of st) { if (c < lo) lo = c; if (c > hi) hi = c; }
  return Number.isFinite(lo) ? [lo, hi] : null;
}

/** Per chamber, the first and last Congress that are both in the measure's coverage and classified in the variant ({H, S}: [lo, hi] | null). Uses the default meta.json only. */
export function variantOverlap(meta, m) {
  const info = variantInfo(meta);
  const out = { H: null, S: null };
  if (!info || !info.congresses) return out;
  for (const ch of CHAMBERS) {
    const cs = (info.congresses[ch] || []).filter((c) => c >= m.coverage[0] && c <= m.coverage[1]);
    if (cs.length) out[ch] = [Math.min(...cs), Math.max(...cs)];
  }
  return out;
}

/** [min, max] Congress of a measure in a version (ch: 'H' | 'S', else both chambers together); null when empty. */
export function measureCoverage(data, m, v, ch) {
  return v === 'ex' ? variantRange(data, 'measure', m.id, ch) : m.coverage;
}

/** Same for a chamber-level series. */
export function seriesCoverage(data, s, v, ch) {
  return v === 'ex' ? variantRange(data, 'series', s.id, ch) : s.coverage;
}

/** Does the measure have values for Congress c in chamber ch in this version? ('in': inside the coverage, as before) */
export function hasCell(data, m, v, ch, c) {
  if (v !== 'ex') return c >= m.coverage[0] && c <= m.coverage[1];
  const vv = data.variants.get(VARIANT_ID);
  const e = vv && vv.measure.get(m.id);
  if (!e) return false;
  return ch === 'H' || ch === 'S' ? e[ch].has(c) : e.H.has(c) || e.S.has(c);
}

/** Is Congress c of chamber ch classified in the variant (its roll calls are in the variant's files)? */
export function variantHasCongress(data, ch, c) {
  const vv = data.variants.get(VARIANT_ID);
  return !!(vv && vv.congresses[ch] && vv.congresses[ch].has(c));
}

/** Statistics by congress and party for a column in a chamber. -> Map congress -> {D,R,O,ALL} of summary() */
export function statsFor(data, ch, col) {
  const key = ch + '|' + col;
  let m = data._stats.get(key);
  if (m) return m;
  m = new Map();
  const s = data.scores[ch];
  const arr = s.cols[col];
  for (const [cg, idxs] of s.byCongress) {
    const buckets = { D: [], R: [], O: [], ALL: [] };
    for (const i of idxs) {
      const v = arr[i];
      if (!Number.isFinite(v)) continue;
      buckets[s.party[i]].push(v);
      buckets.ALL.push(v);
    }
    m.set(cg, { D: summary(buckets.D), R: summary(buckets.R), O: summary(buckets.O), ALL: summary(buckets.ALL) });
  }
  data._stats.set(key, m);
  return m;
}

/** Rows of one chamber/congress as plain objects with the requested columns. */
export function rowsAt(data, ch, congress, colNames) {
  const s = data.scores[ch];
  const idxs = s.byCongress.get(congress) || [];
  return idxs.map((i) => {
    const o = {
      i, ch, icpsr: s.icpsr[i], party: s.party[i], state: s.state[i], district: s.district[i], congress,
    };
    for (const c of colNames) o[c] = s.cols[c][i];
    return o;
  });
}

// Fixed axes: computed from every Congress in the measure's coverage and both chambers, once per key.
const AXIS_CACHE = new WeakMap();
function cached(data, key, fn) {
  let m = AXIS_CACHE.get(data);
  if (!m) { m = new Map(); AXIS_CACHE.set(data, m); }
  if (!m.has(key)) m.set(key, fn());
  return m.get(key);
}

/** Finite values of a column of a measure over all Congresses in its coverage; chambers default to both. */
export function columnValues(data, m, col, chambers = CHAMBERS) {
  const out = [];
  for (const ch of chambers) {
    const s = data.scores[ch];
    const arr = s.cols[col];
    if (!arr) continue;
    for (const [cg, idxs] of s.byCongress) {
      if (cg < m.coverage[0] || cg > m.coverage[1]) continue;
      for (const i of idxs) if (Number.isFinite(arr[i])) out.push(arr[i]);
    }
  }
  return out;
}

/** Histogram x range [x0, x1] of a column, the same for every Congress. */
export function fixedHistAxis(data, m, col) {
  return cached(data, `h|${m.id}|${col}`, () => histAxis(columnValues(data, m, col), m.kind === 'percent'));
}

/** Scatter axis range [lo, hi] of a column, the same for every Congress and chamber. */
export function fixedScatterAxis(data, m, col) {
  return cached(data, `s|${m.id}|${col}`, () => scatterAxis(columnValues(data, m, col), m.kind === 'percent'));
}

/** Upper limit of the histogram's vertical axis for one chamber: the largest per-party bin count over all Congresses in coverage. */
export function fixedHistMax(data, m, ch, col, x0, x1, nb) {
  return cached(data, `y|${m.id}|${ch}|${col}|${x0}|${x1}|${nb}`, () => {
    const s = data.scores[ch];
    const arr = s.cols[col];
    if (!arr) return 0;
    let mx = 0;
    for (const [cg, idxs] of s.byCongress) {
      if (cg < m.coverage[0] || cg > m.coverage[1]) continue;
      const g = { D: [], R: [], O: [] };
      for (const i of idxs) if (Number.isFinite(arr[i])) g[s.party[i]].push(arr[i]);
      mx = Math.max(mx, maxBinCount([g.D, g.R, g.O], x0, x1, nb));
    }
    return mx;
  });
}

export function memberName(data, icpsr) {
  const m = data.members.get(icpsr);
  return m ? m.name : String(icpsr);
}

/** State (district) label like "CA-12" / "CA (senate)". */
export function placeLabel(state, district, ch) {
  if (ch === 'S' || district === '' || district === '0' || district === undefined) return state;
  return state + '-' + district;
}

/** Search members by name (substring, case-insensitive). Only members with score rows. */
export function searchMembers(data, query, limit = 50) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const out = [];
  for (const [id, rows] of data.memberRows) {
    const m = data.members.get(id);
    const name = m ? m.name : String(id);
    if (name.toLowerCase().includes(q) || String(id) === q) {
      out.push(memberSummary(data, id, name, rows));
    }
  }
  out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return limit ? out.slice(0, limit) : out;
}

export function memberSummary(data, id, name, rows) {
  rows = rows || data.memberRows.get(id) || [];
  name = name || memberName(data, id);
  const last = rows[rows.length - 1];
  const s = last ? data.scores[last.ch] : null;
  const counts = {};
  for (const r of rows) {
    const p = data.scores[r.ch].party[r.i];
    counts[p] = (counts[p] || 0) + 1;
  }
  let party = 'O', best = -1;
  for (const p of PARTIES) if ((counts[p] || 0) > best) { best = counts[p] || 0; party = p; }
  const chambers = [...new Set(rows.map((r) => r.ch))];
  return {
    icpsr: id, name, party, chambers,
    state: s ? s.state[last.i] : '',
    first: rows.length ? rows[0].congress : null,
    last: last ? last.congress : null,
    n: rows.length,
  };
}

export { median, finite };
