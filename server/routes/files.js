'use strict';
const express = require('express');
const { db } = require('../db');
const vocab = require('../vocab');
const { requireAuth, canWrite, requireRole } = require('../auth');
const {
  wrap, bad, notFound, pick, merge, requireFields, oneOf, paging, orderBy, conditions,
  logActivity, notify, diffSummary, HttpError, archive, restore, clean, assertUnchanged,
} = require('../helpers');
const v = require('../validate');
const {
  FILE_STATUSES, ACTIVE_FILE_STATUSES, CHECKLIST_STATUSES,
  DEFAULT_CHECKLIST_ITEMS, PAYMENT_STATUSES,
} = require('../constants');

const router = express.Router();
router.use(requireAuth);

/** Today on the server's clock, matching how every other date is stored. */
function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const FIELDS = [
  'customer_id', 'partner_id', 'country', 'service_type', 'file_type', 'application_type',
  'submission_date', 'stage', 'status', 'assigned_to', 'interview_date', 'embassy_date',
  'completion_date', 'payment_status', 'remarks',
];

const LABELS = {
  country: 'Country', service_type: 'Service', file_type: 'File type',
  application_type: 'Application type', submission_date: 'Submission date',
  stage: 'Processing stage', status: 'Status', assigned_to: 'Assigned staff',
  interview_date: 'Interview date', embassy_date: 'Embassy/VFS date',
  completion_date: 'Completion date', payment_status: 'Payment status', remarks: 'Remarks',
  partner_id: 'B2B partner',
};

const SELECT = `
  SELECT f.*, trim(c.given_name || ' ' || COALESCE(c.surname,'')) AS customer_name,
         c.passport_no, c.dob AS customer_dob, c.phone AS customer_phone, c.email AS customer_email,
         p.partner_name, u.name AS assigned_name, cb.name AS created_by_name,
         (SELECT COUNT(*) FROM document_checklist dc
           WHERE dc.case_file_id = f.id AND dc.status = 'Missing') AS missing_documents,
         (SELECT COUNT(*) FROM documents d
           WHERE d.entity_type = 'case_file' AND d.entity_id = f.id) AS document_count
  FROM case_files f
  LEFT JOIN customers c ON c.id = f.customer_id
  LEFT JOIN partners p ON p.id = f.partner_id
  LEFT JOIN users u ON u.id = f.assigned_to
  LEFT JOIN users cb ON cb.id = f.created_by
`;

/**
 * Reference numbers look like DF-2026-0007 and never reuse a retired number.
 * The "DF" part is the `file_prefix` setting, so a company can use its own.
 */
function nextReferenceNo() {
  const year = new Date().getFullYear();
  const prefix = `${vocab.setting('file_prefix', 'DF')}-${year}-`;
  // Highest numeric suffix rather than the last row created, so a reference that
  // is not a plain number cannot turn the next one into NaN and, because the
  // column is unique, block every file opened afterwards.
  const rows = db.prepare(
    "SELECT reference_no FROM case_files WHERE reference_no LIKE ? ESCAPE '\\'"
  ).all(`${prefix.replace(/[%_\\]/g, '\\$&')}%`);
  let highest = 0;
  for (const r of rows) {
    const suffix = String(r.reference_no).slice(prefix.length);
    if (!/^\d+$/.test(suffix)) continue;
    const n = Number(suffix);
    if (Number.isSafeInteger(n) && n > highest) highest = n;
  }
  return `${prefix}${String(highest + 1).padStart(4, '0')}`;
}

const DATE_FIELDS = {
  submission_date: 'Submission date',
  interview_date: 'Interview date',
  embassy_date: 'Embassy/VFS date',
  completion_date: 'Completion date',
};

function validateFileDates(data) {
  for (const [field, label] of Object.entries(DATE_FIELDS)) {
    if (data[field] !== undefined && data[field] !== null) data[field] = v.date(data[field], label);
  }
  data.remarks = v.text(data.remarks, 'Remarks', v.LIMITS.notes);
  data.stage = v.text(data.stage, 'Processing stage', v.LIMITS.line);
  data.file_type = v.text(data.file_type, 'File type', v.LIMITS.short);
  data.application_type = v.text(data.application_type, 'Application type', v.LIMITS.short);
  return data;
}

