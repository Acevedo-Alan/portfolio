/*
 * sections/contacto.js — Contacto, a view of the Explorer window (shell/explorerWindow.js):
 *
 *   Mensaje nuevo   an Outlook Express-style form (Name, Your email, Subject, message; To is fixed), with
 *                   one Send button at the bottom right and a Clear button next to it.
 *                   Send validates, then goes through apps/mail.js: POST to CONTACT_ENDPOINT, or the
 *                   visitor's mail program (mailto:) when there is none or it fails. In that case a small
 *                   Win32 message box confirms, with a button to copy the message.
 *   Información     email, GitHub, LinkedIn: a link each and a Copy button ("Copiado" for a moment, and
 *                   the status bar names what was copied).
 *   Disponibilidad  static cells (index.html).
 *
 *   Frame  Detalles: who. Status: what the form is doing (ready / sending / sent / copied) |
 *          the usual reply time. Address: C:\Alan\Contacto.
 */

import { $, $$, escapeHTML } from '../core/dom.js';
import * as bus from '../core/bus.js';
import { play } from '../audio/sounds.js';
import { t } from '../i18n/i18n.js';
import { sendMessage, messageText } from '../apps/mail.js';

const COPIED_MS = 1600;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Copies text; true when it worked. */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* nothing else to try */ }
  area.remove();
  return ok;
}

export function render(root, ctx) {
  const form = $('#ct-form', root);
  const fields = { name: $('#ct-from', root), replyTo: $('#ct-reply', root), subject: $('#ct-subject', root), message: $('#ct-text', root) };
  const sendButton = $('.ct-send', form);
  const hint = $('#ct-hint', root);
  const dialog = $('#ct-dlg', root);
  let state = 'ct-st-ready';
  let hintKey = '';
  let lastSent = null;            // the message handed to the mail program, for "Copy message"

  function paint() {
    ctx.setDetails(`<b>Alan Acevedo</b><span>${escapeHTML(t('ct-d-role'))}</span><span>${escapeHTML(t('ct-d-hint'))}</span>`);
    ctx.setStatus(t(state), t('ct-reply-time'));
    ctx.setPath([]);
    hint.textContent = hintKey ? t(hintKey) : '';
  }
  const say = (key) => { state = key; paint(); };

  // ---------- Copy buttons ----------

  $$('.ct-copy', root).forEach((button) => button.addEventListener('click', async () => {
    if (!(await copyText(button.dataset.copy))) return;
    play('menu');
    say(`ct-st-copied-${button.closest('.ct-item')?.dataset.kind || 'email'}`);
    button.textContent = t('ct-copied-btn');
    clearTimeout(button.timer);
    button.timer = setTimeout(() => { button.textContent = t('ct-copy'); }, COPIED_MS);
  }));

  // ---------- The form ----------

  const values = () => Object.fromEntries(Object.entries(fields).map(([k, el]) => [k, el.value.trim()]));

  /** Marks what is missing or wrong; returns the first bad field, or null. */
  function validate() {
    const v = values();
    let first = null;
    Object.entries(fields).forEach(([k, el]) => {
      const bad = !v[k] || (k === 'replyTo' && !EMAIL_RE.test(v[k]));
      el.toggleAttribute('aria-invalid', bad);
      if (bad && !first) first = el;
    });
    const marked = $$('[aria-invalid]', form).length;
    hintKey = !first ? '' : marked === 1 && first === fields.replyTo && v.replyTo ? 'ct-st-bad-email' : 'ct-st-invalid';
    return first;
  }

  function busy(on) {
    form.toggleAttribute('aria-busy', on);
    sendButton.disabled = on;
    sendButton.textContent = t(on ? 'ct-send-busy' : 'ml-send');
  }

  function openDialog() {
    $('[data-dlg="copy"]', dialog).textContent = t('ct-dlg-copy');
    dialog.hidden = false;
    $('.principal-d', dialog).focus();
    play('ding');
  }
  function closeDialog() {
    dialog.hidden = true;
    $('.ct-send', form).focus();
  }

  async function send() {
    if (form.hasAttribute('aria-busy')) return;
    const bad = validate();
    if (bad) {
      say(hintKey);
      play('exclamation');
      bad.focus();
      return;
    }
    const v = values();
    busy(true);
    say('ct-st-sending');
    const result = await sendMessage(v);
    busy(false);
    if (result === 'sent') {
      [fields.subject, fields.message].forEach((el) => { el.value = ''; });
      say('ct-st-sent');
      play('ding');
    } else {
      lastSent = `${t('ml-subject')} ${v.subject}\n\n${messageText(v)}`;
      say('ct-st-handoff');
      openDialog();
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); send(); });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
    if (e.key === 'Escape' && !dialog.hidden) { e.preventDefault(); e.stopPropagation(); closeDialog(); }
  });
  // Typing clears that field's mark; the status goes back to "ready".
  Object.values(fields).forEach((el) => el.addEventListener('input', () => {
    if (el.hasAttribute('aria-invalid')) { el.removeAttribute('aria-invalid'); if (!$('[aria-invalid]', form)) hintKey = ''; }
    if (state !== 'ct-st-ready') say('ct-st-ready'); else paint();
  }));

  // Clear: empties what the visitor typed (To stays), drops the marks and starts again at Name.
  $('.ct-clear', form).addEventListener('click', () => {
    if (form.hasAttribute('aria-busy')) return;
    Object.values(fields).forEach((el) => { el.value = ''; el.removeAttribute('aria-invalid'); });
    hintKey = '';
    say('ct-st-cleared');
    fields.name.focus();
  });

  dialog.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-dlg]')?.dataset.dlg;
    if (act === 'ok') closeDialog();
    else if (act === 'copy' && lastSent && (await copyText(lastSent))) {
      play('menu');
      e.target.closest('button').textContent = t('ct-dlg-copied');
    }
  });

  bus.on('lang:changed', () => { sendButton.textContent = t(form.hasAttribute('aria-busy') ? 'ct-send-busy' : 'ml-send'); paint(); });
  paint();

  return { reset: () => say('ct-st-ready') };
}
