# MealHub — Final Report
## A Meal-Distribution / Cloud-Kitchen Database System

---

## 1. Introduction

### 1.1 Problem statement
Cloud-kitchen brands operate multiple production sites, hundreds of menu items,
and a fleet of riders that collectively deliver thousands of orders per day.
This project designs and implements a database-backed web application that
supports the full lifecycle of a meal order — from a customer browsing the
menu, to a kitchen preparing food, to a rider delivering it, to the customer
paying and rating the experience — with automated notifications and
analytics.

### 1.2 Scope
The system supports four distinct user roles, each with a purpose-built
dashboard:

| Role              | Primary responsibilities                                       |
|-------------------|-----------------------------------------------------------------|
| Customer          | Browse & search menu, place orders, pay, track, review, address book |
| Kitchen staff     | Accept orders, manage cooks & shifts, restock meals             |
| Delivery person   | See assigned jobs, pick up, mark delivered                      |
| Admin             | Analytics dashboard, orders/meals/categories/users management, dispatch, refunds |

### 1.3 Deliverables covered
- Project feature list — see `docs/FEATURES.md`
- ER/EER diagram — supplied PDF at repo root
- Relational schema diagram — supplied PDF at repo root
- Final report — this document
- Project code — full source tree

---

## 2. Requirements analysis

### 2.1 Functional requirements
- 13 discrete features (numbered F1–F13 in `FEATURES.md`), each backed by
  proper SQL and CRUD operations.
- Session-based authentication with password hashing; four disjoint user
  roles.
- Automated database side-effects for notifications, stock management, and
  meal availability.
- Analytical reporting for admins.

### 2.2 Non-functional requirements
| Concern         | Approach                                                              |
|-----------------|-----------------------------------------------------------------------|
| Portability     | Zero external services. Uses Node's built-in SQLite (no compilation). |
| Data integrity  | Foreign keys enforced (`PRAGMA foreign_keys = ON`), CHECK constraints on enumerated fields, UNIQUE on `email`, `transaction_id`, `orders↔review`, `orders↔delivery`. |
| Correctness     | Multi-statement operations wrapped in transactions.                    |
| Extensibility   | Feature areas split into 11 route modules; the frontend delegates per role to 4 JS modules. |
| Usability       | Role-aware navigation; live filters; timeline UI; toast + drawer UX.  |

---

## 3. Database design

### 3.1 EER → Relational mapping
The EER model uses several notable constructs that the schema handles as
follows:

| EER element                              | Relational mapping                                                     |
|------------------------------------------|-------------------------------------------------------------------------|
| `User` superclass with disjoint total specialization into `customer` / `admin` / `kitchen_staff` / `delivery_person` | **Separate table per subclass**, each with `user_id` as PK+FK to `users`. A `role` column on `users` records the active specialization for fast lookups. |
| `Cook.contact_no` (multivalued attribute) | Own table `cook_contact(cook_id, contact_no)` with composite PK.       |
| `Order` ↔ `Meal` (many-to-many *contains* relationship) | Junction table `order_items(order_id, meal_id, quantity, unit_price)` with a `unit_price` snapshot so historical totals don't change when meal prices change. |
| `Order` ↔ `Delivery` (one-to-one, total on delivery side) | `delivery.order_id UNIQUE`. |
| `Review` attached to a completed order (participation via *for* relationship) | `review.order_id UNIQUE` + application-level check that `orders.order_status='delivered'`. |
| Enumerated attributes (`role`, `order_status`, `payment_status`, `delivery_status`, `payment_method`, `shift_timing`) | `CHECK ... IN (...)` constraints. |

### 3.2 Correction of draft schema issues
Building the app surfaced several small issues in the draft PDF, all
corrected here:

- Typos: `passsword` → `password`, `reveiwer_id` → `reviewer_id` (kept as name for continuity), `catagory` → `category`, `coook_id` → `cook_id`, `postal_co` → `postal_code`.
- The draft placed `order_id` inside `meal`, which would make each menu item
  belong to exactly one order — impossible to reuse a menu item across
  orders. Replaced with the junction table `order_items`.
- `order` is a reserved word in most SQL dialects → the table is `orders`.

### 3.3 Tables (15 total)
`users`, `customer`, `admin`, `kitchen_staff`, `delivery_person`, `address`,
`meal_category`, `kitchen`, `cook`, `cook_contact`, `meal`, `orders`,
`order_items`, `payment`, `delivery`, `review`, `notification` (indexes on all
high-cardinality FKs).

### 3.4 Views (6)
`v_top_selling_meals`, `v_revenue_by_category`, `v_cook_performance`,
`v_daily_revenue`, `v_meal_ratings`, `v_order_details`. Views isolate
analytical queries from the app code, keep them reusable, and make the
Admin dashboard code trivial to read.

