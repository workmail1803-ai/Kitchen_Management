// ============================================================================
//  routes/orders.js
//   * Feature 2 - Place an order with multiple meals; total_amount is computed
//                 server-side from live prices (cart logic). Stock is validated
//                 and then decremented by triggers.
//   * Feature 3 - Order tracking (status timeline) for the customer.
//   * Customer order history, order detail, cancel, reorder.
// ============================================================================
'use strict';

const express = require('express');
const { db, tx } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Human-readable ordered pipeline used by the tracker.
const STATUS_FLOW = ['placed', 'preparing', 'ready', 'out_for_delivery', 'delivered'];

// Build the full detail object for one order (items + payment + delivery + review).
function loadOrder(orderId) {
  const order = db.prepare(`
    SELECT o.*, u.full_name AS customer_name, ks.full_name AS staff_name,
           dp.full_name AS rider_name,
           a.label AS addr_label, a.city AS addr_city, a.postal_code AS addr_postal
    FROM orders o
    JOIN users u ON u.user_id = o.customer_id
    LEFT JOIN users ks ON ks.user_id = o.kitchen_staff_id
    LEFT JOIN users dp ON dp.user_id = o.delivery_person_id
    LEFT JOIN address a ON a.a_id = o.address_id
    WHERE o.order_id = ?`).get(orderId);
  if (!order) return null;

  order.items = db.prepare(`
    SELECT oi.meal_id, m.name, oi.quantity, oi.unit_price,
           (oi.quantity * oi.unit_price) AS line_total, m.image_url
    FROM order_items oi JOIN meal m ON m.meal_id = oi.meal_id
    WHERE oi.order_id = ?`).all(orderId);
  order.payments = db.prepare('SELECT * FROM payment WHERE order_id = ? ORDER BY payment_id').all(orderId);
  order.delivery = db.prepare('SELECT * FROM delivery WHERE order_id = ?').get(orderId) || null;
  order.review = db.prepare('SELECT * FROM review WHERE order_id = ?').get(orderId) || null;
  return order;
}

// --- POST /api/orders  (customer places an order) ---------------------------
router.post('/', requireRole('customer'), (req, res) => {
  const customerId = req.session.user.user_id;
  const { items, address_id, payment_method } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'items array is required.' });
  }
  // Resolve delivery address (fall back to the customer's default).
  let addressId = address_id ? Number(address_id) : null;
  if (!addressId) {
    const def = db.prepare('SELECT a_id FROM address WHERE customer_id = ? AND is_default = 1').get(customerId);
    addressId = def ? def.a_id : null;
  } else {
    const owned = db.prepare('SELECT 1 FROM address WHERE a_id = ? AND customer_id = ?').get(addressId, customerId);
    if (!owned) return res.status(400).json({ error: 'Address does not belong to you.' });
  }

  try {
    const orderId = tx(() => {
      // 1. Validate availability + stock and price the cart from the DB.
      let total = 0;
      const priced = [];
      for (const it of items) {
        const qty = Number(it.quantity) || 0;
        if (qty <= 0) throw httpErr(400, 'Invalid quantity.');
        const meal = db.prepare('SELECT * FROM meal WHERE meal_id = ?').get(Number(it.meal_id));
        if (!meal) throw httpErr(404, `Meal ${it.meal_id} not found.`);
        if (!meal.is_available) throw httpErr(409, `"${meal.name}" is currently unavailable.`);
        if (meal.stock_quantity < qty) throw httpErr(409, `Only ${meal.stock_quantity} of "${meal.name}" left in stock.`);
        total += meal.price * qty;
        priced.push({ meal_id: meal.meal_id, quantity: qty, unit_price: meal.price });
      }

      // 2. Create the order header (fires trg_order_placed_notify).
      const info = db.prepare(`
        INSERT INTO orders (order_status, payment_status, total_amount, customer_id, address_id)
        VALUES ('placed', 'pending', ?, ?, ?)`).run(total, customerId, addressId);
      const oid = Number(info.lastInsertRowid);

      // 3. Create order lines (each fires trg_orderitem_decrement_stock).
      const insItem = db.prepare('INSERT INTO order_items (order_id, meal_id, quantity, unit_price) VALUES (?, ?, ?, ?)');
      for (const p of priced) insItem.run(oid, p.meal_id, p.quantity, p.unit_price);

      // 4. Create the (pending) delivery record - 1:1 with the order.
      db.prepare("INSERT INTO delivery (delivery_status, order_id) VALUES ('pending', ?)").run(oid);

      // 5. Create a pending payment record for the chosen method.
      if (payment_method) {
        db.prepare(`INSERT INTO payment (transaction_id, amount, payment_method, payment_status, order_id)
                    VALUES (?, ?, ?, 'pending', ?)`)
          .run('TXN' + Date.now() + oid, total, payment_method, oid);
      }
      return oid;
    });

    res.status(201).json({ order: loadOrder(orderId) });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
});

