/**
 * WhatsApp handoff.
 *
 * Most client contact in this office happens on WhatsApp, so the CRM's job is
 * to open the right chat with the right message already typed, in Bangla, and
 * then get out of the way. Nothing is sent automatically: the staff member
 * still reads the message and presses send, which is both what WhatsApp's
 * terms require and what keeps a human in the loop before a client hears from
 * us.
 */
import { store } from './store.js';
import { toast, toastError, modal, closeModal, el } from './ui.js';

/**
 * Turns however a phone number was typed into the digits WhatsApp expects.
 *
 * Numbers in this database are entered by hand, so they arrive as
 * "01711-223344", "+880 1711 223344", "8801711223344" or "01711223344". Only
 * the shapes that are unmistakably a Bangladeshi mobile get the 880 country
 * code added; anything else is passed through untouched, because a visa
 * agency also has Indian, Nepali and Gulf clients whose numbers must not be
 * mangled into Bangladeshi ones.
 *
 * @returns {string|null} digits only, or null if there is nothing usable.
 */
export function normalisePhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  digits = digits.replace(/\D/g, '');
  if (!digits) return null;

  // 01XXXXXXXXX — the way a Bangladeshi number is written at home.
  if (/^01[3-9]\d{8}$/.test(digits)) return `880${digits.slice(1)}`;
  // 1XXXXXXXXXX — the same number with the trunk zero already dropped.
  if (/^1[3-9]\d{8}$/.test(digits)) return `880${digits}`;
  // Already international, Bangladeshi or not.
  if (digits.length >= 8 && digits.length <= 15) return digits;
  return null;
}

/** True when a number can be dialled on WhatsApp at all. */
export const canWhatsApp = (raw) => Boolean(normalisePhone(raw));

/**
 * Fills {placeholders} from a template.
 *
 * A placeholder with no value is dropped rather than left as literal braces,
 * and a line left empty by that is removed, so a client never receives
 * "আপনার ফাইল {reference}" or a stray blank gap.
 */
export function fillTemplate(template, values = {}) {
  if (!template) return '';
  const text = String(template).replace(/\{(\w+)\}/g, (match, key) => {
    const value = values[key];
    if (value === undefined || value === null || value === '') return '';
    return String(value);
  });
  return text
    .split('\n')
    .filter((line, i, lines) => !(line.trim() === '' && lines[i - 1]?.trim() === ''))
    .join('\n')
    .trim();
}

/** The company name as the client should see it, for {company}. */
const companyName = () => store.settings?.company_name || 'DreamFly Consultancy';

/** A client-facing tracking URL for {link}. */
export function trackingLink(referenceNo) {
  if (!referenceNo) return '';
  return `${window.location.origin}/track.html?ref=${encodeURIComponent(referenceNo)}`;
}

/**
 * Builds the message for one of the saved templates.
 *
 * @param {'status'|'payment'|'documents'|'welcome'} kind
 */
export function messageFor(kind, values = {}) {
  const template = store.settings?.[`wa_${kind}_template`];
  return fillTemplate(template, { company: companyName(), ...values });
}

/** The wa.me URL for a number and a message. */
export function waLink(phone, text) {
  const number = normalisePhone(phone);
  if (!number) return null;
  const url = new URL(`https://wa.me/${number}`);
  if (text) url.searchParams.set('text', text);
  return url.toString();
}

/**
 * Opens WhatsApp for this number with the message ready to send.
 *
 * Returns false when the number is unusable, so a caller can say so rather
 * than opening an empty tab.
 */
export function openWhatsApp(phone, text) {
  const url = waLink(phone, text);
  if (!url) { toastError(new Error('That phone number is not one WhatsApp can open')); return false; }
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}

/** Puts the message on the clipboard, for a desktop without WhatsApp installed. */
export async function copyMessage(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Message copied — paste it into WhatsApp');
  } catch {
    toastError(new Error('Could not copy. Select the text and copy it by hand.'));
  }
}

/**
 * The green WhatsApp button used across the record screens.
 *
 * It previews the message before opening WhatsApp, because the staff member
 * should see what the client will read — and because the preview is the only
 * place to notice that a template still says the wrong thing.
 */
export function previewAndSend(phone, text, { title = 'Send on WhatsApp' } = {}) {
  const box = el('textarea', { rows: 10, class: 'wa-preview', spellcheck: 'false' });
  box.value = text;
  const number = normalisePhone(phone);
  modal({
    title,
    body: el('div', { class: 'stack' }, [
      el('p', { class: 'small muted mt-0',
        text: `To ${phone}${number && number !== String(phone).replace(/\D/g, '') ? ` (dialled as +${number})` : ''}. `
          + 'Edit it if you like — nothing is sent until you press send inside WhatsApp.' }),
      box,
    ]),
    footer: [
      el('button', { class: 'btn', text: 'Copy text', onClick: () => copyMessage(box.value) }),
      el('button', {
        class: 'btn btn--wa', text: 'Open WhatsApp',
        onClick: () => { if (openWhatsApp(phone, box.value)) closeModal(); },
      }),
    ],
  });
}

export function waButton({ phone, kind, values, label = 'WhatsApp', small = true, preview = true, onPreview }) {
  const disabled = !canWhatsApp(phone);
  const button = document.createElement('button');
  button.className = `btn ${small ? 'btn--sm ' : ''}btn--wa`;
  button.type = 'button';
  button.textContent = label;
  if (disabled) {
    button.disabled = true;
    button.title = phone ? `WhatsApp cannot open "${phone}"` : 'No phone number on this record';
    return button;
  }
  button.title = `Open WhatsApp for ${phone}`;
  button.addEventListener('click', () => {
    const text = messageFor(kind, typeof values === 'function' ? values() : values);
    if (onPreview) onPreview(text, phone);
    else if (preview) previewAndSend(phone, text);
    else openWhatsApp(phone, text);
  });
  return button;
}
