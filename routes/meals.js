// ============================================================================
//  routes/meals.js
//   * Feature 1  - Browse meals by category with search + filters
//                  (price range, availability, sorting).
//   * Meal CRUD  (admin) and category CRUD (admin).
//   * Feature 12 - manual restock endpoint that demonstrates the auto-toggle.
// ============================================================================
'use strict';

const express = require('express');
const { db } = require('../db/database');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

// --- GET /api/meals  (browse / search / filter) -----------------------------
// Query params: q, category (id), min_price, max_price, available (0/1),
//               sort (price_asc|price_desc|rating|popular), include_unavailable
router.get('/meals', (req, res) => {
  const { q, category, min_price, max_price, available, sort } = req.query;

  // Build a parameterized WHERE clause dynamically and safely.
  const where = [];
  const params = [];

  if (q) { where.push('(m.name LIKE ? OR m.description LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
  if (category) { where.push('m.category_id = ?'); params.push(Number(category)); }
  if (min_price) { where.push('m.price >= ?'); params.push(Number(min_price)); }
  if (max_price) { where.push('m.price <= ?'); params.push(Number(max_price)); }
  if (available === '1') where.push('m.is_available = 1');
  else if (available === '0') where.push('m.is_available = 0');

  let orderBy = 'm.name ASC';
  if (sort === 'price_asc') orderBy = 'm.price ASC';
  else if (sort === 'price_desc') orderBy = 'm.price DESC';
  else if (sort === 'rating') orderBy = 'avg_rating DESC, m.name ASC';
  else if (sort === 'popular') orderBy = 'units_sold DESC, m.name ASC';

  const sql = `
    SELECT  m.meal_id, m.name, m.description, m.price, m.image_url,
            m.is_available, m.stock_quantity, m.category_id, m.cook_id,
            c.name  AS category_name,
            ck.name AS cook_name,
            (SELECT ROUND(AVG(r.rating),2) FROM review r
               JOIN order_items oi ON oi.order_id = r.order_id
              WHERE oi.meal_id = m.meal_id)             AS avg_rating,
            (SELECT COALESCE(SUM(oi.quantity),0) FROM order_items oi
              WHERE oi.meal_id = m.meal_id)             AS units_sold
    FROM    meal m
    LEFT JOIN meal_category c ON c.category_id = m.category_id
    LEFT JOIN cook ck         ON ck.cook_id = m.cook_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${orderBy}
  `;
  res.json({ meals: db.prepare(sql).all(...params) });
});

// --- GET /api/meals/:id -----------------------------------------------------
router.get('/meals/:id', (req, res) => {
  const meal = db.prepare(`
    SELECT m.*, c.name AS category_name, ck.name AS cook_name
    FROM meal m
    LEFT JOIN meal_category c ON c.category_id = m.category_id
    LEFT JOIN cook ck ON ck.cook_id = m.cook_id
    WHERE m.meal_id = ?`).get(Number(req.params.id));
  if (!meal) return res.status(404).json({ error: 'Meal not found.' });

  meal.reviews = db.prepare(`
    SELECT r.rating, r.comment, r.created_at, u.full_name AS customer_name
    FROM review r
    JOIN order_items oi ON oi.order_id = r.order_id
    JOIN users u ON u.user_id = r.customer_id
    WHERE oi.meal_id = ?
    ORDER BY r.created_at DESC`).all(Number(req.params.id));
  res.json({ meal });
});

// --- POST /api/meals  (admin: create) ---------------------------------------
router.post('/meals', requireRole('admin'), (req, res) => {
  const { name, description, price, image_url, stock_quantity, category_id, cook_id } = req.body;
  if (!name || price == null) return res.status(400).json({ error: 'name and price are required.' });
  if (Number(price) < 0) return res.status(400).json({ error: 'price must be >= 0.' });

  const info = db.prepare(`
    INSERT INTO meal (name, description, price, image_url, stock_quantity, category_id, cook_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    name, description || null, Number(price), image_url || null,
    stock_quantity != null ? Number(stock_quantity) : 100,
    category_id || null, cook_id || null);
  res.status(201).json({ meal: db.prepare('SELECT * FROM meal WHERE meal_id = ?').get(Number(info.lastInsertRowid)) });
});

// --- PUT /api/meals/:id  (admin: update) ------------------------------------
router.put('/meals/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM meal WHERE meal_id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Meal not found.' });

  const f = { ...existing, ...req.body };
  db.prepare(`
    UPDATE meal SET name=?, description=?, price=?, image_url=?, is_available=?,
                    stock_quantity=?, category_id=?, cook_id=?
    WHERE meal_id=?`).run(
    f.name, f.description, Number(f.price), f.image_url,
    f.is_available ? 1 : 0, Number(f.stock_quantity),
    f.category_id || null, f.cook_id || null, id);
  res.json({ meal: db.prepare('SELECT * FROM meal WHERE meal_id = ?').get(id) });
});

// --- DELETE /api/meals/:id  (admin) -----------------------------------------
router.delete('/meals/:id', requireRole('admin'), (req, res) => {
  try {
    const info = db.prepare('DELETE FROM meal WHERE meal_id = ?').run(Number(req.params.id));
    if (info.changes === 0) return res.status(404).json({ error: 'Meal not found.' });
    res.json({ ok: true });
  } catch (e) {
    // FK RESTRICT: meal is referenced by an existing order line.
    res.status(409).json({ error: 'Cannot delete: this meal appears in existing orders. Set it unavailable instead.' });
  }
});

// --- PATCH /api/meals/:id/restock  (admin/kitchen_staff) --------------------
// Demonstrates Feature 12: setting stock back above 0 auto-flips availability.
router.patch('/meals/:id/restock', requireRole('admin', 'kitchen_staff'), (req, res) => {
  const id = Number(req.params.id);
  const qty = Number(req.body.quantity);
  if (!Number.isFinite(qty)) return res.status(400).json({ error: 'quantity (number) required.' });

  const meal = db.prepare('SELECT * FROM meal WHERE meal_id = ?').get(id);
  if (!meal) return res.status(404).json({ error: 'Meal not found.' });

  // Setting stock_quantity fires trg_meal_restock / trg_meal_soldout automatically.
  db.prepare('UPDATE meal SET stock_quantity = ? WHERE meal_id = ?').run(Math.max(0, qty), id);
  res.json({ meal: db.prepare('SELECT meal_id, name, stock_quantity, is_available FROM meal WHERE meal_id = ?').get(id) });
});

// ============================ CATEGORIES ====================================

// --- GET /api/categories ----------------------------------------------------
router.get('/categories', (req, res) => {
  res.json({ categories: db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM meal m WHERE m.category_id = c.category_id) AS meal_count
    FROM meal_category c ORDER BY c.name`).all() });
});

