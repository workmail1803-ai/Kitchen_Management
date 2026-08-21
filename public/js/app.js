// ============================================================================
//  app.js  -  application shell: auth, session, role-based navigation,
//  view routing, and the notifications bell/drawer.
//  View rendering is delegated to Customer / Staff / Delivery / Admin modules.
// ============================================================================
const App = (function () {
  const el = UI.el;
  const state = { user: null, cart: [] };

  // Navigation per role: { id, label, fn(container) }
  const NAV = {
    customer: [
      { id: 'menu',    label: 'Menu',        fn: (c) => Customer.menu(c) },
      { id: 'orders',  label: 'My Orders',   fn: (c) => Customer.orders(c) },
      { id: 'foryou',  label: 'For You',     fn: (c) => Customer.recommendations(c) },
      { id: 'reviews', label: 'Reviews',     fn: (c) => Customer.reviews(c) },
      { id: 'address', label: 'Addresses',   fn: (c) => Customer.addresses(c) },
    ],
    kitchen_staff: [
      { id: 'queue',    label: 'Order Queue', fn: (c) => Staff.queue(c) },
      { id: 'cooks',    label: 'Cooks',       fn: (c) => Staff.cooks(c) },
      { id: 'kitchens', label: 'Kitchens',    fn: (c) => Staff.kitchens(c) },
      { id: 'stock',    label: 'Stock',       fn: (c) => Staff.stock(c) },
    ],
    delivery_person: [
      { id: 'jobs', label: 'My Deliveries', fn: (c) => Delivery.jobs(c) },
    ],
    admin: [
      { id: 'analytics', label: 'Analytics',  fn: (c) => Admin.analytics(c) },
      { id: 'orders',    label: 'Orders',     fn: (c) => Admin.orders(c) },
      { id: 'menu',      label: 'Meals',      fn: (c) => Admin.meals(c) },
      { id: 'cats',      label: 'Categories', fn: (c) => Admin.categories(c) },
      { id: 'users',     label: 'Users',      fn: (c) => Admin.users(c) },
    ],
  };

  let currentView = null;

  // --------------------------- session / boot ------------------------------
  async function boot() {
    setupAuthScreen();
    try {
      const { user } = await API.get('/auth/me');
      state.user = user;
      enterApp();
    } catch {
      showAuth();
    }
  }

  function showAuth() {
    document.getElementById('auth-screen').classList.remove('hidden');
    document.getElementById('app').classList.add('hidden');
  }

  function enterApp() {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
    document.getElementById('role-badge').textContent = state.user.role.replace('_', ' ');
    document.getElementById('user-name').textContent = state.user.full_name;
    buildNav();
    const first = NAV[state.user.role][0];
    go(first.id);
    refreshNotifications();
    if (state.user.role === 'customer') Customer.initCart();
  }

  function buildNav() {
    const nav = document.getElementById('topnav');
    nav.innerHTML = '';
    for (const item of NAV[state.user.role]) {
      nav.appendChild(el('button', { 'data-view': item.id, onclick: () => go(item.id) }, item.label));
    }
  }

  function go(viewId) {
    currentView = viewId;
    document.querySelectorAll('#topnav button').forEach(b =>
      b.classList.toggle('active', b.getAttribute('data-view') === viewId));
    const item = NAV[state.user.role].find(i => i.id === viewId);
    const main = document.getElementById('main');
    main.innerHTML = '<div class="loader">Loading…</div>';
    Promise.resolve(item.fn(main)).catch(e => {
      main.innerHTML = '';
      main.appendChild(UI.empty('⚠️', e.message || 'Something went wrong.'));
    });
  }

  function setMain(node) {
    const main = document.getElementById('main');
    main.innerHTML = '';
    main.appendChild(node);
  }

  // --------------------------- auth screen ---------------------------------
  function setupAuthScreen() {
    document.querySelectorAll('.auth-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        const isLogin = tab.dataset.tab === 'login';
        document.getElementById('login-form').classList.toggle('hidden', !isLogin);
        document.getElementById('signup-form').classList.toggle('hidden', isLogin);
      });
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target; const errBox = f.querySelector('[data-error]');
      errBox.textContent = '';
      try {
        const { user } = await API.post('/auth/login', { email: f.email.value, password: f.password.value });
        state.user = user; enterApp();
      } catch (err) { errBox.textContent = err.message; }
    });

    document.getElementById('signup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target; const errBox = f.querySelector('[data-error]');
      errBox.textContent = '';
      try {
        const { user } = await API.post('/auth/signup', {
          full_name: f.full_name.value, email: f.email.value, phone_no: f.phone_no.value,
          password: f.password.value, role: f.role.value,
        });
        state.user = user; enterApp();
      } catch (err) { errBox.textContent = err.message; }
    });

    document.querySelectorAll('[data-demo]').forEach(chip => {
      chip.addEventListener('click', async () => {
        try {
          const { user } = await API.post('/auth/login', { email: chip.dataset.demo, password: 'password123' });
          state.user = user; enterApp();
        } catch (err) { UI.toast(err.message, 'err'); }
      });
    });

    document.getElementById('logout-btn').addEventListener('click', async () => {
      await API.post('/auth/logout'); state.user = null; state.cart = [];
      location.reload();
    });
  }

  // --------------------------- notifications -------------------------------
  async function refreshNotifications() {
    try {
      const { unread } = await API.get('/notifications/unread-count');
      const badge = document.getElementById('notif-badge');
      badge.textContent = unread;
      badge.classList.toggle('show', unread > 0);
    } catch {}
  }

  async function openDrawer() {
    const drawer = document.getElementById('notif-drawer');
    drawer.classList.remove('hidden');
    const list = document.getElementById('notif-list');
    list.innerHTML = '<div class="loader">Loading…</div>';
    const { notifications } = await API.get('/notifications');
    list.innerHTML = '';
    if (!notifications.length) { list.appendChild(UI.empty('🔕', 'No notifications yet.')); return; }
    for (const n of notifications) {
      list.appendChild(el('div', { class: 'notif ' + (n.is_read ? '' : 'unread'), onclick: async () => {
        if (!n.is_read) { await API.patch(`/notifications/${n.notification_id}/read`); refreshNotifications(); openDrawer(); }
      } },
        el('div', { class: 'n-title' }, n.title),
        el('div', { class: 'n-msg' }, n.message),
        el('div', { class: 'n-time' }, UI.timeAgo(n.created_at))));
    }
  }

  function setupDrawer() {
    document.getElementById('bell').addEventListener('click', openDrawer);
    document.getElementById('close-drawer').addEventListener('click', () =>
      document.getElementById('notif-drawer').classList.add('hidden'));
    document.getElementById('mark-all-read').addEventListener('click', async () => {
      await API.patch('/notifications/read-all'); refreshNotifications(); openDrawer();
    });
  }

  // Reload the current view (used after mutations).
  function reload() { if (currentView) go(currentView); }

  document.addEventListener('DOMContentLoaded', () => { setupDrawer(); boot(); });

  return { state, go, setMain, reload, refreshNotifications, el };
})();
