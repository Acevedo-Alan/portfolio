/*
 * shell/explorerChrome.js — the Windows Explorer header: a menu bar (Archivo | Ver | Ayuda), the
 * standard toolbar (Atrás, Adelante, Escritorio, Descargar CV) and the address bar (Dirección + Ir).
 *
 * Only the bars live here: markup, menus (mouse and keyboard) and the address field. What a command
 * or a typed path does is up to the window that owns the header (shell/explorerWindow.js), which
 * passes callbacks:
 *
 *   const chrome = createExplorerChrome({ id, views, onCommand(cmd), onAddress(text) -> bool });
 *   chrome.setAddress(path, iconId);  chrome.setNav({ back, forward });  chrome.setViews(names, current);
 *
 * Look: css/explorer-chrome.css.
 */

import { $, $$, icon, escapeHTML } from '../core/dom.js';
import { t } from '../i18n/i18n.js';
import { play } from '../audio/sounds.js';

const CV_PDF = 'resume/Alan-Acevedo-CV.pdf';
const GO_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x=".5" y=".5" width="15" height="15" rx="2" fill="#3C9B33" stroke="#24701E"/><rect x="1.5" y="1.5" width="13" height="6" rx="1" fill="#fff" opacity=".25"/><path d="M4 8h6.5M8 4.8 11.2 8 8 11.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

let openMenu = null;             // the .xc-menu-wrap whose dropdown is showing (one at a time, page-wide)

// ---------- Markup ----------

// `keys`: the shortcut shown on the right, Win32 style (wired in shell/explorerWindow.js or shell/keyboard.js)
const menuItem = (cmd, key, keys = '') => `<li role="none"><button type="button" role="menuitem" data-cmd="${cmd}"${keys ? ` aria-keyshortcuts="${keys}"` : ''}><span data-i18n="${key}"></span>${keys ? `<kbd>${keys}</kbd>` : ''}</button></li>`;
const separator = (extra = '') => `<li role="separator" class="xc-msep"${extra}></li>`;

function menu(name, items) {
  return `<div class="xc-menu-wrap">`
    + `<button type="button" class="xc-mb" role="menuitem" aria-haspopup="menu" aria-expanded="false" data-menu="${name}"><span data-i18n="xc-menu-${name}"></span></button>`
    + `<ul class="xc-menu" role="menu" hidden>${items.join('')}</ul></div>`;
}

const toolButton = (cmd, iconId, key) => `<button type="button" class="xc-tb" data-cmd="${cmd}">${icon(iconId)}<span data-i18n="${key}"></span></button>`;

function markup(id, views) {
  const viewItems = views.map((view) => `<li role="none"><button type="button" role="menuitemradio" aria-checked="false" data-view="${view}"><span class="xc-dot" aria-hidden="true"></span><span data-i18n="tb-view-${view}"></span></button></li>`);
  return `<div class="xc-menubar" role="menubar" data-i18n-label="xc-menubar">`
      + menu('file', [
        `<li role="none"><a role="menuitem" href="${CV_PDF}" download data-cmd="download"><span data-i18n="cv-download"></span></a></li>`,
        separator(),
        menuItem('close', 'xc-close', 'Esc'),
      ])
      + menu('view', [menuItem('refresh', 'xc-refresh', 'F5'), ...(viewItems.length ? [separator(' data-views'), ...viewItems] : [])])
      + menu('help', [menuItem('readme', 'xc-readme', 'F1'), separator(), menuItem('about', 'xc-about')])
    + `</div>`
    + `<div class="xc-toolbar" role="toolbar" data-i18n-label="tb-label">`
      + toolButton('back', 'back', 'nav-back')
      + toolButton('forward', 'forward', 'nav-forward')
      + '<span class="xc-sep" aria-hidden="true"></span>'
      + toolButton('desktop', 'up', 'xc-desktop')
      + '<span class="xc-sep" aria-hidden="true"></span>'
      + toolButton('cv', 'generic-document', 'xc-cv')
    + `</div>`
    + `<form class="xc-addr" novalidate>`
      + `<label for="xc-addr-${id}" data-i18n="addr-label"></label>`
      + `<div class="xc-addr-box"><span class="xc-addr-ico"></span><input type="text" id="xc-addr-${id}" autocomplete="off" spellcheck="false"></div>`
      + `<button type="submit" class="xc-go">${GO_ICON}<span data-i18n="xc-go"></span></button>`
      + `<div class="xc-tip" role="alert" hidden></div>`
    + `</form>`;
}

// ---------- Menus ----------

function showMenu(wrap, focusFirst = false) {
  if (openMenu && openMenu !== wrap) hideMenu();
  openMenu = wrap;
  $('.xc-menu', wrap).hidden = false;
  $('.xc-mb', wrap).setAttribute('aria-expanded', 'true');
  if (focusFirst) $('.xc-menu [role^="menuitem"]:not([hidden])', wrap)?.focus();
}

