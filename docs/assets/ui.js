// Shared UI pieces: form controls, congress picker, member search, "how to read" box.
import { h } from './dom.js';
import { t } from './i18n.js';
import { L, colOf, searchMembers, variantInfo, measureCoverage, PARTIES } from './data.js';
import { PARTY, PARTY_TEXT } from './dom.js';
import { splitParas } from './util.js';

export function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return n + 'th';
  return n + (['th', 'st', 'nd', 'rd'][n % 10] || 'th');
}

export function congLabel(data, c, lang) {
  const y = data.yearOf(c);
  return lang === 'ja' ? `第${c}議会（${y.start_year}–${y.end_year}）` : `${ordinal(c)} Congress (${y.start_year}–${y.end_year})`;
}

export const chamberName = (ch, lang) => t(ch === 'H' ? 'chamber.H' : 'chamber.S', lang);
export const partyLabel = (data, key, lang) => L((data.meta.parties.find((p) => p.key === key) || {}).label, lang) || key;

export function measureLabel(m, lang, dim) {
  let s = L(m.label, lang);
  if (dim !== undefined && m.columns.length > 1) s += lang === 'ja' ? `（第${dim + 1}次元）` : ` (dim. ${dim + 1})`;
  return s;
}

export function field(labelText, control, forId, extraClass) {
  return h('div', { class: 'field' + (extraClass ? ' ' + extraClass : '') },
    h('label', { for: forId }, labelText), control);
}

export function selectEl({ id, value, options, onChange }) {
  const sel = h('select', { id, onchange: (e) => onChange(e.target.value) });
  for (const o of options) {
    const opt = h('option', { value: o.value, disabled: o.disabled }, o.label);
    if (String(o.value) === String(value)) opt.selected = true;
    sel.appendChild(opt);
  }
  return sel;
}

/** Version picker (procedural votes included / excluded); onChange gets 'in' or 'ex'. */
export function procSelect({ id, lang, value, onChange }) {
  return selectEl({ id, value, onChange, options: [{ value: 'in', label: t('proc.in', lang) }, { value: 'ex', label: t('proc.ex', lang) }] });
}

/** First Congress with a classification of the variant, per chamber: {h, s}; null without variant data. */
export function variantStarts(data) {
  const info = variantInfo(data.meta);
  if (!info || !info.congresses) return null;
  const lo = (a) => (a && a.length ? Math.min(...a) : null);
  return { h: lo(info.congresses.H), s: lo(info.congresses.S) };
}

/** Note shown under the figures of the version without procedural votes (<p>), from the data's variant meta. */
export function procNote(data, lang) {
  const st = variantStarts(data);
  if (!st) return null;
  const full = [st.h, st.s].every((c) => c === null || c <= data.meta.congress_min);
  if (full) return h('p', { class: 'hint proc-note' }, t('proc.note.full', lang));
  const f = (c) => (c === null ? '–' : lang === 'en' ? ordinal(c) : c);
  return h('p', { class: 'hint proc-note' }, t('proc.note', lang, { h: f(st.h), s: f(st.s) }));
}

/** Measure picker with group headings (order = meta.groups). filter(m) -> bool */
export function measureSelect({ id, data, lang, value, onChange, filter }) {
  const sel = h('select', { id, onchange: (e) => onChange(e.target.value) });
  for (const g of data.meta.groups) {
    const ms = data.meta.measures.filter((m) => m.group === g.id && (!filter || filter(m)));
    if (!ms.length) continue;
    const og = h('optgroup', { label: L(g.label, lang) });
    for (const m of ms) {
      const opt = h('option', { value: m.id }, L(m.label, lang));
      if (m.id === value) opt.selected = true;
      og.appendChild(opt);
    }
    sel.appendChild(og);
  }
  // measures whose group is not declared
  const known = new Set(data.meta.groups.map((g) => g.id));
  const rest = data.meta.measures.filter((m) => !known.has(m.group) && (!filter || filter(m)));
  for (const m of rest) {
    const opt = h('option', { value: m.id }, L(m.label, lang));
    if (m.id === value) opt.selected = true;
    sel.appendChild(opt);
  }
  return sel;
}

