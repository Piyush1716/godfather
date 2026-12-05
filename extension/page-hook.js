// Runs inside the page before IndiaMART's own scripts. The page deletes the inline <script> that sets
// window.__BL_DATA__ once it has rendered, so keep our own copy of the value when it is assigned.
let data;
try {
  Object.defineProperty(window, '__BL_DATA__', {
    configurable: true,
    get: () => data,
    set: v => { if (v) data = v; },
  });
} catch { /* already defined: the getter fallback below still works */ }

document.addEventListener('blw:get', () => {
  const v = data || window.__BL_DATA__;
  document.dispatchEvent(new CustomEvent('blw:data', { detail: v ? JSON.stringify(v) : '' }));
});
