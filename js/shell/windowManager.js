/*
 * shell/windowManager.js — turns each <section id="win-<id>"> into a window:
 * builds the title bar (and address bar), and handles open / focus / drag /
 * resize / minimize / maximize / close.
 *
 * It knows nothing about the taskbar, mascot or sounds' consumers: it just
 * announces what happened on the event bus (see core/bus.js).
 *
 * Hosted apps: an app with `host: '<window id>'` in the registry has no window of its own; it is a
 * view inside that window (the portfolio sections live in the Explorer window, see
 * shell/explorerWindow.js). host() registers who shows them, and open(id) hands the request over,
 * so the desktop, Start menu, terminal and links keep calling windows.open('stack') as before.
 *
 * Titles: setTitle() changes a window's icon and title at runtime (the Explorer shows the section
 * it is on) and its "subject", the section the visitor is looking at. Events carry it:
 *   window:opened   { id, subject, quiet, restored }   window:focused { id, subject }
 *   window:retitled { id, icon, title, subject }
 */

import { $, icon, clamp } from '../core/dom.js';
import { isMobile, desktopSize, TASKBAR_H } from '../core/viewport.js';
import * as bus from '../core/bus.js';
import { translate } from '../i18n/i18n.js';
import { play } from '../audio/sounds.js';
import * as motion from './motion.js';

const CONTROLS = { normal: ['min', 'max', 'close'], fixed: ['min', 'close'], skin: ['min', 'close'], dialog: ['close'] };
const MIN_W = 300;
const MIN_H = 180;
const FIRST_WINDOW_LEFT = 210;   // clears the desktop icon columns

