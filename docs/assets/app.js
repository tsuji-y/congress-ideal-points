// Entry point: loads data, keeps UI state in the URL hash, renders the active tab.
import { loadAll, loadVariant, variantInfo, VARIANT_ID } from './data.js';
import { t } from './i18n.js';
import { defaultState, applyHash, toHash, normalizeState, patchState, TABS } from './state.js';
import { h, clear, hideTip } from './dom.js';
import { renderTimeseries } from './timeseries.js';
import { renderDistribution } from './distribution.js';
import { renderCompare } from './compare.js';
import { renderMember } from './member.js';
import { renderAbout } from './about.js';
import { L } from './data.js';
import { procSelect } from './ui.js';

const REPO_URL = 'https://github.com/tsuji-y/congress-ideal-points';

const RENDERERS = { ts: renderTimeseries, dist: renderDistribution, cmp: renderCompare, mem: renderMember, about: renderAbout };
const $ = (id) => document.getElementById(id);
const navLang = navigator.language || navigator.languages?.[0] || 'en';

let data = null;
let state = null;
const session = { memq: '' };
let lastWidth = 0;
let renderSeq = 0; // a newer render supersedes one that is still waiting for the variant's data
let notice = null; // warning shown above the view until the next change (the variant could not be loaded)

async function main() {
  try {
    data = await loadAll('data/');
  } catch (e) {
    const lang = /^ja/i.test(navLang) ? 'ja' : 'en';
    clear($('view')).appendChild(h('div', { class: 'warn' }, h('strong', null, t('error', lang)), ' ', t('error.hint', lang), ' ', h('code', null, String(e.message || e))));
    return;
  }
  state = applyHash(defaultState(data.meta, navLang), location.hash, data.meta, navLang);
  $('lang-btn').addEventListener('click', () => set({ lang: state.lang === 'ja' ? 'en' : 'ja' }));
  // the skip link must not touch the URL hash (the hash holds the app state)
  document.querySelector('a.skip')?.addEventListener('click', (e) => {
    e.preventDefault();
    const v = $('view'); v.scrollIntoView(); v.focus({ preventScroll: true });
  });
  syncHash();
  window.addEventListener('hashchange', () => { notice = null; state = applyHash(state, location.hash, data.meta, navLang); syncHash(); render(); });
  let timer = null;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (Math.abs(window.innerWidth - lastWidth) > 4) render(); }, 200);
  });
  render();
}

// If the URL carries a value the data cannot support (normalised away), rewrite the URL to what is shown.
function syncHash() {
  const hash = toHash(state, data.meta, navLang);
  if (location.hash && location.hash !== hash) history.replaceState(null, '', hash);
}

function set(patch) {
  const prevTab = state.tab;
  notice = null;
  state = patchState(state, patch, data.meta);
  const hash = toHash(state, data.meta, navLang);
  if (state.tab !== prevTab) {
    if (location.hash === hash) render(); else location.hash = hash; // hashchange renders
  } else {
    history.replaceState(null, '', hash);
    render();
  }
}

function openMember(icpsr) { set({ tab: 'mem', mem: icpsr }); }

