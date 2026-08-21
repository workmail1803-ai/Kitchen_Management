// ============================================================================
//  routes/payments.js  -  Feature 7: Payment processing simulation.
//   * Customer pays for an order; the gateway result is simulated (paid/failed).
//   * A 'paid' result triggers order-status propagation + a notification
//     (see trg_payment_paid_* in triggers.sql). Full transaction logging.
//   * Admin can refund. Payment history for customer/admin.
// ============================================================================
'use strict';

const express = require('express');
const { db, tx } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const newTxnId = () => 'TXN' + Date.now() + Math.floor(Math.random() * 1000);

// --- POST /api/payments/pay  (customer processes a payment) -----------------
// body: { order_id, payment_method?, outcome? }  outcome = 'paid' | 'failed'
router.post('/pay', requireRole('customer'), (req, res) => {
  const uid = req.session.user.user_id;
  const orderId = Number(req.body.order_id);
  const method = req.body.payment_method || 'card';
  const outcome = req.body.outcome === 'failed' ? 'failed' : 'paid';

  const order = db.prepare('SELECT * FROM orders WHERE order_id = ? AND customer_id = ?').get(orderId, uid);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (order.payment_status === 'paid') return res.status(409).json({ error: 'Order is already paid.' });
  if (order.order_status === 'cancelled') return res.status(409).json({ error: 'Order was cancelled.' });

  const result = tx(() => {
    // Reuse an existing pending payment row if present, else create one.
    let pay = db.prepare("SELECT * FROM payment WHERE order_id = ? AND payment_status = 'pending' ORDER BY payment_id LIMIT 1").get(orderId);
    if (pay) {
      db.prepare(`UPDATE payment SET payment_method = ?, payment_status = ?, transaction_id = ?, paid_at = ?
                  WHERE payment_id = ?`)
        .run(method, outcome, newTxnId(), outcome === 'paid' ? now() : null, pay.payment_id);
      // The UPDATE ... OF payment_status trigger propagates 'paid' to the order.
    } else {
      db.prepare(`INSERT INTO payment (transaction_id, amount, payment_method, payment_status, paid_at, order_id)
                  VALUES (?, ?, ?, ?, ?, ?)`)
        .run(newTxnId(), order.total_amount, method, outcome, outcome === 'paid' ? now() : null, orderId);
      // The INSERT trigger (when status='paid') propagates + notifies.
    }
    // On failure, mark the order and notify the customer explicitly (no trigger for 'failed').
    if (outcome === 'failed') {
      db.prepare("UPDATE orders SET payment_status = 'failed' WHERE order_id = ?").run(orderId);
      db.prepare(`INSERT INTO notification (title, message, recipient_user_id)
                  VALUES ('Payment failed', 'Your payment for order #' || ? || ' did not go through. Please try again.', ?)`)
        .run(orderId, uid);
    }
    return db.prepare("SELECT * FROM payment WHERE order_id = ? ORDER BY payment_id DESC LIMIT 1").get(orderId);
  });

  res.status(201).json({
    payment: result,
    order: db.prepare('SELECT order_id, order_status, payment_status FROM orders WHERE order_id = ?').get(orderId),
  });
});

// --- GET /api/payments  (customer: own; admin: all) -------------------------
router.get('/', requireAuth, (req, res) => {
  const { role, user_id } = req.session.user;
  let rows;
  if (role === 'admin') {
    rows = db.prepare(`
      SELECT p.*, u.full_name AS customer_name
      FROM payment p JOIN orders o ON o.order_id = p.order_id
      JOIN users u ON u.user_id = o.customer_id
      ORDER BY p.payment_id DESC`).all();
  } else if (role === 'customer') {
    rows = db.prepare(`
      SELECT p.* FROM payment p JOIN orders o ON o.order_id = p.order_id
      WHERE o.customer_id = ? ORDER BY p.payment_id DESC`).all(user_id);
  } else {
    return res.status(403).json({ error: 'Not available for this role.' });
  }
  res.json({ payments: rows });
});

// --- PATCH /api/payments/:id/refund  (admin) --------------------------------
router.patch('/:id/refund', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const pay = db.prepare('SELECT * FROM payment WHERE payment_id = ?').get(id);
  if (!pay) return res.status(404).json({ error: 'Payment not found.' });
  if (pay.payment_status !== 'paid') return res.status(409).json({ error: 'Only paid payments can be refunded.' });

  tx(() => {
    db.prepare("UPDATE payment SET payment_status = 'refunded' WHERE payment_id = ?").run(id);
    db.prepare("UPDATE orders SET payment_status = 'refunded' WHERE order_id = ?").run(pay.order_id);
    const cust = db.prepare('SELECT customer_id FROM orders WHERE order_id = ?').get(pay.order_id);
    db.prepare(`INSERT INTO notification (title, message, recipient_user_id, payment_id)
                VALUES ('Refund issued', 'A refund of Rs. ' || ? || ' was issued for order #' || ? || '.', ?, ?)`)
      .run(pay.amount.toFixed(2), pay.order_id, cust.customer_id, id);
  });
  res.json({ ok: true });
});

module.exports = router;