const GLYPHS = {
  min: '<svg viewBox="0 0 10 10" aria-hidden="true"><rect x="1" y="7" width="6" height="2" fill="#fff"/></svg>',
  max: '<svg class="g-max" viewBox="0 0 10 10" aria-hidden="true"><rect x="1" y="1" width="8" height="8" fill="none" stroke="#fff" stroke-width="1.2"/><rect x="1" y="1" width="8" height="2.4" fill="#fff"/></svg>'
     + '<svg class="g-rest" viewBox="0 0 10 10" aria-hidden="true"><rect x="3" y="1" width="6" height="6" fill="none" stroke="#fff" stroke-width="1.2"/><rect x="3" y="1" width="6" height="2" fill="#fff"/><rect x="1" y="3" width="6" height="6" fill="#2A62D8" stroke="#fff" stroke-width="1.2"/><rect x="1" y="3" width="6" height="2" fill="#fff"/></svg>',
  close: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

/** id -> { app, el, status: 'closed' | 'open' | 'min', maximized, leaving } (leaving = the effect still hiding it) */
const wins = new Map();
/** hosted app id -> (id, options) => void, see host() */
const hosted = new Map();
let zTop = 100;
let activeId = null;
let cascade = 0;

// ---------- Public API ----------

export function init(apps) {
  apps.forEach(build);
}

export const has = (id) => wins.has(id) || hosted.has(id);
export const getStatus = (id) => (wins.has(id) ? wins.get(id).status : 'closed');
/** What the visitor is looking at in window `id`: its section (hosted views) or the window itself. */
export const getSubject = (id) => (wins.has(id) ? wins.get(id).subject || id : null);
export const getActiveSubject = () => (activeId ? getSubject(activeId) : null);
/** The icon and title key of a window's task button right now (they can change, see setTitle). */
export const getTitle = (id) => {
  const w = wins.get(id);
  return w ? { icon: w.icon, title: w.taskTitle } : null;
};

/** Makes `ids` views of another window: open(id) then calls `show(id, options)` instead. */
export function host(ids, show) {
  ids.forEach((id) => hosted.set(id, show));
}

/** Changes a window's title bar (icon, i18n key) and subject; the taskbar follows via "window:retitled". */
export function setTitle(id, { icon: iconId, title, subject }) {
  const w = wins.get(id);
  if (!w) return;
  if (iconId && iconId !== w.icon) {
    w.icon = iconId;
    $('.t-ico', w.el).outerHTML = icon(iconId, 't-ico');
  }
  if (title && title !== w.title) {
    w.title = w.taskTitle = title;
    const text = $('.t-text', w.el);
    text.setAttribute('data-i18n', title);
    translate(text.parentElement);
  }
  if (subject) w.subject = subject;
  bus.emit('window:retitled', { id, icon: w.icon, title: w.taskTitle, subject: getSubject(id) });
}
export const getActiveId = () => activeId;
export const getElement = (id) => (wins.has(id) ? wins.get(id).el : null);

export function open(id, options = {}) {
  if (hosted.has(id)) { hosted.get(id)(id, options); return; }
  const { quiet = false } = options;
  const w = wins.get(id);
  if (!w) return;
  const wasClosed = w.status === 'closed';
  const restored = w.status === 'min';
  cancelLeaving(w);

  if (wasClosed) {
    w.el.classList.remove('maxi');
    place(w);
    w.el.hidden = false;
    motion.windowOpen(w.el);
    play('menu');
  } else if (restored) {
    w.el.hidden = false;
    motion.windowRestore(w.el, taskRect(id));
    play('restore');
  }
  w.status = 'open';
  focus(id);
  w.el.focus({ preventScroll: true });
  bus.emit('window:opened', { id, subject: getSubject(id), quiet, restored });
}

export function focus(id) {
  const w = wins.get(id);
  if (!w || w.status !== 'open') return;
  w.el.style.zIndex = ++zTop;
  activeId = id;
  wins.forEach((other) => other.el.classList.toggle('active', other === w));
  bus.emit('window:focused', { id, subject: getSubject(id) });
}

export function minimize(id) {
  const w = wins.get(id);
  if (!w || w.status !== 'open') return;
  w.status = 'min';
  leave(w, motion.windowMinimize(w.el, taskRect(id)));
  play('min');
  bus.emit('window:minimized', { id });
  activateTopmost();
}

/** "Show desktop": minimizes every open window. */
export function minimizeAll() {
  [...wins.keys()].forEach((id) => minimize(id));
}

export function close(id) {
  const w = wins.get(id);
  if (!w || w.status === 'closed') return;
  const wasVisible = !w.el.hidden;
  w.status = 'closed';
  w.maximized = false;
  w.el.classList.remove('active');
  if (wasVisible) leave(w, motion.windowClose(w.el)); else { w.el.hidden = true; w.el.classList.remove('maxi'); }
  bus.emit('window:closed', { id });
  activateTopmost();
}

export function closeAll() {
  wins.forEach((_, id) => close(id));
}

export function toggleMaximize(id) {
  const w = wins.get(id);
  if (!w || w.status !== 'open' || !CONTROLS[chromeOf(w.app)].includes('max')) return;
  const before = w.el.getBoundingClientRect();
  w.maximized = !w.maximized;
  w.el.classList.toggle('maxi', w.maximized);
  motion.windowResize(w.el, before);
  const btn = $('.wb-max', w.el);
  btn.setAttribute('data-i18n-label', w.maximized ? 'win-restore' : 'win-max');
  translate(w.el);
  play('restore');
}

/** Updates the path shown in a window's address bar. */
export function setPath(id, path) {
  const span = $(`#addr-${id} span`);
  if (span) span.textContent = path;
}

// ---------- Leaving effects ----------

/** The task button a window minimizes to / restores from (null when it has none yet). */
const taskRect = (id) => {
  const button = document.querySelector(`.task[data-win="${id}"]`);
  return button ? button.getBoundingClientRect() : null;
};

/** Keeps `w` on screen, inert, until its minimize/close effect ends, then hides it. */
function leave(w, effect) {
  w.leaving = effect;
  w.el.classList.add('leaving');
  effect.finished.then(() => {
    if (w.leaving !== effect) return;            // reopened meanwhile
    w.leaving = null;
    w.el.classList.remove('leaving');
    w.el.hidden = true;
    if (w.status === 'closed') w.el.classList.remove('maxi');
  });
}

function cancelLeaving(w) {
  if (!w.leaving) return;
  w.leaving.cancel();
  w.leaving = null;
  w.el.classList.remove('leaving');
}

// ---------- Building ----------

const chromeOf = (app) => app.chrome || 'normal';

function controlButton(act) {
  return `<button type="button" class="wb wb-${act}" data-act="${act}" data-i18n-label="win-${act}">${GLYPHS[act]}</button>`;
}

function build(app) {
  if (app.host) return;                           // a view of another window (see host())
  const el = document.getElementById('win-' + app.id);
  const chrome = chromeOf(app);
  el.classList.add('window', chrome);
  el.hidden = true;
  el.tabIndex = -1;
  el.setAttribute('aria-labelledby', 'title-' + app.id);

  const bar = document.createElement('div');
  bar.className = 'titlebar';
  bar.innerHTML = `${icon(app.icon, 't-ico')}<span class="t-text" id="title-${app.id}" data-i18n="${app.caption || app.title}"></span>`
    + `<div class="t-btns">${CONTROLS[chrome].map(controlButton).join('')}</div>`;
  el.prepend(bar);

  // The Explorer window gets its header (menu bar, toolbar, address bar) from shell/explorerWindow.js.
  if (!app.noAddr && !app.explorer) {
    const addr = document.createElement('div');
    addr.className = 'addr';
    addr.innerHTML = `<span data-i18n="addr-label"></span><div class="addr-box" id="addr-${app.id}">${icon('folder-closed')}<span>C:\\Portfolio\\${app.id}</span></div>`;
    bar.after(addr);
  }

  const w = { app, el, status: 'closed', maximized: false, leaving: null, icon: app.icon, title: app.caption || app.title, taskTitle: app.title, subject: null };
  wins.set(app.id, w);

  el.addEventListener('pointerdown', () => focus(app.id), true);
  bar.addEventListener('click', (e) => {
    const btn = e.target.closest('.wb');
    if (!btn) return;
    if (btn.dataset.act === 'min') minimize(app.id);
    else if (btn.dataset.act === 'max') toggleMaximize(app.id);
    else close(app.id);
  });
  bar.addEventListener('dblclick', (e) => {
    if (!e.target.closest('.wb') && !isMobile()) toggleMaximize(app.id);
  });
  enableDrag(w, bar);
  if (chrome === 'normal') enableResize(w);
}

// ---------- Placement, dragging, resizing ----------

function place(w) {
  const { w: vw, h: vh } = desktopSize();
  const width = Math.min(w.app.w, vw - 16);
  const height = Math.min(w.app.h, vh - 16);
  const n = cascade++ % 6;
  w.el.style.width = width + 'px';
  w.el.style.height = height + 'px';
  w.el.style.left = Math.max(8, Math.min(FIRST_WINDOW_LEFT + n * 32, vw - width - 8)) + 'px';
  w.el.style.top = Math.max(8, Math.min(20 + n * 32, vh - height - 8)) + 'px';
}

function enableDrag(w, bar) {
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.wb') || isMobile() || w.maximized) return;
    const rect = w.el.getBoundingClientRect();
    const dx = e.clientX - rect.left;
    const dy = e.clientY - rect.top;
    bar.setPointerCapture(e.pointerId);

    const move = (ev) => {
      w.el.style.left = clamp(ev.clientX - dx, 90 - rect.width, window.innerWidth - 90) + 'px';
      w.el.style.top = clamp(ev.clientY - dy, 0, window.innerHeight - TASKBAR_H - 30) + 'px';
    };
    const up = () => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });
}

