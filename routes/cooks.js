// ============================================================================
//  routes/cooks.js  -  Feature 5: Cook shift & workload management.
//   * CRUD for cooks (name, shift, kitchen) and their multiple contact numbers.
//   * Assign meals to cooks (workload); view per-cook workload from a view.
//   * Kitchen (building) listing + CRUD for admins.
// ============================================================================
'use strict';

const express = require('express');
const { db, tx } = require('../db/database');
const { requireRole } = require('../middleware/auth');

const router = express.Router();
const staffOrAdmin = requireRole('kitchen_staff', 'admin');

// ------------------------------- COOKS --------------------------------------

// --- GET /api/cooks  (with workload + contacts) -----------------------------
router.get('/cooks', staffOrAdmin, (req, res) => {
  const cooks = db.prepare(`
    SELECT cp.cook_id, cp.cook_name AS name, cp.shift_timing, cp.kitchen_name,
           ck.kitchen_id, cp.meals_assigned, cp.units_prepared, cp.revenue_generated
    FROM v_cook_performance cp
    JOIN cook ck ON ck.cook_id = cp.cook_id
    ORDER BY cp.units_prepared DESC`).all();
  const contactStmt = db.prepare('SELECT contact_no FROM cook_contact WHERE cook_id = ?');
  for (const c of cooks) c.contacts = contactStmt.all(c.cook_id).map(r => r.contact_no);
  res.json({ cooks });
});

// --- GET /api/cooks/:id  (detail + assigned meals) --------------------------
router.get('/cooks/:id', staffOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const cook = db.prepare(`
    SELECT ck.*, k.name AS kitchen_name FROM cook ck
    LEFT JOIN kitchen k ON k.kitchen_id = ck.kitchen_id WHERE ck.cook_id = ?`).get(id);
  if (!cook) return res.status(404).json({ error: 'Cook not found.' });
  cook.contacts = db.prepare('SELECT contact_no FROM cook_contact WHERE cook_id = ?').all(id).map(r => r.contact_no);
  cook.meals = db.prepare('SELECT meal_id, name, price, is_available FROM meal WHERE cook_id = ?').all(id);
  res.json({ cook });
});

// --- POST /api/cooks  (create cook + optional contacts) ---------------------
router.post('/cooks', staffOrAdmin, (req, res) => {
  const { name, shift_timing, kitchen_id, contacts } = req.body;
  if (!name || !kitchen_id) return res.status(400).json({ error: 'name and kitchen_id are required.' });
  if (shift_timing && !['morning', 'evening', 'night'].includes(shift_timing)) {
    return res.status(400).json({ error: 'shift_timing must be morning, evening or night.' });
  }
  const id = tx(() => {
    const info = db.prepare('INSERT INTO cook (name, shift_timing, kitchen_id) VALUES (?, ?, ?)')
      .run(name, shift_timing || null, Number(kitchen_id));
    const cid = Number(info.lastInsertRowid);
    if (Array.isArray(contacts)) {
      const ins = db.prepare('INSERT OR IGNORE INTO cook_contact (cook_id, contact_no) VALUES (?, ?)');
      for (const c of contacts) if (c) ins.run(cid, c);
    }
    return cid;
  });
  res.status(201).json({ cook: db.prepare('SELECT * FROM cook WHERE cook_id = ?').get(id) });
});

// --- PUT /api/cooks/:id  (update shift / kitchen / name) --------------------
router.put('/cooks/:id', staffOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM cook WHERE cook_id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Cook not found.' });
  const f = { ...existing, ...req.body };
  if (f.shift_timing && !['morning', 'evening', 'night'].includes(f.shift_timing)) {
    return res.status(400).json({ error: 'shift_timing must be morning, evening or night.' });
  }
  db.prepare('UPDATE cook SET name=?, shift_timing=?, kitchen_id=? WHERE cook_id=?')
    .run(f.name, f.shift_timing || null, Number(f.kitchen_id), id);
  res.json({ cook: db.prepare('SELECT * FROM cook WHERE cook_id = ?').get(id) });
});

