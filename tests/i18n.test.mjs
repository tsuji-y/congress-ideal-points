import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DICT, t } from '../docs/assets/i18n.js';

const assets = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'assets');

test('ja and en have identical keys', () => {
  assert.deepEqual(Object.keys(DICT.ja).sort(), Object.keys(DICT.en).sort());
});

test('every t(...) key used in the code exists (static keys and known dynamic prefixes)', () => {
  const used = new Set();
  const dyn = [];
  for (const f of fs.readdirSync(assets).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(assets, f), 'utf8');
    for (const m of src.matchAll(/\bt\('([^']+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/\bt\('([^']+)'\s*\+/g)) dyn.push(m[1]);
    for (const m of src.matchAll(/\bt\(([^'`)][^,)]*)[,)]/g)) dyn.push('?' + m[1]); // expression keys
  }
  const missing = [...used].filter((k) => !k.endsWith('.') && !(k in DICT.ja));
  assert.deepEqual(missing, []);
  // dynamic families
  const fam = {
    'note.tc.': ['none', 'members', 'bills', 'definition'],
    'status.': ['final', 'provisional', 'mock'],
    'unit.': ['correlation', 'count', 'index', 'points', 'sd'],
    'tab.': ['ts', 'dist', 'cmp', 'mem', 'about'],
    'chamber.': ['H', 'S', 'B'],
    'dim.': ['1', '2'],
  };
  for (const [p, vs] of Object.entries(fam)) for (const v of vs) assert.ok(p + v in DICT.ja, p + v);
});

test('t(): params, fallback and unknown key', () => {
  assert.equal(t('index.base', 'ja', { c: 103 }), '100＝第103議会');
  assert.equal(t('index.base', 'en', { c: 103 }), '100 = Congress 103');
  assert.equal(t('no.such.key', 'ja'), 'no.such.key');
  assert.match(t('note.tc.none', 'ja'), /議会ごとに別々に標準化/);
  assert.match(t('note.bp_false', 'ja'), /党のあいだの差には意味が無い/);
});
