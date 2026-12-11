/*
 * sections/sobremi.js — Sobre mí, a view of the Explorer window (shell/explorerWindow.js): a
 * System Properties-style profile header (duck tile, name, registered-to grid) and three GroupBoxes
 * (Perfil, Cómo trabajo, Idiomas). All of it is static markup in index.html, translated by i18n.
 *
 * Not the "Bienvenido — Alan Acevedo" window (apps/whoami.js): that one stays the desktop's start
 * window and keeps the Sobre mí desktop icon; this view is what the Explorer shows for C:\Alan\Sobre mí.
 *
 *   Frame  Detalles: availability, place and a link that goes to Contacto in place (data-nav, see
 *          explorerWindow.js). Status: Propiedades del perfil | Santa Fe, Argentina · GMT-3.
 */

import { escapeHTML } from '../core/dom.js';
import * as bus from '../core/bus.js';
import { t } from '../i18n/i18n.js';

export function render(root, ctx) {
  function paint() {
    ctx.setDetails(`<b>Alan Acevedo</b>`
      + `<span>${escapeHTML(t('sm-d-status'))}</span>`
      + `<span>Santa Fe, Argentina</span>`
      + `<a href="#" class="tp-navlink" data-nav="contacto">${escapeHTML(t('sm-d-write'))}</a>`);
    ctx.setStatus(t('sm-status'), t('sm-status-right'));
    ctx.setPath([]);
  }
  bus.on('lang:changed', paint);
  paint();
  return {};
}