// --- DELETE /api/cooks/:id --------------------------------------------------
router.delete('/cooks/:id', staffOrAdmin, (req, res) => {
  const info = db.prepare('DELETE FROM cook WHERE cook_id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Cook not found.' });
  res.json({ ok: true });
});

// --- POST /api/cooks/:id/contacts  (add a phone number) ---------------------
router.post('/cooks/:id/contacts', staffOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { contact_no } = req.body;
  if (!contact_no) return res.status(400).json({ error: 'contact_no required.' });
  if (!db.prepare('SELECT 1 FROM cook WHERE cook_id = ?').get(id)) {
    return res.status(404).json({ error: 'Cook not found.' });
  }
  db.prepare('INSERT OR IGNORE INTO cook_contact (cook_id, contact_no) VALUES (?, ?)').run(id, contact_no);
  res.status(201).json({ contacts: db.prepare('SELECT contact_no FROM cook_contact WHERE cook_id = ?').all(id).map(r => r.contact_no) });
});

// --- DELETE /api/cooks/:id/contacts  (remove a phone number) ----------------
router.delete('/cooks/:id/contacts', staffOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { contact_no } = req.body;
  db.prepare('DELETE FROM cook_contact WHERE cook_id = ? AND contact_no = ?').run(id, contact_no);
  res.json({ ok: true });
});

// --- PATCH /api/cooks/assign-meal  (assign a cook to prepare a meal) --------
// Feature 5: distribute meals to cooks. Warns if the meal is already assigned.
router.patch('/cooks/assign-meal', staffOrAdmin, (req, res) => {
  const mealId = Number(req.body.meal_id);
  const cookId = req.body.cook_id == null ? null : Number(req.body.cook_id);
  const meal = db.prepare('SELECT * FROM meal WHERE meal_id = ?').get(mealId);
  if (!meal) return res.status(404).json({ error: 'Meal not found.' });
  if (cookId && !db.prepare('SELECT 1 FROM cook WHERE cook_id = ?').get(cookId)) {
    return res.status(404).json({ error: 'Cook not found.' });
  }
  db.prepare('UPDATE meal SET cook_id = ? WHERE meal_id = ?').run(cookId, mealId);
  res.json({ meal: db.prepare('SELECT meal_id, name, cook_id FROM meal WHERE meal_id = ?').get(mealId) });
});

// ------------------------------ KITCHENS ------------------------------------

// --- GET /api/kitchens ------------------------------------------------------
router.get('/kitchens', staffOrAdmin, (req, res) => {
  res.json({ kitchens: db.prepare(`
    SELECT k.*, (SELECT COUNT(*) FROM cook c WHERE c.kitchen_id = k.kitchen_id) AS cook_count
    FROM kitchen k ORDER BY k.name`).all() });
});

// --- POST /api/kitchens  (admin) --------------------------------------------
router.post('/kitchens', requireRole('admin'), (req, res) => {
  const { name, address, capacity } = req.body;
  if (!name) return res.status(400).json({ error: 'name required.' });
  const info = db.prepare('INSERT INTO kitchen (name, address, capacity) VALUES (?, ?, ?)')
    .run(name, address || null, Number(capacity) || 0);
  res.status(201).json({ kitchen: db.prepare('SELECT * FROM kitchen WHERE kitchen_id = ?').get(Number(info.lastInsertRowid)) });
});

// --- PUT /api/kitchens/:id  (admin) -----------------------------------------
router.put('/kitchens/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM kitchen WHERE kitchen_id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kitchen not found.' });
  const f = { ...existing, ...req.body };
  db.prepare('UPDATE kitchen SET name=?, address=?, capacity=? WHERE kitchen_id=?')
    .run(f.name, f.address, Number(f.capacity) || 0, id);
  res.json({ kitchen: db.prepare('SELECT * FROM kitchen WHERE kitchen_id = ?').get(id) });
});

// --- DELETE /api/kitchens/:id  (admin) --------------------------------------
router.delete('/kitchens/:id', requireRole('admin'), (req, res) => {
  const info = db.prepare('DELETE FROM kitchen WHERE kitchen_id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Kitchen not found.' });
  res.json({ ok: true });
});

module.exports = router;
