// Runs inside the BuyLeads page before IndiaMART's own scripts and captures lead data from all three
// ways the page receives it:
//   page  - window.__BL_DATA__ written into the HTML (some loads only)
//   xhr / fetch - the list the page loads after opening (/blreact/getBLDisplayData etc.)
//   push  - new leads IndiaMART pushes live over its chat connection (BroadcastChannel "WebSocketChannel")
// Captures go to content.js as 'blw:data' events. Wrapped so none of our names leak into the page.
(() => {
  // IndiaMART only loads leads while the tab is on screen (measured: 0 of 40 background loads had leads).
  // Make the page always see itself as visible. Only the page's own view changes; content.js still sees the truth.
  try {
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => 'visible' });
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => false });
    window.addEventListener('visibilitychange', e => e.stopImmediatePropagation(), true);
  } catch { /* not a browser page */ }

  const pending = [];
  let ready = false, sawSet = false, pushes = 0, data;
  const paths = []; // recent JSON requests, for diagnostics
  const pushKinds = []; // shape of push messages (tag or keys only, never content), for diagnostics

  const deliver = (obj, source) => {
    const detail = JSON.stringify({ json: JSON.stringify(obj), source });
    if (ready) document.dispatchEvent(new CustomEvent('blw:data', { detail }));
    else pending.push(detail);
  };

  // Find the array of lead objects (items carry ETO_OFR_ID) and any rateLimit block, wherever they sit.
  const leadsIn = root => {
    let list = null, rateLimit = null;
    const walk = (x, depth) => {
      if (list || depth > 8 || !x) return;
      if (typeof x === 'string') {
        if (x.includes('ETO_OFR_ID')) try { walk(JSON.parse(x), depth + 1); } catch { /* not JSON */ }
        return;
      }
      if (typeof x !== 'object') return;
      if (Array.isArray(x)) {
        if (x[0] && typeof x[0] === 'object' && 'ETO_OFR_ID' in x[0]) list = x;
        else x.forEach(y => walk(y, depth + 1));
        return;
      }
      if (!rateLimit && x.rateLimit && typeof x.rateLimit === 'object') rateLimit = x.rateLimit;
      for (const k in x) walk(x[k], depth + 1);
    };
    walk(root, 0);
    if (!list && !rateLimit?.isActive) return null;
    return { response: { DisplayList: list || [] }, rateLimit: rateLimit || { isActive: false } };
  };

  // Balanced {...} starting at i, or '' (string-aware).
  const objectAt = (t, i) => {
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < t.length; j++) {
      const c = t[j];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; }
      else if (c === '"') inStr = true;
      else if (c === '{' || c === '[') depth++;
      else if ((c === '}' || c === ']') && --depth === 0) return t.slice(i, j + 1);
    }
    return '';
  };

  const fromText = text => {
    if (typeof text !== 'string' || !(text.includes('ETO_OFR_ID') || text.includes('rateLimit'))) return null;
    try { return leadsIn(JSON.parse(text)); } catch { /* not plain JSON: maybe JSON inside an XML stanza */ }
    const t = text.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    for (let i = t.indexOf('{'), tries = 0; i >= 0 && tries < 50; i = t.indexOf('{', i + 1), tries++) {
      const s = objectAt(t, i);
      if (!s.includes('ETO_OFR_ID')) continue;
      try { const found = leadsIn(JSON.parse(s)); if (found) return found; } catch { /* keep looking */ }
    }
    return null;
  };

  const inspect = (url, text, source) => {
    const found = fromText(text);
    if (typeof text === 'string' && /^\s*[[{]/.test(text)) {
      try { paths.push(new URL(url, location.href).pathname + (found ? ' ✓' : '')); } catch { /* bad url */ }
      if (paths.length > 15) paths.shift();
    }
    if (found) deliver(found, source);
  };

  try {
    Object.defineProperty(window, '__BL_DATA__', {
      configurable: true,
      get: () => data,
      set: v => { sawSet = true; if (v) { data = v; deliver(v, 'page'); } },
    });
  } catch { /* already defined */ }

  if (window.XMLHttpRequest) {
    const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) { this.__blwUrl = url; return open.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function (body) {
      // A purchase (ours or a manual one): pass IndiaMART's answer and the lead ID it was charged for to content.js.
      if (String(this.__blwUrl).includes('/blreact/contactBuyNow')) {
        this.addEventListener('loadend', () => {
          let ofrid = '', text = '';
          try { ofrid = new URLSearchParams(String(body)).get('ofrid') || ''; } catch { /* not form data */ }
          try { text = String(this.responseText || '').slice(0, 20000); } catch { /* non-text response */ }
          document.dispatchEvent(new CustomEvent('blw:buyreply', { detail: JSON.stringify({ ofrid, status: this.status, text }) }));
        });
      }
      this.addEventListener('load', () => {
        try {
          const t = this.responseType === '' || this.responseType === 'text' ? this.responseText
            : this.responseType === 'json' ? JSON.stringify(this.response) : null;
          inspect(this.responseURL || String(this.__blwUrl), t, 'xhr');
        } catch { /* never break the page */ }
      });
      return send.apply(this, arguments);
    };
  }

  if (window.fetch) {
    const f = window.fetch;
    window.fetch = function () {
      const p = f.apply(this, arguments);
      p.then(r => r.clone().text().then(t => inspect(r.url, t, 'fetch'))).catch(() => {});
      return p;
    };
  }

  try {
    const bc = new BroadcastChannel('WebSocketChannel');
    bc.onmessage = e => {
      pushes++;
      if (pushKinds.length < 10) {
        pushKinds.push(typeof e.data === 'string' ? (e.data.match(/^\s*<([\w:]+)/)?.[1] || 'text') : Object.keys(e.data || {}).slice(0, 4).join('+'));
      }
      const found = fromText(typeof e.data === 'string' ? e.data : JSON.stringify(e.data));
      if (found) deliver(found, 'push');
    };
  } catch { /* no BroadcastChannel */ }

  document.addEventListener('blw:ready', () => {
    ready = true;
    pending.splice(0).forEach(detail => document.dispatchEvent(new CustomEvent('blw:data', { detail })));
  });
  // Auto-buy: find this lead's own "Contact Buyer Now" button and click it, as a person would.
  // By the lead ID on the button, else the lead object React gave the card, else a title only one card has.
  const leadOf = el => {
    let f = el[Object.keys(el).find(k => k.startsWith('__reactFiber$'))];
    for (let i = 0; f && i < 40; i++, f = f.return) {
      const lead = Object.values(f.memoizedProps || {}).find(v => v && typeof v === 'object' && 'ETO_OFR_ID' in v);
      if (lead) return lead;
    }
    return null;
  };
  const findButton = (id, title) => {
    const direct = document.querySelector(`button[data-lead-id="${CSS.escape(id)}"]`);
    if (direct) return [direct, 'id'];
    const buttons = [...document.querySelectorAll('button.BuyLdC_btn')];
    const leads = buttons.map(leadOf);
    const i = leads.findIndex(l => l && String(l.ETO_OFR_ID) === id);
    if (i >= 0) return [buttons[i], 'react'];
    if (leads.some(Boolean)) return [null]; // cards readable but this lead isn't rendered yet
    const same = buttons.filter(b => b.closest('.BuyLdC_cont, [id^="BLCard"]')?.querySelector('.BuyLdC_m6, .BLbp_title')?.textContent.trim() === title.trim());
    return same.length === 1 ? [same[0], 'title'] : [null];
  };
  document.addEventListener('blw:buy', async e => {
    const answer = o => document.dispatchEvent(new CustomEvent('blw:buyclick', { detail: JSON.stringify(o) }));
    try {
      const { id, title } = JSON.parse(e.detail);
      // IndiaMART's own 15-min purchase block, kept in localStorage by its page code.
      const lock = Object.keys(localStorage).filter(k => k.startsWith('buylead:contactBuyNow:retryAt:'))
        .map(k => +localStorage.getItem(k)).find(t => t > Date.now());
      if (lock) return answer({ error: 'locked', retryAt: lock });
      let found = [null];
      for (let i = 0; i < 20 && !(found = findButton(String(id), String(title)))[0]; i++) await new Promise(r => setTimeout(r, 200)); // the card may still be rendering
      const [button, how] = found;
      if (!button) return answer({ error: 'could not find this lead\'s button on the page' });
      if (button.disabled) return answer({ error: 'the button is disabled on the page' });
      button.click();
      answer({ ok: true, how });
    } catch (err) {
      answer({ error: 'click failed: ' + err.message });
    }
  });

  document.addEventListener('blw:diag', () => {
    // Every data request the page made, as the browser saw it (also catches any that bypass our hooks).
    const reqs = performance.getEntriesByType('resource')
      .filter(e => e.initiatorType === 'xmlhttprequest' || e.initiatorType === 'fetch')
      .map(e => { try { const u = new URL(e.name); return u.hostname.split('.')[0] + u.pathname; } catch { return '?'; } });
    const detail = JSON.stringify({ sawSet, pushes, pushKinds: [...new Set(pushKinds)], paths, reqs: [...new Set(reqs)].slice(-25) });
    document.dispatchEvent(new CustomEvent('blw:diagdata', { detail }));
  });
})();
