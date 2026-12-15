import {
  el, card, table, badge, tabs, toast, toastError, formModal, confirmDialog,
  clear, spinner, formValues, field,
} from '../ui.js';
import { api } from '../api.js';
import { store, loadReferenceData, can } from '../store.js';
import { pageHead, partnerOptions, trackingUrl } from './common.js';
import { qrSvg } from '../qr.js';
import { parseHash, navigate } from '../router.js';
import { fillTemplate } from '../whatsapp.js';
import { canInstall, promptInstall } from '../pwa.js';

const TABS = [
  ['company', 'Company details'],
  ['invoice', 'Invoice template'],
  ['tracking', 'Tracking link & QR'],
  ['whatsapp', 'WhatsApp messages'],
  ['lists', 'Countries, services & lists'],
  ['users', 'Users & roles'],
  ['notifications', 'Notification settings'],
];

export default function settingsView() {
  const active = parseHash().query.tab || 'company';
  const host = el('div');

  const render = async () => {
    clear(host).append(spinner());
    const builders = {
      company: companyPanel, invoice: invoicePanel, tracking: trackingPanel,
      whatsapp: whatsappPanel,
      lists: listsPanel, users: usersPanel, notifications: notificationsPanel,
    };
    const node = await builders[active]();
    clear(host).append(node);
  };
  render();

  return el('div', { class: 'stack' }, [
    pageHead('Settings', 'Company profile, dropdown lists, users and notification rules'),
    tabs(TABS, active, (key) => navigate(`/settings?tab=${key}`)),
    host,
  ]);
}

function settingsForm(fields, { title, description, extra, onSaved }) {
  const form = el('form', { class: 'stack' }, [
    description ? el('p', { class: 'muted mt-0', text: description }) : null,
    el('div', { class: 'form-grid' }, fields.map(field)),
    extra || null,
  ]);
  const save = el('button', { class: 'btn btn--primary', type: 'submit', text: 'Save settings' });
  form.append(el('div', {}, save));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    save.disabled = true; save.textContent = 'Saving…';
    try {
      const res = await api.put('/api/settings', formValues(form));
      store.settings = res.data;
      toast('Settings saved');
      if (onSaved) onSaved();
    } catch (err) { toastError(err); } finally {
      save.disabled = false; save.textContent = 'Save settings';
    }
  });
  return card(title, form);
}

async function companyPanel() {
  const s = store.settings;
  return settingsForm([
    { name: 'company_name', label: 'Company name', value: s.company_name, required: true },
    { name: 'company_tagline', label: 'Tagline', value: s.company_tagline },
    { name: 'company_phone', label: 'Phone number 1', value: s.company_phone },
    { name: 'company_phone_alt', label: 'Phone number 2', value: s.company_phone_alt },
    { name: 'company_phone_alt2', label: 'Phone number 3', value: s.company_phone_alt2 },
    { name: 'company_email', label: 'Email address', type: 'email', value: s.company_email },
    { name: 'company_website', label: 'Website', value: s.company_website },
    { name: 'company_address', label: 'Office address', type: 'textarea', span: true, value: s.company_address },
    { name: 'company_logo_url', label: 'Logo URL', span: true, value: s.company_logo_url,
      hint: 'Optional. Used on printed invoices when set.' },
  ], { title: 'Company details', description: 'These details appear on invoices and printed documents.' });
}

async function invoicePanel() {
  const s = store.settings;
  return settingsForm([
    { name: 'invoice_prefix', label: 'Invoice number prefix', value: s.invoice_prefix,
      hint: 'Numbers are generated as PREFIX-YEAR-0001' },
    { name: 'file_prefix', label: 'File reference prefix', value: s.file_prefix,
      hint: 'File references become PREFIX-YEAR-0001, e.g. DF-2026-0007' },
    { name: 'invoice_currency', label: 'Default currency', value: s.invoice_currency },
    { name: 'invoice_terms', label: 'Payment terms', type: 'textarea', span: true, value: s.invoice_terms },
    { name: 'invoice_footer', label: 'Invoice footer note', type: 'textarea', span: true, value: s.invoice_footer },
    { name: 'invoice_generated_note', label: 'Computer-generated note', type: 'textarea', span: true,
      value: s.invoice_generated_note,
      hint: 'Printed under the staff name, in place of a signature line' },
  ], {
    title: 'Invoice & reference numbering',
    description: 'Numbering and the wording shown on every invoice you print or export.',
  });
}

