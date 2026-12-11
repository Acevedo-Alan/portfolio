/*
 * apps/doom/ui.js — shareware Doom in a window, run by js-dos (DOSBox compiled to WebAssembly).
 *
 * The game lives in an iframe (doom/frame.html), not in this page: js-dos grabs every key on the
 * window it runs in, which would break Esc, typing in other windows and the desktop shortcuts. In
 * its own frame it only hears keys while it has focus, and Esc reaches Doom's menu.
 *
 * Nothing heavy loads until the visitor presses "Start" (this module is lazy too, see main.js).
 * The bundle is doom/doom.jsdos (see doom/README.md); if it isn't there the window says so.
 * Closing the window, Log Off or Turn Off removes the frame, which stops the game and frees its memory.
 * The tray's volume drives the game's volume, and "Full screen" puts the game on the whole screen.
 *
 *   Toolbar     Restart (a new js-dos instance) and Mute on the left, Full screen on the right; all
 *               three wait for the game to be running.
 *   Launcher    a DOS shareware-style screen: the title, Start (or Enter), the keys as keycaps. While
 *               DOSBox and the WAD load it stays up with the loading state; it lifts when the emulator
 *               reports it is running ('doom-running' from frame.html), or after LIFT_MS in any case.
 *   Status bar  what the game is doing | DOSBox · WebAssembly.
 */

import { $, $$ } from '../../core/dom.js';
import * as bus from '../../core/bus.js';
import * as windows from '../../shell/windowManager.js';
import { effective } from '../../audio/volume.js';
import { t, translate } from '../../i18n/i18n.js';

const BUNDLE = 'doom/doom.jsdos';
const FRAME = 'doom/frame.html';
const LIFT_MS = 20000;            // if the emulator never says it's running, show the frame anyway

/**
 * True only if the bundle is really there: some servers answer 200 with the home page for any
 * missing file, so check the first bytes are a zip ("PK") instead of trusting the status.
 */
async function bundleExists() {
  try {
    const response = await fetch(BUNDLE, { headers: { Range: 'bytes=0-3' }, cache: 'no-store' });
    if (!response.ok) return false;
    const head = new Uint8Array(await response.arrayBuffer());
    return head[0] === 0x50 && head[1] === 0x4B;
  } catch (e) {
    return false;                                           // offline or file://
  }
}

const tool = (id, icon, key) => `<button type="button" class="xc-tb" id="${id}" data-i18n-label="${key}" disabled><img src="imgs/xp-icons/${icon}.png" alt="" draggable="false"><span data-i18n="${key}"></span></button>`;
const keycaps = (keys) => keys.map((k) => `<kbd>${k}</kbd>`).join('');