export function dimSelect({ id, measure, lang, value, onChange }) {
  return selectEl({
    id, value, onChange: (v) => onChange(Number(v)),
    options: measure.columns.map((c, i) => ({ value: i, label: t(i === 0 ? 'dim.1' : 'dim.2', lang) })),
  });
}

export function radioGroup({ name, value, options, onChange }) {
  const wrap = h('div', { class: 'radios', role: 'radiogroup' });
  options.forEach((o, i) => {
    const id = `${name}-${i}`;
    const inp = h('input', { type: 'radio', name, id, value: o.value, checked: String(o.value) === String(value), disabled: o.disabled, onchange: () => onChange(o.value) });
    wrap.appendChild(h('span', { class: 'radio' }, inp, h('label', { for: id }, o.label)));
  });
  return wrap;
}

export function checkbox({ id, checked, label, onChange, disabled }) {
  return h('span', { class: 'check' },
    h('input', { type: 'checkbox', id, checked, disabled, onchange: (e) => onChange(e.target.checked) }),
    h('label', { for: id }, label));
}

/** Slider + number input + prev/next. */
export function congressControl({ id, data, lang, value, onChange }) {
  const { congress_min: lo, congress_max: hi } = data.meta;
  const set = (v) => { v = Math.min(hi, Math.max(lo, Math.round(Number(v)))); if (Number.isFinite(v) && v !== value) onChange(v); };
  const num = h('input', { type: 'number', id: id + '-n', min: lo, max: hi, step: 1, value, class: 'num', 'aria-label': t('congress', lang), onchange: (e) => set(e.target.value) });
  const range = h('input', { type: 'range', id: id + '-r', min: lo, max: hi, step: 1, value, class: 'slider', 'aria-label': t('congress', lang), oninput: (e) => set(e.target.value) });
  const prev = h('button', { type: 'button', class: 'btn', id: id + '-p', 'aria-label': t('prev', lang), disabled: value <= lo, onclick: () => set(value - 1) }, '‹');
  const next = h('button', { type: 'button', class: 'btn', id: id + '-x', 'aria-label': t('next', lang), disabled: value >= hi, onclick: () => set(value + 1) }, '›');
  return h('div', { class: 'cong-ctl' },
    h('div', { class: 'cong-row' }, prev, range, next, num),
    h('div', { class: 'cong-label', 'aria-live': 'polite' }, congLabel(data, value, lang)));
}

/**
 * Member search with candidate list. onPick(icpsr). Local DOM updates only (no app re-render while typing).
 */
export function memberSearch({ id, data, lang, onPick, placeholder }) {
  const list = h('ul', { class: 'cands', role: 'listbox', hidden: true, id: id + '-list' });
  const input = h('input', {
    type: 'search', id, class: 'search', autocomplete: 'off', placeholder: placeholder || t('search.placeholder', lang),
    'aria-controls': id + '-list',
  });
  const wrap = h('div', { class: 'msearch' }, input, list);
  const close = () => { list.hidden = true; };
  const update = () => {
    while (list.firstChild) list.removeChild(list.firstChild);
    const res = searchMembers(data, input.value, 8);
    if (!input.value.trim()) { close(); return; }
    if (!res.length) {
      list.appendChild(h('li', { class: 'cand-empty' }, t('search.none', lang)));
    }
    for (const r of res) {
      const b = h('button', { type: 'button', role: 'option', class: 'cand', onclick: () => { input.value = ''; close(); onPick(r.icpsr); } },
        h('span', { class: 'cand-sym', style: `color:${PARTY[r.party].color}`, 'aria-hidden': 'true' }, PARTY[r.party].symbol),
        h('span', { class: 'cand-name' }, r.name),
        h('span', { class: 'cand-meta' }, `${r.state} · ${r.first}–${r.last}`));
      list.appendChild(h('li', null, b));
    }
    list.hidden = false;
  };
  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { const b = list.querySelector('button'); if (b) { e.preventDefault(); b.focus(); } }
    if (e.key === 'Escape') { input.value = ''; close(); }
    if (e.key === 'Enter') { const b = list.querySelector('button'); if (b) { e.preventDefault(); b.click(); } }
  });
  list.addEventListener('keydown', (e) => {
    const bs = [...list.querySelectorAll('button')];
    const i = bs.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' && i < bs.length - 1) { e.preventDefault(); bs[i + 1].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? bs[i - 1] : input).focus(); }
    if (e.key === 'Escape') { input.focus(); close(); }
  });
  wrap.addEventListener('focusout', () => setTimeout(() => { if (!wrap.contains(document.activeElement)) close(); }, 120));
  return wrap;
}

