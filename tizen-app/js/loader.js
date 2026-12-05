/* TV2026 Samsung Tizen 5.5 OTA Auto-Update Loader (strict ES2017 / Chromium 69).
 *
 * Checks the paired PC server (/api/tizen/bundle) at startup with a fast 2 s timeout:
 *  - If a newer UI bundle is available on the PC, caches it in localStorage and runs it.
 *  - If the PC is powered off, runs the latest cached OTA bundle (still supporting standalone Xtream mode)
 *    or falls back to the embedded .wgt files.
 *  - Self-healing: if an OTA bundle ever fails to boot, automatically wipes the OTA cache and
 *    reverts to the safe embedded .wgt copy on the next load.
 */
(function () {
  var CONN_KEY = 'tv2026_tizen_conn_v1';
  var OTA_KEY = 'tv2026_tizen_ota_v1';
  var BOOTING_KEY = 'tv2026_tizen_ota_booting';
  // Stamped automatically by build-wgt.mjs when packaging TV2026.wgt
  var EMBEDDED_HASH = '__TV2026_EMBEDDED_HASH__';
  var EMBEDDED_SCRIPTS = ['js/xtream.js', 'js/api.js', 'js/avplay.js', 'js/app.js'];

  function readJson(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_e) {
      return null;
    }
  }

  function clearOta() {
    try {
      localStorage.removeItem(OTA_KEY);
      localStorage.removeItem(BOOTING_KEY);
    } catch (_e) {}
  }

  function isValidBundle(b) {
    return Boolean(
      b &&
      typeof b.hash === 'string' &&
      b.hash.length >= 8 &&
      typeof b.css === 'string' &&
      typeof b.bodyHtml === 'string' &&
      b.scripts &&
      typeof b.scripts.xtream === 'string' &&
      typeof b.scripts.api === 'string' &&
      typeof b.scripts.avplay === 'string' &&
      typeof b.scripts.app === 'string'
    );
  }

  function loadEmbeddedSequential(idx) {
    if (idx >= EMBEDDED_SCRIPTS.length) return;
    var s = document.createElement('script');
    s.src = EMBEDDED_SCRIPTS[idx];
    s.onload = function () { loadEmbeddedSequential(idx + 1); };
    s.onerror = function () { loadEmbeddedSequential(idx + 1); };
    document.body.appendChild(s);
  }

  function bootOtaBundle(bundle, wasUpdated) {
    try {
      localStorage.setItem(BOOTING_KEY, bundle.hash);
    } catch (_e) {}

    window.__TV2026_OTA_HASH__ = bundle.hash;
    window.__TV2026_OTA_UPDATED__ = Boolean(wasUpdated);
    window.__TV2026_APP_BOOTED__ = false;

    try {
      var baseCss = document.getElementById('tv2026BaseCss');
      if (baseCss) baseCss.disabled = true;

      var oldStyle = document.getElementById('tv2026OtaCss');
      if (oldStyle && oldStyle.parentNode) oldStyle.parentNode.removeChild(oldStyle);
      var style = document.createElement('style');
      style.id = 'tv2026OtaCss';
      style.textContent = bundle.css;
      document.head.appendChild(style);

      var root = document.getElementById('tv2026Root');
      if (!root) throw new Error('Missing root');
      root.innerHTML = bundle.bodyHtml;

      var order = ['xtream', 'api', 'avplay', 'app'];
      for (var i = 0; i < order.length; i++) {
        var s = document.createElement('script');
        s.textContent = bundle.scripts[order[i]];
        document.body.appendChild(s);
      }

      if (!window.__TV2026_APP_BOOTED__) {
        throw new Error('OTA bundle failed to initialize');
      }
    } catch (_err) {
      clearOta();
      window.location.reload();
    }
  }

  function fetchRemoteBundle(conn, timeoutMs) {
    return new Promise(function (resolve) {
      if (!conn || !conn.serverUrl || !conn.sessionToken) {
        resolve(null);
        return;
      }
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        resolve(null);
      }, timeoutMs || 2000);

      fetch(conn.serverUrl.replace(/\/+$/, '') + '/api/tizen/bundle', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + conn.sessionToken }
      }).then(
        function (res) {
          if (done) return;
          if (!res.ok) {
            done = true;
            clearTimeout(timer);
            resolve(null);
            return;
          }
          res.json().then(
            function (data) {
              if (done) return;
              done = true;
              clearTimeout(timer);
              resolve(isValidBundle(data) ? data : null);
            },
            function () {
              if (done) return;
              done = true;
              clearTimeout(timer);
              resolve(null);
            }
          );
        },
        function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(null);
        }
      );
    });
  }

  (async function start() {
    // 1. Crash-loop protection: if a previous OTA boot did not finish cleanly, revert to embedded
    try {
      if (localStorage.getItem(BOOTING_KEY)) {
        clearOta();
        loadEmbeddedSequential(0);
        return;
      }
    } catch (_e) {}

    // 2. Read cached OTA bundle (discard if user installed a newer .wgt)
    var cached = readJson(OTA_KEY);
    if (cached && (!isValidBundle(cached) || cached.baseEmbeddedHash !== EMBEDDED_HASH)) {
      clearOta();
      cached = null;
    }

    // 3. Fast check against the paired PC server for a newer UI bundle
    var conn = readJson(CONN_KEY);
    var remote = await fetchRemoteBundle(conn, 2000);

    if (remote) {
      if (remote.hash === EMBEDDED_HASH) {
        // PC matches our embedded .wgt — clean any stale cache and boot embedded directly
        if (cached) clearOta();
        loadEmbeddedSequential(0);
        return;
      }
      var wasUpdated = !cached || cached.hash !== remote.hash;
      try {
        localStorage.setItem(
          OTA_KEY,
          JSON.stringify({
            baseEmbeddedHash: EMBEDDED_HASH,
            hash: remote.hash,
            css: remote.css,
            bodyHtml: remote.bodyHtml,
            scripts: remote.scripts
          })
        );
      } catch (_e2) {}
      bootOtaBundle(remote, wasUpdated);
      return;
    }

    // 4. PC offline or unpaired: run latest cached OTA bundle if present, else embedded .wgt
    if (cached) {
      bootOtaBundle(cached, false);
      return;
    }
    loadEmbeddedSequential(0);
  })();
})();
