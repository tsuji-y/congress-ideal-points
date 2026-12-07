// UI state <-> URL hash. Pure functions (tested in site/tests/state.test.mjs).
import { parseHash, buildHash, splitList } from './util.js';
import { variantInfo } from './data.js';

export const TABS = ['ts', 'dist', 'cmp', 'mem', 'about'];
export const STATS = ['band', 'mean', 'gap', 'sd'];
export const PROCS = ['in', 'ex']; // procedural votes: included (all roll calls) / excluded (variant noproc)
export const MAX_OVERLAY = 3; // measures overlaid in the "gap" statistic (including the primary one)

// keys that belong to each tab (only these are written to / read from the hash for that tab)
export const TAB_KEYS = {
  ts: ['tm', 'td', 'tch', 'tstat', 'tidx', 'tms', 'tcs', 'thl', 'tfrom', 'tto'],
  dist: ['dm', 'dc', 'dv'],
  cmp: ['xm', 'xd', 'xp', 'ym', 'yd', 'yp', 'cc', 'cch', 'chl'],
  mem: ['mem'],
  about: [],
};

export function browserLang(navLang) {
  return String(navLang || 'en').toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

export function defaultState(meta, navLang) {
  const ids = meta.measures.map((m) => m.id);
  const first = ids.includes('pu') ? 'pu' : ids[0];
  const second = ids.includes('irt1') ? 'irt1' : (ids[1] || ids[0]);
  return {
    tab: 'ts', lang: browserLang(navLang), proc: 'in',
    tm: first, td: 0, tch: 'B', tstat: 'band', tidx: false, tms: [], tcs: [], thl: [],
    tfrom: null, tto: null, // null = follow the main measure's coverage
    dm: second, dc: meta.congress_max, dv: 'sc',
    xm: first, xd: 0, xp: 'in', ym: second, yd: 0, yp: 'in', cc: meta.congress_max, cch: 'H', chl: [],
    mem: 0,
  };
}

const bool = (v) => v === '1' || v === 'true';

/** Coerce one raw hash value for key k into a valid state value (or the default). */
function coerce(k, raw, meta, def) {
  const measureIds = new Set(meta.measures.map((m) => m.id));
  const seriesIds = new Set((meta.chamber_series || []).map((x) => x.id));
  const int = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  switch (k) {
    case 'tm': case 'dm': case 'xm': case 'ym': return measureIds.has(raw) ? raw : def[k];
    case 'td': case 'xd': case 'yd': return int(raw, 0, 1, 0);
    case 'tch': return ['H', 'S', 'B'].includes(raw) ? raw : def[k];
    case 'cch': return ['H', 'S'].includes(raw) ? raw : def[k];
    case 'tstat': return STATS.includes(raw) ? raw : def[k];
    case 'tidx': return bool(raw);
    case 'tms': return splitList(raw).filter((x) => measureIds.has(x)).slice(0, MAX_OVERLAY - 1);
    case 'tcs': return splitList(raw).filter((x) => seriesIds.has(x));
    case 'thl': case 'chl': return splitList(raw).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 5);
    case 'dv': return ['sc', 'h1', 'h2'].includes(raw) ? raw : def[k];
    case 'tfrom': case 'tto': return int(raw, meta.congress_min, meta.congress_max, null);
    case 'dc': case 'cc': return int(raw, meta.congress_min, meta.congress_max, def[k]);
    case 'mem': return int(raw, 0, 1e9, 0);
    default: return def[k];
  }
}

function serialize(k, v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.join(',');
  if (typeof v === 'boolean') return v ? '1' : '';
  return String(v);
}

/** Apply a hash to the previous state. Keys of the hash's tab reset to defaults when absent. */
export function applyHash(prev, hash, meta, navLang) {
  const def = defaultState(meta, navLang);
  const { tab, params } = parseHash(hash);
  const st = { ...prev };
  st.tab = TABS.includes(tab) ? tab : 'ts';
  if (params.lang === 'ja' || params.lang === 'en') st.lang = params.lang;
  // unlike lang, proc does not carry over: the same URL is always the same page
  st.proc = params.proc === 'ex' ? 'ex' : 'in';
  // the per-axis versions of the compare tab are shown only there; elsewhere they follow proc
  if (st.tab !== 'cmp' && st.proc !== prev.proc) { st.xp = st.proc; st.yp = st.proc; }
  for (const k of TAB_KEYS[st.tab]) {
    if (k === 'xp' || k === 'yp') st[k] = PROCS.includes(params[k]) ? params[k] : st.proc;
    else st[k] = k in params ? coerce(k, params[k], meta, def) : def[k];
  }
  if (st.tfrom !== null && st.tto !== null && st.tfrom > st.tto) [st.tfrom, st.tto] = [st.tto, st.tfrom];
  return normalizeState(st, meta);
}

export function toHash(st, meta, navLang) {
  const def = defaultState(meta, navLang);
  const params = {};
  if (st.lang !== def.lang) params.lang = st.lang;
  if (st.proc === 'ex') params.proc = 'ex';
  for (const k of TAB_KEYS[st.tab]) {
    const a = serialize(k, st[k]);
    const dflt = k === 'xp' || k === 'yp' ? st.proc : serialize(k, def[k]); // an axis version is written only when it differs from proc
    if (a !== dflt) params[k] = a;
  }
  return buildHash(st.tab, params);
}

/** Make the state consistent with the data definitions (e.g. a statistic that the measure cannot have). */
export function normalizeState(st, meta) {
  if (!variantInfo(meta) && (st.proc !== 'in' || st.xp !== 'in' || st.yp !== 'in')) st = { ...st, proc: 'in', xp: 'in', yp: 'in' };
  const m = meta.measures.find((x) => x.id === st.tm);
  if (st.tstat === 'gap' && (!m || !m.between_party)) return { ...st, tstat: 'band' };
  return st;
}

/** New state after a change: {...st, ...patch}; changing proc moves xp and yp with it unless the patch sets them. */
export function patchState(st, patch, meta) {
  const next = { ...st, ...patch };
  if ('proc' in patch) {
    if (!('xp' in patch)) next.xp = next.proc;
    if (!('yp' in patch)) next.yp = next.proc;
  }
  return normalizeState(next, meta);
}

/** Period shown on the time-series x axis: explicit tfrom/tto, else the measure's coverage, else all Congresses. */
export function effectivePeriod(st, meta, coverage) {
  const cov = coverage || [meta.congress_min, meta.congress_max];
  let a = st.tfrom !== null && st.tfrom !== undefined ? st.tfrom : cov[0];
  let b = st.tto !== null && st.tto !== undefined ? st.tto : cov[1];
  a = Math.min(meta.congress_max, Math.max(meta.congress_min, a));
  b = Math.min(meta.congress_max, Math.max(meta.congress_min, b));
  return a <= b ? [a, b] : [b, a];
}
