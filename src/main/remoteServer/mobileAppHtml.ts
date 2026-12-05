/**
 * Self-contained mobile-first web app served directly by RemoteServer.
 * Zero external assets or CDNs: works completely offline on the home Wi-Fi.
 *
 * Layout validated with the user:
 *  - 3 bottom tabs: Catalogue, Télécommande, Lecteur (+ persistent mini-player).
 *  - 3 x 2 section grid (no hidden horizontal scroll):
 *      Bibliothèque | Films | Séries
 *      Direct       | Reprendre | Favoris
 *  - Power drawer (top-right button) with explicit 2-step confirmation.
 */

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  )
}

/** Shown when a browser opens `/` without a valid paired session cookie. */
export function renderUnpairedHtml(message?: string): string {
  const msg = escapeHtml(
    message ??
      'Pour piloter TV2026 depuis cet appareil, ouvrez Réglages → Application sur votre téléviseur et scannez le QR code.'
  )
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>TV2026 — Appairage requis</title>
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; min-height: 100%; background: #0b0d12; color: #f1f5f9;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    display: grid; place-items: center; padding: 24px;
    background-image:
      radial-gradient(600px 400px at 85% 0%, rgba(99,102,241,0.16), transparent 60%),
      radial-gradient(500px 400px at 0% 100%, rgba(56,189,248,0.1), transparent 60%);
  }
  .card {
    max-width: 360px; width: 100%; background: #141720;
    border: 1px solid rgba(255,255,255,0.1); border-radius: 20px;
    padding: 28px 22px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.5);
  }
  .icon { font-size: 40px; margin-bottom: 12px; }
  h1 { margin: 0 0 10px; font-size: 20px; font-weight: 700; }
  p { margin: 0; font-size: 14px; line-height: 1.5; color: #94a3b8; }
</style>
</head>
<body>
  <div class="card">
    <div class="icon">📱</div>
    <h1>Appairage QR requis</h1>
    <p>${msg}</p>
  </div>
</body>
</html>`
}

/** Full interactive mobile remote + catalogue PWA. */
export function renderMobileAppHtml(): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
<meta name="theme-color" content="#0b0d12" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<title>TV2026 — Télécommande</title>
<style>
  :root {
    --bg: #0b0d12;
    --surface: #141720;
    --surface-2: #1c202c;
    --border: rgba(255,255,255,0.09);
    --text: #f1f5f9;
    --muted: #94a3b8;
    --accent: #6366f1;
    --accent-soft: rgba(99,102,241,0.18);
    --danger: #ef4444;
    --danger-soft: rgba(239,68,68,0.16);
    --ok: #22c55e;
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body {
    margin: 0; padding: 0; height: 100%; height: 100dvh; overflow: hidden;
    background: var(--bg); color: var(--text);
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  body {
    display: flex; flex-direction: column; max-width: 520px; margin: 0 auto;
    background-image:
      radial-gradient(360px 240px at 90% 0%, rgba(99,102,241,0.14), transparent 70%),
      radial-gradient(280px 220px at 0% 100%, rgba(56,189,248,0.08), transparent 65%);
  }
  button { font-family: inherit; cursor: pointer; color: inherit; border: none; background: none; touch-action: manipulation; }
  input, select { font-family: inherit; color: inherit; }

  .header {
    display: flex; align-items: center; justify-content: space-between;
    padding: max(12px, env(safe-area-inset-top)) 16px 10px; flex-shrink: 0;
  }
  .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 18px; letter-spacing: -0.02em; }
  .dot { width: 8px; height: 8px; border-radius: 999px; background: var(--ok); box-shadow: 0 0 10px var(--ok); }
  .dot.off { background: #f59e0b; box-shadow: 0 0 10px #f59e0b; }
  .status-txt { font-size: 11.5px; font-weight: 500; color: var(--muted); }
  .icon-btn {
    width: 38px; height: 38px; border-radius: 12px;
    background: var(--surface); border: 1px solid var(--border);
    display: grid; place-items: center; font-size: 17px; transition: transform 0.1s;
  }
  .icon-btn:active { transform: scale(0.92); }
  .icon-btn.power { color: #fca5a5; background: rgba(239,68,68,0.1); border-color: rgba(239,68,68,0.28); }
  .header-actions { display: flex; align-items: center; gap: 8px; }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  .spinning { display: inline-block; animation: spin 1s linear infinite; }
  .cat-bar { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; }
  .sort-select {
    width: 126px; flex-shrink: 0; height: 36px; border-radius: 10px; padding: 0 8px;
    background: var(--surface); border: 1px solid var(--border); font-size: 12px; outline: none;
  }
  .cat-select { min-width: 0; }
  .imdb-link {
    display: inline-flex; align-items: center; gap: 4px;
    font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 999px;
    background: rgba(245,197,24,0.16); color: #f5c518; border: 1px solid rgba(245,197,24,0.4);
    text-decoration: none;
  }
  .meta-line { font-size: 12px; color: var(--muted); line-height: 1.45; margin: 6px 0 0; }
  .meta-line strong { color: #cbd5e1; }
  .ep-item { display: flex; align-items: stretch; gap: 6px; }
  .ep-item .ep-row { flex: 1; min-width: 0; }
  .ep-dl {
    width: 38px; flex-shrink: 0; border-radius: 11px;
    background: var(--surface-2); border: 1px solid var(--border);
    display: grid; place-items: center; font-size: 14px; color: #c7d2fe;
  }
  .ep-dl:active { transform: scale(0.94); }
  .ep-dl.done { color: #86efac; border-color: rgba(34,197,94,0.35); background: rgba(34,197,94,0.12); }
  .ep-vlc {
    width: 38px; flex-shrink: 0; border-radius: 11px;
    background: rgba(249,115,22,0.14); border: 1px solid rgba(249,115,22,0.4);
    display: grid; place-items: center; font-size: 14px; color: #fdba74;
  }
  .ep-vlc:active { transform: scale(0.94); }
  .ep-hls {
    width: 38px; flex-shrink: 0; border-radius: 11px;
    background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.42);
    display: grid; place-items: center; font-size: 14px; color: #6ee7b7;
  }
  .ep-hls:active { transform: scale(0.94); }
  .live-item { display: flex; align-items: stretch; gap: 5px; }
  .live-item .live-row { flex: 1; min-width: 0; width: auto; }
  .btn-vlc {
    display: block; width: 100%; padding: 11px 8px; border-radius: 12px; text-align: center;
    text-decoration: none; font-weight: 700; font-size: 13px; margin-bottom: 8px;
    background: rgba(249,115,22,0.16); border: 1px solid rgba(249,115,22,0.45); color: #fdba74;
  }
  .btn-vlc:active { transform: scale(0.98); }
  .btn-hls {
    display: block; width: 100%; padding: 11px 8px; border-radius: 12px; text-align: center;
    font-weight: 700; font-size: 13px; margin-bottom: 8px;
    background: rgba(16,185,129,0.16); border: 1px solid rgba(16,185,129,0.45); color: #6ee7b7;
  }
  .btn-hls:active { transform: scale(0.98); }
  .row-btns .btn-hls, .row-btns .btn-vlc { margin-bottom: 0; }
  .hls-video {
    width: 100%; max-height: 44dvh; border-radius: 12px; background: #000;
    display: block; margin-bottom: 10px;
  }
  .hls-note {
    margin: 0 0 10px; padding: 9px 11px; border-radius: 10px; font-size: 12px; line-height: 1.4;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--muted); text-align: center;
  }
  .hls-note.err { border-color: rgba(239,68,68,0.4); color: #fca5a5; }
  .hls-seek-wrap { margin-bottom: 10px; }
  .hls-audio-row { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; font-size: 12px; color: var(--muted); }
  .hls-audio-row select { flex: 1; }
  .vlc-url-box {
    margin: 8px 0 10px; padding: 8px 10px; border-radius: 10px;
    background: var(--surface-2); border: 1px solid var(--border);
    font-size: 11px; color: var(--muted); word-break: break-all; font-family: ui-monospace, monospace;
  }
  .ref-status {
    margin: 8px 0 10px; padding: 10px 12px; border-radius: 12px; font-size: 12.5px; line-height: 1.4;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--muted);
  }
  .ref-status.ok { border-color: rgba(34,197,94,0.35); color: #86efac; }
  .ref-status.err { border-color: rgba(239,68,68,0.35); color: #fca5a5; }

  .body { flex: 1; overflow-y: auto; padding: 4px 14px 16px; -webkit-overflow-scrolling: touch; }

  .search-wrap { position: relative; margin-bottom: 10px; }
  .search-input {
    width: 100%; height: 42px; border-radius: 12px;
    background: var(--surface); border: 1px solid var(--border);
    padding: 0 38px 0 38px; font-size: 14px; outline: none;
  }
  .search-input:focus { border-color: var(--accent); box-shadow: 0 0 0 2px rgba(99,102,241,0.22); }
  .search-ico { position: absolute; left: 12px; top: 11px; color: var(--muted); pointer-events: none; font-size: 15px; }
  .search-clear {
    position: absolute; right: 7px; top: 7px; width: 28px; height: 28px; border-radius: 8px;
    color: var(--muted); display: none; place-items: center; font-size: 14px;
  }
  .search-clear.visible { display: grid; }

  /* 3 x 2 section grid: every section visible at a glance, zero hidden horizontal scroll */
  .pills { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 10px; }
  .pill {
    font-size: 12px; font-weight: 500; text-align: center;
    padding: 8px 6px; border-radius: 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    background: var(--surface); border: 1px solid var(--border); color: var(--muted);
  }
  .pill.active { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }

  .cat-select {
    flex: 1; height: 36px; border-radius: 10px; padding: 0 10px;
    background: var(--surface); border: 1px solid var(--border); font-size: 12.5px; outline: none;
  }
  .sub-lbl { font-size: 11.5px; color: var(--muted); margin: 8px 0 6px; font-weight: 600; }

  .poster-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    overflow: hidden; text-align: left; display: flex; flex-direction: column;
  }
  .card:active { transform: scale(0.97); }
  .poster-box { position: relative; aspect-ratio: 2/3; background: #191d29; overflow: hidden; }
  .poster-box img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .poster-fallback {
    width: 100%; height: 100%; display: grid; place-items: center; padding: 12px; text-align: center;
    background: linear-gradient(135deg, #1d2233, #11141d); color: #a5b4fc; font-weight: 600; font-size: 12px;
  }
  .tag-tl {
    position: absolute; top: 6px; left: 6px; font-size: 10px; font-weight: 600;
    padding: 2px 6px; border-radius: 6px; background: rgba(11,13,18,0.84);
    color: #86efac; border: 1px solid rgba(34,197,94,0.4);
  }
  .tag-tr {
    position: absolute; top: 6px; right: 6px; font-size: 10px; font-weight: 600;
    padding: 2px 6px; border-radius: 6px; background: rgba(11,13,18,0.84); color: #fcd34d;
  }
  .prog-track { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgba(255,255,255,0.18); }
  .prog-fill { height: 100%; background: var(--accent); }
  .card-info { padding: 8px 9px 9px; }
  .card-title {
    font-size: 12.5px; font-weight: 600; line-height: 1.25;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    overflow-wrap: anywhere;
  }
  .card-sub { font-size: 11px; color: var(--muted); margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .live-list { display: flex; flex-direction: column; gap: 7px; }
  .live-row {
    display: flex; align-items: center; gap: 10px; padding: 9px 10px;
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    text-align: left; width: 100%;
  }
  .live-row:active { transform: scale(0.985); }
  .live-logo {
    width: 46px; height: 32px; border-radius: 7px; background: #1e2330; flex-shrink: 0;
    display: grid; place-items: center; overflow: hidden; font-size: 10px; font-weight: 700; color: #a5b4fc;
  }
  .live-logo img { max-width: 90%; max-height: 85%; object-fit: contain; }
  .live-meta { flex: 1; min-width: 0; }
  .live-name { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .live-cat { font-size: 11px; color: var(--muted); }
  .live-pill {
    font-size: 11px; padding: 5px 10px; border-radius: 999px;
    background: var(--accent-soft); color: #c7d2fe; font-weight: 600;
  }

  .load-more {
    width: 100%; margin-top: 12px; padding: 11px; border-radius: 12px;
    background: var(--surface); border: 1px solid var(--border);
    font-size: 13px; font-weight: 600; color: #c7d2fe;
  }

  /* D-Pad remote */
  .remote-wrap {
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    min-height: 100%; gap: 18px; padding: 10px 4px;
  }
  .dpad {
    width: 256px; height: 256px; border-radius: 999px; position: relative;
    background: radial-gradient(circle at center, #1b2030, #12151f);
    border: 1px solid rgba(255,255,255,0.1);
    box-shadow: inset 0 2px 14px rgba(255,255,255,0.04), 0 12px 30px rgba(0,0,0,0.45);
  }
  .dpad-btn {
    position: absolute; width: 72px; height: 72px; border-radius: 999px;
    display: grid; place-items: center; color: #e2e8f0; font-size: 22px; user-select: none;
  }
  .dpad-btn:active { background: rgba(255,255,255,0.12); transform: scale(0.92); }
  .dpad-up { top: 8px; left: 50%; transform: translateX(-50%); }
  .dpad-down { bottom: 8px; left: 50%; transform: translateX(-50%); }
  .dpad-left { left: 8px; top: 50%; transform: translateY(-50%); }
  .dpad-right { right: 8px; top: 50%; transform: translateY(-50%); }
  .dpad-ok {
    position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: 88px; height: 88px; border-radius: 999px;
    background: var(--accent); color: #fff; font-weight: 700; font-size: 18px;
    box-shadow: 0 0 28px rgba(99,102,241,0.5); user-select: none;
  }
  .dpad-ok:active { transform: translate(-50%, -50%) scale(0.93); }
  .quick-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; width: 100%; max-width: 320px; }
  .quick-btn {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    padding: 12px 6px; display: flex; flex-direction: column; align-items: center; gap: 5px;
    font-size: 12px; color: #cbd5e1;
  }
  .quick-btn:active { background: var(--surface-2); transform: scale(0.96); }
  .tv-send-box { display: flex; gap: 6px; width: 100%; max-width: 320px; }
  .tv-send-box input {
    flex: 1; height: 40px; border-radius: 10px; padding: 0 12px;
    background: var(--surface); border: 1px solid var(--border); font-size: 13px; outline: none;
  }
  .tv-send-box button { padding: 0 16px; border-radius: 10px; background: var(--accent); color: #fff; font-size: 13px; font-weight: 600; }
  .vol-pill {
    display: grid; grid-template-columns: 1fr 1fr 1fr; width: 100%; max-width: 280px;
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px; overflow: hidden;
  }
  .vol-pill button { padding: 12px; font-size: 13px; font-weight: 600; }
  .vol-pill button:not(:last-child) { border-right: 1px solid var(--border); }
  .vol-pill button:active { background: var(--surface-2); }

  /* Player tab */
  .player-wrap { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 8px 4px; }
  .badge {
    font-size: 11px; padding: 4px 10px; border-radius: 999px;
    background: var(--accent-soft); color: #a5b4fc; border: 1px solid rgba(99,102,241,0.35);
    font-weight: 600;
  }
  .badge-ok { background: rgba(34,197,94,0.14); color: #86efac; border-color: rgba(34,197,94,0.35); }
  .player-title { font-size: 17px; font-weight: 700; text-align: center; line-height: 1.3; }
  .player-meta { font-size: 12px; color: var(--muted); text-align: center; }
  .seek-wrap { width: 100%; }
  .range { width: 100%; accent-color: var(--accent); cursor: pointer; }
  .time-row { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--muted); margin-top: 2px; }
  .transport { display: flex; align-items: center; gap: 18px; }
  .tr-sec {
    padding: 11px 16px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border);
    font-size: 13.5px; font-weight: 600;
  }
  .tr-main {
    width: 64px; height: 64px; border-radius: 999px; background: var(--accent); color: #fff;
    font-size: 24px; display: grid; place-items: center; box-shadow: 0 0 24px rgba(99,102,241,0.5);
  }
  .vol-row { display: flex; align-items: center; gap: 10px; width: 100%; font-size: 14px; color: var(--muted); }
  .player-actions { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; width: 100%; }
  .act-chip {
    padding: 11px 10px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border);
    font-size: 12.5px; font-weight: 600; text-align: center;
  }
  .act-chip.stop { color: #fca5a5; border-color: rgba(239,68,68,0.35); background: rgba(239,68,68,0.1); }

  /* Mini player */
  .mini {
    margin: 0 10px 8px; padding: 8px 10px; border-radius: 14px;
    background: rgba(24,28,40,0.96); border: 1px solid rgba(99,102,241,0.38);
    display: flex; align-items: center; gap: 10px; flex-shrink: 0;
  }
  .mini.hidden { display: none; }
  .mini-text { flex: 1; min-width: 0; text-align: left; }
  .mini-t { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mini-s { font-size: 11px; color: var(--muted); }
  .mini-btn { width: 34px; height: 34px; border-radius: 10px; background: var(--accent); color: #fff; display: grid; place-items: center; font-size: 15px; }

  .tabbar {
    display: grid; grid-template-columns: repeat(3, 1fr);
    padding: 8px 10px max(12px, env(safe-area-inset-bottom));
    background: rgba(14,17,24,0.98); border-top: 1px solid var(--border); flex-shrink: 0;
  }
  .tab { display: flex; flex-direction: column; align-items: center; gap: 3px; font-size: 11.5px; color: var(--muted); padding: 4px; }
  .tab.active { color: #a5b4fc; font-weight: 600; }

  /* Sheets */
  .backdrop {
    position: fixed; inset: 0; background: rgba(0,0,0,0.72);
    display: none; align-items: flex-end; justify-content: center; z-index: 50;
  }
  .backdrop.open { display: flex; }
  .sheet {
    width: 100%; max-width: 520px; max-height: 85dvh; overflow-y: auto; -webkit-overflow-scrolling: touch;
    background: #141822; border-top-left-radius: 24px; border-top-right-radius: 24px;
    border-top: 1px solid rgba(255,255,255,0.12);
    padding: 14px 16px max(22px, env(safe-area-inset-bottom));
  }
  .handle { width: 40px; height: 4px; border-radius: 99px; background: rgba(255,255,255,0.2); margin: 0 auto 12px; }
  .btn-primary {
    width: 100%; padding: 13px; border-radius: 12px; background: var(--accent); color: #fff;
    font-weight: 700; font-size: 14.5px; margin-bottom: 8px;
  }
  .btn-sec { padding: 10px; border-radius: 10px; background: var(--surface-2); border: 1px solid var(--border); font-size: 13px; font-weight: 600; }
  .detail-head { display: flex; gap: 12px; margin-bottom: 12px; }
  .detail-poster { width: 88px; aspect-ratio: 2/3; border-radius: 12px; object-fit: cover; background: #1c202c; flex-shrink: 0; }
  .detail-meta h3 { margin: 0 0 6px; font-size: 16px; line-height: 1.25; }
  .detail-meta .sub { font-size: 12px; color: var(--muted); margin-bottom: 6px; }
  .row-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; }
  .ep-list { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
  .ep-row {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 10px 12px; border-radius: 11px; background: var(--surface-2); border: 1px solid var(--border);
    font-size: 12.5px; text-align: left; line-height: 1.3;
  }
  .pwr-btn {
    width: 100%; padding: 14px; border-radius: 13px; margin-bottom: 8px;
    background: var(--surface-2); border: 1px solid var(--border);
    display: flex; align-items: center; gap: 10px; font-size: 14.5px; font-weight: 600;
  }
  .pwr-btn.sleep { background: rgba(99,102,241,0.16); border-color: rgba(99,102,241,0.4); }
  .pwr-btn.shutdown { background: var(--danger-soft); border-color: rgba(239,68,68,0.4); color: #fecaca; }
  .pwr-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .confirm-box {
    margin: 10px 0; padding: 13px; border-radius: 14px;
    background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.35); text-align: center;
  }
  .confirm-box p { margin: 0 0 10px; font-size: 13.5px; font-weight: 600; }
  .confirm-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .btn-cancel { padding: 11px; border-radius: 10px; background: var(--surface-2); font-weight: 600; font-size: 13.5px; }
  .btn-confirm { padding: 11px; border-radius: 10px; background: var(--danger); color: #fff; font-weight: 600; font-size: 13.5px; }

  .toast {
    position: fixed; left: 50%; bottom: 84px; transform: translateX(-50%);
    background: rgba(20,24,34,0.96); border: 1px solid rgba(99,102,241,0.45);
    color: var(--text); padding: 9px 14px; border-radius: 12px; font-size: 13px;
    z-index: 70; max-width: 90vw; text-align: center; display: none;
    box-shadow: 0 10px 30px rgba(0,0,0,0.5);
  }
  .toast.show { display: block; }
  .empty { text-align: center; color: var(--muted); font-size: 13.5px; padding: 44px 16px; line-height: 1.5; }
</style>
</head>
<body>
  <header class="header">
    <div class="brand">
      <span>TV2026</span>
      <span class="dot" id="connDot"></span>
      <span class="status-txt" id="connTxt">Connecté</span>
    </div>
    <div class="header-actions">
      <button class="icon-btn" id="openRefresh" aria-label="Mettre à jour les catalogues"><span id="refreshIco">↻</span></button>
      <button class="icon-btn power" id="openPower" aria-label="Alimentation du PC">⏻</button>
    </div>
  </header>

  <main class="body" id="body"></main>

  <div class="mini hidden" id="mini">
    <button class="mini-text" id="miniOpen">
      <div class="mini-t" id="miniTitle"></div>
      <div class="mini-s" id="miniSub"></div>
    </button>
    <button class="mini-btn" id="miniToggle" aria-label="Lecture / Pause">⏸</button>
  </div>

  <nav class="tabbar" aria-label="Navigation">
    <button class="tab active" data-tab="browse"><span style="font-size:18px">🎬</span><span>Catalogue</span></button>
    <button class="tab" data-tab="remote"><span style="font-size:18px">📱</span><span>Télécommande</span></button>
    <button class="tab" data-tab="player"><span style="font-size:18px">▶</span><span>Lecteur</span></button>
  </nav>

  <div class="backdrop" id="detailSheet"><div class="sheet" id="detailContent"></div></div>

  <div class="backdrop" id="vlcSheet">
    <div class="sheet">
      <div class="handle"></div>
      <h3 id="vlcTitle" style="margin:0 0 6px;text-align:center;font-size:16px">Lecture dans VLC</h3>
      <div style="text-align:center;margin-bottom:10px"><span class="badge" id="vlcBadge"></span></div>
      <a class="btn-vlc" id="vlcOpenLink" href="#">📱 Ouvrir dans VLC</a>
      <button class="btn-sec" style="width:100%;margin-bottom:8px" id="vlcCopyBtn">📋 Copier le lien réseau</button>
      <div class="vlc-url-box" id="vlcUrlTxt"></div>
      <p style="margin:0 0 10px;font-size:11.5px;color:var(--muted);text-align:center;line-height:1.4">
        Nécessite l’application gratuite <strong>VLC</strong> sur votre téléphone. Si VLC ne s’ouvre pas automatiquement, touchez « Ouvrir dans VLC » ou collez le lien dans VLC → Réseau → Ouvrir un flux réseau.
      </p>
      <button class="btn-sec" style="width:100%" id="closeVlc">Fermer</button>
    </div>
  </div>

  <div class="backdrop" id="hlsSheet">
    <div class="sheet">
      <div class="handle"></div>
      <h3 id="hlsTitle" style="margin:0 0 6px;text-align:center;font-size:16px">Lecture sur le téléphone</h3>
      <div style="text-align:center;margin-bottom:10px"><span class="badge" id="hlsBadge">Préparation…</span></div>
      <div class="hls-note" id="hlsStatus" style="display:none"></div>
      <video id="hlsVideo" class="hls-video" controls playsinline webkit-playsinline preload="auto"></video>
      <div class="hls-seek-wrap" id="hlsSeekWrap" style="display:none">
        <input type="range" class="range" id="hlsSeekBar" min="0" max="1" value="0" />
        <div class="time-row"><span id="hlsPos">00:00</span><span id="hlsDur">00:00</span></div>
      </div>
      <div class="hls-audio-row" id="hlsAudioWrap" style="display:none">
        <span>🎵 Audio :</span>
        <select class="cat-select" id="hlsAudioSel"></select>
      </div>
      <div class="row-btns">
        <button class="btn-vlc" id="hlsSwitchVlc">📱 Ouvrir dans VLC</button>
        <button class="btn-sec" id="closeHls">⏹ Fermer</button>
      </div>
    </div>
  </div>

  <div class="backdrop" id="refreshSheet">
    <div class="sheet">
      <div class="handle"></div>
      <h3 style="margin:0 0 6px;text-align:center;font-size:16px">Mettre à jour les catalogues</h3>
      <p style="margin:0 0 12px;text-align:center;font-size:12px;color:var(--muted)">
        Récupère les nouveaux titres depuis votre fournisseur (1 connexion séquentielle).
      </p>
      <div id="refreshStatusBox" class="ref-status" style="display:none"></div>
      <button class="btn-primary" data-ref="all">↻ Tout mettre à jour (Films, Séries, Direct)</button>
      <div class="row-btns">
        <button class="btn-sec" data-ref="movie">🎬 Films</button>
        <button class="btn-sec" data-ref="series">📺 Séries</button>
      </div>
      <button class="btn-sec" style="width:100%;margin-bottom:8px" data-ref="live">📡 Direct (TV)</button>
      <button class="btn-sec" style="width:100%" id="closeRefresh">Fermer</button>
    </div>
  </div>

  <div class="backdrop" id="powerSheet">
    <div class="sheet">
      <div class="handle"></div>
      <h3 style="margin:0 0 12px;text-align:center;font-size:16px">Alimentation du PC</h3>
      <button class="pwr-btn" data-pwr="quit">🚪 Quitter TV2026</button>
      <button class="pwr-btn sleep" data-pwr="sleep" id="pwrSleep">🌙 Mettre le PC en veille</button>
      <button class="pwr-btn shutdown" data-pwr="shutdown" id="pwrShutdown">⏻ Éteindre le PC</button>
      <p id="pwrHint" style="display:none;margin:4px 0 8px;font-size:12px;color:var(--muted);text-align:center">
        Veille et extinction disponibles uniquement sous Windows.
      </p>
      <div class="confirm-box" id="pwrConfirm" style="display:none">
        <p id="pwrConfirmTxt"></p>
        <div class="confirm-btns">
          <button class="btn-cancel" id="pwrCancel">Annuler</button>
          <button class="btn-confirm" id="pwrDo">Confirmer</button>
        </div>
      </div>
      <button class="btn-sec" style="width:100%;margin-top:8px" id="closePower">Fermer</button>
    </div>
  </div>

  <div class="toast" id="toast"></div>

<script>
const S = {
  connected: true,
  canPowerOff: false,
  hlsAvailable: false,
  hls: null,
  tab: 'browse',
  section: 'library',
  search: '',
  searchTimer: null,
  searchRes: null,
  selectedCat: '',
  sort: {
    movies: 'addedAt:desc',
    series: 'lastModified:desc',
    live: 'number:asc'
  },
  page: 1,
  browse: { categories: [], items: [], total: 0, loading: false },
  library: null,
  resume: null,
  favorites: null,
  player: { state: 'idle', positionSecs: 0, durationSecs: null, volume: 100, muted: false, fullscreen: false, source: null, title: null, audioTrack: null, recording: false },
  refresh: { running: false, target: null, step: null, summary: null, error: null, finishedAt: null },
  pendingPower: null
};

const SORT_OPTIONS = {
  movies: [
    ['addedAt:desc', 'Ajouts récents'],
    ['name:asc', 'Titre (A→Z)'],
    ['rating:desc', 'Mieux notés'],
    ['year:desc', 'Plus récents']
  ],
  series: [
    ['lastModified:desc', 'Récemment MAJ'],
    ['name:asc', 'Titre (A→Z)'],
    ['rating:desc', 'Mieux notées'],
    ['year:desc', 'Plus récentes']
  ],
  live: [
    ['number:asc', 'Ordre chaînes'],
    ['name:asc', 'Nom (A→Z)']
  ]
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtTime = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h > 0 ? String(h).padStart(2,'0') + ':' : '') + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
};
const fmtSize = (bytes) => {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024**3) return (bytes / 1024**3).toFixed(1).replace('.', ',') + ' Go';
  return Math.round(bytes / 1024**2) + ' Mo';
};

let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

async function req(url, opts) {
  const r = await fetch(url, opts);
  if (r.status === 401) { location.reload(); throw new Error('Appairage requis'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
  return data;
}
const post = (url, body) => req(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function isPlayerActive() {
  return ['loading', 'reconnecting', 'playing', 'paused'].includes(S.player.state);
}

function connectSse() {
  const es = new EventSource('/events');
  es.onopen = () => { S.connected = true; updateConn(); };
  es.onerror = () => { S.connected = false; updateConn(); };
  es.addEventListener('player', (e) => {
    try {
      S.player = JSON.parse(e.data);
      renderMini();
      if (S.tab === 'player') renderPlayer();
      else if (S.tab === 'remote' && $('vMute')) {
        $('vMute').textContent = S.player.muted ? '🔇 Muet' : '🔊 Son';
      }
    } catch {}
  });
  es.addEventListener('refresh', (e) => {
    try {
      const wasRunning = S.refresh.running;
      S.refresh = JSON.parse(e.data);
      renderRefreshUi();
      if (wasRunning && !S.refresh.running) {
        if (S.refresh.summary) toast(S.refresh.summary);
        else if (S.refresh.error) toast(S.refresh.error);
        void loadSection(true);
      }
    } catch {}
  });
}

function renderRefreshUi() {
  const ico = $('refreshIco');
  if (ico) ico.className = S.refresh.running ? 'spinning' : '';
  document.querySelectorAll('[data-ref]').forEach((b) => { b.disabled = S.refresh.running; });
  const box = $('refreshStatusBox');
  if (!box) return;
  if (S.refresh.running) {
    box.style.display = 'block';
    box.className = 'ref-status';
    box.textContent = S.refresh.step || 'Mise à jour en cours…';
  } else if (S.refresh.summary || S.refresh.error) {
    box.style.display = 'block';
    box.className = 'ref-status ' + (S.refresh.error ? 'err' : 'ok');
    box.textContent = [S.refresh.summary, S.refresh.error].filter(Boolean).join(' ');
  } else {
    box.style.display = 'none';
  }
}

function updateConn() {
  $('connDot').className = 'dot' + (S.connected ? '' : ' off');
  $('connTxt').textContent = S.connected ? 'Connecté' : 'Reconnexion…';
}

async function loadState() {
  try {
    const st = await req('/api/state');
    S.player = st.player;
    if (st.refresh) S.refresh = st.refresh;
    S.canPowerOff = Boolean(st.canPowerOff);
    S.hlsAvailable = Boolean(st.hlsAvailable);
    $('pwrSleep').disabled = !S.canPowerOff;
    $('pwrShutdown').disabled = !S.canPowerOff;
    $('pwrHint').style.display = S.canPowerOff ? 'none' : 'block';
    renderRefreshUi();
    renderMini();
  } catch (e) { toast(e.message); }
}

async function loadSection(resetPage = true) {
  if (resetPage) S.page = 1;
  try {
    if (S.section === 'library') {
      S.library = await req('/api/library');
    } else if (S.section === 'resume') {
      S.resume = await req('/api/resume');
    } else if (S.section === 'favorites') {
      S.favorites = await req('/api/favorites');
    } else {
      const kind = S.section === 'movies' ? 'movie' : S.section === 'series' ? 'series' : 'live';
      const [sortBy, sortDir] = (S.sort[S.section] || '').split(':');
      const qs = new URLSearchParams({ kind, page: String(S.page), pageSize: '30' });
      if (S.selectedCat) qs.set('categoryId', S.selectedCat);
      if (sortBy) qs.set('sortBy', sortBy);
      if (sortDir) qs.set('sortDir', sortDir);
      const data = await req('/api/browse?' + qs.toString());
      S.browse = {
        categories: data.categories,
        items: resetPage ? data.items : [...S.browse.items, ...data.items],
        total: data.total,
        loading: false
      };
    }
    if (S.tab === 'browse') renderBrowse();
  } catch (e) { toast(e.message); }
}

window._fbPoster = (el) => {
  const d = document.createElement('div');
  d.className = 'poster-fallback';
  d.textContent = el.dataset.fb || '';
  el.replaceWith(d);
};
window._fbLogo = (el) => {
  el.replaceWith(document.createTextNode(el.dataset.fb || 'TV'));
};
window._hideImg = (el) => {
  el.style.display = 'none';
};

function cardHtml(kind, item, opts = {}) {
  const badge = opts.badge || (item.local ? 'Local' : '');
  const pct = opts.progressPct || 0;
  return '<button class="card" data-kind="' + kind + '" data-id="' + item.id + '" data-lib="' + (opts.libraryId ?? '') + '">' +
    '<div class="poster-box">' +
      (item.image ? '<img src="' + esc(item.image) + '" loading="lazy" alt="" data-fb="' + esc(item.title) + '" onerror="_fbPoster(this)" />' : '<div class="poster-fallback">' + esc(item.title) + '</div>') +
      (badge ? '<span class="tag-tl">' + esc(badge) + '</span>' : '') +
      (item.rating > 0 ? '<span class="tag-tr">★ ' + Number(item.rating).toFixed(1) + '</span>' : '') +
      (pct > 0 ? '<div class="prog-track"><div class="prog-fill" style="width:' + pct + '%"></div></div>' : '') +
    '</div>' +
    '<div class="card-info"><div class="card-title">' + esc(item.title) + '</div>' +
    '<div class="card-sub">' + esc(opts.sub || item.categoryName || (item.year ? String(item.year) : '')) + '</div></div></button>';
}

function liveRowHtml(ch) {
  const mono = String(ch.title || 'TV').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'TV';
  return '<div class="live-item">' +
    '<button class="live-row" data-live-id="' + ch.id + '">' +
    '<div class="live-logo">' + (ch.image ? '<img src="' + esc(ch.image) + '" loading="lazy" alt="" data-fb="' + esc(mono) + '" onerror="_fbLogo(this)" />' : esc(mono)) + '</div>' +
    '<div class="live-meta"><div class="live-name">' + esc(ch.title) + '</div>' +
    (ch.categoryName ? '<div class="live-cat">' + esc(ch.categoryName) + '</div>' : '') +
    '</div><span class="live-pill">TV</span></button>' +
    '<button class="ep-hls" data-live-hls="' + ch.id + '" aria-label="Regarder dans Safari" title="Regarder ici (Safari)">🌐</button>' +
    '<button class="ep-vlc" data-live-vlc="' + ch.id + '" aria-label="Regarder dans VLC" title="Ouvrir dans VLC">📱</button>' +
    '</div>';
}

function renderBrowse() {
  const body = $('body');
  const q = S.search.trim();
  const sections = [
    ['library', 'Bibliothèque'], ['movies', 'Films'], ['series', 'Séries'],
    ['live', 'Direct'], ['resume', 'Reprendre'], ['favorites', 'Favoris']
  ];
  let html = '<div class="search-wrap"><span class="search-ico">🔍</span>' +
    '<input class="search-input" id="searchInput" placeholder="Rechercher dans tout le catalogue…" value="' + esc(S.search) + '" />' +
    '<button class="search-clear ' + (S.search ? 'visible' : '') + '" id="searchClear">✕</button></div>' +
    '<div class="pills">' + sections.map(([id, lbl]) => '<button class="pill ' + (!q && S.section === id ? 'active' : '') + '" data-sec="' + id + '">' + lbl + '</button>').join('') + '</div>';

  if (q) {
    const r = S.searchRes;
    if (!r) {
      html += '<div class="empty">Recherche…</div>';
    } else {
      const total = r.movies.length + r.series.length + r.live.length;
      if (!total) html += '<div class="empty">Aucun résultat pour « ' + esc(q) + ' ».</div>';
      if (r.live.length) html += '<div class="sub-lbl">Chaînes Direct (' + r.live.length + ')</div><div class="live-list">' + r.live.map(liveRowHtml).join('') + '</div>';
      if (r.movies.length) html += '<div class="sub-lbl">Films (' + r.movies.length + ')</div><div class="poster-grid">' + r.movies.map((m) => cardHtml('movie', m)).join('') + '</div>';
      if (r.series.length) html += '<div class="sub-lbl">Séries (' + r.series.length + ')</div><div class="poster-grid">' + r.series.map((s) => cardHtml('series', s)).join('') + '</div>';
    }
  } else if (S.section === 'library') {
    const lib = S.library;
    if (!lib) html += '<div class="empty">Chargement…</div>';
    else if (!lib.movies.length && !lib.series.length && !lib.others.length) {
      html += '<div class="empty">Aucun fichier téléchargé dans la Bibliothèque.<br/>Parcourez Films, Séries ou Direct ci-dessus.</div>';
    } else {
      if (lib.movies.length || lib.series.length) {
        html += '<div class="poster-grid">' +
          lib.movies.map((m) => cardHtml('library-movie', { id: m.libraryId, title: m.title, image: m.image }, { libraryId: m.libraryId, badge: fmtSize(m.sizeBytes) || 'Local', progressPct: m.progressPct, sub: m.resumeSecs ? 'À ' + fmtTime(m.resumeSecs) : 'Hors-ligne' })).join('') +
          lib.series.map((s, idx) => cardHtml('library-series', { id: idx, title: s.title, image: s.image }, { badge: s.episodes.length + ' ép.', sub: fmtSize(s.totalSizeBytes) })).join('') +
          '</div>';
      }
      if (lib.others.length) {
        html += '<div class="sub-lbl">Enregistrements & autres fichiers</div><div class="live-list">' +
          lib.others.map((o) => '<div class="live-item"><button class="live-row" data-lib-play="' + o.libraryId + '"><div class="live-logo">🎞</div><div class="live-meta"><div class="live-name">' + esc(o.title) + '</div><div class="live-cat">' + esc(fmtSize(o.sizeBytes)) + '</div></div><span class="live-pill">TV</span></button><button class="ep-hls" data-lib-hls="' + o.libraryId + '" aria-label="Regarder dans Safari" title="Regarder ici (Safari)">🌐</button><button class="ep-vlc" data-lib-vlc="' + o.libraryId + '" aria-label="Regarder dans VLC" title="Ouvrir dans VLC">📱</button></div>').join('') + '</div>';
      }
    }
  } else if (S.section === 'resume') {
    const res = S.resume;
    if (!res) html += '<div class="empty">Chargement…</div>';
    else if (!res.items.length) html += '<div class="empty">Rien à reprendre pour le moment.</div>';
    else {
      const live = res.items.filter((i) => i.kind === 'live');
      const vod = res.items.filter((i) => i.kind !== 'live');
      if (vod.length) {
        html += '<div class="poster-grid">' + vod.map((i) => cardHtml(i.kind === 'series' ? 'resume-ep' : 'movie', i, {
          progressPct: i.durationSecs > 0 ? Math.round((i.positionSecs / i.durationSecs) * 100) : 0,
          sub: 'À ' + fmtTime(i.positionSecs)
        })).join('') + '</div>';
      }
      if (live.length) html += '<div class="sub-lbl">Chaînes récentes</div><div class="live-list">' + live.map(liveRowHtml).join('') + '</div>';
    }
  } else if (S.section === 'favorites') {
    const fav = S.favorites;
    if (!fav) html += '<div class="empty">Chargement…</div>';
    else if (!fav.movies.length && !fav.series.length && !fav.live.length) html += '<div class="empty">Aucun favori enregistré.</div>';
    else {
      if (fav.live.length) html += '<div class="sub-lbl">Chaînes favorites</div><div class="live-list">' + fav.live.map(liveRowHtml).join('') + '</div>';
      if (fav.movies.length || fav.series.length) {
        html += '<div class="sub-lbl">Films & Séries</div><div class="poster-grid">' +
          fav.movies.map((m) => cardHtml('movie', m)).join('') +
          fav.series.map((s) => cardHtml('series', s)).join('') + '</div>';
      }
    }
  } else {
    const b = S.browse;
    const sortOpts = SORT_OPTIONS[S.section] || [];
    const curSort = S.sort[S.section] || '';
    html += '<div class="cat-bar"><select class="cat-select" id="catSelect"><option value="">Toutes les catégories (' + b.total + ')</option>' +
      b.categories.map((c) => '<option value="' + esc(c.id) + '" ' + (S.selectedCat === c.id ? 'selected' : '') + '>' + esc(c.name) + (c.count != null ? ' (' + c.count + ')' : '') + '</option>').join('') +
      '</select>' +
      (sortOpts.length ? '<select class="sort-select" id="sortSelect" aria-label="Trier">' + sortOpts.map(([v, lbl]) => '<option value="' + v + '" ' + (curSort === v ? 'selected' : '') + '>' + esc(lbl) + '</option>').join('') + '</select>' : '') +
      '</div>';
    if (!b.items.length) html += '<div class="empty">Aucun contenu dans cette catégorie.</div>';
    else if (S.section === 'live') {
      html += '<div class="live-list">' + b.items.map(liveRowHtml).join('') + '</div>';
    } else {
      const k = S.section === 'movies' ? 'movie' : 'series';
      html += '<div class="poster-grid">' + b.items.map((i) => cardHtml(k, i)).join('') + '</div>';
    }
    if (b.items.length < b.total) {
      html += '<button class="load-more" id="loadMoreBtn">Afficher plus (' + b.items.length + ' / ' + b.total + ')</button>';
    }
  }

  body.innerHTML = html;

  const si = $('searchInput');
  si.oninput = (e) => {
    S.search = e.target.value;
    clearTimeout(S.searchTimer);
    if (!S.search.trim()) { S.searchRes = null; renderBrowse(); $('searchInput').focus(); return; }
    S.searchTimer = setTimeout(async () => {
      try {
        S.searchRes = await req('/api/search?q=' + encodeURIComponent(S.search.trim()));
        if (S.tab === 'browse') {
          renderBrowse();
          const n = $('searchInput');
          if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
        }
      } catch (err) { toast(err.message); }
    }, 260);
  };
  $('searchClear').onclick = () => { S.search = ''; S.searchRes = null; renderBrowse(); };
  body.querySelectorAll('.pill').forEach((p) => (p.onclick = () => {
    S.section = p.dataset.sec; S.selectedCat = ''; S.search = ''; S.searchRes = null;
    void loadSection(true);
  }));
  const cs = $('catSelect');
  if (cs) cs.onchange = (e) => { S.selectedCat = e.target.value; void loadSection(true); };
  const ss = $('sortSelect');
  if (ss) ss.onchange = (e) => { S.sort[S.section] = e.target.value; void loadSection(true); };
  const lm = $('loadMoreBtn');
  if (lm) lm.onclick = () => { S.page++; void loadSection(false); };

  body.querySelectorAll('[data-live-id]').forEach((b) => (b.onclick = () => void triggerPlay({ type: 'live', id: Number(b.dataset.liveId) })));
  body.querySelectorAll('[data-live-hls]').forEach((b) => (b.onclick = () => void watchInSafari({ type: 'live', id: Number(b.dataset.liveHls) })));
  body.querySelectorAll('[data-live-vlc]').forEach((b) => (b.onclick = () => void watchInVlc({ type: 'live', id: Number(b.dataset.liveVlc) })));
  body.querySelectorAll('[data-lib-play]').forEach((b) => (b.onclick = () => void triggerPlay({ type: 'library', id: Number(b.dataset.libPlay) })));
  body.querySelectorAll('[data-lib-hls]').forEach((b) => (b.onclick = () => void watchInSafari({ type: 'library', id: Number(b.dataset.libHls) })));
  body.querySelectorAll('[data-lib-vlc]').forEach((b) => (b.onclick = () => void watchInVlc({ type: 'library', id: Number(b.dataset.libVlc) })));
  body.querySelectorAll('.card').forEach((c) => (c.onclick = () => {
    const kind = c.dataset.kind, id = Number(c.dataset.id);
    if (kind === 'library-movie') void openLibraryMovie(id);
    else if (kind === 'library-series') openLibrarySeries(id);
    else if (kind === 'movie') void openMovieDetail(id);
    else if (kind === 'series') void openSeriesDetail(id);
    else if (kind === 'resume-ep') {
      const hit = S.resume?.items.find((x) => x.kind === 'series' && x.id === id);
      if (hit?.seriesId) void triggerPlay({ type: 'episode', id: hit.id, seriesId: hit.seriesId });
    }
  }));
}

async function triggerPlay(payload) {
  try {
    const r = await post('/api/play', payload);
    closeSheets();
    toast('Lecture lancée sur la TV' + (r.title ? ' : ' + r.title : ''));
    S.tab = 'player';
    updateTabs();
    render();
  } catch (e) { toast(e.message); }
}

let lastVlcStreamUrl = '';
let hlsDragSeek = false;
let hlsReqSeq = 0;

function stopHlsPlayback(notifyServer = true) {
  hlsReqSeq++;
  const v = $('hlsVideo');
  if (v) {
    try { v.pause(); } catch {}
    v.removeAttribute('src');
    try { v.load(); } catch {}
  }
  const hadStarted = Boolean(S.hls?.started);
  const sid = S.hls?.sessionId || null;
  S.hls = null;
  if (notifyServer && hadStarted) {
    void fetch('/api/hls/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sid ? { sessionId: sid } : {}),
      keepalive: true
    }).catch(() => {});
  }
}

async function watchInSafari(payload, opts = {}) {
  const mySeq = ++hlsReqSeq;
  const keepOpen = opts.keepOpen === true;
  if (!keepOpen) closeSheets();
  $('hlsTitle').textContent = opts.titleHint || 'Lecture sur le téléphone';
  $('hlsSeekWrap').style.display = 'none';
  $('hlsAudioWrap').style.display = 'none';
  const v = $('hlsVideo');
  try { v.pause(); } catch {}
  v.removeAttribute('src');
  try { v.load(); } catch {}

  const canNativeHls = Boolean(v.canPlayType('application/vnd.apple.mpegurl') || v.canPlayType('application/x-mpegURL'));
  if (!canNativeHls) {
    S.hls = { payload, sessionId: null, started: false, startSecs: 0, durationSecs: null, audioTracks: [], selectedAudio: 0, live: payload.type === 'live', local: false };
    $('hlsBadge').textContent = 'Safari iOS / Mac requis';
    $('hlsBadge').className = 'badge';
    $('hlsStatus').style.display = 'block';
    $('hlsStatus').className = 'hls-note';
    $('hlsStatus').textContent = 'Ce navigateur ne lit pas le HLS nativement (Safari iPhone/iPad/Mac requis). Touchez « Ouvrir dans VLC » ci-dessous.';
    $('hlsSheet').classList.add('open');
    return;
  }

  $('hlsBadge').textContent = 'Préparation vidéo (ffmpeg)…';
  $('hlsBadge').className = 'badge';
  $('hlsStatus').style.display = 'block';
  $('hlsStatus').className = 'hls-note';
  $('hlsStatus').textContent = 'Préparation du flux Safari sur le PC (1 à 3 secondes)…';
  S.hls = { payload, sessionId: null, started: true, startSecs: opts.startSecs || 0, durationSecs: null, audioTracks: [], selectedAudio: 0, live: payload.type === 'live', local: false };
  $('hlsSheet').classList.add('open');

  try {
    const reqBody = { ...payload };
    if (typeof opts.startSecs === 'number' && opts.startSecs > 0) reqBody.startSecs = Math.floor(opts.startSecs);
    if (typeof opts.audioOrder === 'number' && opts.audioOrder >= 0) reqBody.audioOrder = opts.audioOrder;
    const r = await post('/api/hls/start', reqBody);
    if (mySeq !== hlsReqSeq) {
      if (r.sessionId) {
        void fetch('/api/hls/stop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: r.sessionId }),
          keepalive: true
        }).catch(() => {});
      }
      return;
    }

    S.hls = {
      payload,
      sessionId: r.sessionId,
      started: true,
      startSecs: r.startSecs || 0,
      durationSecs: r.durationSecs || null,
      audioTracks: Array.isArray(r.audioTracks) ? r.audioTracks : [],
      selectedAudio: r.selectedAudio || 0,
      live: Boolean(r.live),
      local: Boolean(r.local)
    };
    $('hlsTitle').textContent = r.title || 'Lecture sur le téléphone';
    const modeLbl = r.videoMode === 'transcode-h264' ? 'Transcodage PC' : 'Remux rapide';
    $('hlsBadge').textContent = r.local
      ? 'Fichier local • ' + modeLbl + ' • 0 connexion IPTV'
      : (r.live ? 'Direct via le PC' : 'Streaming via le PC');
    $('hlsBadge').className = 'badge' + (r.local ? ' badge-ok' : '');

    if (!r.live && r.durationSecs > 0) {
      $('hlsSeekWrap').style.display = 'block';
      $('hlsSeekBar').max = String(Math.floor(r.durationSecs));
      $('hlsSeekBar').value = String(r.startSecs || 0);
      $('hlsPos').textContent = fmtTime(r.startSecs || 0);
      $('hlsDur').textContent = fmtTime(r.durationSecs);
    }

    if (S.hls.audioTracks.length > 1) {
      const sel = $('hlsAudioSel');
      sel.innerHTML = '';
      S.hls.audioTracks.forEach((t) => {
        const opt = document.createElement('option');
        opt.value = String(t.audioOrder);
        const parts = [];
        if (t.language) parts.push(t.language.toUpperCase());
        if (t.title) parts.push(t.title);
        if (!parts.length) parts.push('Piste ' + (t.audioOrder + 1));
        if (t.codec) parts.push('(' + t.codec + ')');
        opt.textContent = parts.join(' — ');
        if (t.audioOrder === S.hls.selectedAudio) opt.selected = true;
        sel.appendChild(opt);
      });
      $('hlsAudioWrap').style.display = 'flex';
    }

    const validPlaylist = typeof r.playlistUrl === 'string' && (r.playlistUrl.startsWith('http://') || r.playlistUrl.startsWith('https://'));
    if (!validPlaylist) throw new Error('URL de playlist HLS invalide.');

    $('hlsStatus').style.display = 'none';
    v.src = r.playlistUrl;
    v.play().catch(() => {
      $('hlsStatus').style.display = 'block';
      $('hlsStatus').className = 'hls-note';
      $('hlsStatus').textContent = 'Touchez ▶ sur la vidéo pour démarrer la lecture.';
    });
  } catch (e) {
    if (mySeq !== hlsReqSeq) return;
    $('hlsBadge').textContent = 'Indisponible';
    $('hlsStatus').style.display = 'block';
    $('hlsStatus').className = 'hls-note err';
    $('hlsStatus').textContent = e.message || 'Erreur lors de la préparation Safari.';
  }
}

async function watchInVlc(payload) {
  try {
    const r = await post('/api/media-link', payload);
    const ua = navigator.userAgent || '';
    const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isHttp = (u) => typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://'));
    const targetUrl = isIos && typeof r.vlcIosUrl === 'string' && r.vlcIosUrl.startsWith('vlc-x-callback://')
      ? r.vlcIosUrl
      : isAndroid && typeof r.vlcAndroidUrl === 'string' && r.vlcAndroidUrl.startsWith('intent://')
        ? r.vlcAndroidUrl
        : isHttp(r.streamUrl)
          ? r.streamUrl
          : '#';
    lastVlcStreamUrl = isHttp(r.streamUrl) ? r.streamUrl : '';
    $('vlcTitle').textContent = r.title || 'Lecture dans VLC';
    const badge = $('vlcBadge');
    badge.textContent = r.local ? 'Fichier local • 0 connexion IPTV utilisée' : 'Streaming via le PC';
    badge.className = 'badge' + (r.local ? ' badge-ok' : '');
    $('vlcOpenLink').href = targetUrl;
    $('vlcUrlTxt').textContent = lastVlcStreamUrl;
    closeSheets();
    $('vlcSheet').classList.add('open');
    if ((isIos || isAndroid) && targetUrl !== '#') {
      toast('Ouverture dans VLC…');
      location.href = targetUrl;
    }
  } catch (e) { toast(e.message); }
}

function openLibraryMovie(libId) {
  const m = S.library?.movies.find((x) => x.libraryId === libId);
  if (!m) return;
  let html = '<div class="handle"></div><div class="detail-head">';
  if (m.image) html += '<img class="detail-poster" src="' + esc(m.image) + '" onerror="_hideImg(this)" alt="" />';
  html += '<div class="detail-meta"><h3>' + esc(m.title) + '</h3><div class="sub">' + esc(fmtSize(m.sizeBytes)) + '</div><span class="badge badge-ok">Bibliothèque locale • Hors-ligne</span></div></div>';
  html += '<button class="btn-primary" id="libPlayBtn">▶ ' + (m.resumeSecs ? 'Reprendre sur la TV (' + fmtTime(m.resumeSecs) + ')' : 'Lire sur la TV') + '</button>';
  html += '<div class="row-btns"><button class="btn-hls" id="libHlsBtn">🌐 Regarder ici</button><button class="btn-vlc" id="libVlcBtn">📱 Dans VLC</button></div>';
  if (m.resumeSecs) html += '<button class="btn-sec" style="width:100%;margin-bottom:8px" id="libStartBtn">Depuis le début (TV)</button>';
  html += '<button class="btn-sec" style="width:100%" id="libCloseBtn">Fermer</button>';
  $('detailContent').innerHTML = html;
  $('detailSheet').classList.add('open');
  $('libPlayBtn').onclick = () => void triggerPlay({ type: 'library', id: libId });
  $('libHlsBtn').onclick = () => void watchInSafari({ type: 'library', id: libId }, { titleHint: m.title, startSecs: m.resumeSecs || 0 });
  $('libVlcBtn').onclick = () => void watchInVlc({ type: 'library', id: libId });
  if ($('libStartBtn')) $('libStartBtn').onclick = () => void triggerPlay({ type: 'library', id: libId, fromStart: true });
  $('libCloseBtn').onclick = closeSheets;
}

function openLibrarySeries(idx) {
  const s = S.library?.series[idx];
  if (!s) return;
  let html = '<div class="handle"></div><div class="detail-head">';
  if (s.image) html += '<img class="detail-poster" src="' + esc(s.image) + '" onerror="_hideImg(this)" alt="" />';
  html += '<div class="detail-meta"><h3>' + esc(s.title) + '</h3><div class="sub">' + s.episodes.length + ' épisode(s) • ' + esc(fmtSize(s.totalSizeBytes)) + '</div><span class="badge badge-ok">Hors-ligne</span></div></div>';
  html += '<div class="ep-list">' + s.episodes.map((ep) => '<div class="ep-item"><button class="ep-row" data-ep-lib="' + ep.libraryId + '"><span>' + esc(ep.title) + (ep.resumeSecs ? ' <span style="color:#a5b4fc">(' + fmtTime(ep.resumeSecs) + ')</span>' : '') + '</span><span style="color:#a5b4fc;font-weight:700">▶</span></button><button class="ep-hls" data-ep-lib-hls="' + ep.libraryId + '" aria-label="Regarder dans Safari" title="Regarder ici (Safari)">🌐</button><button class="ep-vlc" data-ep-lib-vlc="' + ep.libraryId + '" aria-label="Regarder dans VLC" title="Ouvrir dans VLC">📱</button></div>').join('') + '</div>';
  html += '<button class="btn-sec" style="width:100%;margin-top:10px" id="libCloseBtn">Fermer</button>';
  $('detailContent').innerHTML = html;
  $('detailSheet').classList.add('open');
  $('detailContent').querySelectorAll('[data-ep-lib]').forEach((b) => (b.onclick = () => void triggerPlay({ type: 'library', id: Number(b.dataset.epLib) })));
  $('detailContent').querySelectorAll('[data-ep-lib-hls]').forEach((b) => (b.onclick = () => void watchInSafari({ type: 'library', id: Number(b.dataset.epLibHls) })));
  $('detailContent').querySelectorAll('[data-ep-lib-vlc]').forEach((b) => (b.onclick = () => void watchInVlc({ type: 'library', id: Number(b.dataset.epLibVlc) })));
  $('libCloseBtn').onclick = closeSheets;
}

const fmtDur = (sec) => {
  if (!sec || sec <= 0) return '';
  const m = Math.round(sec / 60), h = Math.floor(m / 60), r = m % 60;
  return h > 0 ? h + 'h' + String(r).padStart(2, '0') : m + ' min';
};

async function openMovieDetail(id) {
  $('detailContent').innerHTML = '<div class="handle"></div><div class="empty">Chargement de la fiche…</div>';
  $('detailSheet').classList.add('open');
  try {
    const m = await req('/api/movie?id=' + id);
    let html = '<div class="handle"></div><div class="detail-head">';
    if (m.image) html += '<img class="detail-poster" src="' + esc(m.image) + '" onerror="_hideImg(this)" alt="" />';
    const scoreTxt = m.tmdbRating
      ? '★ ' + m.tmdbRating + ' TMDB' + (m.tmdbVoteCount ? ' (' + m.tmdbVoteCount + ')' : '')
      : m.rating
        ? '★ ' + m.rating
        : null;
    html += '<div class="detail-meta"><h3>' + esc(m.title) + '</h3><div class="sub">' + [m.year, fmtDur(m.durationSecs), m.genre].filter(Boolean).map(esc).join(' • ') + '</div>';
    html += '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">';
    html += m.local ? '<span class="badge badge-ok">Téléchargé • Hors-ligne</span>' : '<span class="badge">Catalogue IPTV</span>';
    if (scoreTxt) html += '<span class="badge" style="color:#fcd34d;border-color:rgba(252,211,77,0.35);background:rgba(252,211,77,0.12)">' + esc(scoreTxt) + '</span>';
    if (m.imdbId) html += '<a class="imdb-link" href="https://www.imdb.com/title/' + encodeURIComponent(m.imdbId) + '/" target="_blank" rel="noreferrer">IMDb ↗</a>';
    html += '</div></div></div>';
    html += '<button class="btn-primary" id="mPlay">▶ ' + (m.resumeSecs ? 'Reprendre sur la TV (' + fmtTime(m.resumeSecs) + ')' : 'Lire sur la TV') + '</button>';
    html += '<div class="row-btns"><button class="btn-hls" id="mHls">🌐 Regarder ici</button><button class="btn-vlc" id="mVlc">📱 Dans VLC</button></div>';
    if (m.resumeSecs) html += '<button class="btn-sec" style="width:100%;margin-bottom:8px" id="mStart">Depuis le début (TV)</button>';
    html += '<div class="row-btns"><button class="btn-sec" id="mFav">' + (m.favorite ? '★ Retirer favori' : '☆ Favori') + '</button>' +
      (m.local ? '<button class="btn-sec" id="mClose">Fermer</button>' : '<button class="btn-sec" id="mDl">⬇ Télécharger</button>') + '</div>';
    if (m.plot) html += '<p class="meta-line">' + esc(m.plot) + '</p>';
    if (m.director) html += '<p class="meta-line"><strong>Réalisation :</strong> ' + esc(m.director) + '</p>';
    if (m.cast) html += '<p class="meta-line"><strong>Casting :</strong> ' + esc(m.cast) + '</p>';
    if (!m.local) html += '<button class="btn-sec" style="width:100%;margin-top:12px" id="mClose">Fermer</button>';
    $('detailContent').innerHTML = html;
    $('mPlay').onclick = () => void triggerPlay({ type: 'movie', id });
    $('mHls').onclick = () => void watchInSafari({ type: 'movie', id }, { titleHint: m.title, startSecs: m.resumeSecs || 0 });
    $('mVlc').onclick = () => void watchInVlc({ type: 'movie', id });
    if ($('mStart')) $('mStart').onclick = () => void triggerPlay({ type: 'movie', id, fromStart: true });
    $('mFav').onclick = async () => {
      try {
        const r = await post('/api/favorite', { kind: 'movie', id, favorite: !m.favorite });
        m.favorite = r.favorite;
        $('mFav').textContent = m.favorite ? '★ Retirer favori' : '☆ Favori';
        toast(m.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris');
      } catch (e) { toast(e.message); }
    };
    if ($('mDl')) $('mDl').onclick = async () => {
      try { await post('/api/download', { kind: 'movie', id }); $('mDl').textContent = '✓ En file'; $('mDl').disabled = true; toast('Téléchargement ajouté à la file'); }
      catch (e) { toast(e.message); }
    };
    if ($('mClose')) $('mClose').onclick = closeSheets;
  } catch (e) {
    $('detailContent').innerHTML = '<div class="handle"></div><div class="empty">' + esc(e.message) + '</div>';
  }
}

async function openSeriesDetail(id) {
  $('detailContent').innerHTML = '<div class="handle"></div><div class="empty">Chargement des saisons…</div>';
  $('detailSheet').classList.add('open');
  try {
    const s = await req('/api/series?id=' + id);
    let selSeason = s.seasons[0]?.seasonNumber ?? 1;
    const queuedEps = new Set();
    const draw = () => {
      const season = s.seasons.find((x) => x.seasonNumber === selSeason) || s.seasons[0];
      let html = '<div class="handle"></div><div class="detail-head">';
      if (s.image) html += '<img class="detail-poster" src="' + esc(s.image) + '" onerror="_hideImg(this)" alt="" />';
      html += '<div class="detail-meta"><h3>' + esc(s.title) + '</h3><div class="sub">' + [s.year, s.genre, s.rating ? '★ ' + s.rating : null].filter(Boolean).map(esc).join(' • ') + '</div></div></div>';
      html += '<div class="row-btns"><button class="btn-sec" id="sFav">' + (s.favorite ? '★ Retirer favori' : '☆ Favori') + '</button><button class="btn-sec" id="sClose">Fermer</button></div>';
      if (s.plot) html += '<p style="font-size:12px;color:var(--muted);line-height:1.45;margin:4px 0 10px">' + esc(s.plot) + '</p>';
      if (s.seasons.length > 1) {
        html += '<select class="cat-select" id="seasonSel" style="width:100%;margin-bottom:8px">' + s.seasons.map((sn) => '<option value="' + sn.seasonNumber + '" ' + (sn.seasonNumber === selSeason ? 'selected' : '') + '>Saison ' + sn.seasonNumber + ' (' + sn.episodes.length + ' ép.)</option>').join('') + '</select>';
      }
      if (season) {
        const remaining = season.episodes.filter((ep) => !ep.local && !queuedEps.has(ep.id)).length;
        html += '<button class="btn-sec" id="dlSeasonBtn" style="width:100%;margin-bottom:8px"' + (remaining === 0 ? ' disabled' : '') + '>' +
          (remaining === 0 ? '✓ Saison ' + season.seasonNumber + ' déjà téléchargée ou en file' : '⬇ Télécharger la saison ' + season.seasonNumber + ' (' + remaining + ' ép.)') +
          '</button>';
        html += '<div class="ep-list">' + season.episodes.map((ep) => {
          const isDone = ep.local || queuedEps.has(ep.id);
          return '<div class="ep-item">' +
            '<button class="ep-row" data-ep-id="' + ep.id + '"><span><strong>E' + String(ep.episodeNum).padStart(2,'0') + '</strong> — ' + esc(ep.title) + (ep.resumeSecs ? ' <span style="color:#a5b4fc">(' + fmtTime(ep.resumeSecs) + ')</span>' : ep.watched ? ' <span style="color:#86efac">✓</span>' : '') + '</span><span style="color:#a5b4fc;font-weight:700">▶</span></button>' +
            '<button class="ep-hls" data-ep-hls="' + ep.id + '" aria-label="Regarder dans Safari" title="Regarder ici (Safari)">🌐</button>' +
            '<button class="ep-vlc" data-ep-vlc="' + ep.id + '" aria-label="Regarder dans VLC" title="Ouvrir dans VLC">📱</button>' +
            '<button class="ep-dl ' + (isDone ? 'done' : '') + '" data-ep-dl="' + ep.id + '" aria-label="Télécharger l’épisode"' + (isDone ? ' disabled' : '') + '>' + (ep.local ? '✓' : queuedEps.has(ep.id) ? '✓' : '⬇') + '</button>' +
            '</div>';
        }).join('') + '</div>';
      }
      $('detailContent').innerHTML = html;
      $('sFav').onclick = async () => {
        try {
          const r = await post('/api/favorite', { kind: 'series', id, favorite: !s.favorite });
          s.favorite = r.favorite;
          $('sFav').textContent = s.favorite ? '★ Retirer favori' : '☆ Favori';
          toast(s.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris');
        } catch (e) { toast(e.message); }
      };
      $('sClose').onclick = closeSheets;
      if ($('seasonSel')) $('seasonSel').onchange = (e) => { selSeason = Number(e.target.value); draw(); };
      if ($('dlSeasonBtn') && season) $('dlSeasonBtn').onclick = async () => {
        try {
          $('dlSeasonBtn').disabled = true;
          const r = await post('/api/download', { kind: 'season', seriesId: id, seasonNumber: season.seasonNumber });
          season.episodes.forEach((ep) => { if (!ep.local) queuedEps.add(ep.id); });
          toast(r.added > 0 ? r.added + ' épisode(s) ajouté(s) à la file' : 'Déjà téléchargé');
          draw();
        } catch (e) { toast(e.message); draw(); }
      };
      $('detailContent').querySelectorAll('[data-ep-id]').forEach((b) => (b.onclick = () => void triggerPlay({ type: 'episode', id: Number(b.dataset.epId), seriesId: id })));
      $('detailContent').querySelectorAll('[data-ep-hls]').forEach((b) => (b.onclick = () => void watchInSafari({ type: 'episode', id: Number(b.dataset.epHls), seriesId: id })));
      $('detailContent').querySelectorAll('[data-ep-vlc]').forEach((b) => (b.onclick = () => void watchInVlc({ type: 'episode', id: Number(b.dataset.epVlc), seriesId: id })));
      $('detailContent').querySelectorAll('[data-ep-dl]').forEach((b) => (b.onclick = async () => {
        const epId = Number(b.dataset.epDl);
        b.disabled = true;
        try {
          await post('/api/download', { kind: 'series', id: epId, seriesId: id });
          queuedEps.add(epId);
          toast('Épisode ajouté à la file');
          draw();
        } catch (e) { toast(e.message); b.disabled = false; }
      }));
    };
    draw();
  } catch (e) {
    $('detailContent').innerHTML = '<div class="handle"></div><div class="empty">' + esc(e.message) + '</div>';
  }
}

function sendNav(action) {
  if (navigator.vibrate) navigator.vibrate(12);
  void post('/api/nav', { action }).catch((e) => toast(e.message));
}

function bindRepeat(btn, action) {
  let holdTimer = null, repTimer = null;
  const stop = () => { clearTimeout(holdTimer); clearInterval(repTimer); holdTimer = null; repTimer = null; };
  btn.onpointerdown = (e) => {
    e.preventDefault();
    sendNav(action);
    if (['up','down','left','right'].includes(action)) {
      holdTimer = setTimeout(() => { repTimer = setInterval(() => sendNav(action), 130); }, 360);
    }
  };
  btn.onpointerup = stop;
  btn.onpointercancel = stop;
  btn.onpointerleave = stop;
}

function renderRemote() {
  const body = $('body');
  body.innerHTML = '<div class="remote-wrap">' +
    '<div class="dpad">' +
      '<button class="dpad-btn dpad-up" data-nav="up" aria-label="Haut">▲</button>' +
      '<button class="dpad-btn dpad-down" data-nav="down" aria-label="Bas">▼</button>' +
      '<button class="dpad-btn dpad-left" data-nav="left" aria-label="Gauche">◀</button>' +
      '<button class="dpad-btn dpad-right" data-nav="right" aria-label="Droite">▶</button>' +
      '<button class="dpad-ok" data-nav="ok">OK</button>' +
    '</div>' +
    '<div class="quick-row">' +
      '<button class="quick-btn" data-nav="back"><span style="font-size:18px">←</span>Retour</button>' +
      '<button class="quick-btn" data-nav="home"><span style="font-size:18px">⌂</span>Accueil</button>' +
      '<button class="quick-btn" id="focusTvQ"><span style="font-size:18px">⌨</span>Clavier</button>' +
    '</div>' +
    '<form class="tv-send-box" id="tvSearchForm"><input id="tvQ" placeholder="Envoyer une recherche à la TV…" /><button type="submit">OK</button></form>' +
    '<div class="vol-pill"><button id="vDown">Vol −</button><button id="vMute">' + (S.player.muted ? '🔇 Muet' : '🔊 Son') + '</button><button id="vUp">Vol +</button></div>' +
    '</div>';
  body.querySelectorAll('[data-nav]').forEach((b) => bindRepeat(b, b.dataset.nav));
  $('focusTvQ').onclick = () => $('tvQ').focus();
  $('tvSearchForm').onsubmit = async (e) => {
    e.preventDefault();
    const q = $('tvQ').value.trim();
    if (!q) return;
    try { await post('/api/tv-search', { query: q }); $('tvQ').value = ''; toast('Recherche envoyée à la TV'); }
    catch (err) { toast(err.message); }
  };
  $('vDown').onclick = () => void post('/api/player', { action: 'volumeDelta', value: -5 }).catch(() => {});
  $('vUp').onclick = () => void post('/api/player', { action: 'volumeDelta', value: 5 }).catch(() => {});
  $('vMute').onclick = () => void post('/api/player', { action: 'mute' }).catch(() => {});
}

let dragSeek = false, dragVol = false;

function renderPlayer() {
  const body = $('body'), p = S.player;
  if (!isPlayerActive()) {
    dragSeek = false;
    dragVol = false;
    if (!$('playerEmptyRoot')) {
      body.innerHTML = '<div class="empty" id="playerEmptyRoot"><div style="font-size:40px;margin-bottom:10px">🎬</div><strong style="color:var(--text);font-size:15px">Aucune lecture en cours</strong><br/><br/>Sélectionnez un film, une série ou une chaîne dans le Catalogue.<br/><br/><button class="btn-primary" style="max-width:220px" id="goBrowse">Ouvrir le catalogue</button></div>';
      $('goBrowse').onclick = () => { S.tab = 'browse'; updateTabs(); render(); };
    }
    return;
  }

  const hasDur = typeof p.durationSecs === 'number' && p.durationSecs > 0;
  const durKey = hasDur ? '1' : '0';
  const existing = $('playerActiveRoot');

  if (!existing || existing.dataset.hasDur !== durKey) {
    dragSeek = false;
    dragVol = false;
    body.innerHTML = '<div class="player-wrap" id="playerActiveRoot" data-has-dur="' + durKey + '">' +
      '<span class="badge" id="pBadge"></span>' +
      '<div class="player-title" id="pTitle"></div>' +
      '<div class="player-meta" id="pMeta"></div>' +
      (hasDur ? '<div class="seek-wrap"><input type="range" class="range" id="seekBar" min="0" max="1" value="0" /><div class="time-row"><span id="pPos">0:00</span><span id="pDur">0:00</span></div></div>' : '') +
      '<div class="transport">' +
        '<button class="tr-sec" id="trPrev">' + (hasDur ? '−10s' : '◀ Préc.') + '</button>' +
        '<button class="tr-main" id="trToggle">▶</button>' +
        '<button class="tr-sec" id="trNext">' + (hasDur ? '+30s' : 'Suiv. ▶') + '</button>' +
      '</div>' +
      '<div class="vol-row"><span id="pVolIco">🔊</span><input type="range" class="range" id="volBar" min="0" max="100" value="100" /><span id="pVolPct" style="width:36px;text-align:right">100%</span></div>' +
      '<div class="player-actions">' +
        '<button class="act-chip" id="pAudio">🎵 Audio</button>' +
        '<button class="act-chip" id="pSub">💬 Sous-titres</button>' +
        '<button class="act-chip" id="pPrevCh">⏮ Précédent</button>' +
        '<button class="act-chip" id="pNextCh">⏭ Suivant</button>' +
        '<button class="act-chip" id="pFs">⛶ Plein écran</button>' +
        '<button class="act-chip stop" id="pStop">⏹ Arrêter</button>' +
      '</div></div>';

    const act = (action, value) => post('/api/player', { action, value }).then((r) => { if (r.player) S.player = r.player; renderPlayer(); renderMini(); }).catch((e) => toast(e.message));
    const sb = $('seekBar');
    if (sb) {
      const startSeek = () => { dragSeek = true; };
      const endSeek = () => { dragSeek = false; };
      sb.addEventListener('pointerdown', startSeek);
      sb.addEventListener('touchstart', startSeek, { passive: true });
      sb.addEventListener('pointerup', endSeek);
      sb.addEventListener('pointercancel', endSeek);
      sb.addEventListener('touchend', endSeek);
      sb.addEventListener('touchcancel', endSeek);
      sb.oninput = (e) => { if ($('pPos')) $('pPos').textContent = fmtTime(Number(e.target.value)); };
      sb.onchange = (e) => { dragSeek = false; void act('seek', Number(e.target.value)); };
    }
    const vb = $('volBar');
    const startVol = () => { dragVol = true; };
    const endVol = () => { dragVol = false; };
    vb.addEventListener('pointerdown', startVol);
    vb.addEventListener('touchstart', startVol, { passive: true });
    vb.addEventListener('pointerup', endVol);
    vb.addEventListener('pointercancel', endVol);
    vb.addEventListener('touchend', endVol);
    vb.addEventListener('touchcancel', endVol);
    vb.oninput = (e) => { if ($('pVolPct')) $('pVolPct').textContent = Math.round(Number(e.target.value)) + '%'; };
    vb.onchange = (e) => { dragVol = false; void act('volume', Number(e.target.value)); };

    $('trToggle').onclick = () => void act('toggle');
    $('trPrev').onclick = () => void (hasDur ? act('seekDelta', -10) : act('previous'));
    $('trNext').onclick = () => void (hasDur ? act('seekDelta', 30) : act('next'));
    $('pAudio').onclick = () => void act('cycleAudio');
    $('pSub').onclick = () => void act('cycleSubtitle');
    $('pPrevCh').onclick = () => void act('previous');
    $('pNextCh').onclick = () => void act('next');
    $('pFs').onclick = () => void act('fullscreen');
    $('pStop').onclick = () => void act('stop');
  }

  // Update player controls in place on SSE ticks without rebuilding DOM / breaking slider drags.
  $('pBadge').textContent = hasDur ? '📺 En lecture sur la TV' : '📡 En direct sur la TV';
  $('pTitle').textContent = p.title || 'Lecture en cours';
  $('pMeta').textContent = [p.source === 'local' ? 'Fichier local' : 'Streaming', p.audioTrack].filter(Boolean).join(' • ');
  $('trToggle').textContent = p.state === 'playing' ? '⏸' : '▶';
  $('pVolIco').textContent = p.muted ? '🔇' : '🔊';
  if (hasDur && $('seekBar')) {
    const dur = Math.floor(p.durationSecs);
    const pos = Math.floor(p.positionSecs || 0);
    $('seekBar').max = String(dur);
    $('pDur').textContent = fmtTime(dur);
    if (!dragSeek) {
      $('seekBar').value = String(pos);
      $('pPos').textContent = fmtTime(pos);
    }
  }
  if (!dragVol && $('volBar')) {
    const vol = Math.round(p.volume ?? 100);
    $('volBar').value = String(vol);
    $('pVolPct').textContent = vol + '%';
  }
}

function renderMini() {
  const mp = $('mini'), p = S.player;
  if (!isPlayerActive() || S.tab === 'player') { mp.classList.add('hidden'); return; }
  mp.classList.remove('hidden');
  $('miniTitle').textContent = p.title || 'Lecture en cours';
  $('miniSub').textContent = p.durationSecs ? ((p.state === 'playing' ? 'Lecture • ' : 'Pause • ') + fmtTime(p.positionSecs)) : 'En direct sur la TV';
  $('miniToggle').textContent = p.state === 'playing' ? '⏸' : '▶';
}

function updateTabs() { document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === S.tab)); }
function render() {
  if (S.tab === 'browse') renderBrowse();
  else if (S.tab === 'remote') renderRemote();
  else renderPlayer();
  renderMini();
}
function closeSheets() {
  $('detailSheet').classList.remove('open');
  $('vlcSheet').classList.remove('open');
  if ($('hlsSheet').classList.contains('open')) {
    $('hlsSheet').classList.remove('open');
    stopHlsPlayback(true);
  }
  $('refreshSheet').classList.remove('open');
  $('powerSheet').classList.remove('open');
  S.pendingPower = null;
  $('pwrConfirm').style.display = 'none';
}

document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => { S.tab = t.dataset.tab; updateTabs(); render(); }));
$('miniOpen').onclick = () => { S.tab = 'player'; updateTabs(); render(); };
$('miniToggle').onclick = () => void post('/api/player', { action: 'toggle' }).catch(() => {});
$('openRefresh').onclick = () => { renderRefreshUi(); $('refreshSheet').classList.add('open'); };
$('closeRefresh').onclick = closeSheets;
$('closeVlc').onclick = closeSheets;
$('closeHls').onclick = closeSheets;
$('hlsSwitchVlc').onclick = () => {
  const payload = S.hls?.payload;
  closeSheets();
  if (payload) void watchInVlc(payload);
};
{
  const hv = $('hlsVideo');
  const hsb = $('hlsSeekBar');
  hv.ontimeupdate = () => {
    if (!S.hls || !S.hls.durationSecs || hlsDragSeek) return;
    const abs = Math.min(S.hls.durationSecs, (S.hls.startSecs || 0) + Math.floor(hv.currentTime || 0));
    hsb.value = String(abs);
    $('hlsPos').textContent = fmtTime(abs);
  };
  const hStart = () => { hlsDragSeek = true; };
  const hEnd = () => { hlsDragSeek = false; };
  hsb.addEventListener('pointerdown', hStart);
  hsb.addEventListener('touchstart', hStart, { passive: true });
  hsb.addEventListener('pointerup', hEnd);
  hsb.addEventListener('pointercancel', hEnd);
  hsb.addEventListener('touchend', hEnd);
  hsb.addEventListener('touchcancel', hEnd);
  hsb.oninput = (e) => { $('hlsPos').textContent = fmtTime(Number(e.target.value)); };
  hsb.onchange = (e) => {
    hlsDragSeek = false;
    if (!S.hls?.payload) return;
    const targetSecs = Math.max(0, Math.floor(Number(e.target.value) || 0));
    void watchInSafari(S.hls.payload, {
      keepOpen: true,
      titleHint: $('hlsTitle').textContent,
      startSecs: targetSecs,
      audioOrder: S.hls.selectedAudio
    });
  };
  $('hlsAudioSel').onchange = (e) => {
    if (!S.hls?.payload) return;
    const nextAudio = Number(e.target.value);
    const curPos = (S.hls.startSecs || 0) + Math.floor(hv.currentTime || 0);
    void watchInSafari(S.hls.payload, {
      keepOpen: true,
      titleHint: $('hlsTitle').textContent,
      startSecs: S.hls.live ? 0 : curPos,
      audioOrder: nextAudio
    });
  };
  window.addEventListener('pagehide', () => stopHlsPlayback(true));
}
$('vlcCopyBtn').onclick = async () => {
  if (!lastVlcStreamUrl) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(lastVlcStreamUrl);
      toast('Lien copié dans le presse-papiers');
      return;
    }
  } catch {}
  const ta = document.createElement('textarea');
  ta.value = lastVlcStreamUrl;
  ta.readOnly = true;
  ta.setAttribute('contenteditable', 'false');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, ta.value.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } catch {}
  ta.remove();
  toast(copied ? 'Lien copié dans le presse-papiers' : 'Copiez le lien affiché ci-dessous');
};
$('openPower').onclick = () => $('powerSheet').classList.add('open');
$('closePower').onclick = closeSheets;
$('detailSheet').onclick = (e) => { if (e.target.id === 'detailSheet') closeSheets(); };
$('vlcSheet').onclick = (e) => { if (e.target.id === 'vlcSheet') closeSheets(); };
$('hlsSheet').onclick = (e) => { if (e.target.id === 'hlsSheet') closeSheets(); };
$('refreshSheet').onclick = (e) => { if (e.target.id === 'refreshSheet') closeSheets(); };
$('powerSheet').onclick = (e) => { if (e.target.id === 'powerSheet') closeSheets(); };
document.querySelectorAll('[data-ref]').forEach((b) => (b.onclick = async () => {
  if (b.disabled) return;
  try {
    const r = await post('/api/refresh', { target: b.dataset.ref });
    if (r.refresh) S.refresh = r.refresh;
    renderRefreshUi();
    toast('Mise à jour lancée…');
  } catch (e) { toast(e.message); }
}));

const PWR_TXT = {
  quit: 'Confirmer la fermeture de TV2026 ?',
  sleep: 'Confirmer la mise en veille du PC ?',
  shutdown: "Confirmer l'extinction complète du PC ?"
};
document.querySelectorAll('[data-pwr]').forEach((b) => (b.onclick = () => {
  if (b.disabled) return;
  S.pendingPower = b.dataset.pwr;
  $('pwrConfirmTxt').textContent = PWR_TXT[S.pendingPower];
  $('pwrConfirm').style.display = 'block';
}));
$('pwrCancel').onclick = () => { S.pendingPower = null; $('pwrConfirm').style.display = 'none'; };
$('pwrDo').onclick = async () => {
  if (!S.pendingPower) return;
  try {
    await post('/api/power', { action: S.pendingPower, confirm: true });
    toast('Commande envoyée');
    closeSheets();
  } catch (e) { toast(e.message); }
};

void loadState();
void loadSection(true);
connectSse();
render();
</script>
</body>
</html>`
}