// Eight invisible handles around the window edge; dragging one resizes from
// that side/corner (west/north handles also move the window's origin).
function enableResize(w) {
  ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].forEach((dir) => {
    const handle = document.createElement('div');
    handle.className = 'rz ' + dir;
    handle.setAttribute('aria-hidden', 'true');
    w.el.appendChild(handle);

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || isMobile() || w.maximized) return;
      e.preventDefault();
      const r = w.el.getBoundingClientRect();
      handle.setPointerCapture(e.pointerId);

      const move = (ev) => {
        const dx = ev.clientX - e.clientX;
        const dy = ev.clientY - e.clientY;
        let { left, top, width, height } = r;
        const minW = w.app.minW || MIN_W;
        const minH = w.app.minH || MIN_H;
        if (dir.includes('e')) width = Math.max(minW, r.width + dx);
        if (dir.includes('s')) height = Math.max(minH, r.height + dy);
        if (dir.includes('w')) { width = Math.max(minW, r.width - dx); left = r.left + (r.width - width); }
        if (dir.includes('n')) {
          height = Math.max(minH, r.height - dy);
          top = Math.max(0, r.top + (r.height - height));
          height = r.top + r.height - top;
        }
        Object.assign(w.el.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
      };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
  });
}

// ---------- Focus bookkeeping ----------

function activateTopmost() {
  let top = null;
  wins.forEach((w) => {
    if (w.status === 'open' && (!top || Number(w.el.style.zIndex) > Number(top.el.style.zIndex))) top = w;
  });
  if (top) {
    focus(top.app.id);
  } else {
    activeId = null;
    wins.forEach((w) => w.el.classList.remove('active'));
    bus.emit('window:focused', { id: null, subject: null });
  }
}
