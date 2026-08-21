// ============================================================================
//  admin.js  -  Admin dashboard views.
//  Covers: analytics (F9 - KPIs, top meals, revenue by category, cook
//  performance, daily revenue), order oversight, meal & category CRUD,
//  and user management.
// ============================================================================
const Admin = (function () {
  const el = UI.el, money = UI.money;

  // ------------------------------- ANALYTICS (F9) --------------------------
  async function analytics(main) {
    const d = await API.get('/admin/analytics');
    const k = d.kpis;
    const container = el('div', null,
      el('div', { class: 'page-head' }, el('div', null, el('h2', null, 'Analytics Dashboard'),
        el('p', null, 'Live business metrics powered by SQL aggregate queries and views.'))));

    container.appendChild(el('div', { class: 'grid kpis' },
      kpi('Total Revenue', money(k.total_revenue), 'from paid orders'),
      kpi('Orders', k.total_orders, `${k.paid_orders} paid · ${k.pending_payments} pending`),
      kpi('Avg Order Value', money(k.avg_order_value || 0), 'per paid order'),
      kpi('Customers', k.total_customers, 'registered'),
      kpi('Meals', k.total_meals, `${k.sold_out_meals} sold out`)));

    // Top selling meals — horizontal bars
    const maxUnits = Math.max(1, ...d.topMeals.map(m => m.units_sold));
    container.appendChild(el('div', { class: 'panel' }, el('h3', null, '🔥 Top-Selling Meals'),
      d.topMeals.length ? el('div', { class: 'inline-list' }, ...d.topMeals.map(m =>
        el('div', null,
          el('div', { class: 'spread', style: 'margin-bottom:3px' },
            el('span', null, m.meal_name, el('span', { class: 'muted', style: 'font-size:12px' }, '  · ' + (m.category_name || '—'))),
            el('span', { class: 'muted' }, `${m.units_sold} sold · ${money(m.revenue)}`)),
          el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: `width:${Math.round(m.units_sold / maxUnits * 100)}%` })))))
        : el('p', { class: 'muted' }, 'No sales yet.')));

    // Two-column: revenue by category + payment methods
    const maxCatRev = Math.max(1, ...d.revenueByCategory.map(c => c.revenue));
    const twoCol = el('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(300px,1fr))' });
    twoCol.appendChild(el('div', { class: 'panel' }, el('h3', null, '💰 Revenue by Category'),
      el('div', { class: 'inline-list' }, ...d.revenueByCategory.map(c =>
        el('div', null,
          el('div', { class: 'spread', style: 'margin-bottom:3px' }, el('span', null, c.category_name),
            el('span', { class: 'muted' }, money(c.revenue))),
          el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: `width:${Math.round(c.revenue / maxCatRev * 100)}%;background:linear-gradient(90deg,var(--accent),#1f6d55)` })))))));
    twoCol.appendChild(el('div', { class: 'panel' }, el('h3', null, '💳 Payments & Order Status'),
      el('h4', { class: 'muted', style: 'font-size:12px;text-transform:uppercase;margin-bottom:6px' }, 'By payment method'),
      el('div', { class: 'toolbar' }, ...(d.paymentBreakdown.length ? d.paymentBreakdown.map(p =>
        el('span', { class: 'tag paid' }, `${p.payment_method.replace(/_/g, ' ')}: ${money(p.total)} (${p.count})`)) : [el('span', { class: 'muted' }, 'none')])),
      el('div', { class: 'divider' }),
      el('h4', { class: 'muted', style: 'font-size:12px;text-transform:uppercase;margin-bottom:6px' }, 'By order status'),
      el('div', { class: 'toolbar' }, ...d.statusBreakdown.map(s => el('span', { class: 'tag ' + s.order_status }, `${s.order_status.replace(/_/g, ' ')}: ${s.count}`)))));
    container.appendChild(twoCol);

    // Cook performance table
    container.appendChild(el('div', { class: 'panel' }, el('h3', null, '👨‍🍳 Cook Performance'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'tbl' },
        el('thead', null, el('tr', null, ...['Cook', 'Shift', 'Kitchen', 'Meals', 'Units', 'Revenue'].map(h => el('th', null, h)))),
        el('tbody', null, ...d.cookPerformance.map(c => el('tr', null,
          el('td', null, c.cook_name), el('td', null, c.shift_timing || '—'), el('td', null, c.kitchen_name || '—'),
          el('td', null, c.meals_assigned), el('td', null, c.units_prepared), el('td', null, money(c.revenue_generated)))))))));

    // Daily revenue mini bars
    const days = d.dailyRevenue.slice().reverse();
    const maxDay = Math.max(1, ...days.map(x => x.revenue));
    container.appendChild(el('div', { class: 'panel' }, el('h3', null, '📈 Daily Revenue'),
      days.length ? el('div', { style: 'display:flex;gap:8px;align-items:flex-end;height:150px;padding-top:10px' }, ...days.map(x =>
        el('div', { style: 'flex:1;display:flex;flex-direction:column;align-items:center;gap:5px;height:100%;justify-content:flex-end' },
          el('span', { class: 'muted', style: 'font-size:11px' }, money(x.revenue)),
          el('div', { style: `width:100%;max-width:46px;background:linear-gradient(180deg,var(--primary),var(--primary-dark));border-radius:6px 6px 0 0;height:${Math.round(x.revenue / maxDay * 100)}%;min-height:4px` }),
          el('span', { class: 'muted', style: 'font-size:11px' }, (x.day || '').slice(5)))))
        : el('p', { class: 'muted' }, 'No revenue data.')));

    App.setMain(container);
  }

  // ------------------------------- ORDERS ----------------------------------
  async function orders(main) {
    const { orders } = await API.get('/orders');
    const container = el('div', null,
      el('div', { class: 'page-head' }, el('div', null, el('h2', null, 'All Orders'),
        el('p', null, 'Every order across the platform (from the v_order_details view).'))));
    container.appendChild(el('div', { class: 'table-wrap' }, el('table', { class: 'tbl' },
      el('thead', null, el('tr', null, ...['Order', 'Customer', 'Items', 'Qty', 'Total', 'Status', 'Payment', 'Rider', 'Date'].map(h => el('th', null, h)))),
      el('tbody', null, ...orders.map(o => el('tr', null,
        el('td', null, '#' + o.order_id), el('td', null, o.customer_name),
        el('td', null, o.line_items), el('td', null, o.total_qty),
        el('td', null, money(o.total_amount)),
        el('td', null, UI.statusTag(o.order_status)), el('td', null, UI.statusTag(o.payment_status)),
        el('td', null, o.rider_name || '—'), el('td', null, UI.fmtDate(o.order_date))))))));
    App.setMain(container);
  }

  // ------------------------------- MEALS CRUD ------------------------------
  async function meals(main) {
    const [{ meals }, { categories }, cooksRes] = await Promise.all([
      API.get('/meals?sort=price_asc'), API.get('/categories'), API.get('/cooks').catch(() => ({ cooks: [] }))]);
    const cooks = cooksRes.cooks || [];
    const container = el('div', null,
      el('div', { class: 'page-head' },
        el('div', null, el('h2', null, 'Manage Meals'), el('p', null, 'Create, edit and remove menu items.')),
        el('button', { class: 'btn btn-primary', onclick: () => editMeal(null, categories, cooks) }, '+ Add meal')));
    container.appendChild(el('div', { class: 'table-wrap' }, el('table', { class: 'tbl' },
      el('thead', null, el('tr', null, ...['Meal', 'Category', 'Cook', 'Price', 'Stock', 'Status', ''].map(h => el('th', null, h)))),
      el('tbody', null, ...meals.map(m => el('tr', null,
        el('td', null, `${m.image_url || '🍽️'} ${m.name}`),
        el('td', null, m.category_name || '—'), el('td', null, m.cook_name || '—'),
        el('td', null, money(m.price)), el('td', null, m.stock_quantity),
        el('td', null, m.is_available ? el('span', { class: 'tag delivered' }, 'available') : el('span', { class: 'tag soldout' }, 'sold out')),
        el('td', null,
          el('button', { class: 'btn btn-ghost btn-xs', onclick: () => editMeal(m, categories, cooks) }, 'Edit'),
          el('button', { class: 'btn btn-danger btn-xs', onclick: () => {
            UI.confirm(`Delete ${m.name}?`, async () => {
              try { await API.del(`/meals/${m.meal_id}`); UI.toast('Deleted', 'ok'); App.reload(); }
              catch (e) { UI.toast(e.message, 'err'); } }, 'Delete'); } }, 'Del'))))))));
    App.setMain(container);
  }

  function editMeal(m, categories, cooks) {
    UI.modal({
      title: m ? 'Edit meal' : 'Add meal',
      fields: [
        { name: 'name', label: 'Name', value: m ? m.name : '', required: true },
        { name: 'description', label: 'Description', type: 'textarea', value: m ? m.description : '' },
        { name: 'price', label: 'Price (Rs)', type: 'number', step: '0.01', value: m ? m.price : '' },
        { name: 'image_url', label: 'Emoji / image', value: m ? m.image_url : '🍽️' },
        { name: 'stock_quantity', label: 'Stock', type: 'number', value: m ? m.stock_quantity : 100 },
        { name: 'category_id', label: 'Category', type: 'select', value: m ? m.category_id : '',
          options: [{ value: '', label: '—' }, ...categories.map(c => ({ value: c.category_id, label: c.name }))] },
        { name: 'cook_id', label: 'Cook', type: 'select', value: m ? m.cook_id : '',
          options: [{ value: '', label: '—' }, ...cooks.map(c => ({ value: c.cook_id, label: c.name }))] }],
      submitText: m ? 'Save' : 'Add',
      onSubmit: async (v, close) => {
        if (!v.name || v.price === '') throw new Error('Name and price are required.');
        const body = { ...v, price: Number(v.price), stock_quantity: Number(v.stock_quantity),
          category_id: v.category_id || null, cook_id: v.cook_id || null };
        if (m) await API.put(`/meals/${m.meal_id}`, { ...body, is_available: m.is_available });
        else await API.post('/meals', body);
        close(); UI.toast('Meal saved', 'ok'); App.reload();
      },
    });
  }

  // ------------------------------- CATEGORIES ------------------------------
  async function categories(main) {
    const { categories } = await API.get('/categories');
    const container = el('div', null,
      el('div', { class: 'page-head' },
        el('div', null, el('h2', null, 'Meal Categories'), el('p', null, 'Organize the menu into categories.')),
        el('button', { class: 'btn btn-primary', onclick: () => editCat() }, '+ Add category')),
      el('div', { class: 'grid cards' }, ...categories.map(c =>
        el('div', { class: 'card card-pad' },
          el('div', { class: 'spread' }, el('strong', null, c.name), el('span', { class: 'tag ready' }, c.meal_count + ' meals')),
          el('p', { class: 'muted', style: 'margin:8px 0' }, c.description || 'No description'),
          el('div', { style: 'display:flex;gap:6px' },
            el('button', { class: 'btn btn-ghost btn-xs', onclick: () => editCat(c) }, 'Edit'),
            el('button', { class: 'btn btn-danger btn-xs', onclick: () => {
              UI.confirm(`Delete ${c.name}?`, async () => { await API.del(`/categories/${c.category_id}`); UI.toast('Deleted', 'ok'); App.reload(); }, 'Delete'); } }, 'Delete'))))));
    App.setMain(container);
  }

  function editCat(c) {
    UI.modal({
      title: c ? 'Edit category' : 'Add category',
      fields: [
        { name: 'name', label: 'Name', value: c ? c.name : '', required: true },
        { name: 'description', label: 'Description', type: 'textarea', value: c ? c.description : '' }],
      submitText: c ? 'Save' : 'Add',
      onSubmit: async (v, close) => {
        if (c) await API.put(`/categories/${c.category_id}`, v); else await API.post('/categories', v);
        close(); UI.toast('Category saved', 'ok'); App.reload();
      },
    });
  }

  // ------------------------------- USERS -----------------------------------
  async function users(main) {
    const { users } = await API.get('/admin/users');
    const container = el('div', null,
      el('div', { class: 'page-head' }, el('div', null, el('h2', null, 'User Management'),
        el('p', null, 'Activate, deactivate or remove platform users.'))));
    container.appendChild(el('div', { class: 'table-wrap' }, el('table', { class: 'tbl' },
      el('thead', null, el('tr', null, ...['ID', 'Name', 'Email', 'Phone', 'Role', 'Status', ''].map(h => el('th', null, h)))),
      el('tbody', null, ...users.map(u => el('tr', null,
        el('td', null, u.user_id), el('td', null, u.full_name), el('td', null, u.email),
        el('td', null, u.phone_no || '—'),
        el('td', null, el('span', { class: 'role-badge' }, u.role.replace('_', ' '))),
        el('td', null, u.is_active ? el('span', { class: 'tag delivered' }, 'active') : el('span', { class: 'tag cancelled' }, 'inactive')),
        el('td', null,
          el('button', { class: 'btn btn-ghost btn-xs', onclick: async () => {
            await API.patch(`/admin/users/${u.user_id}/active`); UI.toast('Updated', 'ok'); App.reload(); } }, u.is_active ? 'Deactivate' : 'Activate'),
          el('button', { class: 'btn btn-danger btn-xs', onclick: () => {
            UI.confirm(`Delete ${u.full_name}?`, async () => {
              try { await API.del(`/admin/users/${u.user_id}`); UI.toast('Deleted', 'ok'); App.reload(); }
              catch (e) { UI.toast(e.message, 'err'); } }, 'Delete'); } }, 'Del'))))))));
    App.setMain(container);
  }

  function kpi(label, value, sub) {
    return el('div', { class: 'kpi' }, el('div', { class: 'k-label' }, label),
      el('div', { class: 'k-value' }, value), el('div', { class: 'k-sub' }, sub));
  }

  return { analytics, orders, meals, categories, users };
})();
