/**
 * Installing the CRM as an app, and noticing when a new version is deployed.
 *
 * On a phone this is what turns the site into something with its own icon that
 * opens without a browser bar — the difference between staff using it in the
 * field and not. On a desktop it is harmless and mostly invisible.
 */
import { toast, el } from './ui.js';

let deferredPrompt = null;

export function installPwa() {
  if (!('serviceWorker' in navigator)) return;

  // Registration waits for load so it never competes with the first paint.
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

      // A new version is ready once a worker is installed with one already in
      // control. Say so rather than swapping it under someone mid-form.
      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBar(reg);
          }
        });
      });

      // Check once an hour, so a deployed fix reaches a tab left open all day.
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    } catch {
      // An install failure must never stop the CRM working as a plain website.
    }
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    window.dispatchEvent(new CustomEvent('dreamfly:installable'));
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    toast('DreamFly is installed — open it from your home screen');
  });
}

/** True when this browser has offered us an install prompt to show. */
export const canInstall = () => Boolean(deferredPrompt);

/** Shows the browser's own install prompt. */
export async function promptInstall() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  return outcome === 'accepted';
}

function showUpdateBar(reg) {
  if (document.querySelector('.updatebar')) return;
  const bar = el('div', { class: 'updatebar' }, [
    el('span', { text: 'A new version of DreamFly CRM is ready.' }),
    el('button', {
      class: 'btn btn--sm btn--primary', text: 'Reload now',
      onClick: () => {
        // The waiting worker takes over, then the reload picks up the new code.
        reg.waiting?.postMessage('skip-waiting');
        navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
        setTimeout(() => window.location.reload(), 1200);
      },
    }),
    el('button', {
      class: 'btn btn--sm btn--ghost', text: 'Later',
      onClick: () => bar.remove(),
    }),
  ]);
  document.body.append(bar);
}
