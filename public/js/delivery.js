// ============================================================================
//  delivery.js  -  Delivery-person dashboard (Feature 6, rider side).
//  Riders see their assigned jobs and update pickup / delivered status.
// ============================================================================
const Delivery = (function () {
  const el = UI.el, money = UI.money;

  async function jobs(main) {
    const { orders } = await API.get('/delivery/mine');
    const active = orders.filter(o => ['ready', 'out_for_delivery'].includes(o.order_status));
    const done = orders.filter(o => o.order_status === 'delivered');

    const container = el('div', null,
      el('div', { class: 'page-head' }, el('div', null, el('h2', null, 'My Deliveries'),
        el('p', null, 'Pick up ready orders and mark them delivered.'))),
      el('div', { class: 'grid kpis' },
        kpi('Assigned / active', active.length, 'to deliver now'),
        kpi('Completed', done.length, 'all-time')));

    container.appendChild(el('div', { class: 'panel' }, el('h3', null, '🛵 Active jobs'),
      active.length ? el('div', null, ...active.map(jobRow)) : el('p', { class: 'muted' }, 'No active deliveries right now.')));

    if (done.length) container.appendChild(el('div', { class: 'panel' }, el('h3', null, '✅ Delivered'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'tbl' },
        el('thead', null, el('tr', null, ...['Order', 'Customer', 'City', 'Amount', 'Delivered at'].map(h => el('th', null, h)))),
        el('tbody', null, ...done.map(o => el('tr', null,
          el('td', null, '#' + o.order_id), el('td', null, o.customer_name),
          el('td', null, o.city || '—'), el('td', null, money(o.total_amount)),
          el('td', null, UI.fmtDate(o.delivery_at)))))))));
    App.setMain(container);
  }

  function jobRow(o) {
    const actions = el('div', { class: 'o-side' }, UI.statusTag(o.order_status));
    if (o.order_status === 'ready')
      actions.appendChild(el('button', { class: 'btn btn-primary btn-sm', onclick: () => act(o.order_id, 'pickup') }, '📦 Pick up'));
    if (o.order_status === 'out_for_delivery')
      actions.appendChild(el('button', { class: 'btn btn-accent btn-sm', onclick: () => act(o.order_id, 'delivered') }, '✓ Delivered'));
    return el('div', { class: 'order-row' },
      el('div', { class: 'o-main' },
        el('span', { class: 'o-id' }, `Order #${o.order_id} · ${o.customer_name}`),
        el('span', { class: 'o-items' }, `📍 ${o.addr_label || ''} ${o.city || ''} ${o.postal_code || ''}`.trim()),
        el('span', { class: 'muted', style: 'font-size:12px' }, `📞 ${o.customer_phone || '—'} · ${money(o.total_amount)}`)),
      actions);
  }

  async function act(orderId, what) {
    try { await API.patch(`/delivery/${orderId}/${what}`); App.refreshNotifications();
      UI.toast(what === 'pickup' ? 'Picked up' : 'Marked delivered', 'ok'); App.reload();
    } catch (e) { UI.toast(e.message, 'err'); }
  }

  function kpi(label, value, sub) {
    return el('div', { class: 'kpi' }, el('div', { class: 'k-label' }, label),
      el('div', { class: 'k-value' }, value), el('div', { class: 'k-sub' }, sub));
  }

  return { jobs };
})();