### 3.5 Triggers (8) — business rules in the database
| Trigger                            | When                                             | What it does                                                              |
|------------------------------------|--------------------------------------------------|---------------------------------------------------------------------------|
| `trg_order_placed_notify`          | `AFTER INSERT ON orders`                         | Notify customer of new order.                                             |
| `trg_order_status_notify`          | `AFTER UPDATE OF order_status ON orders`         | Notify customer of every status change.                                    |
| `trg_payment_paid_insert`          | `AFTER INSERT ON payment` (paid)                 | Propagate paid to order + notify customer.                                 |
| `trg_payment_paid_update`          | `AFTER UPDATE OF payment_status ON payment` (paid) | Same as above for updates.                                                |
| `trg_orderitem_decrement_stock`    | `AFTER INSERT ON order_items`                    | Decrement `meal.stock_quantity`.                                          |
| `trg_orderitem_restore_stock`      | `AFTER DELETE ON order_items`                    | Restore stock (used when an order is cancelled).                          |
| `trg_meal_soldout`                 | `AFTER UPDATE OF stock_quantity ON meal` (=0)    | Auto-hide the meal from menu.                                             |
| `trg_meal_restock`                 | `AFTER UPDATE OF stock_quantity ON meal` (>0)    | Auto-list the meal again.                                                 |

`PRAGMA recursive_triggers = ON` allows the stock decrement to cascade
directly into the availability toggle.

---

## 4. System architecture

```
                   ┌────────────────────────────────────────┐
                   │           Browser (any modern)         │
                   │  index.html + vanilla JS SPA           │
                   │  Modules: api, ui, app, customer,      │
                   │  staff, delivery, admin                │
                   └──────────────┬─────────────────────────┘
                                  │  fetch(/api/…) + session cookie
                   ┌──────────────▼─────────────────────────┐
                   │  Node.js + Express (server.js)         │
                   │  Middleware: sessions, auth guards     │
                   │  11 route modules (raw SQL)            │
                   └──────────────┬─────────────────────────┘
                                  │  db.prepare(...).run/get/all(...)
                   ┌──────────────▼─────────────────────────┐
                   │  node:sqlite (built-in)                │
                   │  meal_distribution.db  (WAL)           │
                   │  15 tables, 6 views, 8 triggers        │
                   └────────────────────────────────────────┘
```

### 4.1 Technology decisions & justification
| Choice                     | Why                                                                       |
|----------------------------|----------------------------------------------------------------------------|
| SQLite via `node:sqlite`   | The guidelines allow any RDBMS. This has zero installation cost, is a real relational DBMS (foreign keys, triggers, views, transactions), and makes the project trivially portable — clone and `npm install && npm start`. |
| Express + raw SQL          | The guidelines specifically ask for "proper SQL queries." Using an ORM would hide the SQL that this project is meant to demonstrate. |
| Vanilla JS frontend        | No build step, no framework version conflicts. The focus is DBMS, not frontend tooling. |
| bcryptjs (pure JS)         | Password hashing without native compilation.                                |

