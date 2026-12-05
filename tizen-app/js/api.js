/* TV2026 Samsung Tizen API client (strict ES2017 for Tizen 5.5 / Chromium 69). */
(function () {
  var STORAGE_KEY = 'tv2026_tizen_conn_v1';

  function loadConfig() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed.serverUrl === 'string' && typeof parsed.sessionToken === 'string') {
        return parsed;
      }
    } catch (_e) {
      // ignore corrupted storage
    }
    return null;
  }

  function saveConfig(serverUrl, sessionToken) {
    var cleanUrl = String(serverUrl || '').replace(/\/+$/, '');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        serverUrl: cleanUrl,
        sessionToken: sessionToken
      }));
    } catch (_e) {
      // ignore
    }
  }

  function clearConfig() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_e) {
      // ignore
    }
  }

  function buildServerUrl(host, port) {
    var h = String(host || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    var p = String(port || '8765').trim().replace(/[^0-9]/g, '') || '8765';
    return 'http://' + h + ':' + p;
  }

  function fetchWithTimeout(url, opts, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('Délai dépassé — vérifiez que le PC est allumé et TV2026 ouvert.'));
      }, timeoutMs || 12000);

      fetch(url, opts).then(
        function (res) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(res);
        },
        function (_err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(new Error('PC injoignable — vérifiez l’adresse IP et que TV2026 est lancé.'));
        }
      );
    });
  }

  async function pairWithPin(host, port, pin) {
    var serverUrl = buildServerUrl(host, port);
    var res = await fetchWithTimeout(
      serverUrl + '/pair-pin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: String(pin || '').trim(), bearer: true })
      },
      10000
    );
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok || !data.sessionToken) {
      throw new Error(data.error || ('Erreur HTTP ' + res.status));
    }
    saveConfig(serverUrl, data.sessionToken);
    return { serverUrl: serverUrl, sessionToken: data.sessionToken };
  }

  async function request(path, opts) {
    var cfg = loadConfig();
    if (!cfg) {
      var unauthErr = new Error('Appairage requis.');
      unauthErr.code = 401;
      throw unauthErr;
    }
    var options = opts || {};
    var headers = Object.assign(
      { Authorization: 'Bearer ' + cfg.sessionToken },
      options.headers || {}
    );
    var fetchOpts = {
      method: options.method || 'GET',
      headers: headers
    };
    if (options.keepalive) fetchOpts.keepalive = true;
    if (options.body !== undefined) {
      fetchOpts.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
    }
    var res = await fetchWithTimeout(cfg.serverUrl + path, fetchOpts, options.timeoutMs || 12000);
    if (res.status === 401) {
      var err401 = new Error('Session expirée — saisissez le nouveau code PIN affiché sur TV2026.');
      err401.code = 401;
      throw err401;
    }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var httpErr = new Error(data.error || ('Erreur HTTP ' + res.status));
      httpErr.code = res.status;
      throw httpErr;
    }
    return data;
  }

  window.TV2026Api = {
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    clearConfig: clearConfig,
    buildServerUrl: buildServerUrl,
    pairWithPin: pairWithPin,
    get: function (path) { return request(path); },
    post: function (path, body, timeoutMs, keepalive) {
      return request(path, { method: 'POST', body: body, timeoutMs: timeoutMs, keepalive: Boolean(keepalive) });
    }
  };
})();
