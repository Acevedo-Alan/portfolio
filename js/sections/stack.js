/*
 * sections/stack.js — Stack, a view of the Explorer window (shell/explorerWindow.js), as a Device
 * Manager: the tree (native <details> in index.html, the single source of truth for the stack) on
 * the left, "Propiedades / Uso" on the right. Selecting a technology says in which projects it was
 * used and what for (dictionary keys "use-<slug>", e.g. use-postgresql); the project names open
 * their sheet in the same window.
 *
 *   Frame  Detalles: category and projects of the selection. Status: how many technologies |
 *          category · technology. Address: C:\Alan\Stack\<category>\<technology>.
 */

import { $, $$, icon, escapeHTML } from '../core/dom.js';
import * as bus from '../core/bus.js';
import { t } from '../i18n/i18n.js';
import { play } from '../audio/sounds.js';

/** The stack as [{ name, items: string[] }], read from the markup (the terminal's `skills` uses it). */
export function getStackGroups() {
  return $$('#dm details').map((details) => ({
    name: $('summary', details).textContent,
    items: $$('li', details).map((li) => li.textContent),
  }));
}

/** Selected when the view resets: the backend language every featured project but DOMUS+ uses. */
const DEFAULT_TECH = 'Java';

/** Categories open after a reset (the rest start collapsed). */
const OPEN_BY_DEFAULT = ['frontend', 'backend', 'data'];

/** "HMAC / Session Security" -> "hmac-session-security", "CI/CD" -> "cicd", "Node.js" -> "nodejs". */
const slug = (name) => name.toLowerCase().replace(/[./]/g, '').trim().replace(/\s+/g, '-');
const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9+#]/g, '');

/**
 * Project names in the "Usado en" list that open their sheet: name (both languages) -> [section, item].
 * Names not listed here ("Este portfolio") stay plain text.
 */
const PROJECT_LINKS = {
  'pijama party': ['proyectos', 'Pijama-Party'], hexa: ['proyectos', 'HEXA'], rdam: ['proyectos', 'RDAM'], 'domus+': ['proyectos', 'DOMUS+'], 'lana & lino': ['proyectos', 'Lana-y-Lino'],
  'turnos médicos': ['experiencia', 'Turnos-Medicos'], 'medical appointments': ['experiencia', 'Turnos-Medicos'],
};

