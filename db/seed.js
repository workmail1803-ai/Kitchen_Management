// ============================================================================
//  seed.js  -  populate the database with realistic demo data.
//  Exposes seed(db). Called automatically on first run, or via `npm run seed`.
//  Every demo account uses the password:  password123
// ============================================================================
'use strict';

const bcrypt = require('bcryptjs');

function seed(db) {
  const HASH = bcrypt.hashSync('password123', 10);

  // Run the whole seed as one transaction.
  db.exec('BEGIN');
  try {
    // --- Users + subclass rows ------------------------------------------------
    const insUser = db.prepare(
      `INSERT INTO users (full_name, email, password, phone_no, role)
       VALUES (?, ?, ?, ?, ?)`
    );
    const linkSub = (table, id) =>
      db.prepare(`INSERT INTO ${table} (user_id) VALUES (?)`).run(id);

    function addUser(name, email, phone, role) {
      const id = insUser.run(name, email, HASH, phone, role).lastInsertRowid;
      linkSub(role, id);
      return Number(id);
    }

    const admin  = addUser('Sami Admin',       'admin@meal.com',    '03001112222', 'admin');
    const cust1  = addUser('Ayesha Khan',      'ayesha@mail.com',   '03011234567', 'customer');
    const cust2  = addUser('Bilal Ahmed',      'bilal@mail.com',    '03021234567', 'customer');
    const cust3  = addUser('Hina Raza',        'hina@mail.com',     '03031234567', 'customer');
    const staff1 = addUser('Kamran (Kitchen)', 'kamran@meal.com',   '03041234567', 'kitchen_staff');
    const staff2 = addUser('Sana (Kitchen)',   'sana@meal.com',     '03051234567', 'kitchen_staff');
    const rider1 = addUser('Imran Rider',      'imran@meal.com',    '03061234567', 'delivery_person');
    const rider2 = addUser('Zeeshan Rider',    'zeeshan@meal.com',  '03071234567', 'delivery_person');

    // --- Addresses (Feature 11) ----------------------------------------------
    const insAddr = db.prepare(
      `INSERT INTO address (label, city, state, postal_code, country, is_default, customer_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const a_c1_home = insAddr.run('Home', 'Lahore', 'Punjab', '54000', 'Pakistan', 1, cust1).lastInsertRowid;
    insAddr.run('Office', 'Lahore', 'Punjab', '54600', 'Pakistan', 0, cust1);
    const a_c2_home = insAddr.run('Home', 'Karachi', 'Sindh', '74000', 'Pakistan', 1, cust2).lastInsertRowid;
    const a_c3_home = insAddr.run('Home', 'Islamabad', 'ICT', '44000', 'Pakistan', 1, cust3).lastInsertRowid;

    // --- Categories ----------------------------------------------------------
    const insCat = db.prepare(`INSERT INTO meal_category (name, description) VALUES (?, ?)`);
    const catMain    = Number(insCat.run('Main Course', 'Hearty full meals').lastInsertRowid);
    const catApp     = Number(insCat.run('Appetizers', 'Starters and small bites').lastInsertRowid);
    const catDessert = Number(insCat.run('Desserts', 'Sweet treats').lastInsertRowid);
    const catBev     = Number(insCat.run('Beverages', 'Drinks and refreshers').lastInsertRowid);

    // --- Kitchens ------------------------------------------------------------
    const insKit = db.prepare(`INSERT INTO kitchen (name, address, capacity) VALUES (?, ?, ?)`);
    const kit1 = Number(insKit.run('Central Kitchen', 'Gulberg, Lahore', 20).lastInsertRowid);
    const kit2 = Number(insKit.run('North Kitchen',  'F-7, Islamabad', 15).lastInsertRowid);

    // --- Cooks + contacts (Feature 5, multivalued contact_no) ----------------
    const insCook = db.prepare(`INSERT INTO cook (name, shift_timing, kitchen_id) VALUES (?, ?, ?)`);
    const insCookContact = db.prepare(`INSERT INTO cook_contact (cook_id, contact_no) VALUES (?, ?)`);
    const cookA = Number(insCook.run('Chef Adeel',  'morning', kit1).lastInsertRowid);
    const cookB = Number(insCook.run('Chef Farida', 'evening', kit1).lastInsertRowid);
    const cookC = Number(insCook.run('Chef Naveed', 'night',   kit1).lastInsertRowid);
    const cookD = Number(insCook.run('Chef Rabia',  'morning', kit2).lastInsertRowid);
    insCookContact.run(cookA, '0301-1000001');
    insCookContact.run(cookA, '0341-1000001'); // Chef Adeel has two numbers
    insCookContact.run(cookB, '0301-1000002');
    insCookContact.run(cookC, '0301-1000003');
    insCookContact.run(cookD, '0301-1000004');

    // --- Meals ---------------------------------------------------------------
    const insMeal = db.prepare(
      `INSERT INTO meal (name, description, price, image_url, stock_quantity, category_id, cook_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const meals = {};
    const M = (name, desc, price, stock, cat, cook, img) =>
      (meals[name] = Number(insMeal.run(name, desc, price, img || null, stock, cat, cook).lastInsertRowid));

    M('Chicken Biryani',   'Spiced rice with tender chicken',        450, 40, catMain, cookA, '🍛');
    M('Beef Nihari',       'Slow-cooked beef stew',                  550, 25, catMain, cookB, '🍲');
    M('Vegetable Pulao',   'Fragrant rice with mixed vegetables',    350, 30, catMain, cookD, '🍚');
    M('Chicken Karahi',    'Wok-cooked chicken in tomato gravy',     700, 20, catMain, cookB, '🍗');
    M('Seekh Kebab',       'Grilled minced-meat skewers',            300, 50, catApp,  cookC, '🍢');
    M('Samosa (2 pcs)',    'Crispy fried pastry with filling',       120, 80, catApp,  cookA, '🥟');
    M('Chicken Roll',      'Paratha wrap with chicken',              250, 45, catApp,  cookC, '🌯');
    M('Gulab Jamun (3)',   'Syrup-soaked milk dumplings',            180, 60, catDessert, cookD, '🍡');
    M('Kheer',             'Traditional rice pudding',               160, 35, catDessert, cookA, '🍮');
    M('Fresh Lime',        'Chilled lime refresher',                  90, 100, catBev,  cookB, '🥤');
    M('Mango Lassi',       'Sweet mango yogurt drink',               140, 70, catBev,  cookD, '🥭');
    M('Soft Drink',        'Chilled 345ml can',                       80, 120, catBev,  cookC, '🥫');

    // --- Helper to place a full order the way the app does --------------------
    const insOrder = db.prepare(
      `INSERT INTO orders (order_date, created_at, order_status, payment_status, total_amount,
                           customer_id, kitchen_staff_id, address_id, delivery_person_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insItem = db.prepare(
      `INSERT INTO order_items (order_id, meal_id, quantity, unit_price) VALUES (?, ?, ?, ?)`
    );
    const getPrice = db.prepare(`SELECT price FROM meal WHERE meal_id = ?`);
    const insPay = db.prepare(
      `INSERT INTO payment (transaction_id, amount, payment_method, payment_status, paid_at, order_id)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insDel = db.prepare(
      `INSERT INTO delivery (delivery_status, assigned_at, picked_up_at, delivery_at, order_id)
       VALUES (?, ?, ?, ?, ?)`
    );
    const insReview = db.prepare(
      `INSERT INTO review (rating, comment, customer_id, order_id) VALUES (?, ?, ?, ?)`
    );

    // daysAgo -> 'YYYY-MM-DD HH:MM:SS'
    const when = (days) => {
      const d = new Date(Date.now() - days * 86400000);
      return d.toISOString().slice(0, 19).replace('T', ' ');
    };

    function placeOrder({ date, orderStatus, payStatus, customer, staff, addr, rider, items, payMethod, delivery, review }) {
      let total = 0;
      const priced = items.map(([mealId, qty]) => {
        const price = getPrice.get(mealId).price;
        total += price * qty;
        return { mealId, qty, price };
      });
      const oid = Number(insOrder.run(date, date, orderStatus, payStatus, total,
        customer, staff || null, addr || null, rider || null).lastInsertRowid);
      for (const it of priced) insItem.run(oid, it.mealId, it.qty, it.price);
      if (payStatus === 'paid') {
        insPay.run('TXN' + oid + Math.floor(Math.random() * 9000 + 1000), total, payMethod || 'card', 'paid', date, oid);
      } else if (payMethod) {
        insPay.run('TXN' + oid + Math.floor(Math.random() * 9000 + 1000), total, payMethod, 'pending', null, oid);
      }
      if (delivery) {
        insDel.run(delivery.status, delivery.assigned || null, delivery.picked || null, delivery.delivered || null, oid);
      }
      if (review) insReview.run(review.rating, review.comment, customer, oid);
      return oid;
    }

    // --- Sample orders across many days / statuses (drives the analytics) -----
    placeOrder({
      date: when(6), orderStatus: 'delivered', payStatus: 'paid', customer: cust1, staff: staff1,
      addr: a_c1_home, rider: rider1, payMethod: 'card',
      items: [[meals['Chicken Biryani'], 2], [meals['Mango Lassi'], 2]],
      delivery: { status: 'delivered', assigned: when(6), picked: when(6), delivered: when(6) },
      review: { rating: 5, comment: 'Delicious and hot on arrival!' },
    });
    placeOrder({
      date: when(5), orderStatus: 'delivered', payStatus: 'paid', customer: cust2, staff: staff1,
      addr: a_c2_home, rider: rider2, payMethod: 'wallet',
      items: [[meals['Beef Nihari'], 1], [meals['Fresh Lime'], 2], [meals['Gulab Jamun (3)'], 1]],
      delivery: { status: 'delivered', assigned: when(5), picked: when(5), delivered: when(5) },
      review: { rating: 4, comment: 'Great nihari, delivery a bit slow.' },
    });
    placeOrder({
      date: when(4), orderStatus: 'delivered', payStatus: 'paid', customer: cust3, staff: staff2,
      addr: a_c3_home, rider: rider1, payMethod: 'card',
      items: [[meals['Chicken Karahi'], 1], [meals['Seekh Kebab'], 2]],
      delivery: { status: 'delivered', assigned: when(4), picked: when(4), delivered: when(4) },
      review: { rating: 5, comment: 'Karahi was perfect.' },
    });
    placeOrder({
      date: when(3), orderStatus: 'delivered', payStatus: 'paid', customer: cust1, staff: staff2,
      addr: a_c1_home, rider: rider2, payMethod: 'cash_on_delivery',
      items: [[meals['Chicken Roll'], 3], [meals['Soft Drink'], 3]],
      delivery: { status: 'delivered', assigned: when(3), picked: when(3), delivered: when(3) },
    });
    placeOrder({
      date: when(2), orderStatus: 'out_for_delivery', payStatus: 'paid', customer: cust2, staff: staff1,
      addr: a_c2_home, rider: rider1, payMethod: 'card',
      items: [[meals['Vegetable Pulao'], 2], [meals['Kheer'], 2]],
      delivery: { status: 'picked_up', assigned: when(2), picked: when(2), delivered: null },
    });
    placeOrder({
      date: when(1), orderStatus: 'preparing', payStatus: 'paid', customer: cust3, staff: staff2,
      addr: a_c3_home, payMethod: 'card',
      items: [[meals['Chicken Biryani'], 1], [meals['Samosa (2 pcs)'], 2]],
      delivery: { status: 'pending', assigned: null, picked: null, delivered: null },
    });
    // A fresh, unpaid order still sitting in the queue.
    placeOrder({
      date: when(0), orderStatus: 'placed', payStatus: 'pending', customer: cust1,
      addr: a_c1_home, payMethod: 'cash_on_delivery',
      items: [[meals['Beef Nihari'], 1], [meals['Fresh Lime'], 1]],
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { seed };
