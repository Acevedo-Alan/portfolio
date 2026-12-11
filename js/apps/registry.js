/*
 * apps/registry.js — the single source of truth for what apps exist.
 *
 * Pure data, no imports. The desktop icons, Start menu, taskbar, window
 * manager and terminal all read this list, so adding an app means adding an
 * entry here, a <section id="win-<id>"> in index.html, and (for interactive
 * apps) a module registered in js/main.js. Nothing else changes. (A portfolio
 * section is instead a .xv view in #win-explorer plus a module in js/sections/.)
 *
 *   id       matches #win-<id> and doubles as the terminal command
 *   icon     XP icon name: imgs/xp-icons/<icon>.png (or an "i-…" symbol in the SVG sprite)
 *   title    i18n key for the window title / icon label
 *   caption  optional i18n key for the title bar only (taskbar and icons keep `title`)
 *   w, h     default window size in px
 *   chrome   'normal' (min/max/close + resizable), 'fixed' (min/close),
 *            'skin' (min/close, non-rectangular media-player shape),
 *            'dialog' (close only)
 *   noAddr   omit the plain address bar
 *   explorer the Explorer header instead (menu bar, toolbar, address bar with
 *            Back / Forward history): only the Explorer window, js/shell/explorerWindow.js
 *   host     the id of the window this app is a view of, instead of a window of its own: the
 *            portfolio sections live in the Explorer window (js/sections/<id>.js) and
 *            windows.open('<id>') shows them there
 *   hidden   not listed on the desktop, Start menu or terminal (the Explorer frame itself)
 *   minW, minH  smallest size when resizing (default 300 x 180)
 *   aliases  extra terminal command names that open the app
 *   desktop  false = no desktop icon (still in the Start menu and terminal)
 *   group    'portfolio' | 'tools' | 'extras', used to arrange icons by type
 */

export const APPS = [
  { id: 'whoami',      icon: 'user-accounts',    title: 'box-whoami',      caption: 'wc-caption', w: 760, h: 520, noAddr: true, minW: 520, minH: 380, aliases: ['sobre', 'about', 'bienvenida', 'welcome'], group: 'portfolio' },
  // The portfolio sections: views of the Explorer window, browsed in place (one window, shared history).
  { id: 'stack',       icon: 'computer-management', title: 'box-stack',       host: 'explorer', group: 'portfolio' },
  { id: 'experiencia', icon: 'briefcase',          title: 'box-experiencia', host: 'explorer', group: 'portfolio' },
  { id: 'proyectos',   icon: 'my-documents',       title: 'box-proyectos',   host: 'explorer', group: 'portfolio' },
  { id: 'educacion',   icon: 'certificate',        title: 'box-educacion',   host: 'explorer', group: 'portfolio' },
  { id: 'contacto',    icon: 'email',              title: 'box-contacto',    host: 'explorer', group: 'portfolio' },
  // C:\Alan\Sobre mí, the Explorer's profile view. Hidden: the desktop icon, Start menu and terminal keep
  // opening the "Bienvenido" window (whoami); the Explorer's Secciones and address bar reach this one.
  { id: 'sobremi',     icon: 'user-accounts',      title: 'box-sobremi',     host: 'explorer', hidden: true, aliases: ['perfil', 'profile'], group: 'portfolio' },
  // The Explorer frame: 940px wide so Stack's tree and Properties sit side by side next to the 200px task pane.
  { id: 'explorer',    icon: 'my-documents',       title: 'box-proyectos',   w: 940, h: 640, explorer: true, minW: 640, minH: 440, hidden: true, desktop: false, group: 'portfolio' },
  { id: 'cv',          icon: 'generic-document', title: 'box-cv',          w: 680, h: 600, noAddr: true, aliases: ['resume', 'curriculum'], group: 'portfolio' },
  { id: 'mail',        icon: 'email',    title: 'box-mail',        w: 560, h: 460, noAddr: true, desktop: false, aliases: ['outlook', 'correo'], group: 'tools' },
  { id: 'terminal',    icon: 'command-prompt',    title: 'app-terminal',    w: 720, h: 440, noAddr: true, group: 'tools' },
  { id: 'bugsweeper',  icon: 'minesweeper',     title: 'box-bugsweeper',  w: 330, h: 520, chrome: 'fixed', noAddr: true, group: 'extras' },
  { id: 'music',       icon: 'windows-media-player-10',   title: 'box-music',       w: 780, h: 580, chrome: 'skin', noAddr: true, aliases: ['player', 'winamp'], group: 'extras' },
  { id: 'papelera',    icon: 'recycle-bin-full',     title: 'box-papelera',    w: 660, h: 380, group: 'tools' },
  { id: 'readme',      icon: 'notepad',    title: 'box-readme',      w: 520, h: 440, noAddr: true, aliases: ['notepad', 'txt'], group: 'tools' },
  { id: 'solitaire',   icon: 'solitaire',  title: 'box-solitaire',   w: 740, h: 650, chrome: 'fixed', noAddr: true, aliases: ['cards', 'spider'], group: 'extras' },
  { id: 'doom',        icon: 'doom', title: 'box-doom',        w: 660, h: 500, noAddr: true, aliases: ['dos'], group: 'extras' },
  { id: 'chess',       icon: 'chess', title: 'box-chess',       w: 800, h: 660, noAddr: true, aliases: ['ajedrez', 'titans'], group: 'extras' },
  { id: 'display',    icon: 'display-properties', title: 'box-display',     w: 420, h: 540, chrome: 'dialog', noAddr: true, desktop: false, aliases: ['properties'], group: 'tools' },
];

/** Order used by "Arrange Icons By → Type". */
export const GROUP_ORDER = ['portfolio', 'tools', 'extras'];

export const findApp = (id) => APPS.find((app) => app.id === id);
