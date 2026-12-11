/*
 * ui/taskPane.js — the blue Windows XP task pane of the Explorer window: three collapsible cards,
 * "Secciones" (the portfolio's sections; the current one is bold), "Detalles" (a summary of what is
 * selected, written by the section on view) and "Otros sitios" (GitHub, LinkedIn, the CV).
 * Look: css/taskpane.css.
 *
 *   const pane = mountTaskPane(body, { onOpen: (id) => ... });
 *   pane.setCurrent('stack');  pane.setDetails(html);
 */

import { $, $$, icon } from '../core/dom.js';
import { translate } from '../i18n/i18n.js';

const SECTIONS = [
  ['sobremi', 'user-accounts'], ['proyectos', 'my-documents'], ['stack', 'computer-management'],
  ['experiencia', 'briefcase'], ['educacion', 'certificate'], ['contacto', 'email'],
];
const SITES = [
  ['https://github.com/Acevedo-Alan', 'i-github', '<span>GitHub</span>'],          // same marks as Contacto's rows
  ['https://linkedin.com/in/acevedo-alan', 'i-linkedin', '<span>LinkedIn</span>'],
  ['resume/Alan-Acevedo-CV.pdf', 'generic-document', '<span data-i18n="ex-site-cv"></span>'],
];

function card(id, key, body) {
  return `<section class="tp-card">`
    + `<h3 class="tp-head"><button type="button" aria-expanded="true" aria-controls="${id}"><span data-i18n="${key}"></span><i class="tp-chev" aria-hidden="true"></i></button></h3>`
    + `<div class="tp-body" id="${id}">${body}</div></section>`;
}

/**
 * Builds the pane as the first child of `body` and wires it.
 *   onOpen(id)  a section link was clicked (including the current one)
 */
export function mountTaskPane(body, { onOpen = () => {} } = {}) {
  const pane = document.createElement('nav');
  pane.className = 'tp-pane';
  pane.setAttribute('data-i18n-label', 'ex-side-label');
  pane.innerHTML =
    card('tp-sections', 'ex-task-sections', '<ul class="tp-links">' + SECTIONS.map(([id, ico]) =>
      `<li><button type="button" class="tp-link" data-open="${id}">${icon(ico)}<span data-i18n="path-${id}"></span></button></li>`).join('') + '</ul>')
    + card('tp-details', 'ex-task-details', '<div class="tp-details" aria-live="polite"></div>')
    + card('tp-sites', 'ex-task-sites', '<ul class="tp-links">' + SITES.map(([href, ico, label]) =>
      `<li><a class="tp-link" href="${href}" target="_blank" rel="noopener">${icon(ico)}${label}</a></li>`).join('') + '</ul>');
  body.prepend(pane);
  translate(pane);

  $$('.tp-head button', pane).forEach((button) => button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    $('#' + button.getAttribute('aria-controls'), pane).hidden = !open;
  }));
  const links = $$('[data-open]', pane);
  links.forEach((link) => link.addEventListener('click', () => onOpen(link.dataset.open)));

  const details = $('.tp-details', pane);
  return {
    el: pane,
    setDetails: (html) => { details.innerHTML = html; },
    /** Marks section `id` as the one on view (bold, aria-current). */
    setCurrent: (id) => links.forEach((link) => {
      if (link.dataset.open !== id) { link.removeAttribute('aria-current'); return; }
      link.setAttribute('aria-current', 'page');
      // On a phone the Sections card is a strip that scrolls sideways: bring the current one into view.
      // Only the strip scrolls (never the page), and nothing moves when the link already shows.
      // Next frame: the Explorer may still be hidden (opening) when the section is set.
      requestAnimationFrame(() => {
        const strip = link.closest('.tp-links');
        if (!strip || strip.scrollWidth <= strip.clientWidth) return;
        const a = link.getBoundingClientRect(), s = strip.getBoundingClientRect();
        if (a.left < s.left || a.right > s.right) strip.scrollLeft += a.left - s.left - (s.width - a.width) / 2;
      });
    }),
  };
}