/**
 * Statuses that mean the application is finished, one way or another.
 *
 * Any status can still move to any other — an office needs that latitude, and a
 * rejection genuinely can be appealed back into processing. What changed is that
 * leaving a finished state is now a deliberate act: the caller has to say
 * `reopen: true`, which is what the confirmation dialog sends. Without it a
 * mis-click cannot quietly turn a Rejected file back into Under Processing, or
 * a Completed one back into Draft, while the client is watching the tracking page.
 */
const CLOSED_STATUSES = ['Approved', 'Rejected', 'Delivered', 'Completed'];

function guardPartnerScope(req, file) {
  if (req.user.role === 'partner' && file.partner_id !== req.user.partner_id) {
    throw new HttpError(403, 'You can only view files submitted under your account');
  }
}

router.get('/', wrap((req, res) => {
  const q = req.query;
  const w = conditions();
  if (req.user.role === 'partner') w.add('f.partner_id = ?', req.user.partner_id || -1);
  if (q.search) {
    const like = `%${q.search}%`;
    w.add(`(c.given_name LIKE ? OR c.surname LIKE ? OR c.passport_no LIKE ?
            OR f.reference_no LIKE ? OR c.phone LIKE ? OR p.partner_name LIKE ?)`,
      like, like, like, like, like, like);
  }
  w.addIf(q.status, 'f.status = ?');
  w.addIf(q.stage, 'f.stage = ?');
  w.addIf(q.country, 'f.country = ?');
  w.addIf(q.service_type, 'f.service_type = ?');
  w.addIf(q.partner_id, 'f.partner_id = ?', Number(q.partner_id));
  w.addIf(q.assigned_to, 'f.assigned_to = ?', Number(q.assigned_to));
  w.addIf(q.payment_status, 'f.payment_status = ?');
  w.addIf(q.date_from, 'date(f.created_at) >= date(?)');
  w.addIf(q.date_to, 'date(f.created_at) <= date(?)');
  if (q.archived === '1') w.add('f.deleted_at IS NOT NULL');
  else w.add('f.deleted_at IS NULL');
  if (q.active === '1') {
    w.add(`f.status IN (${ACTIVE_FILE_STATUSES.map(() => '?').join(',')})`, ...ACTIVE_FILE_STATUSES);
  }

  const { limit, offset, page } = paging(q);
  const sort = orderBy(q, ['f.created_at', 'f.submission_date', 'f.interview_date', 'f.status'], 'f.created_at');
  const total = db.prepare(`
    SELECT COUNT(*) n FROM case_files f
    LEFT JOIN customers c ON c.id = f.customer_id
    LEFT JOIN partners p ON p.id = f.partner_id
    ${w.where()}
  `).get(...w.params).n;
  const data = db.prepare(`${SELECT} ${w.where()} ORDER BY ${sort} LIMIT ? OFFSET ?`)
    .all(...w.params, limit, offset);
  res.json({ data, total, page, limit });
}));

router.get('/:id', wrap((req, res) => {
  const file = db.prepare(`${SELECT} WHERE f.id = ?`).get(Number(req.params.id));
  if (!file) notFound('File not found');
  guardPartnerScope(req, file);

  const checklist = db.prepare(
    'SELECT * FROM document_checklist WHERE case_file_id = ? ORDER BY id'
  ).all(file.id);
  const documents = db.prepare(`
    SELECT d.*, u.name AS uploaded_by_name FROM documents d
    LEFT JOIN users u ON u.id = d.uploaded_by
    WHERE d.entity_type = 'case_file' AND d.entity_id = ? ORDER BY d.created_at DESC
  `).all(file.id);
  const invoices = db.prepare(
    'SELECT * FROM invoices WHERE case_file_id = ? ORDER BY issue_date DESC'
  ).all(file.id);

  res.json({ data: file, checklist, documents, invoices });
}));