export function mount() {
  const root = $('#win-doom .doom-body');
  const win = $('#win-doom');
  const touch = matchMedia('(pointer: coarse)').matches;
  let frame = null;         // the iframe while the game is loading or running
  let starting = false;
  let running = false;
  let muted = false;
  let liftTimer = 0;
  let state = 'doom-st-ready';

  root.innerHTML = `
    <div class="xc-toolbar doom-toolbar" role="toolbar" data-i18n-label="doom-toolbar">
      ${tool('doom-restart', 'restart', 'doom-restart')}
      ${tool('doom-mute', 'volume', 'doom-mute')}
      <span class="doom-spacer"></span>
      ${tool('doom-full', '16/display-properties', 'doom-full')}
    </div>
    <div class="doom-stage">
      <div class="doom-screen" id="doom-screen" hidden></div>
      <div class="doom-start" id="doom-start">
        <div class="doom-panel">
          <p class="doom-title" aria-label="DOOM">DOOM</p>
          <p class="doom-sub">DOOM.EXE — Shareware (js-dos / DOSBox)</p>
          <button type="button" class="doom-go" id="doom-go"><span data-i18n="doom-start"></span><kbd>Enter</kbd></button>
          <p class="doom-note" id="doom-note" role="status"></p>
          ${touch ? '<p class="doom-touch" data-i18n="doom-keys-touch"></p>' : `
          <dl class="doom-keys">
            <div><dt>${keycaps(['↑', '↓', '←', '→'])}</dt><dd data-i18n="doom-k-move"></dd></div>
            <div><dt>${keycaps(['Ctrl'])}</dt><dd data-i18n="doom-k-fire"></dd></div>
            <div><dt>${keycaps(['Espacio'])}</dt><dd data-i18n="doom-k-use"></dd></div>
            <div><dt>${keycaps(['Shift'])}</dt><dd data-i18n="doom-k-run"></dd></div>
            <div><dt>${keycaps(['Esc'])}</dt><dd data-i18n="doom-k-menu"></dd></div>
          </dl>
          <p class="doom-hint" data-i18n="doom-k-click"></p>`}
        </div>
      </div>
    </div>
    <div class="ex-status doom-status">
      <span class="doom-st-left" id="doom-st" role="status"></span>
      <span class="doom-st-right">DOSBox · WebAssembly</span>
    </div>`;
  translate(root);

  const screen = $('#doom-screen', root);
  const startPanel = $('#doom-start', root);
  const note = $('#doom-note', root);
  const go = $('#doom-go', root);
  const restartBtn = $('#doom-restart', root);
  const muteBtn = $('#doom-mute', root);
  const fullBtn = $('#doom-full', root);
  const statusEl = $('#doom-st', root);
  const spaceCap = $$('.doom-keys kbd', root).find((k) => k.textContent === 'Espacio');

  const say = (key) => { note.textContent = key ? t(key) : ''; };
  function paint() {
    statusEl.textContent = t(running && muted ? 'doom-st-muted' : state);
    if (spaceCap) spaceCap.textContent = t('doom-k-space');
    const muteKey = muted ? 'doom-unmute' : 'doom-mute';
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.title = t(muteKey);
    muteBtn.setAttribute('aria-label', t(muteKey));
    $('span', muteBtn).textContent = t(muteKey);
    $('img', muteBtn).src = `imgs/xp-icons/${muted ? 'mute' : 'volume'}.png`;
  }
  const setState = (key) => { state = key; paint(); };
  const enableTools = (on) => { [restartBtn, muteBtn, fullBtn].forEach((b) => { b.disabled = !on; }); };

  const sendVolume = () => frame && frame.contentWindow && frame.contentWindow.postMessage({ type: 'doom-volume', value: muted ? 0 : effective() }, location.origin);

  function showStart(messageKey = '') {
    clearTimeout(liftTimer);
    startPanel.hidden = false;
    startPanel.classList.remove('loading');
    screen.hidden = true;
    go.disabled = false;
    running = false;
    enableTools(false);
    say(messageKey);
    setState('doom-st-ready');
  }

  function stop() {
    if (frame) { frame.remove(); frame = null; }      // removing the frame ends the game
    if (document.fullscreenElement === screen) document.exitFullscreen().catch(() => {});
    showStart();
  }

  /** The emulator is up (or took too long to say so): lift the launcher and hand it the keyboard. */
  function lift() {
    clearTimeout(liftTimer);
    if (!frame || running) return;
    running = true;
    startPanel.hidden = true;
    startPanel.classList.remove('loading');
    enableTools(true);
    setState('doom-st-running');
    frame.focus();
  }

  async function start() {
    if (starting || frame) return;
    starting = true;
    go.disabled = true;
    startPanel.classList.add('loading');
    say('doom-loading');
    setState('doom-st-loading');
    try {
      if (!(await bundleExists())) {
        console.warn(`Doom: ${BUNDLE} was not found. See doom/README.md.`);
        showStart('doom-missing');
        return;
      }
      frame = document.createElement('iframe');
      frame.className = 'doom-frame';
      frame.src = FRAME;
      frame.title = 'Doom';
      frame.allow = 'autoplay; fullscreen; keyboard-map';
      frame.addEventListener('load', sendVolume);
      screen.replaceChildren(frame);
      screen.hidden = false;                     // laid out under the launcher, so js-dos sizes itself to the real screen
      liftTimer = setTimeout(lift, LIFT_MS);
    } catch (e) {
      console.error('Doom could not start', e);
      stop();
      say('doom-error');
    } finally {
      starting = false;
    }
  }

  function restart() {
    if (!frame) return;
    stop();
    start();
  }

  function toggleMute() {
    muted = !muted;
    sendVolume();
    paint();
    frame?.focus();
  }

  // Full screen: the stage that holds the game goes full screen, so the picture scales to the monitor.
  function fullScreen() {
    if (!frame) return;
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
    (screen.requestFullscreen ? screen.requestFullscreen() : Promise.reject()).then(() => frame && frame.focus()).catch(() => say('doom-nofull'));
  }

  go.addEventListener('click', start);
  restartBtn.addEventListener('click', restart);
  muteBtn.addEventListener('click', toggleMute);
  fullBtn.addEventListener('click', fullScreen);
  // Enter starts the game while the launcher is up (a focused button already handles its own Enter).
  win.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || startPanel.hidden || frame || e.target.closest('button, input, textarea')) return;
    e.preventDefault();
    start();
  });
  document.addEventListener('fullscreenchange', () => { if (frame) frame.focus(); });
  window.addEventListener('message', (e) => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== location.origin || !e.data) return;
    if (e.data.type === 'doom-error') {
      console.warn('Doom frame error:', e.data.detail);
      stop();
      say('doom-error');
      if (e.data.detail) note.textContent += ` (${e.data.detail})`;     // shown so a failure on a phone can be diagnosed
    }
    if (e.data.type === 'doom-ready') sendVolume();
    if (e.data.type === 'doom-running') { sendVolume(); lift(); }
  });

  // Clicks inside the frame never reach this page, so bring the window forward when the frame takes focus.
  window.addEventListener('blur', () => {
    if (frame && document.activeElement === frame) windows.focus('doom');
  });

  bus.on('volume:changed', sendVolume);
  bus.on('lang:changed', paint);
  bus.on('window:closed', ({ id }) => { if (id === 'doom') stop(); });
  bus.on('power:down', stop);
  paint();
}