async function trackingPanel() {
  const s = store.settings;
  const fallback = `${window.location.origin}/track.html`;
  const preview = qrPreview();
  return settingsForm([
    { name: 'tracking_url', label: 'Public tracking link', span: true, value: s.tracking_url,
      placeholder: fallback,
      hint: `The address a client reaches by scanning the QR code. Leave this empty and `
        + `${fallback} is used. Set it once your own domain is live, and every invoice `
        + `printed after that carries the new link.` },
    { name: 'invoice_show_qr', label: 'QR code on invoices', type: 'select', required: true,
      options: [{ value: '1', label: 'Show on every invoice' }, { value: '0', label: 'Hide' }],
      value: s.invoice_show_qr === '0' ? '0' : '1' },
    { name: 'invoice_qr_caption', label: 'Wording beside the QR code', value: s.invoice_qr_caption,
      hint: 'Printed next to the code, e.g. “Scan to track your application”' },
  ], {
    title: 'Tracking link & invoice QR code',
    description: 'Clients scan the code on their invoice, then check their file with '
      + 'their passport number and name. Change the link here and the code changes with it.',
    extra: preview.node,
    onSaved: preview.draw,
  });
}

/** Shows the code the invoice will actually carry, so the link can be tested. */
function qrPreview() {
  const node = el('div', { class: 'qr-preview' });
  const draw = () => {
    const url = trackingUrl(store.settings);
    clear(node).append(
      qrSvg(url, { size: 132, level: 'Q' }),
      el('div', { style: 'min-width:0' }, [
        el('div', { class: 'kv__label', text: 'This is what the code opens' }),
        el('div', { class: 'mono small', style: 'overflow-wrap:anywhere', text: url }),
        el('a', { class: 'btn btn--sm mt-1', href: url, target: '_blank', text: 'Open the tracking page' }),
      ]),
    );
  };
  draw();
  return { node, draw };
}

const LIST_TYPES = [
  ['country', 'Countries', 'Shown wherever a destination is chosen'],
  ['service', 'Service categories', 'Tourist visa, tour package, work package…'],
  ['lead_source', 'Lead sources', 'Where your enquiries come from'],
  ['document_category', 'Document categories', 'Used when uploading a document'],
  ['payment_method', 'Payment methods', 'Cash, bKash, Nagad, bank transfer…'],
  ['meeting_type', 'Meeting types', 'Office visit, phone call, video call…'],
  ['checklist_item', 'Default document checklist', 'Added to every new file automatically'],
  ['lead_status', 'Lead statuses', 'Built-in stages cannot be removed — add your own'],
  ['file_status', 'File statuses', 'Built-in stages cannot be removed — add your own'],
];

/**
 * The four messages the office sends on WhatsApp.
 *
 * These are what a client actually reads, so they are written in Bangla and
 * editable here — a template that sounds like software is worse than no
 * template at all. Nothing is sent from this screen; the staff member sees
 * the finished message and presses send inside WhatsApp.
 */
async function whatsappPanel() {
  const s = store.settings;
  const sample = {
    name: 'Karim Uddin', reference: 'DF-2026-0007', status: 'Under Processing',
    amount: '৳ 45,000', due: '৳ 15,000', company: s.company_name || 'DreamFly Consultancy',
    link: `${window.location.origin}/track.html`,
    documents: '• Passport copy\n• Bank statement',
  };

  const previews = el('div', { class: 'stack' });
  const paint = (form) => {
    const values = form ? formValues(form) : s;
    clear(previews).append(el('div', { class: 'grid grid--2' }, TEMPLATES.map(([key, label]) =>
      card(`${label} — as the client sees it`, el('div', { class: 'wa-bubble',
        text: fillTemplate(values[`wa_${key}_template`] ?? s[`wa_${key}_template`], sample) || '(empty)' }),
      { flush: true }))));
  };

  const panel = settingsForm(TEMPLATES.map(([key, label]) => ({
    name: `wa_${key}_template`, label, type: 'textarea', span: true,
    value: s[`wa_${key}_template`], rows: 5,
  })), {
    title: 'WhatsApp message templates',
    description: 'Written in Bangla and filled in before the chat opens. '
      + 'Placeholders you can use: {name} {reference} {status} {amount} {due} '
      + '{documents} {link} {company}. A placeholder with nothing to fill it is '
      + 'removed, so the client never sees stray braces.',
    onSaved: () => paint(null),
  });

  const form = panel.querySelector('form');
  form.addEventListener('input', () => paint(form));
  paint(form);

  // Installing is offered here because this is the page a new office visits
  // once, on each phone, when it is being set up.
  const install = el('div', { class: 'stack' });
  const paintInstall = () => {
    clear(install);
    if (window.matchMedia('(display-mode: standalone)').matches) {
      install.append(card('Phone & desktop app', el('p', { class: 'muted mt-0',
        text: 'DreamFly is already running as an installed app on this device.' })));
      return;
    }
    install.append(card('Phone & desktop app', el('div', { class: 'stack' }, [
      el('p', { class: 'muted mt-0',
        text: 'DreamFly can be installed like an app, with its own icon and no browser bar. '
          + 'Records still come from the office server, so a connection is needed to read them — '
          + 'installing just makes it open faster and feel like an app.' }),
      canInstall()
        ? el('button', {
          class: 'btn btn--primary', text: '📲 Install on this device',
          onClick: async (e) => { e.target.disabled = true; await promptInstall(); paintInstall(); },
        })
        : el('p', { class: 'small muted' }, [
          el('strong', { text: 'To install by hand: ' }),
          'on Android Chrome open the ⋮ menu and choose "Add to Home screen". '
          + 'On an iPhone open Safari\u2019s share button and choose "Add to Home Screen". '
          + 'On a desktop look for the install icon at the right of the address bar. '
          + 'Installing needs HTTPS, so it only appears once the office domain has a certificate.',
        ]),
    ])));
  };
  paintInstall();
  window.addEventListener('dreamfly:installable', paintInstall);

  return el('div', { class: 'stack' }, [
    panel,
    el('h2', { class: 'mt-2', text: 'Preview' }),
    previews,
    install,
  ]);
}