router.post('/', canWrite('files'), wrap((req, res) => {
  requireFields(req.body, ['customer_id']);
  const data = pick(req.body, FIELDS);
  validateFileDates(data);
  oneOf(data.status, vocab.values('file_status'), 'status');
  oneOf(data.payment_status, PAYMENT_STATUSES, 'payment status');
  data.status ||= 'Draft';
  data.payment_status ||= 'Unpaid';
  data.customer_id = Number(data.customer_id);
  data.partner_id = data.partner_id ? Number(data.partner_id) : null;
  data.assigned_to = data.assigned_to ? Number(data.assigned_to) : req.user.id;

  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(data.customer_id);
  if (!customer) bad('The selected customer does not exist');
  // Fall back to the customer's own country/service when the file leaves them blank.
  data.country ||= customer.country;
  data.service_type ||= customer.service_type;
  data.partner_id ||= customer.partner_id;

  const create = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO case_files (reference_no, customer_id, partner_id, country, service_type,
        file_type, application_type, submission_date, stage, status, assigned_to,
        interview_date, embassy_date, completion_date, payment_status, remarks, created_by)
      VALUES (@reference_no, @customer_id, @partner_id, @country, @service_type,
        @file_type, @application_type, @submission_date, @stage, @status, @assigned_to,
        @interview_date, @embassy_date, @completion_date, @payment_status, @remarks, @created_by)
    `).run({
      ...data,
      // Issued by the system, never taken from the request.
      reference_no: nextReferenceNo(),
      created_by: req.user.id,
    });
    const id = info.lastInsertRowid;
    // Seed the standard document checklist so nothing is silently forgotten.
    const add = db.prepare('INSERT INTO document_checklist (case_file_id, name) VALUES (?, ?)');
    for (const name of vocab.values('checklist_item')) add.run(id, name);
    return id;
  });

  const id = create();
  const file = db.prepare(`${SELECT} WHERE f.id = ?`).get(id);
  logActivity('case_file', id, 'File created', `${file.reference_no} · ${file.customer_name}`, req.user.id);
  logActivity('customer', data.customer_id, 'File opened', file.reference_no, req.user.id);
  if (data.partner_id) logActivity('partner', data.partner_id, 'File submitted', file.reference_no, req.user.id);
  res.status(201).json({ data: file });
}));

/**
 * Section 8.3 — enter a file directly under a B2B partner. Creates (or reuses,
 * by passport number) the customer record and opens the file in one step.
 */
router.post('/partner-entry', canWrite('files'), wrap((req, res) => {
  requireFields(req.body, ['partner_id', 'given_name']);
  const b = req.body;
  const partnerId = Number(b.partner_id);
  if (!db.prepare('SELECT 1 FROM partners WHERE id = ?').get(partnerId)) bad('Partner not found');
  oneOf(b.status || null, vocab.values('file_status'), 'status');

  const run = db.transaction(() => {
    let customer = b.passport_no
      ? db.prepare(`SELECT * FROM customers WHERE upper(trim(passport_no)) = upper(trim(?))
                    AND deleted_at IS NULL`).get(String(b.passport_no).trim())
      : null;

    // Reusing the existing traveller is right — the same person applying again.
    // Silently keeping their old name when a different one was typed is not: it
    // is how two people with a mistyped passport number became one client.
    if (customer) {
      const typed = `${b.given_name || ''} ${b.surname || ''}`.trim().toLowerCase();
      const stored = `${customer.given_name || ''} ${customer.surname || ''}`.trim().toLowerCase();
      if (typed && stored && typed !== stored && !b.confirm_existing_customer) {
        const storedName = `${customer.given_name} ${customer.surname || ''}`.trim();
        const typedName = `${b.given_name} ${b.surname || ''}`.trim();
        bad(`Passport ${String(b.passport_no).trim()} is already on file for ${storedName}, `
          + `not ${typedName}. Check the passport number, or confirm it is the same person.`);
      }
    }

    if (!customer) {
      const info = db.prepare(`
        INSERT INTO customers (given_name, surname, dob, passport_no, phone, email, address,
          country, service_type, notes, partner_id, assigned_to, created_by)
        VALUES (@given_name, @surname, @dob, @passport_no, @phone, @email, @address,
          @country, @service_type, @notes, @partner_id, @assigned_to, @created_by)
      `).run({
        given_name: b.given_name, surname: b.surname || null, dob: b.dob || null,
        passport_no: b.passport_no || null, phone: b.phone || null, email: b.email || null,
        address: b.address || null, country: b.country || null,
        service_type: b.service_type || null, notes: b.notes || null,
        partner_id: partnerId, assigned_to: req.user.id, created_by: req.user.id,
      });
      customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid);
    }

    const fileInfo = db.prepare(`
      INSERT INTO case_files (reference_no, customer_id, partner_id, country, service_type,
        status, assigned_to, remarks, created_by)
      VALUES (@reference_no, @customer_id, @partner_id, @country, @service_type,
        @status, @assigned_to, @remarks, @created_by)
    `).run({
      reference_no: nextReferenceNo(),
      customer_id: customer.id, partner_id: partnerId,
      country: b.country || customer.country,
      service_type: b.service_type || customer.service_type,
      status: b.status || 'Draft', assigned_to: req.user.id,
      remarks: b.notes || null, created_by: req.user.id,
    });
    const fileId = fileInfo.lastInsertRowid;
    const add = db.prepare('INSERT INTO document_checklist (case_file_id, name) VALUES (?, ?)');
    for (const name of vocab.values('checklist_item')) add.run(fileId, name);
    return { customerId: customer.id, fileId };
  });

  const { customerId, fileId } = run();
  const file = db.prepare(`${SELECT} WHERE f.id = ?`).get(fileId);
  logActivity('partner', partnerId, 'Partner file entry', `${file.reference_no} · ${file.customer_name}`, req.user.id);
  logActivity('case_file', fileId, 'File created via partner entry', file.reference_no, req.user.id);
  res.status(201).json({ data: file, customer_id: customerId });
}));

router.put('/:id', canWrite('files'), wrap((req, res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM case_files WHERE id = ?').get(id);
  if (!before) notFound('File not found');
  if (before.deleted_at) bad('This file is archived — restore it before editing');
  assertUnchanged(before, req.body, 'file');
  // Fields the request did not mention keep the value they already had. Writing
  // NULL for everything absent meant a caller that sent only {status} erased the
  // interview date, the assigned staff member and the partner link.
  const data = validateFileDates(merge(before, req.body, FIELDS));
  oneOf(data.status, vocab.values('file_status'), 'status');
  oneOf(data.payment_status, PAYMENT_STATUSES, 'payment status');
  data.status ||= before.status;
  data.payment_status ||= before.payment_status;
  data.customer_id = data.customer_id ? Number(data.customer_id) : before.customer_id;
  data.partner_id = data.partner_id ? Number(data.partner_id) : null;
  data.assigned_to = data.assigned_to ? Number(data.assigned_to) : null;

  if (data.status !== before.status
      && CLOSED_STATUSES.includes(before.status) && !CLOSED_STATUSES.includes(data.status)
      && !req.body.reopen) {
    bad(`This file is marked ${before.status}. Reopening it needs to be confirmed.`);
  }

  db.prepare(`
    UPDATE case_files SET customer_id=@customer_id, partner_id=@partner_id, country=@country,
      service_type=@service_type, file_type=@file_type, application_type=@application_type,
      submission_date=@submission_date, stage=@stage, status=@status, assigned_to=@assigned_to,
      interview_date=@interview_date, embassy_date=@embassy_date, completion_date=@completion_date,
      payment_status=@payment_status, remarks=@remarks,
      updated_at=datetime('now','localtime'), updated_by=@updated_by, version=version+1
    WHERE id=@id
  `).run({ ...data, updated_by: req.user.id, id });

  const summary = diffSummary(before, data, LABELS);
  if (summary) logActivity('case_file', id, 'File updated', summary, req.user.id);
  if (data.assigned_to && data.assigned_to !== before.assigned_to && data.assigned_to !== req.user.id) {
    notify(data.assigned_to, {
      type: 'file_assigned', title: 'A file was assigned to you',
      body: before.reference_no, link: `#/files/${id}`,
    });
  }
  res.json({ data: db.prepare(`${SELECT} WHERE f.id = ?`).get(id) });
}));