function chrome() {
  const lang = state.lang;
  document.documentElement.lang = lang;
  document.title = t('site.title', lang);
  const skip = document.querySelector('a.skip');
  if (skip) skip.textContent = t('skip', lang);
  $('site-title').textContent = t('site.title', lang);
  $('site-sub').textContent = t('site.sub', lang);
  const lb = $('lang-btn');
  lb.textContent = t('lang.toggle', lang);
  lb.setAttribute('aria-label', t('lang.label', lang));
  lb.setAttribute('lang', lang === 'ja' ? 'en' : 'ja');
  const pc = clear($('proc-ctl'));
  pc.hidden = !variantInfo(data.meta);
  if (!pc.hidden) {
    pc.appendChild(h('label', { for: 'proc-sel' }, t('proc.label', lang)));
    pc.appendChild(procSelect({ id: 'proc-sel', lang, value: state.proc, onChange: (v) => set({ proc: v }) }));
  }
  const banner = $('banner');
  banner.hidden = !data.meta.mock;
  banner.textContent = data.meta.mock ? t('banner.mock', lang) : '';
  const nav = clear($('tabs'));
  nav.setAttribute('aria-label', t('tabs.label', lang));
  for (const tab of TABS) {
    const href = toHash({ ...state, tab }, data.meta, navLang);
    nav.appendChild(h('a', { href, class: 'tab' + (tab === state.tab ? ' on' : ''), 'aria-current': tab === state.tab ? 'page' : null }, t('tab.' + tab, lang)));
  }
  const foot = clear($('footer'));
  foot.appendChild(h('p', { class: 'foot-h' }, t('footer.sources', lang)));
  foot.appendChild(h('ul', null, data.meta.sources.map((s) => h('li', null,
    s.url ? h('a', { href: s.url, rel: 'noopener' }, L(s.label, lang)) : L(s.label, lang), s.retrieved ? ` (${t('footer.retrieved', lang)} ${s.retrieved})` : null))));
  foot.appendChild(h('p', { class: 'foot-h' }, t('footer.license', lang)));
  foot.appendChild(h('ul', null,
    h('li', null, t('footer.lic.data', lang), h('a', { href: 'https://creativecommons.org/licenses/by/4.0/', rel: 'noopener' }, 'CC BY 4.0'), t('footer.lic.ids', lang),
      ' ', h('a', { href: REPO_URL + '/blob/main/DATA_LICENSE.md', rel: 'noopener' }, t('footer.lic.details', lang))),
    h('li', null, t('footer.lic.code', lang), h('a', { href: REPO_URL + '/blob/main/LICENSE', rel: 'noopener' }, 'MIT')),
    h('li', null, h('a', { href: REPO_URL, rel: 'noopener' }, t('footer.repo', lang)))));
}

// Does the page being drawn use the version without procedural votes (in the header or on a compare axis)?
function needsVariant(st) {
  return !!variantInfo(data.meta) && (st.proc === 'ex' || (st.tab === 'cmp' && (st.xp === 'ex' || st.yp === 'ex')));
}

async function render() {
  const seq = ++renderSeq;
  hideTip();
  lastWidth = window.innerWidth;
  const active = document.activeElement;
  const focusId = active && active.id ? active.id : null;
  const selStart = active && 'selectionStart' in active ? active.selectionStart : null;
  const y = window.scrollY;
  if (needsVariant(state) && !data.variants.has(VARIANT_ID)) {
    chrome();
    clear($('view')).appendChild(h('p', { id: 'loading', role: 'status' }, t('proc.loading', state.lang)));
    try {
      await loadVariant(data, 'data/');
    } catch (e) {
      if (seq !== renderSeq) return;
      // fall back to the version with all roll calls, fix the URL, and say so above the view
      state = normalizeState({ ...state, proc: 'in', xp: 'in', yp: 'in' }, data.meta);
      history.replaceState(null, '', toHash(state, data.meta, navLang));
      notice = String(e && e.message || e);
    }
    if (seq !== renderSeq) return;
  }
  chrome();
  const view = clear($('view'));
  if (notice !== null) view.appendChild(h('div', { class: 'warn', role: 'alert' }, h('strong', null, t('proc.error', state.lang)), ' ', h('code', null, notice)));
  const ctx = { data, S: state, lang: state.lang, set, openMember, session };
  try {
    RENDERERS[state.tab](view, ctx);
  } catch (e) {
    console.error(e);
    view.appendChild(h('div', { class: 'warn' }, h('strong', null, t('error', state.lang)), ' ', h('code', null, String(e && e.message || e))));
  }
  window.scrollTo(0, y);
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el && !el.disabled) {
      el.focus({ preventScroll: true });
      try { if (selStart !== null && el.setSelectionRange) el.setSelectionRange(selStart, selStart); } catch (_) { /* number/range inputs */ }
    }
  }
}

main();
