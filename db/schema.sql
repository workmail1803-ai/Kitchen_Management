-- ============================================================================
--  MEAL DISTRIBUTION SYSTEM  -  RELATIONAL SCHEMA (DDL)
--  RDBMS: SQLite 3  (via Node.js built-in `node:sqlite`)
-- ----------------------------------------------------------------------------
--  This schema maps the EER model of a cloud-kitchen / meal-delivery platform.
--
--  EER mapping notes:
--   * USER is a superclass with a DISJOINT, TOTAL specialization into
--     customer / admin / kitchen_staff / delivery_person. It is mapped using
--     the "separate table per subclass" strategy (each subclass table shares
--     the superclass PK as PK+FK). The `role` column on `users` records the
--     active specialization for fast lookups.
--   * cook.contact_no is a MULTIVALUED attribute  -> own table `cook_contact`.
--   * ORDER <-> MEAL is a MANY-TO-MANY relationship ("contains")  -> junction
--     table `order_items` (this corrects the draft schema, which incorrectly
--     placed order_id inside meal and prevented menu reuse across orders).
--   * REVIEW is tied to a completed ORDER ("for" relationship) so reviews can
--     only be written after delivery (Feature 8).
--
--  Naming: draft-schema typos are corrected here (passsword -> password,
--  reveiwer_id -> reviewer_id, catagory -> category, coook -> cook,
--  postal_co -> postal_code). `order` is a reserved word -> table `orders`.
-- ============================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- 1. USER  (superclass)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    user_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name   TEXT    NOT NULL,
    email       TEXT    NOT NULL UNIQUE,
    password    TEXT    NOT NULL,                         -- bcrypt hash
    phone_no    TEXT,
    role        TEXT    NOT NULL DEFAULT 'customer'
                CHECK (role IN ('customer','admin','kitchen_staff','delivery_person')),
    is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------------
