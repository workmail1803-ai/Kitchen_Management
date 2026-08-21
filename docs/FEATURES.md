# MealHub — Project Feature List

This document lists every feature the MealHub Meal Distribution System
implements, mapped to the requirement of **at least 3 features per group
member** (excluding Login / Logout / Sign-up, which are baseline). Each feature
notes the entities/relationships it exercises, the SQL used, and the CRUD
operations it involves.

The group has **3 members**. **13 substantive features** are implemented,
divided into three thematic areas — one owner per area — so each member
contributes more than the required minimum.

---

## Baseline (not counted per member): Authentication

- Signup, Login, Logout with session cookies and bcrypt password hashing.
- User is a superclass; on signup one of four subclass rows
  (customer / admin / kitchen_staff / delivery_person) is inserted in the same
  transaction (EER disjoint total specialization).

---

## MEMBER 1 — Customer Experience (5 features)

### Feature 1 · Browse meals with search & filters
- **Entities:** `meal`, `meal_category`, `review` (for rating), `order_items`
  (for popularity)
- **What it does:** free-text search (`q`), filter by category, min/max price,
  availability, and sort by name/price/top-rated/most-popular.
- **CRUD:** Read across `meal ⨝ meal_category ⨝ cook ⨝ review` with dynamic
  parameterized WHERE. Correlated sub-queries compute `avg_rating` and
  `units_sold` per meal.
- **Endpoint:** `GET /api/meals?q=&category=&min_price=&max_price=&available=&sort=`
- **UI:** Menu page with live filters + emoji meal cards.

### Feature 2 · Place a multi-meal order with real-time totalling
- **Entities:** `orders` (header), `order_items` (junction resolving the
  many-to-many *contains* relationship), `meal` (price/stock check),
  `address`, `payment`
- **What it does:** validates each meal exists, is available, has enough stock;
  computes `total_amount` server-side from *live* meal prices (never trusts the
  client); inserts one `orders` row + N `order_items` rows + a 1-1 `delivery`
  row + a pending `payment` row — all in a single transaction.
- **Triggers fired:** `trg_order_placed_notify`, `trg_orderitem_decrement_stock`.
- **CRUD:** Create (order, items, delivery, payment); Read (menu prices,
  address ownership).
- **Endpoint:** `POST /api/orders`
- **UI:** Sliding cart panel with quantity controls, address selector, and
  payment method.

### Feature 3 · Order tracking dashboard
- **Entities:** `orders.order_status`, `delivery`
- **What it does:** returns a 5-step status timeline (`placed → preparing →
  ready → out_for_delivery → delivered`) plus current delivery record and
  timestamps.
- **CRUD:** Read.
- **Endpoint:** `GET /api/orders/:id/track` (auth-guarded, customer can only
  see own orders)
- **UI:** Modal with animated timeline dots.

### Feature 8 · Reviews & ratings, restricted to delivered orders
- **Entities:** `review` (UNIQUE on `order_id` — one review per order),
  `orders`
- **What it does:** server refuses `POST /api/reviews` unless `orders.order_status='delivered'` and no review exists yet. Update and delete supported for the customer's own review.
- **CRUD:** Create / Read / Update / Delete on `review`.
- **Endpoints:** `GET /reviews/reviewable`, `GET /reviews/my`, `POST/PUT/DELETE /reviews[/id]`

### Feature 13 · Loyalty / rating-based recommendations
- **Entities:** `review`, `order_items`, `meal`, `meal_category`
- **What it does:** finds categories the customer rated ≥ 4, then recommends
  available meals in those categories the customer hasn't tried yet. Falls
  back to overall top-rated & most-popular meals for new customers.
- **CRUD:** Read (subquery-heavy aggregation).
- **Endpoint:** `GET /api/reviews/recommendations`
- **UI:** "For You" tab.

---

## MEMBER 2 — Kitchen Operations (4 features)

### Feature 4 · Kitchen-staff dashboard with order queue
- **Entities:** `orders`, `order_items`, `meal`, `users` (kitchen_staff)
- **What it does:** live queue of orders in `placed / preparing / ready`,
  sorted by urgency; accepting an order claims it for the staff member (sets
  `kitchen_staff_id`) and moves it to `preparing`; further actions move it to
  `ready` or `cancelled`. Summary tiles + low-stock warnings.
- **Triggers fired on status change:** `trg_order_status_notify` (auto customer notification).
- **CRUD:** Read (queue), Update (order status/staff), Update (stock indirectly).
- **Endpoints:** `GET /api/kitchen/queue`, `GET /api/kitchen/summary`,
  `PATCH /api/kitchen/orders/:id/accept`, `PATCH /api/kitchen/orders/:id/status`

### Feature 5 · Cook shift & workload management
- **Entities:** `cook`, `cook_contact` (multivalued attribute — a cook may have
  multiple phone numbers), `kitchen`, `meal`
- **What it does:** CRUD cooks with shift (morning/evening/night); attach or
  remove several contact numbers per cook; assign meals to cooks; per-cook
  workload metrics come from the `v_cook_performance` view.
- **CRUD:** Full CRUD on `cook`, `cook_contact`, and cook↔meal assignment.
- **Endpoints:** `GET/POST/PUT/DELETE /api/cooks[/:id]`,
  `POST/DELETE /api/cooks/:id/contacts`, `PATCH /api/cooks/assign-meal`,
  `GET/POST/PUT/DELETE /api/kitchens[/:id]`

### Feature 6 · Delivery assignment system
- **Entities:** `delivery` (1-1 with orders), `orders.delivery_person_id`,
  `delivery_person`, `users`
