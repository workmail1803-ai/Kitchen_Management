// ============================================================================
//  api.js  -  thin fetch wrapper. All calls are same-origin and send the
//  session cookie automatically. Throws an Error(message) on non-2xx.
// ============================================================================
const API = (function () {
  async function request(method, path, body) {
    const opts = { method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch('/api' + path, opts);
    let data = null;
    const text = await res.text();
    if (text) { try { data = JSON.parse(text); } catch { data = { raw: text }; } }
    if (!res.ok) {
      const msg = (data && data.error) ? data.error : `Request failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }
  return {
    get:   (p)    => request('GET', p),
    post:  (p, b) => request('POST', p, b),
    put:   (p, b) => request('PUT', p, b),
    patch: (p, b) => request('PATCH', p, b),
    del:   (p, b) => request('DELETE', p, b),
  };
})();
