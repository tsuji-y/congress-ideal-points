// Data loading and indexing. buildData() is pure (testable in node); loadAll() uses fetch.
import { parseCSV, parseNum, partyKey, summary, median, finite } from './util.js';

export const PARTIES = ['D', 'R', 'O'];
export const CHAMBERS = ['H', 'S'];
export const DATA_FILES = ['meta.json', 'scores_H.csv', 'scores_S.csv', 'members.csv', 'chamber_congress.csv', 'methods.json'];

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
  };
  data.congresses = [];
  for (let c = meta.congress_min; c <= meta.congress_max; c++) data.congresses.push(c);
  data.yearOf = (c) => {
    const e = meta.congresses.find((x) => x.congress === c);
    return e ? e : { congress: c, start_year: 1789 + 2 * (c - 1), end_year: 1791 + 2 * (c - 1) };
  };
  return data;
}

/** Column name for (measure, dimension index). */
export function colOf(measure, dim) {
  return measure.columns[Math.min(Math.max(0, dim | 0), measure.columns.length - 1)];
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
