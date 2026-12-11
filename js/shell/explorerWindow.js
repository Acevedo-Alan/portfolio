/*
 * shell/explorerWindow.js — the portfolio's Windows Explorer: ONE window (#win-explorer) that shows
 * Sobre mí, Proyectos, Stack, Experiencia, Educación and Contacto as views, the way XP's Explorer browses
 * folders in place instead of opening a window per folder.
 *
 *   Frame    title bar (icon and title of the section on view), the Explorer header (menu bar,
 *            toolbar, address bar: shell/explorerChrome.js), the blue task pane (ui/taskPane.js)
 *            and the status bar. All shared; only the view on the right changes.
 *   Views    one module per section in js/sections/, each exporting render(container, ctx). It
 *            builds or wires its view once and returns optional hooks:
 *              show(rest)     go to an item ("HEXA", ["backend", "Java"]); [] = the section root
 *              reset()        back to the default selection (fresh window, Ver > Actualizar)
 *              claim(name)    true if a bare typed name ("hexa") belongs to this section
 *              onView(name)   a Ver menu radio item (see ctx.setViews)
 *            ctx lets the view write its part of the frame; the frame paints it while it is on view:
 *              setPath(sub[])  setDetails(html)  setStatus(left, right)  setViews(names, current)
 *              navigate(id, rest)   go to another section (or open a window, e.g. 'whoami')
 *   Routing  the sections keep their registry entries (desktop icons, Start menu, terminal) with
 *            host: 'explorer'; windows.open('stack') lands here (see windowManager host()). If the
 *            Explorer is open it is reused and brought forward, otherwise it opens on that section.
 *   History  Back / Forward walk this window's visits (Proyectos -> Stack -> Experiencia) in place.
 *            Opening the window from closed starts a new history.
 */

import { $, $$ } from '../core/dom.js';
import * as bus from '../core/bus.js';
import { t, translate } from '../i18n/i18n.js';
import es from '../i18n/es.js';
import en from '../i18n/en.js';
import { play } from '../audio/sounds.js';
import * as windows from './windowManager.js';
import { createExplorerChrome, hideMenu } from './explorerChrome.js';
import { mountTaskPane } from '../ui/taskPane.js';
import { render as renderProyectos } from '../sections/proyectos.js';
import { render as renderStack } from '../sections/stack.js';
import { render as renderExperiencia } from '../sections/experiencia.js';
import { render as renderEducacion } from '../sections/educacion.js';
import { render as renderContacto } from '../sections/contacto.js';
import { render as renderSobreMi } from '../sections/sobremi.js';

const WIN = 'explorer';
const ROOT = 'C:\\Alan';
const HISTORY_MAX = 50;

/** Section id -> its render(). The order is also who wins a bare typed name ("hexa"). */
const SECTIONS = {
  proyectos: renderProyectos,
  experiencia: renderExperiencia,
  stack: renderStack,
  educacion: renderEducacion,
  contacto: renderContacto,
  sobremi: renderSobreMi,
};

/** id -> { app, el, api, sub, details, status, views, view } */
const views = new Map();
let apps = [];
let current = null;
let chrome = null;
let pane = null;
let statusLeft = null;
let statusRight = null;
let history = [];
let at = -1;
let stale = new Set();           // views to reset() when next shown (all of them after the window closes)

const isSection = (id) => views.has(id);

// ---------- Painting the frame ----------

function paintAddress() {
  const v = views.get(current);
  chrome.setAddress([ROOT, t('path-' + current), ...v.sub].join('\\'), v.app.icon);
}

function paint() {
  const v = views.get(current);
  pane.setDetails(v.details);
  statusLeft.textContent = v.status[0];
  statusRight.textContent = v.status[1];
  chrome.setViews(v.views, v.view);
  paintAddress();
}

function paintNav() {
  chrome.setNav({
    back: at > 0 ? t('path-' + history[at - 1]) : null,
    forward: at < history.length - 1 ? t('path-' + history[at + 1]) : null,
  });
}

/** Shows section `id` in the window (no history, no focus). */
function activate(id) {
  current = id;
  views.forEach((v, key) => { v.el.hidden = key !== id; });
  pane.setCurrent(id);
  if (stale.has(id)) { stale.delete(id); views.get(id).api.reset?.(); }
  paint();
}

// ---------- Navigation ----------

function record(id) {
  if (history[at] === id) return;
  history.splice(at + 1);                     // a new visit discards "forward"
  history.push(id);
  if (history.length > HISTORY_MAX) history.shift();
  at = history.length - 1;
}

/**
 * Brings the Explorer forward on section `id`, opening it if needed.
 *   rest    an item inside the section (['HEXA']), [] for the section root, null to keep its state
 *   quiet   no mascot tip (the automatic windows of the first load)
 *   travel  true for Back / Forward (walks the history instead of extending it)
 */
function go(id, rest = null, { quiet = false, travel = false } = {}) {
  if (windows.getStatus(WIN) === 'closed') {      // a fresh window: fresh history, default selections
    history = [];
    at = -1;
    stale = new Set(views.keys());
  }
  activate(id);
  if (rest) views.get(id).api.show?.(rest);
  if (!travel) record(id);
  paintNav();
  const app = views.get(id).app;
  windows.setTitle(WIN, { icon: app.icon, title: app.title, subject: id });
  windows.open(WIN, { quiet });
}

/** Goes to a section in place, or opens a window that is not a section (whoami, cv...). Exported for links outside the Explorer. */
export function navigateTo(id, rest = null) {
  if (isSection(id)) go(id, rest);
  else windows.open(id);
}

