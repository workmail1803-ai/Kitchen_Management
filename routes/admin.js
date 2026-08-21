// ============================================================================
//  routes/admin.js
//   * Feature 9 - Admin analytics dashboard: KPIs, top-selling meals, revenue
//                 by category, cook performance, daily revenue, status/payment
//                 breakdowns (aggregate queries + the analytical views).
//   * User management: list, activate/deactivate, delete.
// ============================================================================
'use strict';

const express = require('express');
const { db } = require('../db/database');
const { requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireRole('admin'));

// --- GET /api/admin/analytics ----------------------------------------------
router.get('/analytics', (req, res) => {
  const kpis = db.prepare(`
    SELECT
      (SELECT COALESCE(SUM(total_amount),0) FROM orders WHERE payment_status='paid') AS total_revenue,
      (SELECT COUNT(*) FROM orders)                                                  AS total_orders,
      (SELECT COUNT(*) FROM orders WHERE payment_status='paid')                      AS paid_orders,
      (SELECT COUNT(*) FROM orders WHERE payment_status='pending')                   AS pending_payments,
      (SELECT COUNT(*) FROM users WHERE role='customer')                             AS total_customers,
      (SELECT COUNT(*) FROM meal)                                                    AS total_meals,
      (SELECT COUNT(*) FROM meal WHERE is_available=0)                               AS sold_out_meals,
      (SELECT ROUND(AVG(total_amount),2) FROM orders WHERE payment_status='paid')    AS avg_order_value
  `).get();

  const statusBreakdown  = db.prepare('SELECT order_status, COUNT(*) AS count FROM orders GROUP BY order_status').all();
  const paymentBreakdown = db.prepare(`
    SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(amount),0) AS total
    FROM payment WHERE payment_status='paid' GROUP BY payment_method`).all();

  res.json({
    kpis,
    topMeals:       db.prepare('SELECT * FROM v_top_selling_meals WHERE units_sold > 0 LIMIT 8').all(),
    revenueByCategory: db.prepare('SELECT * FROM v_revenue_by_category').all(),
    cookPerformance:   db.prepare('SELECT * FROM v_cook_performance').all(),
    dailyRevenue:      db.prepare('SELECT * FROM v_daily_revenue LIMIT 14').all(),
    statusBreakdown,
    paymentBreakdown,
  });
});

// --- GET /api/admin/users  (optional ?role= filter) -------------------------
router.get('/users', (req, res) => {
  const { role } = req.query;
  const rows = role
    ? db.prepare('SELECT user_id, full_name, email, phone_no, role, is_active, created_at FROM users WHERE role = ? ORDER BY user_id').all(role)
    : db.prepare('SELECT user_id, full_name, email, phone_no, role, is_active, created_at FROM users ORDER BY user_id').all();
  res.json({ users: rows });
});

// --- PATCH /api/admin/users/:id/active  (toggle activation) -----------------
router.patch('/users/:id/active', (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  if (id === req.session.user.user_id) return res.status(409).json({ error: 'You cannot deactivate yourself.' });
  const next = user.is_active ? 0 : 1;
  db.prepare('UPDATE users SET is_active = ? WHERE user_id = ?').run(next, id);
  res.json({ user_id: id, is_active: next });
});

// --- DELETE /api/admin/users/:id --------------------------------------------
router.delete('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  if (id === req.session.user.user_id) return res.status(409).json({ error: 'You cannot delete yourself.' });
  try {
    const info = db.prepare('DELETE FROM users WHERE user_id = ?').run(id);
    if (info.changes === 0) return res.status(404).json({ error: 'User not found.' });
    res.json({ ok: true });
  } catch (e) {
    res.status(409).json({ error: 'Cannot delete: this user has related records (orders, etc.). Deactivate instead.' });
  }
});

module.exports = router;
