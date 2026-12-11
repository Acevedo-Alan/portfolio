/*
 * apps/mail.js — sending a message to Alan, and the stand-alone Outlook Express-style composer
 * window (#win-mail). Contacto's "Mensaje nuevo" form (sections/contacto.js) sends through here too.
 *
 * The site has no backend. sendMessage() POSTs JSON to CONTACT_ENDPOINT when it is set (Formspree,
 * Web3Forms, … any form service that accepts JSON); when it is empty, or the request fails, it hands
 * the message to the visitor's mail program through a prefilled mailto: link instead.
 */

import { $ } from '../core/dom.js';
import * as bus from '../core/bus.js';
import { play } from '../audio/sounds.js';
import { t } from '../i18n/i18n.js';

export const EMAIL = 'acevedo.j.alan@gmail.com';
/** Where messages are POSTed as JSON. Empty: open the visitor's mail program instead. e.g. 'https://formspree.io/f/xxxxxxxx' */
export const CONTACT_ENDPOINT = '';

/** The message as plain text, with who wrote it on top (for mailto: and for copying). */
export function messageText({ name = '', replyTo = '', message = '' }) {
  const who = [name.trim(), replyTo.trim() ? `<${replyTo.trim()}>` : ''].filter(Boolean).join(' ');
  return who ? `${message}\n\n— ${who}` : message;
}

/** Opens the visitor's mail program with the message ready to send. */
export function openMailto({ subject = '', ...rest }) {
  const link = document.createElement('a');                 // a click on a mailto: link hands off to the mail client
  link.href = `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText(rest))}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Sends { name, replyTo, subject, message }. Resolves to 'sent' (the form service took it) or
 * 'handoff' (the mail program was opened: no endpoint, or the request failed).
 */
export async function sendMessage(fields) {
  if (CONTACT_ENDPOINT) {
    try {
      const res = await fetch(CONTACT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name: fields.name, email: fields.replyTo, subject: fields.subject, message: fields.message }),
      });
      if (res.ok) return 'sent';
    } catch { /* network down or blocked: fall back to the mail program */ }
  }
  openMailto(fields);
  return 'handoff';
}

/** The stand-alone composer window. */
export function mount() {
  const form = $('#ml-form');
  const from = $('#ml-from');
  const subject = $('#ml-subject');
  const body = $('#ml-body');
  const status = $('#ml-status-text');
  let msg = 'ml-ready';

  const say = (key) => { status.textContent = t(key); msg = key; };
  say(msg);
  bus.on('lang:changed', () => say(msg));

  async function send() {
    if (!subject.value.trim() || !body.value.trim()) {
      say('ml-need');
      play('exclamation');
      (subject.value.trim() ? body : subject).focus();
      return;
    }
    say('ml-sending');
    form.setAttribute('aria-busy', 'true');
    const result = await sendMessage({ replyTo: from.value, subject: subject.value, message: body.value });
    form.removeAttribute('aria-busy');
    if (result === 'sent') {
      subject.value = body.value = '';
      say('ml-sent');
      play('ding');
    } else {
      say('ml-handoff');
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); send(); });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
  });
}