// --- GET /api/orders  (customer: own history; admin: all) -------------------
router.get('/', requireAuth, (req, res) => {
  const { role, user_id } = req.session.user;
  let rows;
  if (role === 'admin') {
    rows = db.prepare('SELECT * FROM v_order_details ORDER BY order_id DESC').all();
  } else if (role === 'customer') {
    rows = db.prepare(`
      SELECT o.order_id, o.order_date, o.order_status, o.payment_status, o.total_amount,
             (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.order_id) AS line_items
      FROM orders o WHERE o.customer_id = ? ORDER BY o.order_id DESC`).all(user_id);
  } else {
    return res.status(403).json({ error: 'Use your role dashboard to view orders.' });
  }
  res.json({ orders: rows });
});

// --- GET /api/orders/:id  (detail; owner / admin / staff / rider) -----------
router.get('/:id', requireAuth, (req, res) => {
  const order = loadOrder(Number(req.params.id));
  if (!order) return res.status(404).json({ error: 'Order not found.' });

  const { role, user_id } = req.session.user;
  const allowed =
    role === 'admin' ||
    (role === 'customer' && order.customer_id === user_id) ||
    (role === 'kitchen_staff') ||
    (role === 'delivery_person' && order.delivery_person_id === user_id);
  if (!allowed) return res.status(403).json({ error: 'Not allowed to view this order.' });

  res.json({ order });
});

// --- GET /api/orders/:id/track  (Feature 3: status timeline) ----------------
router.get('/:id/track', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (req.session.user.role === 'customer' && order.customer_id !== req.session.user.user_id) {
    return res.status(403).json({ error: 'Not allowed.' });
  }
  const delivery = db.prepare('SELECT * FROM delivery WHERE order_id = ?').get(id);

  const currentIndex = STATUS_FLOW.indexOf(order.order_status);
  const timeline = STATUS_FLOW.map((s, i) => ({
    status: s,
    done: order.order_status === 'cancelled' ? false : i <= currentIndex,
    current: s === order.order_status,
  }));

  res.json({
    order_id: id,
    order_status: order.order_status,
    payment_status: order.payment_status,
    cancelled: order.order_status === 'cancelled',
    timeline,
    delivery,
  });
});

// --- PATCH /api/orders/:id/cancel  (customer, before it ships) --------------
router.patch('/:id/cancel', requireRole('customer'), (req, res) => {
  const id = Number(req.params.id);
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ? AND customer_id = ?')
    .get(id, req.session.user.user_id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (['out_for_delivery', 'delivered', 'cancelled'].includes(order.order_status)) {
    return res.status(409).json({ error: `Cannot cancel an order that is "${order.order_status}".` });
  }

  tx(() => {
    // Restore stock by removing the order lines (fires trg_orderitem_restore_stock).
    db.prepare('DELETE FROM order_items WHERE order_id = ?').run(id);
    db.prepare("UPDATE orders SET order_status = 'cancelled' WHERE order_id = ?").run(id);
    db.prepare("UPDATE delivery SET delivery_status = 'failed' WHERE order_id = ?").run(id);
    // Refund note on any paid payment.
    db.prepare("UPDATE payment SET payment_status = 'refunded' WHERE order_id = ? AND payment_status = 'paid'").run(id);
  });
  res.json({ order: loadOrder(id) });
});

// helper to make an error object carrying an HTTP status
function httpErr(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

module.exports = router;
