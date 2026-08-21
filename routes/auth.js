// ============================================================================
//  routes/auth.js  -  Signup, Login, Logout, current-user (session based).
// ============================================================================
'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { db, tx } = require('../db/database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const VALID_ROLES = ['customer', 'admin', 'kitchen_staff', 'delivery_person'];

// Map a role to its subclass table (EER specialization).
const SUBCLASS = {
  customer: 'customer',
  admin: 'admin',
  kitchen_staff: 'kitchen_staff',
  delivery_person: 'delivery_person',
};

function publicUser(u) {
  return { user_id: u.user_id, full_name: u.full_name, email: u.email, role: u.role };
}

// --- POST /api/auth/signup --------------------------------------------------
router.post('/signup', (req, res) => {
  const { full_name, email, password, phone_no } = req.body;
  let { role } = req.body;
  role = role || 'customer';

  if (!full_name || !email || !password) {
    return res.status(400).json({ error: 'full_name, email and password are required.' });
  }
  if (!VALID_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Invalid role.' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const exists = db.prepare('SELECT 1 FROM users WHERE email = ?').get(email);
  if (exists) return res.status(409).json({ error: 'Email already registered.' });

  const hash = bcrypt.hashSync(password, 10);

  // Insert superclass row + subclass row in one transaction (EER mapping).
  const userId = tx(() => {
    const info = db.prepare(
      `INSERT INTO users (full_name, email, password, phone_no, role)
       VALUES (?, ?, ?, ?, ?)`
    ).run(full_name, email, hash, phone_no || null, role);
    const id = Number(info.lastInsertRowid);
    db.prepare(`INSERT INTO ${SUBCLASS[role]} (user_id) VALUES (?)`).run(id);
    return id;
  });
  const user = db.prepare('SELECT user_id, full_name, email, role FROM users WHERE user_id = ?').get(userId);
  req.session.user = publicUser(user);
  res.status(201).json({ user: publicUser(user) });
});

// --- POST /api/auth/login ---------------------------------------------------
router.post('/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'email and password are required.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'Account is deactivated. Contact an admin.' });
  }

  req.session.user = publicUser(user);
  res.json({ user: publicUser(user) });
});

// --- POST /api/auth/logout --------------------------------------------------
router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// --- GET /api/auth/me -------------------------------------------------------
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.session.user });
});

module.exports = router;
