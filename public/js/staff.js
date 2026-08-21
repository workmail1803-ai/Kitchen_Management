// ============================================================================
//  staff.js  -  Kitchen-staff dashboard views.
//  Covers: order queue + accept/manage (F4), cook shift & workload mgmt (F5),
//  kitchens, and stock / availability auto-toggle demo (F12).
// ============================================================================
const Staff = (function () {
  const el = UI.el, money = UI.money;

  // ------------------------------- QUEUE (F4) ------------------------------
  async function queue(main) {
    const [{ summary, lowStock }, { orders }] = await Promise.all([
      API.get('/kitchen/summary'), API.get('/kitchen/queue')]);

    const kpis = el('div', { class: 'grid kpis' },
      kpi('New', summary.new_orders || 0, 'awaiting acceptance'),
      kpi('Preparing', summary.preparing || 0, 'in the kitchen'),
      kpi('Ready', summary.ready || 0, 'awaiting pickup'),
      kpi('Out for delivery', summary.out_for_delivery || 0, 'on the way'),
      kpi('Delivered', summary.delivered_total || 0, 'all-time'));

    const container = el('div', null,
      el('div', { class: 'page-head' }, el('div', null, el('h2', null, 'Kitchen Queue'),
        el('p', null, 'Accept incoming orders and move them through preparation.'))),
      kpis);

    if (lowStock.length) container.appendChild(el('div', { class: 'panel', style: 'border-color:#ffd9c8;background:var(--primary-soft)' },
      el('h3', null, '⚠️ Low / out of stock'),
      el('div', { class: 'toolbar' }, ...lowStock.map(m =>
        el('span', { class: 'tag ' + (m.is_available ? 'pending' : 'soldout') }, `${m.name}: ${m.stock_quantity}`)))));

    const list = el('div', null);
    if (!orders.length) list.appendChild(UI.empty('✅', 'No active orders. All caught up!'));
    for (const o of orders) list.appendChild(queueRow(o));
    container.appendChild(list);
    App.setMain(container);
  }

  function queueRow(o) {
    const itemsText = o.items.map(i => `${i.name} ×${i.quantity}`).join(', ');
    const actions = el('div', { class: 'o-side' }, UI.statusTag(o.order_status), UI.statusTag(o.payment_status));
    if (o.order_status === 'placed')
      actions.appendChild(el('button', { class: 'btn btn-primary btn-sm', onclick: () => act(`/kitchen/orders/${o.order_id}/accept`, 'patch') }, 'Accept'));
    if (o.order_status === 'preparing')
      actions.appendChild(el('button', { class: 'btn btn-accent btn-sm', onclick: () => setStatus(o.order_id, 'ready') }, 'Mark ready'));
    if (o.order_status !== 'ready')
      actions.appendChild(el('button', { class: 'btn btn-danger btn-xs', onclick: () => setStatus(o.order_id, 'cancelled', true) }, 'Cancel'));
    return el('div', { class: 'order-row' },
      el('div', { class: 'o-main' },
        el('span', { class: 'o-id' }, `Order #${o.order_id} · ${o.customer_name}`),
        el('span', { class: 'o-items' }, itemsText),
        el('span', { class: 'muted', style: 'font-size:12px' }, `${o.city || ''} · ${money(o.total_amount)}`)),
      actions);
  }

  async function act(path, method) {
    try { await API[method](path); App.refreshNotifications(); App.reload(); }
    catch (e) { UI.toast(e.message, 'err'); }
  }
  async function setStatus(orderId, status, confirm) {
    const run = async () => { try { await API.patch(`/kitchen/orders/${orderId}/status`, { status });
      UI.toast('Order updated', 'ok'); App.refreshNotifications(); App.reload(); } catch (e) { UI.toast(e.message, 'err'); } };
    if (confirm) UI.confirm(`Set order #${orderId} to ${status}?`, run, 'Yes'); else run();
  }

  // ------------------------------- COOKS (F5) ------------------------------
  async function cooks(main) {
    const [{ cooks }, { kitchens }] = await Promise.all([API.get('/cooks'), API.get('/kitchens')]);
    const container = el('div', null,
      el('div', { class: 'page-head' },
        el('div', null, el('h2', null, 'Cooks & Workload'), el('p', null, 'Manage cooks, shifts and their assigned meals.')),
        el('button', { class: 'btn btn-primary', onclick: () => editCook(null, kitchens) }, '+ Add cook')));

    const maxUnits = Math.max(1, ...cooks.map(c => c.units_prepared));
    const rows = cooks.map(c => el('tr', null,
      el('td', null, el('strong', null, c.name), el('div', { class: 'muted', style: 'font-size:12px' }, (c.contacts || []).join(', ') || 'no contact')),
      el('td', null, el('span', { class: 'tag ' + (c.shift_timing === 'morning' ? 'ready' : c.shift_timing === 'evening' ? 'preparing' : 'out_for_delivery') }, c.shift_timing || '—')),
      el('td', null, c.kitchen_name || '—'),
      el('td', null, c.meals_assigned),
      el('td', { style: 'min-width:140px' },
        el('div', { class: 'spread' }, el('span', null, c.units_prepared), el('span', { class: 'muted', style: 'font-size:12px' }, money(c.revenue_generated))),
        el('div', { class: 'bar-track', style: 'margin-top:4px' }, el('div', { class: 'bar-fill', style: `width:${Math.round(c.units_prepared / maxUnits * 100)}%` }))),
      el('td', null,
        el('button', { class: 'btn btn-ghost btn-xs', onclick: () => manageCook(c, kitchens) }, 'Manage'),
        el('button', { class: 'btn btn-danger btn-xs', onclick: () => {
          UI.confirm(`Delete ${c.name}?`, async () => { await API.del(`/cooks/${c.cook_id}`); UI.toast('Cook deleted', 'ok'); App.reload(); }, 'Delete'); } }, 'Del'))));

    container.appendChild(el('div', { class: 'table-wrap' }, el('table', { class: 'tbl' },
      el('thead', null, el('tr', null, ...['Cook', 'Shift', 'Kitchen', 'Meals', 'Workload (units / revenue)', ''].map(h => el('th', null, h)))),
      el('tbody', null, ...rows))));
    App.setMain(container);
  }

  function editCook(cook, kitchens) {
    UI.modal({
      title: cook ? 'Edit cook' : 'Add cook',
      fields: [
        { name: 'name', label: 'Name', value: cook ? cook.name : '', required: true },
        { name: 'shift_timing', label: 'Shift', type: 'select', value: cook ? cook.shift_timing : 'morning',
          options: [{ value: 'morning', label: 'Morning' }, { value: 'evening', label: 'Evening' }, { value: 'night', label: 'Night' }] },
        { name: 'kitchen_id', label: 'Kitchen', type: 'select', value: cook ? cook.kitchen_id : (kitchens[0] && kitchens[0].kitchen_id),
          options: kitchens.map(k => ({ value: k.kitchen_id, label: k.name })) }],
      submitText: cook ? 'Save' : 'Add',
      onSubmit: async (v, close) => {
        if (cook) await API.put(`/cooks/${cook.cook_id}`, v);
        else await API.post('/cooks', v);
        close(); UI.toast('Cook saved', 'ok'); App.reload();
      },
    });
  }

  // Manage: contacts + assign meals to this cook (workload distribution).
  async function manageCook(cookRow, kitchens) {
    const { cook } = await API.get(`/cooks/${cookRow.cook_id}`);
    const { meals } = await API.get('/meals?available=');   // all meals
    const contactsBox = el('div', { class: 'inline-list' });
    function renderContacts() {
      contactsBox.innerHTML = '';
      (cook.contacts || []).forEach(cn => contactsBox.appendChild(el('div', { class: 'spread' },
        el('span', null, '📞 ' + cn),
        el('button', { class: 'btn btn-danger btn-xs', onclick: async () => {
          await API.del(`/cooks/${cook.cook_id}/contacts`, { contact_no: cn });
          cook.contacts = cook.contacts.filter(x => x !== cn); renderContacts(); } }, 'Remove'))));
      if (!cook.contacts || !cook.contacts.length) contactsBox.appendChild(el('p', { class: 'muted' }, 'No contact numbers.'));
    }
    renderContacts();

    const newContact = el('input', { class: 'mini', placeholder: 'Add phone number', style: 'flex:1' });
    const assignSelect = el('select', { class: 'mini', style: 'flex:1' },
      el('option', { value: '' }, 'Assign a meal to this cook…'),
      ...meals.filter(m => m.cook_id !== cook.cook_id).map(m => el('option', { value: m.meal_id }, m.name)));

    UI.modal({
      title: `Manage ${cook.name}`,
      submitText: 'Done', onSubmit: (v, close) => { close(); App.reload(); },
      extra: el('div', null,
        el('h4', { style: 'margin:4px 0 8px' }, 'Contact numbers (multivalued)'),
        contactsBox,
        el('div', { class: 'spread', style: 'margin-top:8px' }, newContact,
          el('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
            if (!newContact.value) return;
            await API.post(`/cooks/${cook.cook_id}/contacts`, { contact_no: newContact.value });
            cook.contacts = [...(cook.contacts || []), newContact.value]; newContact.value = ''; renderContacts();
          } }, 'Add')),
        el('div', { class: 'divider' }),
        el('h4', { style: 'margin:4px 0 8px' }, 'Assigned meals'),
        el('div', { class: 'inline-list' }, ...(cook.meals.length ? cook.meals.map(m =>
          el('div', { class: 'spread' }, el('span', null, m.name), el('span', { class: 'muted' }, money(m.price))))
          : [el('p', { class: 'muted' }, 'No meals assigned.')])),
        el('div', { class: 'spread', style: 'margin-top:8px' }, assignSelect,
          el('button', { class: 'btn btn-primary btn-sm', onclick: async () => {
            if (!assignSelect.value) return;
            await API.patch('/cooks/assign-meal', { meal_id: Number(assignSelect.value), cook_id: cook.cook_id });
            UI.toast('Meal assigned', 'ok');
            const m = meals.find(x => x.meal_id === Number(assignSelect.value));
            cook.meals.push(m); document.getElementById('modal-root').innerHTML = ''; manageCook(cookRow, kitchens);
          } }, 'Assign'))),
    });
  }

  // ------------------------------- KITCHENS --------------------------------
  async function kitchens(main) {
    const { kitchens } = await API.get('/kitchens');
    const isAdmin = App.state.user.role === 'admin';
    const container = el('div', null,
      el('div', { class: 'page-head' },
        el('div', null, el('h2', null, 'Kitchens'), el('p', null, 'Cloud-kitchen locations and their capacity.')),
        isAdmin ? el('button', { class: 'btn btn-primary', onclick: () => editKitchen() }, '+ Add kitchen') : null),
      el('div', { class: 'grid cards' }, ...kitchens.map(k =>
        el('div', { class: 'card card-pad' },
          el('div', { class: 'spread' }, el('strong', null, '🏢 ' + k.name), el('span', { class: 'tag ready' }, 'cap ' + k.capacity)),
          el('p', { class: 'muted', style: 'margin:8px 0' }, k.address || 'No address'),
          el('div', { class: 'muted', style: 'font-size:13px' }, `👨‍🍳 ${k.cook_count} cook(s)`),
          isAdmin ? el('div', { style: 'margin-top:10px;display:flex;gap:6px' },
            el('button', { class: 'btn btn-ghost btn-xs', onclick: () => editKitchen(k) }, 'Edit'),
            el('button', { class: 'btn btn-danger btn-xs', onclick: () => {
              UI.confirm(`Delete ${k.name}?`, async () => { await API.del(`/kitchens/${k.kitchen_id}`); UI.toast('Deleted', 'ok'); App.reload(); }, 'Delete'); } }, 'Delete')) : null))));
    App.setMain(container);
  }

  function editKitchen(k) {
    UI.modal({
      title: k ? 'Edit kitchen' : 'Add kitchen',
      fields: [
        { name: 'name', label: 'Name', value: k ? k.name : '', required: true },
        { name: 'address', label: 'Address', value: k ? k.address : '' },
        { name: 'capacity', label: 'Capacity', type: 'number', value: k ? k.capacity : 10 }],
      submitText: k ? 'Save' : 'Add',
      onSubmit: async (v, close) => {
        if (k) await API.put(`/kitchens/${k.kitchen_id}`, v); else await API.post('/kitchens', v);
        close(); UI.toast('Kitchen saved', 'ok'); App.reload();
      },
    });
  }

  // ------------------------------- STOCK (F12) -----------------------------
  async function stock(main) {
    const { meals } = await API.get('/meals?sort=price_asc');
    const container = el('div', null,
      el('div', { class: 'page-head' }, el('div', null, el('h2', null, 'Stock & Availability'),
        el('p', null, 'Restock meals. Availability auto-toggles: hitting 0 hides a meal; restocking brings it back (DB trigger).'))));
    const rows = meals.map(m => el('tr', null,
      el('td', null, `${m.image_url || '🍽️'} ${m.name}`),
      el('td', null, m.category_name || '—'),
      el('td', null, money(m.price)),
      el('td', null, el('strong', { style: m.stock_quantity <= 10 ? 'color:var(--danger)' : '' }, m.stock_quantity)),
      el('td', null, m.is_available ? el('span', { class: 'tag delivered' }, 'available') : el('span', { class: 'tag soldout' }, 'sold out')),
      el('td', null, el('button', { class: 'btn btn-ghost btn-xs', onclick: () => restock(m) }, 'Set stock'))));
    container.appendChild(el('div', { class: 'table-wrap' }, el('table', { class: 'tbl' },
      el('thead', null, el('tr', null, ...['Meal', 'Category', 'Price', 'Stock', 'Status', ''].map(h => el('th', null, h)))),
      el('tbody', null, ...rows))));
    App.setMain(container);
  }

  function restock(m) {
    UI.modal({
      title: `Set stock — ${m.name}`,
      fields: [{ name: 'quantity', label: 'New stock quantity', type: 'number', value: m.stock_quantity, min: 0 }],
      submitText: 'Update stock',
      extra: el('p', { class: 'muted', style: 'font-size:13px' }, 'Set to 0 to auto-hide the meal; any positive value re-lists it automatically.'),
      onSubmit: async (v, close) => {
        const r = await API.patch(`/meals/${m.meal_id}/restock`, { quantity: Number(v.quantity) });
        close(); UI.toast(`${r.meal.name}: ${r.meal.stock_quantity} in stock, ${r.meal.is_available ? 'available' : 'hidden'}`, 'ok');
        App.reload();
      },
    });
  }

  function kpi(label, value, sub) {
    return el('div', { class: 'kpi' }, el('div', { class: 'k-label' }, label),
      el('div', { class: 'k-value' }, value), el('div', { class: 'k-sub' }, sub));
  }

  return { queue, cooks, kitchens, stock };
})();