function travel(delta) {
  const target = at + delta;
  if (target < 0 || target >= history.length) return;
  at = target;
  go(history[at], null, { travel: true });
}

// ---------- Address bar ----------

const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Every name an app answers to: its id, aliases and both languages' path and title. */
const namesOf = (app) => [app.id, ...(app.aliases || []), es['path-' + app.id], en['path-' + app.id], es[app.title], en[app.title]]
  .filter(Boolean).map(fold);

/** Typed text -> { id, rest } or null. Accepts "C:\Alan\Proyectos\HEXA", "proyectos/hexa", "HEXA", "stack"... */
function resolve(text) {
  const parts = fold(text).replace(/^["']|["']$/g, '').replace(/\//g, '\\')
    .replace(/^c:\\?/, '').replace(/^(alan|portfolio)(\\|$)/, '')
    .split('\\').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { id: 'desktop', rest: [] };
  // A name both a section and a window answer to ("sobre mí": this view and the Bienvenido window) goes to the
  // section. Hidden apps are skipped, except sections (Sobre mí is only hidden from the desktop and Start menu).
  const matches = apps.filter((a) => (!a.hidden || isSection(a.id)) && namesOf(a).includes(parts[0]));
  const app = matches.find((a) => isSection(a.id)) || matches[0];
  if (app) return { id: app.id, rest: parts.slice(1) };
  // A bare item ("hexa", "rdam", "java"): the first section that recognizes it.
  const owner = [...views.keys()].find((id) => views.get(id).api.claim?.(parts[0]));
  return owner ? { id: owner, rest: parts } : null;
}

function onAddress(text) {
  const target = resolve(text);
  if (!target) return false;
  if (target.id === 'desktop') windows.minimizeAll();
  else navigateTo(target.id, isSection(target.id) ? target.rest : null);
  return true;
}

// ---------- Commands ----------

function refresh() {
  const body = $('.win-body', windows.getElement(WIN));
  body.classList.add('xc-refreshing');          // the blink of an Explorer refresh
  setTimeout(() => body.classList.remove('xc-refreshing'), 120);
  views.get(current).api.reset?.();
  paint();
}

const COMMANDS = {
  back: () => travel(-1),
  forward: () => travel(1),
  desktop: () => windows.minimizeAll(),
  cv: () => windows.open('cv'),
  download: () => play('print'),
  close: () => windows.close(WIN),
  refresh,
  readme: () => windows.open('readme'),
  about: () => windows.open('whoami'),
};

// ---------- Setup ----------

/** Builds the frame and every view. Run after windows.init() and initLang(). */
export function init(appList) {
  apps = appList;
  const win = windows.getElement(WIN);
  const body = $('.win-body', win);

  chrome = createExplorerChrome({
    id: WIN,
    views: ['details', 'list'],
    onCommand: (cmd) => COMMANDS[cmd]?.(),
    onView: (name) => views.get(current)?.api.onView?.(name),
    onAddress,
  });
  $('.titlebar', win).after(chrome.el);
  translate(chrome.el);                             // built after the language was set
  pane = mountTaskPane(body, {
    onOpen: (id) => {
      if (id === current) { views.get(id).api.show?.([]); play('menu'); }   // the section's own root (e.g. every project)
      else navigateTo(id);
    },
  });
  // links in a view's Detalles box that go to another section in place: <a data-nav="contacto">
  body.addEventListener('click', (e) => {
    const link = e.target.closest('[data-nav]');
    if (!link) return;
    e.preventDefault();
    navigateTo(link.dataset.nav);
  });
  statusLeft = $('#xw-status-left', win);
  statusRight = $('#xw-status-right', win);

  Object.entries(SECTIONS).forEach(([id, render]) => {
    const v = { app: apps.find((a) => a.id === id), el: $(`.xv[data-section="${id}"]`, body), api: {}, sub: [], details: '', status: ['', ''], views: [], view: null };
    views.set(id, v);
    // What each view writes into the frame; painted now if it is on view, otherwise when it is shown.
    const ctx = {
      id,
      setPath: (sub = []) => { v.sub = sub; if (current === id) paintAddress(); },
      setDetails: (html) => { v.details = html; if (current === id) pane.setDetails(html); },
      setStatus: (left = '', right = '') => {
        v.status = [left, right];
        if (current === id) { statusLeft.textContent = left; statusRight.textContent = right; }
      },
      setViews: (names = [], selected = null) => { v.views = names; v.view = selected; if (current === id) chrome.setViews(names, selected); },
      navigate: navigateTo,
    };
    v.api = render(v.el, ctx) || {};
  });

  windows.host([...views.keys()], (id, { quiet } = {}) => go(id, null, { quiet }));
  // Opened by itself (Alt+Tab, a restored task button) before any section: start on Proyectos.
  bus.on('window:opened', ({ id }) => { if (id === WIN && !current) go('proyectos'); });
  bus.on('window:focused', ({ id }) => { if (id !== WIN) hideMenu(); });
  bus.on('lang:changed', () => { if (current) { paintAddress(); paintNav(); } });

  // The shortcuts its menus show: F5 Refresh, F1 Readme (Esc to close is keyboard.js's, for every window).
  // Only while this window is the active one, so F5 still reloads the page anywhere else.
  window.addEventListener('keydown', (e) => {
    if (windows.getActiveId() !== WIN || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const cmd = { F5: 'refresh', F1: 'readme' }[e.key];
    if (!cmd) return;
    e.preventDefault();
    hideMenu();
    COMMANDS[cmd]();
  });
}
