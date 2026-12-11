/*
 * apps/terminal.js — the Command Prompt window (cmd.exe), at C:\Alan> like the Explorer's address bar.
 *
 * Commands live in a registry (a Map of name -> handler). To add one, call registerCommand(); nothing
 * in the input/echo/history code changes. Handlers receive ({ args, print, printText }).
 *
 *   Portfolio   whoami (a summary printed here), sobre-mi, proyectos, stack, ... cv, skills, email
 *   Apps        start <app> (open or focus any desktop window), music, bugsweeper, spider, ajedrez, ...
 *   System      dir (ls), ver, systeminfo, color [bf], lang es|en, cls (clear, Ctrl+L), exit, help
 *   Keys        ↑ / ↓ history, Tab completes a command (or start's app name; again for the next match)
 *
 * Every window in the registry is also a command (its id and aliases), so a new app is reachable here
 * without touching this file.
 */

import { $, $$, escapeHTML } from '../core/dom.js';
import * as bus from '../core/bus.js';
import { t, dict, getLang, setLang } from '../i18n/i18n.js';
import { play } from '../audio/sounds.js';
import * as windows from '../shell/windowManager.js';
import * as bsod from '../shell/bsod.js';
import { APPS } from './registry.js';
import { EMAIL } from './mail.js';
import { getStackGroups } from '../sections/stack.js';

const PROMPT = 'C:\\Alan&gt;';
const CV_BYTES = 66977;                       // resume/Alan-Acevedo-CV.pdf
const HIDDEN_FROM_TAB = new Set(['bsod', 'sudo']);   // easter eggs: not in help, not completed

/** start <name> / the shortcut commands: friendly names -> registry id. Anything else is looked up in the registry. */
const START_NAMES = {
  'sobre-mi': 'sobremi', sobremi: 'sobremi', 'sobre mi': 'sobremi',
  spider: 'solitaire', solitario: 'solitaire',
  ajedrez: 'chess', chess: 'chess',
  bienvenida: 'whoami', welcome: 'whoami',
};
/** What `start` lists and completes. */
const START_LIST = ['proyectos', 'stack', 'experiencia', 'educacion', 'contacto', 'sobre-mi', 'cv', 'spider', 'ajedrez', 'music', 'bugsweeper', 'papelera', 'display', 'readme', 'doom'];

/** cmd.exe's 16 colors, by hex digit (color 0a = black background, light green text). */
const PALETTE = ['#000000', '#000080', '#008000', '#008080', '#800000', '#800080', '#808000', '#C0C0C0',
  '#808080', '#0000FF', '#00FF00', '#00FFFF', '#FF0000', '#FF00FF', '#FFFF00', '#FFFFFF'];

const commands = new Map();
let body, log, input;

/** Registers `name` (and optional aliases) as a terminal command. */
export function registerCommand(name, handler, { aliases = [] } = {}) {
  [name, ...aliases].forEach((n) => commands.set(n, handler));
}

const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// ---------- Output ----------

function print(html) {
  if (!html) return;
  const line = document.createElement('div');
  line.className = 'term-line';
  line.innerHTML = html;
  log.appendChild(line);
  body.scrollTop = body.scrollHeight;
}

/** Prints plain text as is: spaces and line breaks kept (columns line up in the monospace font). */
const printText = (text) => print(escapeHTML(text) || '&nbsp;');

function echo(text) {
  const line = document.createElement('div');
  line.className = 'term-line term-line--echo';
  line.innerHTML = `<span class="term-prompt-inline" aria-hidden="true">${PROMPT}</span><span class="term-typed"></span>`;
  line.querySelector('.term-typed').textContent = text;
  log.appendChild(line);
  body.scrollTop = body.scrollHeight;
}

/** The banner of a fresh window. */
function banner() {
  log.innerHTML = '';
  printText(`${t('term-banner')}\n${t('term-copyright')}`);
  print(`&nbsp;\n${t('term-welcome')}`);
}

// ---------- Opening windows ----------

/** A typed app name -> registry app, or null. Accepts ids, aliases, START_NAMES and the window titles. */
function findApp(name) {
  const key = fold(name);
  const id = START_NAMES[key] || key;
  return APPS.find((a) => a.id === id)
    || APPS.find((a) => !a.hidden && a.id !== 'terminal' && [...(a.aliases || []), fold(t(a.title)), fold(t('path-' + a.id))].includes(key))
    || null;
}

function openApp(app) {
  print(t('term-goto', { s: escapeHTML(t(app.title)) }));
  windows.open(app.id);
}

// ---------- Commands ----------

