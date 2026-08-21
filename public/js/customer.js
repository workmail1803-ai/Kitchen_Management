// ============================================================================
//  customer.js  -  Customer dashboard views.
//  Covers: browse/search/filter (F1), cart + place order (F2), order tracking
//  (F3), payment (F7), reviews (F8), address book (F11), recommendations (F13).
// ============================================================================
const Customer = (function () {
  const el = UI.el, money = UI.money;

  // ------------------------------- CART ------------------------------------
  function cart() { return App.state.cart; }

  function initCart() { renderFab(); }

  function renderFab() {
    document.querySelectorAll('.cart-fab').forEach(n => n.remove());
    const count = cart().reduce((s, i) => s + i.quantity, 0);
    if (count === 0) return;
    const total = cart().reduce((s, i) => s + i.quantity * i.price, 0);
    document.body.appendChild(
      el('button', { class: 'cart-fab', onclick: openCart }, `🛒 ${count} item${count > 1 ? 's' : ''} · ${money(total)}`));
  }

  function addToCart(meal) {
    const found = cart().find(i => i.meal_id === meal.meal_id);
    if (found) found.quantity++;
    else cart().push({ meal_id: meal.meal_id, name: meal.name, price: meal.price, image_url: meal.image_url, quantity: 1 });
    UI.toast(`Added ${meal.name}`, 'ok');
    renderFab();
  }

  function setQty(mealId, delta) {
    const item = cart().find(i => i.meal_id === mealId);
    if (!item) return;
    item.quantity += delta;
    if (item.quantity <= 0) App.state.cart = cart().filter(i => i.meal_id !== mealId);
    renderFab(); openCart();
  }

  function closeCart() { document.getElementById('cart-panel').classList.add('hidden'); }

  async function openCart() {
    const panel = document.getElementById('cart-panel');
    panel.classList.remove('hidden');
    const total = cart().reduce((s, i) => s + i.quantity * i.price, 0);

    // Load addresses for the delivery selector.
    let addresses = [];
    try { addresses = (await API.get('/addresses')).addresses; } catch {}

    panel.innerHTML = '';
    panel.append(
      el('div', { class: 'cart-head' }, el('h3', null, '🛒 Your Cart'),
        el('button', { class: 'btn btn-ghost btn-sm', onclick: closeCart }, '✕')),
      el('div', { class: 'cart-body' },
        cart().length === 0 ? UI.empty('🛒', 'Your cart is empty.') :
        cart().map(i => el('div', { class: 'cart-item' },
          el('span', { class: 'ci-emoji' }, i.image_url || '🍽️'),
          el('div', { class: 'ci-info' }, el('div', { style: 'font-weight:600' }, i.name),
            el('div', { class: 'muted', style: 'font-size:13px' }, money(i.price))),
          el('div', { class: 'qty' },
            el('button', { onclick: () => setQty(i.meal_id, -1) }, '−'),
            el('span', null, i.quantity),
            el('button', { onclick: () => setQty(i.meal_id, +1) }, '+'))))),
      el('div', { class: 'cart-foot' },
        el('div', { class: 'spread', style: 'margin-bottom:12px' },
          el('span', { class: 'muted' }, 'Total'), el('span', { class: 'price', style: 'font-size:20px' }, money(total))),
        cart().length > 0 && el('div', { class: 'field' },
          el('label', null, 'Deliver to',
            el('select', { id: 'cart-addr' }, ...(addresses.length
              ? addresses.map(a => el('option', { value: a.a_id, selected: a.is_default },
                  `${a.label || 'Address'} — ${a.city}${a.is_default ? ' (default)' : ''}`))
              : [el('option', { value: '' }, 'No address — add one first')])))),
        cart().length > 0 && el('div', { class: 'field' },
          el('label', null, 'Payment method',
            el('select', { id: 'cart-pay' },
              el('option', { value: 'card' }, 'Card'),
              el('option', { value: 'cash_on_delivery' }, 'Cash on delivery'),
              el('option', { value: 'wallet' }, 'Wallet'),
              el('option', { value: 'bank_transfer' }, 'Bank transfer')))),
        cart().length > 0 && el('button', { class: 'btn btn-primary btn-block', onclick: checkout }, 'Place order 🍽️')));
  }

  async function checkout() {
    const addrSel = document.getElementById('cart-addr');
    const paySel = document.getElementById('cart-pay');
    const address_id = addrSel && addrSel.value ? Number(addrSel.value) : null;
    const payment_method = paySel ? paySel.value : 'card';
    try {
      const { order } = await API.post('/orders', {
        items: cart().map(i => ({ meal_id: i.meal_id, quantity: i.quantity })),
        address_id, payment_method,
      });
      App.state.cart = [];
      renderFab(); closeCart();
      App.refreshNotifications();
      UI.toast(`Order #${order.order_id} placed!`, 'ok');
      // Offer to pay right away (unless cash on delivery).
      if (payment_method !== 'cash_on_delivery') payNow(order.order_id, order.total_amount);
      App.go('orders');
    } catch (e) { UI.toast(e.message, 'err'); }
  }

  // ------------------------------- MENU (F1) -------------------------------
  const filters = { q: '', category: '', min_price: '', max_price: '', available: '', sort: '' };

  async function menu(main) {
    const { categories } = await API.get('/categories');
    const container = el('div', null,
      el('div', { class: 'page-head' },
        el('div', null, el('h2', null, 'Browse Menu'), el('p', null, 'Search and filter meals, then add them to your cart.'))),
      el('div', { class: 'panel', style: 'padding:14px 16px' },
        el('div', { class: 'toolbar' },
          el('input', { class: 'mini', placeholder: '🔍 Search meals…', style: 'min-width:200px', value: filters.q,
            oninput: (e) => { filters.q = e.target.value; debouncedLoad(); } }),
          el('select', { class: 'mini', onchange: (e) => { filters.category = e.target.value; loadMeals(); } },
            el('option', { value: '' }, 'All categories'),
            ...categories.map(c => el('option', { value: c.category_id, selected: String(c.category_id) === filters.category }, c.name))),
          el('input', { class: 'mini', type: 'number', placeholder: 'Min Rs', style: 'width:100px', value: filters.min_price,
            oninput: (e) => { filters.min_price = e.target.value; debouncedLoad(); } }),
          el('input', { class: 'mini', type: 'number', placeholder: 'Max Rs', style: 'width:100px', value: filters.max_price,
            oninput: (e) => { filters.max_price = e.target.value; debouncedLoad(); } }),
          el('select', { class: 'mini', onchange: (e) => { filters.available = e.target.value; loadMeals(); } },
            el('option', { value: '' }, 'All'),
            el('option', { value: '1', selected: filters.available === '1' }, 'Available only'),
            el('option', { value: '0', selected: filters.available === '0' }, 'Sold out')),
          el('select', { class: 'mini', onchange: (e) => { filters.sort = e.target.value; loadMeals(); } },
            el('option', { value: '' }, 'Sort: Name'),
            el('option', { value: 'price_asc', selected: filters.sort === 'price_asc' }, 'Price ↑'),
            el('option', { value: 'price_desc', selected: filters.sort === 'price_desc' }, 'Price ↓'),
            el('option', { value: 'rating', selected: filters.sort === 'rating' }, 'Top rated'),
            el('option', { value: 'popular', selected: filters.sort === 'popular' }, 'Most popular')))),
      el('div', { id: 'meal-grid', class: 'grid cards' }));
    App.setMain(container);
    loadMeals();
  }

  let debounceTimer;
  function debouncedLoad() { clearTimeout(debounceTimer); debounceTimer = setTimeout(loadMeals, 300); }

  async function loadMeals() {
    const grid = document.getElementById('meal-grid');
    if (!grid) return;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v !== '') qs.set(k, v);
    const { meals } = await API.get('/meals?' + qs.toString());
    grid.innerHTML = '';
    if (!meals.length) { grid.appendChild(UI.empty('🍽️', 'No meals match your filters.')); return; }
    for (const m of meals) grid.appendChild(mealCard(m));
  }

  function mealCard(m) {
    return el('div', { class: 'card meal-card' },
      el('div', { class: 'meal-thumb' }, m.image_url || '🍽️'),
      el('div', { class: 'meal-body' },
        el('div', { class: 'meal-title' }, el('span', null, m.name),
          m.avg_rating ? el('span', { class: 'rating' }, '★ ' + m.avg_rating) : null),
        el('div', { class: 'meal-desc' }, m.description || ''),
        el('div', { class: 'meal-meta' },
          el('span', { class: 'price' }, money(m.price)),
          m.is_available
            ? el('button', { class: 'btn btn-primary btn-sm', onclick: () => addToCart(m) }, '+ Add')
            : el('span', { class: 'tag soldout' }, 'Sold out')),
        el('div', { class: 'muted', style: 'font-size:11.5px' },
          (m.category_name || 'Uncategorized') + (m.stock_quantity <= 10 && m.is_available ? ` · only ${m.stock_quantity} left` : ''))));
  }

  // ------------------------------- ORDERS (F3) -----------------------------
  async function orders(main) {
    const { orders } = await API.get('/orders');
    const container = el('div', null,
      el('div', { class: 'page-head' }, el('div', null, el('h2', null, 'My Orders'),
        el('p', null, 'Track status, pay pending orders, and review delivered ones.'))));
    if (!orders.length) { container.appendChild(UI.empty('📦', "You haven't ordered yet. Head to the Menu!")); App.setMain(container); return; }
    for (const o of orders) container.appendChild(orderRow(o));
    App.setMain(container);
  }

  function orderRow(o) {
    const actions = el('div', { class: 'o-side' },
      UI.statusTag(o.order_status), UI.statusTag(o.payment_status),
      el('span', { class: 'price' }, money(o.total_amount)),
      el('button', { class: 'btn btn-ghost btn-sm', onclick: () => trackOrder(o.order_id) }, 'Track'));
    if (o.payment_status === 'pending' && o.order_status !== 'cancelled')
      actions.appendChild(el('button', { class: 'btn btn-primary btn-sm', onclick: () => payNow(o.order_id, o.total_amount) }, 'Pay'));
    if (o.order_status === 'delivered')
      actions.appendChild(el('button', { class: 'btn btn-accent btn-sm', onclick: () => reviewOrder(o.order_id) }, '★ Review'));
    return el('div', { class: 'order-row' },
      el('div', { class: 'o-main' }, el('span', { class: 'o-id' }, 'Order #' + o.order_id),
        el('span', { class: 'o-items' }, `${o.line_items} item(s) · ${UI.fmtDate(o.order_date)}`)),
      actions);
  }

  async function trackOrder(orderId) {
    const data = await API.get(`/orders/${orderId}/track`);
    const full = await API.get(`/orders/${orderId}`);
    const o = full.order;
    const timeline = el('div', { class: 'timeline' }, ...data.timeline.map(t =>
      el('div', { class: 'tl-step ' + (t.done ? 'done ' : '') + (t.current ? 'current' : '') },
        el('div', { class: 'tl-dot' }, t.done ? '✓' : ''),
        el('div', { class: 'tl-label' }, t.status.replace(/_/g, ' ')))));

    const items = el('div', { class: 'inline-list' }, ...o.items.map(it =>
      el('div', { class: 'spread' },
        el('span', null, `${it.image_url || '🍽️'} ${it.name} × ${it.quantity}`),
        el('span', { class: 'muted' }, money(it.line_total)))));

    UI.modal({
      title: `Order #${orderId}`, submitText: 'Close',
      onSubmit: (v, close) => close(),
      extra: el('div', null,
        data.cancelled ? el('p', { class: 'tag cancelled' }, 'This order was cancelled') : timeline,
        el('div', { class: 'divider' }),
        items,
        el('div', { class: 'divider' }),
        el('div', { class: 'spread' }, el('strong', null, 'Total'), el('span', { class: 'price' }, money(o.total_amount))),
        o.rider_name ? el('p', { class: 'muted', style: 'margin-top:8px' }, '🛵 Rider: ' + o.rider_name) : null,
        (o.order_status !== 'delivered' && o.order_status !== 'out_for_delivery' && o.order_status !== 'cancelled')
          ? el('button', { class: 'btn btn-danger btn-sm', style: 'margin-top:12px',
              onclick: () => cancelOrder(orderId) }, 'Cancel order') : null),
    });
  }

  function cancelOrder(orderId) {
    UI.confirm('Cancel this order? Stock will be restored.', async () => {
      try { await API.patch(`/orders/${orderId}/cancel`); UI.toast('Order cancelled', 'ok');
        document.getElementById('modal-root').innerHTML = ''; App.refreshNotifications(); App.reload();
      } catch (e) { UI.toast(e.message, 'err'); }
    }, 'Cancel order');
  }

  // ------------------------------- PAYMENT (F7) ----------------------------
  function payNow(orderId, amount) {
    UI.modal({
      title: `Pay for Order #${orderId}`,
      fields: [{ name: 'payment_method', label: 'Payment method', type: 'select', value: 'card', options: [
        { value: 'card', label: 'Card' }, { value: 'wallet', label: 'Wallet' },
        { value: 'bank_transfer', label: 'Bank transfer' }, { value: 'cash_on_delivery', label: 'Cash on delivery' }] },
        { name: 'outcome', label: 'Simulate gateway result', type: 'select', value: 'paid', options: [
          { value: 'paid', label: '✅ Success' }, { value: 'failed', label: '❌ Failure' }] }],
      submitText: 'Pay ' + money(amount),
      extra: el('p', { class: 'muted', style: 'font-size:13px' }, 'This is a simulated payment gateway for the project demo.'),
      onSubmit: async (v, close) => {
        const r = await API.post('/payments/pay', { order_id: orderId, payment_method: v.payment_method, outcome: v.outcome });
        close(); App.refreshNotifications();
        UI.toast(r.order.payment_status === 'paid' ? 'Payment successful ✅' : 'Payment failed ❌',
          r.order.payment_status === 'paid' ? 'ok' : 'err');
        App.reload();
      },
    });
  }

  // ------------------------------- REVIEWS (F8) ----------------------------
  async function reviews(main) {
    const [{ orders: reviewable }, { reviews: mine }] = await Promise.all([
      API.get('/reviews/reviewable'), API.get('/reviews/my')]);
    const container = el('div', null,
      el('div', { class: 'page-head' }, el('div', null, el('h2', null, 'Reviews & Ratings'),
        el('p', null, 'You can review an order only after it has been delivered.'))));

    container.appendChild(el('div', { class: 'panel' }, el('h3', null, '🕓 Awaiting your review'),
      reviewable.length ? el('div', { class: 'inline-list' }, ...reviewable.map(o =>
        el('div', { class: 'spread' },
          el('span', null, `Order #${o.order_id} · ${money(o.total_amount)} · ${UI.fmtDate(o.order_date)}`),
          el('button', { class: 'btn btn-accent btn-sm', onclick: () => reviewOrder(o.order_id) }, '★ Write review'))))
        : el('p', { class: 'muted' }, 'No delivered orders awaiting review.')));

    container.appendChild(el('div', { class: 'panel' }, el('h3', null, '⭐ My reviews'),
      mine.length ? el('div', { class: 'inline-list' }, ...mine.map(r =>
        el('div', { class: 'spread', style: 'align-items:flex-start' },
          el('div', null, el('div', { class: 'stars' }, UI.stars(r.rating)),
            el('div', { class: 'muted', style: 'font-size:13px' }, r.comment || '(no comment)'),
            el('div', { class: 'muted', style: 'font-size:11px' }, `Order #${r.order_id} · ${UI.fmtDate(r.created_at)}`)),
          el('div', null,
            el('button', { class: 'btn btn-ghost btn-xs', onclick: () => reviewOrder(r.order_id, r) }, 'Edit'),
            el('button', { class: 'btn btn-danger btn-xs', onclick: () => delReview(r.reviewer_id) }, 'Delete')))))
        : el('p', { class: 'muted' }, 'You have not written any reviews yet.')));
    App.setMain(container);
  }

  function reviewOrder(orderId, existing) {
    UI.modal({
      title: (existing ? 'Edit' : 'Review') + ` Order #${orderId}`,
      fields: [
        { name: 'rating', label: 'Rating (1–5)', type: 'select', value: existing ? existing.rating : '5',
          options: [5, 4, 3, 2, 1].map(n => ({ value: n, label: '★'.repeat(n) + ` (${n})` })) },
        { name: 'comment', label: 'Comment', type: 'textarea', value: existing ? existing.comment : '', placeholder: 'How was it?' }],
      submitText: existing ? 'Update review' : 'Submit review',
      onSubmit: async (v, close) => {
        if (existing) await API.put(`/reviews/${existing.reviewer_id}`, { rating: Number(v.rating), comment: v.comment });
        else await API.post('/reviews', { order_id: orderId, rating: Number(v.rating), comment: v.comment });
        close(); UI.toast('Thanks for your review!', 'ok');
        App.go('reviews');
      },
    });
  }

  function delReview(id) {
    UI.confirm('Delete this review?', async () => { await API.del(`/reviews/${id}`); UI.toast('Review deleted', 'ok'); App.reload(); }, 'Delete');
  }

  // ------------------------------- RECOMMENDATIONS (F13) -------------------
  async function recommendations(main) {
    const { basis, recommendations } = await API.get('/reviews/recommendations');
    const container = el('div', null,
      el('div', { class: 'page-head' }, el('div', null, el('h2', null, 'Recommended For You'),
        el('p', null, 'Personalized picks — ' + basis + '.'))),
      el('div', { class: 'grid cards' }, ...recommendations.map(m => mealCard({
        meal_id: m.meal_id, name: m.name, description: m.category_name, price: m.price,
        image_url: m.image_url, is_available: 1, avg_rating: m.avg_rating, category_name: m.category_name, stock_quantity: 100 }))));
    App.setMain(container);
  }

  // ------------------------------- ADDRESSES (F11) -------------------------
  async function addresses(main) {
    const { addresses } = await API.get('/addresses');
    const container = el('div', null,
      el('div', { class: 'page-head' },
        el('div', null, el('h2', null, 'Address Book'), el('p', null, 'Manage delivery addresses and choose a default.')),
        el('button', { class: 'btn btn-primary', onclick: () => editAddress() }, '+ Add address')));
    if (!addresses.length) container.appendChild(UI.empty('📍', 'No addresses yet. Add one to start ordering.'));
    else container.appendChild(el('div', { class: 'grid cards' }, ...addresses.map(a =>
      el('div', { class: 'card card-pad' },
        el('div', { class: 'spread' }, el('strong', null, a.label || 'Address'),
          a.is_default ? el('span', { class: 'tag delivered' }, 'Default') : null),
        el('p', { class: 'muted', style: 'margin:8px 0' }, `${a.city}${a.state ? ', ' + a.state : ''} ${a.postal_code || ''}`.trim() + `\n${a.country}`),
        el('div', { style: 'display:flex;gap:6px;margin-top:6px' },
          !a.is_default ? el('button', { class: 'btn btn-ghost btn-xs', onclick: async () => {
            await API.patch(`/addresses/${a.a_id}/default`); UI.toast('Default updated', 'ok'); App.reload(); } }, 'Set default') : null,
          el('button', { class: 'btn btn-ghost btn-xs', onclick: () => editAddress(a) }, 'Edit'),
          el('button', { class: 'btn btn-danger btn-xs', onclick: () => {
            UI.confirm('Delete this address?', async () => { await API.del(`/addresses/${a.a_id}`); UI.toast('Deleted', 'ok'); App.reload(); }, 'Delete'); } }, 'Delete'))))));
    App.setMain(container);
  }

  function editAddress(a) {
    UI.modal({
      title: a ? 'Edit address' : 'Add address',
      fields: [
        { name: 'label', label: 'Label', value: a ? a.label : '', placeholder: 'Home / Office' },
        { name: 'city', label: 'City', value: a ? a.city : '', required: true },
        { name: 'state', label: 'State / Province', value: a ? a.state : '' },
        { name: 'postal_code', label: 'Postal code', value: a ? a.postal_code : '' },
        { name: 'country', label: 'Country', value: a ? a.country : 'Pakistan' }],
      submitText: a ? 'Save' : 'Add',
      onSubmit: async (v, close) => {
        if (!v.city) throw new Error('City is required.');
        if (a) await API.put(`/addresses/${a.a_id}`, v);
        else await API.post('/addresses', { ...v, is_default: false });
        close(); UI.toast('Address saved', 'ok'); App.reload();
      },
    });
  }

  return { initCart, menu, orders, reviews, recommendations, addresses };
})();