-- 1a-1d. Subclass tables (disjoint specialization; PK == FK to users)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer (
    user_id INTEGER PRIMARY KEY,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS admin (
    user_id INTEGER PRIMARY KEY,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS kitchen_staff (
    user_id INTEGER PRIMARY KEY,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS delivery_person (
    user_id       INTEGER PRIMARY KEY,
    is_available  INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0,1)),
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- 2. ADDRESS  (a customer may keep multiple delivery addresses)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS address (
    a_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    label       TEXT,                                     -- Home / Work / ...
    city        TEXT    NOT NULL,
    state       TEXT,
    postal_code TEXT,
    country     TEXT    NOT NULL DEFAULT 'Pakistan',
    is_default  INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
    customer_id INTEGER NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customer(user_id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- 3. MEAL_CATEGORY
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS meal_category (
    category_id INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL UNIQUE,
    description TEXT
);

-- ---------------------------------------------------------------------------
-- 4. KITCHEN
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kitchen (
    kitchen_id INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL,
    address    TEXT,
    capacity   INTEGER NOT NULL DEFAULT 0 CHECK (capacity >= 0)   -- max concurrent orders
);

-- ---------------------------------------------------------------------------
-- 5. COOK  (employed by exactly one kitchen)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cook (
    cook_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    shift_timing TEXT   CHECK (shift_timing IN ('morning','evening','night') OR shift_timing IS NULL),
    kitchen_id  INTEGER NOT NULL,
    FOREIGN KEY (kitchen_id) REFERENCES kitchen(kitchen_id) ON DELETE CASCADE
);

-- 5a. COOK_CONTACT  (multivalued attribute contact_no)
CREATE TABLE IF NOT EXISTS cook_contact (
    cook_id    INTEGER NOT NULL,
    contact_no TEXT    NOT NULL,
    PRIMARY KEY (cook_id, contact_no),
    FOREIGN KEY (cook_id) REFERENCES cook(cook_id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- 6. MEAL  (a menu item, prepared by a cook, belongs to a category)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS meal (
    meal_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    name           TEXT    NOT NULL,
    description    TEXT,
    price          REAL    NOT NULL CHECK (price >= 0),
    image_url      TEXT,
    is_available   INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0,1)),
    stock_quantity INTEGER NOT NULL DEFAULT 100 CHECK (stock_quantity >= 0), -- drives auto-toggle (Feature 12)
    category_id    INTEGER,
    cook_id        INTEGER,                                -- assigned cook (Feature 5)
    FOREIGN KEY (category_id) REFERENCES meal_category(category_id) ON DELETE SET NULL,
    FOREIGN KEY (cook_id)     REFERENCES cook(cook_id)          ON DELETE SET NULL
);

-- ---------------------------------------------------------------------------
-- 7. ORDERS  ("order" is reserved). Placed by a customer, managed by kitchen
--    staff, delivered by a delivery person, shipped to an address.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
    order_id           INTEGER PRIMARY KEY AUTOINCREMENT,
    order_date         TEXT    NOT NULL DEFAULT (datetime('now')),
    created_at         TEXT    NOT NULL DEFAULT (datetime('now')),
    order_status       TEXT    NOT NULL DEFAULT 'placed'
                       CHECK (order_status IN ('placed','preparing','ready','out_for_delivery','delivered','cancelled')),
    payment_status     TEXT    NOT NULL DEFAULT 'pending'
                       CHECK (payment_status IN ('pending','paid','failed','refunded')),
    total_amount       REAL    NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    customer_id        INTEGER NOT NULL,
    kitchen_staff_id   INTEGER,                            -- who accepted/manages it
    address_id         INTEGER,                            -- delivery address
    delivery_person_id INTEGER,                            -- assigned rider
    FOREIGN KEY (customer_id)        REFERENCES customer(user_id)        ON DELETE CASCADE,
    FOREIGN KEY (kitchen_staff_id)   REFERENCES kitchen_staff(user_id)   ON DELETE SET NULL,
    FOREIGN KEY (address_id)         REFERENCES address(a_id)            ON DELETE SET NULL,
    FOREIGN KEY (delivery_person_id) REFERENCES delivery_person(user_id) ON DELETE SET NULL
);

-- 7a. ORDER_ITEMS  (junction resolving ORDER <-> MEAL many-to-many "contains")
CREATE TABLE IF NOT EXISTS order_items (
    order_id   INTEGER NOT NULL,
    meal_id    INTEGER NOT NULL,
    quantity   INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
    unit_price REAL    NOT NULL CHECK (unit_price >= 0),   -- price snapshot at order time
    PRIMARY KEY (order_id, meal_id),
    FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE CASCADE,
    FOREIGN KEY (meal_id)  REFERENCES meal(meal_id)    ON DELETE RESTRICT
);

-- ---------------------------------------------------------------------------
-- 8. PAYMENT  (an order may have several payment attempts)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment (
    payment_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id TEXT    UNIQUE,
    amount         REAL    NOT NULL CHECK (amount >= 0),
    payment_method TEXT    NOT NULL DEFAULT 'card'
                   CHECK (payment_method IN ('card','cash_on_delivery','wallet','bank_transfer')),
    payment_status TEXT    NOT NULL DEFAULT 'pending'
                   CHECK (payment_status IN ('pending','paid','failed','refunded')),
    paid_at        TEXT,
    order_id       INTEGER NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- 9. DELIVERY  (one-to-one with an order)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS delivery (
    delivery_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    delivery_status TEXT    NOT NULL DEFAULT 'pending'
                    CHECK (delivery_status IN ('pending','assigned','picked_up','delivered','failed')),
    assigned_at     TEXT,
    picked_up_at    TEXT,
    delivery_at     TEXT,
    order_id        INTEGER NOT NULL UNIQUE,               -- (U) one delivery per order
    FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- 10. REVIEW  (customer reviews a delivered order)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS review (
    reviewer_id INTEGER PRIMARY KEY AUTOINCREMENT,         -- review id (draft keeps this name)
    rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment     TEXT,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    customer_id INTEGER NOT NULL,
    order_id    INTEGER NOT NULL UNIQUE,                   -- one review per order
    FOREIGN KEY (customer_id) REFERENCES customer(user_id) ON DELETE CASCADE,
    FOREIGN KEY (order_id)    REFERENCES orders(order_id)  ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- 11. NOTIFICATION  (delivered to a user; may reference a payment)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification (
    notification_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    title            TEXT    NOT NULL,
    message          TEXT    NOT NULL,
    is_read          INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0,1)),
    created_at       TEXT    NOT NULL DEFAULT (datetime('now')),
    recipient_user_id INTEGER NOT NULL,
    payment_id       INTEGER,
    FOREIGN KEY (recipient_user_id) REFERENCES users(user_id) ON DELETE CASCADE,
    FOREIGN KEY (payment_id)        REFERENCES payment(payment_id) ON DELETE SET NULL
);

-- ---------------------------------------------------------------------------
-- Helpful indexes for the common lookups used by the app queries.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_meal_category      ON meal(category_id);
CREATE INDEX IF NOT EXISTS idx_meal_cook          ON meal(cook_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer    ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_status      ON orders(order_status);
CREATE INDEX IF NOT EXISTS idx_orders_rider       ON orders(delivery_person_id);
CREATE INDEX IF NOT EXISTS idx_order_items_meal   ON order_items(meal_id);
CREATE INDEX IF NOT EXISTS idx_payment_order      ON payment(order_id);
CREATE INDEX IF NOT EXISTS idx_notif_recipient    ON notification(recipient_user_id);
CREATE INDEX IF NOT EXISTS idx_address_customer   ON address(customer_id);
