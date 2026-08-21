// ============================================================================
//  server.js  -  Meal Distribution System (Express + SQLite)
//  Entry point: initializes the database, wires sessions + routes, serves the
//  single-page frontend from /public.
// ============================================================================
'use strict';

const path = require('path');
const express = require('express');
const session = require('express-session');

const { db, initSchema, isEmpty } = require('./db/database');
const { seed } = require('./db/seed');

// --- One-time database bootstrap -------------------------------------------
initSchema();
if (isEmpty()) {
  console.log('Empty database detected - seeding demo data ...');
  seed(db);
  console.log('Seed complete.');
}

const app = express();
const PORT = process.env.PORT || 3000;

// --- Core middleware --------------------------------------------------------
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: 'meal-distribution-secret-key-change-in-prod',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, maxAge: 1000 * 60 * 60 * 8 }, // 8h
}));

// --- API routes -------------------------------------------------------------
app.use('/api/auth',          require('./routes/auth'));
app.use('/api',               require('./routes/meals'));         // /meals, /categories
app.use('/api/addresses',     require('./routes/addresses'));
app.use('/api/orders',        require('./routes/orders'));
app.use('/api/kitchen',       require('./routes/kitchen'));
app.use('/api',               require('./routes/cooks'));          // /cooks, /kitchens
app.use('/api/delivery',      require('./routes/delivery'));
app.use('/api/payments',      require('./routes/payments'));
app.use('/api/reviews',       require('./routes/reviews'));        // /reviews, /recommendations
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/admin',         require('./routes/admin'));

// A tiny health/info endpoint.
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'meal-distribution', time: new Date().toISOString() }));

// --- Static frontend --------------------------------------------------------
app.use(express.static(path.join(__dirname, 'public')));

// --- 404 for unmatched API routes ------------------------------------------
app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API endpoint: ' + req.path }));

// --- Central error handler --------------------------------------------------
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`\n  Meal Distribution System running at  http://localhost:${PORT}`);
  console.log('  Demo logins (password: password123):');
  console.log('    admin@meal.com | ayesha@mail.com | kamran@meal.com | imran@meal.com\n');
});
