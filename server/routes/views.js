'use strict';
/**
 * Saved views — a filter somebody uses every morning, kept so they do not have
 * to rebuild it every morning.
 *
 * A view is just the query string from a listing screen ("status=Interview
 * Called&assigned_to=4"), given a name. Each person keeps their own; an admin or
 * manager can mark one shared, and then the whole team sees it alongside theirs.
 * Nothing here can widen what somebody is allowed to see — the listing endpoints
 * still apply their own scoping to whatever query a view replays.
 */
const express = require('express');
const { db } = require('../db');
const { requireAuth, denyPartner, seesAllWork } = require('../auth');
const { wrap, bad, notFound, clean, logActivity } = require('../helpers');
const v = require('../validate');

const router = express.Router();
router.use(requireAuth, denyPartner);

const MODULES = ['leads', 'customers', 'files', 'invoices', 'payments', 'followups', 'meetings', 'partners', 'documents'];
const MAX_PER_USER = 40;

const SELECT = `
  SELECT sv.*, u.name AS owner_name, (sv.user_id = ?) AS is_mine
  FROM saved_views sv LEFT JOIN users u ON u.id = sv.user_id
`;

/** Own views plus anything a colleague has shared. */
router.get('/', wrap((req, res) => {
  const w = ['(sv.user_id = ? OR sv.shared = 1)'];
  const params = [req.user.id, req.user.id];
  if (req.query.module) {
    if (!MODULES.includes(req.query.module)) bad('Unknown module');
    w.push('sv.module = ?');
    params.push(req.query.module);
  }
  const rows = db.prepare(`${SELECT} WHERE ${w.join(' AND ')}
    ORDER BY sv.module, sv.sort_order, sv.name`).all(...params);
  res.json({ data: rows.map((r) => ({ ...r, shared: !!r.shared, is_mine: !!r.is_mine })) });
}));

router.post('/', wrap((req, res) => {
  const module = clean(req.body.module);
  if (!MODULES.includes(module)) bad('Unknown module');
  const name = v.text(req.body.name, 'View name', 60);
  if (!name) bad('Give the view a name');

  // The query is replayed as a listing URL, so it is stored as text and kept
  // short. Every endpoint it reaches validates its own parameters.
  const query = String(req.body.query || '').replace(/^\?/, '').slice(0, 600);

  const mine = db.prepare('SELECT COUNT(*) n FROM saved_views WHERE user_id = ?').get(req.user.id).n;
  if (mine >= MAX_PER_USER) bad(`You already have ${MAX_PER_USER} saved views — remove one first`);

  // Sharing a view puts it in front of the whole team, so it is a supervisor's
  // call rather than anyone's.
  const shared = seesAllWork(req.user) && req.body.shared ? 1 : 0;

  const info = db.prepare(`INSERT INTO saved_views (user_id, module, name, query, shared)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, module, name) DO UPDATE SET query = excluded.query, shared = excluded.shared`)
    .run(req.user.id, module, name, query, shared);

  const row = db.prepare(`${SELECT} WHERE sv.user_id = ? AND sv.module = ? AND sv.name = ?`)
    .get(req.user.id, req.user.id, module, name);
  if (shared) logActivity('settings', 0, 'Shared view created', `${module}: ${name}`, req.user.id);
  res.status(info.changes ? 201 : 200).json({ data: { ...row, shared: !!row.shared, is_mine: true } });
}));

router.delete('/:id', wrap((req, res) => {
  const view = db.prepare('SELECT * FROM saved_views WHERE id = ?').get(Number(req.params.id));
  if (!view) notFound('View not found');
  // Your own always; a shared one only by whoever can share.
  if (view.user_id !== req.user.id && !seesAllWork(req.user)) {
    bad('That view belongs to somebody else');
  }
  db.prepare('DELETE FROM saved_views WHERE id = ?').run(view.id);
  res.json({ ok: true });
}));

module.exports = router;
