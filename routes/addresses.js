// ============================================================================
//  routes/addresses.js  -  Feature 11: Address book with default selection.
//  A customer may keep several addresses; exactly one is the default.
// ============================================================================
'use strict';

const express = require('express');
const { db, tx } = require('../db/database');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

// All routes here are for the logged-in customer.
router.use(requireRole('customer'));

// --- GET /api/addresses -----------------------------------------------------
router.get('/', (req, res) => {
  const rows = db.prepare(
    'SELECT * FROM address WHERE customer_id = ? ORDER BY is_default DESC, a_id'
  ).all(req.session.user.user_id);
  res.json({ addresses: rows });
});

// --- POST /api/addresses ----------------------------------------------------
router.post('/', (req, res) => {
  const cid = req.session.user.user_id;
  const { label, city, state, postal_code, country, is_default } = req.body;
  if (!city) return res.status(400).json({ error: 'city is required.' });

  const makeDefault = is_default ? 1 : 0;
  const id = tx(() => {
    if (makeDefault) db.prepare('UPDATE address SET is_default = 0 WHERE customer_id = ?').run(cid);
    const info = db.prepare(`
      INSERT INTO address (label, city, state, postal_code, country, is_default, customer_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
      label || null, city, state || null, postal_code || null,
      country || 'Pakistan', makeDefault, cid);
    return Number(info.lastInsertRowid);
  });
  res.status(201).json({ address: db.prepare('SELECT * FROM address WHERE a_id = ?').get(id) });
});

// --- PUT /api/addresses/:id -------------------------------------------------
router.put('/:id', (req, res) => {
  const cid = req.session.user.user_id;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM address WHERE a_id = ? AND customer_id = ?').get(id, cid);
  if (!existing) return res.status(404).json({ error: 'Address not found.' });

  const f = { ...existing, ...req.body };
  db.prepare(`UPDATE address SET label=?, city=?, state=?, postal_code=?, country=? WHERE a_id=?`)
    .run(f.label, f.city, f.state, f.postal_code, f.country, id);
  res.json({ address: db.prepare('SELECT * FROM address WHERE a_id = ?').get(id) });
});

// --- PATCH /api/addresses/:id/default  (set as default) ---------------------
router.patch('/:id/default', (req, res) => {
  const cid = req.session.user.user_id;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM address WHERE a_id = ? AND customer_id = ?').get(id, cid);
  if (!existing) return res.status(404).json({ error: 'Address not found.' });

  tx(() => {
    db.prepare('UPDATE address SET is_default = 0 WHERE customer_id = ?').run(cid);
    db.prepare('UPDATE address SET is_default = 1 WHERE a_id = ?').run(id);
  });
  res.json({ ok: true });
});

// --- DELETE /api/addresses/:id ----------------------------------------------
router.delete('/:id', (req, res) => {
  const cid = req.session.user.user_id;
  const info = db.prepare('DELETE FROM address WHERE a_id = ? AND customer_id = ?')
    .run(Number(req.params.id), cid);
  if (info.changes === 0) return res.status(404).json({ error: 'Address not found.' });
  res.json({ ok: true });
});

module.exports = router;