const TEMPLATES = [
  ['status', 'Status update'],
  ['payment', 'Payment reminder'],
  ['documents', 'Missing documents'],
  ['welcome', 'Welcome message'],
];

async function listsPanel() {
  const host = el('div', { class: 'grid grid--2' });

  const render = () => {
    clear(host);
    for (const [type, label, hint] of LIST_TYPES) {
      const items = store.lookups[type] || [];
      const list = el('div', {}, items.map((item) => el('div', { class: 'checkline' }, [
        el('div', { class: 'checkline__name' }, [
          el('div', { text: item.value }),
          item.locked ? el('div', { class: 'cell-sub', text: 'Built-in' }) : null,
        ]),
        item.locked
          // Built-in values drive the dashboard and reports, so they stay put.
          ? el('span', { class: 'faint', title: 'Built-in value — reports depend on it', text: '🔒' })
          : el('button', {
            class: 'btn btn--sm btn--ghost', text: '✕', title: 'Remove from list',
            onClick: async () => {
              if (!await confirmDialog(`Remove "${item.value}" from ${label}? Records already using it keep the value.`)) return;
              try {
                await api.del(`/api/settings/lookups/${item.id}`);
                await loadReferenceData();
                toast('Removed');
                render();
              } catch (err) { toastError(err); }
            },
          }),
      ])));
      if (!items.length) list.append(el('div', { class: 'empty', text: 'This list is empty' }));

      // A long list (countries especially) would otherwise dominate the page.
      const scroller = el('div', {
        style: 'max-height:340px;overflow-y:auto;margin:0 -4px;padding:0 4px',
      }, list);

      host.append(card(`${label} (${items.length})`, [
        hint ? el('p', { class: 'faint small mt-0', text: hint }) : null,
        scroller,
      ], {
        actions: el('button', {
          class: 'btn btn--sm btn--primary', text: '+ Add',
          onClick: () => formModal({
            title: `Add to ${label}`,
            fields: [{ name: 'value', label: label.replace(/s$/, ''), required: true }],
            submitLabel: 'Add',
            onSubmit: async (values) => {
              await api.post('/api/settings/lookups', { type, value: values.value });
              await loadReferenceData();
              toast('Added');
              render();
            },
          }),
        }),
      }));
    }
  };
  render();
  return host;
}

async function usersPanel() {
  const host = el('div');

  const render = async () => {
    clear(host).append(spinner());
    const res = await api.get('/api/users');
    clear(host).append(card('Users & roles', table({
      columns: [
        { label: 'Name', render: (u) => el('div', {}, [
          el('div', { class: 'cell-title', text: u.name }),
          el('div', { class: 'cell-sub', text: u.email }),
        ]) },
        { label: 'Role', render: (u) => badge(roleLabel(u.role), u.role === 'admin' ? 'purple' : 'info') },
        { label: 'Phone', render: (u) => u.phone || '—' },
        { label: 'Linked partner', render: (u) => u.partner_name || '—' },
        { label: 'Status', render: (u) => badge(u.active ? 'Active' : 'Inactive') },
        { label: '', align: 'right', render: (u) => el('div', { class: 'row-actions' }, [
          el('button', { class: 'btn btn--sm', text: 'Edit', onClick: () => userForm(u, render) }),
          el('button', {
            class: 'btn btn--sm', text: 'Reset password',
            onClick: () => formModal({
              title: `Reset password — ${u.name}`,
              fields: [{ name: 'password', label: 'New password', type: 'password', required: true,
                hint: 'At least 10 characters, with a letter and a number. Not their own name or email. They are signed out of every device.' }],
              submitLabel: 'Reset password',
              onSubmit: async (values) => {
                await api.post(`/api/users/${u.id}/reset-password`, values);
                toast('Password reset');
              },
            }),
          }),
        ]) },
      ],
      rows: res.data,
      empty: 'No users yet',
      emptyIcon: '👥',
    }), {
      flush: true,
      actions: el('button', {
        class: 'btn btn--sm btn--primary', text: '+ Add user',
        onClick: () => userForm(null, render),
      }),
    }));
  };
  await render();

  return el('div', { class: 'stack' }, [
    host,
    card('What each role can do', el('div', { class: 'stack small' }, [
      el('p', { class: 'muted mt-0', text: 'Everyone on the team does the same day-to-day work — leads, follow-up, meetings, customers, files, documents, invoices and payments. Roles differ in how much of the company they can see, and who may delete a record.' }),
      roleRow('Admin', 'Everything, plus users and settings. The only role that can delete a file, a document or a customer.'),
      roleRow('Manager', 'All day-to-day work, and sees the whole company — pipeline and money.'),
      roleRow('Accounts / Finance', 'All day-to-day work, and sees the whole company’s money. Own work only in the sales pipeline.'),
      roleRow('Staff / Executive', 'All day-to-day work, including raising invoices and collecting payments. Sees only their own work and their own sales.'),
      roleRow('B2B Partner', 'Limited login — sees only the files and invoices under their own partner account.'),
    ])),
  ]);
}

