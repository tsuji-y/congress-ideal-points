// Entry point: loads data, keeps UI state in the URL hash, renders the active tab.
import { loadAll } from './data.js';
import { t } from './i18n.js';
import { defaultState, applyHash, toHash, normalizeState, TABS } from './state.js';
import { h, clear, hideTip } from './dom.js';
import { renderTimeseries } from './timeseries.js';
import { renderDistribution } from './distribution.js';
import { renderCompare } from './compare.js';
import { renderMember } from './member.js';
import { renderAbout } from './about.js';
import { L } from './data.js';

const RENDERERS = { ts: renderTimeseries, dist: renderDistribution, cmp: renderCompare, mem: renderMember, about: renderAbout };
const $ = (id) => document.getElementById(id);
const navLang = navigator.language || navigator.languages?.[0] || 'en';

let data = null;
let state = null;
const session = { memq: '' };
let lastWidth = 0;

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
  syncHash();
  window.addEventListener('hashchange', () => { state = applyHash(state, location.hash, data.meta, navLang); syncHash(); render(); });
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
  state = normalizeState({ ...state, ...patch }, data.meta);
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
  $('site-title').textContent = t('site.title', lang);
  $('site-sub').textContent = t('site.sub', lang);
  const lb = $('lang-btn');
  lb.textContent = t('lang.toggle', lang);
  lb.setAttribute('aria-label', t('lang.label', lang));
  lb.setAttribute('lang', lang === 'ja' ? 'en' : 'ja');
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
}

function render() {
  hideTip();
  lastWidth = window.innerWidth;
  const active = document.activeElement;
  const focusId = active && active.id ? active.id : null;
  const selStart = active && 'selectionStart' in active ? active.selectionStart : null;
  const y = window.scrollY;
  chrome();
  const view = clear($('view'));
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
