// ============================================================================
//  reset.js  -  delete and rebuild the database from scratch, then seed it.
//  Run with:  npm run seed
// ============================================================================
'use strict';

const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'meal_distribution.db');

// Remove the existing database (and its WAL side-files) if present.
for (const ext of ['', '-wal', '-shm']) {
  const f = DB_FILE + ext;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

const { db, initSchema } = require('./database');
const { seed } = require('./seed');

console.log('Creating schema, triggers and views ...');
initSchema();

console.log('Seeding demo data ...');
seed(db);

const counts = db.prepare(`
  SELECT
    (SELECT COUNT(*) FROM users)       AS users,
    (SELECT COUNT(*) FROM meal)        AS meals,
    (SELECT COUNT(*) FROM orders)      AS orders,
    (SELECT COUNT(*) FROM order_items) AS order_items,
    (SELECT COUNT(*) FROM notification) AS notifications
`).get();

console.log('Done. Row counts:', counts);
console.log('\nDemo logins (password for all: password123):');
console.log('  admin@meal.com          (admin)');
console.log('  ayesha@mail.com         (customer)');
console.log('  kamran@meal.com         (kitchen_staff)');
console.log('  imran@meal.com          (delivery_person)');
