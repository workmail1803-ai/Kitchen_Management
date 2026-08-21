// ============================================================================
//  routes/kitchen.js  -  Feature 4: Kitchen-staff dashboard.
//   * View the live incoming-order queue with line items.
//   * Accept an order (claim it) and move it through preparing -> ready.
//   * Dashboard summary counters.
//  (Cook management lives in routes/cooks.js.)
// ============================================================================
'use strict';

const express = require('express');
const { db } = require('../db/database');
const { requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireRole('kitchen_staff', 'admin'));

// Attach the line items to a list of order rows.
function withItems(orders) {
  const stmt = db.prepare(`
    SELECT m.name, oi.quantity, m.cook_id, ck.name AS cook_name
    FROM order_items oi JOIN meal m ON m.meal_id = oi.meal_id
    LEFT JOIN cook ck ON ck.cook_id = m.cook_id
    WHERE oi.order_id = ?`);
  for (const o of orders) o.items = stmt.all(o.order_id);
  return orders;
}

// --- GET /api/kitchen/queue  (active, not-yet-shipped orders) ---------------
router.get('/queue', (req, res) => {
  const rows = db.prepare(`
    SELECT o.order_id, o.order_date, o.order_status, o.payment_status, o.total_amount,
           u.full_name AS customer_name, ks.full_name AS staff_name, a.city AS city
    FROM orders o
    JOIN users u ON u.user_id = o.customer_id
    LEFT JOIN users ks ON ks.user_id = o.kitchen_staff_id
    LEFT JOIN address a ON a.a_id = o.address_id
    WHERE o.order_status IN ('placed','preparing','ready')
    ORDER BY
      CASE o.order_status WHEN 'placed' THEN 0 WHEN 'preparing' THEN 1 ELSE 2 END,
      o.order_id`).all();
  res.json({ orders: withItems(rows) });
});

// --- GET /api/kitchen/history  (everything, most recent first) --------------
router.get('/history', (req, res) => {
  res.json({ orders: db.prepare('SELECT * FROM v_order_details ORDER BY order_id DESC').all() });
});

// --- GET /api/kitchen/summary  (dashboard counters) -------------------------
router.get('/summary', (req, res) => {
  const summary = db.prepare(`
    SELECT
      SUM(order_status = 'placed')            AS new_orders,
      SUM(order_status = 'preparing')         AS preparing,
      SUM(order_status = 'ready')             AS ready,
      SUM(order_status = 'out_for_delivery')  AS out_for_delivery,
      SUM(order_status = 'delivered')         AS delivered_total
    FROM orders`).get();
  const lowStock = db.prepare(
    'SELECT meal_id, name, stock_quantity, is_available FROM meal WHERE stock_quantity <= 10 ORDER BY stock_quantity'
  ).all();
  res.json({ summary, lowStock });
});

// --- PATCH /api/kitchen/orders/:id/accept  (claim + start preparing) --------
router.patch('/orders/:id/accept', (req, res) => {
  const id = Number(req.params.id);
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (order.order_status !== 'placed') {
    return res.status(409).json({ error: `Order is already "${order.order_status}".` });
  }
  db.prepare(`UPDATE orders SET kitchen_staff_id = ?, order_status = 'preparing' WHERE order_id = ?`)
    .run(req.session.user.user_id, id);   // status change fires the notify trigger
  res.json({ order: db.prepare('SELECT * FROM orders WHERE order_id = ?').get(id) });
});

// --- PATCH /api/kitchen/orders/:id/status  (preparing -> ready, etc.) -------
router.patch('/orders/:id/status', (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body;
  const allowed = ['preparing', 'ready', 'cancelled'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Kitchen can set status to: ' + allowed.join(', ') });
  }
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (['delivered', 'out_for_delivery'].includes(order.order_status)) {
    return res.status(409).json({ error: `Order already "${order.order_status}"; kitchen can no longer change it.` });
  }
  db.prepare('UPDATE orders SET order_status = ? WHERE order_id = ?').run(status, id);
  res.json({ order: db.prepare('SELECT * FROM orders WHERE order_id = ?').get(id) });
});

module.exports = router;
