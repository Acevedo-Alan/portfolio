/*
 * apps/whoami.js — "Sobre mí" as a Windows XP Welcome Center (the window the desktop opens with).
 * Static content in index.html; this only wires the shortcuts:
 *   [data-open="<id>"]                 opens that window, or brings it to the front if it is open
 *   [data-goto="<id>"][data-sub="…"]   opens it on an item, e.g. Proyectos with Pijama Party selected
 */

import { $$ } from '../core/dom.js';
import * as windows from '../shell/windowManager.js';
import { navigateTo } from '../shell/explorerWindow.js';

export function mount() {
  const root = document.getElementById('win-whoami');
  $$('[data-open]', root).forEach((el) => el.addEventListener('click', () => windows.open(el.dataset.open)));
  $$('[data-goto]', root).forEach((el) => el.addEventListener('click', () => navigateTo(el.dataset.goto, [el.dataset.sub])));
}
