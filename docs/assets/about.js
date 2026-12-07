// Tab 5: methods and data.
import { h } from './dom.js';
import { t } from './i18n.js';
import { L, DATA_FILES, variantOverlap, variantDownloads } from './data.js';
import { noteLines, noteParas } from './ui.js';

export function renderAbout(root, ctx) {
  const { data, lang } = ctx;
  const meta = data.meta;
  const wrap = h('div', { class: 'about' });
  root.appendChild(wrap);

  // methods.json sections
  const me = data.methods || { sections: [], references: [] };
  // in-page contents: links scroll without touching the URL hash (the hash holds the app state)
  const toc = h('nav', { class: 'toc', 'aria-label': t('about.toc', lang) }, h('p', { class: 'toc-h' }, t('about.toc', lang)));
  const tocList = h('ol');
  toc.appendChild(tocList);
  const addToc = (id, label) => tocList.appendChild(h('li', null, h('a', {
    href: '#' + id,
    onclick: (e) => {
      e.preventDefault();
      const el = document.getElementById(id);
      if (el) { el.setAttribute('tabindex', '-1'); el.scrollIntoView(); el.focus({ preventScroll: true }); }
    },
  }, label)));
  for (const sec of me.sections || []) addToc('m-' + sec.id, L(sec.title, lang));
  if ((me.references || []).length) addToc('m-refs', t('about.refs', lang));
  addToc('m-measures', t('about.measures', lang));
  addToc('m-sources', t('about.sources', lang));
  addToc('m-files', t('about.files', lang));
  wrap.appendChild(h('h2', null, t('about.methods', lang)));
  wrap.appendChild(toc);
  for (const sec of me.sections || []) {
    const s = h('section', { id: 'm-' + sec.id, class: 'msec' });
    s.appendChild(h('h3', null, L(sec.title, lang)));
    const body = (sec.body && (sec.body[lang] || sec.body.en)) || [];
    for (const p of body) s.appendChild(h('p', null, p));
    wrap.appendChild(s);
  }
  if ((me.references || []).length) {
    wrap.appendChild(h('h3', { id: 'm-refs' }, t('about.refs', lang)));
    wrap.appendChild(h('ul', { class: 'refs' }, me.references.map((r) => h('li', { id: 'ref-' + r.key }, r.text))));
  }

  // measure cards
  wrap.appendChild(h('h2', { id: 'm-measures' }, t('about.measures', lang)));
  const cards = h('div', { class: 'cards' });
  wrap.appendChild(cards);
  for (const g of meta.groups) {
    const ms = meta.measures.filter((m) => m.group === g.id);
    if (!ms.length) continue;
    cards.appendChild(h('h3', { class: 'group-h' }, L(g.label, lang)));
    for (const m of ms) {
      const card = h('article', { class: 'card', id: 'measure-' + m.id });
      card.appendChild(h('h4', null, L(m.label, lang)));
      card.appendChild(h('p', null, L(m.desc, lang)));
      const dl = h('dl', null,
        h('dt', null, t('coverage', lang)), h('dd', null, `${m.coverage[0]}–${m.coverage[1]}`, variantCovLine(meta, m, lang)),
        h('dt', null, t('columns', lang)), h('dd', null, m.columns.join(', ')),
        h('dt', null, t('comparable', lang)), h('dd', null, noteLines(m, lang).join(' ')));
      card.appendChild(dl);
      for (const p of noteParas(L(m.notes, lang), 'cardnote')) card.appendChild(p);
      cards.appendChild(card);
    }
  }
  if ((meta.chamber_series || []).length) {
    cards.appendChild(h('h3', { class: 'group-h' }, t('series.title', lang)));
    for (const sr of meta.chamber_series) {
      const card = h('article', { class: 'card', id: 'series-' + sr.id });
      card.appendChild(h('h4', null, L(sr.label, lang)));
      card.appendChild(h('p', null, L(sr.desc, lang)));
      card.appendChild(h('dl', null, h('dt', null, t('coverage', lang)), h('dd', null, `${sr.coverage[0]}–${sr.coverage[1]}`), h('dt', null, t('columns', lang)), h('dd', null, sr.id)));
      cards.appendChild(card);
    }
  }

  // sources
  wrap.appendChild(h('h2', { id: 'm-sources' }, t('about.sources', lang)));
  wrap.appendChild(h('ul', { class: 'sources' }, meta.sources.map((s) => h('li', null,
    s.url ? h('a', { href: s.url, rel: 'noopener' }, L(s.label, lang)) : L(s.label, lang), s.retrieved ? ' ' : null, s.retrieved ? h('span', { class: 'hint' }, `(${t('retrieved', lang)}: ${s.retrieved})`) : null))));

  // downloads
  wrap.appendChild(h('h2', { id: 'm-files' }, t('about.files', lang)));
  wrap.appendChild(h('p', { class: 'hint' }, t('about.generated', lang, { d: meta.generated_at }) + (meta.mock ? ' ' + t('banner.short', lang) : '')));
  wrap.appendChild(h('ul', { class: 'files' }, DATA_FILES.map((f) => h('li', null, h('a', { href: 'data/' + f, download: f }, f)))));
  const vd = variantDownloads(meta);
  if (vd.length) {
    wrap.appendChild(h('p', { class: 'hint' }, t('about.files.variant', lang)));
    wrap.appendChild(h('ul', { class: 'files' }, vd.map((f) => h('li', null, h('a', { href: f.href, download: f.name }, f.name)))));
  }
}

/** Coverage in the version without procedural votes (from the default meta.json only); null without variant or overlap. */
function variantCovLine(meta, m, lang) {
  const o = variantOverlap(meta, m);
  if (!o.H && !o.S) return null;
  const p = { h1: o.H && o.H[0], h2: o.H && o.H[1], s1: o.S && o.S[0], s2: o.S && o.S[1] };
  const key = o.H && o.S ? 'about.variant.cov' : o.H ? 'about.variant.cov.H' : 'about.variant.cov.S';
  return h('div', { class: 'hint variant-cov' }, t(key, lang, p));
}