/** Closes the open dropdown, if any. */
export function hideMenu({ refocus = false } = {}) {
  if (!openMenu) return;
  const wrap = openMenu;
  openMenu = null;
  $('.xc-menu', wrap).hidden = true;
  $('.xc-mb', wrap).setAttribute('aria-expanded', 'false');
  if (refocus) $('.xc-mb', wrap).focus();
}

function wireMenus(el) {
  const wraps = $$('.xc-menu-wrap', el);
  wraps.forEach((wrap, i) => {
    const button = $('.xc-mb', wrap);
    button.addEventListener('click', () => (openMenu === wrap ? hideMenu() : showMenu(wrap)));
    button.addEventListener('pointerenter', () => { if (openMenu && openMenu !== wrap) showMenu(wrap); });
    button.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); showMenu(wrap, true); }
    });
    wrap.addEventListener('keydown', (e) => {
      const items = $$('.xc-menu [role^="menuitem"]', wrap).filter((item) => !item.closest('[hidden]'));
      const pos = items.indexOf(document.activeElement);
      if (e.key === 'Escape' && openMenu === wrap) { e.preventDefault(); e.stopPropagation(); hideMenu({ refocus: true }); }
      else if (pos < 0) return;
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(pos + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(pos - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        showMenu(wraps[(i + (e.key === 'ArrowRight' ? 1 : -1) + wraps.length) % wraps.length], true);
      }
    });
    // Any choice closes the menu (radio items are then handled by whoever listens to onView).
    $('.xc-menu', wrap).addEventListener('click', (e) => { if (e.target.closest('[role^="menuitem"]')) hideMenu(); });
  });
}

document.addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.contains(e.target)) hideMenu(); });

// ---------- The header ----------

/**
 * Builds the three bars, ready to insert under a title bar.
 *   id         labels the address field (#xc-addr-<id>)
 *   views      every view name the Ver menu may offer (radio items); setViews() shows a subset
 *   onCommand  (cmd) for back, forward, desktop, cv, download, close, refresh, readme, about
 *   onView     (name) when a Ver radio item is chosen
 *   onAddress  (text) for a submitted address; return false when nothing matches (shows the balloon)
 */
export function createExplorerChrome({ id, views = [], onCommand = () => {}, onView = () => {}, onAddress = () => true }) {
  const el = document.createElement('div');
  el.className = 'xc';
  el.innerHTML = markup(id, views);
  wireMenus(el);

  const input = $('input', el);
  const tip = $('.xc-tip', el);
  let path = '';
  let tipTimer = 0;
  let failed = false;     // the field holds a path that was not found: navigation may overwrite it
  const paintPath = () => { if (failed || document.activeElement !== input) input.value = path; };
  const hideTip = () => { tip.hidden = true; input.removeAttribute('aria-invalid'); };

  el.addEventListener('click', (e) => {
    const view = e.target.closest('[data-view]');
    if (view) { onView(view.dataset.view); return; }
    const cmd = e.target.closest('[data-cmd]');
    if (cmd && !cmd.disabled) onCommand(cmd.dataset.cmd);
  });

  input.addEventListener('focus', () => input.select());
  input.addEventListener('blur', () => { failed = false; setTimeout(paintPath, 0); });
  input.addEventListener('input', () => { failed = false; hideTip(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); hideTip(); input.value = path; input.select(); }
  });
  $('.xc-addr', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const typed = input.value;
    if (onAddress(typed) === false) {
      clearTimeout(tipTimer);
      tip.innerHTML = t('xc-notfound', { p: escapeHTML(typed.trim()) });
      tip.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      failed = true;
      play('error');
      tipTimer = setTimeout(hideTip, 4000);
      return;
    }
    hideTip();
    input.blur();
    paintPath();
  });

  return {
    el,
    /** Shows `text` in the address field (unless the visitor is typing there) next to icon `iconId`. */
    setAddress(text, iconId) {
      if (failed && text !== path) hideTip();       // a failed path gives way to the navigation
      path = text;
      paintPath();
      if (iconId) $('.xc-addr-ico', el).innerHTML = icon(iconId);
    },
    /** Enables Back / Forward; `back` / `forward` are the destination's name (tooltip) or null. */
    setNav({ back, forward }) {
      [['back', back, 'nav-back'], ['forward', forward, 'nav-forward']].forEach(([cmd, dest, key]) => {
        const button = $(`[data-cmd="${cmd}"]`, el);
        button.disabled = !dest;
        button.title = dest ? `${t(key)}: ${dest}` : '';
      });
    },
    /** Offers the Ver radio items in `names` (none: just Actualizar) and checks `current`. */
    setViews(names = [], current = null) {
      $$('[data-view]', el).forEach((item) => {
        item.parentElement.hidden = !names.includes(item.dataset.view);
        item.setAttribute('aria-checked', String(item.dataset.view === current));
      });
      const sep = $('[data-views]', el);
      if (sep) sep.hidden = !names.length;
    },
    repaint: paintPath,
  };
}
