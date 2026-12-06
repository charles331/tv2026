/* TV2026 Samsung Tizen 5.5 TV App (strict ES2017 for Chromium 69). */
(function () {
  var S = {
    section: 'library',
    selectedCat: '',
    categories: [],
    items: [],
    total: 0,
    page: 1,
    library: null,
    resume: null,
    favorites: null,
    searchQuery: '',
    detailOpen: false,
    loadSeq: 0,
    detailSeq: 0,
    searchSeq: 0,
    lastGridFocus: null,
    activePairInput: 'pairPin'
  };

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function safeImgUrl(u) {
    if (!u || typeof u !== 'string') return '';
    var trimmed = u.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.charAt(0) === '/') {
      var cfg = window.TV2026Api.loadConfig();
      return cfg ? (cfg.serverUrl + trimmed) : '';
    }
    return '';
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h > 0 ? (h < 10 ? '0' : '') + h + ':' : '') + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function fmtSize(bytes) {
    if (!bytes || bytes <= 0) return '';
    if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(1).replace('.', ',') + ' Go';
    return Math.round(bytes / 1048576) + ' Mo';
  }

  var toastTimer = null;
  function toast(msg) {
    var box = el('toast');
    box.textContent = msg;
    box.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.add('hidden'); }, 3200);
  }

  function registerSamsungKeys() {
    try {
      if (typeof window.tizen !== 'undefined' && window.tizen.tvinputdevice) {
        var keys = [
          'MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop',
          'MediaRewind', 'MediaFastForward',
          'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue'
        ];
        for (var i = 0; i < keys.length; i++) {
          try { window.tizen.tvinputdevice.registerKey(keys[i]); } catch (_e) {}
        }
      }
    } catch (_e2) {}
  }

  /* --- Spatial D-Pad navigation --- */
  function getActiveScope() {
    if (window.TV2026Player.isActive()) return el('playerOsd');
    if (S.detailOpen) return el('detailOverlay');
    if (!el('pairScreen').classList.contains('hidden')) return el('pairScreen');
    return el('appShell');
  }

  function getFocusableIn(scope) {
    var nodes = scope.querySelectorAll('.focusable');
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.disabled) continue;
      var r = n.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push(n);
    }
    return out;
  }

  function moveFocus(dir) {
    var scope = getActiveScope();
    var all = getFocusableIn(scope);
    if (all.length === 0) return;
    var cur = document.activeElement;
    if (!cur || all.indexOf(cur) === -1) {
      all[0].focus();
      return;
    }
    var cr = cur.getBoundingClientRect();
    var cx = cr.left + cr.width / 2;
    var cy = cr.top + cr.height / 2;
    var best = null;
    var bestScore = Infinity;

    for (var i = 0; i < all.length; i++) {
      var cand = all[i];
      if (cand === cur) continue;
      var r = cand.getBoundingClientRect();
      var tx = r.left + r.width / 2;
      var ty = r.top + r.height / 2;
      var dx = tx - cx;
      var dy = ty - cy;

      if (dir === 'left' && dx >= -10) continue;
      if (dir === 'right' && dx <= 10) continue;
      if (dir === 'up' && dy >= -10) continue;
      if (dir === 'down' && dy <= 10) continue;

      var primary = (dir === 'left' || dir === 'right') ? Math.abs(dx) : Math.abs(dy);
      var cross = (dir === 'left' || dir === 'right') ? Math.abs(dy) : Math.abs(dx);
      var score = primary + cross * 2.6;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    if (best) {
      best.focus();
      try { best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (_e) {}
    }
  }

  /* --- Pairing & Standalone Xtream screen --- */
  function selectPairTab(tab) {
    var isDirect = tab === 'direct';
    el('tabPc').classList.toggle('active', !isDirect);
    el('tabDirect').classList.toggle('active', isDirect);
    el('pairPcPane').classList.toggle('hidden', isDirect);
    el('pairDirectPane').classList.toggle('hidden', !isDirect);
    if (isDirect) el('directUrl').focus();
    else el('pairPin').focus();
  }

  function showPairScreen(errMsg, initialTab) {
    S.detailOpen = false;
    S.detailSeq++;
    S.loadSeq++;
    el('detailOverlay').classList.add('hidden');
    el('appShell').classList.add('hidden');
    el('pairScreen').classList.remove('hidden');
    el('pairErr').textContent = errMsg || '';
    el('directErr').textContent = '';

    var cfg = window.TV2026Api.loadConfig();
    if (cfg && cfg.serverUrl) {
      var m = /^https?:\/\/([^:/]+)(?::(\d+))?/i.exec(cfg.serverUrl);
      if (m) {
        el('pairHost').value = m[1];
        if (m[2]) el('pairPort').value = m[2];
      }
    }

    var dCfg = window.TV2026Xtream ? window.TV2026Xtream.loadConfig() : null;
    if (dCfg) {
      el('directUrl').value = dCfg.baseUrl;
      el('directUser').value = dCfg.username;
      el('directPass').value = '';
      el('directPass').placeholder = 'Mot de passe enregistré (laisser vide pour conserver)';
      el('directClear').classList.remove('hidden');
    } else {
      el('directPass').value = '';
      el('directPass').placeholder = 'votre_mot_de_passe';
      el('directClear').classList.add('hidden');
    }

    selectPairTab(initialTab || (window.TV2026Api.isDirectMode() && !cfg ? 'direct' : 'pc'));
  }

  function refreshModeUi() {
    var isDirect = window.TV2026Api.isDirectMode();
    var hasPc = Boolean(window.TV2026Api.loadConfig());
    var hasDirect = window.TV2026Api.hasDirectConfig();
    var badge = el('serverBadge');
    if (isDirect) {
      badge.textContent = '⚡ Mode autonome (PC éteint)';
      badge.classList.add('direct');
    } else {
      var cfg = window.TV2026Api.loadConfig();
      badge.textContent = cfg ? ('PC · ' + cfg.serverUrl.replace(/^https?:\/\//i, '')) : 'PC connecté';
      badge.classList.remove('direct');
    }
    var sw = el('modeSwitchBtn');
    if (isDirect && hasPc) {
      sw.textContent = '🔄 Reconnecter au PC';
      sw.classList.remove('hidden');
    } else if (!isDirect && hasDirect) {
      sw.textContent = '⚡ Passer en mode autonome';
      sw.classList.remove('hidden');
    } else {
      sw.classList.add('hidden');
    }
  }

  function showAppShell(initialSection) {
    refreshModeUi();
    el('pairScreen').classList.add('hidden');
    el('appShell').classList.remove('hidden');
    var startSec = initialSection || (window.TV2026Api.isDirectMode() ? 'movies' : 'library');
    void loadSection(startSec, true);
    var activeNav = el('sideNav').querySelector('[data-sec="' + startSec + '"]') || el('sideNav').querySelector('.nav-btn');
    if (activeNav) activeNav.focus();
    startRemotePollLoop();
  }

  el('tabPc').onclick = function () { selectPairTab('pc'); };
  el('tabDirect').onclick = function () { selectPairTab('direct'); };

  el('modeSwitchBtn').onclick = async function () {
    var sw = el('modeSwitchBtn');
    if (window.TV2026Api.isDirectMode()) {
      sw.disabled = true;
      sw.textContent = 'Recherche du PC…';
      var ping = await window.TV2026Api.pingPc(2500);
      sw.disabled = false;
      if (ping.ok) {
        window.TV2026Api.setMode('pc');
        refreshModeUi();
        toast('Reconnecté au serveur TV2026 sur le PC !');
        void loadSection(S.section === 'settings' ? 'library' : S.section, true);
        startRemotePollLoop();
      } else if (ping.reason === '401') {
        showPairScreen('Session PC expirée — saisissez le nouveau code PIN.', 'pc');
      } else {
        refreshModeUi();
        toast('Le PC est toujours éteint ou TV2026 n’est pas lancé.');
      }
      return;
    }
    if (window.TV2026Api.hasDirectConfig()) {
      notifyRemoteOffline();
      window.TV2026Api.setMode('direct');
      refreshModeUi();
      toast('Mode autonome activé (connexion directe Xtream).');
      void loadSection(S.section === 'library' ? 'movies' : S.section, true);
    }
  };

  ['pairHost', 'pairPort', 'pairPin'].forEach(function (id) {
    el(id).onfocus = function () { S.activePairInput = id; };
  });

  el('numpadGrid').onclick = function (e) {
    var btn = e.target.closest ? e.target.closest('[data-key]') : null;
    if (!btn) return;
    var k = btn.getAttribute('data-key');
    var inp = el(S.activePairInput || 'pairPin');
    if (k === 'BS') {
      inp.value = inp.value.slice(0, -1);
    } else if (S.activePairInput === 'pairPin') {
      if (k !== '.' && inp.value.length < 6) inp.value += k;
    } else {
      inp.value += k;
    }
  };

  el('pairSubmit').onclick = async function () {
    var host = el('pairHost').value.trim();
    var port = el('pairPort').value.trim() || '8765';
    var pin = el('pairPin').value.trim();
    if (!host) { el('pairErr').textContent = 'Saisissez l’adresse IP du PC (ex. 192.168.1.54).'; return; }
    if (!/^\d{6}$/.test(pin)) { el('pairErr').textContent = 'Saisissez le code PIN à 6 chiffres affiché dans TV2026.'; return; }
    el('pairSubmit').disabled = true;
    el('pairErr').textContent = 'Connexion au PC…';
    try {
      await window.TV2026Api.pairWithPin(host, port, pin);
      el('pairPin').value = '';
      toast('TV Samsung connectée à TV2026 !');
      showAppShell('library');
    } catch (err) {
      el('pairErr').textContent = err.message || 'Échec de connexion.';
    } finally {
      el('pairSubmit').disabled = false;
    }
  };

  el('directSubmit').onclick = async function () {
    var url = el('directUrl').value.trim();
    var user = el('directUser').value.trim();
    var pass = el('directPass').value.trim();
    var existing = window.TV2026Xtream.loadConfig();
    if (
      !pass &&
      existing &&
      window.TV2026Xtream.normalizeBaseUrl(url) === existing.baseUrl &&
      user === existing.username
    ) {
      pass = existing.password;
    }
    el('directSubmit').disabled = true;
    el('directErr').textContent = 'Vérification des accès Xtream…';
    try {
      await window.TV2026Xtream.testAndSave(url, user, pass);
      el('directPass').value = '';
      window.TV2026Api.setMode('direct');
      toast('Mode autonome activé ! La TV fonctionne même PC éteint.');
      showAppShell('movies');
    } catch (err) {
      el('directErr').textContent = err.message || 'Identifiants Xtream invalides.';
    } finally {
      el('directSubmit').disabled = false;
    }
  };

  el('directClear').onclick = function () {
    window.TV2026Xtream.clearConfig();
    el('directUrl').value = '';
    el('directUser').value = '';
    el('directPass').value = '';
    el('directPass').placeholder = 'votre_mot_de_passe';
    el('directClear').classList.add('hidden');
    el('directErr').textContent = 'Accès autonomes effacés de la TV.';
    if (window.TV2026Api.loadConfig()) {
      window.TV2026Api.setMode('pc');
    }
    refreshModeUi();
    el('directUrl').focus();
  };

  /* --- Main catalogue sections --- */
  function cardHtml(kind, item, opts) {
    var o = opts || {};
    var badge = o.badge || (item.local ? 'Local' : '');
    var pct = Math.max(0, Math.min(100, Number(o.progressPct) || 0));
    var imgSrc = safeImgUrl(item.image);
    return '<button type="button" class="poster-card focusable" data-kind="' + esc(kind) + '" data-id="' + esc(item.id) + '">' +
      '<div class="poster-img-wrap">' +
        (imgSrc ? '<img src="' + esc(imgSrc) + '" alt="" data-hide-err="1" />' : '<div class="poster-fb">' + esc(item.title) + '</div>') +
        (badge ? '<span class="tag-tl">' + esc(badge) + '</span>' : '') +
        (item.rating > 0 ? '<span class="tag-tr">★ ' + Number(item.rating).toFixed(1) + '</span>' : '') +
        (pct > 0 ? '<div class="prog-track"><div class="prog-fill" style="width:' + pct + '%"></div></div>' : '') +
      '</div>' +
      '<div class="poster-meta">' +
        '<div class="poster-title">' + esc(item.title) + '</div>' +
        '<div class="poster-sub">' + esc(o.sub || item.categoryName || (item.year ? String(item.year) : '')) + '</div>' +
      '</div></button>';
  }

  function liveCardHtml(ch) {
    var mono = String(ch.title || 'TV').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'TV';
    var imgSrc = safeImgUrl(ch.image);
    return '<button type="button" class="live-card focusable" data-live-id="' + esc(ch.id) + '" data-title="' + esc(ch.title) + '">' +
      '<div class="live-logo">' + (imgSrc ? '<img src="' + esc(imgSrc) + '" alt="" data-hide-err="1" />' : esc(mono)) + '</div>' +
      '<div style="min-width:0;flex:1">' +
        '<div class="live-name">' + esc(ch.title) + '</div>' +
        (ch.categoryName ? '<div class="live-cat">' + esc(ch.categoryName) + '</div>' : '') +
      '</div></button>';
  }

  function bindContentHandlers() {
    var root = el('contentScroll');
    var cards = root.querySelectorAll('.poster-card');
    for (var i = 0; i < cards.length; i++) {
      cards[i].onclick = function () {
        S.lastGridFocus = this;
        var kind = this.getAttribute('data-kind');
        var id = Number(this.getAttribute('data-id'));
        if (kind === 'library-movie') openLibraryMovie(id);
        else if (kind === 'library-series') openLibrarySeries(id);
        else if (kind === 'movie') void openMovieDetail(id);
        else if (kind === 'series') void openSeriesDetail(id);
        else if (kind === 'resume-ep') {
          var hit = (S.resume && S.resume.items || []).find(function (x) { return x.kind === 'series' && x.id === id; });
          if (hit && hit.seriesId) {
            void window.TV2026Player.play({ type: 'episode', id: hit.id, seriesId: hit.seriesId }, { title: hit.title, startSecs: hit.positionSecs || 0 });
          }
        }
      };
    }
    var lives = root.querySelectorAll('[data-live-id]');
    for (var j = 0; j < lives.length; j++) {
      lives[j].onclick = function () {
        S.lastGridFocus = this;
        void window.TV2026Player.play(
          { type: 'live', id: Number(this.getAttribute('data-live-id')) },
          { title: this.getAttribute('data-title') || 'Direct' }
        );
      };
    }
    var libs = root.querySelectorAll('[data-lib-other]');
    for (var k = 0; k < libs.length; k++) {
      libs[k].onclick = function () {
        S.lastGridFocus = this;
        void window.TV2026Player.play(
          { type: 'library', id: Number(this.getAttribute('data-lib-other')) },
          { title: this.getAttribute('data-title') || 'Fichier' }
        );
      };
    }
  }

  function renderCategoryCycleButton() {
    var f = el('headerFilters');
    if (S.section !== 'movies' && S.section !== 'series' && S.section !== 'live') {
      f.innerHTML = '';
      return;
    }
    var curName = 'Toutes (' + S.total + ')';
    for (var i = 0; i < S.categories.length; i++) {
      if (S.categories[i].id === S.selectedCat) {
        curName = S.categories[i].name;
        break;
      }
    }
    f.innerHTML = '<button type="button" class="filter-btn focusable" id="catCycleBtn">Catégorie : ' + esc(curName) + ' ▸</button>';
    el('catCycleBtn').onclick = function () {
      if (S.categories.length === 0) return;
      var idx = -1;
      for (var c = 0; c < S.categories.length; c++) {
        if (S.categories[c].id === S.selectedCat) { idx = c; break; }
      }
      var nextIdx = idx + 1;
      S.selectedCat = nextIdx >= S.categories.length ? '' : S.categories[nextIdx].id;
      void loadSection(S.section, true);
    };
  }

  async function loadSection(sec, resetPage) {
    var seq = ++S.loadSeq;
    S.section = sec;
    if (resetPage) { S.page = 1; S.items = []; }
    var navBtns = el('sideNav').querySelectorAll('.nav-btn');
    for (var i = 0; i < navBtns.length; i++) {
      navBtns[i].classList.toggle('active', navBtns[i].getAttribute('data-sec') === sec);
    }

    var titles = {
      library: 'Bibliothèque locale (PC)',
      resume: 'Reprendre la lecture',
      movies: 'Films',
      series: 'Séries',
      live: 'Chaînes en direct',
      favorites: 'Favoris',
      search: 'Rechercher',
      settings: 'Connexion PC'
    };
    el('sectionTitle').textContent = titles[sec] || sec;
    el('headerFilters').innerHTML = '';

    if (sec === 'settings') {
      showPairScreen('');
      return;
    }
    if (sec === 'search') {
      renderSearchView();
      return;
    }

    var box = el('contentScroll');
    if (resetPage) box.innerHTML = '<div class="empty-msg">Chargement…</div>';

    try {
      if (sec === 'library') {
        var libRes = await window.TV2026Api.get('/api/library');
        if (seq !== S.loadSeq) return;
        S.library = libRes;
        var lib = S.library;
        if (lib.standaloneOffline) {
          var hasPcCfg = Boolean(window.TV2026Api.loadConfig());
          box.innerHTML = '<div class="empty-msg">' +
            'La <strong>Bibliothèque locale</strong> (films téléchargés) se trouve sur votre PC.<br/>' +
            'En mode autonome, parcourez vos <strong>Films</strong>, <strong>Séries</strong> et <strong>Chaînes en direct</strong> ci-contre.' +
            '<div class="empty-actions">' +
              (hasPcCfg ? '<button type="button" class="tv-btn primary focusable" id="libRetryPc">🔄 Reconnecter au PC</button>' : '') +
              '<button type="button" class="tv-btn focusable" id="libGoMovies">🎬 Ouvrir les Films</button>' +
            '</div></div>';
          if (el('libRetryPc')) el('libRetryPc').onclick = function () { el('modeSwitchBtn').click(); };
          if (el('libGoMovies')) el('libGoMovies').onclick = function () { void loadSection('movies', true); };
          return;
        }
        if (!lib.movies.length && !lib.series.length && !lib.others.length) {
          box.innerHTML = '<div class="empty-msg">Aucun film ou série téléchargé dans votre Bibliothèque.<br/>Parcourez Films ou Séries dans le menu de gauche.</div>';
          return;
        }
        var html = '<div class="poster-grid">' +
          lib.movies.map(function (m) {
            return cardHtml('library-movie', { id: m.libraryId, title: m.title, image: m.image }, {
              badge: fmtSize(m.sizeBytes) || 'Local',
              progressPct: m.progressPct,
              sub: m.resumeSecs ? ('À ' + fmtTime(m.resumeSecs)) : 'Hors-ligne'
            });
          }).join('') +
          lib.series.map(function (s, idx) {
            return cardHtml('library-series', { id: idx, title: s.title, image: s.image }, {
              badge: s.episodes.length + ' ép.',
              sub: fmtSize(s.totalSizeBytes)
            });
          }).join('') +
          '</div>';
        if (lib.others.length) {
          html += '<div class="section-sub">Enregistrements & autres fichiers</div><div class="live-grid">' +
            lib.others.map(function (o) {
              return '<button type="button" class="live-card focusable" data-lib-other="' + esc(o.libraryId) + '" data-title="' + esc(o.title) + '">' +
                '<div class="live-logo">🎞</div><div style="min-width:0;flex:1"><div class="live-name">' + esc(o.title) + '</div><div class="live-cat">' + esc(fmtSize(o.sizeBytes)) + '</div></div></button>';
            }).join('') + '</div>';
        }
        box.innerHTML = html;
        bindContentHandlers();
        return;
      }

      if (sec === 'resume') {
        var resData = await window.TV2026Api.get('/api/resume');
        if (seq !== S.loadSeq) return;
        S.resume = resData;
        if (!S.resume.items.length) {
          box.innerHTML = '<div class="empty-msg">Aucune lecture à reprendre.</div>';
          return;
        }
        var vod = S.resume.items.filter(function (x) { return x.kind !== 'live'; });
        var live = S.resume.items.filter(function (x) { return x.kind === 'live'; });
        var rHtml = '';
        if (vod.length) {
          rHtml += '<div class="poster-grid">' + vod.map(function (it) {
            return cardHtml(it.kind === 'series' ? 'resume-ep' : 'movie', it, {
              progressPct: it.durationSecs > 0 ? Math.round((it.positionSecs / it.durationSecs) * 100) : 0,
              sub: 'À ' + fmtTime(it.positionSecs)
            });
          }).join('') + '</div>';
        }
        if (live.length) {
          rHtml += '<div class="section-sub">Chaînes récentes</div><div class="live-grid">' + live.map(liveCardHtml).join('') + '</div>';
        }
        box.innerHTML = rHtml;
        bindContentHandlers();
        return;
      }

      if (sec === 'favorites') {
        var favData = await window.TV2026Api.get('/api/favorites');
        if (seq !== S.loadSeq) return;
        S.favorites = favData;
        var fav = S.favorites;
        if (!fav.movies.length && !fav.series.length && !fav.live.length) {
          box.innerHTML = '<div class="empty-msg">Aucun favori enregistré.</div>';
          return;
        }
        var fHtml = '';
        if (fav.movies.length || fav.series.length) {
          fHtml += '<div class="poster-grid">' +
            fav.movies.map(function (m) { return cardHtml('movie', m); }).join('') +
            fav.series.map(function (s) { return cardHtml('series', s); }).join('') +
            '</div>';
        }
        if (fav.live.length) {
          fHtml += '<div class="section-sub">Chaînes favorites</div><div class="live-grid">' + fav.live.map(liveCardHtml).join('') + '</div>';
        }
        box.innerHTML = fHtml;
        bindContentHandlers();
        return;
      }

      var kind = sec === 'movies' ? 'movie' : sec === 'series' ? 'series' : 'live';
      var qs = 'kind=' + kind + '&page=' + S.page + '&pageSize=36';
      if (S.selectedCat) qs += '&categoryId=' + encodeURIComponent(S.selectedCat);
      var data = await window.TV2026Api.get('/api/browse?' + qs);
      if (seq !== S.loadSeq) return;
      S.categories = data.categories || [];
      S.total = data.total || 0;
      S.items = resetPage ? data.items : S.items.concat(data.items);
      renderCategoryCycleButton();

      if (!S.items.length) {
        box.innerHTML = '<div class="empty-msg">Aucun contenu trouvé.</div>';
        return;
      }
      var bHtml = sec === 'live'
        ? '<div class="live-grid">' + S.items.map(liveCardHtml).join('') + '</div>'
        : '<div class="poster-grid">' + S.items.map(function (it) { return cardHtml(kind, it); }).join('') + '</div>';
      if (S.items.length < S.total) {
        bHtml += '<button type="button" class="load-more-btn focusable" id="tvLoadMore">Afficher plus (' + S.items.length + ' / ' + S.total + ')</button>';
      }
      box.innerHTML = bHtml;
      bindContentHandlers();
      if (el('tvLoadMore')) {
        el('tvLoadMore').onclick = function () { S.page++; void loadSection(sec, false); };
      }
    } catch (err) {
      if (seq !== S.loadSeq) return;
      if (err && err.code === 401) {
        showPairScreen(err.message, 'pc');
        return;
      }
      var canFallback = !window.TV2026Api.isDirectMode() && err && err.networkError;
      if (canFallback && window.TV2026Api.hasDirectConfig()) {
        window.TV2026Api.setMode('direct');
        refreshModeUi();
        toast('PC injoignable — bascule automatique en mode autonome IPTV.');
        void loadSection(sec === 'library' ? 'movies' : sec, true);
        return;
      }
      var errHtml = '<div class="empty-msg">' + esc(err.message || 'Erreur réseau.');
      if (canFallback) {
        errHtml += '<div class="empty-actions">' +
          '<button type="button" class="tv-btn primary focusable" id="errRetry">🔄 Réessayer le PC</button>' +
          '<button type="button" class="tv-btn focusable" id="errSetupDirect">⚡ Configurer le mode autonome (PC éteint)</button>' +
          '</div>';
      }
      errHtml += '</div>';
      box.innerHTML = errHtml;
      if (el('errRetry')) el('errRetry').onclick = function () { void loadSection(sec, true); };
      if (el('errSetupDirect')) el('errSetupDirect').onclick = function () { showPairScreen('', 'direct'); };
    }
  }

  function renderSearchView() {
    var box = el('contentScroll');
    box.innerHTML = '<div class="search-bar-row">' +
      '<input id="tvSearchInp" class="tv-input focusable" type="text" value="' + esc(S.searchQuery) + '" placeholder="Tapez un titre de film, série ou chaîne…" />' +
      '<button type="button" id="tvSearchGo" class="tv-btn primary focusable" style="margin-top:0">Rechercher</button>' +
      '</div><div id="tvSearchOut"></div>';
    var run = async function () {
      var inp = el('tvSearchInp');
      if (!inp) return;
      var q = inp.value.trim();
      S.searchQuery = q;
      if (!q) return;
      var seq = ++S.searchSeq;
      var out = el('tvSearchOut');
      if (out) out.innerHTML = '<div class="empty-msg">Recherche…</div>';
      try {
        var r = await window.TV2026Api.get('/api/search?q=' + encodeURIComponent(q));
        if (seq !== S.searchSeq || S.section !== 'search' || !el('tvSearchOut')) return;
        var h = '';
        if (!r.movies.length && !r.series.length && !r.live.length) {
          h = '<div class="empty-msg">Aucun résultat pour « ' + esc(q) + ' ».</div>';
        }
        if (r.movies.length) h += '<div class="section-sub">Films</div><div class="poster-grid">' + r.movies.map(function (m) { return cardHtml('movie', m); }).join('') + '</div>';
        if (r.series.length) h += '<div class="section-sub">Séries</div><div class="poster-grid">' + r.series.map(function (s) { return cardHtml('series', s); }).join('') + '</div>';
        if (r.live.length) h += '<div class="section-sub">Direct</div><div class="live-grid">' + r.live.map(liveCardHtml).join('') + '</div>';
        el('tvSearchOut').innerHTML = h;
        bindContentHandlers();
      } catch (err) {
        if (seq !== S.searchSeq || S.section !== 'search' || !el('tvSearchOut')) return;
        el('tvSearchOut').innerHTML = '<div class="empty-msg">' + esc(err.message) + '</div>';
      }
    };
    el('tvSearchGo').onclick = function () { void run(); };
    el('tvSearchInp').onkeydown = function (e) { if (e.keyCode === 13) void run(); };
    el('tvSearchInp').focus();
    if (S.searchQuery) void run();
  }

  /* --- Detail Screens --- */
  function openDetail(html) {
    S.detailOpen = true;
    el('detailPanel').innerHTML = html;
    el('detailOverlay').classList.remove('hidden');
    el('detailOverlay').scrollTop = 0;
    var first = el('detailPanel').querySelector('.focusable');
    if (first) first.focus();
  }

  function closeDetail() {
    S.detailOpen = false;
    S.detailSeq++;
    el('detailOverlay').classList.add('hidden');
    if (S.lastGridFocus && document.body.contains(S.lastGridFocus)) S.lastGridFocus.focus();
  }

  function openLibraryMovie(libId) {
    var m = (S.library && S.library.movies || []).find(function (x) { return x.libraryId === libId; });
    if (!m) return;
    var imgSrc = safeImgUrl(m.image);
    var h = '<div class="detail-top">' +
      (imgSrc ? '<img class="detail-poster" src="' + esc(imgSrc) + '" alt="" />' : '<div class="detail-poster"></div>') +
      '<div class="detail-info"><h1>' + esc(m.title) + '</h1>' +
      '<div class="detail-sub">' + esc(fmtSize(m.sizeBytes)) + '</div>' +
      '<div class="detail-badges"><span class="badge ok">Bibliothèque locale (PC)</span></div>' +
      '<div class="detail-actions">' +
        '<button type="button" id="dPlay" class="tv-btn primary focusable">▶ ' + (m.resumeSecs ? ('Reprendre (' + fmtTime(m.resumeSecs) + ')') : 'Lire le film') + '</button>' +
        (m.resumeSecs ? '<button type="button" id="dStart" class="tv-btn focusable">Depuis le début</button>' : '') +
        '<button type="button" id="dBack" class="tv-btn focusable">← Retour</button>' +
      '</div></div></div>';
    openDetail(h);
    el('dPlay').onclick = function () { void window.TV2026Player.play({ type: 'library', id: libId }, { title: m.title, startSecs: m.resumeSecs || 0 }); };
    if (el('dStart')) el('dStart').onclick = function () { void window.TV2026Player.play({ type: 'library', id: libId }, { title: m.title, fromStart: true }); };
    el('dBack').onclick = closeDetail;
  }

  function openLibrarySeries(idx) {
    var s = S.library && S.library.series ? S.library.series[idx] : null;
    if (!s) return;
    var buildNext = function (i) {
      var nxt = s.episodes[i + 1];
      if (!nxt) return null;
      return { payload: { type: 'library', id: nxt.libraryId }, title: nxt.title, startSecs: nxt.resumeSecs || 0, nextEp: buildNext(i + 1) };
    };
    var imgSrc = safeImgUrl(s.image);
    var h = '<div class="detail-top">' +
      (imgSrc ? '<img class="detail-poster" src="' + esc(imgSrc) + '" alt="" />' : '<div class="detail-poster"></div>') +
      '<div class="detail-info"><h1>' + esc(s.title) + '</h1>' +
      '<div class="detail-sub">' + s.episodes.length + ' épisode(s) · ' + esc(fmtSize(s.totalSizeBytes)) + '</div>' +
      '<div class="detail-actions"><button type="button" id="dBack" class="tv-btn focusable">← Retour</button></div>' +
      '</div></div><div class="ep-list">' +
      s.episodes.map(function (ep, i) {
        var tag = ep.resumeSecs ? ('(' + fmtTime(ep.resumeSecs) + ')') : ep.watched ? '✓ Vu' : '▶';
        return '<div class="ep-row-wrap"><button type="button" class="ep-play-btn focusable" data-lib-ep="' + i + '"><span>' + esc(ep.title) + '</span><span style="color:#a5b4fc">' + esc(tag) + '</span></button></div>';
      }).join('') + '</div>';
    openDetail(h);
    el('dBack').onclick = closeDetail;
    var btns = el('detailPanel').querySelectorAll('[data-lib-ep]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].onclick = function () {
        var ei = Number(this.getAttribute('data-lib-ep'));
        var ep = s.episodes[ei];
        void window.TV2026Player.play({ type: 'library', id: ep.libraryId }, { title: ep.title, startSecs: ep.resumeSecs || 0, nextEp: buildNext(ei) });
      };
    }
  }

  async function openMovieDetail(id) {
    var seq = ++S.detailSeq;
    openDetail('<div class="empty-msg">Chargement de la fiche…</div>');
    try {
      var m = await window.TV2026Api.get('/api/movie?id=' + id);
      if (seq !== S.detailSeq || !S.detailOpen) return;
      var score = m.tmdbRating ? ('★ ' + m.tmdbRating + ' TMDB') : (m.rating ? ('★ ' + m.rating) : '');
      var imgSrc = safeImgUrl(m.image);
      var h = '<div class="detail-top">' +
        (imgSrc ? '<img class="detail-poster" src="' + esc(imgSrc) + '" alt="" />' : '<div class="detail-poster"></div>') +
        '<div class="detail-info"><h1>' + esc(m.title) + '</h1>' +
        '<div class="detail-sub">' + [m.year, m.genre].filter(Boolean).map(esc).join(' · ') + '</div>' +
        '<div class="detail-badges">' +
          (m.local ? '<span class="badge ok">Téléchargé sur le PC</span>' : '<span class="badge">Catalogue IPTV</span>') +
          (score ? '<span class="badge gold">' + esc(score) + '</span>' : '') +
        '</div>' +
        '<div class="detail-actions">' +
          '<button type="button" id="dPlay" class="tv-btn primary focusable">▶ ' + (m.resumeSecs ? ('Reprendre (' + fmtTime(m.resumeSecs) + ')') : 'Lire le film') + '</button>' +
          (m.resumeSecs ? '<button type="button" id="dStart" class="tv-btn focusable">Depuis le début</button>' : '') +
          '<button type="button" id="dFav" class="tv-btn focusable">' + (m.favorite ? '★ Favori' : '☆ Favori') + '</button>' +
          (m.local || window.TV2026Api.isDirectMode() ? '' : '<button type="button" id="dDl" class="tv-btn focusable">⬇ Télécharger (PC)</button>') +
          '<button type="button" id="dBack" class="tv-btn focusable">← Retour</button>' +
        '</div>' +
        (m.plot ? '<p class="detail-plot">' + esc(m.plot) + '</p>' : '') +
        (m.director ? '<p class="detail-credits"><strong>Réalisation :</strong> ' + esc(m.director) + '</p>' : '') +
        (m.cast ? '<p class="detail-credits"><strong>Casting :</strong> ' + esc(m.cast) + '</p>' : '') +
        '</div></div>';
      openDetail(h);
      el('dPlay').onclick = function () { void window.TV2026Player.play({ type: 'movie', id: id }, { title: m.title, startSecs: m.resumeSecs || 0 }); };
      if (el('dStart')) el('dStart').onclick = function () { void window.TV2026Player.play({ type: 'movie', id: id }, { title: m.title, fromStart: true }); };
      el('dFav').onclick = async function () {
        try {
          var r = await window.TV2026Api.post('/api/favorite', { kind: 'movie', id: id, favorite: !m.favorite, title: m.title, image: m.image });
          m.favorite = r.favorite;
          el('dFav').textContent = m.favorite ? '★ Favori' : '☆ Favori';
          toast(m.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris');
        } catch (e) { toast(e.message); }
      };
      if (el('dDl')) {
        el('dDl').onclick = async function () {
          el('dDl').disabled = true;
          try {
            await window.TV2026Api.post('/api/download', { kind: 'movie', id: id });
            el('dDl').textContent = '✓ En file sur le PC';
            toast('Téléchargement ajouté sur le PC');
          } catch (e) { toast(e.message); el('dDl').disabled = false; }
        };
      }
      el('dBack').onclick = closeDetail;
    } catch (e) {
      if (seq !== S.detailSeq || !S.detailOpen) return;
      openDetail('<div class="empty-msg">' + esc(e.message) + '</div>');
    }
  }

  async function openSeriesDetail(id) {
    var seq = ++S.detailSeq;
    openDetail('<div class="empty-msg">Chargement des saisons…</div>');
    try {
      var s = await window.TV2026Api.get('/api/series?id=' + id);
      if (seq !== S.detailSeq || !S.detailOpen) return;
      var selSeason = s.seasons.length ? s.seasons[0].seasonNumber : 1;
      var queued = {};
      var draw = function () {
        var season = s.seasons.find(function (x) { return x.seasonNumber === selSeason; }) || s.seasons[0];
        var buildNext = function (i) {
          if (!season || !season.episodes[i + 1]) return null;
          var n = season.episodes[i + 1];
          return {
            payload: { type: 'episode', id: n.id, seriesId: id },
            title: s.title + ' S' + (n.season < 10 ? '0' : '') + n.season + 'E' + (n.episodeNum < 10 ? '0' : '') + n.episodeNum,
            startSecs: n.resumeSecs || 0,
            nextEp: buildNext(i + 1)
          };
        };
        var imgSrc = safeImgUrl(s.image);
        var h = '<div class="detail-top">' +
          (imgSrc ? '<img class="detail-poster" src="' + esc(imgSrc) + '" alt="" />' : '<div class="detail-poster"></div>') +
          '<div class="detail-info"><h1>' + esc(s.title) + '</h1>' +
          '<div class="detail-sub">' + [s.year, s.genre, s.rating ? ('★ ' + s.rating) : ''].filter(Boolean).map(esc).join(' · ') + '</div>' +
          '<div class="detail-actions">' +
            '<button type="button" id="sFav" class="tv-btn focusable">' + (s.favorite ? '★ Favori' : '☆ Favori') + '</button>' +
            (season && !window.TV2026Api.isDirectMode() ? '<button type="button" id="sDlSeason" class="tv-btn focusable">⬇ Télécharger saison ' + season.seasonNumber + '</button>' : '') +
            '<button type="button" id="dBack" class="tv-btn focusable">← Retour</button>' +
          '</div>' +
          (s.plot ? '<p class="detail-plot">' + esc(s.plot) + '</p>' : '') +
          '</div></div>';
        if (s.seasons.length > 1) {
          h += '<div class="season-bar">' + s.seasons.map(function (sn) {
            return '<button type="button" class="season-pill focusable' + (sn.seasonNumber === selSeason ? ' active' : '') + '" data-sn="' + sn.seasonNumber + '">Saison ' + sn.seasonNumber + '</button>';
          }).join('') + '</div>';
        }
        if (season) {
          h += '<div class="ep-list">' + season.episodes.map(function (ep, i) {
            var code = 'E' + (ep.episodeNum < 10 ? '0' : '') + ep.episodeNum;
            var isDone = ep.local || Boolean(queued[ep.id]);
            var tag = ep.resumeSecs ? ('(' + fmtTime(ep.resumeSecs) + ')') : ep.watched ? '✓ Vu' : (ep.local ? 'Local' : '▶');
            return '<div class="ep-row-wrap">' +
              '<button type="button" class="ep-play-btn focusable" data-ep-idx="' + i + '"><span><strong>' + code + '</strong> — ' + esc(ep.title) + '</span><span style="color:#a5b4fc">' + esc(tag) + '</span></button>' +
              (window.TV2026Api.isDirectMode() ? '' : ('<button type="button" class="ep-dl-btn focusable' + (isDone ? ' done' : '') + '" data-ep-dl="' + esc(ep.id) + '"' + (isDone ? ' disabled' : '') + '>' + (ep.local ? '✓ Local' : queued[ep.id] ? '✓ En file' : '⬇ PC') + '</button>')) +
              '</div>';
          }).join('') + '</div>';
        }
        openDetail(h);
        el('dBack').onclick = closeDetail;
        el('sFav').onclick = async function () {
          try {
            var r = await window.TV2026Api.post('/api/favorite', { kind: 'series', id: id, favorite: !s.favorite, title: s.title, image: s.image });
            s.favorite = r.favorite;
            el('sFav').textContent = s.favorite ? '★ Favori' : '☆ Favori';
            toast(s.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris');
          } catch (e) { toast(e.message); }
        };
        if (el('sDlSeason') && season) {
          el('sDlSeason').onclick = async function () {
            el('sDlSeason').disabled = true;
            try {
              var r = await window.TV2026Api.post('/api/download', { kind: 'season', seriesId: id, seasonNumber: season.seasonNumber });
              season.episodes.forEach(function (ep) { if (!ep.local) queued[ep.id] = true; });
              toast(r.added > 0 ? (r.added + ' épisode(s) en file sur le PC') : 'Déjà téléchargé');
              draw();
            } catch (e) { toast(e.message); el('sDlSeason').disabled = false; }
          };
        }
        var spBtns = el('detailPanel').querySelectorAll('[data-sn]');
        for (var a = 0; a < spBtns.length; a++) {
          spBtns[a].onclick = function () { selSeason = Number(this.getAttribute('data-sn')); draw(); };
        }
        if (season) {
          var epBtns = el('detailPanel').querySelectorAll('[data-ep-idx]');
          for (var b = 0; b < epBtns.length; b++) {
            epBtns[b].onclick = function () {
              var ei = Number(this.getAttribute('data-ep-idx'));
              var ep = season.episodes[ei];
              var epTitle = s.title + ' S' + (ep.season < 10 ? '0' : '') + ep.season + 'E' + (ep.episodeNum < 10 ? '0' : '') + ep.episodeNum;
              void window.TV2026Player.play({ type: 'episode', id: ep.id, seriesId: id }, { title: epTitle, startSecs: ep.resumeSecs || 0, nextEp: buildNext(ei) });
            };
          }
          var dlBtns = el('detailPanel').querySelectorAll('[data-ep-dl]');
          for (var c = 0; c < dlBtns.length; c++) {
            dlBtns[c].onclick = async function () {
              var epId = Number(this.getAttribute('data-ep-dl'));
              this.disabled = true;
              try {
                await window.TV2026Api.post('/api/download', { kind: 'series', id: epId, seriesId: id });
                queued[epId] = true;
                this.classList.add('done');
                this.textContent = '✓ En file';
                toast('Épisode ajouté sur le PC');
              } catch (e) { toast(e.message); this.disabled = false; }
            };
          }
        }
      };
      draw();
    } catch (e) {
      if (seq !== S.detailSeq || !S.detailOpen) return;
      openDetail('<div class="empty-msg">' + esc(e.message) + '</div>');
    }
  }

  /* --- Samsung TV remote keyboard events --- */
  var navButtons = el('sideNav').querySelectorAll('.nav-btn');
  for (var n = 0; n < navButtons.length; n++) {
    navButtons[n].onclick = function () {
      S.selectedCat = '';
      void loadSection(this.getAttribute('data-sec'), true);
    };
  }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    var activeTag = document.activeElement ? document.activeElement.tagName : '';

    if (window.TV2026Player.isActive()) {
      var osdWasVisible = window.TV2026Player.isOsdVisible();
      window.TV2026Player.showOsd();
      if (k === 10009 || k === 27 || k === 413) { // Return / Escape / MediaStop
        e.preventDefault();
        window.TV2026Player.stop();
        return;
      }
      if (k === 415 || k === 19 || k === 10252) { // MediaPlay / MediaPause / MediaPlayPause
        e.preventDefault();
        window.TV2026Player.togglePause();
        return;
      }
      if (k === 412) { e.preventDefault(); window.TV2026Player.seekDelta(-30); return; } // Rewind
      if (k === 417) { e.preventDefault(); window.TV2026Player.seekDelta(30); return; } // FastForward
      if (k === 403) { e.preventDefault(); window.TV2026Player.cycleAudio(); return; } // Red
      if (k === 404) { e.preventDefault(); window.TV2026Player.cycleSubtitle(); return; } // Green
      // When OSD was hidden, OK toggles pause (never accidentally clicks Stop!) and arrows just reveal OSD
      if (!osdWasVisible && (k === 13 || k === 37 || k === 38 || k === 39 || k === 40)) {
        e.preventDefault();
        if (k === 13) window.TV2026Player.togglePause();
        return;
      }
    }

    // Back / Return key
    if (k === 10009 || k === 27) {
      e.preventDefault();
      if (S.detailOpen) { closeDetail(); return; }
      if (!el('pairScreen').classList.contains('hidden') && (window.TV2026Api.loadConfig() || window.TV2026Api.hasDirectConfig())) {
        showAppShell(S.section === 'settings' ? (window.TV2026Api.isDirectMode() ? 'movies' : 'library') : S.section);
        return;
      }
      try {
        if (typeof window.tizen !== 'undefined' && window.tizen.application) {
          window.tizen.application.getCurrentApplication().exit();
        }
      } catch (_e) {}
      return;
    }

    // D-pad arrows (allow native cursor movement inside focused text inputs only for left/right)
    if (k === 37) { if (activeTag !== 'INPUT') { e.preventDefault(); moveFocus('left'); } return; }
    if (k === 39) { if (activeTag !== 'INPUT') { e.preventDefault(); moveFocus('right'); } return; }
    if (k === 38) { e.preventDefault(); moveFocus('up'); return; }
    if (k === 40) { e.preventDefault(); moveFocus('down'); return; }
    if (k === 13 && activeTag !== 'INPUT' && document.activeElement && document.activeElement.click) {
      e.preventDefault();
      document.activeElement.click();
    }
  });

  /* --- Phone remote control bridge (instant long-poll in PC mode) --- */
  var remotePollGen = 0;
  var remotePushTimer = null;

  function canPollPc() {
    return !document.hidden && !window.TV2026Api.isDirectMode() && Boolean(window.TV2026Api.loadConfig());
  }

  function handleRemoteCommand(cmd) {
    if (!cmd || typeof cmd !== 'object') return;
    if (cmd.type === 'play' && cmd.payload) {
      if (S.detailOpen) closeDetail();
      if (!el('pairScreen').classList.contains('hidden')) {
        el('pairScreen').classList.add('hidden');
        el('appShell').classList.remove('hidden');
      }
      toast('📱 Lancé depuis le téléphone');
      void window.TV2026Player.play(cmd.payload, {
        title: cmd.title || 'Lecture',
        fromStart: Boolean(cmd.fromStart)
      });
      return;
    }
    if (cmd.type === 'player') {
      var act = cmd.action;
      if (act === 'toggle') window.TV2026Player.togglePause();
      else if (act === 'pause') window.TV2026Player.pause();
      else if (act === 'resume') window.TV2026Player.resume();
      else if (act === 'stop') window.TV2026Player.stop();
      else if (act === 'seek') window.TV2026Player.seekTo(Number(cmd.value || 0));
      else if (act === 'seekDelta') window.TV2026Player.seekDelta(Number(cmd.value || 0));
      else if (act === 'cycleAudio') window.TV2026Player.cycleAudio();
      else if (act === 'cycleSubtitle') window.TV2026Player.cycleSubtitle();
      else if (act === 'next') window.TV2026Player.playNextEpisode();
      return;
    }
    if (cmd.type === 'nav') {
      var nav = cmd.action;
      if (window.TV2026Player.isActive()) {
        window.TV2026Player.showOsd();
        if (nav === 'back' || nav === 'home') window.TV2026Player.stop();
        else if (nav === 'ok') window.TV2026Player.togglePause();
        else if (nav === 'left') window.TV2026Player.seekDelta(-10);
        else if (nav === 'right') window.TV2026Player.seekDelta(30);
        else if (nav === 'up') window.TV2026Player.cycleAudio();
        else if (nav === 'down') window.TV2026Player.cycleSubtitle();
        return;
      }
      if (nav === 'up' || nav === 'down' || nav === 'left' || nav === 'right') {
        moveFocus(nav);
      } else if (nav === 'ok') {
        if (document.activeElement && document.activeElement.click) document.activeElement.click();
      } else if (nav === 'back') {
        if (S.detailOpen) closeDetail();
      } else if (nav === 'home') {
        if (S.detailOpen) closeDetail();
        void loadSection(window.TV2026Api.isDirectMode() ? 'movies' : 'library', true);
      }
      return;
    }
    if (cmd.type === 'search' && typeof cmd.query === 'string' && cmd.query.trim()) {
      if (window.TV2026Player.isActive()) window.TV2026Player.stop();
      if (S.detailOpen) closeDetail();
      S.searchQuery = cmd.query.trim();
      void loadSection('search', true);
      toast('📱 Recherche : ' + S.searchQuery);
    }
  }

  function pushRemoteStateNow() {
    if (!canPollPc()) return;
    if (remotePushTimer) return;
    remotePushTimer = setTimeout(function () {
      remotePushTimer = null;
      if (!canPollPc()) return;
      window.TV2026Api.post('/api/tizen/poll', {
        player: window.TV2026Player.getState(),
        waitMs: 0
      }, 4000).catch(function () {});
    }, 150);
  }

  function notifyRemoteOffline() {
    remotePollGen++;
    clearTimeout(remotePushTimer);
    remotePushTimer = null;
    if (!window.TV2026Api.isDirectMode() && window.TV2026Api.loadConfig()) {
      window.TV2026Api.post('/api/tizen/poll', { offline: true, waitMs: 0 }, 2500).catch(function () {});
    }
  }

  function startRemotePollLoop() {
    if (!canPollPc()) return;
    var gen = ++remotePollGen;
    (async function loop() {
      while (gen === remotePollGen && canPollPc()) {
        try {
          var waitMs = window.TV2026Player.isActive() ? 2000 : 10000;
          var res = await window.TV2026Api.post('/api/tizen/poll', {
            player: window.TV2026Player.getState(),
            waitMs: waitMs
          }, 18000);
          if (gen !== remotePollGen) break;
          if (res && Array.isArray(res.commands)) {
            for (var i = 0; i < res.commands.length; i++) {
              handleRemoteCommand(res.commands[i]);
            }
          }
        } catch (err) {
          if (gen !== remotePollGen) break;
          if (err && err.code === 401) break;
          await new Promise(function (resolve) { setTimeout(resolve, 4000); });
        }
      }
    })();
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      notifyRemoteOffline();
    } else if (canPollPc()) {
      startRemotePollLoop();
    }
  });

  window.TV2026Player.configure({
    onToast: toast,
    onStateChange: pushRemoteStateNow,
    onClose: function () {
      if (S.detailOpen) {
        var first = el('detailPanel').querySelector('.focusable');
        if (first) first.focus();
      } else if (S.lastGridFocus && document.body.contains(S.lastGridFocus)) {
        S.lastGridFocus.focus();
      }
    }
  });

  // Delegated broken-image hiding (avoids inline onerror handlers)
  document.addEventListener('error', function (e) {
    var tgt = e.target;
    if (tgt && tgt.tagName === 'IMG' && tgt.getAttribute('data-hide-err') === '1') {
      tgt.style.display = 'none';
    }
  }, true);

  if (window.TV2026Xtream && window.TV2026Api && window.TV2026Player) {
    window.__TV2026_APP_BOOTED__ = true;
    try {
      localStorage.removeItem('tv2026_tizen_ota_booting');
      if (window.__TV2026_OTA_HASH__) localStorage.removeItem('tv2026_tizen_ota_failed_v1');
    } catch (_e) {}
  }

  registerSamsungKeys();
  (async function boot() {
    var best = await window.TV2026Api.detectBestMode();
    if (best.mode === 'pair') {
      showPairScreen(best.reason || '', 'pc');
      return;
    }
    if (best.mode === 'direct') {
      showAppShell('movies');
      if (best.fallbackFromPc) {
        toast(best.pcAuthExpired
          ? 'Session PC expirée — mode autonome activé.'
          : 'PC éteint — bascule automatique en mode autonome IPTV.');
      }
      return;
    }
    showAppShell('library');
    if (window.__TV2026_OTA_UPDATED__) {
      toast('Interface TV mise à jour automatiquement depuis le PC !');
    }
  })();
})();
