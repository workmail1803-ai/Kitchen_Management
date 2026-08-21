# 🍽️ MealHub — Kitchen Management & Meal Distribution System

A full-stack, role-based **cloud-kitchen / meal-delivery** web application
built as a DBMS course project. The database is the star of the show — real
DDL, foreign-key constraints, **8 trigger-driven business rules**, **6
analytical views**, and raw parameterized SQL throughout.

> ✨ Zero external services. Clone → `npm install` → `npm start`. Runs on a
> laptop with only Node.js installed.

---

## 📚 Table of contents
- [What's inside](#-whats-inside)
- [Tech stack](#-tech-stack)
- [Screenshots / user flows](#-user-flows)
- [Quick start](#-quick-start)
- [Demo accounts](#-demo-accounts)
- [Features (13)](#-features-13)
- [Database design highlights](#-database-design-highlights)
- [Project layout](#-project-layout)
- [Documentation](#-documentation)

---

## 🚀 What's inside

- **4 user roles**, each with its own dashboard: Customer, Kitchen Staff, Delivery Person, Admin.
- **13 substantive features** (see full list below), well beyond the "≥ 3 per member" course requirement for a 3-person group.
- **Complete CRUD coverage** across addresses, meals, categories, kitchens, cooks, orders, order items, payments, reviews, notifications, and users.
- **~3,700 lines** of well-organized code split across 11 route modules + 4 frontend modules + 3 SQL files.
- **End-to-end tested** — the whole lifecycle (browse → order → pay → prepare → dispatch → deliver → review) works through the UI.

## 🛠️ Tech stack

| Layer | Choice | Why |
|---|---|---|
| **Database** | SQLite 3 via Node's built-in [`node:sqlite`](https://nodejs.org/api/sqlite.html) | Real RDBMS (FKs, triggers, views, transactions) with **zero installation** and no native compilation. Perfect for grading & portability. |
| **Backend** | Node.js + Express | Small, explicit, unopinionated. |
| **Queries** | **Raw parameterized SQL** everywhere | The course asks for "proper SQL queries" — an ORM would hide exactly what this project is meant to demonstrate. |
| **Auth** | `express-session` + `bcryptjs` | Cookie sessions, bcrypt-hashed passwords, role-based route guards. |
| **Frontend** | Vanilla HTML / CSS / JS (single-page app) | No build step, no framework version drift. Focus stays on DBMS. |

## 🧭 User flows

- **Customer:** Browse & search menu → add to cart → choose address → place order → pay (simulated) → track live status → leave review after delivery. Also: address book with default selection and personalised recommendations.
- **Kitchen staff:** See the incoming queue → accept an order → mark it `preparing` → mark it `ready`. Also: manage cooks & shifts, assign meals to cooks, restock inventory.
- **Delivery person:** See assigned jobs → pick up → mark delivered. Auto-dispatch picks the least-busy rider automatically.
- **Admin:** Full analytics dashboard (KPIs, top meals, category revenue, cook performance, daily revenue), user management, refunds, and CRUD over the whole catalogue.

## ⚡ Quick start

**Requirements:** Node.js 18+ (uses the built-in `node:sqlite`; tested on Node 24).

```bash
git clone https://github.com/workmail1803-ai/Kitchen_Management.git
cd Kitchen_Management
npm install
npm start
```

Then open **<http://localhost:3000>**.

The first launch auto-creates `db/meal_distribution.db`, installs the schema,
triggers and views, and seeds realistic demo data. To wipe and reseed at
any time:

```bash
npm run seed
```

## 👥 Demo accounts

Password for **all** demo accounts: `password123`

| Role | Email | Try this |
|---|---|---|
| 👤 Customer | `ayesha@mail.com` | Browse the menu, add items to cart, place an order, pay, track, review |
| 👤 Customer | `bilal@mail.com` | ,, |
| 👤 Customer | `hina@mail.com` | ,, |
| 👨‍🍳 Kitchen staff | `kamran@meal.com` | Open the order queue, accept a new order, mark it ready |
| 👨‍🍳 Kitchen staff | `sana@meal.com` | Manage cooks — add a cook, assign a meal, add a phone number |
| 🛵 Delivery | `imran@meal.com` | Pick up a `ready` job, mark it delivered |
| 🛵 Delivery | `zeeshan@meal.com` | ,, |
| 🛡️ Admin | `admin@meal.com` | Open Analytics — see top-selling meals, revenue by category, cook performance |

## ✨ Features (13)

Full details, SQL, and endpoints in [`docs/FEATURES.md`](docs/FEATURES.md).

**Member 1 — Customer Experience**
1. Browse meals with search, category, price-range, availability filters & multi-key sort
2. Place multi-meal orders with server-side total calculation (transactional)
3. Order tracking dashboard with status timeline
4. Reviews & ratings — allowed **only after delivery**, one review per order
5. Rating-based meal recommendations ("For You")

**Member 2 — Kitchen Operations**

6. Kitchen-staff dashboard: order queue, accept, prepare, ready
7. Cook shift & workload management (+ multivalued contact numbers)
8. Delivery assignment system with manual + auto-dispatch (least-busy rider)
9. Meal availability auto-toggle driven by stock (database triggers)

**Member 3 — Business, Admin & Platform**

10. Payment processing simulation with full transaction logging + refunds
11. Admin analytics dashboard (KPIs, views, aggregations, mini-charts)
12. **Trigger-based notification system** — the DB itself pushes notifications on order-placed, status-change, and payment-received events
13. Address book with default delivery address selection

## 🗃️ Database design highlights

- **15 tables** faithful to the EER model, including the disjoint total specialization `users → { customer, admin, kitchen_staff, delivery_person }` (separate-table-per-subclass mapping).
- **Junction table** `order_items(order_id, meal_id, quantity, unit_price)` resolves the many-to-many *contains* relationship between orders and meals, with a **price snapshot** so historical totals stay stable when menu prices change.
- **Multivalued attribute** `cook.contact_no` correctly modelled as its own `cook_contact` table.
- **Foreign keys enforced** with `PRAGMA foreign_keys = ON`; enumerated columns policed with `CHECK` constraints; `UNIQUE` on `email`, `orders↔delivery`, `orders↔review`, `transaction_id`.
- **8 triggers** encode business rules in the database:

| Trigger | When | Effect |
|---|---|---|
| `trg_order_placed_notify` | AFTER INSERT ON orders | Customer notification for new order |
| `trg_order_status_notify` | AFTER UPDATE OF order_status | Customer notification for every status change |
| `trg_payment_paid_insert` / `..._update` | payment status → paid | Propagate paid → order + notification |
| `trg_orderitem_decrement_stock` | AFTER INSERT ON order_items | Decrement `meal.stock_quantity` |
| `trg_orderitem_restore_stock` | AFTER DELETE ON order_items | Restore stock (cancelled order) |
| `trg_meal_soldout` | stock → 0 | Auto-hide meal from menu |
| `trg_meal_restock` | stock > 0 | Auto-re-list meal |

- **6 analytical views** power the admin dashboard: `v_top_selling_meals`, `v_revenue_by_category`, `v_cook_performance`, `v_daily_revenue`, `v_meal_ratings`, `v_order_details`.

## 🏗️ Project layout

```
.
├── server.js                 Express entry point
├── package.json
│
├── db/
│   ├── schema.sql            15 tables (EER-faithful)
│   ├── triggers.sql          8 triggers (notifications + stock + availability)
│   ├── views.sql             6 analytical views
│   ├── database.js           Connection, PRAGMAs, init, transaction wrapper
│   ├── seed.js               Realistic demo data (8 users, 12 meals, 7 orders)
│   └── reset.js              Wipe + reseed
│
├── middleware/
│   └── auth.js               Session + role guards
│
├── routes/                   11 route modules — one per feature area
│   ├── auth.js               Signup / Login / Logout
│   ├── meals.js              F1 browse & filter, meal CRUD, restock
│   ├── addresses.js          F11 address book with default
│   ├── orders.js             F2 place order, F3 tracking, cancel
│   ├── kitchen.js            F4 kitchen queue
│   ├── cooks.js              F5 cook & kitchen management
│   ├── delivery.js           F6 rider dispatch
│   ├── payments.js           F7 payment simulation + refund
│   ├── reviews.js            F8 reviews, F13 recommendations
│   ├── notifications.js      F10 notification read side
│   └── admin.js              F9 analytics + user management
│
├── public/                   Single-page frontend
│   ├── index.html
│   ├── css/styles.css
│   └── js/                   api, ui, app, customer, staff, delivery, admin
│
└── docs/
    ├── FEATURES.md           Full feature list per team member
    └── REPORT.md             Final report (design, testing, SQL walk-through)
```

## 📖 Documentation

- 🧾 **[`docs/FEATURES.md`](docs/FEATURES.md)** — full 13-feature breakdown, mapped per team member
- 📘 **[`docs/REPORT.md`](docs/REPORT.md)** — final report with schema mapping, SQL examples, testing scenarios, and design decisions
- 🧬 Original schema/feature/guidelines PDFs are preserved at the repo root

## 🏫 Course requirement checklist

| Requirement | Status |
|---|---|
| ≥ 3 features per member (excluding Login/Signup) | ✅ 13 features / 3 members (avg 4+ each) |
| Includes CRUD operations, not just Read/Add | ✅ Update & Delete throughout (order status, refunds, notifications, meals, users, etc.) |
| Any RDBMS with proper SQL queries | ✅ SQLite via `node:sqlite`; **raw parameterized SQL** everywhere |
| Some unique features | ✅ Trigger-based notifications, availability auto-toggle, auto-dispatch, rating-based recommendations |
| ER/EER diagrams | ✅ At repo root (`Meal_distribution_relational_schema_v2.pdf`) |
| Database schema diagrams | ✅ Same PDF + `db/schema.sql` |
| Project feature list doc | ✅ [`docs/FEATURES.md`](docs/FEATURES.md) |
| Final report | ✅ [`docs/REPORT.md`](docs/REPORT.md) |
| Project code | ✅ This repo |

---

Built for a Database Management Systems course. 🍽️
