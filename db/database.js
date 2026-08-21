// ============================================================================
//  database.js  -  SQLite connection + one-time initialization
//  Uses Node.js built-in `node:sqlite` (no native compilation required).
// ============================================================================
'use strict';

const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'meal_distribution.db');

// Open (creates the file on first run).
const db = new DatabaseSync(DB_FILE);

// Enforce referential integrity and let stock-decrement cascade into the
// availability-toggle triggers.
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA recursive_triggers = ON;');
db.exec('PRAGMA journal_mode = WAL;');

/**
 * Run every .sql file that defines the structure of the database.
 * Safe to call repeatedly - every statement uses IF NOT EXISTS / DROP ... IF EXISTS.
 */
function initSchema() {
  for (const file of ['schema.sql', 'triggers.sql', 'views.sql']) {
    const sql = fs.readFileSync(path.join(__dirname, file), 'utf8');
    db.exec(sql);
  }
}

/** True when the database has no users yet (i.e. needs seeding). */
function isEmpty() {
  const row = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  return row.n === 0;
}

/**
 * Run `fn` inside a single transaction (node:sqlite has no db.transaction()
 * helper, so we manage BEGIN/COMMIT/ROLLBACK manually). Do not nest.
 * Any throw inside `fn` rolls the whole thing back and re-throws.
 */
function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { db, initSchema, isEmpty, tx, DB_FILE };
