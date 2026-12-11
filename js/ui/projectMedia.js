/*
 * ui/projectMedia.js — the optional extras of a project sheet in Proyectos.
 *
 *   Layout      every sheet gets two columns under its title band: the text on the left, the
 *               screenshot and the link buttons on the right (stacked in a narrow panel).
 *   data-demo="https://…"
 *               adds a "Ver demo" button; the repository link in the markup becomes "Ver repositorio".
 *   data-shot="imgs/projects/x.png"
 *               adds a thumbnail with a thin Win32 frame; a click opens it full size in an
 *               XP-style viewer (a native <dialog>: Esc and focus return come for free).
 *
 * Both are opt-in, and a thumbnail whose file is missing removes itself, so a broken image never
 * reaches the visitor.
 */

import { $ } from '../core/dom.js';
import { t } from '../i18n/i18n.js';

let viewer = null;

function getViewer() {
  if (viewer) return viewer;
  viewer = document.createElement('dialog');
  viewer.className = 'pm-viewer';
  viewer.innerHTML = `
    <div class="pm-title"><span class="pm-caption"></span>
      <button type="button" class="pm-close" data-i18n-label="pm-close" aria-label="${t('pm-close')}">×</button></div>
    <div class="pm-frame"><img alt=""></div>`;
  document.body.append(viewer);
  $('.pm-close', viewer).addEventListener('click', () => viewer.close());
  // a click on the dimmed backdrop (outside the window) closes it too
  viewer.addEventListener('click', (e) => { if (e.target === viewer) viewer.close(); });
  return viewer;
}

function openViewer(src, name) {
  const dlg = getViewer();
  $('.pm-caption', dlg).textContent = t('pm-caption', { name });
  const img = $('img', dlg);
  img.src = src;
  img.alt = t('pm-alt', { name });
  dlg.showModal();
}

/** A Win32 push button (Experiencia's .xp-action) that opens a link in a new tab. */
function linkButton(href, icon, key) {
  return `<a class="btn-xp xp-action proj-btn" href="${href}" target="_blank" rel="noopener">${icon}<span data-i18n="${key}">${t(key)}</span></a>`;
}
const IE = '<img src="imgs/xp-icons/internet-explorer-6.png" alt="" aria-hidden="true" draggable="false">';
const GITHUB = '<svg aria-hidden="true" focusable="false"><use href="#i-github"/></svg>';

/**
 * Lays every sheet out in two columns under its title band:
 *   .proj-main   description, facts, decisions and stack, one continuous text column
 *   .proj-aside  the screenshot, with the Ver demo / Ver repositorio buttons under it
 * A sheet without a screenshot keeps one column and gets the buttons at its foot; one without
 * links (RDAM) gets no buttons. Without JS the markup stays as written: links in the title band.
 */
export function enhanceCards(cards) {
  cards.forEach((card) => {
    // the project's name as read aloud: skip decorative copies (HEXA's animated letters are aria-hidden)
    const title = $('.proj-name', card).cloneNode(true);
    title.querySelectorAll('[aria-hidden="true"]').forEach((el) => el.remove());
    const name = title.textContent.split('—')[0].trim();
    const { demo, shot } = card.dataset;

    // the title band keeps only the title: its links become buttons
    const links = $('.proj-links', card);
    const repo = links && $('a', links)?.href;
    links?.remove();

    const head = $('.proj-head', card);
    const body = document.createElement('div');
    body.className = 'proj-body';
    const main = document.createElement('div');
    main.className = 'proj-main';
    main.append(...[...card.children].filter((el) => el !== head));
    body.append(main);
    card.append(body);

    const buttons = (demo ? linkButton(demo, IE, 'ex-demo') : '') + (repo ? linkButton(repo, GITHUB, 'xp-repo') : '');
    const actions = buttons ? `<div class="xp-actions proj-actions">${buttons}</div>` : '';

    if (!shot) {
      main.insertAdjacentHTML('beforeend', actions);
      return;
    }
    body.classList.add('has-aside');
    body.insertAdjacentHTML('beforeend', `
      <div class="proj-aside">
        <figure class="proj-shot">
          <button type="button" class="proj-shot-btn" title="${t('pm-enlarge')}" data-i18n-label="pm-enlarge" aria-label="${t('pm-enlarge')}">
            <img src="${shot}" alt="" loading="lazy" decoding="async"></button>
          <figcaption data-i18n="pm-hint">${t('pm-hint')}</figcaption>
        </figure>${actions}
      </div>`);
    const aside = $('.proj-aside', body);
    const fig = $('.proj-shot', aside);
    // a missing picture removes itself; the buttons then move to the foot of the text
    $('img', fig).addEventListener('error', () => {
      fig.remove();
      const acts = $('.proj-actions', aside);
      if (acts) main.append(acts);
      aside.remove();
      body.classList.remove('has-aside');
    }, { once: true });
    // a phone capture (taller than wide) is shown whole, phone-sized, instead of cropped to 16:10
    const img = $('img', fig);
    const shape = () => fig.classList.toggle('portrait', img.naturalHeight > img.naturalWidth);
    if (img.complete && img.naturalWidth) shape(); else img.addEventListener('load', shape, { once: true });
    $('.proj-shot-btn', fig).addEventListener('click', () => openViewer(shot, name));
  });
}