### 4.2 Security
- Passwords hashed with bcrypt (cost 10).
- All parameterized SQL — no user input is ever concatenated into a query.
- Session cookies are `httpOnly`.
- Role-based route guards; per-object ownership checks (a customer can't
  read or cancel another customer's order).
- Session secret is a placeholder; production would move it to an env var.

---

## 5. Feature walk-through with SQL examples

### 5.1 Place an order (F2)
```sql
-- Validate & price each item, then in ONE transaction:
INSERT INTO orders (order_status, payment_status, total_amount, customer_id, address_id)
                        VALUES ('placed','pending', ?, ?, ?);
INSERT INTO order_items (order_id, meal_id, quantity, unit_price) VALUES (?, ?, ?, ?);
-- ... one row per item ...
INSERT INTO delivery (delivery_status, order_id) VALUES ('pending', ?);
INSERT INTO payment (transaction_id, amount, payment_method, payment_status, order_id)
                        VALUES (?, ?, ?, 'pending', ?);
```
This fires `trg_order_placed_notify` (welcome notification) and one
`trg_orderitem_decrement_stock` per item.

### 5.2 Recommendations (F13)
```sql
-- Categories the customer rated highly
SELECT m.category_id, AVG(r.rating) AS score
FROM review r
JOIN order_items oi ON oi.order_id = r.order_id
JOIN meal m         ON m.meal_id = oi.meal_id
WHERE r.customer_id = ? AND r.rating >= 4 AND m.category_id IS NOT NULL
GROUP BY m.category_id
ORDER BY score DESC;

-- Then meals in those categories the customer hasn't tried:
SELECT ... FROM meal m
WHERE m.is_available = 1
  AND m.category_id IN (?, ?, ...)
  AND m.meal_id NOT IN (SELECT oi.meal_id FROM order_items oi
                        JOIN orders o ON o.order_id = oi.order_id
                        WHERE o.customer_id = ?)
ORDER BY avg_rating DESC LIMIT 6;
```

### 5.3 Auto-dispatch (F6)
The rider with the fewest active jobs is chosen server-side:
```sql
SELECT u.user_id, u.full_name,
       (SELECT COUNT(*) FROM orders o
         WHERE o.delivery_person_id = u.user_id
           AND o.order_status = 'out_for_delivery') AS active_jobs
FROM delivery_person dp
JOIN users u ON u.user_id = dp.user_id
WHERE dp.is_available = 1 AND u.is_active = 1
ORDER BY active_jobs, u.user_id
LIMIT 1;
```

### 5.4 Admin analytics (F9) — powered by views
```sql
SELECT * FROM v_top_selling_meals WHERE units_sold > 0 LIMIT 8;
SELECT * FROM v_revenue_by_category;
SELECT * FROM v_cook_performance;
SELECT * FROM v_daily_revenue LIMIT 14;
```
plus aggregate queries such as
```sql
SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(amount),0) AS total
FROM payment WHERE payment_status='paid' GROUP BY payment_method;
```

---

## 6. Testing

End-to-end scenarios verified during development (all successful):

1. **Signup + role subclass** — creating each of the four roles populates the
   respective subclass table and the session records the role.
2. **Browse + filter** — every combination of search/category/price/availability/sort
   returns the correct rows.
3. **Full order lifecycle** — customer places order → pays → kitchen accepts
   → prepares → ready → auto-dispatch assigns least-busy rider → rider picks
   up → delivers → customer reviews. Each step generates the correct
   customer notification via trigger.
4. **Stock/availability auto-toggle** — placed order decrements stock; stock
   reaching 0 auto-hides the meal from the customer menu; manual restock
   auto-re-lists it. Cancelled order restores stock.
5. **Payment simulation** — success path fires the payment trigger and
   propagates `paid` to the order; failure path only marks the payment
   `failed`; admin refund transitions payment + order to `refunded`.
6. **Recommendations** — after Ayesha rated Chicken Karahi 5★, the "For You"
   tab surfaces other Main Course meals she hasn't tried.
7. **Analytics** — with 8 seeded orders, KPIs, category revenue, cook
   performance, and daily revenue all render correctly.

Row counts after `npm run seed`:
`users=8, meals=12, orders=7, order_items=15, notifications=13`
(13 notifications = 7 order-placed + 6 payment-received — all produced by
triggers, none by application code.)

---

## 7. Challenges & solutions

| Challenge                                                     | Solution                                                                                  |
|---------------------------------------------------------------|-------------------------------------------------------------------------------------------|
| Draft schema put `order_id` on `meal`, breaking menu reuse    | Introduced `order_items` junction; kept `unit_price` snapshot so historical totals lock in |
| `node:sqlite` has no `db.transaction()` helper (unlike better-sqlite3) | Wrote a small `tx()` wrapper in `db/database.js` that manages BEGIN/COMMIT/ROLLBACK.       |
| Two triggers modifying `meal` from a single `order_items` insert | `PRAGMA recursive_triggers = ON` so the stock-decrement trigger can cascade into the auto-toggle. |
| Notifications must fire for *every* state change              | Split into 4 trigger definitions (order-placed, order-updated, payment-inserted-paid, payment-updated-paid) rather than one bloated trigger. |
| Rider auto-assignment fairness                                | Picked the available rider with the fewest active jobs, using a correlated sub-query.     |

---

## 8. Deployment / how to run

```bash
npm install
npm start
# open http://localhost:3000
```

Demo accounts (password `password123`): `ayesha@mail.com` (customer),
`kamran@meal.com` (kitchen), `imran@meal.com` (delivery), `admin@meal.com`
(admin). To reset the database: `npm run seed`.

---

## 9. Future work
- Real payment-gateway integration (Stripe / EasyPaisa) replacing the
  simulated flow.
- WebSocket push for notifications instead of the bell-poll.
- Multi-tenant kitchens with per-kitchen menus and independent staffing.
- Rider live-location tracking + ETA calculation.
- Migration to PostgreSQL for concurrent load; the SQL is standard and
  should port with minor tweaks (`AUTOINCREMENT` → `SERIAL`, `TEXT` timestamps
  → `TIMESTAMP`).

---

## 10. Conclusion
MealHub demonstrates every layer of a real DBMS-backed application: a
carefully designed relational schema faithful to an EER model, referential
integrity enforced by the database, business rules encoded as triggers,
analytical reporting driven by views, and a role-based UI that exercises all
CRUD operations. The project meets the course requirement of ≥ 3 substantive
features per group member — delivering **13 features across three thematic
areas** — while remaining trivially runnable with a single `npm install &&
npm start`.
