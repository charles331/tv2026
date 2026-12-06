/* TV2026 Samsung Tizen 5.5 OTA Auto-Update Loader (strict ES2017 / Chromium 69).
 *
 * Security & reliability invariants:
 *  - Every OTA bundle (remote or cached) MUST pass both SHA-256 content-hash check
 *    and HMAC-SHA256 verification against the per-pairing `otaKey` (WebCrypto subtle),
 *    preventing active LAN MitM or DHCP reassignment from injecting code onto the TV.
 *  - Enforces a 512 KB ceiling on OTA payloads.
 *  - Self-healing: if an OTA bundle ever fails to boot, blacklists its hash in FAILED_KEY
 *    and reverts safely to the embedded .wgt copy without ever looping reload().
 */
(function () {
  var CONN_KEY = 'tv2026_tizen_conn_v1';
  var OTA_KEY = 'tv2026_tizen_ota_v1';
  var BOOTING_KEY = 'tv2026_tizen_ota_booting';
  var FAILED_KEY = 'tv2026_tizen_ota_failed_v1';
  var MAX_BUNDLE_CHARS = 512 * 1024;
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

  function safeGet(key) {
    try { return localStorage.getItem(key); } catch (_e) { return null; }
  }

  function safeSet(key, val) {
    try { localStorage.setItem(key, val); return true; } catch (_e) { return false; }
  }

  function safeRemove(key) {
    try { localStorage.removeItem(key); } catch (_e) {}
  }

  function clearOtaCache() {
    safeRemove(OTA_KEY);
    safeRemove(BOOTING_KEY);
  }

  function isValidBundleShape(b) {
    return Boolean(
      b &&
      typeof b.hash === 'string' &&
      /^[0-9a-f]{16}$/i.test(b.hash) &&
      typeof b.mac === 'string' &&
      /^[0-9a-f]{64}$/i.test(b.mac) &&
      typeof b.css === 'string' &&
      typeof b.bodyHtml === 'string' &&
      b.scripts &&
      typeof b.scripts.xtream === 'string' &&
      typeof b.scripts.api === 'string' &&
      typeof b.scripts.avplay === 'string' &&
      typeof b.scripts.app === 'string'
    );
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str);
    }
    var utf8 = unescape(encodeURIComponent(str));
    var out = new Uint8Array(utf8.length);
    for (var i = 0; i < utf8.length; i++) out[i] = utf8.charCodeAt(i);
    return out;
  }

  function bufToHex(buf) {
    var bytes = new Uint8Array(buf);
    var hex = '';
    for (var i = 0; i < bytes.length; i++) {
      var h = bytes[i].toString(16);
      hex += h.length === 1 ? ('0' + h) : h;
    }
    return hex;
  }

  function timingSafeHexEq(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }

  async function verifyBundleAuthenticity(bundle, otaKey) {
    if (!isValidBundleShape(bundle) || typeof otaKey !== 'string' || otaKey.length < 32) {
      return false;
    }
    var canonical = [
      bundle.bodyHtml,
      bundle.css,
      bundle.scripts.xtream,
      bundle.scripts.api,
      bundle.scripts.avplay,
      bundle.scripts.app
    ].join('\0');
    if (canonical.length > MAX_BUNDLE_CHARS) return false;
    if (!window.crypto || !window.crypto.subtle) return false;

    try {
      var dataBytes = utf8Bytes(canonical);
      var hashBuf = await window.crypto.subtle.digest('SHA-256', dataBytes);
      var computedHash = bufToHex(hashBuf).slice(0, 16);
      if (!timingSafeHexEq(computedHash, bundle.hash.toLowerCase())) return false;

      var key = await window.crypto.subtle.importKey(
        'raw',
        utf8Bytes(otaKey),
        { name: 'HMAC', hash: { name: 'SHA-256' } },
        false,
        ['sign']
      );
      var sigBuf = await window.crypto.subtle.sign('HMAC', key, dataBytes);
      var computedMac = bufToHex(sigBuf);
      return timingSafeHexEq(computedMac, bundle.mac.toLowerCase());
    } catch (_e) {
      return false;
    }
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
    var markedBooting = safeSet(BOOTING_KEY, bundle.hash);

    window.__TV2026_OTA_HASH__ = bundle.hash;
    window.__TV2026_OTA_UPDATED__ = Boolean(wasUpdated);
    window.__TV2026_APP_BOOTED__ = false;

    var root = document.getElementById('tv2026Root');
    var origRootHtml = root ? root.innerHTML : '';
    try {
      var baseCss = document.getElementById('tv2026BaseCss');
      if (baseCss) baseCss.disabled = true;

      var oldStyle = document.getElementById('tv2026OtaCss');
      if (oldStyle && oldStyle.parentNode) oldStyle.parentNode.removeChild(oldStyle);
      var style = document.createElement('style');
      style.id = 'tv2026OtaCss';
      style.textContent = bundle.css;
      document.head.appendChild(style);

      if (!root) throw new Error('Missing root');
      root.innerHTML = bundle.bodyHtml;

      var order = ['xtream', 'api', 'avplay', 'app'];
      for (var i = 0; i < order.length; i++) {
        var s = document.createElement('script');
        s.textContent = bundle.scripts[order[i]];
        document.body.appendChild(s);
      }

      if (
        !window.__TV2026_APP_BOOTED__ ||
        !window.TV2026Xtream ||
        !window.TV2026Api ||
        !window.TV2026Player
      ) {
        throw new Error('OTA bundle failed to initialize');
      }
    } catch (_err) {
      // Remove broken cached OTA, keep BOOTING_KEY + record FAILED_KEY so reload never loops
      safeRemove(OTA_KEY);
      var markedFailed = safeSet(FAILED_KEY, bundle.hash);
      if (markedBooting || markedFailed) {
        window.location.reload();
      } else {
        // Fallback in-place if localStorage is unavailable
        var bCss = document.getElementById('tv2026BaseCss');
        if (bCss) bCss.disabled = false;
        var oStyle = document.getElementById('tv2026OtaCss');
        if (oStyle && oStyle.parentNode) oStyle.parentNode.removeChild(oStyle);
        if (root && origRootHtml) root.innerHTML = origRootHtml;
        loadEmbeddedSequential(0);
      }
    }
  }

  function fetchRemoteBundle(conn, timeoutMs) {
    return new Promise(function (resolve) {
      if (!conn || !conn.serverUrl || !conn.sessionToken || !conn.otaKey) {
        resolve({ bundle: null, offline: false });
        return;
      }
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        resolve({ bundle: null, offline: true });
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
            resolve({ bundle: null, offline: false });
            return;
          }
          res.json().then(
            function (data) {
              if (done) return;
              done = true;
              clearTimeout(timer);
              resolve({ bundle: isValidBundleShape(data) ? data : null, offline: false });
            },
            function () {
              if (done) return;
              done = true;
              clearTimeout(timer);
              resolve({ bundle: null, offline: false });
            }
          );
        },
        function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({ bundle: null, offline: true });
        }
      );
    });
  }

  (async function start() {
    // 0. Local desktop browser preview (unstamped dev copy served on localhost/127.0.0.1):
    // boot live local source files directly instead of pulling an older OTA bundle from the PC.
    if (
      typeof window.location === 'object' &&
      window.location &&
      (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
      EMBEDDED_HASH === '__TV2026_EMBEDDED_HASH__'
    ) {
      loadEmbeddedSequential(0);
      return;
    }

    // 1. Crash-loop protection: if a previous OTA boot did not finish cleanly,
    // blacklist that hash and immediately boot the safe embedded .wgt copy.
    var bootingHash = safeGet(BOOTING_KEY);
    if (bootingHash) {
      safeSet(FAILED_KEY, bootingHash);
      clearOtaCache();
      loadEmbeddedSequential(0);
      return;
    }

    var conn = readJson(CONN_KEY);
    var otaKey = conn && typeof conn.otaKey === 'string' ? conn.otaKey : null;
    var isStamped = EMBEDDED_HASH !== '__TV2026_EMBEDDED_HASH__';

    // 2. Read & cryptographically verify cached OTA bundle
    var cached = readJson(OTA_KEY);
    if (cached) {
      var cacheValid =
        otaKey &&
        (!isStamped || cached.baseEmbeddedHash === EMBEDDED_HASH) &&
        (await verifyBundleAuthenticity(cached, otaKey));
      if (!cacheValid) {
        clearOtaCache();
        safeRemove(FAILED_KEY);
        cached = null;
      }
    }

    var failedHash = safeGet(FAILED_KEY);
    if (cached && failedHash && cached.hash === failedHash) {
      safeRemove(OTA_KEY);
      cached = null;
    }

    // 3. Fast check against the paired PC server for a newer authenticated UI bundle
    var fetchRes = await fetchRemoteBundle(conn, 2000);
    if (fetchRes.offline) {
      window.__TV2026_PC_OFFLINE__ = true;
    }
    var remote = fetchRes.bundle;

    if (remote && (!failedHash || remote.hash !== failedHash)) {
      var remoteValid = await verifyBundleAuthenticity(remote, otaKey);
      if (remoteValid) {
        if (isStamped && remote.hash === EMBEDDED_HASH) {
          if (cached) clearOtaCache();
          loadEmbeddedSequential(0);
          return;
        }
        var wasUpdated = !cached || cached.hash !== remote.hash;
        if (wasUpdated) {
          safeSet(
            OTA_KEY,
            JSON.stringify({
              baseEmbeddedHash: EMBEDDED_HASH,
              hash: remote.hash,
              mac: remote.mac,
              css: remote.css,
              bodyHtml: remote.bodyHtml,
              scripts: remote.scripts
            })
          );
        }
        bootOtaBundle(remote, wasUpdated);
        return;
      }
    }

    // 4. PC offline, unpaired, or rejected/blacklisted remote: run verified cache if present, else embedded
    if (cached) {
      bootOtaBundle(cached, false);
      return;
    }
    loadEmbeddedSequential(0);
  })();
})();
