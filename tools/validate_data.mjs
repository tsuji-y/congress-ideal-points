// Validate site/docs/data against the data contract.
// Usage: node site/tools/validate_data.mjs [dataDir]
// When meta.json lists `variants`, the variant folders (e.g. noproc/) are validated against the default files as well.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCSV } from '../docs/assets/util.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const VARIANT_ID = 'noproc';

/** Is `a` a list of integers in [lo, hi], ascending, without duplicates? */
const goodCongressList = (a, lo, hi) => Array.isArray(a) && a.every((c, i) => Number.isInteger(c) && c >= lo && c <= hi && (i === 0 || c > a[i - 1]));
const sameArr = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
const setEq = (set, arr) => set.size === arr.length && arr.every((c) => set.has(c));
const CHS = ['H', 'S'];

function validateVariant({ dir, meta, vi, dflt, ch0: defCCHead, cc: defCC, err, warns, stats }) {
  const tag = 'variant ' + vi.id + ': ';
  const sub = path.join(dir, String(vi.dir || ''));
  if (vi.dir !== vi.id + '/') err(tag + `dir must be "${vi.id}/"`);
  if (!vi.congresses || !CHS.every((ch) => goodCongressList(vi.congresses[ch], meta.congress_min, meta.congress_max))) {
    err(tag + 'meta.variants[].congresses must hold ascending, unique integers within congress_min..congress_max for H and S');
    return;
  }
  const files = ['meta.json', 'scores_H.csv', 'scores_S.csv', 'chamber_congress.csv'];
  const missing = files.filter((f) => !fs.existsSync(path.join(sub, f)));
  if (missing.length) { err(tag + 'missing files in ' + vi.dir + ': ' + missing.join(', ')); return; }
  const read = (f) => fs.readFileSync(path.join(sub, f), 'utf8');
  let vm;
  try { vm = JSON.parse(read('meta.json')); } catch (e) { err(tag + 'meta.json: ' + e.message); return; }
  if (vm.variant !== VARIANT_ID) err(tag + `meta.json variant is ${JSON.stringify(vm.variant)}, expected "${VARIANT_ID}"`);
  if (vm.mock !== meta.mock) err(tag + `meta.json mock (${vm.mock}) differs from the default (${meta.mock})`);
  if (vm.schema_version !== meta.schema_version) err(tag + `meta.json schema_version (${vm.schema_version}) differs from the default (${meta.schema_version})`);
  if (vm.congress_min !== meta.congress_min || vm.congress_max !== meta.congress_max) err(tag + 'meta.json congress_min/max differ from the default');
  const top = vm.congresses || {};
  for (const ch of CHS) {
    if (!goodCongressList(top[ch], meta.congress_min, meta.congress_max)) err(tag + `meta.json congresses.${ch} must be ascending, unique integers within the range`);
    else if (!sameArr(top[ch], vi.congresses[ch])) err(tag + `meta.json congresses.${ch} differs from variants[].congresses of the default meta.json`);
  }
  if (!CHS.every((ch) => goodCongressList(top[ch], meta.congress_min, meta.congress_max))) return;
  const topSet = Object.fromEntries(CHS.map((ch) => [ch, new Set(top[ch])]));

  // measures: same ids / columns / order; each list of Congresses valid and inside the top-level one
  const dm = meta.measures || [], vms = vm.measures || [];
  let measuresOk = dm.length === vms.length;
  if (!measuresOk) err(tag + `meta.json has ${vms.length} measures, the default has ${dm.length}`);
  else dm.forEach((m, k) => {
    if (vms[k].id !== m.id || !sameArr(vms[k].columns, m.columns)) { err(tag + `measure ${k} (${vms[k].id}) differs from the default (${m.id}) in id or columns`); measuresOk = false; return; }
    for (const ch of CHS) {
      const l = vms[k].congresses && vms[k].congresses[ch];
      if (!goodCongressList(l, meta.congress_min, meta.congress_max)) { err(tag + `measure ${m.id}: congresses.${ch} must be ascending, unique integers within the range`); measuresOk = false; }
      else if (!l.every((c) => topSet[ch].has(c))) err(tag + `measure ${m.id}: congresses.${ch} not inside the variant's congresses.${ch}`);
    }
  });

  // chamber_series: an ordered subset of the default ids
  const defIds = (meta.chamber_series || []).map((x) => x.id);
  let pos = -1;
  const vseries = vm.chamber_series || [];
  for (const sr of vseries) {
    const k = defIds.indexOf(sr.id, pos + 1);
    if (k < 0) err(tag + `chamber_series ${sr.id} is not in the default (or out of the default's order)`); else pos = k;
    for (const ch of CHS) {
      const l = sr.congresses && sr.congresses[ch];
      if (!goodCongressList(l, meta.congress_min, meta.congress_max)) err(tag + `chamber_series ${sr.id}: congresses.${ch} must be ascending, unique integers within the range`);
      else if (!l.every((c) => topSet[ch].has(c))) err(tag + `chamber_series ${sr.id}: congresses.${ch} not inside the variant's congresses.${ch}`);
    }
  }

  // scores
  const cover = new Map();
  for (const m of dm) for (const c of m.columns) cover.set(c, m);
  const finiteBy = {}; // ch -> column -> Set of Congresses with a finite value
  for (const ch of CHS) {
    const rows = parseCSV(read(`scores_${ch}.csv`));
    const head = rows[0] || [];
    if (!sameArr(head, dflt[ch].head)) { err(tag + `scores_${ch}.csv header differs from the default`); continue; }
    const idx = Object.fromEntries(head.map((h, i) => [h, i]));
    finiteBy[ch] = new Map();
    const seen = new Set();
    const bad = { width: 0, notin: 0, attr: 0, cong: 0, dup: 0, pct: 0 };
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (row.length !== head.length) { bad.width++; continue; }
      const cg = Number(row[idx.congress]);
      const key = cg + '|' + Number(row[idx.icpsr]);
      if (seen.has(key)) bad.dup++;
      seen.add(key);
      const d = dflt[ch].byKey.get(key);
      if (!d) bad.notin++;
      else if (d[0] !== row[idx.party_code] || d[1] !== row[idx.state] || d[2] !== row[idx.district]) bad.attr++;
      if (!topSet[ch].has(cg)) bad.cong++;
      for (const c of head.slice(5)) {
        const sv = row[idx[c]];
        if (sv === '') continue;
        const v = Number(sv);
        if (!Number.isFinite(v)) { err(tag + `scores_${ch}.csv row ${r + 1}: ${c}="${sv}" is not a number`); continue; }
        if (!finiteBy[ch].has(c)) finiteBy[ch].set(c, new Set());
        finiteBy[ch].get(c).add(cg);
        const m = cover.get(c);
        if (m && m.kind === 'percent' && (v < 0 || v > 100)) bad.pct++;
      }
    }
    if (bad.width) err(tag + `scores_${ch}.csv: ${bad.width} rows with wrong width`);
    if (bad.dup) err(tag + `scores_${ch}.csv: ${bad.dup} duplicate (congress, icpsr)`);
    if (bad.notin) err(tag + `scores_${ch}.csv: ${bad.notin} rows whose (congress, icpsr) are not in the default scores_${ch}.csv`);
    if (bad.attr) err(tag + `scores_${ch}.csv: ${bad.attr} rows whose party_code, state or district differ from the default`);
    if (bad.cong) err(tag + `scores_${ch}.csv: ${bad.cong} rows in a Congress not listed in congresses.${ch}`);
    if (bad.pct) err(tag + `scores_${ch}.csv: ${bad.pct} percent values outside 0-100`);
    (stats.variantRows = stats.variantRows || {})[vi.id + '/' + ch] = rows.length - 1;
    if (measuresOk) for (let k = 0; k < dm.length; k++) {
      const got = new Set();
      for (const c of dm[k].columns) for (const cg of finiteBy[ch].get(c) || []) got.add(cg);
      const want = vms[k].congresses[ch];
      if (Array.isArray(want) && !setEq(got, want)) err(tag + `measure ${dm[k].id}, chamber ${ch}: Congresses with a value are [${[...got].sort((a, b) => a - b)}], meta.json says [${want}]`);
    }
  }

  // chamber_congress
  const cc = parseCSV(read('chamber_congress.csv'));
  const h0 = cc[0] || [];
  if (!sameArr(h0, defCCHead)) err(tag + 'chamber_congress.csv header differs from the default');
  else {
    const ic = h0.indexOf('congress'), ich = h0.indexOf('chamber');
    const rowsBy = { H: new Set(), S: new Set() };
    const finite = {}; // series id -> ch -> Set
    for (let r = 1; r < cc.length; r++) {
      const ch = cc[r][ich], cg = Number(cc[r][ic]);
      if (!rowsBy[ch]) { err(tag + `chamber_congress.csv row ${r + 1}: bad chamber`); continue; }
      rowsBy[ch].add(cg);
      for (let k = 0; k < h0.length; k++) {
        if (k === ic || k === ich) continue;
        const sv = cc[r][k];
        if (sv === '') continue;
        if (!Number.isFinite(Number(sv))) { err(tag + `chamber_congress.csv row ${r + 1}: ${h0[k]}="${sv}" is not a number`); continue; }
        const f = (finite[h0[k]] = finite[h0[k]] || { H: new Set(), S: new Set() });
        f[ch].add(cg);
      }
    }
    for (const ch of CHS) if (!setEq(rowsBy[ch], top[ch])) err(tag + `chamber_congress.csv: Congresses of chamber ${ch} do not match congresses.${ch}`);
    for (const sr of vseries) for (const ch of CHS) {
      const got = (finite[sr.id] && finite[sr.id][ch]) || new Set();
      const want = sr.congresses && sr.congresses[ch];
      if (Array.isArray(want) && !setEq(got, want)) err(tag + `chamber_series ${sr.id}, chamber ${ch}: Congresses with a value are [${[...got].sort((a, b) => a - b)}], meta.json says [${want}]`);
    }
    const listed = new Set(vseries.map((x) => x.id));
    for (const id of defIds) if (!listed.has(id) && finite[id]) warns.push(tag + `chamber_congress.csv: column ${id} has values but is not in chamber_series (the site ignores it)`);
  }
  stats.variants = stats.variants || [];
  stats.variants.push(vi.id);
}