/** help: three short blocks, the command in a fixed-width column (DOS style). */
function help() {
  const COL = 16;
  const groups = dict()['term-help-groups'];
  print(groups.map((g) => `<span class="cmd-hl">${escapeHTML(g.title)}</span>\n`
    + g.items.map(([cmd, desc]) => `  ${escapeHTML(cmd.padEnd(COL))}${escapeHTML(desc)}`).join('\n')).join('\n\n'));
  print(`&nbsp;\n${escapeHTML(t('term-help-keys'))}`);
}

/** dir: C:\Alan as a classic directory listing (the Explorer's sections and the desktop files). */
function dir() {
  const stamp = new Date(document.lastModified);
  const locale = getLang() === 'es' ? 'es-AR' : 'en-US';
  const date = stamp.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = stamp.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: true }).replace(/\s/g, ' ');
  const when = `${date}  ${time.padStart(10)}`;
  const nf = new Intl.NumberFormat(locale);
  const readme = ($('#np-text')?.value || '').length;
  const dirs = ['.', '..', ...['sobremi', 'proyectos', 'stack', 'experiencia', 'educacion', 'contacto'].map((id) => t('path-' + id))];
  const files = [['CV.pdf', CV_BYTES], ['README.txt', readme]];
  const lines = [
    t('term-dir-label'), t('term-dir-serial'), '', t('term-dir-of'), '',
    ...dirs.map((d) => `${when}    <DIR>          ${d}`),
    ...files.map(([name, size]) => `${when}    ${nf.format(size).padStart(14)} ${name}`),
    `${String(files.length).padStart(16)} ${t('term-dir-files').padEnd(9)}${nf.format(files.reduce((s, f) => s + f[1], 0)).padStart(15)} bytes`,
    `${String(dirs.length).padStart(16)} ${t('term-dir-dirs').padEnd(9)}${nf.format(39124086784).padStart(15)} ${t('term-dir-free')}`,
  ];
  printText(lines.join('\n'));
}

/** Browser name and version, for systeminfo. */
function browserName() {
  const brand = navigator.userAgentData?.brands?.find((b) => !/not.?a.?brand|chromium/i.test(b.brand));
  if (brand) return `${brand.brand} ${brand.version}`;
  const m = navigator.userAgent.match(/(Firefox|Edg|Chrome|Safari)\/(\d+)/);
  return m ? `${m[1] === 'Edg' ? 'Edge' : m[1]} ${m[2]}` : '—';
}

/** systeminfo: real facts about this browser next to the profile ones. */
function systeminfo() {
  const L = dict()['term-sys'];
  const rows = [
    [L.host, 'ALAN-XP'],
    [L.os, 'Microsoft Windows XP Professional'],
    [L.version, '5.1.2600 Service Pack 3 Build 2600'],
    [L.owner, 'Alan Acevedo'],
    [L.role, L.roleV],
    [L.stack, 'Java · Spring Boot · React · TypeScript · PostgreSQL'],
    [L.place, 'Santa Fe, Argentina (GMT-3)'],
    [L.screen, `${screen.width} x ${screen.height} · ${L.window} ${innerWidth} x ${innerHeight}`],
    [L.browser, browserName()],
    [L.langs, `${navigator.language} · ${L.site}: ${getLang()}`],
    ...(navigator.hardwareConcurrency ? [[L.cpu, String(navigator.hardwareConcurrency)]] : []),
    ...(navigator.deviceMemory ? [[L.ram, `${navigator.deviceMemory} GB`]] : []),
  ];
  const col = Math.max(...rows.map(([k]) => k.length)) + 2;
  printText(rows.map(([k, v]) => `${(k + ':').padEnd(col)}${v}`).join('\n'));
}

/** color [bf]: background and text from the 16-color palette, like cmd.exe; no argument = back to the default. */
function color({ args }) {
  const arg = (args[0] || '').toLowerCase();
  if (!arg) { body.style.removeProperty('--term-bg'); body.style.removeProperty('--term-fg'); body.classList.remove('term-colored'); return; }
  if (!/^[0-9a-f]{1,2}$/.test(arg)) { printText(t('term-color-usage')); return; }
  const [bg, fg] = arg.length === 1 ? [0, parseInt(arg, 16)] : [parseInt(arg[0], 16), parseInt(arg[1], 16)];
  if (bg === fg) { printText(t('term-color-usage')); return; }     // cmd.exe refuses the same color twice
  body.style.setProperty('--term-bg', PALETTE[bg]);
  body.style.setProperty('--term-fg', PALETTE[fg]);
  body.classList.add('term-colored');
}

