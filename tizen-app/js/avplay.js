/* Native Samsung Tizen webapis.avplay player with automatic DTS -> HLS audio fallback.
 * Strict ES2017 syntax for Samsung 2020 Tizen 5.5 (Chromium 69).
 */
(function () {
  var state = {
    active: false,
    playSeq: 0,
    usingAvplay: false,
    usingHls: false,
    hlsSessionId: null,
    hlsStartSecs: 0,
    payload: null,
    title: '',
    live: false,
    local: false,
    directXtream: false,
    lastPlayUrl: null,
    fallbackStreamUrl: null,
    ready: false,
    hasPlayed: false,
    playTicks: 0,
    needsReconnectOnResume: false,
    directRetryCount: 0,
    smoothSince: 0,
    retryTimer: null,
    paused: false,
    positionSecs: 0,
    durationSecs: 0,
    audioTracks: [],
    selectedAudioIdx: 0,
    userAudioIdx: -1,
    subtitleTracks: [],
    selectedSubIdx: -1,
    userSubIdx: -1,
    nextEp: null,
    triedHlsFallback: false,
    osdTimer: null,
    lastProgressSentAt: 0,
    onClose: null,
    onToast: null,
    onStateChange: null
  };

  function notifyStateChange() {
    if (state.onStateChange) {
      try { state.onStateChange(); } catch (_e) {}
    }
  }

  function el(id) { return document.getElementById(id); }
  function hasAvplay() {
    return typeof window.webapis !== 'undefined' && window.webapis && window.webapis.avplay;
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var mm = (m < 10 ? '0' : '') + m;
    var ss = (s < 10 ? '0' : '') + s;
    return h > 0 ? ((h < 10 ? '0' : '') + h + ':' + mm + ':' + ss) : (mm + ':' + ss);
  }

  function stripMarkup(input) {
    var src = String(input || '');
    var out = '';
    var inTag = false;
    for (var i = 0; i < src.length; i++) {
      var ch = src.charAt(i);
      if (ch === '<') { inTag = true; continue; }
      if (ch === '>') { inTag = false; continue; }
      if (!inTag) out += ch;
    }
    return out.trim();
  }

  function showSpinner(text) {
    el('playerSpinnerTxt').textContent = text || 'Chargement…';
    el('playerSpinner').classList.remove('hidden');
  }
  function hideSpinner() {
    el('playerSpinner').classList.add('hidden');
  }

  function showOsd(delayMs) {
    el('playerOsd').classList.remove('osd-hidden');
    clearTimeout(state.osdTimer);
    state.osdTimer = null;
    if (!state.paused) {
      var ms = typeof delayMs === 'number' && delayMs > 0 ? delayMs : 4500;
      state.osdTimer = setTimeout(function () {
        state.osdTimer = null;
        if (state.active && !state.paused) {
          el('playerOsd').classList.add('osd-hidden');
        }
      }, ms);
    }
  }

  function ensureOsdAutoHide() {
    if (state.active && state.ready && !state.paused && !state.osdTimer && !el('playerOsd').classList.contains('osd-hidden')) {
      showOsd(3000);
    }
  }

  function isCodecOrFormatError(errType) {
    var s = String(errType || '').toUpperCase();
    return s.indexOf('NOT_SUPPORTED') !== -1 ||
      s.indexOf('INVALID_CODEC') !== -1 ||
      s.indexOf('CODEC') !== -1 ||
      s.indexOf('FORMAT') !== -1;
  }

  function currentAudioOrder() {
    var tr = state.audioTracks[state.selectedAudioIdx];
    return tr ? tr.index : undefined;
  }

  function updateProgressUi() {
    var row = el('osdProgressRow');
    if (state.live || !state.durationSecs || state.durationSecs <= 0) {
      row.classList.add('hidden');
      return;
    }
    row.classList.remove('hidden');
    el('osdPos').textContent = fmtTime(state.positionSecs);
    el('osdDur').textContent = fmtTime(state.durationSecs);
    var pct = Math.max(0, Math.min(100, (state.positionSecs / state.durationSecs) * 100));
    el('osdBarFill').style.width = pct.toFixed(1) + '%';
  }

  function syncProgress(force) {
    if (!state.active || !state.hasPlayed || state.live || !state.payload || state.payload.type === 'live') return;
    var now = Date.now();
    if (!force && now - state.lastProgressSentAt < 15000) return;
    if (state.positionSecs < 5) return;
    state.lastProgressSentAt = now;
    window.TV2026Api.post('/api/progress', {
      type: state.payload.type,
      id: state.payload.id,
      seriesId: state.payload.seriesId,
      title: state.title,
      positionSecs: Math.floor(state.positionSecs),
      durationSecs: state.durationSecs > 0 ? Math.floor(state.durationSecs) : null
    }, 6000).catch(function () {});
  }

  function stopHardwareEngines() {
    clearTimeout(state.osdTimer);
    state.osdTimer = null;
    clearTimeout(state.retryTimer);
    state.retryTimer = null;
    el('subBox').textContent = '';
    el('subBox').classList.add('hidden');
    if (hasAvplay()) {
      try {
        var avState = window.webapis.avplay.getState();
        if (avState !== 'NONE' && avState !== 'IDLE') {
          window.webapis.avplay.stop();
        }
        window.webapis.avplay.close();
      } catch (_e) {
        // ignore close errors
      }
    }
    var fv = el('fallbackVideo');
    if (fv) {
      try { fv.pause(); } catch (_e2) {}
      fv.removeAttribute('src');
      try { fv.load(); } catch (_e3) {}
      fv.classList.add('hidden');
    }
  }

  function stopRemoteHlsSession() {
    var sid = state.hlsSessionId;
    state.hlsSessionId = null;
    if (sid) {
      window.TV2026Api.post('/api/hls/stop', { sessionId: sid }, 5000).catch(function () {});
    }
  }

  function refreshAvplayTracks() {
    state.audioTracks = [];
    state.subtitleTracks = [];
    state.selectedAudioIdx = 0;
    state.selectedSubIdx = -1;
    if (!hasAvplay()) return;
    try {
      var tracks = window.webapis.avplay.getTotalTrackInfo() || [];
      for (var i = 0; i < tracks.length; i++) {
        var t = tracks[i];
        var extra = {};
        try { extra = JSON.parse(t.extra_info || '{}'); } catch (_e) {}
        if (t.type === 'AUDIO') {
          state.audioTracks.push({
            index: t.index,
            lang: extra.language || extra.track_lang || ('Piste ' + (state.audioTracks.length + 1))
          });
        } else if (t.type === 'TEXT') {
          state.subtitleTracks.push({
            index: t.index,
            lang: extra.track_lang || extra.language || ('ST ' + (state.subtitleTracks.length + 1))
          });
        }
      }
    } catch (_e3) {
      // ignore
    }
  }

  function applyPreferredAudioAndSubs() {
    if (!hasAvplay() || state.usingHls) return;
    // Samsung AVPlay requires PLAYING or PAUSED state for setSelectTrack
    if (state.userAudioIdx >= 0 && state.userAudioIdx < state.audioTracks.length) {
      state.selectedAudioIdx = state.userAudioIdx;
      try { window.webapis.avplay.setSelectTrack('AUDIO', state.audioTracks[state.userAudioIdx].index); } catch (_e0) {}
    } else if (state.audioTracks.length > 1) {
      for (var j = 0; j < state.audioTracks.length; j++) {
        var l = String(state.audioTracks[j].lang || '').toLowerCase();
        if (l === 'fre' || l === 'fra' || l === 'fr' || l.indexOf('french') !== -1) {
          state.selectedAudioIdx = j;
          try { window.webapis.avplay.setSelectTrack('AUDIO', state.audioTracks[j].index); } catch (_e) {}
          break;
        }
      }
    }
    if (state.userSubIdx >= 0 && state.userSubIdx < state.subtitleTracks.length) {
      state.selectedSubIdx = state.userSubIdx;
      try { window.webapis.avplay.setSelectTrack('TEXT', state.subtitleTracks[state.userSubIdx].index); } catch (_e2) {}
    }
  }

  function parseSafeMediaUrl(url) {
    if (typeof url !== 'string') return null;
    try {
      var u = new URL(url.trim());
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.href;
    } catch (_e) {
      return null;
    }
  }

  function openInAvplay(url, resumeMs, seq) {
    var safeUrl = parseSafeMediaUrl(url);
    if (!safeUrl) {
      hideSpinner();
      if (state.onToast) state.onToast('URL média invalide.');
      stop();
      return;
    }
    state.usingAvplay = true;
    el('fallbackVideo').classList.add('hidden');
    el('av-player').classList.remove('hidden');

    var av = window.webapis.avplay;
    try {
      av.open(safeUrl);
      av.setDisplayRect(0, 0, 1920, 1080);
      av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
    } catch (_openErr) {
      if (!state.usingHls && state.hasPlayed && state.directRetryCount < 5) {
        retryDirectPlayback(seq, false);
        return;
      }
      if (!state.directXtream && !state.usingHls && !state.triedHlsFallback) {
        state.triedHlsFallback = true;
        void startHlsPlayback(state.positionSecs || 0, currentAudioOrder());
        return;
      }
      hideSpinner();
      if (state.onToast) state.onToast('Impossible d’initialiser le lecteur TV.');
      stop();
      return;
    }

    av.setListener({
      onbufferingstart: function () { if (seq === state.playSeq) showSpinner('Mise en mémoire tampon…'); },
      onbufferingprogress: function (pct) { if (seq === state.playSeq) showSpinner('Chargement… ' + pct + '%'); },
      onbufferingcomplete: function () { if (seq === state.playSeq) hideSpinner(); },
      oncurrentplaytime: function (ms) {
        if (!state.active || seq !== state.playSeq) return;
        state.playTicks++;
        if (state.playTicks >= 2 || (ms || 0) >= 1500) {
          state.hasPlayed = true;
        }
        if (!state.smoothSince) state.smoothSince = Date.now();
        else if (state.directRetryCount > 0 && Date.now() - state.smoothSince > 30000) {
          state.directRetryCount = 0;
        }
        var relSecs = Math.floor((ms || 0) / 1000);
        state.positionSecs = state.usingHls ? (state.hlsStartSecs + relSecs) : relSecs;
        updateProgressUi();
        ensureOsdAutoHide();
        syncProgress(false);
      },
      onsubtitlechange: function (_dur, text) {
        if (!state.active || seq !== state.playSeq) return;
        var box = el('subBox');
        var clean = stripMarkup(text);
        if (clean && state.selectedSubIdx >= 0) {
          box.textContent = clean;
          box.classList.remove('hidden');
        } else {
          box.textContent = '';
          box.classList.add('hidden');
        }
      },
      onstreamcompleted: function () {
        if (!state.active || seq !== state.playSeq) return;
        syncProgress(true);
        if (state.nextEp) {
          playNextEpisode();
        } else {
          stop();
        }
      },
      onerror: function (errType) {
        if (!state.active || seq !== state.playSeq) return;
        var codecErr = isCodecOrFormatError(errType);

        // If connection dropped while user had PAUSED the movie, NEVER auto-resume playback
        // in an empty living room — park cleanly and reconnect when user presses Resume!
        if (state.paused && !codecErr) {
          stopHardwareEngines();
          hideSpinner();
          state.ready = false;
          state.needsReconnectOnResume = true;
          showOsd();
          return;
        }

        // Codec/format unsupported (e.g. remote MKV with DTS audio): jump straight to PC HLS
        // audio/video remux without wasting 5 Direct Play retries.
        if (codecErr && !state.directXtream && !state.usingHls && !state.triedHlsFallback) {
          state.triedHlsFallback = true;
          if (state.onToast) state.onToast('Bascule automatique en conversion audio/vidéo PC…');
          void startHlsPlayback(state.positionSecs || 0, currentAudioOrder());
          return;
        }

        // Mid-playback network/CDN hiccup after video already played cleanly:
        // Samsung TV hardware already proved it decodes this codec — keep retrying
        // Direct Play with progressive backoff instead of dumping into CPU libx264 HLS!
        if (!state.usingHls && state.hasPlayed && !codecErr) {
          if (state.directRetryCount < 5) {
            retryDirectPlayback(seq, false);
            return;
          }
          hideSpinner();
          if (state.onToast) state.onToast('Connexion IPTV interrompue (' + errType + ') — réessayez la lecture.');
          stop();
          return;
        }
        if (state.directXtream) {
          if (state.fallbackStreamUrl) {
            var fb = state.fallbackStreamUrl;
            state.fallbackStreamUrl = null;
            stopHardwareEngines();
            openInAvplay(fb, 0, seq);
            return;
          }
          hideSpinner();
          if (state.onToast) {
            state.onToast('Flux ou codec non supporté en mode autonome (ex. DTS). Allumez le PC pour la conversion auto.');
          }
          stop();
          return;
        }
        // Automatic fallback to PC HLS audio/video remux when initial open/decode fails
        if (!state.usingHls && !state.triedHlsFallback) {
          state.triedHlsFallback = true;
          if (state.onToast) state.onToast('Bascule automatique en conversion audio/vidéo PC…');
          void startHlsPlayback(state.positionSecs || 0, currentAudioOrder());
          return;
        }
        if (state.usingHls && state.hasPlayed && state.directRetryCount < 2) {
          state.directRetryCount++;
          state.smoothSince = 0;
          showSpinner('Reconnexion du flux…');
          void startHlsPlayback(state.positionSecs || 0, currentAudioOrder());
          return;
        }
        hideSpinner();
        if (state.onToast) state.onToast('Erreur lecteur TV (' + errType + ')');
        stop();
      }
    });

    av.prepareAsync(
      function () {
        if (!state.active || seq !== state.playSeq) return;
        hideSpinner();
        if (!state.usingHls) {
          var durMs = av.getDuration();
          if (durMs > 0) state.durationSecs = Math.floor(durMs / 1000);
          // Only probe container tracks in Direct Play; HLS keeps the full ffprobe track list
          refreshAvplayTracks();
        }
        var startPlayback = function () {
          if (!state.active || seq !== state.playSeq) return;
          state.ready = true;
          state.needsReconnectOnResume = false;
          state.paused = false;
          el('osdToggle').textContent = '⏸ Pause';
          try { av.play(); } catch (_e) {}
          applyPreferredAudioAndSubs();
          showOsd();
          notifyStateChange();
        };
        if (!state.usingHls && resumeMs > 10000) {
          try {
            av.seekTo(resumeMs, startPlayback, startPlayback);
            return;
          } catch (_e2) {}
        }
        startPlayback();
      },
      function () {
        if (!state.active || seq !== state.playSeq) return;
        // During a mid-playback reconnect retry, a transient 502 from prepareAsync MUST
        // continue the 5-attempt Direct Play backoff instead of dropping into CPU libx264 HLS!
        if (!state.usingHls && state.hasPlayed && state.directRetryCount < 5) {
          retryDirectPlayback(seq, false);
          return;
        }
        if (state.usingHls && state.hasPlayed && state.directRetryCount < 2) {
          state.directRetryCount++;
          state.smoothSince = 0;
          showSpinner('Reconnexion du flux…');
          void startHlsPlayback(state.positionSecs || 0, currentAudioOrder());
          return;
        }
        if (state.directXtream) {
          if (state.fallbackStreamUrl) {
            var fb = state.fallbackStreamUrl;
            state.fallbackStreamUrl = null;
            stopHardwareEngines();
            openInAvplay(fb, 0, seq);
            return;
          }
          hideSpinner();
          if (state.onToast) {
            state.onToast('Impossible d’ouvrir le flux en mode autonome (allumez le PC pour les formats DTS/MKV).');
          }
          stop();
          return;
        }
        if (!state.usingHls && !state.triedHlsFallback) {
          state.triedHlsFallback = true;
          void startHlsPlayback(state.positionSecs || 0, currentAudioOrder());
          return;
        }
        hideSpinner();
        if (state.onToast) state.onToast('Impossible d’ouvrir la vidéo sur la TV.');
        stop();
      }
    );
  }

  function openInFallbackVideo(url, resumeSecs) {
    var safeUrl = parseSafeMediaUrl(url);
    if (!safeUrl) {
      hideSpinner();
      if (state.onToast) state.onToast('URL média invalide.');
      stop();
      return;
    }
    state.usingAvplay = false;
    el('av-player').classList.add('hidden');
    var fv = el('fallbackVideo');
    fv.classList.remove('hidden');
    fv.src = safeUrl;
    fv.onloadedmetadata = function () {
      hideSpinner();
      if (!state.usingHls && fv.duration && isFinite(fv.duration)) {
        state.durationSecs = Math.floor(fv.duration);
      }
      if (!state.usingHls && resumeSecs > 10) {
        try { fv.currentTime = resumeSecs; } catch (_e) {}
      }
      updateProgressUi();
    };
    fv.ontimeupdate = function () {
      state.hasPlayed = true;
      var rel = Math.floor(fv.currentTime || 0);
      state.positionSecs = state.usingHls ? (state.hlsStartSecs + rel) : rel;
      updateProgressUi();
      ensureOsdAutoHide();
      syncProgress(false);
    };
    fv.onended = function () {
      syncProgress(true);
      if (state.nextEp) playNextEpisode();
      else stop();
    };
    fv.onerror = function () {
      hideSpinner();
      if (state.onToast) state.onToast('Aperçu navigateur : utilisez la TV Samsung pour les MKV natifs.');
    };
    state.ready = true;
    state.needsReconnectOnResume = false;
    state.paused = false;
    el('osdToggle').textContent = '⏸ Pause';
    fv.play().catch(function () { hideSpinner(); });
    showOsd();
    notifyStateChange();
  }

  async function startHlsPlayback(startSecs, audioOrder) {
    var seq = ++state.playSeq;
    stopHardwareEngines();
    stopRemoteHlsSession();
    state.usingHls = true;
    state.hlsStartSecs = Math.max(0, Math.floor(startSecs || 0));
    showSpinner('Préparation audio/vidéo sur le PC…');
    el('osdMode').textContent = state.local ? '4K Direct + Audio PC (AC3/AAC)' : 'Streaming via le PC';

    try {
      var reqBody = Object.assign({}, state.payload, {
        client: 'tizen',
        startSecs: state.hlsStartSecs
      });
      if (typeof audioOrder === 'number' && audioOrder >= 0) reqBody.audioOrder = audioOrder;
      var r = await window.TV2026Api.post('/api/hls/start', reqBody, 25000);
      if (!state.active || seq !== state.playSeq) {
        if (r.sessionId) window.TV2026Api.post('/api/hls/stop', { sessionId: r.sessionId }).catch(function () {});
        return;
      }
      state.hlsSessionId = r.sessionId;
      if (r.durationSecs > 0) state.durationSecs = r.durationSecs;
      if (Array.isArray(r.audioTracks) && r.audioTracks.length > 0) {
        state.audioTracks = r.audioTracks.map(function (t) {
          return { index: t.audioOrder, lang: (t.language || t.title || ('Piste ' + (t.audioOrder + 1))) };
        });
        state.selectedAudioIdx = 0;
        for (var k = 0; k < state.audioTracks.length; k++) {
          if (state.audioTracks[k].index === r.selectedAudio) {
            state.selectedAudioIdx = k;
            break;
          }
        }
      }
      if (hasAvplay()) openInAvplay(r.playlistUrl, 0, seq);
      else openInFallbackVideo(r.playlistUrl, 0);
    } catch (e) {
      if (seq !== state.playSeq) return;
      hideSpinner();
      if (state.onToast) state.onToast(e.message || 'Erreur lecture HLS.');
      stop();
    }
  }

  function retryDirectPlayback(seq, immediate) {
    state.directRetryCount++;
    state.smoothSince = 0;
    state.ready = false;
    var resumeMs = state.live ? 0 : Math.max(0, Math.floor(state.positionSecs || 0)) * 1000;
    var delays = [1500, 2500, 4000, 6000, 8000];
    var delayMs = immediate ? 50 : delays[Math.min(state.directRetryCount - 1, delays.length - 1)];
    stopHardwareEngines();
    showSpinner(immediate ? 'Reprise de la lecture…' : ('Micro-coupure réseau — reprise (' + state.directRetryCount + '/5)…'));
    if (!immediate && state.directRetryCount === 1 && state.onToast) {
      state.onToast('Micro-coupure du flux IPTV — reprise automatique…');
    }
    state.retryTimer = setTimeout(function () {
      state.retryTimer = null;
      if (!state.active || seq !== state.playSeq) return;
      if (state.directXtream && state.lastPlayUrl) {
        openInAvplay(state.lastPlayUrl, resumeMs, seq);
        return;
      }
      window.TV2026Api.post('/api/media-link', Object.assign({}, state.payload, { client: 'tizen' }))
        .then(function (link) {
          if (!state.active || seq !== state.playSeq) return;
          state.lastPlayUrl = link.streamUrl;
          openInAvplay(link.streamUrl, resumeMs, seq);
        })
        .catch(function () {
          if (!state.active || seq !== state.playSeq) return;
          if (state.directRetryCount < 5) {
            retryDirectPlayback(seq, false);
          } else {
            hideSpinner();
            if (state.onToast) state.onToast('Connexion perdue avec le serveur.');
            stop();
          }
        });
    }, delayMs);
  }

  async function play(payload, opts) {
    var options = opts || {};
    var seq = ++state.playSeq;
    stopHardwareEngines();
    stopRemoteHlsSession();

    state.active = true;
    state.usingHls = false;
    state.triedHlsFallback = false;
    state.payload = payload;
    state.title = options.title || 'Lecture';
    state.live = payload.type === 'live';
    state.local = false;
    state.directXtream = false;
    state.lastPlayUrl = null;
    state.fallbackStreamUrl = null;
    state.ready = false;
    state.hasPlayed = false;
    state.playTicks = 0;
    state.needsReconnectOnResume = false;
    state.directRetryCount = 0;
    state.smoothSince = 0;
    state.paused = false;
    state.positionSecs = 0;
    state.durationSecs = 0;
    state.userAudioIdx = -1;
    state.userSubIdx = -1;
    state.nextEp = options.nextEp || null;
    state.lastProgressSentAt = 0;

    document.body.classList.add('player-active');
    el('playerOverlay').classList.remove('hidden');
    el('osdTitle').textContent = state.title;
    el('osdMode').textContent = 'Direct Play';
    el('osdNextEp').classList.toggle('hidden', !state.nextEp);
    showSpinner('Ouverture de la vidéo…');
    // Keep OSD visible without flashing during initial prepareAsync; auto-hide starts in startPlayback()
    el('playerOsd').classList.remove('osd-hidden');
    clearTimeout(state.osdTimer);
    state.osdTimer = null;
    el('osdToggle').focus();
    notifyStateChange();

    try {
      var link = await window.TV2026Api.post('/api/media-link', Object.assign({}, payload, { client: 'tizen' }));
      if (!state.active || seq !== state.playSeq) return;
      state.title = link.title || state.title;
      state.local = Boolean(link.local);
      state.directXtream = Boolean(link.directXtream);
      state.lastPlayUrl = link.streamUrl || null;
      state.fallbackStreamUrl = link.fallbackStreamUrl || null;
      if (link.durationSecs > 0) state.durationSecs = link.durationSecs;
      var resumeSecs = options.fromStart ? 0 : (link.resumeSecs || options.startSecs || 0);
      state.positionSecs = resumeSecs;
      el('osdTitle').textContent = state.title;
      notifyStateChange();

      if (!state.directXtream && link.needsAudioTranscode) {
        if (state.onToast) state.onToast('Piste DTS détectée → conversion audio AC3/AAC sur le PC');
        await startHlsPlayback(resumeSecs);
        return;
      }

      el('osdMode').textContent = state.directXtream
        ? 'Mode autonome (Direct Xtream · PC éteint)'
        : state.local
          ? 'Direct Play (PC local · 0 % CPU)'
          : 'Streaming Direct via le PC';
      if (hasAvplay()) openInAvplay(link.streamUrl, resumeSecs * 1000, seq);
      else openInFallbackVideo(link.streamUrl, resumeSecs);
    } catch (e) {
      if (seq !== state.playSeq) return;
      hideSpinner();
      if (state.onToast) state.onToast(e.message || 'Impossible de lancer la vidéo.');
      stop();
    }
  }

  function pause() {
    if (!state.active || state.paused) return;
    togglePause();
  }

  function resume() {
    if (!state.active || !state.paused) return;
    togglePause();
  }

  function reconnectFromPause() {
    state.needsReconnectOnResume = false;
    state.paused = false;
    state.directRetryCount = 0;
    el('osdToggle').textContent = '⏸ Pause';
    showOsd(2500);
    notifyStateChange();
    if (state.usingHls) {
      void startHlsPlayback(state.positionSecs || 0, currentAudioOrder());
    } else {
      retryDirectPlayback(state.playSeq, true);
    }
  }

  function togglePause() {
    if (!state.active || state.retryTimer) return;
    if (!state.ready && !state.needsReconnectOnResume) return;
    if (state.paused && state.needsReconnectOnResume) {
      reconnectFromPause();
      return;
    }
    if (state.usingAvplay && hasAvplay()) {
      try {
        if (state.paused) {
          var avState = window.webapis.avplay.getState();
          if (avState === 'NONE' || avState === 'IDLE') {
            reconnectFromPause();
            return;
          }
          window.webapis.avplay.play();
          state.paused = false;
        } else {
          window.webapis.avplay.pause();
          state.paused = true;
          syncProgress(true);
        }
      } catch (_e) {
        if (state.paused) {
          reconnectFromPause();
          return;
        }
      }
    } else {
      var fv = el('fallbackVideo');
      if (fv.paused) { fv.play().catch(function () {}); state.paused = false; }
      else { fv.pause(); state.paused = true; syncProgress(true); }
    }
    el('osdToggle').textContent = state.paused ? '▶ Reprendre' : '⏸ Pause';
    // Schedule auto-hide AFTER state.paused is updated so resuming clears the OSD bars
    showOsd(state.paused ? undefined : 2500);
    notifyStateChange();
  }

  function seekTo(targetSecs) {
    if (!state.active || state.live) return;
    showOsd();
    var target = Math.max(0, Math.floor(targetSecs || 0));
    if (state.durationSecs > 2) target = Math.min(state.durationSecs - 2, target);

    if (state.usingHls) {
      var curTrack = state.audioTracks[state.selectedAudioIdx];
      void startHlsPlayback(target, curTrack ? curTrack.index : undefined);
      return;
    }
    if (state.usingAvplay && hasAvplay()) {
      try {
        window.webapis.avplay.seekTo(target * 1000, function () {}, function () {});
        state.positionSecs = target;
        updateProgressUi();
        notifyStateChange();
      } catch (_e) {}
    } else {
      var fv = el('fallbackVideo');
      try { fv.currentTime = target; } catch (_e2) {}
      state.positionSecs = target;
      updateProgressUi();
      notifyStateChange();
    }
  }

  function seekDelta(deltaSecs) {
    if (!state.active || state.live) return;
    seekTo(state.positionSecs + deltaSecs);
  }

  function cycleAudio() {
    if (!state.active || state.audioTracks.length <= 1) {
      if (state.onToast) state.onToast('Une seule piste audio disponible');
      return;
    }
    state.selectedAudioIdx = (state.selectedAudioIdx + 1) % state.audioTracks.length;
    state.userAudioIdx = state.selectedAudioIdx;
    var track = state.audioTracks[state.selectedAudioIdx];
    if (state.usingHls) {
      if (state.onToast) state.onToast('Audio : ' + track.lang);
      void startHlsPlayback(state.positionSecs, track.index);
      return;
    }
    if (state.usingAvplay && hasAvplay()) {
      try {
        window.webapis.avplay.setSelectTrack('AUDIO', track.index);
        if (state.onToast) state.onToast('Audio : ' + track.lang);
        notifyStateChange();
      } catch (_e) {}
    }
  }

  function cycleSubtitle() {
    if (!state.active || state.subtitleTracks.length === 0) {
      if (state.onToast) state.onToast('Aucun sous-titre interne disponible');
      return;
    }
    state.selectedSubIdx++;
    if (state.selectedSubIdx >= state.subtitleTracks.length) {
      state.selectedSubIdx = -1;
      state.userSubIdx = -1;
      el('subBox').textContent = '';
      el('subBox').classList.add('hidden');
      if (state.onToast) state.onToast('Sous-titres : désactivés');
      notifyStateChange();
      return;
    }
    state.userSubIdx = state.selectedSubIdx;
    var sub = state.subtitleTracks[state.selectedSubIdx];
    if (state.usingAvplay && hasAvplay()) {
      try {
        window.webapis.avplay.setSelectTrack('TEXT', sub.index);
        if (state.onToast) state.onToast('Sous-titres : ' + sub.lang);
        notifyStateChange();
      } catch (_e) {}
    }
  }

  function playNextEpisode() {
    if (!state.nextEp) return;
    var nxt = state.nextEp;
    void play(nxt.payload, { title: nxt.title, startSecs: nxt.startSecs || 0, nextEp: nxt.nextEp || null });
  }

  function stop() {
    if (!state.active) return;
    state.playSeq++;
    syncProgress(true);
    state.active = false;
    state.ready = false;
    state.needsReconnectOnResume = false;
    stopHardwareEngines();
    stopRemoteHlsSession();
    hideSpinner();
    document.body.classList.remove('player-active');
    el('playerOverlay').classList.add('hidden');
    notifyStateChange();
    if (state.onClose) state.onClose();
  }

  // Release TV hardware decoder and PC HLS/provider lock immediately when user leaves app (Home / HDMI switch / standby)
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state.active) {
      stop();
    }
  });
  window.addEventListener('pagehide', function () {
    if (state.active) stop();
  });
  window.addEventListener('beforeunload', function () {
    if (state.active) stop();
  });

  el('osdToggle').onclick = togglePause;
  el('osdBack10').onclick = function () { seekDelta(-10); };
  el('osdFwd30').onclick = function () { seekDelta(30); };
  el('osdBack60').onclick = function () { seekDelta(-60); };
  el('osdFwd60').onclick = function () { seekDelta(60); };
  el('osdAudio').onclick = cycleAudio;
  el('osdSub').onclick = cycleSubtitle;
  el('osdNextEp').onclick = playNextEpisode;
  el('osdStop').onclick = stop;

  function getState() {
    var audio = state.audioTracks[state.selectedAudioIdx];
    var sub = state.selectedSubIdx >= 0 ? state.subtitleTracks[state.selectedSubIdx] : null;
    return {
      active: Boolean(state.active),
      state: !state.active ? 'idle' : (state.paused ? 'paused' : 'playing'),
      title: state.title || '',
      live: Boolean(state.live),
      local: Boolean(state.local),
      positionSecs: Math.max(0, Math.floor(state.positionSecs || 0)),
      durationSecs: Math.max(0, Math.floor(state.durationSecs || 0)),
      audioTrack: (audio && audio.lang) ? String(audio.lang) : null,
      subtitleTrack: (sub && sub.lang) ? String(sub.lang) : null
    };
  }

  window.TV2026Player = {
    isActive: function () { return state.active; },
    isOsdVisible: function () { return !el('playerOsd').classList.contains('osd-hidden'); },
    getState: getState,
    play: play,
    stop: stop,
    pause: pause,
    resume: resume,
    togglePause: togglePause,
    seekTo: seekTo,
    seekDelta: seekDelta,
    playNextEpisode: playNextEpisode,
    showOsd: showOsd,
    cycleAudio: cycleAudio,
    cycleSubtitle: cycleSubtitle,
    configure: function (cb) {
      state.onClose = cb.onClose || null;
      state.onToast = cb.onToast || null;
      state.onStateChange = cb.onStateChange || null;
    }
  };
})();