const roleRow = (name, description) => el('div', {}, [
  el('strong', { text: name }), ' — ', el('span', { class: 'muted', text: description }),
]);

const roleLabel = (role) => ({
  admin: 'Admin', manager: 'Manager', staff: 'Staff', accounts: 'Accounts', partner: 'B2B Partner',
}[role] || role);

function userForm(user, onDone) {
  const editing = Boolean(user?.id);
  formModal({
    title: editing ? `Edit user — ${user.name}` : 'Add user',
    fields: [{ legend: 'Account', fields: [
      { name: 'name', label: 'Full name', required: true, value: user?.name },
      { name: 'email', label: 'Email address', type: 'email', required: true, value: user?.email },
      { name: 'phone', label: 'Phone number', value: user?.phone },
      { name: 'role', label: 'Role', type: 'select', required: true,
        options: [
          { value: 'admin', label: 'Admin' }, { value: 'manager', label: 'Manager' },
          { value: 'staff', label: 'Staff / Executive' }, { value: 'accounts', label: 'Accounts / Finance' },
          { value: 'partner', label: 'B2B Partner (limited)' },
        ], value: user?.role || 'staff' },
      { name: 'partner_id', label: 'Linked B2B partner', type: 'select', options: partnerOptions(),
        value: user?.partner_id, hint: 'Required only for a B2B partner login' },
      !editing ? { name: 'password', label: 'Password', type: 'password', required: true,
        hint: 'At least 10 characters, with a letter and a number. Not their name or email.' } : null,
      editing ? { name: 'active', label: 'Account status', type: 'select', required: true,
        options: [{ value: '1', label: 'Active' }, { value: '0', label: 'Inactive' }],
        value: user.active ? '1' : '0' } : null,
    ].filter(Boolean) }],
    submitLabel: editing ? 'Save changes' : 'Create user',
    onSubmit: async (values) => {
      if (editing) values.active = values.active === '1';
      const res = editing
        ? await api.put(`/api/users/${user.id}`, values)
        : await api.post('/api/users', values);
      toast(editing ? 'User updated' : 'User created');
      onDone(res.data);
    },
  });
}

async function notificationsPanel() {
  const s = store.settings;
  const toggle = (name, label, hint) => ({
    name, label, type: 'select', required: true,
    options: [{ value: '1', label: 'On' }, { value: '0', label: 'Off' }],
    value: s[name] === '0' ? '0' : '1', hint,
  });
  return settingsForm([
    toggle('notify_followup_due', 'Follow-up due & overdue alerts', 'Notifies the assigned staff member'),
    toggle('notify_meeting_reminder', 'Meeting reminders', 'Fires at each meeting’s own reminder window'),
    toggle('notify_interview_reminder', 'Interview date reminders', 'Three days ahead of an interview'),
    toggle('notify_payment_due', 'Payment due alerts', 'Notifies admin, managers and accounts'),
    toggle('notify_missing_documents', 'Missing document alerts', 'For files that are ready or already submitted'),
    { name: 'public_tracking', label: 'Public application tracking', type: 'select', required: true,
      options: [{ value: '1', label: 'On' }, { value: '0', label: 'Off' }],
      value: s.public_tracking === '0' ? '0' : '1',
      hint: 'Lets clients check their own status at /track.html using passport number and name' },
  ], {
    title: 'Notification settings',
    description: 'The system checks for these conditions every minute and raises in-app notifications.',
  });
}