router.patch('/:id/status', canWrite('files'), wrap((req, res) => {
  const id = Number(req.params.id);
  const file = db.prepare('SELECT * FROM case_files WHERE id = ?').get(id);
  if (!file) notFound('File not found');
  const status = oneOf(req.body.status, vocab.values('file_status'), 'status');
  if (!status) bad('Status is required');

  if (file.deleted_at) bad('This file is archived — restore it before changing its status');

  const reopening = CLOSED_STATUSES.includes(file.status) && !CLOSED_STATUSES.includes(status);
  if (reopening && !req.body.reopen) {
    bad(`This file is marked ${file.status}. Reopening it needs to be confirmed.`);
  }

  const patch = { status, id, completion_date: file.completion_date, updated_by: req.user.id };
  // Closing statuses stamp a completion date automatically if none was set…
  if (CLOSED_STATUSES.includes(status) && !file.completion_date) {
    patch.completion_date = todayLocal();
  }
  // …and reopening clears it again, so "completed this month" cannot count a
  // file that is demonstrably back in progress.
  if (reopening) patch.completion_date = null;

  db.prepare(`UPDATE case_files SET status = @status, completion_date = @completion_date,
              updated_at = datetime('now','localtime'), updated_by = @updated_by,
              version = version + 1
              WHERE id = @id`).run(patch);

  logActivity('case_file', id, reopening ? 'File reopened' : 'Status changed',
    `${file.status} → ${status}` + (reopening ? ' (completion date cleared)' : ''), req.user.id);
  if (file.customer_id) logActivity('customer', file.customer_id, 'File status changed',
    `${file.reference_no}: ${file.status} → ${status}`, req.user.id);
  if (file.partner_id) logActivity('partner', file.partner_id, 'File status changed',
    `${file.reference_no}: ${file.status} → ${status}`, req.user.id);
  if (file.assigned_to && file.assigned_to !== req.user.id) {
    notify(file.assigned_to, {
      type: 'file_status', title: `File ${file.reference_no} is now ${status}`,
      body: `Changed by ${req.user.name}`, link: `#/files/${id}`,
    });
  }
  res.json({ data: db.prepare(`${SELECT} WHERE f.id = ?`).get(id) });
}));

