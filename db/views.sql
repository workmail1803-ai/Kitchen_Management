-- ============================================================================
--  VIEWS  -  reusable analytical queries for the Admin dashboard (Feature 9)
--  and the meal-recommendation engine (Feature 13).
-- ============================================================================

DROP VIEW IF EXISTS v_top_selling_meals;
DROP VIEW IF EXISTS v_revenue_by_category;
DROP VIEW IF EXISTS v_cook_performance;
DROP VIEW IF EXISTS v_daily_revenue;
DROP VIEW IF EXISTS v_meal_ratings;
DROP VIEW IF EXISTS v_order_details;

-- Top-selling meals: units sold and revenue (paid orders only).
CREATE VIEW v_top_selling_meals AS
SELECT  m.meal_id,
        m.name                              AS meal_name,
        c.name                              AS category_name,
        COALESCE(SUM(oi.quantity), 0)       AS units_sold,
        COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS revenue
FROM    meal m
LEFT JOIN meal_category c ON c.category_id = m.category_id
LEFT JOIN order_items oi  ON oi.meal_id = m.meal_id
LEFT JOIN orders o        ON o.order_id = oi.order_id AND o.payment_status = 'paid'
GROUP BY m.meal_id, m.name, c.name
ORDER BY units_sold DESC, revenue DESC;

-- Revenue grouped by meal category (paid orders only).
CREATE VIEW v_revenue_by_category AS
SELECT  c.category_id,
        c.name                              AS category_name,
        COUNT(DISTINCT o.order_id)          AS orders_count,
        COALESCE(SUM(oi.quantity), 0)       AS units_sold,
        COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS revenue
FROM    meal_category c
LEFT JOIN meal m         ON m.category_id = c.category_id
LEFT JOIN order_items oi ON oi.meal_id = m.meal_id
LEFT JOIN orders o       ON o.order_id = oi.order_id AND o.payment_status = 'paid'
GROUP BY c.category_id, c.name
ORDER BY revenue DESC;

-- Cook performance: how many meals each cook prepares and how much they moved.
CREATE VIEW v_cook_performance AS
SELECT  ck.cook_id,
        ck.name                             AS cook_name,
        ck.shift_timing,
        k.name                              AS kitchen_name,
        COUNT(DISTINCT m.meal_id)           AS meals_assigned,
        COALESCE(SUM(oi.quantity), 0)       AS units_prepared,
        COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS revenue_generated
FROM    cook ck
LEFT JOIN kitchen k      ON k.kitchen_id = ck.kitchen_id
LEFT JOIN meal m         ON m.cook_id = ck.cook_id
LEFT JOIN order_items oi ON oi.meal_id = m.meal_id
LEFT JOIN orders o       ON o.order_id = oi.order_id AND o.payment_status = 'paid'
GROUP BY ck.cook_id, ck.name, ck.shift_timing, k.name
ORDER BY units_prepared DESC;

-- Daily revenue trend (paid orders).
CREATE VIEW v_daily_revenue AS
SELECT  date(o.order_date)                  AS day,
        COUNT(*)                            AS orders_count,
        SUM(o.total_amount)                 AS revenue
FROM    orders o
WHERE   o.payment_status = 'paid'
GROUP BY date(o.order_date)
ORDER BY day DESC;

-- Average rating per meal (from reviews on orders that contained the meal).
CREATE VIEW v_meal_ratings AS
SELECT  m.meal_id,
        m.name                              AS meal_name,
        COUNT(r.reviewer_id)                AS review_count,
        ROUND(AVG(r.rating), 2)             AS avg_rating
FROM    meal m
JOIN    order_items oi ON oi.meal_id = m.meal_id
JOIN    review r       ON r.order_id = oi.order_id
GROUP BY m.meal_id, m.name;

-- Flattened order header for dashboards (customer, staff, rider names + counts).
CREATE VIEW v_order_details AS
SELECT  o.order_id,
        o.order_date,
        o.order_status,
        o.payment_status,
        o.total_amount,
        cu.full_name                        AS customer_name,
        ks.full_name                        AS staff_name,
        dp.full_name                        AS rider_name,
        addr.city                           AS delivery_city,
        (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.order_id) AS line_items,
        (SELECT COALESCE(SUM(oi.quantity),0) FROM order_items oi WHERE oi.order_id = o.order_id) AS total_qty
FROM    orders o
JOIN    users cu ON cu.user_id = o.customer_id
LEFT JOIN users ks ON ks.user_id = o.kitchen_staff_id
LEFT JOIN users dp ON dp.user_id = o.delivery_person_id
LEFT JOIN address addr ON addr.a_id = o.address_id;