// --- POST /api/categories  (admin) ------------------------------------------
router.post('/categories', requireRole('admin'), (req, res) => {
  const { name, description } = req.body;
  if (!name) return res.status(400).json({ error: 'name required.' });
  try {
    const info = db.prepare('INSERT INTO meal_category (name, description) VALUES (?, ?)').run(name, description || null);
    res.status(201).json({ category: db.prepare('SELECT * FROM meal_category WHERE category_id = ?').get(Number(info.lastInsertRowid)) });
  } catch (e) {
    res.status(409).json({ error: 'A category with that name already exists.' });
  }
});

// --- PUT /api/categories/:id  (admin) ---------------------------------------
router.put('/categories/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM meal_category WHERE category_id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Category not found.' });
  const f = { ...existing, ...req.body };
  db.prepare('UPDATE meal_category SET name=?, description=? WHERE category_id=?').run(f.name, f.description, id);
  res.json({ category: db.prepare('SELECT * FROM meal_category WHERE category_id = ?').get(id) });
});

// --- DELETE /api/categories/:id  (admin) ------------------------------------
router.delete('/categories/:id', requireRole('admin'), (req, res) => {
  const info = db.prepare('DELETE FROM meal_category WHERE category_id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Category not found.' });
  res.json({ ok: true });
});

module.exports = router;
