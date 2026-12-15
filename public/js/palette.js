/**
 * The command palette — Ctrl+K.
 *
 * One box that reaches everything: a customer by passport number, a file by
 * reference, an invoice by number, any screen by name, and the handful of
 * actions people start twenty times a day. It exists because the alternative is
 * four clicks through a menu for something the person could already name.
 *
 * Results come from the same search endpoint the top bar uses, so a staff
 * member sees exactly what they are allowed to see and nothing is widened here.
 * Typing stays responsive because records are fetched on a short debounce while
 * navigation and actions — which need no server — match instantly.
 */
import { el, clear, badge } from './ui.js';
import { api } from './api.js';
import { store, can, isPartnerLogin } from './store.js';
import { navigate } from './router.js';

/** Screens, in the order the sidebar shows them. */
const PLACES = [
  ['Dashboard', '#/dashboard', '▦'],
  ['Leads', '#/leads', '◈'],
  ['Follow-up', '#/followups', '↻'],
  ['Meetings', '#/meetings', '▤'],
  ['Customers', '#/customers', '☺'],
  ['Files / Cases', '#/files', '🗂'],
  ['Pipeline board', '#/files?view=board', '▥'],
  ['B2B Partners', '#/partners', '⇄'],
  ['Documents', '#/documents', '📎'],
  ['Invoices', '#/invoices', '🧾'],
  ['Payments', '#/payments', '৳'],
  ['Reports', '#/reports', '📊'],
  ['Staff Performance', '#/staff', '★', ['admin', 'manager']],
  ['Notifications', '#/notifications', '🔔'],
  ['Settings', '#/settings', '⚙', ['admin']],
];

/** Things people start from a standing position rather than from a record. */
const ACTIONS = [
  ['Add a lead', '#/leads?new=1', '＋', 'leads'],
  ['Add a customer', '#/customers?new=1', '＋', 'customers'],
  ['Scan a passport', '#/customers?scan=1', '📷', 'customers'],
  ['Open a new file', '#/files?new=1', '＋', 'files'],
  ['Create an invoice', '#/invoices?new=1', '＋', 'invoices'],
  ['Add a B2B partner', '#/partners?new=1', '＋', 'partners'],
  ['Record a payment', '#/invoices?due=1', '৳', 'payments'],
  ['Overdue follow-ups', '#/followups?due=overdue', '!', null],
  ['Unpaid invoices', '#/invoices?due=1', '!', null],
  ['Interviews coming up', '#/files?status=Interview Called', '!', null],
  ['My work today', '#/dashboard?scope=mine', '☰', null],
];

const RECENT_KEY = 'dreamfly.palette.recent';
const MAX_RECENT = 6;

function readRecent() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').slice(0, MAX_RECENT); }
  catch { return []; }
}

function rememberRecent(entry) {
  try {
    const kept = readRecent().filter((r) => r.link !== entry.link);
    kept.unshift(entry);
    localStorage.setItem(RECENT_KEY, JSON.stringify(kept.slice(0, MAX_RECENT)));
  } catch { /* a private window is not a reason to break the palette */ }
}

/** Subsequence match, so "inv rep" finds "Invoice report". */
function fuzzy(needle, haystack) {
  const n = needle.toLowerCase();
  const h = haystack.toLowerCase();
  if (!n) return 0;
  if (h.startsWith(n)) return 3;
  if (h.includes(n)) return 2;
  let i = 0;
  for (const ch of h) if (ch === n[i]) i += 1;
  return i === n.length ? 1 : 0;
}

let open = false;
let host = null;

export function closePalette() {
  if (!open) return;
  open = false;
  host?.remove();
  host = null;
  document.body.style.removeProperty('overflow');
}

