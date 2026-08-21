-- ============================================================================
--  TRIGGERS  -  event-driven business rules (database-side automation)
-- ----------------------------------------------------------------------------
--  These implement:
--    * Feature 10 - Notification system (auto notifications on order placed,
--      order status change, and payment confirmation).
--    * Feature 12 - Meal availability auto-toggle driven by stock_quantity,
--      with stock automatically decremented when an order line is added.
--
--  NOTE: `PRAGMA recursive_triggers = ON` is set by the app so that the stock
--  decrement (trg_orderitem_decrement_stock) can cascade into the availability
--  toggle (trg_meal_soldout / trg_meal_restock).
-- ============================================================================

-- Drop first so the file is idempotent (safe to re-run).
DROP TRIGGER IF EXISTS trg_order_placed_notify;
DROP TRIGGER IF EXISTS trg_order_status_notify;
DROP TRIGGER IF EXISTS trg_payment_paid_insert;
DROP TRIGGER IF EXISTS trg_payment_paid_update;
DROP TRIGGER IF EXISTS trg_orderitem_decrement_stock;
DROP TRIGGER IF EXISTS trg_orderitem_restore_stock;
DROP TRIGGER IF EXISTS trg_meal_soldout;
DROP TRIGGER IF EXISTS trg_meal_restock;

-- ---------------------------------------------------------------------------
-- (Feature 10) Notify the customer when a new order is created.
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_order_placed_notify
AFTER INSERT ON orders
BEGIN
    INSERT INTO notification (title, message, recipient_user_id)
    VALUES (
        'Order #' || NEW.order_id || ' placed',
        'Your order has been placed successfully and is now "' || NEW.order_status ||
        '". Total: Rs. ' || printf('%.2f', NEW.total_amount) || '.',
        NEW.customer_id
    );
END;

-- ---------------------------------------------------------------------------
-- (Feature 10 + Feature 3) Notify the customer on every order status change.
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_order_status_notify
AFTER UPDATE OF order_status ON orders
WHEN NEW.order_status <> OLD.order_status
BEGIN
    INSERT INTO notification (title, message, recipient_user_id)
    VALUES (
        'Order #' || NEW.order_id || ' update',
        'Your order status changed from "' || OLD.order_status ||
        '" to "' || NEW.order_status || '".',
        NEW.customer_id
    );
END;

-- ---------------------------------------------------------------------------
-- (Feature 10 + Feature 7) Payment confirmation notifications.
--   When a payment row is marked 'paid' (inserted paid OR updated to paid),
--   propagate paid status to the order and notify the customer.
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_payment_paid_insert
AFTER INSERT ON payment
WHEN NEW.payment_status = 'paid'
BEGIN
    UPDATE orders SET payment_status = 'paid' WHERE order_id = NEW.order_id;
    INSERT INTO notification (title, message, recipient_user_id, payment_id)
    VALUES (
        'Payment received',
        'We received your payment of Rs. ' || printf('%.2f', NEW.amount) ||
        ' for order #' || NEW.order_id || ' (txn ' || COALESCE(NEW.transaction_id,'-') || ').',
        (SELECT customer_id FROM orders WHERE order_id = NEW.order_id),
        NEW.payment_id
    );
END;

CREATE TRIGGER trg_payment_paid_update
AFTER UPDATE OF payment_status ON payment
WHEN NEW.payment_status = 'paid' AND OLD.payment_status <> 'paid'
BEGIN
    UPDATE orders SET payment_status = 'paid' WHERE order_id = NEW.order_id;
    INSERT INTO notification (title, message, recipient_user_id, payment_id)
    VALUES (
        'Payment received',
        'We received your payment of Rs. ' || printf('%.2f', NEW.amount) ||
        ' for order #' || NEW.order_id || '.',
        (SELECT customer_id FROM orders WHERE order_id = NEW.order_id),
        NEW.payment_id
    );
END;

-- ---------------------------------------------------------------------------
-- (Feature 12) Stock management + availability auto-toggle.
--   Adding an order line decrements the meal's stock; returning/cancelling
--   (deleting the line) restores it.
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_orderitem_decrement_stock
AFTER INSERT ON order_items
BEGIN
    UPDATE meal
       SET stock_quantity = MAX(0, stock_quantity - NEW.quantity)
     WHERE meal_id = NEW.meal_id;
END;

CREATE TRIGGER trg_orderitem_restore_stock
AFTER DELETE ON order_items
BEGIN
    UPDATE meal
       SET stock_quantity = stock_quantity + OLD.quantity
     WHERE meal_id = OLD.meal_id;
END;

-- When stock hits zero, the meal auto-hides from the menu ...
CREATE TRIGGER trg_meal_soldout
AFTER UPDATE OF stock_quantity ON meal
WHEN NEW.stock_quantity <= 0 AND NEW.is_available = 1
BEGIN
    UPDATE meal SET is_available = 0 WHERE meal_id = NEW.meal_id;
END;

-- ... and when it is restocked, it comes back automatically.
CREATE TRIGGER trg_meal_restock
AFTER UPDATE OF stock_quantity ON meal
WHEN NEW.stock_quantity > 0 AND NEW.is_available = 0
BEGIN
    UPDATE meal SET is_available = 1 WHERE meal_id = NEW.meal_id;
END;