- **What it does:** two dispatch modes:
  - **Manual** — dispatcher picks a specific rider for a `ready` order.
  - **Auto** — server selects the available rider with the fewest active
    (`out_for_delivery`) jobs (load-balancing).
  Riders see their queue, mark **pickup** (→ `out_for_delivery`) and
  **delivered** (→ `delivered`); each rider action updates `delivery` timestamps.
- **CRUD:** Read, Update.
- **Endpoints:** `GET /api/delivery/riders`, `GET /api/delivery/unassigned`,
  `PATCH /api/delivery/assign`, `PATCH /api/delivery/auto-assign/:orderId`,
  `GET /api/delivery/mine`, `PATCH /api/delivery/:id/pickup`,
  `PATCH /api/delivery/:id/delivered`

### Feature 12 · Meal availability auto-toggle
- **Entities:** `meal.stock_quantity`, `meal.is_available`
- **What it does:** placing an order decrements stock (via
  `trg_orderitem_decrement_stock`). When stock hits 0,
  `trg_meal_soldout` flips `is_available` off and the meal disappears from
  the customer menu. Restocking re-enables it via `trg_meal_restock`.
  Cancelling an order restores stock (`trg_orderitem_restore_stock`).
- **CRUD:** Update (via trigger cascade); explicit restock endpoint for staff.
- **Endpoint:** `PATCH /api/meals/:id/restock`

---

## MEMBER 3 — Business / Admin & Platform (4 features)

### Feature 7 · Payment processing with transaction logging
- **Entities:** `payment` (multiple attempts per order supported),
  `orders.payment_status`, `notification`
- **What it does:** simulates the gateway — user chooses method (card / wallet
  / cash on delivery / bank transfer) and a success/failure outcome. On
  **paid**, database triggers (`trg_payment_paid_insert`,
  `trg_payment_paid_update`) propagate the status to the order **and** create
  a customer notification. Every transaction is logged. Admin can refund
  paid payments; the refund cascades to the order and notifies the customer.
- **CRUD:** Create, Update, Read.
- **Endpoints:** `POST /api/payments/pay`, `GET /api/payments`,
  `PATCH /api/payments/:id/refund`

### Feature 9 · Admin analytics dashboard
- **Entities:** aggregates across `orders`, `order_items`, `payment`, `meal`,
  `meal_category`, `cook`, `kitchen`, `users`
- **What it does:** eight distinct analytics widgets rendered from six SQL
  **views** and multiple aggregate queries:
  - KPI tiles (revenue, order count, avg order value, customers, meals, sold-out count)
  - Top-selling meals (`v_top_selling_meals`)
  - Revenue by category (`v_revenue_by_category`)
  - Cook performance (`v_cook_performance`)
  - Daily revenue trend (`v_daily_revenue`)
  - Order-status breakdown (aggregate `GROUP BY order_status`)
  - Payment-method breakdown (aggregate `GROUP BY payment_method`)
  - Meal ratings (`v_meal_ratings`, used in recommendations)
- **CRUD:** Read (heavy aggregation).
- **Endpoint:** `GET /api/admin/analytics`
- Also: user management — list, activate/deactivate, delete
  (`GET/PATCH/DELETE /api/admin/users[/:id[/active]]`)

### Feature 10 · Trigger-based notification system
- **Entities:** `notification`, all trigger sources
- **What it does:** **notifications are generated inside the database**, not
  from application code. Four separate triggers cover the whole lifecycle:
  1. `trg_order_placed_notify` — new order (message includes total)
  2. `trg_order_status_notify` — status changes (from → to)
  3. `trg_payment_paid_insert` / `trg_payment_paid_update` — payment
     confirmation (includes txn id and amount)
  Additional manual inserts cover rider assignment and refund events. The
  read side exposes list / unread count / mark-read / mark-all-read / delete.
- **CRUD:** Create (via triggers), Read, Update (is_read), Delete.
- **Endpoints:** `GET /api/notifications`, `GET /api/notifications/unread-count`,
  `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all`,
  `DELETE /api/notifications/:id`

### Feature 11 · Address book with default selection
- **Entities:** `address` (a customer may keep several addresses; exactly one
  is `is_default`)
- **What it does:** setting a new default clears the previous one in the same
  transaction; `POST /orders` falls back to the customer's default when the
  cart omits `address_id`. Full CRUD.
- **CRUD:** Create / Read / Update / Delete + set-default.
- **Endpoints:** `GET/POST/PUT/DELETE /api/addresses[/:id]`,
  `PATCH /api/addresses/:id/default`

---

## CRUD coverage summary

| Operation | Where it appears                                                             |
|-----------|-------------------------------------------------------------------------------|
| **Create** | signup, address, meal, category, kitchen, cook, cook_contact, order, order_items, payment, review, notification (trigger) |
| **Read**   | every feature — menu, cart, orders, tracker, analytics, notifications, reviews, recommendations |
| **Update** | order status, delivery status, payment status, meal stock/availability, address default, meal/category/kitchen/cook fields, notification is_read, user is_active |
| **Delete** | address, meal, category, kitchen, cook, cook_contact, review, notification, user |

## Contribution split (suggested)

| Member  | Owns                                | Features                              |
|---------|-------------------------------------|---------------------------------------|
| Member 1 | Customer experience               | F1, F2, F3, F8, F13                   |
| Member 2 | Kitchen operations                | F4, F5, F6, F12                       |
| Member 3 | Business / admin & platform       | F7, F9, F10, F11                      |

Every member exceeds the required three-feature minimum.