export function render(root, ctx) {
  const tree = $('#dm', root);
  const items = $$('li', tree);
  const box = $('#dm-props-box', root);
  const nameEl = $('#dm-props-name', root);
  const typeEl = $('#dm-props-type', root);
  const iconEl = $('#dm-props-ico', root);
  let current = null;                   // the selected <li>; reset() picks DEFAULT_TECH

  const setAll = (open) => $$('details', tree).forEach((d) => { d.open = open; });
  $('#dm-expand', root).addEventListener('click', () => setAll(true));
  $('#dm-collapse', root).addEventListener('click', () => setAll(false));

  /** A project name as an XP link that opens its sheet, or plain bold text. */
  function projectLabel(project) {
    const link = PROJECT_LINKS[project.toLowerCase()];
    return link
      ? `<button type="button" class="dm-proj" data-win="${link[0]}" data-item="${escapeHTML(link[1])}">${project}</button>`
      : `<b>${project}</b>`;
  }
  box.addEventListener('click', (e) => {
    const link = e.target.closest('.dm-proj');
    if (link) ctx.navigate(link.dataset.win, [link.dataset.item]);     // in place, as an Explorer navigation
  });

  function paint() {
    items.forEach((li) => {
      const sel = li === current;
      li.classList.toggle('sel', sel);
      li.setAttribute('aria-selected', String(sel));
    });
    const count = t('dm-props-count', { n: items.length });
    if (!current) {
      nameEl.textContent = 'ALAN-PC';
      typeEl.textContent = count;
      iconEl.src = 'imgs/xp-icons/my-computer.png';
      box.innerHTML = `<p class="dm-props-hint">${t('dm-props-hint')}</p>`;
      ctx.setDetails(`<b>ALAN-PC</b><span>${count}</span>`);
      ctx.setStatus(count, '');
      ctx.setPath([]);
      return;
    }
    const name = current.textContent;
    const details = current.closest('details');
    const category = $('summary', details).textContent;
    nameEl.textContent = name;
    typeEl.textContent = t('dm-props-type', { c: category });
    iconEl.src = $('summary img', details).getAttribute('src');
    // Projects where it was used ("use-<slug>"); otherwise the tool's one-line description, otherwise
    // a neutral "installed" line.
    const uses = t('use-' + slug(name));
    const used = Array.isArray(uses) && uses.length;
    box.innerHTML = used
      ? `<p class="dm-props-ok">${icon('information', 'dm-ico')}${t('dm-props-ok')}</p>`
        + `<ul class="dm-uses">${uses.map(([project, purpose]) => `<li>${projectLabel(project)} — ${purpose}</li>`).join('')}</ul>`
      : `<p class="dm-props-hint">${t('tool-' + slug(name)) || t('dm-props-none')}</p>`;
    ctx.setDetails(`<b>${escapeHTML(name)}</b><dl class="tp-meta">`
      + `<dt>${t('dm-d-cat')}</dt><dd>${category}</dd>`
      + `<dt>${t('dm-d-used')}</dt><dd>${used ? uses.map(([project]) => project).join(', ') : '—'}</dd></dl>`);
    ctx.setStatus(count, `${category} · ${name}`);
    ctx.setPath([category, name]);
  }

  function select(li, { sound = true } = {}) {
    if (li === current) return;
    current = li;
    paint();
    if (sound) play('menu');
  }

  /** Scrolls the tree just enough to show `li` whole, with one row of margin (the scrollbar then shows the list goes on). */
  function reveal(li) {
    const area = tree.getBoundingClientRect();
    const r = li.getBoundingClientRect();
    if (!area.height || !r.height) return;      // not on screen yet
    const margin = r.height + 4;
    let target = tree.scrollTop;
    if (r.bottom + margin > area.bottom) target += r.bottom + margin - area.bottom;
    else if (r.top - margin < area.top) target -= area.top - (r.top - margin);
    else return;
    // Snap to the top of a row, so no row is left cut in half at the top edge.
    const tops = $$('.dm-root, summary, li', tree).map((el) => el.getBoundingClientRect().top - area.top + tree.scrollTop - 2);
    tree.scrollTop = tops.find((top) => top >= target) ?? target;
  }

  /** Opens the technology's category, selects it and scrolls it into view once laid out. */
  function goTo(li, { sound = false } = {}) {
    li.closest('details').open = true;
    select(li, { sound });
    requestAnimationFrame(() => reveal(li));
  }

  const findTech = (name) => items.find((li) => fold(li.textContent) === fold(name || ''));

  // The listbox semantics live on the tree's lists; each technology is an option that takes focus.
  $$('ul', tree).forEach((ul) => { ul.setAttribute('role', 'listbox'); ul.setAttribute('aria-label', $('summary', ul.closest('details')).textContent); });
  items.forEach((li) => {
    li.setAttribute('role', 'option');
    li.tabIndex = 0;
    li.addEventListener('click', () => select(li));
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(li); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const visible = items.filter((item) => item.closest('details').open);
        const at = visible.indexOf(li);
        visible[Math.max(0, Math.min(visible.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
      }
    });
  });

  function reset() {
    $$('details', tree).forEach((d) => { d.open = OPEN_BY_DEFAULT.includes($('summary', d).textContent); });
    current = null;
    tree.scrollTop = 0;
    goTo(findTech(DEFAULT_TECH) || items[0]);
  }

  bus.on('lang:changed', paint);
  reset();

  return {
    // C:\Alan\Stack\backend\Java (or just ...\Stack\Java); [] = the default selection
    show: (rest) => {
      const li = rest.length ? findTech(rest[rest.length - 1]) : null;
      if (li) goTo(li); else if (!rest.length) reset();
    },
    reset,
    claim: (name) => Boolean(findTech(name)),
  };
}