export function validate(dir) {
  const errors = [];
  const warns = [];
  const err = (m) => errors.push(m);
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  let meta;
  try { meta = JSON.parse(read('meta.json')); } catch (e) { return { errors: ['meta.json: ' + e.message], warns, stats: {} }; }

  if (meta.schema_version !== 2) err('schema_version must be 2');
  if (typeof meta.mock !== 'boolean') err('mock must be boolean');
  const cmin = meta.congress_min, cmax = meta.congress_max;
  if (!(Number.isInteger(cmin) && Number.isInteger(cmax) && cmin <= cmax)) err('congress_min/max invalid');
  if (!Array.isArray(meta.congresses) || meta.congresses.length !== cmax - cmin + 1) err('congresses length != congress_max - congress_min + 1');
  else for (const c of meta.congresses) {
    const s = 1789 + 2 * (c.congress - 1);
    if (c.start_year !== s || c.end_year !== s + 2) err(`congresses: ${c.congress} should be ${s}-${s + 2}`);
  }
  const partyKeys = (meta.parties || []).map((p) => p.key);
  for (const k of ['D', 'R', 'O']) if (!partyKeys.includes(k)) err('parties missing ' + k);
  const bi = (o, where) => { if (!o || typeof o.ja !== 'string' || typeof o.en !== 'string') err(where + ': needs ja/en strings'); };
  const groupIds = new Set((meta.groups || []).map((g) => g.id));
  for (const g of meta.groups || []) bi(g.label, 'group ' + g.id);
  const ids = new Set();
  const allCols = [];
  // Voteview's own scores (DW-NOMINATE `nom`, Nokken-Poole `np`) are not distributed on this site
  for (const m of meta.measures || []) if (m.id === 'nom' || m.id === 'np') err(`measure ${m.id}: Voteview scores must not be distributed`);
  for (const m of meta.measures || []) {
    if (ids.has(m.id)) err('duplicate measure id ' + m.id);
    ids.add(m.id);
    for (const k of ['label', 'desc', 'notes']) bi(m[k], `measure ${m.id}.${k}`);
    if (!groupIds.has(m.group)) err(`measure ${m.id}: unknown group ${m.group}`);
    if (!Array.isArray(m.columns) || m.columns.length < 1 || m.columns.length > 2) err(`measure ${m.id}: columns must have 1 or 2 entries`);
    if (!['position', 'percent'].includes(m.kind)) err(`measure ${m.id}: bad kind`);
    if (!['none', 'members', 'bills', 'definition'].includes(m.time_comparable)) err(`measure ${m.id}: bad time_comparable`);
    if (typeof m.between_party !== 'boolean') err(`measure ${m.id}: between_party must be boolean`);
    if ('status' in m) err(`measure ${m.id}: the status key is not part of schema 2`);
    if (!Array.isArray(m.coverage) || m.coverage.length !== 2 || m.coverage[0] < cmin || m.coverage[1] > cmax) err(`measure ${m.id}: coverage outside congress range`);
    allCols.push(...(m.columns || []));
  }
  if (new Set(allCols).size !== allCols.length) err('a column is used by more than one measure');

  // members
  const mem = parseCSV(read('members.csv'));
  const mh = mem[0] || [];
  for (const c of ['icpsr', 'name', 'bioguide', 'born', 'died']) if (!mh.includes(c)) err('members.csv: missing column ' + c);
  const memberIds = new Set(mem.slice(1).map((r) => Number(r[mh.indexOf('icpsr')])));

  const stats = { rows: {} };
  const dflt = {}; // chamber -> { head, byKey: Map(congress|icpsr -> [party_code, state, district]) }, for the variant checks
  const cover = new Map(); // column -> measure
  for (const m of meta.measures || []) for (const c of m.columns) cover.set(c, m);
  for (const ch of ['H', 'S']) {
    const rows = parseCSV(read(`scores_${ch}.csv`));
    const head = rows[0] || [];
    const idx = Object.fromEntries(head.map((h, i) => [h, i]));
    const first = ['congress', 'icpsr', 'party_code', 'state', 'district'];
    first.forEach((c, i) => { if (head[i] !== c) err(`scores_${ch}.csv: column ${i} should be ${c}`); });
    for (const h of head) if (/^(nom|np)_/.test(h)) err(`scores_${ch}.csv: column ${h} is a Voteview score (nom_*, np_*) and must not be distributed`);
    for (const c of allCols) if (!(c in idx)) err(`scores_${ch}.csv: missing column ${c}`);
    for (const h of head.slice(5)) if (!cover.has(h)) err(`scores_${ch}.csv: column ${h} is not in meta.measures`);
    stats.rows[ch] = rows.length - 1;
    dflt[ch] = { head, byKey: new Map() };
    const seen = new Set();
    const nonMissing = new Map();
    const bad = { cov: 0, pct: 0, party: 0, cong: 0, mem: 0, dup: 0, width: 0 };
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (row.length !== head.length) { bad.width++; continue; }
      const cg = Number(row[idx.congress]);
      if (!(cg >= cmin && cg <= cmax)) bad.cong++;
      const pc = row[idx.party_code];
      if (pc !== '' && !Number.isInteger(Number(pc))) bad.party++;
      const id = Number(row[idx.icpsr]);
      if (!memberIds.has(id)) bad.mem++;
      const key = cg + '|' + id;
      if (seen.has(key)) bad.dup++;
      seen.add(key);
      dflt[ch].byKey.set(key, [row[idx.party_code], row[idx.state], row[idx.district]]);
      for (const c of allCols) {
        if (!(c in idx)) continue;
        const s = row[idx[c]];
        if (s === '') continue;
        const v = Number(s);
        if (!Number.isFinite(v)) { err(`scores_${ch}.csv row ${r + 1}: ${c}="${s}" is not a number`); continue; }
        nonMissing.set(c, (nonMissing.get(c) || 0) + 1);
        const m = cover.get(c);
        if (cg < m.coverage[0] || cg > m.coverage[1]) bad.cov++;
        if (m.kind === 'percent' && (v < 0 || v > 100)) bad.pct++;
      }
    }
    if (bad.width) err(`scores_${ch}.csv: ${bad.width} rows with wrong width`);
    if (bad.cong) err(`scores_${ch}.csv: ${bad.cong} rows outside congress range`);
    if (bad.party) err(`scores_${ch}.csv: ${bad.party} non-integer party_code`);
    if (bad.mem) err(`scores_${ch}.csv: ${bad.mem} icpsr not in members.csv`);
    if (bad.dup) err(`scores_${ch}.csv: ${bad.dup} duplicate (congress, icpsr)`);
    if (bad.cov) err(`scores_${ch}.csv: ${bad.cov} values outside the measure's coverage`);
    if (bad.pct) err(`scores_${ch}.csv: ${bad.pct} percent values outside 0-100`);
    for (const c of allCols) if (!nonMissing.get(c)) warns.push(`scores_${ch}.csv: column ${c} has no values`);
  }

  // chamber_congress
  const cc = parseCSV(read('chamber_congress.csv'));
  const ch0 = cc[0] || [];
  for (const c of ['congress', 'chamber', 'n_members', 'n_rollcalls']) if (!ch0.includes(c)) err('chamber_congress.csv: missing ' + c);
  for (const s of meta.chamber_series || []) {
    bi(s.label, 'series ' + s.id); bi(s.desc, 'series ' + s.id + '.desc');
    if ('status' in s) err(`series ${s.id}: the status key is not part of schema 2`);
    if (!ch0.includes(s.id)) err('chamber_congress.csv: missing series column ' + s.id);
    if (!['percent', 'correlation', 'count', 'index', 'points', 'sd'].includes(s.unit)) warns.push(`series ${s.id}: unit "${s.unit}" is not known to the UI`);
    const k = ch0.indexOf(s.id);
    for (let r = 1; r < cc.length && k >= 0; r++) {
      const v = cc[r][k];
      const cg = Number(cc[r][ch0.indexOf('congress')]);
      if (v === '') continue;
      if (cg < s.coverage[0] || cg > s.coverage[1]) { err(`chamber_congress.csv: ${s.id} has a value outside coverage (congress ${cg})`); break; }
      if (s.unit === 'percent' && (Number(v) < 0 || Number(v) > 100)) { err(`chamber_congress.csv: ${s.id} outside 0-100`); break; }
    }
  }
  for (let r = 1; r < cc.length; r++) {
    const cg = Number(cc[r][ch0.indexOf('congress')]);
    if (!(cg >= cmin && cg <= cmax)) { err('chamber_congress.csv: congress out of range'); break; }
    if (!['H', 'S'].includes(cc[r][ch0.indexOf('chamber')])) { err('chamber_congress.csv: bad chamber'); break; }
  }

  // variants (e.g. noproc: the estimates without procedural votes), checked against the default files
  if (meta.variants !== undefined) {
    if (!Array.isArray(meta.variants)) err('variants must be an array');
    else {
      const seenIds = new Set();
      for (const vi of meta.variants) {
        if (!vi || vi.id !== VARIANT_ID) { err(`variants: unknown variant id ${JSON.stringify(vi && vi.id)} (only "${VARIANT_ID}" is defined; "np" is Voteview's Nokken-Poole)`); continue; }
        if (seenIds.has(vi.id)) { err('variants: duplicate id ' + vi.id); continue; }
        seenIds.add(vi.id);
        validateVariant({ dir, meta, vi, dflt, ch0, cc, err, warns, stats });
      }
    }
  }

  // methods
  try {
    const me = JSON.parse(read('methods.json'));
    if (!Array.isArray(me.sections)) err('methods.json: sections missing');
    else for (const s of me.sections) {
      bi(s.title, 'methods section ' + s.id);
      for (const l of ['ja', 'en']) if (!Array.isArray(s.body && s.body[l])) err(`methods section ${s.id}: body.${l} must be an array`);
    }
    if (!Array.isArray(me.references)) err('methods.json: references missing');
  } catch (e) { err('methods.json: ' + e.message); }

  return { errors, warns, stats };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(here, '..', 'docs', 'data');
  const res = validate(dir);
  for (const w of res.warns) console.log('WARN  ' + w);
  for (const e of res.errors) console.log('ERROR ' + e);
  if (res.stats.variants) console.log(`NOTE  variant(s) validated against the default files: ${res.stats.variants.join(', ')} (rows ${JSON.stringify(res.stats.variantRows)})`);
  console.log(res.errors.length ? `FAILED: ${res.errors.length} error(s)` : `OK: data contract satisfied (rows ${JSON.stringify(res.stats.rows)})`);
  process.exit(res.errors.length ? 1 : 0);
}