/**
 * Archive rather than delete.
 *
 * A real DELETE took the checklist and the case history with it and orphaned the
 * documents, leaving scans on disk that belonged to a client who no longer
 * existed. Archiving takes the file out of every list, count and report while
 * leaving everything attached to it intact and reversible.
 */
router.delete('/:id', requireRole('admin'), wrap((req, res) => {
  const file = db.prepare('SELECT * FROM case_files WHERE id = ?').get(Number(req.params.id));
  if (!file) notFound('File not found');
  if (file.deleted_at) bad('This file is already archived');

  const live = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(paid),0) paid FROM invoices
                           WHERE case_file_id = ? AND deleted_at IS NULL AND status != 'Cancelled'`)
    .get(file.id);
  if (live.paid > 0) {
    bad(`This file has ${live.paid.toFixed(2)} received against its invoices. `
      + 'Refund or reassign those first — archiving would hide money that was collected.');
  }

  archive('case_files', file.id, req.user.id, req.body?.reason);
  logActivity('case_file', file.id, 'File archived',
    `${file.reference_no} · was ${file.status}`
    + (req.body?.reason ? ` · reason: ${clean(req.body.reason)}` : ''), req.user.id);
  if (file.customer_id) {
    logActivity('customer', file.customer_id, 'File archived', file.reference_no, req.user.id);
  }
  res.json({ ok: true });
}));

router.post('/:id/restore', requireRole('admin'), wrap((req, res) => {
  const file = db.prepare('SELECT * FROM case_files WHERE id = ?').get(Number(req.params.id));
  if (!file) notFound('File not found');
  if (!file.deleted_at) bad('This file is not archived');
  restore('case_files', file.id);
  logActivity('case_file', file.id, 'File restored', file.reference_no, req.user.id);
  res.json({ data: db.prepare(`${SELECT} WHERE f.id = ?`).get(file.id) });
}));

/* ------------------------------ bulk actions ------------------------------ */

/**
 * One action across many files at once — assign a batch to a colleague, move a
 * day's submissions to the next stage, set a shared interview date.
 *
 * Everything runs in a single transaction: either every file moves or none
 * does, so a half-applied batch can never leave the board in a state nobody
 * asked for. Each file is still checked individually, so one archived or
 * finished file in the selection stops the batch rather than being skipped
 * silently.
 */
const BULK_LIMIT = 200;

router.post('/bulk', canWrite('files'), wrap((req, res) => {
  const ids = Array.isArray(req.body.ids) ? [...new Set(req.body.ids.map(Number))].filter(Boolean) : [];
  if (!ids.length) bad('Select at least one file');
  if (ids.length > BULK_LIMIT) bad(`That is more than ${BULK_LIMIT} files at once`);

  const action = clean(req.body.action);
  const files = db.prepare(
    `SELECT * FROM case_files WHERE id IN (${ids.map(() => '?').join(',')})`
  ).all(...ids);
  if (files.length !== ids.length) bad('Some of those files no longer exist — refresh and try again');
  const archived = files.filter((f) => f.deleted_at);
  if (archived.length) bad(`${archived.length} of those files are archived`);

  const stamp = "updated_at = datetime('now','localtime'), updated_by = @by, version = version + 1";
  let changed = 0;
  let summary = '';

  if (action === 'assign') {
    const to = req.body.assigned_to ? Number(req.body.assigned_to) : null;
    const staff = to ? db.prepare("SELECT name FROM users WHERE id = ? AND active = 1 AND role != 'partner'").get(to) : null;
    if (to && !staff) bad('That staff member does not exist or is not active');
    const run = db.transaction(() => {
      const stmt = db.prepare(`UPDATE case_files SET assigned_to = @to, ${stamp} WHERE id = @id`);
      for (const f of files) { stmt.run({ to, by: req.user.id, id: f.id }); changed += 1; }
    });
    run();
    summary = to ? `assigned to ${staff.name}` : 'unassigned';
    for (const f of files) {
      logActivity('case_file', f.id, 'Bulk update', `Assigned staff: ${staff ? staff.name : 'nobody'}`, req.user.id);
    }
    if (to && to !== req.user.id) {
      notify(to, { type: 'file_assigned', title: `${changed} file(s) assigned to you`,
        body: `By ${req.user.name}`, link: '#/files?assigned_to=' + to });
    }
  } else if (action === 'status') {
    const status = oneOf(clean(req.body.status), vocab.values('file_status'), 'status');
    if (!status) bad('Choose a status');
    // Reopening a finished file is a deliberate act one at a time, not something
    // that should happen to twenty files because they were in the selection.
    const closed = files.filter((f) => CLOSED_STATUSES.includes(f.status) && !CLOSED_STATUSES.includes(status));
    if (closed.length) {
      bad(`${closed.length} of those files are already finished (${closed[0].status}). `
        + 'Reopen those one at a time so the change is deliberate.');
    }
    const run = db.transaction(() => {
      const stmt = db.prepare(`UPDATE case_files SET status = @status,
        completion_date = @completion, ${stamp} WHERE id = @id`);
      for (const f of files) {
        const completion = CLOSED_STATUSES.includes(status) && !f.completion_date
          ? todayLocal() : f.completion_date;
        stmt.run({ status, completion, by: req.user.id, id: f.id });
        changed += 1;
        logActivity('case_file', f.id, 'Status changed', `${f.status} → ${status} (bulk)`, req.user.id);
      }
    });
    run();
    summary = `moved to ${status}`;
  } else if (action === 'interview_date' || action === 'submission_date' || action === 'embassy_date') {
    const label = { interview_date: 'Interview date', submission_date: 'Submission date',
      embassy_date: 'Embassy/VFS date' }[action];
    // An empty box clears the date on purpose; a missing field is a caller that
    // forgot to send it, and must not wipe the date on a whole batch by accident.
    if (!Object.prototype.hasOwnProperty.call(req.body, 'value')) {
      bad(`Choose a date for “${label}” — send it empty to clear it`);
    }
    const date = v.date(req.body.value, label);
    const run = db.transaction(() => {
      const stmt = db.prepare(`UPDATE case_files SET ${action} = @date, ${stamp} WHERE id = @id`);
      for (const f of files) {
        stmt.run({ date, by: req.user.id, id: f.id });
        changed += 1;
        logActivity('case_file', f.id, 'Bulk update', `${label}: ${date || 'cleared'}`, req.user.id);
      }
    });
    run();
    summary = date ? `${label.toLowerCase()} set to ${date}` : `${label.toLowerCase()} cleared`;
  } else {
    bad('Unknown bulk action');
  }

  res.json({ ok: true, changed, summary: `${changed} file(s) ${summary}` });
}));

/* --------------------------- document checklist --------------------------- */

router.post('/:id/checklist', canWrite('files'), wrap((req, res) => {
  const id = Number(req.params.id);
  const file = db.prepare('SELECT deleted_at FROM case_files WHERE id = ?').get(id);
  if (!file) notFound('File not found');
  if (file.deleted_at) bad('This file is archived — restore it before changing its checklist');
  requireFields(req.body, ['name']);
  const info = db.prepare('INSERT INTO document_checklist (case_file_id, name, note) VALUES (?, ?, ?)')
    .run(id, String(req.body.name).trim(), req.body.note || null);
  logActivity('case_file', id, 'Checklist item added', req.body.name, req.user.id);
  res.status(201).json({ data: db.prepare('SELECT * FROM document_checklist WHERE id = ?').get(info.lastInsertRowid) });
}));

router.patch('/:id/checklist/:itemId', canWrite('files'), wrap((req, res) => {
  const itemId = Number(req.params.itemId);
  const parent = db.prepare('SELECT deleted_at FROM case_files WHERE id = ?').get(Number(req.params.id));
  if (parent?.deleted_at) bad('This file is archived — restore it before changing its checklist');
  const item = db.prepare('SELECT * FROM document_checklist WHERE id = ? AND case_file_id = ?')
    .get(itemId, Number(req.params.id));
  if (!item) notFound('Checklist item not found');
  const status = oneOf(req.body.status, CHECKLIST_STATUSES, 'status') || item.status;
  db.prepare('UPDATE document_checklist SET status = ?, note = ? WHERE id = ?')
    .run(status, req.body.note ?? item.note, itemId);
  logActivity('case_file', item.case_file_id, 'Document checklist updated',
    `${item.name}: ${item.status} → ${status}`, req.user.id);
  res.json({ data: db.prepare('SELECT * FROM document_checklist WHERE id = ?').get(itemId) });
}));

router.delete('/:id/checklist/:itemId', canWrite('files'), wrap((req, res) => {
  const item = db.prepare('SELECT * FROM document_checklist WHERE id = ? AND case_file_id = ?')
    .get(Number(req.params.itemId), Number(req.params.id));
  if (!item) notFound('Checklist item not found');
  db.prepare('DELETE FROM document_checklist WHERE id = ?').run(item.id);
  res.json({ ok: true });
}));

module.exports = { router, nextReferenceNo };
