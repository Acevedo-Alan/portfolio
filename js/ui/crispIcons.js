/*
 * ui/crispIcons.js — native 16x16 artwork for XP icons shown at 16px.
 *
 * The icons in imgs/xp-icons are 96px and look soft when the browser shrinks them to 16px (task
 * pane, toolbar, Stack tree, buttons...). Windows XP shipped a separate, hand-pixeled 16x16 drawing
 * of each icon; imgs/xp-icons/16/<id>.png holds that original for the icons listed in CRISP.
 *
 * On a standard screen (device pixel ratio below 1.5) any <img src=".../imgs/xp-icons/<id>.png">
 * whose CSS width is 16px is pointed at imgs/xp-icons/16/<id>.png. On a high-density screen (zoom,
 * Retina, 150%+ scaling) the large source looks better, so it is put back. (A srcset would be the
 * obvious tool, but Chromium keeps using the 96px file it already downloaded for the src.)
 * Larger icons (desktop, Start menu, dialogs) are untouched. A MutationObserver covers icons added
 * or changed later (task panes, the Stack properties icon, the volume and folder icons).
 */

/** Icons with a native 16x16 version in imgs/xp-icons/16/. */
const CRISP = new Set([
  'audio-cd', 'briefcase', 'command-prompt', 'display-properties', 'email', 'folder-opened', 'generic-document',
  'help-and-support', 'information', 'internet-explorer-6', 'logout', 'minesweeper', 'mobile-device', 'mute',
  'notepad', 'power', 'recycle-bin-full', 'run', 'solitaire', 'star', 'user-accounts',
]);

const BIG = /xp-icons\/([a-z0-9-]+)\.png$/;           // .../imgs/xp-icons/<id>.png
const SMALL = /xp-icons\/16\/([a-z0-9-]+)\.png$/;     // .../imgs/xp-icons/16/<id>.png
const standardScreen = () => window.devicePixelRatio < 1.5;

function update(img) {
  const src = img.getAttribute('src') || '';
  const small = src.match(SMALL), big = !small && src.match(BIG);
  const id = (small || big)?.[1];
  if (!id || !CRISP.has(id)) return;
  const want16 = standardScreen() && getComputedStyle(img).width === '16px';
  if (want16 && big) img.setAttribute('src', src.replace(BIG, 'xp-icons/16/$1.png'));
  else if (!want16 && small) img.setAttribute('src', src.replace(SMALL, 'xp-icons/$1.png'));
}

const scan = (root) => {
  if (root.tagName === 'IMG') update(root);
  root.querySelectorAll?.('img[src*="xp-icons/"]').forEach(update);
};

/** Re-checks every icon when the pixel density changes (browser zoom, another monitor). */
function watchDensity() {
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => { scan(document.body); watchDensity(); }, { once: true });
}

export function init() {
  scan(document.body);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') update(r.target);
      else r.addedNodes.forEach((node) => { if (node.nodeType === 1) scan(node); });
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
  watchDensity();
}
