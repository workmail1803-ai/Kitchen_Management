// ============================================================================
//  ui.js  -  shared UI helpers: DOM builder, formatting, toast, modal.
// ============================================================================
const UI = (function () {
  // Tiny hyperscript-style element builder.
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'onclick') node.addEventListener('click', v);
        else if (k === 'oninput') node.addEventListener('input', v);
        else if (k === 'onchange') node.addEventListener('change', v);
        else if (k === 'onsubmit') node.addEventListener('submit', v);
        else if (k.startsWith('data-')) node.setAttribute(k, v);
        else node[k] = v;
      }
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
    return node;
  }

  const money = (n) => 'Rs. ' + Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function fmtDate(s) {
    if (!s) return '—';
    const d = new Date(s.replace(' ', 'T'));
    if (isNaN(d)) return s;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' +
           d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  function timeAgo(s) {
    if (!s) return '';
    const d = new Date(s.replace(' ', 'T'));
    const secs = Math.floor((Date.now() - d.getTime()) / 1000);
    if (secs < 60) return 'just now';
    if (secs < 3600) return Math.floor(secs / 60) + 'm ago';
    if (secs < 86400) return Math.floor(secs / 3600) + 'h ago';
    return Math.floor(secs / 86400) + 'd ago';
  }
  const stars = (r) => r ? '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r)) : '—';

  function statusTag(status) {
    return el('span', { class: 'tag ' + status }, String(status).replace(/_/g, ' '));
  }

  function toast(message, type) {
    const host = document.getElementById('toast-host');
    const t = el('div', { class: 'toast ' + (type || '') }, message);
    host.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 300); }, 2600);
  }

  function empty(emoji, text) {
    return el('div', { class: 'empty' }, el('div', { class: 'e-emoji' }, emoji), el('p', null, text));
  }

  // Modal: fields = [{name,label,type,value,options,required,placeholder,step}]
  function modal({ title, fields = [], submitText = 'Save', onSubmit, extra }) {
    const root = document.getElementById('modal-root');
    const inputs = {};
    const body = el('div', { class: 'modal-body' });

    for (const f of fields) {
      let input;
      if (f.type === 'select') {
        input = el('select', null, ...(f.options || []).map(o =>
          el('option', { value: o.value, selected: String(o.value) === String(f.value) }, o.label)));
      } else if (f.type === 'textarea') {
        input = el('textarea', { rows: 3, placeholder: f.placeholder || '' }); input.value = f.value ?? '';
      } else {
        input = el('input', { type: f.type || 'text', placeholder: f.placeholder || '', value: f.value ?? '',
          step: f.step, min: f.min });
      }
      inputs[f.name] = input;
      body.appendChild(el('div', { class: 'field' }, el('label', null, f.label, input)));
    }
    if (extra) body.appendChild(extra);

    const errBox = el('div', { class: 'form-error' });
    body.appendChild(errBox);

    function close() { root.innerHTML = ''; }
    const submitBtn = el('button', { class: 'btn btn-primary' }, submitText);

    const backdrop = el('div', { class: 'modal-backdrop', onclick: (e) => { if (e.target === backdrop) close(); } },
      el('div', { class: 'modal' },
        el('div', { class: 'modal-head' }, el('h3', null, title), el('button', { class: 'btn btn-ghost btn-sm', onclick: close }, '✕')),
        body,
        el('div', { class: 'modal-foot' },
          el('button', { class: 'btn btn-ghost', onclick: close }, 'Cancel'),
          submitBtn)));

    submitBtn.addEventListener('click', async () => {
      const values = {};
      for (const [k, node] of Object.entries(inputs)) values[k] = node.value;
      submitBtn.disabled = true;
      try {
        await onSubmit(values, close);
      } catch (e) {
        errBox.textContent = e.message;
        submitBtn.disabled = false;
      }
    });
    root.appendChild(backdrop);
    return { close };
  }

  function confirm(message, onYes, yesText = 'Confirm') {
    const root = document.getElementById('modal-root');
    function close() { root.innerHTML = ''; }
    root.appendChild(el('div', { class: 'modal-backdrop' },
      el('div', { class: 'modal', style: 'max-width:380px' },
        el('div', { class: 'modal-body' }, el('p', { style: 'margin:6px 0 0' }, message)),
        el('div', { class: 'modal-foot' },
          el('button', { class: 'btn btn-ghost', onclick: close }, 'Cancel'),
          el('button', { class: 'btn btn-danger', onclick: async () => { close(); await onYes(); } }, yesText)))));
  }

  return { el, money, esc, fmtDate, timeAgo, stars, statusTag, toast, empty, modal, confirm };
})();