/** Chips for highlighted members with a remove button. */
export function memberChips({ data, lang, ids, onRemove }) {
  const wrap = h('ul', { class: 'chips' });
  for (const id of ids) {
    const m = data.members.get(id);
    wrap.appendChild(h('li', { class: 'chip' }, m ? m.name : String(id),
      h('button', { type: 'button', class: 'chip-x', 'aria-label': t('remove', lang) + ': ' + (m ? m.name : id), onclick: () => onRemove(id) }, '×')));
  }
  return wrap;
}

/* ---------- "how to read" notes, driven only by the measure's attributes ---------- */
export function noteLines(m, lang) {
  const out = [];
  // where the gap between the parties is meaningless, leave out the sentence on its unit
  if (m.time_comparable === 'none' && m.between_party === false) out.push(t('note.tc.none_within', lang));
  else out.push(t('note.tc.' + m.time_comparable, lang));
  if (m.between_party === false) out.push(t(m.kind === 'percent' ? 'note.bp_false_pct' : 'note.bp_false', lang));
  return out;
}

/** A long note as a list of <p> elements (one per paragraph of the text). */
export function noteParas(text, cls) {
  return splitParas(text).map((p) => h('p', cls ? { class: cls } : null, p));
}

/** vOf(m) -> versions to list the coverage for (default: [v]); a measure shown in both versions gets one line each. */
export function notesBox({ data, lang, measures, v, vOf }) {
  const box = h('aside', { class: 'readbox', 'aria-label': t('read.title', lang) });
  box.appendChild(h('h3', null, t('read.title', lang)));
  for (const m of measures) {
    const sec = h('section', { class: 'readsec' });
    sec.appendChild(h('h4', null, L(m.label, lang)));
    const d = L(m.desc, lang);
    if (d) sec.appendChild(h('p', { class: 'desc' }, d));
    const ul = h('ul', { class: 'notes' });
    for (const ln of noteLines(m, lang)) ul.appendChild(h('li', null, ln));
    sec.appendChild(ul);
    const nt = L(m.notes, lang);
    if (nt) sec.appendChild(h('details', null, h('summary', null, t('read.more', lang)), noteParas(nt)));
    const vs = vOf ? vOf(m) : [v];
    for (const ver of vs) {
      const cov = measureCoverage(data, m, ver) || m.coverage; // the version shown (ver = 'ex': the variant's range)
      sec.appendChild(h('p', { class: 'cov' }, t('coverage', lang) + (vs.length > 1 && ver === 'ex' ? t('proc.tag.ex', lang) : '') + ': ' + cov[0] + '–' + cov[1]));
    }
    box.appendChild(sec);
  }
  return box;
}

export function partyLegendText(data, lang) {
  const wrap = h('ul', { class: 'legend' });
  for (const k of PARTIES) {
    wrap.appendChild(h('li', null, h('span', { class: 'sym', style: `color:${PARTY[k].color}`, 'aria-hidden': 'true' }, PARTY[k].symbol), h('span', { style: `color:${PARTY_TEXT[k]}` }, partyLabel(data, k, lang))));
  }
  return wrap;
}

export { colOf };
