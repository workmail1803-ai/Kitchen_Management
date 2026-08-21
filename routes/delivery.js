// ============================================================================
//  routes/delivery.js  -  Feature 6: Delivery assignment system.
//   * Kitchen/admin assign a rider to a "ready" order (manual or auto).
//   * Riders see their jobs and update pickup / delivered timestamps, which
//     drive the order status (out_for_delivery -> delivered).
// ============================================================================
'use strict';

const express = require('express');
const { db, tx } = require('../db/database');
const { requireRole } = require('../middleware/auth');

const router = express.Router();
const dispatcher = requireRole('kitchen_staff', 'admin');
const rider = requireRole('delivery_person');

const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

// --- GET /api/delivery/riders  (list riders + current active load) ----------
router.get('/riders', dispatcher, (req, res) => {
  res.json({ riders: db.prepare(`
    SELECT u.user_id, u.full_name, dp.is_available,
           (SELECT COUNT(*) FROM orders o
             WHERE o.delivery_person_id = u.user_id
               AND o.order_status = 'out_for_delivery') AS active_jobs
    FROM delivery_person dp JOIN users u ON u.user_id = dp.user_id
    WHERE u.is_active = 1
    ORDER BY active_jobs, u.full_name`).all() });
});

// --- GET /api/delivery/unassigned  (ready orders needing a rider) -----------
router.get('/unassigned', dispatcher, (req, res) => {
  res.json({ orders: db.prepare(`
    SELECT o.order_id, o.total_amount, u.full_name AS customer_name,
           a.city, a.label AS addr_label, d.delivery_status
    FROM orders o
    JOIN users u ON u.user_id = o.customer_id
    LEFT JOIN address a ON a.a_id = o.address_id
    LEFT JOIN delivery d ON d.order_id = o.order_id
    WHERE o.order_status = 'ready' AND o.delivery_person_id IS NULL
    ORDER BY o.order_id`).all() });
});

// --- PATCH /api/delivery/assign  (manual assignment) ------------------------
router.patch('/assign', dispatcher, (req, res) => {
  const orderId = Number(req.body.order_id);
  const riderId = Number(req.body.delivery_person_id);
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (order.order_status !== 'ready') {
    return res.status(409).json({ error: `Order must be "ready" before dispatch (it is "${order.order_status}").` });
  }
  if (!db.prepare('SELECT 1 FROM delivery_person WHERE user_id = ?').get(riderId)) {
    return res.status(404).json({ error: 'Delivery person not found.' });
  }
  assign(orderId, riderId);
  res.json({ ok: true, order: db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId) });
});

// --- PATCH /api/delivery/auto-assign/:orderId  (pick least-busy rider) ------
router.patch('/auto-assign/:orderId', dispatcher, (req, res) => {
  const orderId = Number(req.params.orderId);
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (order.order_status !== 'ready') {
    return res.status(409).json({ error: `Order must be "ready" before dispatch (it is "${order.order_status}").` });
  }
  // Choose the available rider with the fewest active jobs.
  const chosen = db.prepare(`
    SELECT u.user_id, u.full_name,
           (SELECT COUNT(*) FROM orders o WHERE o.delivery_person_id = u.user_id
              AND o.order_status = 'out_for_delivery') AS active_jobs
    FROM delivery_person dp JOIN users u ON u.user_id = dp.user_id
    WHERE dp.is_available = 1 AND u.is_active = 1
    ORDER BY active_jobs, u.user_id LIMIT 1`).get();
  if (!chosen) return res.status(409).json({ error: 'No available riders right now.' });
  assign(orderId, chosen.user_id);
  res.json({ ok: true, assigned_to: chosen.full_name, order: db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId) });
});

// shared assignment logic
function assign(orderId, riderId) {
  tx(() => {
    db.prepare('UPDATE orders SET delivery_person_id = ? WHERE order_id = ?').run(riderId, orderId);
    db.prepare(`UPDATE delivery SET delivery_status = 'assigned', assigned_at = ? WHERE order_id = ?`)
      .run(now(), orderId);
    // Notify the rider (manual insert; not a trigger event).
    db.prepare(`INSERT INTO notification (title, message, recipient_user_id)
                VALUES ('New delivery assigned', 'You have been assigned order #' || ? || '.', ?)`)
      .run(orderId, riderId);
  });
}

// --- GET /api/delivery/mine  (rider's active + past jobs) -------------------
router.get('/mine', rider, (req, res) => {
  const uid = req.session.user.user_id;
  res.json({ orders: db.prepare(`
    SELECT o.order_id, o.order_status, o.total_amount,
           u.full_name AS customer_name, u.phone_no AS customer_phone,
           a.city, a.label AS addr_label, a.postal_code,
           d.delivery_status, d.assigned_at, d.picked_up_at, d.delivery_at
    FROM orders o
    JOIN users u ON u.user_id = o.customer_id
    LEFT JOIN address a ON a.a_id = o.address_id
    LEFT JOIN delivery d ON d.order_id = o.order_id
    WHERE o.delivery_person_id = ?
    ORDER BY
      CASE o.order_status WHEN 'ready' THEN 0 WHEN 'out_for_delivery' THEN 1 ELSE 2 END,
      o.order_id DESC`).all(uid) });
});

// --- PATCH /api/delivery/:orderId/pickup  (rider picked the order up) -------
router.patch('/:orderId/pickup', rider, (req, res) => {
  const uid = req.session.user.user_id;
  const orderId = Number(req.params.orderId);
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ? AND delivery_person_id = ?').get(orderId, uid);
  if (!order) return res.status(404).json({ error: 'Order not assigned to you.' });
  if (order.order_status !== 'ready') {
    return res.status(409).json({ error: `Order is "${order.order_status}", cannot pick up.` });
  }
  tx(() => {
    db.prepare(`UPDATE delivery SET delivery_status = 'picked_up', picked_up_at = ? WHERE order_id = ?`).run(now(), orderId);
    db.prepare(`UPDATE orders SET order_status = 'out_for_delivery' WHERE order_id = ?`).run(orderId);
  });
  res.json({ ok: true });
});

// --- PATCH /api/delivery/:orderId/delivered  (rider completed delivery) -----
router.patch('/:orderId/delivered', rider, (req, res) => {
  const uid = req.session.user.user_id;
  const orderId = Number(req.params.orderId);
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ? AND delivery_person_id = ?').get(orderId, uid);
  if (!order) return res.status(404).json({ error: 'Order not assigned to you.' });
  if (order.order_status !== 'out_for_delivery') {
    return res.status(409).json({ error: `Order is "${order.order_status}", cannot mark delivered.` });
  }
  tx(() => {
    db.prepare(`UPDATE delivery SET delivery_status = 'delivered', delivery_at = ? WHERE order_id = ?`).run(now(), orderId);
    db.prepare(`UPDATE orders SET order_status = 'delivered' WHERE order_id = ?`).run(orderId);
  });
  res.json({ ok: true });
});

module.exports = router;