function registerBuiltins() {
  // One command per window: `proyectos`, `music`, `bugsweeper`, ... (plus aliases from the registry)
  APPS.filter((app) => app.id !== 'terminal' && !app.hidden).forEach((app) => {
    registerCommand(app.id, () => openApp(app), { aliases: app.aliases || [] });
  });
  registerCommand('sobre-mi', () => openApp(findApp('sobremi')), { aliases: ['sobremi'] });
  registerCommand('spider', () => openApp(findApp('spider')), { aliases: ['solitario'] });
  registerCommand('ajedrez', () => openApp(findApp('chess')));

  registerCommand('start', ({ args }) => {
    if (!args.length) { printText(t('term-start-usage', { list: START_LIST.join(', ') })); return; }
    const app = findApp(args.join(' '));
    if (!app || app.id === 'terminal') { play('error'); printText(t('term-start-unknown', { s: args.join(' ') })); return; }
    openApp(app);
  });

  registerCommand('help', help, { aliases: ['?'] });
  registerCommand('whoami', () => printText(dict()['term-whoami'].join('\n')));

  // Reads the Device Manager tree, so the stack lives in one place.
  registerCommand('skills', () => print(getStackGroups()
    .map((g) => `<div><span class="cmd-hl">${escapeHTML(g.name)}</span>: ${escapeHTML(g.items.join(' · '))}</div>`)
    .join('')));

  registerCommand('contact', () => print($$('.ct-item a')
    .map((a) => `<div><a href="${a.href}" target="_blank" rel="noopener">${escapeHTML(a.textContent)}</a></div>`)
    .join('')));

  registerCommand('dir', dir, { aliases: ['ls'] });
  registerCommand('ver', () => printText(`\n${t('term-banner')}\n`));
  registerCommand('systeminfo', systeminfo);
  registerCommand('color', color);
  registerCommand('clear', () => { log.innerHTML = ''; }, { aliases: ['cls'] });
  registerCommand('exit', () => {
    windows.close('terminal');
    color({ args: [] });
    banner();                                   // the next time it opens it is a new cmd.exe
  });

  registerCommand('lang', ({ args }) => {
    const target = (args[0] || '').toLowerCase();
    if (target === 'es' || target === 'en') {
      setLang(target);
      print(t('term-lang-set').replace('%s', target));
    } else {
      print(t('term-lang-usage'));
    }
  });

  registerCommand('email', () => {
    window.location.href = 'mailto:' + EMAIL;
    print(t('term-email-opening'));
  });

  // Easter eggs: deliberately left out of `help`.
  registerCommand('bsod', () => bsod.show());
  registerCommand('sudo', () => { play('exclamation'); print(t('term-sudo')); });
}

// ---------- Input ----------

function run(raw) {
  const text = raw.trim();
  echo(raw.replace(/\s+$/, ''));
  if (!text) return;
  const [name, ...args] = text.split(/\s+/);
  const handler = commands.get(fold(name).replace(/^\//, ''));   // `/music` works like `music`; `educación` like `educacion`
  if (handler) {
    handler({ args, print, printText });
  } else {
    play('error');
    print(t('term-not-found', { s: escapeHTML(name) }));
  }
}

/** Tab completion: the command (or start's app name) that begins with what was typed; Tab again for the next one. */
function completer() {
  let base = null;           // the text Tab started from
  let matches = [];
  let at = -1;
  return {
    reset() { base = null; },
    next(value) {
      if (base === null || value !== matches[at]) {
        base = value;
        const startArg = value.match(/^(start\s+)(.*)$/i);
        const pool = startArg ? START_LIST.map((n) => startArg[1] + n) : [...commands.keys()].filter((n) => !HIDDEN_FROM_TAB.has(n) && /^[a-z]/.test(n));
        const typed = fold(value);
        matches = [...new Set(pool)].filter((n) => fold(n).startsWith(typed)).sort();
        at = -1;
      }
      if (!matches.length) return null;
      at = (at + 1) % matches.length;
      return matches[at];
    },
  };
}

export function mount() {
  body = $('#term-body');
  log = $('#term-log');
  input = $('#term-input');
  const form = $('#term-form');
  const history = [];
  let cursor = 0;
  const tab = completer();

  registerBuiltins();
  banner();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = input.value;
    if (value.trim()) { history.push(value.trim()); cursor = history.length; }
    input.value = '';
    tab.reset();
    run(value);
  });

  // Clicking anywhere in the console focuses the input, like a real terminal.
  body.addEventListener('click', () => {
    if (!window.getSelection().toString()) input.focus({ preventScroll: true });
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {             // history
      e.preventDefault();
      cursor = Math.min(Math.max(cursor + (e.key === 'ArrowUp' ? -1 : 1), 0), history.length);
      input.value = history[cursor] || '';
      tab.reset();
    } else if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();                                            // stays in the console, like cmd.exe
      const done = tab.next(input.value);
      if (done) input.value = done + (done.toLowerCase() === 'start' ? ' ' : '');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      log.innerHTML = '';
    } else if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete') {
      tab.reset();
    }
  });

  bus.on('window:opened', ({ id }) => { if (id === 'terminal') input.focus({ preventScroll: true }); });
}
