/* Standalone Xtream Codes IPTV client for Samsung Tizen 5.5 (strict ES2017 / Chromium 69).
 * Used automatically when the Windows PC running TV2026 is powered off, or when the user
 * chooses standalone TV mode without a PC.
 * Credentials are stored only in TV localStorage and never printed in UI/error messages.
 */
(function () {
  var LEGACY_DIRECT_KEY = 'tv2026_tizen_direct_v1';
  var DIRECT_ENC_KEY = 'tv2026_tizen_direct_v2';
  var DEVICE_KEY_STORAGE = 'tv2026_tizen_dk_v1';
  var FAVS_KEY = 'tv2026_tizen_local_favs_v1';
  var PROG_KEY = 'tv2026_tizen_local_prog_v1';
  var memoryConfig = null;

  var cache = {
    moviesCats: null,
    movies: null,
    seriesCats: null,
    series: null,
    liveCats: null,
    live: null,
    inFlight: {},
    episodeExtById: {},
    episodeTitleById: {},
    seriesCoverById: {}
  };

  function clearCache() {
    cache.moviesCats = null;
    cache.movies = null;
    cache.seriesCats = null;
    cache.series = null;
    cache.liveCats = null;
    cache.live = null;
    cache.inFlight = {};
    cache.episodeExtById = {};
    cache.episodeTitleById = {};
    cache.seriesCoverById = {};
  }

  function normalizeBaseUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    s = s.replace(/\/player_api\.php.*$/i, '').replace(/\/+$/, '');
    return s;
  }

  function bytesToB64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64ToBytes(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function encodeUtf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    var utf8 = unescape(encodeURIComponent(str));
    var out = new Uint8Array(utf8.length);
    for (var i = 0; i < utf8.length; i++) out[i] = utf8.charCodeAt(i);
    return out;
  }

  function decodeUtf8(buf) {
    var bytes = new Uint8Array(buf);
    if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(bin));
  }

  async function getOrCreateAesKey() {
    if (!window.crypto || !window.crypto.subtle) return null;
    var rawB64 = null;
    try { rawB64 = localStorage.getItem(DEVICE_KEY_STORAGE); } catch (_e) {}
    var rawBytes = null;
    if (rawB64) {
      try {
        rawBytes = b64ToBytes(rawB64);
        if (rawBytes.length !== 32) rawBytes = null;
      } catch (_e2) {
        rawBytes = null;
      }
    }
    if (!rawBytes) {
      rawBytes = new Uint8Array(32);
      window.crypto.getRandomValues(rawBytes);
      try { localStorage.setItem(DEVICE_KEY_STORAGE, bytesToB64(rawBytes)); } catch (_e3) {}
    }
    return window.crypto.subtle.importKey('raw', rawBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }

  function isValidConfigObj(parsed) {
    return Boolean(
      parsed &&
      typeof parsed.baseUrl === 'string' &&
      typeof parsed.username === 'string' &&
      typeof parsed.password === 'string' &&
      parsed.baseUrl &&
      parsed.username &&
      parsed.password
    );
  }

  function loadConfig() {
    return memoryConfig;
  }

  async function hydrateConfig() {
    if (memoryConfig) return memoryConfig;
    try {
      var encRaw = localStorage.getItem(DIRECT_ENC_KEY);
      if (encRaw) {
        var box = JSON.parse(encRaw);
        var key = await getOrCreateAesKey();
        if (key && box && box.iv && box.ct) {
          var plainBuf = await window.crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: b64ToBytes(box.iv) },
            key,
            b64ToBytes(box.ct)
          );
          var parsed = JSON.parse(decodeUtf8(plainBuf));
          if (isValidConfigObj(parsed)) {
            memoryConfig = parsed;
            return memoryConfig;
          }
        }
      }
      // Migrate any legacy v1 entry into AES-GCM encrypted v2 and wipe v1 immediately
      var legacyRaw = localStorage.getItem(LEGACY_DIRECT_KEY);
      if (legacyRaw) {
        localStorage.removeItem(LEGACY_DIRECT_KEY);
        var leg = JSON.parse(legacyRaw);
        if (isValidConfigObj(leg)) {
          await saveConfig(leg.baseUrl, leg.username, leg.password);
          return memoryConfig;
        }
      }
    } catch (_e) {}
    return null;
  }

  async function saveConfig(baseUrl, username, password) {
    clearCache();
    var clean = {
      baseUrl: normalizeBaseUrl(baseUrl),
      username: String(username || '').trim(),
      password: String(password || '').trim()
    };
    memoryConfig = clean;
    try {
      localStorage.removeItem(LEGACY_DIRECT_KEY);
      var key = await getOrCreateAesKey();
      if (key) {
        var iv = new Uint8Array(12);
        window.crypto.getRandomValues(iv);
        var ctBuf = await window.crypto.subtle.encrypt(
          { name: 'AES-GCM', iv: iv },
          key,
          encodeUtf8(JSON.stringify(clean))
        );
        localStorage.setItem(
          DIRECT_ENC_KEY,
          JSON.stringify({ v: 2, iv: bytesToB64(iv), ct: bytesToB64(new Uint8Array(ctBuf)) })
        );
      }
    } catch (_e) {}
    return clean;
  }

  function clearConfig() {
    clearCache();
    memoryConfig = null;
    try {
      localStorage.removeItem(LEGACY_DIRECT_KEY);
      localStorage.removeItem(DIRECT_ENC_KEY);
    } catch (_e) {}
  }

  function loadFavs() {
    try {
      var raw = localStorage.getItem(FAVS_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            movie: Array.isArray(parsed.movie) ? parsed.movie : [],
            series: Array.isArray(parsed.series) ? parsed.series : [],
            live: Array.isArray(parsed.live) ? parsed.live : []
          };
        }
      }
    } catch (_e) {}
    return { movie: [], series: [], live: [] };
  }

  function saveFavs(favs) {
    try {
      localStorage.setItem(FAVS_KEY, JSON.stringify(favs));
    } catch (_e) {}
  }

  function isFavorite(kind, id) {
    var list = loadFavs()[kind] || [];
    for (var i = 0; i < list.length; i++) {
      if (Number(list[i].id) === Number(id)) return true;
    }
    return false;
  }

  function loadProgressMap() {
    try {
      var raw = localStorage.getItem(PROG_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (_e) {}
    return [];
  }

  function saveProgressList(list) {
    try {
      localStorage.setItem(PROG_KEY, JSON.stringify(list.slice(0, 40)));
    } catch (_e) {}
  }

  function findProgress(kind, id) {
    var list = loadProgressMap();
    for (var i = 0; i < list.length; i++) {
      if (list[i].kind === kind && Number(list[i].id) === Number(id)) return list[i];
    }
    return null;
  }

  function computeResumeSecs(entry) {
    if (!entry || !entry.positionSecs || entry.positionSecs < 15) return 0;
    if (entry.durationSecs > 0 && entry.positionSecs / entry.durationSecs >= 0.92) return 0;
    return Math.max(0, Math.floor(entry.positionSecs) - 5);
  }

  function isWatched(entry) {
    if (!entry || !entry.durationSecs || entry.durationSecs <= 0) return false;
    return entry.positionSecs / entry.durationSecs >= 0.92;
  }

  function sanitizeExt(ext) {
    var clean = String(ext || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    return clean || 'mp4';
  }

  function sanitizeImgUrl(url, cfg) {
    if (!url || typeof url !== 'string') return null;
    var trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) return null;
    if (/^https?:\/\/[^/]*@/i.test(trimmed)) return null;
    if (cfg && cfg.password && cfg.password.length >= 3) {
      if (trimmed.indexOf(cfg.password) !== -1) return null;
      var encPass = encodeURIComponent(cfg.password);
      if (encPass !== cfg.password && trimmed.indexOf(encPass) !== -1) return null;
    }
    return trimmed;
  }

  function fetchJsonTimeout(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('Le serveur IPTV ne répond pas (délai dépassé).'));
      }, timeoutMs || 25000);

      fetch(url).then(
        function (res) {
          if (done) return;
          if (!res.ok) {
            done = true;
            clearTimeout(timer);
            reject(new Error('Erreur fournisseur IPTV (HTTP ' + res.status + ').'));
            return;
          }
          res.json().then(
            function (data) {
              if (done) return;
              done = true;
              clearTimeout(timer);
              resolve(data);
            },
            function () {
              if (done) return;
              done = true;
              clearTimeout(timer);
              reject(new Error('Réponse IPTV invalide.'));
            }
          );
        },
        function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(new Error('Impossible de joindre le fournisseur IPTV.'));
        }
      );
    });
  }

  function buildPlayerApiUrl(cfg, action, extraParams) {
    var qs = 'username=' + encodeURIComponent(cfg.username) + '&password=' + encodeURIComponent(cfg.password);
    if (action) qs += '&action=' + encodeURIComponent(action);
    if (extraParams) {
      var keys = Object.keys(extraParams);
      for (var i = 0; i < keys.length; i++) {
        qs += '&' + encodeURIComponent(keys[i]) + '=' + encodeURIComponent(String(extraParams[keys[i]]));
      }
    }
    return cfg.baseUrl + '/player_api.php?' + qs;
  }

  async function callXtream(cfg, action, extraParams, timeoutMs) {
    var url = buildPlayerApiUrl(cfg, action, extraParams);
    return fetchJsonTimeout(url, timeoutMs);
  }

  async function testAndSave(baseUrl, username, password) {
    var cleanUrl = normalizeBaseUrl(baseUrl);
    var u = String(username || '').trim();
    var p = String(password || '').trim();
    if (!cleanUrl || !/^https?:\/\/[^/\s]+/i.test(cleanUrl)) {
      throw new Error('URL du serveur Xtream invalide (ex. http://serveur.com:8080).');
    }
    if (!u || !p) {
      throw new Error('Saisissez votre identifiant et votre mot de passe Xtream.');
    }
    var probe = await callXtream({ baseUrl: cleanUrl, username: u, password: p }, '', null, 12000);
    if (!probe || !probe.user_info || Number(probe.user_info.auth) !== 1) {
      throw new Error('Identifiants Xtream refusés par le fournisseur.');
    }
    await saveConfig(cleanUrl, u, p);
    return { baseUrl: cleanUrl, status: probe.user_info.status || 'Active' };
  }

  function toNum(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }

  function extractYear(name, rawYear) {
    if (rawYear) {
      var m = /(\d{4})/.exec(String(rawYear));
      if (m) return m[1];
    }
    var m2 = /\b((?:19|20)\d{2})\b/.exec(String(name || ''));
    return m2 ? m2[1] : null;
  }

  async function ensureKindLoaded(cfg, kind) {
    if (kind === 'movie' && cache.movies && cache.moviesCats) return;
    if (kind === 'series' && cache.series && cache.seriesCats) return;
    if (kind === 'live' && cache.live && cache.liveCats) return;
    if (cache.inFlight[kind]) return cache.inFlight[kind];

    var loadPromise = (async function () {
      if (kind === 'movie') {
        var mRes = await Promise.all([
          callXtream(cfg, 'get_vod_categories', null, 20000),
          callXtream(cfg, 'get_vod_streams', null, 45000)
        ]);
        var mCatMap = {};
        cache.moviesCats = (Array.isArray(mRes[0]) ? mRes[0] : []).map(function (c) {
          var cid = String(c.category_id || '');
          var cname = String(c.category_name || 'Sans catégorie');
          mCatMap[cid] = cname;
          return { id: cid, name: cname };
        });
        cache.movies = (Array.isArray(mRes[1]) ? mRes[1] : []).map(function (s) {
          var cid = String(s.category_id || '');
          return {
            id: toNum(s.stream_id),
            title: String(s.name || 'Film'),
            image: sanitizeImgUrl(s.stream_icon, cfg),
            categoryId: cid,
            categoryName: mCatMap[cid] || '',
            rating: toNum(s.rating_5based ? Number(s.rating_5based) * 2 : s.rating),
            year: extractYear(s.name, s.year),
            containerExtension: sanitizeExt(s.container_extension),
            local: false
          };
        });
        return;
      }

      if (kind === 'series') {
        var sRes = await Promise.all([
          callXtream(cfg, 'get_series_categories', null, 20000),
          callXtream(cfg, 'get_series', null, 45000)
        ]);
        var sCatMap = {};
        cache.seriesCats = (Array.isArray(sRes[0]) ? sRes[0] : []).map(function (c) {
          var cid = String(c.category_id || '');
          var cname = String(c.category_name || 'Sans catégorie');
          sCatMap[cid] = cname;
          return { id: cid, name: cname };
        });
        cache.series = (Array.isArray(sRes[1]) ? sRes[1] : []).map(function (s) {
          var sid = toNum(s.series_id);
          var cid = String(s.category_id || '');
          var safeCover = sanitizeImgUrl(s.cover, cfg);
          if (safeCover) cache.seriesCoverById[sid] = safeCover;
          return {
            id: sid,
            title: String(s.name || 'Série'),
            image: safeCover,
            categoryId: cid,
            categoryName: sCatMap[cid] || '',
            rating: toNum(s.rating_5based ? Number(s.rating_5based) * 2 : s.rating),
            year: extractYear(s.name, s.releaseDate || s.year),
            plot: s.plot || null,
            genre: s.genre || null,
            local: false
          };
        });
        return;
      }

      var lRes = await Promise.all([
        callXtream(cfg, 'get_live_categories', null, 20000),
        callXtream(cfg, 'get_live_streams', null, 45000)
      ]);
      var lCatMap = {};
      cache.liveCats = (Array.isArray(lRes[0]) ? lRes[0] : []).map(function (c) {
        var cid = String(c.category_id || '');
        var cname = String(c.category_name || 'Sans catégorie');
        lCatMap[cid] = cname;
        return { id: cid, name: cname };
      });
      cache.live = (Array.isArray(lRes[1]) ? lRes[1] : []).map(function (ch) {
        var cid = String(ch.category_id || '');
        return {
          id: toNum(ch.stream_id),
          title: String(ch.name || 'Chaîne'),
          image: sanitizeImgUrl(ch.stream_icon, cfg),
          categoryId: cid,
          categoryName: lCatMap[cid] || ''
        };
      });
    })();

    cache.inFlight[kind] = loadPromise;
    try {
      await loadPromise;
    } finally {
      if (cache.inFlight[kind] === loadPromise) delete cache.inFlight[kind];
    }
  }

  function safeDecode(str) {
    try { return decodeURIComponent(str); } catch (_e) { return str; }
  }

  function parseQuery(path) {
    var out = {};
    var qIdx = path.indexOf('?');
    if (qIdx === -1) return out;
    var parts = path.slice(qIdx + 1).split('&');
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split('=');
      if (kv[0]) out[safeDecode(kv[0])] = safeDecode(kv[1] || '');
    }
    return out;
  }

  function findInList(list, id) {
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) {
      if (Number(list[i].id) === Number(id)) return list[i];
    }
    return null;
  }

  async function handleBrowse(cfg, qs) {
    var kind = qs.kind === 'series' ? 'series' : qs.kind === 'live' ? 'live' : 'movie';
    var page = Math.max(1, Number(qs.page) || 1);
    var pageSize = Math.max(1, Math.min(100, Number(qs.pageSize) || 36));
    var catId = qs.categoryId || '';
    var sortBy = qs.sortBy || '';
    var sortDir = qs.sortDir === 'asc' ? 1 : -1;

    await ensureKindLoaded(cfg, kind);
    var all = kind === 'movie' ? cache.movies : kind === 'series' ? cache.series : cache.live;
    var cats = kind === 'movie' ? cache.moviesCats : kind === 'series' ? cache.seriesCats : cache.liveCats;
    var filtered = catId
      ? all.filter(function (it) { return it.categoryId === catId; })
      : all.slice();

    if (sortBy === 'name') {
      filtered.sort(function (a, b) {
        return String(a.title || '').localeCompare(String(b.title || '')) * sortDir;
      });
    } else if (sortBy === 'rating') {
      filtered.sort(function (a, b) {
        return ((Number(a.rating) || 0) - (Number(b.rating) || 0)) * sortDir;
      });
    } else if (sortBy === 'year') {
      filtered.sort(function (a, b) {
        return ((Number(a.year) || 0) - (Number(b.year) || 0)) * sortDir;
      });
    } else if (sortBy === 'addedAt' || sortBy === 'lastModified') {
      filtered.sort(function (a, b) {
        return ((Number(a.added) || 0) - (Number(b.added) || 0)) * sortDir;
      });
    }

    var start = (page - 1) * pageSize;
    return {
      categories: cats,
      total: filtered.length,
      page: page,
      pageSize: pageSize,
      items: filtered.slice(start, start + pageSize)
    };
  }

  async function handleMovieDetail(cfg, id) {
    var item = findInList(cache.movies, id);
    var info = {};
    var movieData = {};
    try {
      var raw = await callXtream(cfg, 'get_vod_info', { vod_id: id }, 15000);
      if (raw && raw.info && typeof raw.info === 'object') info = raw.info;
      if (raw && raw.movie_data && typeof raw.movie_data === 'object') movieData = raw.movie_data;
    } catch (_e) {}

    var prog = findProgress('movie', id);
    var title = movieData.name || info.name || (item ? item.title : ('Film #' + id));
    var ext = sanitizeExt(movieData.container_extension || (item ? item.containerExtension : 'mp4'));
    if (item && ext) item.containerExtension = ext;

    return {
      id: id,
      title: title,
      image: sanitizeImgUrl(info.movie_image || info.cover_big, cfg) || (item ? item.image : null),
      year: extractYear(title, info.releasedate || info.year || (item ? item.year : null)),
      genre: info.genre || null,
      rating: toNum(info.rating || (item ? item.rating : 0)),
      tmdbRating: null,
      plot: info.plot || info.description || null,
      director: info.director || null,
      cast: info.cast || info.actors || null,
      containerExtension: ext,
      local: false,
      favorite: isFavorite('movie', id),
      resumeSecs: computeResumeSecs(prog)
    };
  }

  async function handleSeriesDetail(cfg, id) {
    var item = findInList(cache.series, id);
    var raw = await callXtream(cfg, 'get_series_info', { series_id: id }, 20000);
    var info = (raw && raw.info && typeof raw.info === 'object') ? raw.info : {};
    var rawEps = (raw && raw.episodes && typeof raw.episodes === 'object') ? raw.episodes : {};
    var cover = sanitizeImgUrl(info.cover, cfg) || (item ? item.image : null);
    if (cover) cache.seriesCoverById[id] = cover;

    var seasonKeys = Object.keys(rawEps).sort(function (a, b) { return Number(a) - Number(b); });
    var seasons = [];
    for (var i = 0; i < seasonKeys.length; i++) {
      var rawSn = Number(seasonKeys[i]);
      var sn = isFinite(rawSn) ? rawSn : (i + 1);
      var arr = Array.isArray(rawEps[seasonKeys[i]]) ? rawEps[seasonKeys[i]] : [];
      var eps = [];
      for (var j = 0; j < arr.length; j++) {
        var e = arr[j];
        var epId = toNum(e.id);
        var ext = sanitizeExt(e.container_extension);
        var epTitle = String(e.title || ('Épisode ' + (e.episode_num || (j + 1))));
        cache.episodeExtById[epId] = ext;
        cache.episodeTitleById[epId] = epTitle;
        var prog = findProgress('series', epId);
        eps.push({
          id: epId,
          season: sn,
          episodeNum: toNum(e.episode_num) || (j + 1),
          title: epTitle,
          containerExtension: ext,
          local: false,
          resumeSecs: computeResumeSecs(prog),
          watched: isWatched(prog)
        });
      }
      seasons.push({ seasonNumber: sn, episodes: eps });
    }

    return {
      id: id,
      title: info.name || (item ? item.title : ('Série #' + id)),
      image: cover,
      year: extractYear(info.name || (item ? item.title : ''), info.releaseDate || (item ? item.year : null)),
      genre: info.genre || (item ? item.genre : null),
      rating: toNum(info.rating || (item ? item.rating : 0)),
      plot: info.plot || (item ? item.plot : null),
      favorite: isFavorite('series', id),
      seasons: seasons
    };
  }

  async function handleSearch(cfg, q) {
    var needle = String(q || '').trim().toLowerCase();
    if (!needle) return { movies: [], series: [], live: [] };
    // Load sequentially to avoid spiking RAM / hitting provider rate limits on TU7000 TVs
    try { await ensureKindLoaded(cfg, 'movie'); } catch (_e1) {}
    try { await ensureKindLoaded(cfg, 'series'); } catch (_e2) {}
    try { await ensureKindLoaded(cfg, 'live'); } catch (_e3) {}
    var match = function (list) {
      if (!Array.isArray(list)) return [];
      var out = [];
      for (var i = 0; i < list.length && out.length < 30; i++) {
        if (String(list[i].title || '').toLowerCase().indexOf(needle) !== -1) out.push(list[i]);
      }
      return out;
    };
    return {
      movies: match(cache.movies),
      series: match(cache.series),
      live: match(cache.live)
    };
  }

  function handleFavoriteToggle(cfg, body) {
    var kind = body.kind === 'series' ? 'series' : body.kind === 'live' ? 'live' : 'movie';
    var id = Number(body.id);
    var want = Boolean(body.favorite);
    var favs = loadFavs();
    favs[kind] = favs[kind].filter(function (x) { return Number(x.id) !== id; });
    if (want) {
      var list = kind === 'movie' ? cache.movies : kind === 'series' ? cache.series : cache.live;
      var src = findInList(list, id);
      favs[kind].unshift({
        id: id,
        title: (src && src.title) || body.title || ('#' + id),
        image: (src && src.image) || sanitizeImgUrl(body.image, cfg) || null,
        categoryName: (src && src.categoryName) || '',
        rating: (src && src.rating) || 0,
        year: (src && src.year) || null
      });
    }
    saveFavs(favs);
    return { ok: true, favorite: want };
  }

  function handleSaveProgress(body) {
    var kind = body.type === 'episode' ? 'series' : body.type === 'live' ? 'live' : 'movie';
    var id = Number(body.id);
    var pos = Math.max(0, Math.floor(Number(body.positionSecs) || 0));
    var dur = Number(body.durationSecs) > 0 ? Math.floor(Number(body.durationSecs)) : null;
    if (!id || (kind !== 'live' && pos < 5)) return { ok: true };

    var existingList = loadProgressMap();
    var prev = findProgress(kind, id);
    var image = null;
    if (kind === 'movie') {
      var m = findInList(cache.movies, id);
      if (m) image = m.image;
    } else if (kind === 'series' && body.seriesId) {
      image = cache.seriesCoverById[Number(body.seriesId)] || null;
      if (!image) {
        var s = findInList(cache.series, body.seriesId);
        if (s) image = s.image;
      }
    } else if (kind === 'live') {
      var ch = findInList(cache.live, id);
      if (ch) image = ch.image;
    }
    if (!image && prev && prev.image) image = prev.image;

    var list = existingList.filter(function (x) {
      return !(x.kind === kind && Number(x.id) === id);
    });
    list.unshift({
      kind: kind,
      id: id,
      seriesId: body.seriesId ? Number(body.seriesId) : (prev ? prev.seriesId : null),
      title: String(body.title || (prev && prev.title) || ('#' + id)),
      image: image,
      containerExtension: (kind === 'series' ? cache.episodeExtById[id] : null) || (prev && prev.containerExtension) || null,
      positionSecs: pos,
      durationSecs: dur,
      updatedAt: Date.now()
    });
    saveProgressList(list);
    return { ok: true };
  }

  async function handleMediaLink(cfg, body) {
    var type = body.type;
    var id = Number(body.id);
    var u = encodeURIComponent(cfg.username);
    var p = encodeURIComponent(cfg.password);

    if (type === 'library') {
      throw new Error('Les fichiers de la Bibliothèque locale nécessitent le PC allumé.');
    }
    if (type === 'live') {
      var ch = findInList(cache.live, id);
      return {
        title: (ch && ch.title) || ('Chaîne #' + id),
        local: false,
        directXtream: true,
        streamUrl: cfg.baseUrl + '/live/' + u + '/' + p + '/' + id + '.ts',
        fallbackStreamUrl: cfg.baseUrl + '/live/' + u + '/' + p + '/' + id + '.m3u8',
        resumeSecs: 0,
        needsAudioTranscode: false
      };
    }
    if (type === 'episode') {
      var epProg = findProgress('series', id);
      if (!cache.episodeExtById[id] && body.seriesId) {
        try {
          await handleSeriesDetail(cfg, Number(body.seriesId));
        } catch (_e) {}
      }
      var epExt = cache.episodeExtById[id] || (epProg && epProg.containerExtension) || 'mp4';
      return {
        title: cache.episodeTitleById[id] || (epProg && epProg.title) || ('Épisode #' + id),
        local: false,
        directXtream: true,
        streamUrl: cfg.baseUrl + '/series/' + u + '/' + p + '/' + id + '.' + sanitizeExt(epExt),
        resumeSecs: computeResumeSecs(epProg),
        needsAudioTranscode: false
      };
    }
    // movie
    var mv = findInList(cache.movies, id);
    var ext = mv && mv.containerExtension ? mv.containerExtension : null;
    var title = mv ? mv.title : ('Film #' + id);
    if (!ext) {
      try {
        var det = await handleMovieDetail(cfg, id);
        ext = det.containerExtension;
        title = det.title;
      } catch (_e) {
        ext = 'mp4';
      }
    }
    var mProg = findProgress('movie', id);
    return {
      title: title,
      local: false,
      directXtream: true,
      streamUrl: cfg.baseUrl + '/movie/' + u + '/' + p + '/' + id + '.' + sanitizeExt(ext),
      resumeSecs: computeResumeSecs(mProg),
      needsAudioTranscode: false
    };
  }

  async function handleApi(method, path, body) {
    var cfg = loadConfig();
    if (!cfg) {
      var err = new Error('Mode autonome non configuré.');
      err.code = 401;
      throw err;
    }
    var basePath = path.split('?')[0];
    var qs = parseQuery(path);

    if (method === 'GET' && basePath === '/api/library') {
      return { movies: [], series: [], others: [], standaloneOffline: true };
    }
    if (method === 'GET' && basePath === '/api/resume') {
      var items = loadProgressMap().filter(function (x) {
        return x.kind === 'live' || !isWatched(x);
      });
      return { items: items };
    }
    if (method === 'GET' && basePath === '/api/favorites') {
      var f = loadFavs();
      return { movies: f.movie, series: f.series, live: f.live };
    }
    if (method === 'GET' && basePath === '/api/browse') {
      return handleBrowse(cfg, qs);
    }
    if (method === 'GET' && basePath === '/api/movie') {
      return handleMovieDetail(cfg, Number(qs.id));
    }
    if (method === 'GET' && basePath === '/api/series') {
      return handleSeriesDetail(cfg, Number(qs.id));
    }
    if (method === 'GET' && basePath === '/api/search') {
      return handleSearch(cfg, qs.q || '');
    }
    if (method === 'POST' && basePath === '/api/favorite') {
      return handleFavoriteToggle(cfg, body || {});
    }
    if (method === 'POST' && basePath === '/api/progress') {
      return handleSaveProgress(body || {});
    }
    if (method === 'POST' && basePath === '/api/media-link') {
      return handleMediaLink(cfg, body || {});
    }
    if (method === 'POST' && basePath === '/api/download') {
      throw new Error('Le téléchargement nécessite le PC allumé.');
    }
    if (method === 'POST' && (basePath === '/api/hls/start' || basePath === '/api/hls/stop')) {
      throw new Error('Conversion audio/vidéo indisponible quand le PC est éteint.');
    }
    throw new Error('Action non supportée en mode autonome.');
  }

  async function importEncryptedFromPc(box, otaKey) {
    if (
      !box ||
      typeof box.iv !== 'string' ||
      typeof box.ct !== 'string' ||
      typeof otaKey !== 'string' ||
      otaKey.length < 32 ||
      !window.crypto ||
      !window.crypto.subtle
    ) {
      return { ok: false, changed: false, hadBefore: false };
    }
    try {
      var hmacKey = await window.crypto.subtle.importKey(
        'raw',
        encodeUtf8(otaKey),
        { name: 'HMAC', hash: { name: 'SHA-256' } },
        false,
        ['sign']
      );
      var keyBytes = await window.crypto.subtle.sign(
        'HMAC',
        hmacKey,
        encodeUtf8('tv2026-tizen-direct-config-v1')
      );
      var key = await window.crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
      var plainBuf = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: b64ToBytes(box.iv) },
        key,
        b64ToBytes(box.ct)
      );
      var parsed = JSON.parse(decodeUtf8(plainBuf));
      if (!isValidConfigObj(parsed)) return { ok: false, changed: false, hadBefore: false };
      var normUrl = normalizeBaseUrl(parsed.baseUrl);
      var normUser = String(parsed.username).trim();
      var normPass = String(parsed.password || '').trim();
      var prev = loadConfig();
      var hadBefore = Boolean(prev);
      var changed = !prev || prev.baseUrl !== normUrl || prev.username !== normUser || prev.password !== normPass;
      if (changed) {
        await saveConfig(normUrl, normUser, normPass);
      }
      return { ok: true, changed: changed, hadBefore: hadBefore };
    } catch (_e) {
      return { ok: false, changed: false, hadBefore: false };
    }
  }

  window.TV2026Xtream = {
    normalizeBaseUrl: normalizeBaseUrl,
    hydrateConfig: hydrateConfig,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    importEncryptedFromPc: importEncryptedFromPc,
    clearConfig: clearConfig,
    clearCache: clearCache,
    testAndSave: testAndSave,
    handleApi: handleApi
  };
})();