export function openPalette(initial = '') {
  if (open) return;
  open = true;

  const input = el('input', {
    class: 'palette__input', type: 'text', value: initial, autocomplete: 'off',
    spellcheck: 'false', placeholder: 'Search a name, passport, file or invoice — or type what you want to do',
    'aria-label': 'Command palette',
  });
  const list = el('div', { class: 'palette__list', role: 'listbox' });
  const hint = el('div', { class: 'palette__hint' }, [
    el('span', {}, [el('kbd', { text: '↑↓' }), ' move']),
    el('span', {}, [el('kbd', { text: '↵' }), ' open']),
    el('span', {}, [el('kbd', { text: 'esc' }), ' close']),
  ]);

  const panel = el('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Command palette' }, [
    el('div', { class: 'palette__head' }, [el('span', { class: 'palette__icon', text: '⌕' }), input]),
    list, hint,
  ]);
  host = el('div', { class: 'palette-backdrop', onClick: (e) => { if (e.target === host) closePalette(); } }, panel);
  document.body.append(host);
  document.body.style.overflow = 'hidden';
  input.focus();
  input.select();

  let rows = [];
  let active = 0;
  let seq = 0;
  let timer = null;

  const run = (row) => {
    if (!row) return;
    if (row.remember) rememberRecent({ link: row.link, title: row.title, type: row.type });
    closePalette();
    navigate(row.link.replace(/^#/, ''));
  };

  function paint() {
    clear(list);
    if (!rows.length) {
      list.append(el('div', { class: 'palette__empty', text: 'Nothing matches that' }));
      return;
    }
    let group = null;
    rows.forEach((row, i) => {
      if (row.group !== group) {
        group = row.group;
        list.append(el('div', { class: 'palette__group', text: group }));
      }
      list.append(el('button', {
        class: `palette__row${i === active ? ' is-active' : ''}`,
        type: 'button', role: 'option', 'aria-selected': i === active ? 'true' : 'false',
        onMouseEnter: () => { active = i; paint(); },
        onClick: () => run(row),
      }, [
        el('span', { class: 'palette__rowicon', text: row.icon || '·' }),
        el('span', { class: 'palette__rowtext' }, [
          el('span', { class: 'palette__rowtitle', text: row.title }),
          row.subtitle ? el('span', { class: 'palette__rowsub', text: row.subtitle }) : null,
        ]),
        row.type ? badge(row.type) : null,
      ]));
    });
    list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }

  /** Everything that needs no server: screens, actions, recent records. */
  function localRows(term) {
    const out = [];
    if (!term) {
      for (const r of readRecent()) {
        out.push({ group: 'Recent', title: r.title, type: r.type, link: r.link, icon: '↩', remember: true });
      }
    }
    for (const [title, link, icon, roles] of ACTIONS) {
      if (roles && !can(roles)) continue;
      const score = term ? fuzzy(term, title) : 1;
      if (score) out.push({ group: 'Do', title, link, icon, score });
    }
    for (const [title, link, icon, roles] of PLACES) {
      if (roles && !roles.includes(store.user?.role)) continue;
      const score = term ? fuzzy(term, title) : 1;
      if (score) out.push({ group: 'Go to', title, link, icon, score });
    }
    if (term) out.sort((a, b) => (b.score || 0) - (a.score || 0));
    return out;
  }

  async function refresh() {
    const term = input.value.trim();
    rows = localRows(term);
    active = 0;
    paint();

    if (term.length < 2 || isPartnerLogin()) return;
    const mine = ++seq;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const res = await api.get(`/api/dashboard/search?q=${encodeURIComponent(term)}`);
        if (mine !== seq || !open) return;          // a newer keystroke already won
        const found = res.data.map((r) => ({
          group: 'Records', title: r.title, subtitle: r.subtitle, type: r.type,
          link: r.link, icon: '→', remember: true,
        }));
        // Records first once there are any: that is what the person is usually after.
        rows = [...found, ...localRows(term)];
        active = 0;
        paint();
      } catch { /* a failed lookup still leaves the local rows usable */ }
    }, 180);
  }

  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, rows.length - 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(rows[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
  });

  refresh();
}

/**
 * Ctrl+K anywhere, except while somebody is typing into a form — a slash or a
 * stray shortcut should never swallow what they were writing.
 */
export function installPalette() {
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)
      || e.target?.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      open ? closePalette() : openPalette();
      return;
    }
    // A bare "/" is the other convention people reach for.
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      openPalette();
    }
  });
}
