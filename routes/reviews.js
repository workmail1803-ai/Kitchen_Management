// ============================================================================
//  routes/reviews.js
//   * Feature 8  - Review & rating, allowed ONLY after an order is delivered,
//                  one review per order.
//   * Feature 13 - Rating-based meal recommendations: suggest available meals
//                  from the categories the customer rated highly and hasn't
//                  tried yet (falls back to top-rated meals for new customers).
// ============================================================================
'use strict';

const express = require('express');
const { db } = require('../db/database');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

// --- GET /api/reviews  (recent public reviews - used on the landing page) ---
router.get('/', (req, res) => {
  res.json({ reviews: db.prepare(`
    SELECT r.rating, r.comment, r.created_at, u.full_name AS customer_name
    FROM review r JOIN users u ON u.user_id = r.customer_id
    ORDER BY r.created_at DESC LIMIT 10`).all() });
});

// --- GET /api/reviews/reviewable  (delivered orders not yet reviewed) -------
router.get('/reviewable', requireRole('customer'), (req, res) => {
  res.json({ orders: db.prepare(`
    SELECT o.order_id, o.order_date, o.total_amount
    FROM orders o
    WHERE o.customer_id = ? AND o.order_status = 'delivered'
      AND NOT EXISTS (SELECT 1 FROM review r WHERE r.order_id = o.order_id)
    ORDER BY o.order_id DESC`).all(req.session.user.user_id) });
});

// --- GET /api/reviews/my  (customer's own reviews) --------------------------
router.get('/my', requireRole('customer'), (req, res) => {
  res.json({ reviews: db.prepare(`
    SELECT r.*, o.total_amount FROM review r JOIN orders o ON o.order_id = r.order_id
    WHERE r.customer_id = ? ORDER BY r.created_at DESC`).all(req.session.user.user_id) });
});

// --- POST /api/reviews  (create - only after delivery) ----------------------
router.post('/', requireRole('customer'), (req, res) => {
  const uid = req.session.user.user_id;
  const orderId = Number(req.body.order_id);
  const rating = Number(req.body.rating);
  const comment = req.body.comment || null;

  if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'rating must be 1-5.' });

  const order = db.prepare('SELECT * FROM orders WHERE order_id = ? AND customer_id = ?').get(orderId, uid);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (order.order_status !== 'delivered') {
    return res.status(409).json({ error: 'You can only review an order after it is delivered.' });
  }
  const dup = db.prepare('SELECT 1 FROM review WHERE order_id = ?').get(orderId);
  if (dup) return res.status(409).json({ error: 'This order has already been reviewed.' });

  const info = db.prepare('INSERT INTO review (rating, comment, customer_id, order_id) VALUES (?, ?, ?, ?)')
    .run(rating, comment, uid, orderId);
  res.status(201).json({ review: db.prepare('SELECT * FROM review WHERE reviewer_id = ?').get(Number(info.lastInsertRowid)) });
});

// --- PUT /api/reviews/:id  (edit own review) --------------------------------
router.put('/:id', requireRole('customer'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM review WHERE reviewer_id = ? AND customer_id = ?').get(id, req.session.user.user_id);
  if (!existing) return res.status(404).json({ error: 'Review not found.' });
  const rating = req.body.rating != null ? Number(req.body.rating) : existing.rating;
  if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'rating must be 1-5.' });
  db.prepare('UPDATE review SET rating = ?, comment = ? WHERE reviewer_id = ?')
    .run(rating, req.body.comment != null ? req.body.comment : existing.comment, id);
  res.json({ review: db.prepare('SELECT * FROM review WHERE reviewer_id = ?').get(id) });
});

// --- DELETE /api/reviews/:id  (delete own review) ---------------------------
router.delete('/:id', requireRole('customer'), (req, res) => {
  const info = db.prepare('DELETE FROM review WHERE reviewer_id = ? AND customer_id = ?')
    .run(Number(req.params.id), req.session.user.user_id);
  if (info.changes === 0) return res.status(404).json({ error: 'Review not found.' });
  res.json({ ok: true });
});

// --- GET /api/recommendations  (Feature 13) ---------------------------------
router.get('/recommendations', requireRole('customer'), (req, res) => {
  const uid = req.session.user.user_id;

  // Categories the customer rated >= 4, ranked by their average given rating.
  const likedCats = db.prepare(`
    SELECT m.category_id, AVG(r.rating) AS score
    FROM review r
    JOIN order_items oi ON oi.order_id = r.order_id
    JOIN meal m ON m.meal_id = oi.meal_id
    WHERE r.customer_id = ? AND r.rating >= 4 AND m.category_id IS NOT NULL
    GROUP BY m.category_id
    ORDER BY score DESC`).all(uid);

  let recommendations;
  let basis;
  if (likedCats.length > 0) {
    basis = 'based on categories you rated highly';
    const catIds = likedCats.map(c => c.category_id);
    const placeholders = catIds.map(() => '?').join(',');
    recommendations = db.prepare(`
      SELECT m.meal_id, m.name, m.price, m.image_url, c.name AS category_name,
             (SELECT ROUND(AVG(r.rating),2) FROM review r
                JOIN order_items oi ON oi.order_id = r.order_id
               WHERE oi.meal_id = m.meal_id) AS avg_rating
      FROM meal m
      LEFT JOIN meal_category c ON c.category_id = m.category_id
      WHERE m.is_available = 1
        AND m.category_id IN (${placeholders})
        AND m.meal_id NOT IN (
          SELECT oi.meal_id FROM order_items oi
          JOIN orders o ON o.order_id = oi.order_id
          WHERE o.customer_id = ?)
      ORDER BY avg_rating DESC, m.name
      LIMIT 6`).all(...catIds, uid);
  }

  // Fallback / top-up: highest-rated & most popular available meals.
  if (!recommendations || recommendations.length === 0) {
    basis = likedCats.length ? 'popular picks you have not tried' : 'top-rated meals to get you started';
    recommendations = db.prepare(`
      SELECT m.meal_id, m.name, m.price, m.image_url, c.name AS category_name,
             (SELECT ROUND(AVG(r.rating),2) FROM review r
                JOIN order_items oi ON oi.order_id = r.order_id
               WHERE oi.meal_id = m.meal_id) AS avg_rating,
             (SELECT COALESCE(SUM(oi.quantity),0) FROM order_items oi WHERE oi.meal_id = m.meal_id) AS units_sold
      FROM meal m
      LEFT JOIN meal_category c ON c.category_id = m.category_id
      WHERE m.is_available = 1
      ORDER BY avg_rating DESC, units_sold DESC
      LIMIT 6`).all();
  }

  res.json({ basis, recommendations });
});

module.exports = router;
