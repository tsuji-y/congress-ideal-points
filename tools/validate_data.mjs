// Validate site/docs/data against the data contract.
// Usage: node site/tools/validate_data.mjs [dataDir]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCSV } from '../docs/assets/util.js';

const here = path.dirname(fileURLToPath(import.meta.url));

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
  console.log(res.errors.length ? `FAILED: ${res.errors.length} error(s)` : `OK: data contract satisfied (rows ${JSON.stringify(res.stats.rows)})`);
  process.exit(res.errors.length ? 1 : 0);
}
