/**
 * Self-contained mobile-first web app served directly by RemoteServer.
 * Zero external assets or CDNs: works completely offline on the home Wi-Fi.
 *
 * Optimized for iPhone 14 (390x844 / ~664px Safari viewport) & iPhone SE (375x667 / ~553px):
 *  - All inputs & selects >= 16px (prevents iOS Safari auto-zoom) & >= 44px touch targets (Apple HIG).
 *  - Compact 1-row header with integrated TV / PC / iPhone target switcher (+180px content area).
 *  - Single scrollable section pills row + sticky contextual search + live scope-count chips.
 *  - Scope-first search (respects active section e.g. Séries, live totals, pagination & 1-tap rescue).
 *  - Thumb-first 3-zone bottom sheets (primary action in sticky footer, season pills, 1-tap episode download).
 *  - Optimistic TV launch state + 1-tap "Basculer sur cet iPhone" handoff + TV-aware D-pad remote.
 *  - Resilient SSE reconnection on visibilitychange/pageshow/online + 40s ping watchdog.
 */

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  )
}

/** Shown when a browser opens `/` without a valid paired session cookie. */
export function renderUnpairedHtml(message?: string, cspNonce?: string): string {
  const nonceAttr = cspNonce ? ` nonce="${escapeHtml(cspNonce)}"` : ''
  const msg = escapeHtml(
    message ??
      'Scannez le QR code dans TV2026 (Réglages → Application) ou saisissez le code PIN à 6 chiffres affiché sur le PC.'
  )
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="theme-color" content="#0b0d12" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="TV2026" />
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<title>TV2026 — Appairage</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; min-height: 100dvh; background: #0b0d12; color: #f1f5f9;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    display: grid; place-items: center;
    padding: calc(env(safe-area-inset-top) + 24px) 20px calc(env(safe-area-inset-bottom) + 24px);
    background-image:
      radial-gradient(600px 400px at 85% 0%, rgba(99,102,241,0.16), transparent 60%),
      radial-gradient(500px 400px at 0% 100%, rgba(56,189,248,0.1), transparent 60%);
  }
  .card {
    max-width: 360px; width: 100%; background: #141720;
    border: 1px solid rgba(255,255,255,0.1); border-radius: 20px;
    padding: 26px 20px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.5);
  }
  .icon { font-size: 38px; margin-bottom: 10px; }
  h1 { margin: 0 0 8px; font-size: 20px; font-weight: 700; }
  p { margin: 0 0 18px; font-size: 14.5px; line-height: 1.5; color: #94a3b8; }
  .pin-form { display: flex; flex-direction: column; gap: 10px; }
  .pin-input {
    width: 100%; height: 52px; border-radius: 12px; text-align: center;
    font-size: 24px; font-weight: 700; letter-spacing: 0.3em; padding: 0 12px;
    background: #0b0d12; color: #f1f5f9; border: 1px solid rgba(255,255,255,0.16); outline: none;
  }
  .pin-input:focus { border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,0.3); }
  .pin-btn {
    width: 100%; min-height: 48px; border-radius: 12px; border: none;
    background: #6366f1; color: #fff; font-size: 15px; font-weight: 700; cursor: pointer;
  }
  .pin-btn:disabled { opacity: 0.55; }
  .pin-err { margin: 8px 0 0; font-size: 13px; color: #fca5a5; min-height: 18px; }
</style>
</head>
<body>
  <div class="card">
    <div class="icon">📱</div>
    <h1>Appairage TV2026</h1>
    <p>${msg}</p>
    <form class="pin-form" id="pinForm" autocomplete="off">
      <input class="pin-input" id="pinInput" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="000000" aria-label="Code PIN à 6 chiffres" required />
      <button class="pin-btn" id="pinBtn" type="submit">Connecter cet appareil</button>
    </form>
    <div class="pin-err" id="pinErr" role="alert"></div>
  </div>
<script${nonceAttr}>
const f = document.getElementById('pinForm');
const inp = document.getElementById('pinInput');
const btn = document.getElementById('pinBtn');
const err = document.getElementById('pinErr');
inp.oninput = () => { inp.value = inp.value.replace(/[^0-9]/g, '').slice(0, 6); };
f.onsubmit = async (e) => {
  e.preventDefault();
  const pin = inp.value.trim();
  if (pin.length !== 6) { err.textContent = 'Saisissez les 6 chiffres affichés dans TV2026.'; return; }
  btn.disabled = true;
  err.textContent = '';
  try {
    const r = await fetch('/pair-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      err.textContent = data.error || 'Code PIN incorrect.';
      btn.disabled = false;
      return;
    }
    location.replace('/');
  } catch {
    err.textContent = 'PC injoignable — vérifiez le Wi-Fi et que TV2026 est ouvert.';
    btn.disabled = false;
  }
};
</script>
</body>
</html>`
}

/** Full interactive mobile remote + catalogue + iPhone player PWA. */
export function renderMobileAppHtml(cspNonce?: string): string {
  const nonceAttr = cspNonce ? ` nonce="${escapeHtml(cspNonce)}"` : ''
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="theme-color" content="#0b0d12" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="TV2026" />
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<title>TV2026</title>
<style>
  :root {
    color-scheme: dark;
    /* TV2026 Design System tokens (aligned with tailwind.config.cjs) */
    --bg: #0b0d12;
    --surface: #171a21;
    --surface-2: #1f232c;
    --glass: rgba(11,13,18,0.82);
    --border: rgba(255,255,255,0.08);
    --border-strong: rgba(255,255,255,0.14);
    --text: #f8fafc;
    --text-2: #cbd5e1;
    --muted: #8b95a7;
    --accent: #6366f1;
    --accent-hover: #818cf8;
    --accent-soft: rgba(99,102,241,0.16);
    --phone: #10b981;
    --phone-soft: rgba(16,185,129,0.16);
    --vlc: #f97316;
    --vlc-soft: rgba(249,115,22,0.16);
    --danger: #ef4444;
    --danger-soft: rgba(239,68,68,0.14);
    --ok: #22c55e;
    --shadow-poster: 0 8px 24px -8px rgba(0,0,0,0.65);
    --app-h: 100dvh;
    --chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.2L6 7.8l3.5-3.6' stroke='%238b95a7' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/%3E%3C/svg%3E");
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body {
    margin: 0; padding: 0; height: var(--app-h); overflow: hidden;
    overscroll-behavior: none;
    background: var(--bg); color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }
  .svg-ico { width: 18px; height: 18px; stroke: currentColor; fill: none; stroke-width: 1.85; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; display: block; }
  .svg-ico-sm { width: 15px; height: 15px; }
  .svg-ico-lg { width: 21px; height: 21px; }
  .time-row, .mini-s, .hls-seek-lbl, #pVolPct { font-variant-numeric: tabular-nums; }
  body {
    display: flex; flex-direction: column; width: 100%; max-width: 1120px; margin: 0 auto;
    background-image:
      radial-gradient(480px 280px at 90% 0%, rgba(99,102,241,0.14), transparent 70%),
      radial-gradient(360px 240px at 0% 100%, rgba(16,185,129,0.08), transparent 65%);
  }
  /* Recover maximum vertical viewport above iOS keyboard */
  body.kbd-open .mini,
  body.kbd-open .tabbar,
  body.kbd-open .header,
  body.kbd-open .pills-wrap,
  body.kbd-open .a2hs-tip { display: none !important; }
  button {
    font-family: inherit; cursor: pointer; color: inherit; border: none; background: none;
    touch-action: manipulation; -webkit-user-select: none; user-select: none;
  }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  input, select { font-family: inherit; color: inherit; font-size: 16px; }
  select {
    -webkit-appearance: none; appearance: none;
    background-image: var(--chevron);
    background-repeat: no-repeat;
    background-position: right 9px center;
    padding-right: 26px !important;
  }

  /* Airy iOS App Header (brand on left, Cast pill + quiet icon controls on right) */
  .header {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: calc(env(safe-area-inset-top) + 8px) max(14px, env(safe-area-inset-right)) 8px max(14px, env(safe-area-inset-left));
    flex-shrink: 0;
  }
  body.hls-open .header { visibility: hidden; }
  .brand {
    display: flex; align-items: center; gap: 8px; font-weight: 800; font-size: 18px;
    letter-spacing: -0.03em; min-width: 0; min-height: 40px; padding: 0 2px; border-radius: 10px;
    flex-shrink: 0;
  }
  .brand:active { opacity: 0.72; }
  .dot { width: 7px; height: 7px; border-radius: 999px; background: var(--ok); box-shadow: 0 0 8px rgba(34,197,94,0.65); flex-shrink: 0; }
  .dot.off { background: #f59e0b; box-shadow: 0 0 8px rgba(245,158,11,0.7); }
  .status-txt { display: none; font-size: 11px; font-weight: 600; color: #fbbf24; white-space: nowrap; }
  .status-txt.show { display: inline; }

  .header-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
  .cast-pill {
    min-height: 38px; padding: 0 11px 0 10px; border-radius: 999px;
    background: var(--surface); border: 1px solid var(--border-strong);
    display: inline-flex; align-items: center; gap: 6px;
    font-size: 13px; font-weight: 600; color: var(--text); letter-spacing: -0.01em;
    transition: background 0.15s, border-color 0.15s, transform 0.1s;
  }
  .cast-pill:active { transform: scale(0.96); }
  .cast-pill.mode-samsung { background: var(--accent-soft); border-color: rgba(99,102,241,0.42); color: #e0e7ff; }
  .cast-pill.mode-phone { background: var(--phone-soft); border-color: rgba(16,185,129,0.42); color: #a7f3d0; }
  .cast-pill.mode-pc { background: var(--surface); border-color: var(--border-strong); color: var(--text); }

  .tv-dot {
    width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0;
    background: #64748b; transition: background 0.2s, box-shadow 0.2s;
  }
  .tv-dot.online { background: var(--ok); box-shadow: 0 0 6px rgba(34,197,94,0.8); }

  .icon-btn {
    width: 38px; height: 38px; flex-shrink: 0; border-radius: 999px;
    background: var(--surface); border: 1px solid var(--border);
    color: var(--text-2); display: grid; place-items: center; transition: transform 0.1s, background 0.15s;
  }
  .icon-btn:active { transform: scale(0.92); background: var(--surface-2); }
  .icon-btn.power { color: #fca5a5; background: rgba(239,68,68,0.09); border-color: rgba(239,68,68,0.22); }

  /* Apple-style Cast Target Picker rows inside #targetSheet */
  .target-list { display: flex; flex-direction: column; gap: 8px; }
  .target-opt {
    width: 100%; min-height: 62px; padding: 12px 14px; border-radius: 14px;
    background: var(--surface-2); border: 1px solid var(--border);
    display: flex; align-items: center; gap: 12px; text-align: left;
    transition: border-color 0.15s, background 0.15s, transform 0.1s;
  }
  .target-opt:active { transform: scale(0.985); }
  .target-opt.active-samsung { background: var(--accent-soft); border-color: rgba(99,102,241,0.55); }
  .target-opt.active-pc { background: rgba(148,163,184,0.14); border-color: rgba(148,163,184,0.45); }
  .target-opt.active-phone { background: var(--phone-soft); border-color: rgba(16,185,129,0.55); }
  .target-opt-ico {
    width: 40px; height: 40px; border-radius: 11px; flex-shrink: 0;
    background: rgba(255,255,255,0.06); display: grid; place-items: center; color: var(--text);
  }
  .target-opt.active-samsung .target-opt-ico { background: var(--accent); color: #fff; }
  .target-opt.active-phone .target-opt-ico { background: var(--phone); color: #052e16; }
  .target-opt-meta { flex: 1; min-width: 0; }
  .target-opt-title { font-size: 14.5px; font-weight: 700; color: var(--text); display: flex; align-items: center; gap: 7px; }
  .target-opt-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
  .target-opt-check { font-size: 16px; font-weight: 700; color: var(--accent-hover); opacity: 0; flex-shrink: 0; }
  .target-opt.active-samsung .target-opt-check,
  .target-opt.active-pc .target-opt-check { opacity: 1; }
  .target-opt.active-phone .target-opt-check { opacity: 1; color: #34d399; }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  .spinning { display: inline-block; animation: spin 1s linear infinite; }
  @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.45; } }
  .pulsing { animation: pulse 1.4s ease-in-out infinite; }

  .a2hs-tip {
    display: none; align-items: center; justify-content: space-between; gap: 8px;
    padding: 7px 10px; margin-bottom: 6px; border-radius: 12px;
    background: rgba(99,102,241,0.14); border: 1px solid rgba(99,102,241,0.35);
    font-size: 12px; line-height: 1.35; color: #cbd5e1;
  }
  .a2hs-tip.show { display: flex; }
  .a2hs-tip button {
    width: 44px; height: 44px; flex-shrink: 0; border-radius: 10px;
    display: grid; place-items: center; color: var(--muted); font-size: 15px;
  }

  /* Persistent 3-panel main container */
  .panels { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; }
  .panel {
    display: none; flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain;
    -webkit-overflow-scrolling: touch;
    padding: 2px max(12px, env(safe-area-inset-right)) 14px max(12px, env(safe-area-inset-left));
  }
  .panel.active { display: block; }
  .panel.panel-flex.active { display: flex; flex-direction: column; }
  body.sheet-open .panel { overflow: hidden; }

  /* Single horizontal scrollable section pills row with edge-fade affordance */
  .pills-wrap { position: relative; margin: 0 -12px 6px; padding: 0 12px; }
  .pills-wrap::after {
    content: ''; position: absolute; top: 0; right: 0; bottom: 2px; width: 26px;
    background: linear-gradient(90deg, rgba(11,13,18,0), var(--bg));
    pointer-events: none;
  }
  .pills {
    display: flex; align-items: center; gap: 6px;
    overflow-x: auto; overscroll-behavior-x: contain;
    -webkit-overflow-scrolling: touch; scrollbar-width: none;
    padding: 0 18px 2px 0;
  }
  .pills::-webkit-scrollbar { display: none; }
  .pill {
    flex-shrink: 0; min-height: 38px; font-size: 13px; font-weight: 600;
    padding: 0 12px; border-radius: 999px; white-space: nowrap;
    background: var(--surface); border: 1px solid var(--border); color: var(--muted);
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    transition: background 0.15s, color 0.15s, border-color 0.15s;
  }
  .pill:active { transform: scale(0.96); }
  .pill.active { background: var(--accent); border-color: var(--accent); color: #fff; }
  .pill-badge {
    font-size: 10.5px; font-weight: 700; padding: 1px 5px; border-radius: 999px;
    background: rgba(255,255,255,0.16); color: inherit;
  }

  /* Sticky Search + Live Scope Chips */
  .search-sticky {
    position: sticky; top: 0; z-index: 12;
    background: var(--glass); backdrop-filter: saturate(180%) blur(20px); -webkit-backdrop-filter: saturate(180%) blur(20px);
    margin: 0 -12px 8px; padding: 4px 12px 7px;
  }
  .search-wrap { position: relative; }
  .search-input {
    -webkit-appearance: none; appearance: none;
    width: 100%; height: 44px; border-radius: 13px;
    background: var(--surface); border: 1px solid var(--border);
    padding: 0 44px 0 40px; font-size: 16px; outline: none;
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .search-input::placeholder { color: var(--muted); }
  .search-input::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; }
  .search-input:focus { border-color: rgba(99,102,241,0.7); box-shadow: 0 0 0 3px rgba(99,102,241,0.18); }
  .search-ico { position: absolute; left: 13px; top: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; display: grid; place-items: center; }
  .search-clear {
    position: absolute; right: 0; top: 0; width: 44px; height: 44px; border-radius: 12px;
    color: var(--muted); display: none; place-items: center; font-size: 15px;
  }
  .search-clear.visible { display: grid; }

  .scope-chips {
    display: none; align-items: center; gap: 6px; margin-top: 6px;
    overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none;
  }
  .scope-chips.show { display: flex; }
  .scope-chips::-webkit-scrollbar { display: none; }
  .scope-chip {
    flex-shrink: 0; min-height: 36px; padding: 0 11px; border-radius: 999px;
    font-size: 12.5px; font-weight: 600; white-space: nowrap;
    background: var(--surface); border: 1px solid var(--border); color: #cbd5e1;
    display: inline-flex; align-items: center; gap: 5px;
  }
  .scope-chip.active { background: var(--accent); border-color: var(--accent); color: #fff; }
  .scope-chip.has-lib { background: var(--phone-soft); border-color: rgba(16,185,129,0.45); color: #a7f3d0; }
  .scope-chip.has-lib.active { background: var(--phone); border-color: var(--phone); color: #052e16; }
  .scope-chip.zero { opacity: 0.45; }
  .scope-chip.guide-chip-link { background: var(--accent-soft); border-color: rgba(99,102,241,0.45); color: #c7d2fe; }
  .scope-cnt { font-size: 11px; opacity: 0.85; font-weight: 700; }

  .recent-box {
    display: none; flex-wrap: wrap; align-items: center; gap: 6px;
    margin-top: 8px; padding-top: 6px; border-top: 1px solid var(--border);
  }
  .recent-box.show { display: flex; }
  .recent-lbl { font-size: 11.5px; color: var(--muted); font-weight: 600; width: 100%; display: flex; justify-content: space-between; align-items: center; }
  .recent-clear { font-size: 11.5px; color: #a5b4fc; padding: 4px 6px; }
  .recent-chip {
    min-height: 36px; padding: 0 11px; border-radius: 999px; font-size: 12.5px; font-weight: 500;
    background: var(--surface); border: 1px solid var(--border); color: var(--text);
  }
  .recent-chip:active { background: var(--accent-soft); border-color: var(--accent); }

  /* Rescue buttons when scoped search has 0 hits but another scope has hits */
  .rescue-stack { display: flex; flex-direction: column; gap: 8px; max-width: 300px; margin: 14px auto 0; }
  .rescue-btn {
    width: 100%; min-height: 46px; padding: 10px 14px; border-radius: 12px;
    background: var(--accent-soft); border: 1px solid rgba(99,102,241,0.45);
    color: #c7d2fe; font-size: 13.5px; font-weight: 700; text-align: center;
  }
  .rescue-btn:active { background: var(--accent); color: #fff; }

  /* Guide TV search cards */
  .guide-list { display: flex; flex-direction: column; gap: 10px; }
  .guide-card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    padding: 11px 12px; display: flex; flex-direction: column; gap: 7px;
  }
  .guide-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .guide-live-pill {
    font-size: 10.5px; font-weight: 700; letter-spacing: 0.03em; padding: 3px 8px; border-radius: 999px;
    background: rgba(239,68,68,0.18); color: #fca5a5; border: 1px solid rgba(239,68,68,0.45);
  }
  .guide-upcoming-pill {
    font-size: 10.5px; font-weight: 600; padding: 3px 8px; border-radius: 999px;
    background: rgba(148,163,184,0.12); color: #cbd5e1; border: 1px solid rgba(148,163,184,0.28);
  }
  .guide-time { font-size: 12px; font-weight: 600; color: #a5b4fc; }
  .guide-title { font-size: 15px; font-weight: 700; line-height: 1.3; overflow-wrap: break-word; }
  .guide-desc {
    font-size: 12.5px; color: var(--muted); line-height: 1.4;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .guide-prog { height: 4px; border-radius: 99px; background: rgba(255,255,255,0.12); overflow: hidden; }
  .guide-prog-fill { height: 100%; background: var(--danger); }
  .guide-channels { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
  .guide-chips { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin: 14px 0; }
  .guide-chip {
    min-height: 40px; padding: 0 14px; border-radius: 999px; font-size: 13px; font-weight: 600;
    background: var(--surface); border: 1px solid var(--border); color: var(--text);
  }
  .guide-chip.prime { background: var(--accent-soft); border-color: rgba(99,102,241,0.45); color: #c7d2fe; }
  .guide-chip:active { background: var(--accent); color: #fff; }
  .remote-target-pill {
    display: inline-flex; align-items: center; gap: 7px; min-height: 40px; padding: 0 14px;
    border-radius: 999px; background: var(--surface); border: 1px solid var(--border);
    font-size: 12.5px; font-weight: 600; color: var(--text);
  }
  .player-switch {
    display: grid; grid-template-columns: 1fr 1fr; gap: 4px; width: 100%;
    padding: 3px; border-radius: 10px; background: var(--surface); border: 1px solid var(--border);
  }
  .player-switch button {
    min-height: 38px; border-radius: 8px; font-size: 12.5px; font-weight: 600; color: var(--muted);
  }
  .player-switch button.active { background: var(--accent); color: #fff; }

  /* Filters bar (searchable category picker button + sort + language pills) */
  .cat-bar { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 6px; margin-bottom: 6px; }
  .cat-bar.single { grid-template-columns: 1fr; }
  .cat-select, .sort-select {
    width: 100%; min-width: 0; min-height: 44px; border-radius: 11px; padding: 0 10px;
    background-color: var(--surface); border: 1px solid var(--border); font-size: 16px; outline: none;
  }
  .cat-btn-wrap { display: flex; align-items: stretch; min-width: 0; gap: 4px; }
  .cat-picker-btn {
    flex: 1; min-width: 0; min-height: 44px; border-radius: 11px; padding: 0 11px;
    background: var(--surface); border: 1px solid var(--border);
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
    font-size: 14px; font-weight: 600; color: var(--text); text-align: left;
    transition: border-color 0.15s, background 0.15s;
  }
  .cat-picker-btn.has-filter { background: var(--accent-soft); border-color: rgba(99,102,241,0.55); color: #e0e7ff; }
  .cat-picker-btn:active { transform: scale(0.985); }
  .cat-picker-lbl { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cat-clear-btn {
    width: 40px; min-height: 44px; flex-shrink: 0; border-radius: 11px;
    background: var(--surface); border: 1px solid var(--border); color: var(--muted);
    display: grid; place-items: center; font-size: 14px;
  }
  .cat-clear-btn:active { background: var(--surface-2); color: var(--text); }

  /* Quick language & library filter chips */
  .lang-bar {
    display: flex; align-items: center; gap: 6px; margin: 0 -12px 8px; padding: 0 12px 2px;
    overflow-x: auto; overscroll-behavior-x: contain; -webkit-overflow-scrolling: touch; scrollbar-width: none;
  }
  .lang-bar::-webkit-scrollbar { display: none; }
  .lang-chip {
    flex-shrink: 0; min-height: 36px; padding: 0 11px; border-radius: 999px;
    font-size: 12.5px; font-weight: 600; white-space: nowrap;
    background: var(--surface); border: 1px solid var(--border); color: var(--muted);
    display: inline-flex; align-items: center; gap: 5px;
    transition: background 0.15s, border-color 0.15s, color 0.15s;
  }
  .lang-chip:active { transform: scale(0.96); }
  .lang-chip.active { background: var(--accent-soft); border-color: rgba(99,102,241,0.65); color: #e0e7ff; }
  .lang-chip.active-sub { background: var(--phone-soft); border-color: rgba(16,185,129,0.6); color: #a7f3d0; }
  .lang-sep { width: 1px; height: 18px; background: var(--border-strong); flex-shrink: 0; margin: 0 2px; }

  /* Searchable category list inside #catPickerSheet */
  .cat-search-inp {
    width: 100%; height: 44px; border-radius: 12px; padding: 0 12px; margin-bottom: 10px;
    background: var(--bg); border: 1px solid var(--border-strong); color: var(--text); font-size: 16px; outline: none;
  }
  .cat-search-inp:focus { border-color: var(--accent); box-shadow: 0 0 0 2px rgba(99,102,241,0.22); }
  .cat-opt-list { display: flex; flex-direction: column; gap: 6px; }
  .cat-opt {
    width: 100%; min-height: 46px; padding: 10px 12px; border-radius: 12px;
    background: var(--surface-2); border: 1px solid var(--border);
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    font-size: 14px; font-weight: 500; text-align: left; color: var(--text);
  }
  .cat-opt.active { background: var(--accent-soft); border-color: rgba(99,102,241,0.6); color: #e0e7ff; font-weight: 700; }
  .cat-opt:active { transform: scale(0.99); }
  .cat-opt-name { flex: 1; min-width: 0; overflow-wrap: break-word; }
  .cat-opt-cnt { font-size: 12px; font-weight: 600; color: var(--muted); flex-shrink: 0; }
  .cat-opt.active .cat-opt-cnt { color: #c7d2fe; }

  /* Floating Scroll-to-Top button */
  .scroll-top-btn {
    position: fixed; right: max(14px, env(safe-area-inset-right)); bottom: calc(74px + env(safe-area-inset-bottom));
    width: 44px; height: 44px; border-radius: 999px; z-index: 30;
    background: rgba(23,26,33,0.94); border: 1px solid rgba(99,102,241,0.5); color: #e0e7ff;
    display: none; place-items: center; font-size: 18px; font-weight: 700;
    box-shadow: 0 8px 24px rgba(0,0,0,0.5); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
  }
  .scroll-top-btn.show { display: grid; }
  .scroll-top-btn:active { transform: scale(0.92); background: var(--accent); color: #fff; }
  body.mini-shown .scroll-top-btn { bottom: calc(134px + env(safe-area-inset-bottom)); }
  body.kbd-open .scroll-top-btn, body.sheet-open .scroll-top-btn { display: none !important; }

  .sub-lbl { font-size: 12px; color: var(--muted); margin: 8px 0 6px; font-weight: 600; display: flex; justify-content: space-between; align-items: center; }
  .sub-lbl.lib-lbl { color: #6ee7b7; }
  .src-pill {
    display: inline-block; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 999px;
    margin-right: 5px; vertical-align: middle; letter-spacing: 0.01em;
  }
  .src-pill.biblio { background: var(--phone-soft); color: #6ee7b7; border: 1px solid rgba(16,185,129,0.42); }
  .src-pill.child { background: rgba(245,158,11,0.16); color: #fcd34d; border: 1px solid rgba(245,158,11,0.38); }

  /* Multi-IPTV source switcher bar (only shown when > 1 connection configured) */
  .source-bar {
    display: none; align-items: center; gap: 6px; margin: 0 -12px 6px; padding: 0 12px 2px;
    overflow-x: auto; overscroll-behavior-x: contain; -webkit-overflow-scrolling: touch; scrollbar-width: none;
  }
  .source-bar.show { display: flex; }
  .source-bar::-webkit-scrollbar { display: none; }
  .source-chip {
    flex-shrink: 0; min-height: 36px; padding: 0 11px; border-radius: 999px;
    font-size: 12px; font-weight: 600; white-space: nowrap;
    background: var(--surface); border: 1px solid var(--border); color: var(--muted);
    display: inline-flex; align-items: center; gap: 5px;
    transition: background 0.15s, border-color 0.15s, color 0.15s;
  }
  .source-chip:active { transform: scale(0.96); }
  .source-chip.active { background: var(--accent-soft); border-color: rgba(99,102,241,0.65); color: #e0e7ff; }
  .source-chip.active-child { background: rgba(245,158,11,0.16); border-color: rgba(245,158,11,0.6); color: #fde68a; }
  .source-chip.active-mix { background: var(--phone-soft); border-color: rgba(16,185,129,0.6); color: #a7f3d0; }
  .refresh-banner {
    display: none; align-items: center; justify-content: space-between; gap: 8px;
    padding: 8px 10px; margin-bottom: 8px; border-radius: 10px;
    background: var(--accent-soft); border: 1px solid rgba(99,102,241,0.4); font-size: 12.5px;
  }
  .refresh-banner.show { display: flex; }
  .refresh-banner button {
    min-height: 36px; padding: 0 12px; border-radius: 8px;
    background: var(--accent); color: #fff; font-weight: 600; font-size: 12.5px;
  }

  /* Responsive poster grid: 3 cols (iPhone 14/SE) → 4 cols (Plus/Pro Max) → 5–7 cols (landscape/iPad) */
  .poster-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    overflow: hidden; text-align: left; display: flex; flex-direction: column; padding: 0;
    box-shadow: var(--shadow-poster); transition: transform 0.12s ease;
  }
  .card:active { transform: scale(0.97); }
  .poster-box { position: relative; aspect-ratio: 2/3; background: #191d29; overflow: hidden; }
  .poster-box img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .poster-fallback {
    width: 100%; height: 100%; display: grid; place-items: center; padding: 8px; text-align: center;
    background: linear-gradient(135deg, #1d2233, #11141d); color: #a5b4fc; font-weight: 600; font-size: 11px;
  }
  .tag-tl {
    position: absolute; top: 5px; left: 5px; font-size: 10px; font-weight: 700;
    padding: 2px 5px; border-radius: 6px; background: rgba(11,13,18,0.82);
    backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
    color: #86efac; border: 1px solid rgba(34,197,94,0.4);
  }
  .tag-tl.next-up { color: #c7d2fe; border-color: rgba(99,102,241,0.6); background: rgba(49,46,129,0.85); }
  .tag-tr {
    position: absolute; top: 5px; right: 5px; font-size: 10px; font-weight: 700;
    padding: 2px 5px; border-radius: 6px; background: rgba(11,13,18,0.82);
    backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); color: #fcd34d;
  }
  .tag-bl {
    position: absolute; bottom: 6px; left: 5px; max-width: calc(100% - 10px);
    font-size: 9.5px; font-weight: 700; padding: 2px 6px; border-radius: 6px;
    background: rgba(11,13,18,0.86); border: 1px solid rgba(245,158,11,0.48);
    color: #fde68a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .tag-br {
    position: absolute; bottom: 6px; right: 5px;
    font-size: 9.5px; font-weight: 800; padding: 2px 5px; border-radius: 6px;
    background: rgba(11,13,18,0.88); border: 1px solid rgba(99,102,241,0.52);
    color: #c7d2fe; letter-spacing: 0.02em;
  }
  .prog-track { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgba(255,255,255,0.2); }
  .prog-fill { height: 100%; background: var(--accent); }
  .card-info { padding: 6px 7px 7px; }
  .card-title {
    font-size: 12px; font-weight: 600; line-height: 1.25;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    overflow-wrap: break-word;
  }
  .card-sub { font-size: 10.5px; color: var(--muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .card-sub.is-lib { color: #6ee7b7; font-weight: 600; }

  /* Spacious Live / Episode rows with inline 1-tap download & ⋯ drawer */
  .live-list, .ep-list { display: flex; flex-direction: column; gap: 7px; }
  .row-wrap {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px; overflow: hidden;
  }
  .row-wrap.in-sheet { background: var(--surface-2); }
  .row-head { display: flex; align-items: stretch; }
  .live-row {
    flex: 1; min-width: 0; min-height: 52px; display: flex; align-items: center; gap: 10px;
    padding: 8px 10px; text-align: left;
  }
  .live-row:active { background: rgba(255,255,255,0.04); }
  .live-logo {
    width: 44px; height: 32px; border-radius: 7px; background: #1e2330; flex-shrink: 0;
    display: grid; place-items: center; overflow: hidden; font-size: 10px; font-weight: 700; color: #a5b4fc;
  }
  .live-logo img { max-width: 90%; max-height: 85%; object-fit: contain; }
  .live-meta { flex: 1; min-width: 0; }
  .live-name { font-size: 14px; font-weight: 600; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .live-cat { font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }
  .ep-row {
    flex: 1; min-width: 0; min-height: 50px; display: flex; align-items: center; justify-content: space-between;
    gap: 8px; padding: 9px 10px; text-align: left; font-size: 13.5px; line-height: 1.3;
  }
  .ep-row:active { background: rgba(255,255,255,0.04); }
  .ep-title { flex: 1; min-width: 0; overflow-wrap: break-word; }
  .ep-meta-tags { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
  .mode-tag {
    font-size: 11px; font-weight: 700; padding: 3px 7px; border-radius: 999px; white-space: nowrap;
    background: var(--accent-soft); color: #c7d2fe;
  }
  .mode-tag.phone { background: var(--phone-soft); color: #6ee7b7; }
  .mode-tag.ok { background: rgba(34,197,94,0.16); color: #86efac; }
  .dl-inline-btn {
    width: 44px; min-height: 46px; flex-shrink: 0;
    display: grid; place-items: center; font-size: 15px; color: #c7d2fe;
    border-left: 1px solid var(--border);
  }
  .dl-inline-btn:active { background: var(--accent-soft); }
  .dl-inline-btn.done { color: #86efac; opacity: 0.85; }
  .more-btn {
    width: 44px; min-height: 46px; flex-shrink: 0;
    display: grid; place-items: center; font-size: 18px; color: var(--muted);
    border-left: 1px solid var(--border);
  }
  .more-btn:active, .more-btn.open { background: rgba(255,255,255,0.06); color: var(--text); }
  .row-drawer {
    display: none; gap: 6px; padding: 8px; border-top: 1px solid var(--border);
    background: rgba(11,13,18,0.45); flex-wrap: wrap;
  }
  .row-drawer.open { display: flex; }
  .act-mini {
    flex: 1; min-width: 80px; min-height: 44px; padding: 0 8px; border-radius: 10px;
    font-size: 12.5px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 4px;
    background: var(--surface-2); border: 1px solid var(--border); white-space: nowrap;
  }
  .act-mini.tv { background: var(--accent-soft); border-color: rgba(99,102,241,0.4); color: #c7d2fe; }
  .act-mini.phone { background: var(--phone-soft); border-color: rgba(16,185,129,0.45); color: #6ee7b7; }
  .act-mini.vlc { background: var(--vlc-soft); border-color: rgba(249,115,22,0.45); color: #fdba74; }
  .act-mini.done { background: rgba(34,197,94,0.14); border-color: rgba(34,197,94,0.4); color: #86efac; }

  .load-more {
    width: 100%; min-height: 46px; margin-top: 12px; padding: 11px; border-radius: 12px;
    background: var(--surface); border: 1px solid var(--border);
    font-size: 14px; font-weight: 600; color: #c7d2fe;
  }

  /* Season pills bar inside Series sheet */
  .season-pills {
    display: flex; gap: 6px; overflow-x: auto; -webkit-overflow-scrolling: touch;
    scrollbar-width: none; margin: 0 0 8px; padding-bottom: 2px;
  }
  .season-pills::-webkit-scrollbar { display: none; }
  .season-pill {
    flex-shrink: 0; min-height: 40px; padding: 0 13px; border-radius: 10px;
    font-size: 13px; font-weight: 600; white-space: nowrap;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--muted);
  }
  .season-pill.active { background: var(--accent); border-color: var(--accent); color: #fff; }
  .plot-clamp {
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .plot-toggle {
    font-size: 12.5px; font-weight: 600; color: #a5b4fc; padding: 4px 0 8px;
  }

  /* Compact Zero-Scroll D-Pad Remote */
  .remote-wrap {
    flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: space-evenly;
    gap: 10px; padding: 4px 2px; min-height: 0;
  }
  .dpad {
    width: clamp(180px, 31dvh, 238px); height: clamp(180px, 31dvh, 238px);
    border-radius: 999px; position: relative; flex-shrink: 0;
    background: radial-gradient(circle at center, #1b2030, #12151f);
    border: 1px solid rgba(255,255,255,0.12);
    box-shadow: inset 0 2px 14px rgba(255,255,255,0.05), 0 10px 26px rgba(0,0,0,0.45);
    touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  }
  .dpad-btn {
    position: absolute; width: 31%; height: 31%; border-radius: 999px;
    display: grid; place-items: center; color: #e2e8f0; font-size: 20px;
    background: rgba(255,255,255,0.03);
    --tx: 0px; --ty: 0px;
    transform: translate(var(--tx), var(--ty));
    touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  }
  .dpad-btn:active { background: rgba(255,255,255,0.16); transform: translate(var(--tx), var(--ty)) scale(0.92); }
  .dpad-up { top: 4%; left: 50%; --tx: -50%; }
  .dpad-down { bottom: 4%; left: 50%; --tx: -50%; }
  .dpad-left { left: 4%; top: 50%; --ty: -50%; }
  .dpad-right { right: 4%; top: 50%; --ty: -50%; }
  .dpad-ok {
    position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: 35%; height: 35%; border-radius: 999px;
    background: var(--accent); color: #fff; font-weight: 700; font-size: 17px;
    box-shadow: 0 0 24px rgba(99,102,241,0.5);
    touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  }
  .dpad-ok:active { transform: translate(-50%, -50%) scale(0.93); }
  .quick-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; width: 100%; max-width: 330px; }
  .quick-btn {
    min-height: 48px; background: var(--surface); border: 1px solid var(--border); border-radius: 13px;
    padding: 8px 6px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
    font-size: 12px; font-weight: 600; color: #cbd5e1;
  }
  .quick-btn.active { border-color: var(--accent); background: var(--accent-soft); color: #fff; }
  .quick-btn:active { background: var(--surface-2); transform: scale(0.96); }
  .tv-send-box { display: none; gap: 6px; width: 100%; max-width: 330px; }
  .tv-send-box.open { display: flex; }
  .tv-send-box input {
    flex: 1; min-width: 0; height: 44px; border-radius: 10px; padding: 0 12px;
    background: var(--surface); border: 1px solid var(--border); font-size: 16px; outline: none;
  }
  .tv-send-box button { min-width: 52px; min-height: 44px; padding: 0 14px; border-radius: 10px; background: var(--accent); color: #fff; font-size: 14px; font-weight: 600; }
  .vol-pill {
    display: grid; grid-template-columns: 1fr 1fr 1fr; width: 100%; max-width: 300px;
    background: var(--surface); border: 1px solid var(--border); border-radius: 13px; overflow: hidden;
  }
  .vol-pill button { min-height: 46px; font-size: 13.5px; font-weight: 600; }
  .vol-pill button:not(:last-child) { border-right: 1px solid var(--border); }
  .vol-pill button:active { background: var(--surface-2); }
  .vol-hint {
    font-size: 12px; color: var(--muted); text-align: center; padding: 8px 14px;
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    max-width: 300px; width: 100%;
  }

  /* Player tab (controls anchored comfortably in thumb zone) */
  .player-wrap {
    display: flex; flex-direction: column; align-items: center; gap: 8px;
    padding: 8px 2px 4px; min-height: 100%;
  }
  .player-top { display: flex; flex-direction: column; align-items: center; gap: 6px; width: 100%; }
  .player-controls { display: flex; flex-direction: column; align-items: center; gap: 10px; width: 100%; margin-top: auto; padding-top: 10px; }
  .badge {
    display: inline-block; font-size: 11.5px; padding: 4px 10px; border-radius: 999px;
    background: var(--accent-soft); color: #a5b4fc; border: 1px solid rgba(99,102,241,0.35);
    font-weight: 600;
  }
  .badge-ok { background: rgba(34,197,94,0.14); color: #86efac; border-color: rgba(34,197,94,0.35); }
  .player-title {
    font-size: 17px; font-weight: 700; text-align: center; line-height: 1.25;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .player-meta { font-size: 12.5px; color: var(--muted); text-align: center; }
  .seek-wrap { width: 100%; }
  /* Custom 44px touch sliders */
  .range {
    -webkit-appearance: none; appearance: none;
    width: 100%; height: 44px; background: transparent; cursor: pointer; touch-action: pan-x;
    margin: 0;
  }
  .range::-webkit-slider-runnable-track {
    height: 6px; border-radius: 999px; background: rgba(255,255,255,0.2);
  }
  .range::-webkit-slider-thumb {
    -webkit-appearance: none; appearance: none;
    width: 24px; height: 24px; border-radius: 999px;
    background: #fff; border: 3px solid var(--accent); margin-top: -9px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.45);
  }
  .time-row { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); margin-top: -8px; }
  .transport { display: flex; align-items: center; gap: 18px; }
  .tr-sec {
    min-height: 46px; min-width: 78px; padding: 0 12px; border-radius: 12px;
    background: var(--surface); border: 1px solid var(--border); font-size: 14px; font-weight: 600;
  }
  .tr-main {
    width: 58px; height: 58px; border-radius: 999px; background: var(--accent); color: #fff;
    font-size: 22px; display: grid; place-items: center; box-shadow: 0 0 22px rgba(99,102,241,0.5);
  }
  .vol-row { display: flex; align-items: center; gap: 8px; width: 100%; font-size: 14px; color: var(--muted); }
  .vol-row .range { flex: 1; min-width: 0; width: auto; }
  .player-actions { display: grid; grid-template-columns: repeat(2, 1fr); gap: 7px; width: 100%; }
  .act-chip {
    min-height: 44px; padding: 8px 10px; border-radius: 12px;
    background: var(--surface); border: 1px solid var(--border);
    font-size: 13px; font-weight: 600; text-align: center;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .act-chip.active { border-color: var(--accent); background: var(--accent-soft); color: #fff; }
  .act-chip.handoff { grid-column: 1 / -1; background: var(--phone-soft); border-color: rgba(16,185,129,0.45); color: #6ee7b7; }
  .act-chip.stop { color: #fca5a5; border-color: rgba(239,68,68,0.35); background: rgba(239,68,68,0.1); }
  .act-chip.stop.armed { background: var(--danger); color: #fff; border-color: var(--danger); }

  /* Edge-to-edge slim mini-player with top 2px progress bar */
  .mini {
    position: relative; padding: 6px 12px 5px; background: rgba(20,24,36,0.98);
    border-top: 1px solid rgba(99,102,241,0.38);
    display: flex; align-items: center; gap: 10px; flex-shrink: 0;
  }
  .mini.hidden { display: none; }
  .mini-prog { position: absolute; top: 0; left: 0; right: 0; height: 2px; background: rgba(255,255,255,0.08); }
  .mini-prog-fill { height: 100%; width: 0%; background: var(--accent); transition: width 0.3s linear; }
  .mini-text { flex: 1; min-width: 0; min-height: 44px; text-align: left; display: flex; flex-direction: column; justify-content: center; }
  .mini-t { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mini-s { font-size: 11.5px; color: var(--muted); }
  .mini-btn { width: 44px; height: 44px; flex-shrink: 0; border-radius: 12px; background: var(--accent); color: #fff; display: grid; place-items: center; font-size: 16px; }

  .tabbar {
    display: grid; grid-template-columns: repeat(3, 1fr);
    padding: 6px max(8px, env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left));
    background: var(--glass); backdrop-filter: saturate(180%) blur(20px); -webkit-backdrop-filter: saturate(180%) blur(20px);
    border-top: 1px solid var(--border); flex-shrink: 0;
  }
  .tab {
    min-height: 46px; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 3px; font-size: 11px; font-weight: 500; color: var(--muted); padding: 2px;
    transition: color 0.15s;
  }
  .tab.active { color: var(--accent-hover); font-weight: 600; }

  /* 3-zone sticky Bottom Sheets with smooth slide-up */
  .backdrop {
    position: fixed; inset: 0; background: rgba(0,0,0,0.72);
    display: none; align-items: flex-end; justify-content: center; z-index: 50;
    touch-action: none;
  }
  .backdrop.open { display: flex; }
  .sheet {
    width: 100%; max-width: 680px; max-height: 88dvh;
    background: #141822; border-top-left-radius: 22px; border-top-right-radius: 22px;
    border-top: 1px solid rgba(255,255,255,0.14);
    display: flex; flex-direction: column; overflow: hidden;
    transform: translateY(0); transition: transform 0.2s cubic-bezier(0.22,1,0.36,1);
  }
  .sheet-head {
    flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 10px 12px 8px 16px; border-bottom: 1px solid var(--border);
    position: relative; touch-action: none;
  }
  .sheet-head-title {
    font-size: 15px; font-weight: 700; min-width: 0; flex: 1;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .handle-bar {
    position: absolute; top: 5px; left: 50%; transform: translateX(-50%);
    width: 38px; height: 4px; border-radius: 99px; background: rgba(255,255,255,0.22);
  }
  .sheet-close-x {
    width: 44px; height: 44px; flex-shrink: 0; border-radius: 999px;
    background: var(--surface-2); border: 1px solid var(--border);
    display: grid; place-items: center; font-size: 16px; color: var(--muted);
  }
  .sheet-body {
    flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain;
    -webkit-overflow-scrolling: touch; padding: 12px 14px;
  }
  .sheet-foot {
    flex-shrink: 0; padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--border); background: #141822;
  }
  .sheet-foot .btn-primary:last-child,
  .sheet-foot .btn-hls:last-child,
  .sheet-foot .row-btns:last-child { margin-bottom: 0; }

  .btn-primary {
    width: 100%; min-height: 46px; padding: 11px 12px; border-radius: 12px; background: var(--accent); color: #fff;
    font-weight: 700; font-size: 14.5px; margin-bottom: 8px;
    display: flex; align-items: center; justify-content: center; gap: 6px;
  }
  .btn-sec {
    min-height: 44px; padding: 10px 12px; border-radius: 11px; background: var(--surface-2);
    border: 1px solid var(--border); font-size: 13.5px; font-weight: 600;
    display: flex; align-items: center; justify-content: center; gap: 6px;
  }
  .btn-sec.armed { background: rgba(99,102,241,0.25); border-color: var(--accent); color: #fff; }
  .btn-hls {
    width: 100%; min-height: 46px; padding: 10px 10px; border-radius: 12px; text-align: center;
    font-weight: 700; font-size: 13.5px;
    background: var(--phone-soft); border: 1px solid rgba(16,185,129,0.45); color: #6ee7b7;
    display: flex; align-items: center; justify-content: center; gap: 6px;
  }
  .btn-vlc {
    width: 100%; min-height: 46px; padding: 10px 10px; border-radius: 12px; text-align: center;
    text-decoration: none; font-weight: 700; font-size: 13.5px;
    background: var(--vlc-soft); border: 1px solid rgba(249,115,22,0.45); color: #fdba74;
    display: flex; align-items: center; justify-content: center; gap: 6px;
  }
  .btn-primary:active, .btn-sec:active, .btn-hls:active, .btn-vlc:active { transform: scale(0.98); }
  .detail-head { display: flex; gap: 12px; margin-bottom: 12px; }
  .detail-poster { width: 82px; aspect-ratio: 2/3; border-radius: 11px; object-fit: cover; background: #1c202c; flex-shrink: 0; }
  .detail-meta { min-width: 0; flex: 1; }
  .detail-meta h3 { margin: 0 0 5px; font-size: 16px; line-height: 1.25; }
  .detail-meta .sub { font-size: 12px; color: var(--muted); margin-bottom: 6px; line-height: 1.35; }
  .imdb-link {
    display: inline-flex; align-items: center; gap: 4px; min-height: 36px;
    font-size: 12px; font-weight: 700; padding: 0 10px; border-radius: 999px;
    background: rgba(245,197,24,0.16); color: #f5c518; border: 1px solid rgba(245,197,24,0.4);
    text-decoration: none;
  }
  .meta-line { font-size: 13px; color: var(--muted); line-height: 1.45; margin: 8px 0 0; }
  .meta-line strong { color: #cbd5e1; }
  .row-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; }

  /* Safari HLS Player Sheet (opaque cinema backdrop so header/logo never leaks at top) */
  #hlsSheet { background: #000; }
  #hlsSheet .sheet {
    max-height: calc(100dvh - env(safe-area-inset-top));
    padding-left: env(safe-area-inset-left);
    padding-right: env(safe-area-inset-right);
  }
  .hls-video-box { position: relative; margin-bottom: 8px; border-radius: 12px; overflow: hidden; background: #000; }
  .hls-video { width: 100%; max-height: 38dvh; display: block; background: #000; }
  @media (orientation: landscape) and (max-height: 520px) {
    #hlsSheet .sheet { max-height: 100dvh; border-radius: 0; }
    .hls-video { max-height: 74dvh; }
  }
  .hls-play-overlay {
    position: absolute; inset: 0; display: none; place-items: center;
    background: rgba(0,0,0,0.45);
  }
  .hls-play-overlay.show { display: grid; }
  .hls-play-overlay button {
    min-height: 52px; padding: 0 22px; border-radius: 999px;
    background: var(--phone); color: #052e16; font-weight: 800; font-size: 15px;
    box-shadow: 0 6px 24px rgba(0,0,0,0.55);
  }
  .hls-note {
    margin: 0 0 8px; padding: 9px 11px; border-radius: 10px; font-size: 12.5px; line-height: 1.4;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--muted); text-align: center;
  }
  .hls-note.err { border-color: rgba(239,68,68,0.45); color: #fca5a5; }
  .hls-seek-lbl { font-size: 11.5px; color: var(--muted); margin-bottom: 2px; display: flex; justify-content: space-between; align-items: center; }
  .hls-jump-row { display: flex; gap: 8px; margin: 6px 0 10px; }
  .hls-jump-row button { flex: 1; min-height: 44px; }
  .hls-audio-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-size: 13px; color: var(--muted); }
  .hls-audio-row select { flex: 1; }

  .vlc-details { margin-top: 8px; font-size: 12px; color: var(--muted); }
  .vlc-details summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-weight: 600; }
  .vlc-url-box {
    margin: 6px 0; padding: 8px 10px; border-radius: 10px;
    background: var(--surface-2); border: 1px solid var(--border);
    font-size: 11px; color: var(--muted); word-break: break-all; font-family: ui-monospace, monospace;
  }

  .ref-status {
    margin: 0 0 10px; padding: 10px 12px; border-radius: 12px; font-size: 13px; line-height: 1.4;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--muted);
  }
  .ref-status.ok { border-color: rgba(34,197,94,0.35); color: #86efac; }
  .ref-status.err { border-color: rgba(239,68,68,0.35); color: #fca5a5; }

  .pwr-btn {
    width: 100%; min-height: 48px; padding: 12px 14px; border-radius: 13px; margin-bottom: 8px;
    background: var(--surface-2); border: 1px solid var(--border);
    display: flex; align-items: center; gap: 10px; font-size: 14.5px; font-weight: 600;
  }
  .pwr-btn.sleep { background: rgba(99,102,241,0.16); border-color: rgba(99,102,241,0.4); }
  .pwr-btn.shutdown { background: var(--danger-soft); border-color: rgba(239,68,68,0.4); color: #fecaca; }
  .confirm-box {
    margin: 10px 0 4px; padding: 13px; border-radius: 14px;
    background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.4); text-align: center;
  }
  .confirm-box p { margin: 0 0 10px; font-size: 14px; font-weight: 600; }
  .confirm-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .btn-cancel { min-height: 44px; padding: 10px; border-radius: 10px; background: var(--surface-2); font-weight: 600; font-size: 14px; }
  .btn-confirm { min-height: 44px; padding: 10px; border-radius: 10px; background: var(--danger); color: #fff; font-weight: 600; font-size: 14px; }

  /* Toast pinned to TOP so it never overlaps mini-player or sheet footers */
  .toast {
    position: fixed; left: 50%; top: calc(env(safe-area-inset-top) + 10px); transform: translateX(-50%);
    background: rgba(20,24,34,0.96); border: 1px solid rgba(99,102,241,0.55);
    color: var(--text); padding: 10px 14px; border-radius: 12px; font-size: 13px; font-weight: 500;
    z-index: 90; max-width: 92vw; text-align: center; display: none; pointer-events: none;
    box-shadow: 0 10px 30px rgba(0,0,0,0.55);
  }
  .toast.show { display: block; }
  .empty { text-align: center; color: var(--muted); font-size: 14px; padding: 28px 14px; line-height: 1.5; }
  .loading-fade { opacity: 0.55; transition: opacity 0.15s; }

  /* --- Responsive breakpoints: iPhone Plus / Pro Max (412px+), Landscape (640px+), iPad (880px+) --- */
  @media (min-width: 412px) {
    .poster-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
    .detail-poster { width: 98px; }
    .card-title { font-size: 12px; }
  }
  @media (min-width: 640px) {
    .panel { padding: 4px max(18px, env(safe-area-inset-right)) 16px max(18px, env(safe-area-inset-left)); }
    .header { padding-left: max(18px, env(safe-area-inset-left)); padding-right: max(18px, env(safe-area-inset-right)); }
    .pills-wrap, .source-bar, .lang-bar { margin-left: 0; margin-right: 0; padding-left: 0; padding-right: 0; }
    .pills-wrap::after { display: none; }
    .search-sticky { margin-left: -18px; margin-right: -18px; padding-left: 18px; padding-right: 18px; }
    .poster-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 11px; }
    .live-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .guide-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .cat-bar { grid-template-columns: minmax(220px, 1.4fr) minmax(160px, 0.9fr); max-width: 560px; }
    .card-title { font-size: 12.5px; }
    .detail-poster { width: 112px; }
    .player-wrap { max-width: 520px; margin: 0 auto; }
  }
  @media (min-width: 720px) and (min-height: 580px) {
    .backdrop { align-items: center; padding: 20px; }
    .sheet { border-radius: 22px; border: 1px solid rgba(255,255,255,0.14); max-height: 84dvh; }
    #hlsSheet { padding: 0; align-items: flex-end; }
  }
  @media (min-width: 880px) {
    .poster-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
    .cat-opt-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  }
  @media (min-width: 1060px) {
    .poster-grid { grid-template-columns: repeat(7, minmax(0, 1fr)); }
    .live-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
  /* Compact chrome in phone landscape so maximum vertical area stays for catalog browsing */
  @media (orientation: landscape) and (max-height: 500px) {
    .header { padding-top: calc(env(safe-area-inset-top) + 3px); padding-bottom: 3px; }
    .brand { font-size: 16px; min-height: 34px; }
    .cast-pill, .icon-btn { min-height: 34px; height: 34px; }
    .icon-btn { width: 34px; }
    .search-sticky { padding-top: 2px; padding-bottom: 4px; margin-bottom: 5px; }
    .search-input { height: 38px; }
    .search-clear { height: 38px; }
    .pill { min-height: 34px; font-size: 12.5px; }
    .tabbar { padding-top: 3px; padding-bottom: calc(4px + env(safe-area-inset-bottom)); }
    .tab { flex-direction: row; gap: 6px; min-height: 36px; font-size: 12px; }
    .mini { padding: 3px 12px; }
    .mini-text { min-height: 36px; }
    .mini-btn { width: 36px; height: 36px; }
    .scroll-top-btn { bottom: calc(52px + env(safe-area-inset-bottom)); }
    body.mini-shown .scroll-top-btn { bottom: calc(98px + env(safe-area-inset-bottom)); }
  }
</style>
</head>
<body>
  <header class="header">
    <button type="button" class="brand" id="brandReconnect" aria-label="Reconnecter TV2026">
      <span class="dot" id="connDot"></span>
      <span>TV2026</span>
      <span class="status-txt" id="connTxt">Hors ligne</span>
    </button>
    <div class="header-actions">
      <button type="button" class="cast-pill mode-pc" id="openTarget" aria-label="Choisir l’écran de lecture">
        <svg class="svg-ico svg-ico-sm" viewBox="0 0 24 24"><path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><path d="M2 12a9 9 0 0 1 8 8"/><path d="M2 16a5 5 0 0 1 4 4"/><line x1="2" y1="20" x2="2.01" y2="20"/></svg>
        <span id="castPillLabel">PC</span>
        <span class="tv-dot" id="tizenDot"></span>
        <svg class="svg-ico svg-ico-sm" style="width:13px;height:13px;opacity:0.65" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <button type="button" class="icon-btn" id="openFeedback" aria-label="Envoyer un retour ou signaler un bug">
        <svg class="svg-ico" viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z"/></svg>
      </button>
      <button type="button" class="icon-btn" id="openRefresh" aria-label="Mettre à jour les catalogues">
        <span id="refreshIco"><svg class="svg-ico" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg></span>
      </button>
      <button type="button" class="icon-btn power" id="openPower" aria-label="Alimentation du PC">
        <svg class="svg-ico" viewBox="0 0 24 24"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
      </button>
    </div>
  </header>

  <main class="panels">
    <!-- Tab 1: Catalogue (scrollable pills + sticky search + scope chips so iOS keyboard never drops) -->
    <section class="panel active" id="tabBrowse" aria-label="Catalogue">
      <div class="a2hs-tip" id="a2hsTip">
        <span>📲 <strong>Créer l’app sur l’iPhone :</strong> touchez <strong>Partager</strong> puis <strong>Sur l’écran d’accueil</strong>.</span>
        <button type="button" id="a2hsDismiss" aria-label="Masquer l’astuce">✕</button>
      </div>
      <div class="pills-wrap">
        <div class="pills" id="sectionPills" role="tablist" aria-label="Sections">
          <button type="button" class="pill" data-sec="resume">Reprendre</button>
          <button type="button" class="pill" data-sec="movies">Films</button>
          <button type="button" class="pill" data-sec="series">Séries</button>
          <button type="button" class="pill" data-sec="live">Direct</button>
          <button type="button" class="pill active" data-sec="library">Bibliothèque</button>
          <button type="button" class="pill" data-sec="favorites">Favoris</button>
          <button type="button" class="pill" data-sec="guide"><svg class="svg-ico svg-ico-sm" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>Guide TV</button>
        </div>
      </div>
      <div class="source-bar" id="sourceBar" aria-label="Source IPTV"></div>
      <div class="search-sticky">
        <form class="search-wrap" id="searchForm" autocomplete="off">
          <span class="search-ico"><svg class="svg-ico svg-ico-sm" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
          <input class="search-input" id="searchInput" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Rechercher dans ma bibliothèque…" />
          <button type="button" class="search-clear" id="searchClear" aria-label="Effacer la recherche">✕</button>
        </form>
        <div class="scope-chips" id="scopeChips" aria-label="Filtrer les résultats"></div>
        <div class="recent-box" id="recentSearches"></div>
      </div>
      <div class="refresh-banner" id="refreshBanner">
        <span>Catalogue mis à jour</span>
        <button type="button" id="refreshBannerBtn">Actualiser</button>
      </div>
      <div id="browseFilters"></div>
      <div id="browseResults"></div>
    </section>

    <!-- Tab 2: D-Pad Remote (always mounted, zero vertical scroll) -->
    <section class="panel panel-flex" id="tabRemote" aria-label="Télécommande">
      <div class="remote-wrap">
        <button type="button" class="remote-target-pill" id="remoteTargetBtn"><span class="tv-dot" id="remoteTizenDot"></span><span id="remoteTargetTxt">Pilotage : 🖥 PC</span></button>
        <div class="dpad" id="dpad">
          <button type="button" class="dpad-btn dpad-up" data-nav="up" aria-label="Haut">▲</button>
          <button type="button" class="dpad-btn dpad-down" data-nav="down" aria-label="Bas">▼</button>
          <button type="button" class="dpad-btn dpad-left" data-nav="left" aria-label="Gauche">◀</button>
          <button type="button" class="dpad-btn dpad-right" data-nav="right" aria-label="Droite">▶</button>
          <button type="button" class="dpad-ok" data-nav="ok">OK</button>
        </div>
        <div class="quick-row">
          <button type="button" class="quick-btn" data-nav="back"><span style="font-size:17px">←</span>Retour</button>
          <button type="button" class="quick-btn" data-nav="home"><span style="font-size:17px">⌂</span>Accueil</button>
          <button type="button" class="quick-btn" id="toggleTvKbd"><span style="font-size:17px">⌨</span>Clavier TV</button>
        </div>
        <form class="tv-send-box" id="tvSearchForm">
          <input id="tvQ" type="search" enterkeyhint="send" autocomplete="off" placeholder="Envoyer un texte à la TV…" />
          <button type="submit">OK</button>
        </form>
        <div class="vol-pill" id="remoteVolPill">
          <button type="button" id="vDown">Vol −</button>
          <button type="button" id="vMute">🔊 Son</button>
          <button type="button" id="vUp">Vol +</button>
        </div>
        <div class="vol-hint" id="remoteVolHint" style="display:none">Volume : télécommande TV ou barre de son</div>
      </div>
    </section>

    <!-- Tab 3: Active Player controls -->
    <section class="panel panel-flex" id="tabPlayer" aria-label="Lecture"></section>
  </main>

  <div class="mini hidden" id="mini">
    <div class="mini-prog"><div class="mini-prog-fill" id="miniProgFill"></div></div>
    <button type="button" class="mini-text" id="miniOpen">
      <div class="mini-t" id="miniTitle"></div>
      <div class="mini-s" id="miniSub"></div>
    </button>
    <button type="button" class="mini-btn" id="miniToggle" aria-label="Lecture / Pause">⏸</button>
  </div>

  <nav class="tabbar" aria-label="Navigation">
    <button type="button" class="tab active" data-tab="browse">
      <svg class="svg-ico svg-ico-lg" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
      <span>Catalogue</span>
    </button>
    <button type="button" class="tab" data-tab="remote">
      <svg class="svg-ico svg-ico-lg" viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="3"/><circle cx="12" cy="9" r="2.5"/><line x1="10" y1="16" x2="14" y2="16"/></svg>
      <span>Télécommande</span>
    </button>
    <button type="button" class="tab" data-tab="player">
      <svg class="svg-ico svg-ico-lg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor" stroke="none"/></svg>
      <span>Lecture</span>
    </button>
  </nav>

  <!-- Target Screen Picker Sheet (Apple TV / AirPlay style) -->
  <div class="backdrop" id="targetSheet">
    <div class="sheet">
      <div class="sheet-head" data-swipe-close="targetSheet">
        <div class="handle-bar"></div>
        <div class="sheet-head-title">Écran de lecture</div>
        <button type="button" class="sheet-close-x" data-close-sheet aria-label="Fermer">✕</button>
      </div>
      <div class="sheet-body">
        <div class="target-list" role="group" aria-label="Écran de lecture">
          <button type="button" class="target-opt" id="targetSamsung" data-target="samsung">
            <span class="target-opt-ico"><svg class="svg-ico" viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="18" x2="12" y2="21"/></svg></span>
            <span class="target-opt-meta">
              <span class="target-opt-title">TV Samsung <span class="tv-dot" id="targetSheetTizenDot"></span></span>
              <span class="target-opt-sub" id="targetSamsungSub">Hors ligne — ouvrez TV2026 sur la TV</span>
            </span>
            <span class="target-opt-check">✓</span>
          </button>
          <button type="button" class="target-opt" id="targetPc" data-target="pc">
            <span class="target-opt-ico"><svg class="svg-ico" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg></span>
            <span class="target-opt-meta">
              <span class="target-opt-title">PC</span>
              <span class="target-opt-sub">Application TV2026 sur l’ordinateur</span>
            </span>
            <span class="target-opt-check">✓</span>
          </button>
          <button type="button" class="target-opt" id="targetPhone" data-target="phone">
            <span class="target-opt-ico"><svg class="svg-ico" viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="11" y1="18" x2="13" y2="18"/></svg></span>
            <span class="target-opt-meta">
              <span class="target-opt-title">Cet iPhone</span>
              <span class="target-opt-sub">Lecture directe ici (Safari ou VLC)</span>
            </span>
            <span class="target-opt-check">✓</span>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- Detail Sheet (Movies, Series, Library, Resume Episode) -->
  <div class="backdrop" id="detailSheet">
    <div class="sheet">
      <div class="sheet-head" data-swipe-close="detailSheet">
        <div class="handle-bar"></div>
        <div class="sheet-head-title" id="detailTitle">Fiche</div>
        <button type="button" class="sheet-close-x" data-close-sheet aria-label="Fermer">✕</button>
      </div>
      <div class="sheet-body" id="detailBody"></div>
      <div class="sheet-foot" id="detailFoot" style="display:none"></div>
    </div>
  </div>

  <!-- Built-in Safari HLS Player Sheet -->
  <div class="backdrop" id="hlsSheet">
    <div class="sheet">
      <div class="sheet-head" data-swipe-close="hlsSheet">
        <div class="handle-bar"></div>
        <div class="sheet-head-title" id="hlsTitle">Lecture sur cet iPhone</div>
        <button type="button" class="sheet-close-x" data-close-sheet aria-label="Fermer">✕</button>
      </div>
      <div class="sheet-body">
        <div style="text-align:center;margin-bottom:8px"><span class="badge" id="hlsBadge">Préparation…</span></div>
        <div class="hls-note" id="hlsStatus" style="display:none"></div>
        <div class="hls-video-box">
          <video id="hlsVideo" class="hls-video" controls playsinline webkit-playsinline preload="auto"></video>
          <div class="hls-play-overlay" id="hlsPlayOverlay">
            <button type="button" id="hlsOverlayBtn">▶ Lancer la lecture</button>
          </div>
        </div>
        <div class="hls-jump-row" style="margin-top:0">
          <button type="button" class="btn-sec" id="hlsFsBtn">⛶ Plein écran</button>
        </div>
        <div id="hlsSeekWrap" style="display:none">
          <div class="hls-seek-lbl"><span>Aller à un moment</span><span id="hlsTimeSummary">00:00 / 00:00</span></div>
          <input type="range" class="range" id="hlsSeekBar" min="0" max="1" value="0" aria-label="Position dans la vidéo" />
          <div class="hls-jump-row">
            <button type="button" class="btn-sec" id="hlsBack15">−15s</button>
            <button type="button" class="btn-sec" id="hlsFwd30">+30s</button>
          </div>
        </div>
        <div class="hls-audio-row" id="hlsAudioWrap" style="display:none">
          <span>🎵 Audio :</span>
          <select class="cat-select" id="hlsAudioSel" aria-label="Piste audio"></select>
        </div>
        <button type="button" class="btn-primary" id="hlsNextEpBtn" style="display:none;margin-bottom:8px">⏭ Épisode suivant</button>
        <button type="button" class="btn-sec" id="hlsRetryBtn" style="display:none;width:100%;margin-bottom:8px">↻ Réessayer</button>
      </div>
      <div class="sheet-foot">
        <div class="row-btns" style="margin-bottom:0">
          <button type="button" class="btn-vlc" id="hlsSwitchVlc">Ouvrir dans VLC</button>
          <button type="button" class="btn-sec" data-close-sheet>⏹ Fermer</button>
        </div>
      </div>
    </div>
  </div>

  <!-- VLC Helper Sheet -->
  <div class="backdrop" id="vlcSheet">
    <div class="sheet">
      <div class="sheet-head" data-swipe-close="vlcSheet">
        <div class="handle-bar"></div>
        <div class="sheet-head-title" id="vlcTitle">Ouvrir dans VLC</div>
        <button type="button" class="sheet-close-x" data-close-sheet aria-label="Fermer">✕</button>
      </div>
      <div class="sheet-body">
        <div style="text-align:center;margin-bottom:10px"><span class="badge" id="vlcBadge"></span></div>
        <a class="btn-vlc" id="vlcOpenLink" href="#" style="margin-bottom:8px">▶ Ouvrir dans VLC</a>
        <button type="button" class="btn-primary" id="vlcNextEpBtn" style="display:none;margin-bottom:8px">⏭ Épisode suivant dans VLC</button>
        <button type="button" class="btn-sec" style="width:100%" id="vlcCopyBtn">📋 Copier le lien réseau</button>
        <details class="vlc-details">
          <summary>Aide & lien réseau brut</summary>
          <p style="margin:4px 0 6px;line-height:1.4">
            Nécessite l’application gratuite <strong>VLC for Mobile</strong>. Si VLC ne s’ouvre pas automatiquement, collez le lien ci-dessous dans VLC → Réseau → Ouvrir un flux réseau.
          </p>
          <div class="vlc-url-box" id="vlcUrlTxt"></div>
        </details>
      </div>
      <div class="sheet-foot">
        <button type="button" class="btn-sec" style="width:100%" data-close-sheet>Fermer</button>
      </div>
    </div>
  </div>

  <!-- Feedback Sheet (voluntary bug / sync / idea report -> GitHub Issues via relay) -->
  <div class="backdrop" id="feedbackSheet">
    <div class="sheet">
      <div class="sheet-head" data-swipe-close="feedbackSheet">
        <div class="handle-bar"></div>
        <div class="sheet-head-title">Envoyer un retour</div>
        <button type="button" class="sheet-close-x" data-close-sheet aria-label="Fermer">✕</button>
      </div>
      <div class="sheet-body">
        <p style="margin:0 0 12px;font-size:13px;color:var(--muted);line-height:1.4">
          Signalez un bug, un décalage son/image ou une idée — aucun compte requis, aucun identifiant IPTV envoyé.
        </p>
        <form id="fbForm" style="display:flex;flex-direction:column;gap:10px">
          <div style="display:flex;flex-wrap:wrap;gap:6px" id="fbCats">
            <button type="button" class="pill active" data-fb-cat="bug">🐛 Bug</button>
            <button type="button" class="pill" data-fb-cat="sync">🔊 Décalage son</button>
            <button type="button" class="pill" data-fb-cat="feature">💡 Idée</button>
            <button type="button" class="pill" data-fb-cat="other">💬 Autre</button>
          </div>
          <input id="fbTitle" type="text" maxlength="120" placeholder="Résumé court (optionnel)" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--surface-sunken,#0b0d12);color:var(--text);font-size:16px" />
          <textarea id="fbMessage" rows="4" maxlength="4000" required placeholder="Décrivez ce qui s’est passé (chaîne/film, TV ou iPhone)…" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--surface-sunken,#0b0d12);color:var(--text);font-size:16px;font-family:inherit;resize:vertical"></textarea>
          <label style="display:flex;align-items:flex-start;gap:8px;font-size:12px;color:var(--muted);line-height:1.35">
            <input id="fbLogs" type="checkbox" checked style="margin-top:2px;width:16px;height:16px" />
            <span>Joindre les 30 dernières lignes du journal PC (identifiants et URLs masqués).</span>
          </label>
          <div id="fbStatus" style="display:none;padding:10px 12px;border-radius:10px;font-size:13px;line-height:1.4"></div>
          <button type="submit" class="btn-primary" id="fbSubmit" style="width:100%">Envoyer le retour</button>
        </form>
      </div>
      <div class="sheet-foot">
        <button type="button" class="btn-sec" style="width:100%" data-close-sheet>Fermer</button>
      </div>
    </div>
  </div>

  <!-- Refresh Sheet -->
  <div class="backdrop" id="refreshSheet">
    <div class="sheet">
      <div class="sheet-head" data-swipe-close="refreshSheet">
        <div class="handle-bar"></div>
        <div class="sheet-head-title">Mettre à jour les catalogues</div>
        <button type="button" class="sheet-close-x" data-close-sheet aria-label="Fermer">✕</button>
      </div>
      <div class="sheet-body">
        <p style="margin:0 0 10px;font-size:13px;color:var(--muted);line-height:1.4">
          Récupère les nouveaux titres depuis votre fournisseur (1 connexion séquentielle).
        </p>
        <div id="refreshStatusBox" class="ref-status" style="display:none"></div>
        <button type="button" class="btn-primary" data-ref="all">↻ Tout mettre à jour</button>
        <div class="row-btns">
          <button type="button" class="btn-sec" data-ref="movie">🎬 Films</button>
          <button type="button" class="btn-sec" data-ref="series">📺 Séries</button>
        </div>
        <div class="row-btns">
          <button type="button" class="btn-sec" data-ref="live">📡 Direct (TV)</button>
          <button type="button" class="btn-sec" data-ref="guide" id="refGuideBtn">📅 Guide TV</button>
        </div>
      </div>
      <div class="sheet-foot">
        <button type="button" class="btn-sec" style="width:100%" data-close-sheet>Fermer</button>
      </div>
    </div>
  </div>

  <!-- Power Sheet -->
  <div class="backdrop" id="powerSheet">
    <div class="sheet">
      <div class="sheet-head" data-swipe-close="powerSheet">
        <div class="handle-bar"></div>
        <div class="sheet-head-title">Alimentation du PC</div>
        <button type="button" class="sheet-close-x" data-close-sheet aria-label="Fermer">✕</button>
      </div>
      <div class="sheet-body" id="powerBody">
        <button type="button" class="pwr-btn" data-pwr="quit">🚪 Quitter TV2026</button>
        <button type="button" class="pwr-btn sleep" data-pwr="sleep" id="pwrSleep">🌙 Mettre le PC en veille</button>
        <button type="button" class="pwr-btn shutdown" data-pwr="shutdown" id="pwrShutdown">⏻ Éteindre le PC</button>
        <p id="pwrHint" style="display:none;margin:4px 0 8px;font-size:12.5px;color:var(--muted);text-align:center">
          Veille et extinction disponibles uniquement sous Windows.
        </p>
        <div class="confirm-box" id="pwrConfirm" style="display:none">
          <p id="pwrConfirmTxt"></p>
          <div class="confirm-btns">
            <button type="button" class="btn-cancel" id="pwrCancel">Annuler</button>
            <button type="button" class="btn-confirm" id="pwrDo">Confirmer</button>
          </div>
        </div>
      </div>
      <div class="sheet-foot">
        <button type="button" class="btn-sec" style="width:100%" data-close-sheet>Fermer</button>
      </div>
    </div>
  </div>

  <div class="toast" id="toast" role="status" aria-live="polite"></div>
  <button type="button" class="scroll-top-btn" id="scrollTopBtn" aria-label="Revenir en haut">↑</button>

  <!-- Searchable Category Picker Sheet -->
  <div class="backdrop" id="catPickerSheet">
    <div class="sheet">
      <div class="sheet-head" data-swipe-close="catPickerSheet">
        <div class="handle-bar"></div>
        <div class="sheet-head-title" id="catPickerTitle">Choisir une catégorie</div>
        <button type="button" class="sheet-close-x" data-close-sheet aria-label="Fermer">✕</button>
      </div>
      <div class="sheet-body">
        <input type="search" class="cat-search-inp" id="catFilterInput" inputmode="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Filtrer les catégories…" aria-label="Filtrer les catégories" />
        <div class="cat-opt-list" id="catPickerList"></div>
      </div>
    </div>
  </div>

<script${nonceAttr}>
// Clean ephemeral ?pair=... from the URL bar once iOS standalone WebClip has opened.
if (location.search && location.search.indexOf('pair=') !== -1) {
  try { history.replaceState(null, '', '/'); } catch {}
}

const isStandalonePwa = () =>
  Boolean(window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches);

const TARGET_TTL_MS = 4 * 60 * 60 * 1000;
const savedTargetInfo = (() => {
  try {
    const saved = localStorage.getItem('tv2026_target');
    const ts = Number(localStorage.getItem('tv2026_target_ts') || '0');
    const valid = saved === 'samsung' || saved === 'pc' || saved === 'phone';
    const fresh = valid && ts > 0 && Date.now() - ts < TARGET_TTL_MS;
    return { target: valid ? saved : 'pc', explicit: fresh };
  } catch { return { target: 'pc', explicit: false }; }
})();

const S = {
  connected: true,
  canPowerOff: false,
  hlsAvailable: false,
  guideAvailable: true,
  targetExplicit: savedTargetInfo.explicit,
  target: savedTargetInfo.target,
  remoteTarget: null,
  playerView: null,
  pendingLaunch: null,
  pcPayload: null,
  lastSamsungPayload: null,
  tizen: {
    online: false,
    lastSeenAt: null,
    player: { active: false, state: 'idle', title: '', live: false, local: false, positionSecs: 0, durationSecs: 0, audioTrack: null, subtitleTrack: null, payload: null }
  },
  hls: null,
  vlcNext: null,
  tab: 'browse',
  section: 'library',
  userPickedSection: false,
  search: '',
  searchTimer: null,
  searchRes: null,
  searchScopeOverride: null, // null = follow S.section, or 'all'
  searchPage: 1,
  searchLoadingMore: false,
  searchQueryFetched: '',
  searchScopeFetched: '',
  searchSourceFetched: '',
  searchInputFocused: false,
  connections: [],
  sourceScope: 'master',
  sourceScopeInitialized: false,
  guideRes: null,
  guideLoading: false,
  guideError: null,
  selectedCat: '',
  lang: { movies: '', series: '' },
  subFr: { movies: false, series: false },
  searchLang: '',
  searchSubFr: false,
  libFilter: 'all',
  libSort: 'recent',
  sort: { movies: 'addedAt:desc', series: 'lastModified:desc', live: 'number:asc' },
  page: 1,
  browse: { categories: [], items: [], total: 0, loading: false },
  library: null,
  resume: null,
  favorites: null,
  counts: null,
  player: { state: 'idle', positionSecs: 0, durationSecs: null, volume: 100, muted: false, fullscreen: false, source: null, title: null, audioTrack: null, recording: false },
  refresh: { running: false, target: null, step: null, summary: null, error: null, finishedAt: null },
  pendingPower: null
};

const SORT_OPTIONS = {
  movies: [['addedAt:desc','Récents'],['name:asc','Titre A→Z'],['rating:desc','Mieux notés'],['year:desc','Par année']],
  series: [['lastModified:desc','Récents'],['name:asc','Titre A→Z'],['rating:desc','Mieux notées'],['year:desc','Par année']],
  live: [['number:asc','Ordre'],['name:asc','Nom A→Z']]
};
const LANG_OPTIONS = [['','Toutes'],['fr','VF'],['vo','VO'],['multi','Multi']];

const SECTION_PLACEHOLDERS = {
  resume: 'Chercher dans Reprendre…',
  movies: 'Chercher un film…',
  series: 'Chercher une série…',
  live: 'Chercher une chaîne en direct…',
  favorites: 'Chercher dans mes favoris…',
  library: 'Chercher dans ma bibliothèque…',
  guide: 'Match, film, chaîne (ex : ce soir, TF1)…'
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normText = (s) => String(s ?? '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const matchesQuery = (text, q) => {
  const words = normText(q).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = normText(text);
  return words.every((w) => hay.includes(w));
};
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
const fmtDur = (sec) => {
  if (!sec || sec <= 0) return '';
  const m = Math.round(sec / 60), h = Math.floor(m / 60), r = m % 60;
  return h > 0 ? h + 'h' + String(r).padStart(2, '0') : m + ' min';
};
const canNativeHls = () => {
  const v = $('hlsVideo');
  return Boolean(v && (v.canPlayType('application/vnd.apple.mpegurl') || v.canPlayType('application/x-mpegURL')));
};

/* --- Recent searches (localStorage, max 6) --- */
function getRecentSearches() {
  try {
    const raw = JSON.parse(localStorage.getItem('tv2026_recent_q') || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' && x.trim().length >= 2).slice(0, 6) : [];
  } catch { return []; }
}
function addRecentSearch(q) {
  const clean = String(q || '').trim();
  if (clean.length < 2) return;
  const list = [clean, ...getRecentSearches().filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
  try { localStorage.setItem('tv2026_recent_q', JSON.stringify(list)); } catch {}
}
function clearRecentSearches() {
  try { localStorage.removeItem('tv2026_recent_q'); } catch {}
  renderRecentSearches();
}
function renderRecentSearches() {
  const box = $('recentSearches');
  if (!box) return;
  const q = S.search.trim();
  const list = getRecentSearches();
  if (!S.searchInputFocused || q || !list.length) {
    box.classList.remove('show');
    box.innerHTML = '';
    return;
  }
  box.innerHTML = '<div class="recent-lbl"><span>Recherches récentes</span><button type="button" class="recent-clear" id="clearRecentBtn">Effacer</button></div>' +
    list.map((term) => '<button type="button" class="recent-chip" data-recent-q="' + esc(term) + '">' + esc(term) + '</button>').join('');
  box.classList.add('show');
  if ($('clearRecentBtn')) $('clearRecentBtn').onmousedown = (e) => { e.preventDefault(); clearRecentSearches(); };
  box.querySelectorAll('[data-recent-q]').forEach((b) => {
    b.onmousedown = (e) => {
      e.preventDefault();
      const term = b.dataset.recentQ || '';
      S.search = term;
      $('searchInput').value = term;
      $('searchClear').classList.add('visible');
      S.searchInputFocused = false;
      renderRecentSearches();
      $('searchInput').blur();
      triggerActiveSearch(term);
    };
  });
}

let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

async function req(url, opts = {}) {
  const timeoutMs = opts.timeoutMs || 12000;
  const ctrl = new AbortController();
  const externalSignal = opts.signal;
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener('abort', () => ctrl.abort(), { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const fetchOpts = { ...opts, signal: ctrl.signal };
    delete fetchOpts.timeoutMs;
    const r = await fetch(url, fetchOpts);
    if (r.status === 401) { location.reload(); throw new Error('Appairage requis'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
    return data;
  } catch (e) {
    if (externalSignal?.aborted) throw e;
    if (e && e.name === 'AbortError') throw new Error('Délai dépassé — vérifiez le Wi-Fi et que TV2026 est ouvert.');
    if (e instanceof TypeError) throw new Error('PC injoignable — vérifiez le Wi-Fi et que TV2026 est ouvert.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
const post = (url, body, opts = {}) => req(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  ...opts
});

async function withBusy(btn, fn) {
  if (btn && btn.disabled) return;
  if (btn) btn.disabled = true;
  try { return await fn(); }
  finally { if (btn) btn.disabled = false; }
}

function isPcPlayerActive() {
  return ['loading', 'reconnecting', 'playing', 'paused'].includes(S.player.state);
}
function isSamsungPlayerActive() {
  return Boolean(S.tizen && S.tizen.online && S.tizen.player && S.tizen.player.active);
}
function getActivePlayerScreen() {
  const sOn = isSamsungPlayerActive();
  const pOn = isPcPlayerActive();
  if (sOn && pOn) return S.playerView === 'pc' ? 'pc' : 'samsung';
  if (sOn) return 'samsung';
  if (pOn) return 'pc';
  return null;
}
function getRemoteNavScreen() {
  if (S.remoteTarget === 'samsung' || S.remoteTarget === 'pc') return S.remoteTarget;
  if (S.target === 'samsung' || (S.target === 'phone' && S.tizen.online)) return 'samsung';
  return 'pc';
}
function fmtGuideSlot(startSecs, endSecs) {
  const start = new Date(startSecs * 1000);
  const end = new Date(endSecs * 1000);
  const now = new Date();
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  let day = '';
  if (sameDay(start, now)) day = 'Aujourd’hui';
  else if (sameDay(start, tomorrow)) day = 'Demain';
  else day = start.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' });
  return day + ' ' + hhmm(start) + ' – ' + hhmm(end);
}
function fmtShortHour(startSecs) {
  const d = new Date(startSecs * 1000);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/* --- iOS visualViewport keyboard adaptation --- */
if (window.visualViewport) {
  const syncVp = () => {
    const h = Math.round(window.visualViewport.height);
    document.documentElement.style.setProperty('--app-h', h + 'px');
    const kbd = window.innerHeight - h > 140;
    document.body.classList.toggle('kbd-open', kbd);
  };
  window.visualViewport.addEventListener('resize', syncVp);
  syncVp();
}

/* --- Resilient SSE with ping watchdog + visibilitychange / pageshow / online --- */
let sse = null;
let lastSseActivity = 0;

function clearPendingIfStarted() {
  if (!S.pendingLaunch) return;
  const active = getActivePlayerScreen();
  if (active === S.pendingLaunch.target || Date.now() >= S.pendingLaunch.until) {
    S.pendingLaunch = null;
  }
}

function connectSse() {
  if (sse) {
    try { sse.close(); } catch {}
    sse = null;
  }
  const es = new EventSource('/events');
  sse = es;
  const markAlive = () => { lastSseActivity = Date.now(); if (!S.connected) { S.connected = true; updateConn(); } };
  es.onopen = markAlive;
  es.onerror = () => {
    if (sse !== es) return;
    S.connected = false;
    updateConn();
  };
  es.addEventListener('ping', markAlive);
  es.addEventListener('player', (e) => {
    markAlive();
    try {
      const prev = S.player;
      S.player = JSON.parse(e.data);
      clearPendingIfStarted();
      renderMini();
      if (S.tab === 'player') renderPlayer();
      if ($('vMute')) $('vMute').textContent = S.player.muted ? '🔇 Muet' : '🔊 Son';
      if (
        S.hls && !S.hls.local && S.hls.started &&
        S.player.source === 'stream' &&
        ['loading', 'reconnecting', 'playing'].includes(S.player.state) &&
        !(prev.source === 'stream' && ['loading', 'reconnecting', 'playing'].includes(prev.state))
      ) {
        S.hls.preemptedByTv = true;
        $('hlsStatus').style.display = 'block';
        $('hlsStatus').className = 'hls-note err';
        $('hlsStatus').textContent = 'Lecture interrompue car la TV utilise la connexion IPTV. Téléchargez cet épisode (⬇) pour regarder à deux.';
      }
    } catch {}
  });
  es.addEventListener('tizen', (e) => {
    markAlive();
    try {
      const next = JSON.parse(e.data);
      const wasOnline = Boolean(S.tizen.online);
      S.tizen = next;
      if (next?.player?.payload) S.lastSamsungPayload = next.player.payload;
      if (!S.targetExplicit && !wasOnline && S.tizen.online) {
        S.target = 'samsung';
      }
      clearPendingIfStarted();
      updateTargetUi();
      renderMini();
      if (S.tab === 'player') renderPlayer();
    } catch {}
  });
  es.addEventListener('refresh', (e) => {
    markAlive();
    try {
      const wasRunning = S.refresh.running;
      S.refresh = JSON.parse(e.data);
      renderRefreshUi();
      if (wasRunning && !S.refresh.running) {
        if (S.refresh.summary) toast(S.refresh.summary);
        else if (S.refresh.error) toast(S.refresh.error);
        const browseScroll = $('tabBrowse').scrollTop;
        if (S.search.trim() || browseScroll > 200) {
          $('refreshBanner').classList.add('show');
        } else {
          void loadSection(true);
        }
      }
    } catch {}
  });
}

setInterval(() => {
  if (document.hidden) return;
  if (!sse || sse.readyState === EventSource.CLOSED || (lastSseActivity > 0 && Date.now() - lastSseActivity > 40000)) {
    connectSse();
    void loadState();
  }
}, 10000);

const onReturnForeground = () => {
  if (document.hidden) return;
  if (!sse || sse.readyState !== EventSource.OPEN || Date.now() - lastSseActivity > 25000) {
    connectSse();
  }
  void loadState();
};
document.addEventListener('visibilitychange', () => {
  stopAllDpadRepeat();
  onReturnForeground();
});
window.addEventListener('pageshow', onReturnForeground);
window.addEventListener('online', onReturnForeground);
window.addEventListener('offline', () => { S.connected = false; updateConn(); });
window.addEventListener('blur', () => stopAllDpadRepeat());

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
  const txt = $('connTxt');
  if (txt) {
    txt.textContent = S.connected ? '' : 'Reconnexion…';
    txt.classList.toggle('show', !S.connected);
  }
}

function modeTagLabel() {
  if (S.target === 'phone') return '📱 iPhone';
  if (S.target === 'samsung') return '📺 TV';
  return '🖥 PC';
}

function updateTargetUi() {
  $('targetSamsung').className = 'target-opt' + (S.target === 'samsung' ? ' active-samsung' : '');
  $('targetPc').className = 'target-opt' + (S.target === 'pc' ? ' active-pc' : '');
  $('targetPhone').className = 'target-opt' + (S.target === 'phone' ? ' active-phone' : '');
  const tOnline = Boolean(S.tizen && S.tizen.online);
  if ($('openTarget')) {
    $('openTarget').className = 'cast-pill ' + (S.target === 'samsung' ? 'mode-samsung' : S.target === 'phone' ? 'mode-phone' : 'mode-pc');
  }
  if ($('castPillLabel')) {
    $('castPillLabel').textContent = S.target === 'samsung' ? 'TV' : S.target === 'phone' ? 'iPhone' : 'PC';
  }
  if ($('tizenDot')) {
    $('tizenDot').className = 'tv-dot' + (tOnline ? ' online' : '');
    $('tizenDot').style.display = S.target === 'samsung' || tOnline ? 'inline-block' : 'none';
  }
  if ($('targetSheetTizenDot')) $('targetSheetTizenDot').className = 'tv-dot' + (tOnline ? ' online' : '');
  if ($('targetSamsungSub')) {
    $('targetSamsungSub').textContent = tOnline
      ? 'En ligne • Lecture directe sur votre TV'
      : 'Hors ligne — ouvrez TV2026 sur votre TV';
  }
  if ($('remoteTizenDot')) $('remoteTizenDot').className = 'tv-dot' + (tOnline ? ' online' : '');
  const rScreen = getRemoteNavScreen();
  if ($('remoteTargetTxt')) {
    $('remoteTargetTxt').textContent = rScreen === 'samsung'
      ? ('Pilotage : TV Samsung' + (tOnline ? '' : ' (hors ligne)'))
      : 'Pilotage : PC';
  }
  if ($('remoteVolPill') && $('remoteVolHint')) {
    const showPcVol = rScreen !== 'samsung';
    $('remoteVolPill').style.display = showPcVol ? 'grid' : 'none';
    $('remoteVolHint').style.display = showPcVol ? 'none' : 'block';
  }
  const lbl = modeTagLabel();
  const cls = 'mode-tag' + (S.target === 'phone' ? ' phone' : '');
  document.querySelectorAll('.mode-tag[data-auto-mode]').forEach((el) => {
    el.textContent = lbl;
    el.className = cls;
  });
}

function setTarget(next) {
  S.target = next === 'phone' ? 'phone' : next === 'samsung' ? 'samsung' : 'pc';
  S.targetExplicit = true;
  if (S.target === 'samsung' || S.target === 'pc') S.remoteTarget = S.target;
  try {
    localStorage.setItem('tv2026_target', S.target);
    localStorage.setItem('tv2026_target_ts', String(Date.now()));
  } catch {}
  updateTargetUi();
  if (S.target === 'samsung') {
    toast(S.tizen.online
      ? 'Mode TV Samsung : la lecture se lance sur votre TV'
      : 'Mode TV Samsung sélectionné (ouvrez TV2026 sur votre TV)');
  } else if (S.target === 'phone') {
    toast('Mode iPhone : la lecture s’ouvre ici');
  } else {
    toast('Mode PC : la lecture se lance sur le PC');
  }
}

async function loadState() {
  try {
    const st = await req('/api/state');
    S.player = st.player;
    if (st.pcPayload) S.pcPayload = st.pcPayload;
    if (st.tizen) {
      S.tizen = st.tizen;
      if (st.tizen.player?.payload) S.lastSamsungPayload = st.tizen.player.payload;
      if (!S.targetExplicit && S.tizen.online) S.target = 'samsung';
    }
    if (st.refresh) S.refresh = st.refresh;
    S.canPowerOff = Boolean(st.canPowerOff);
    S.hlsAvailable = Boolean(st.hlsAvailable);
    S.guideAvailable = st.guideAvailable !== false;
    S.counts = st.counts || null;
    if (Array.isArray(st.connections)) {
      S.connections = st.connections;
      if (!S.sourceScopeInitialized) {
        S.sourceScopeInitialized = true;
        S.sourceScope = st.defaultSourceScope === 'mix' ? 'mix' : 'master';
      } else if (S.sourceScope !== 'master' && S.sourceScope !== 'mix' && !S.connections.some((c) => c.id === S.sourceScope)) {
        S.sourceScope = 'master';
      }
      renderSourceBar();
    }
    clearPendingIfStarted();
    $('pwrSleep').disabled = !S.canPowerOff;
    $('pwrShutdown').disabled = !S.canPowerOff;
    $('pwrHint').style.display = S.canPowerOff ? 'none' : 'block';
    if ($('refGuideBtn')) $('refGuideBtn').disabled = !S.guideAvailable;
    if ($('vMute')) $('vMute').textContent = S.player.muted ? '🔇 Muet' : '🔊 Son';
    updateTargetUi();
    renderRefreshUi();
    renderMini();
    if (S.tab === 'player') renderPlayer();
  } catch (e) { toast(e.message); }
}

/* --- Scope mapping for contextual search --- */
function getEffectiveSearchScope() {
  if (S.searchScopeOverride === 'all') return 'all';
  if (S.section === 'movies') return 'movie';
  if (S.section === 'series') return 'series';
  if (S.section === 'live') return 'live';
  if (S.section === 'library') return 'library';
  if (S.section === 'favorites') return 'favorites';
  if (S.section === 'resume') return 'resume';
  return 'all';
}

function getApiScopeForSearch() {
  const eff = getEffectiveSearchScope();
  if (eff === 'movie' || eff === 'series' || eff === 'live' || eff === 'library') return eff;
  return 'all';
}

/* --- Section loading with race protection & incremental append --- */
let sectionReqSeq = 0;

function updateSectionPills() {
  $('sectionPills').querySelectorAll('.pill').forEach((p) => {
    const active = p.dataset.sec === S.section;
    p.classList.toggle('active', active);
    p.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  const inp = $('searchInput');
  if (inp) {
    inp.placeholder = SECTION_PLACEHOLDERS[S.section] || 'Rechercher…';
  }
}

function renderSourceBar() {
  const bar = $('sourceBar');
  if (!bar) return;
  if (!Array.isArray(S.connections) || S.connections.length <= 1) {
    bar.classList.remove('show');
    bar.innerHTML = '';
    return;
  }
  const master = S.connections.find((c) => c.isMaster) || S.connections[0];
  const children = S.connections.filter((c) => c.id !== master.id);
  const chips = [
    '<button type="button" class="source-chip' + (S.sourceScope === 'master' ? ' active' : '') + '" data-src-scope="master">★ ' + esc(master.name) + '</button>'
  ];
  children.forEach((c) => {
    const activeCls = S.sourceScope === c.id ? ' active-child' : '';
    chips.push('<button type="button" class="source-chip' + activeCls + '" data-src-scope="' + esc(c.id) + '">' + esc(c.name) + '</button>');
  });
  chips.push('<button type="button" class="source-chip' + (S.sourceScope === 'mix' ? ' active-mix' : '') + '" data-src-scope="mix">✦ Mix</button>');
  bar.innerHTML = chips.join('');
  bar.classList.add('show');
  bar.querySelectorAll('[data-src-scope]').forEach((b) => {
    b.onclick = () => setSourceScope(b.dataset.srcScope);
  });
}

function setSourceScope(nextScope) {
  const clean = nextScope || 'master';
  if (S.sourceScope === clean) return;
  S.sourceScope = clean;
  S.selectedCat = '';
  renderSourceBar();
  const q = S.search.trim();
  if (q) {
    triggerActiveSearch(q);
  } else if (S.section === 'movies' || S.section === 'series' || S.section === 'live') {
    void loadSection(true);
  }
}

function scrollActivePillIntoView() {
  const active = $('sectionPills')?.querySelector('.pill.active');
  if (active && active.scrollIntoView) {
    try { active.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); } catch {}
  }
}

async function loadSection(resetPage = true) {
  const mySeq = ++sectionReqSeq;
  if (S.section === 'guide') {
    updateSectionPills();
    renderBrowseResults();
    return;
  }
  if (resetPage) {
    S.page = 1;
    $('refreshBanner').classList.remove('show');
    $('browseResults').classList.add('loading-fade');
  } else {
    if (S.browse.loading) return;
    S.browse.loading = true;
    const lm = $('loadMoreBtn');
    if (lm) { lm.disabled = true; lm.textContent = 'Chargement…'; }
  }
  updateSectionPills();

  try {
    if (S.section === 'library') {
      const data = await req('/api/library');
      if (mySeq !== sectionReqSeq) return;
      S.library = data;
      renderBrowseResults();
    } else if (S.section === 'resume') {
      const data = await req('/api/resume');
      if (mySeq !== sectionReqSeq) return;
      S.resume = data;
      renderBrowseResults();
    } else if (S.section === 'favorites') {
      const data = await req('/api/favorites');
      if (mySeq !== sectionReqSeq) return;
      S.favorites = data;
      renderBrowseResults();
    } else {
      const kind = S.section === 'movies' ? 'movie' : S.section === 'series' ? 'series' : 'live';
      const [sortBy, sortDir] = (S.sort[S.section] || '').split(':');
      const qs = new URLSearchParams({ kind, page: String(S.page), pageSize: '30', source: S.sourceScope || 'master' });
      if (S.selectedCat) qs.set('categoryId', S.selectedCat);
      if (sortBy) qs.set('sortBy', sortBy);
      if (sortDir) qs.set('sortDir', sortDir);
      if (S.section === 'movies' || S.section === 'series') {
        if (S.lang[S.section]) qs.set('audio', S.lang[S.section]);
        if (S.subFr[S.section]) qs.set('subFr', '1');
      }
      const data = await req('/api/browse?' + qs.toString());
      if (mySeq !== sectionReqSeq) return;
      if (resetPage) {
        S.browse = { categories: data.categories, items: data.items, total: data.total, loading: false };
        renderBrowseResults();
      } else {
        S.browse.items = [...S.browse.items, ...data.items];
        S.browse.total = data.total;
        S.browse.loading = false;
        appendBrowseItems(data.items);
      }
    }
  } catch (e) {
    if (mySeq === sectionReqSeq) {
      S.browse.loading = false;
      toast(e.message);
      const lm = $('loadMoreBtn');
      if (lm) { lm.disabled = false; lm.textContent = 'Afficher plus (' + S.browse.items.length + ' / ' + S.browse.total + ')'; }
    }
  } finally {
    if (mySeq === sectionReqSeq) {
      $('browseResults').classList.remove('loading-fade');
    }
  }
}

window._fbPoster = (el) => {
  const d = document.createElement('div');
  d.className = 'poster-fallback';
  d.textContent = el.dataset.fb || '';
  el.replaceWith(d);
};
window._fbLogo = (el) => { el.replaceWith(document.createTextNode(el.dataset.fb || 'TV')); };
window._hideImg = (el) => { el.style.display = 'none'; };

function cardHtml(kind, item, opts = {}) {
  const isLib = Boolean(item.local || item.localEpisodes > 0);
  const autoBadge = item.localEpisodes > 0 ? ('Biblio · ' + item.localEpisodes + ' ép.') : item.local ? 'Biblio' : '';
  const badge = opts.badge || autoBadge;
  const badgeCls = opts.badgeClass ? ' ' + opts.badgeClass : '';
  const pct = opts.progressPct || 0;
  let subTxt = opts.sub || item.categoryName || (item.year ? String(item.year) : '');
  let subCls = 'card-sub';
  if (opts.showSource) {
    const src = isLib ? 'Bibliothèque' : (item.sourceName || 'IPTV');
    subTxt = [src, item.year ? String(item.year) : ''].filter(Boolean).join(' • ');
    if (isLib) subCls = 'card-sub is-lib';
  }
  const srcAttr = item.sourceId ? ' data-source-id="' + esc(item.sourceId) + '"' : '';
  return '<button type="button" class="card" data-kind="' + kind + '" data-id="' + item.id + '" data-lib="' + (opts.libraryId ?? '') + '"' + srcAttr + '>' +
    '<div class="poster-box">' +
      (item.image ? '<img src="' + esc(item.image) + '" loading="lazy" alt="" data-fb="' + esc(item.title) + '" data-fb-kind="poster" />' : '<div class="poster-fallback">' + esc(item.title) + '</div>') +
      (badge ? '<span class="tag-tl' + badgeCls + '">' + esc(badge) + '</span>' : '') +
      (item.rating > 0 ? '<span class="tag-tr">★ ' + Number(item.rating).toFixed(1) + '</span>' : '') +
      (item.sourceName ? '<span class="tag-bl">' + esc(item.sourceName) + '</span>' : '') +
      (item.lang ? '<span class="tag-br">' + esc(item.lang) + '</span>' : '') +
      (pct > 0 ? '<div class="prog-track"><div class="prog-fill" style="width:' + pct + '%"></div></div>' : '') +
    '</div>' +
    '<div class="card-info"><div class="card-title">' + esc(item.title) + '</div>' +
    '<div class="' + subCls + '">' + esc(subTxt) + '</div></div></button>';
}

function liveRowHtml(ch) {
  const mono = String(ch.title || 'TV').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'TV';
  const modeCls = S.target === 'phone' ? ' phone' : '';
  const modeLbl = modeTagLabel();
  const srcAttr = ch.sourceId ? ' data-source-id="' + esc(ch.sourceId) + '"' : '';
  const catLine = (ch.sourceName ? '<span class="src-pill child">' + esc(ch.sourceName) + '</span>' : '') + esc(ch.categoryName || '');
  return '<div class="row-wrap"><div class="row-head">' +
    '<button type="button" class="live-row" data-live-id="' + ch.id + '" data-title="' + esc(ch.title) + '"' + srcAttr + '>' +
      '<div class="live-logo">' + (ch.image ? '<img src="' + esc(ch.image) + '" loading="lazy" alt="" data-fb="' + esc(mono) + '" data-fb-kind="logo" />' : esc(mono)) + '</div>' +
      '<div class="live-meta"><div class="live-name">' + esc(ch.title) + '</div>' +
      (catLine ? '<div class="live-cat">' + catLine + '</div>' : '') + '</div>' +
      '<span class="mode-tag' + modeCls + '" data-auto-mode="1">' + modeLbl + '</span>' +
    '</button>' +
    '<button type="button" class="more-btn" data-toggle-drawer aria-label="Plus d’options">⋯</button>' +
    '</div><div class="row-drawer">' +
      '<button type="button" class="act-mini tv" data-live-samsung="' + ch.id + '"' + srcAttr + '>📺 TV</button>' +
      '<button type="button" class="act-mini" data-live-pc="' + ch.id + '"' + srcAttr + '>🖥 PC</button>' +
      (S.hlsAvailable ? '<button type="button" class="act-mini phone" data-live-hls="' + ch.id + '" data-title="' + esc(ch.title) + '"' + srcAttr + '>▶ iPhone</button>' : '') +
      '<button type="button" class="act-mini vlc" data-live-vlc="' + ch.id + '"' + srcAttr + '>VLC</button>' +
    '</div></div>';
}

function libOtherRowHtml(o) {
  const srcTag = o.source === 'extra' ? 'NAS' : 'Biblio';
  const subTxt = [o.seriesName, fmtSize(o.sizeBytes)].filter(Boolean).join(' • ');
  return '<div class="row-wrap"><div class="row-head">' +
    '<button type="button" class="live-row" data-lib-primary="' + o.libraryId + '" data-title="' + esc(o.title) + '">' +
      '<div class="live-logo">' + (o.image ? '<img src="' + esc(o.image) + '" loading="lazy" alt="" data-fb="LOC" data-fb-kind="logo" />' : 'LOC') + '</div>' +
      '<div class="live-meta"><div class="live-name">' + esc(o.title) + '</div>' +
      '<div class="live-cat"><span class="src-pill biblio">' + srcTag + '</span>' + esc(subTxt || 'Hors-ligne') + '</div></div>' +
      '<span class="mode-tag" aria-hidden="true">›</span>' +
    '</button>' +
    '<button type="button" class="more-btn" data-toggle-drawer aria-label="Plus d’options">⋯</button>' +
    '</div><div class="row-drawer">' +
      '<button type="button" class="act-mini tv" data-lib-samsung="' + o.libraryId + '">📺 TV</button>' +
      '<button type="button" class="act-mini" data-lib-pc="' + o.libraryId + '">🖥 PC</button>' +
      (S.hlsAvailable ? '<button type="button" class="act-mini phone" data-lib-hls="' + o.libraryId + '" data-title="' + esc(o.title) + '">▶ iPhone</button>' : '') +
      '<button type="button" class="act-mini vlc" data-lib-vlc="' + o.libraryId + '">VLC</button>' +
    '</div></div>';
}

function guideHitHtml(hit) {
  const nowSecs = Math.floor(Date.now() / 1000);
  const pct = hit.onAir && hit.endSecs > hit.startSecs
    ? Math.max(2, Math.min(100, Math.round(((nowSecs - hit.startSecs) / (hit.endSecs - hit.startSecs)) * 100)))
    : 0;
  return '<div class="guide-card">' +
    '<div class="guide-head">' +
      (hit.onAir
        ? '<span class="guide-live-pill">🔴 EN DIRECT</span>'
        : '<span class="guide-upcoming-pill">⏰ À ' + esc(fmtShortHour(hit.startSecs)) + ' • Zapper</span>') +
      '<span class="guide-time">' + esc(fmtGuideSlot(hit.startSecs, hit.endSecs)) + '</span>' +
    '</div>' +
    '<div class="guide-title">' + esc(hit.title) + '</div>' +
    (hit.description ? '<div class="guide-desc">' + esc(hit.description) + '</div>' : '') +
    (hit.onAir ? '<div class="guide-prog"><div class="guide-prog-fill" style="width:' + pct + '%"></div></div>' : '') +
    '<div class="guide-channels">' + hit.channels.map(liveRowHtml).join('') + '</div>' +
  '</div>';
}

function bindBrowseHandlers(root) {
  root.querySelectorAll('[data-toggle-drawer]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => {
      const wrap = b.closest('.row-wrap');
      const drawer = wrap?.querySelector('.row-drawer');
      if (!drawer) return;
      const willOpen = !drawer.classList.contains('open');
      // Close other open drawers in the same container to avoid clutter
      root.querySelectorAll('.row-drawer.open').forEach((d) => {
        if (d !== drawer) d.classList.remove('open');
      });
      root.querySelectorAll('[data-toggle-drawer].open').forEach((o) => {
        if (o !== b) o.classList.remove('open');
      });
      drawer.classList.toggle('open', willOpen);
      b.classList.toggle('open', willOpen);
    };
  });
  const livePayloadOf = (b, idAttr) => {
    const p = { type: 'live', id: Number(b.dataset[idAttr]) };
    if (b.dataset.sourceId) p.sourceId = b.dataset.sourceId;
    return p;
  };
  root.querySelectorAll('[data-live-id]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void playByTarget(livePayloadOf(b, 'liveId'), { titleHint: b.dataset.title, btn: b });
  });
  root.querySelectorAll('[data-live-samsung]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void withBusy(b, () => triggerPlay(livePayloadOf(b, 'liveSamsung'), 'samsung'));
  });
  root.querySelectorAll('[data-live-pc]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void withBusy(b, () => triggerPlay(livePayloadOf(b, 'livePc'), 'pc'));
  });
  root.querySelectorAll('[data-live-hls]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void watchInSafari(livePayloadOf(b, 'liveHls'), { titleHint: b.dataset.title });
  });
  root.querySelectorAll('[data-live-vlc]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void withBusy(b, () => watchInVlc(livePayloadOf(b, 'liveVlc')));
  });
  root.querySelectorAll('[data-lib-primary]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => openLibraryMovie(Number(b.dataset.libPrimary), b.dataset.title || '');
  });
  root.querySelectorAll('[data-lib-samsung]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void withBusy(b, () => triggerPlay({ type: 'library', id: Number(b.dataset.libSamsung) }, 'samsung'));
  });
  root.querySelectorAll('[data-lib-pc]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void withBusy(b, () => triggerPlay({ type: 'library', id: Number(b.dataset.libPc) }, 'pc'));
  });
  root.querySelectorAll('[data-lib-hls]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void watchInSafari({ type: 'library', id: Number(b.dataset.libHls) }, { titleHint: b.dataset.title });
  });
  root.querySelectorAll('[data-lib-vlc]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void withBusy(b, () => watchInVlc({ type: 'library', id: Number(b.dataset.libVlc) }));
  });
  root.querySelectorAll('[data-guide-jump]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => {
      const q = b.dataset.guideJump || '';
      S.userPickedSection = true;
      S.section = 'guide';
      S.searchScopeOverride = null;
      S.search = q;
      $('searchInput').value = q;
      $('searchClear').classList.toggle('visible', Boolean(q));
      updateSectionPills();
      scrollActivePillIntoView();
      if (q.trim().length >= 2) {
        addRecentSearch(q.trim());
        void runGuideSearch(q.trim());
      } else {
        renderBrowseResults();
      }
    };
  });
  root.querySelectorAll('[data-switch-scope]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => switchSearchScope(b.dataset.switchScope);
  });
  root.querySelectorAll('[data-switch-source]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => setSourceScope(b.dataset.switchSource);
  });
  root.querySelectorAll('[data-guide-refresh]').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => void withBusy(b, async () => {
      try {
        const r = await post('/api/refresh', { target: 'guide' });
        if (r.refresh) S.refresh = r.refresh;
        renderRefreshUi();
        toast('Mise à jour du guide TV lancée…');
      } catch (e) { toast(e.message); }
    });
  });
  root.querySelectorAll('.card').forEach((c) => {
    if (c.dataset.bound) return;
    c.dataset.bound = '1';
    c.onclick = () => {
      const kind = c.dataset.kind, id = Number(c.dataset.id), srcId = c.dataset.sourceId || undefined;
      if (kind === 'library-movie') openLibraryMovie(id);
      else if (kind === 'library-series') openLibrarySeries(id);
      else if (kind === 'movie') void openMovieDetail(id, srcId);
      else if (kind === 'series') void openSeriesDetail(id, srcId);
      else if (kind === 'resume-ep') {
        const hit = S.resume?.items.find((x) => x.kind === 'series' && x.id === id && (!srcId || !x.sourceId || x.sourceId === srcId));
        if (hit) openResumeEpisodeSheet(hit);
      }
    };
  });
}

function switchSearchScope(targetScope) {
  const q = S.search.trim();
  if (targetScope === 'guide') {
    S.userPickedSection = true;
    S.section = 'guide';
    S.searchScopeOverride = null;
    updateSectionPills();
    scrollActivePillIntoView();
    if (q.length >= 2) void runGuideSearch(q);
    else renderBrowseResults();
    return;
  }
  if (targetScope === 'all') {
    S.searchScopeOverride = 'all';
    if (q) void runSearch(q, true);
    else renderBrowseResults();
    return;
  }
  S.searchScopeOverride = null;
  S.userPickedSection = true;
  if (targetScope === 'movie') S.section = 'movies';
  else if (targetScope === 'series') S.section = 'series';
  else if (targetScope === 'live') S.section = 'live';
  else if (targetScope === 'library') S.section = 'library';
  else if (targetScope === 'favorites') S.section = 'favorites';
  else if (targetScope === 'resume') S.section = 'resume';
  updateSectionPills();
  scrollActivePillIntoView();
  $('tabBrowse').scrollTop = 0;
  if (q) triggerActiveSearch(q);
  else void loadSection(true);
}

function renderScopeChips() {
  const el = $('scopeChips');
  if (!el) return;
  const q = S.search.trim();
  if (!q || S.section === 'guide') {
    el.classList.remove('show');
    el.innerHTML = '';
    return;
  }
  const eff = getEffectiveSearchScope();
  const t = S.searchRes?.totals || null;
  const totalAll = t ? (t.movies + t.series + t.live + t.library) : null;
  const chips = [];
  if (eff === 'favorites' || eff === 'resume') {
    chips.push({ key: eff, label: eff === 'favorites' ? '★ Favoris' : '▶ Reprendre', count: null });
  }
  chips.push(
    { key: 'library', label: 'Biblio', count: t ? t.library : null, isLib: Boolean(t && t.library > 0) },
    { key: 'series', label: 'Séries', count: t ? t.series : null },
    { key: 'movie', label: 'Films', count: t ? t.movies : null },
    { key: 'live', label: 'Direct', count: t ? t.live : null },
    { key: 'all', label: 'Tout', count: totalAll }
  );
  // Put the active chip first so it is always visible without horizontal scrolling
  const ordered = [
    ...chips.filter((c) => c.key === eff),
    ...chips.filter((c) => c.key !== eff)
  ];
  let html = ordered.map((c) => {
    const isAct = c.key === eff;
    const isZero = !isAct && c.count === 0;
    const cntHtml = c.count != null ? '<span class="scope-cnt">(' + c.count + ')</span>' : '';
    return '<button type="button" class="scope-chip' + (isAct ? ' active' : '') + (c.isLib ? ' has-lib' : '') + (isZero ? ' zero' : '') + '" data-chip-scope="' + c.key + '">' + c.label + ' ' + cntHtml + '</button>';
  }).join('');
  if (S.guideAvailable && q.length >= 2) {
    html += '<button type="button" class="scope-chip guide-chip-link" data-chip-scope="guide">Guide TV →</button>';
  }
  el.innerHTML = html;
  el.classList.add('show');
  el.querySelectorAll('[data-chip-scope]').forEach((b) => {
    b.onclick = () => switchSearchScope(b.dataset.chipScope);
  });
}

function buildZeroHitRescue(q, eff, totals) {
  const btns = [];
  if (Array.isArray(S.connections) && S.connections.length > 1 && S.sourceScope !== 'mix') {
    btns.push('<button type="button" class="rescue-btn" data-switch-source="mix">✦ Chercher dans toutes les connexions (Mix) →</button>');
  }
  if (eff !== 'series' && totals.series > 0) {
    btns.push('<button type="button" class="rescue-btn" data-switch-scope="series">📺 Voir les ' + totals.series + ' Série(s) trouvée(s) →</button>');
  }
  if (eff !== 'movie' && totals.movies > 0) {
    btns.push('<button type="button" class="rescue-btn" data-switch-scope="movie">🎬 Voir les ' + totals.movies + ' Film(s) trouvé(s) →</button>');
  }
  if (eff !== 'live' && totals.live > 0) {
    btns.push('<button type="button" class="rescue-btn" data-switch-scope="live">📡 Voir les ' + totals.live + ' Chaîne(s) trouvée(s) →</button>');
  }
  if (eff !== 'library' && totals.library > 0) {
    btns.push('<button type="button" class="rescue-btn" data-switch-scope="library">💾 Voir ' + totals.library + ' fichier(s) dans Bibliothèque →</button>');
  }
  if (S.guideAvailable && q.length >= 2) {
    btns.push('<button type="button" class="rescue-btn" data-guide-jump="' + esc(q) + '">📅 Chercher « ' + esc(q) + ' » dans le Guide TV →</button>');
  }
  return btns.length ? '<div class="rescue-stack">' + btns.join('') + '</div>' : '';
}

let infiniteObs = null;
function setupInfiniteScroll(btnId, onTrigger) {
  if (infiniteObs) { infiniteObs.disconnect(); infiniteObs = null; }
  const btn = $(btnId);
  if (!btn || typeof IntersectionObserver === 'undefined') return;
  infiniteObs = new IntersectionObserver((entries) => {
    for (const ent of entries) {
      if (ent.isIntersecting && !btn.disabled) {
        onTrigger();
        break;
      }
    }
  }, { root: $('tabBrowse'), rootMargin: '280px 0px' });
  infiniteObs.observe(btn);
}

function buildLangFilterHtml(audioVal, subFrVal) {
  return '<div class="lang-bar" role="group" aria-label="Filtre de langue">' +
    LANG_OPTIONS.map(([val, lbl]) =>
      '<button type="button" class="lang-chip' + (audioVal === val ? ' active' : '') + '" data-lang-audio="' + val + '">' + lbl + '</button>'
    ).join('') +
    '<span class="lang-sep" aria-hidden="true"></span>' +
    '<button type="button" class="lang-chip' + (subFrVal ? ' active-sub' : '') + '" data-lang-subfr="1">' + (subFrVal ? '✓ ' : '') + 'ST FR</button>' +
  '</div>';
}

function renderCatPickerList(filterText) {
  const listEl = $('catPickerList');
  if (!listEl) return;
  const b = S.browse;
  const q = normText(filterText || '');
  const cats = b.categories || [];
  const filtered = q ? cats.filter((c) => matchesQuery(c.name, filterText)) : cats;
  const allCount = cats.reduce((acc, c) => acc + (c.count || 0), 0) || b.total || 0;
  let html = '';
  if (!q) {
    html += '<button type="button" class="cat-opt' + (!S.selectedCat ? ' active' : '') + '" data-pick-cat="">' +
      '<span class="cat-opt-name">Toutes les catégories</span>' +
      '<span class="cat-opt-cnt">' + (!S.selectedCat ? '✓ ' : '') + (allCount > 0 ? allCount : '') + '</span></button>';
  }
  if (!filtered.length) {
    html += '<div class="empty" style="padding:18px 8px">Aucune catégorie trouvée pour « ' + esc(filterText) + ' ».</div>';
  } else {
    html += filtered.map((c) => {
      const act = S.selectedCat === c.id;
      return '<button type="button" class="cat-opt' + (act ? ' active' : '') + '" data-pick-cat="' + esc(c.id) + '">' +
        '<span class="cat-opt-name">' + esc(c.name) + '</span>' +
        '<span class="cat-opt-cnt">' + (act ? '✓ ' : '') + (c.count != null ? c.count : '') + '</span></button>';
    }).join('');
  }
  listEl.innerHTML = html;
  listEl.querySelectorAll('[data-pick-cat]').forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.pickCat || '';
      closeSheets();
      if (S.selectedCat !== next) {
        S.selectedCat = next;
        $('tabBrowse').scrollTop = 0;
        void loadSection(true);
      }
    };
  });
}

function openCatPicker() {
  const secLbl = S.section === 'movies' ? 'Catégories — Films' : S.section === 'series' ? 'Catégories — Séries' : 'Catégories — Direct';
  $('catPickerTitle').textContent = secLbl + ' (' + (S.browse.categories?.length || 0) + ')';
  const inp = $('catFilterInput');
  inp.value = '';
  inp.placeholder = 'Filtrer parmi ' + (S.browse.categories?.length || 0) + ' catégories…';
  renderCatPickerList('');
  openSheet('catPickerSheet');
}

function renderBrowseResults() {
  if (infiniteObs) { infiniteObs.disconnect(); infiniteObs = null; }
  updateSectionPills();
  renderScopeChips();
  const q = S.search.trim();
  const filtersEl = $('browseFilters');
  const resEl = $('browseResults');

  if (S.section === 'guide') {
    filtersEl.innerHTML = '';
    if (!q || q.length < 2) {
      resEl.innerHTML = '<div class="empty">' +
        '<div style="font-size:32px;margin-bottom:8px">📅</div>' +
        '<strong style="color:var(--text);font-size:15px">Recherche dans le Guide TV</strong><br/>' +
        'Tapez un programme, un match, une chaîne (TF1, M6, Arte…) ou touchez <strong>Ce soir</strong>.' +
        '<div class="guide-chips">' +
          '<button type="button" class="guide-chip prime" data-guide-jump="ce soir">✨ Ce soir</button>' +
          ['TF1', 'M6', 'Arte', 'Football', 'Film', 'Journal'].map((ex) => '<button type="button" class="guide-chip" data-guide-jump="' + esc(ex) + '">' + esc(ex) + '</button>').join('') +
        '</div>' +
        '<button type="button" class="btn-sec" style="max-width:240px;margin:6px auto 0" data-guide-refresh="1">↻ Actualiser le guide TV</button>' +
      '</div>';
      bindBrowseHandlers(resEl);
      return;
    }
    if (S.guideLoading) {
      resEl.innerHTML = '<div class="empty">Recherche dans le guide TV…<br/><span style="font-size:12px">(peut prendre quelques secondes si le guide se met à jour)</span></div>';
      return;
    }
    if (S.guideError) {
      resEl.innerHTML = '<div class="empty">' + esc(S.guideError) + '<br/><br/><button type="button" class="btn-sec" style="max-width:220px;margin:0 auto" data-guide-jump="' + esc(q) + '">Réessayer</button></div>';
      bindBrowseHandlers(resEl);
      return;
    }
    const g = S.guideRes;
    if (!g || !g.hits.length) {
      const meta = g && g.guideProgrammes > 0 ? '<br/><span style="font-size:12px">' + g.guideProgrammes + ' programmes indexés</span>' : '';
      resEl.innerHTML = '<div class="empty">Aucun programme trouvé pour « ' + esc(q) + ' ».' + meta + '<br/><br/><button type="button" class="btn-sec" style="max-width:240px;margin:0 auto" data-guide-refresh="1">↻ Actualiser le guide TV</button></div>';
      bindBrowseHandlers(resEl);
      return;
    }
    let html = '<div class="sub-lbl"><span>' + g.hits.length + (g.truncated ? '+' : '') + ' programme(s) trouvé(s)' +
      (g.guideProgrammes > 0 ? ' • ' + g.guideProgrammes + ' dans le guide' : '') + '</span></div>';
    html += '<div class="guide-list">' + g.hits.map(guideHitHtml).join('') + '</div>';
    resEl.innerHTML = html;
    bindBrowseHandlers(resEl);
    return;
  }

  if (q) {
    const eff = getEffectiveSearchScope();
    if (eff === 'movie' || eff === 'series' || eff === 'all') {
      filtersEl.innerHTML = buildLangFilterHtml(S.searchLang, S.searchSubFr);
      filtersEl.querySelectorAll('[data-lang-audio]').forEach((b) => {
        b.onclick = () => {
          S.searchLang = b.dataset.langAudio || '';
          void runSearch(q, true);
        };
      });
      const subBtn = filtersEl.querySelector('[data-lang-subfr]');
      if (subBtn) {
        subBtn.onclick = () => {
          S.searchSubFr = !S.searchSubFr;
          void runSearch(q, true);
        };
      }
    } else {
      filtersEl.innerHTML = '';
    }

    // Client-side scoped search for Favoris
    if (eff === 'favorites') {
      const fav = S.favorites;
      if (!fav) { resEl.innerHTML = '<div class="empty">Recherche dans vos favoris…</div>'; return; }
      const mHits = fav.movies.filter((m) => matchesQuery(m.title, q));
      const sHits = fav.series.filter((s) => matchesQuery(s.title, q));
      const lHits = fav.live.filter((c) => matchesQuery(c.title, q));
      const totalFav = mHits.length + sHits.length + lHits.length;
      if (!totalFav) {
        const totals = S.searchRes?.totals || { movies: 0, series: 0, live: 0, library: 0 };
        resEl.innerHTML = '<div class="empty">Aucun favori ne correspond à « ' + esc(q) + ' ».' +
          buildZeroHitRescue(q, 'favorites', totals) + '</div>';
        bindBrowseHandlers(resEl);
        return;
      }
      let html = '';
      if (sHits.length) html += '<div class="sub-lbl">Séries favorites (' + sHits.length + ')</div><div class="poster-grid">' + sHits.map((s) => cardHtml('series', s)).join('') + '</div>';
      if (mHits.length) html += '<div class="sub-lbl">Films favoris (' + mHits.length + ')</div><div class="poster-grid">' + mHits.map((m) => cardHtml('movie', m)).join('') + '</div>';
      if (lHits.length) html += '<div class="sub-lbl">Chaînes favorites (' + lHits.length + ')</div><div class="live-list">' + lHits.map(liveRowHtml).join('') + '</div>';
      resEl.innerHTML = html;
      bindBrowseHandlers(resEl);
      return;
    }

    // Client-side scoped search for Reprendre
    if (eff === 'resume') {
      const res = S.resume;
      if (!res) { resEl.innerHTML = '<div class="empty">Recherche dans Reprendre…</div>'; return; }
      const hits = res.items.filter((i) => matchesQuery(i.title, q));
      if (!hits.length) {
        const totals = S.searchRes?.totals || { movies: 0, series: 0, live: 0, library: 0 };
        resEl.innerHTML = '<div class="empty">Aucun titre en cours pour « ' + esc(q) + ' ».' +
          buildZeroHitRescue(q, 'resume', totals) + '</div>';
        bindBrowseHandlers(resEl);
        return;
      }
      const live = hits.filter((i) => i.kind === 'live');
      const vod = hits.filter((i) => i.kind !== 'live');
      let html = '';
      if (vod.length) {
        html += '<div class="poster-grid">' + vod.map((i) => cardHtml(i.kind === 'series' ? 'resume-ep' : 'movie', i, {
          badge: i.nextUp ? 'À suivre' : (i.local ? 'Local' : ''),
          badgeClass: i.nextUp ? 'next-up' : '',
          progressPct: i.durationSecs > 0 && i.positionSecs > 0 ? Math.round((i.positionSecs / i.durationSecs) * 100) : 0,
          sub: i.nextUp ? 'Épisode suivant' : ('À ' + fmtTime(i.positionSecs))
        })).join('') + '</div>';
      }
      if (live.length) html += '<div class="sub-lbl">Chaînes récentes (' + live.length + ')</div><div class="live-list">' + live.map(liveRowHtml).join('') + '</div>';
      resEl.innerHTML = html;
      bindBrowseHandlers(resEl);
      return;
    }

    // Server-backed scoped search (series | movie | live | library | all)
    const r = S.searchRes;
    if (!r) {
      resEl.innerHTML = '<div class="empty">Recherche…</div>';
      return;
    }
    const totals = r.totals || {
      movies: r.movies?.length || 0,
      series: r.series?.length || 0,
      live: r.live?.length || 0,
      library: r.library?.length || 0
    };
    const libHits = Array.isArray(r.library) ? r.library : [];

    if (eff === 'series') {
      if (!r.series.length) {
        resEl.innerHTML = '<div class="empty">Aucune série trouvée pour « ' + esc(q) + ' ».' +
          buildZeroHitRescue(q, 'series', totals) + '</div>';
        bindBrowseHandlers(resEl);
        return;
      }
      let html = '<div class="sub-lbl"><span>Séries • Catalogue (' + totals.series + ')</span></div>' +
        '<div class="poster-grid" id="searchList">' + r.series.map((s) => cardHtml('series', s, { showSource: true })).join('') + '</div>';
      if (r.series.length < totals.series) {
        html += '<button type="button" class="load-more" id="searchMoreBtn">Afficher plus (' + r.series.length + ' / ' + totals.series + ')</button>';
      }
      resEl.innerHTML = html;
      bindBrowseHandlers(resEl);
      if ($('searchMoreBtn')) {
        $('searchMoreBtn').onclick = () => void runSearch(q, false);
        setupInfiniteScroll('searchMoreBtn', () => void runSearch(q, false));
      }
      return;
    }

    if (eff === 'movie') {
      if (!r.movies.length) {
        resEl.innerHTML = '<div class="empty">Aucun film trouvé pour « ' + esc(q) + ' ».' +
          buildZeroHitRescue(q, 'movie', totals) + '</div>';
        bindBrowseHandlers(resEl);
        return;
      }
      let html = '<div class="sub-lbl"><span>Films • Catalogue (' + totals.movies + ')</span></div>' +
        '<div class="poster-grid" id="searchList">' + r.movies.map((m) => cardHtml('movie', m, { showSource: true })).join('') + '</div>';
      if (r.movies.length < totals.movies) {
        html += '<button type="button" class="load-more" id="searchMoreBtn">Afficher plus (' + r.movies.length + ' / ' + totals.movies + ')</button>';
      }
      resEl.innerHTML = html;
      bindBrowseHandlers(resEl);
      if ($('searchMoreBtn')) {
        $('searchMoreBtn').onclick = () => void runSearch(q, false);
        setupInfiniteScroll('searchMoreBtn', () => void runSearch(q, false));
      }
      return;
    }

    if (eff === 'live') {
      if (!r.live.length) {
        resEl.innerHTML = '<div class="empty">Aucune chaîne en direct trouvée pour « ' + esc(q) + ' ».' +
          buildZeroHitRescue(q, 'live', totals) + '</div>';
        bindBrowseHandlers(resEl);
        return;
      }
      let html = '<div class="sub-lbl"><span>Chaînes Direct • IPTV (' + totals.live + ')</span></div>' +
        '<div class="live-list" id="searchList">' + r.live.map(liveRowHtml).join('') + '</div>';
      if (r.live.length < totals.live) {
        html += '<button type="button" class="load-more" id="searchMoreBtn">Afficher plus (' + r.live.length + ' / ' + totals.live + ')</button>';
      }
      resEl.innerHTML = html;
      bindBrowseHandlers(resEl);
      if ($('searchMoreBtn')) {
        $('searchMoreBtn').onclick = () => void runSearch(q, false);
        setupInfiniteScroll('searchMoreBtn', () => void runSearch(q, false));
      }
      return;
    }

    if (eff === 'library') {
      if (!libHits.length) {
        resEl.innerHTML = '<div class="empty">Aucun fichier local trouvé pour « ' + esc(q) + ' ».' +
          buildZeroHitRescue(q, 'library', totals) + '</div>';
        bindBrowseHandlers(resEl);
        return;
      }
      let html = '<div class="sub-lbl lib-lbl"><span>Bibliothèque • Fichiers locaux / NAS (' + totals.library + ')</span></div>' +
        '<div class="live-list" id="searchList">' + libHits.map(libOtherRowHtml).join('') + '</div>';
      if (libHits.length < totals.library) {
        html += '<button type="button" class="load-more" id="searchMoreBtn">Afficher plus (' + libHits.length + ' / ' + totals.library + ')</button>';
      }
      resEl.innerHTML = html;
      bindBrowseHandlers(resEl);
      if ($('searchMoreBtn')) {
        $('searchMoreBtn').onclick = () => void runSearch(q, false);
        setupInfiniteScroll('searchMoreBtn', () => void runSearch(q, false));
      }
      return;
    }

    // Scope 'all': Bibliothèque (local/NAS) always clearly distinguished & placed first
    const totalAll = r.movies.length + r.series.length + r.live.length + libHits.length;
    if (!totalAll) {
      resEl.innerHTML = '<div class="empty">Aucun résultat pour « ' + esc(q) + ' ».' +
        buildZeroHitRescue(q, 'all', totals) + '</div>';
      bindBrowseHandlers(resEl);
      return;
    }
    const blocks = {
      library: libHits.length ? '<div class="sub-lbl lib-lbl"><span>Bibliothèque • Local / NAS (' + totals.library + ')</span></div><div class="live-list">' + libHits.map(libOtherRowHtml).join('') + '</div>' : '',
      series: r.series.length ? '<div class="sub-lbl"><span>Séries • IPTV (' + totals.series + ')</span></div><div class="poster-grid">' + r.series.map((s) => cardHtml('series', s, { showSource: true })).join('') + '</div>' : '',
      movies: r.movies.length ? '<div class="sub-lbl"><span>Films • IPTV (' + totals.movies + ')</span></div><div class="poster-grid">' + r.movies.map((m) => cardHtml('movie', m, { showSource: true })).join('') + '</div>' : '',
      live: r.live.length ? '<div class="sub-lbl"><span>Chaînes Direct • IPTV (' + totals.live + ')</span></div><div class="live-list">' + r.live.map(liveRowHtml).join('') + '</div>' : ''
    };
    const defaultOrder = ['library', 'series', 'movies', 'live'];
    resEl.innerHTML = defaultOrder.map((k) => blocks[k]).join('');
    bindBrowseHandlers(resEl);
    return;
  }

  // Non-search browse views
  if (S.section === 'library') {
    const lib = S.library;
    if (!lib) { filtersEl.innerHTML = ''; resEl.innerHTML = '<div class="empty">Chargement…</div>'; return; }
    if (!lib.movies.length && !lib.series.length && !lib.others.length) {
      filtersEl.innerHTML = '';
      resEl.innerHTML = '<div class="empty">Aucun fichier téléchargé dans la Bibliothèque.<br/><br/>Parcourez <strong>Films</strong>, <strong>Séries</strong> ou <strong>Direct</strong> ci-dessus.</div>';
      return;
    }
    const hasNas = lib.movies.some((m) => m.source === 'extra') || lib.others.some((o) => o.source === 'extra');
    const hasDownloads = lib.movies.some((m) => m.source !== 'extra') || lib.series.length > 0 || lib.others.some((o) => o.source !== 'extra');
    if (S.libFilter === 'nas' && !hasNas) S.libFilter = 'all';
    if (S.libFilter === 'downloads' && !hasDownloads) S.libFilter = 'all';

    let libBarHtml = '<div class="lang-bar" role="group" aria-label="Filtres Bibliothèque">';
    if (hasNas && hasDownloads) {
      libBarHtml +=
        '<button type="button" class="lang-chip' + (S.libFilter === 'all' ? ' active' : '') + '" data-lib-flt="all">Tous</button>' +
        '<button type="button" class="lang-chip' + (S.libFilter === 'downloads' ? ' active' : '') + '" data-lib-flt="downloads">Téléchargés</button>' +
        '<button type="button" class="lang-chip' + (S.libFilter === 'nas' ? ' active-sub' : '') + '" data-lib-flt="nas">NAS</button>' +
        '<span class="lang-sep" aria-hidden="true"></span>';
    }
    libBarHtml +=
      '<button type="button" class="lang-chip' + (S.libSort === 'recent' ? ' active' : '') + '" data-lib-sort="recent">Récents</button>' +
      '<button type="button" class="lang-chip' + (S.libSort === 'name' ? ' active' : '') + '" data-lib-sort="name">A→Z</button>' +
      '<button type="button" class="lang-chip' + (S.libSort === 'size' ? ' active' : '') + '" data-lib-sort="size">Taille</button>' +
    '</div>';
    filtersEl.innerHTML = libBarHtml;
    filtersEl.querySelectorAll('[data-lib-flt]').forEach((b) => {
      b.onclick = () => { S.libFilter = b.dataset.libFlt || 'all'; renderBrowseResults(); };
    });
    filtersEl.querySelectorAll('[data-lib-sort]').forEach((b) => {
      b.onclick = () => { S.libSort = b.dataset.libSort || 'recent'; renderBrowseResults(); };
    });

    const matchSrc = (src) => S.libFilter === 'all' || (S.libFilter === 'nas' ? src === 'extra' : src !== 'extra');
    const sortByLib = (arr, sizeFn) => {
      const copy = [...arr];
      if (S.libSort === 'name') copy.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'fr'));
      else if (S.libSort === 'size') copy.sort((a, b) => (sizeFn(b) || 0) - (sizeFn(a) || 0));
      else copy.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
      return copy;
    };
    const fMovies = sortByLib(lib.movies.filter((m) => matchSrc(m.source)), (m) => m.sizeBytes);
    const fSeries = S.libFilter === 'nas'
      ? []
      : sortByLib(lib.series.map((s, idx) => ({ ...s, _idx: idx })), (s) => s.totalSizeBytes);
    const fOthers = sortByLib(lib.others.filter((o) => matchSrc(o.source)), (o) => o.sizeBytes);

    let html = '';
    if (fMovies.length || fSeries.length) {
      html += '<div class="poster-grid">' +
        fMovies.map((m) => cardHtml('library-movie', { id: m.libraryId, title: m.title, image: m.image }, { libraryId: m.libraryId, badge: m.source === 'extra' ? 'NAS' : (fmtSize(m.sizeBytes) || 'Local'), progressPct: m.progressPct, sub: m.resumeSecs ? 'À ' + fmtTime(m.resumeSecs) : (fmtSize(m.sizeBytes) || 'Hors-ligne') })).join('') +
        fSeries.map((s) => cardHtml('library-series', { id: s._idx, title: s.title, image: s.image }, { badge: s.episodes.length + ' ép.', sub: fmtSize(s.totalSizeBytes) })).join('') +
        '</div>';
    }
    if (fOthers.length) {
      html += '<div class="sub-lbl"><span>' + (S.libFilter === 'nas' ? 'Fichiers NAS' : 'Enregistrements & autres fichiers') + ' (' + fOthers.length + ')</span></div><div class="live-list">' + fOthers.map(libOtherRowHtml).join('') + '</div>';
    }
    if (!html) html = '<div class="empty">Aucun fichier dans ce filtre.</div>';
    resEl.innerHTML = html;
    bindBrowseHandlers(resEl);
    return;
  }

  if (S.section === 'resume') {
    filtersEl.innerHTML = '';
    const res = S.resume;
    if (!res) { resEl.innerHTML = '<div class="empty">Chargement…</div>'; return; }
    if (!res.items.length) { resEl.innerHTML = '<div class="empty">Rien à reprendre pour le moment.<br/><br/>Explorez <strong>Films</strong> ou <strong>Séries</strong> ci-dessus.</div>'; return; }
    const live = res.items.filter((i) => i.kind === 'live');
    const vod = res.items.filter((i) => i.kind !== 'live');
    let html = '';
    if (vod.length) {
      html += '<div class="poster-grid">' + vod.map((i) => cardHtml(i.kind === 'series' ? 'resume-ep' : 'movie', i, {
        badge: i.nextUp ? 'À suivre' : (i.local ? 'Local' : ''),
        badgeClass: i.nextUp ? 'next-up' : '',
        progressPct: i.durationSecs > 0 && i.positionSecs > 0 ? Math.round((i.positionSecs / i.durationSecs) * 100) : 0,
        sub: i.nextUp ? 'Épisode suivant' : ('À ' + fmtTime(i.positionSecs))
      })).join('') + '</div>';
    }
    if (live.length) html += '<div class="sub-lbl">Chaînes récentes</div><div class="live-list">' + live.map(liveRowHtml).join('') + '</div>';
    resEl.innerHTML = html;
    bindBrowseHandlers(resEl);
    return;
  }

  if (S.section === 'favorites') {
    filtersEl.innerHTML = '';
    const fav = S.favorites;
    if (!fav) { resEl.innerHTML = '<div class="empty">Chargement…</div>'; return; }
    if (!fav.movies.length && !fav.series.length && !fav.live.length) {
      resEl.innerHTML = '<div class="empty">Aucun favori enregistré.<br/><br/>Ouvrez un film ou une série et touchez <strong>☆ Favori</strong>.</div>';
      return;
    }
    let html = '';
    if (fav.live.length) html += '<div class="sub-lbl">Chaînes favorites</div><div class="live-list">' + fav.live.map(liveRowHtml).join('') + '</div>';
    if (fav.movies.length || fav.series.length) {
      html += '<div class="sub-lbl">Films & Séries</div><div class="poster-grid">' +
        fav.movies.map((m) => cardHtml('movie', m)).join('') +
        fav.series.map((s) => cardHtml('series', s)).join('') + '</div>';
    }
    resEl.innerHTML = html;
    bindBrowseHandlers(resEl);
    return;
  }

  // Movies / Series / Live paginated browse
  const b = S.browse;
  const sortOpts = SORT_OPTIONS[S.section] || [];
  const curSort = S.sort[S.section] || '';
  const activeCat = S.selectedCat ? (b.categories.find((c) => c.id === S.selectedCat) || null) : null;
  const catBtnLbl = activeCat ? activeCat.name : ('Toutes (' + b.total + ')');
  let filterHtml = '<div class="cat-bar' + (sortOpts.length ? '' : ' single') + '">' +
    '<div class="cat-btn-wrap">' +
      '<button type="button" class="cat-picker-btn' + (S.selectedCat ? ' has-filter' : '') + '" id="openCatPicker" aria-label="Choisir une catégorie">' +
        '<span class="cat-picker-lbl">' + esc(catBtnLbl) + '</span>' +
        '<span style="opacity:0.7;font-size:12px">▾</span>' +
      '</button>' +
      (S.selectedCat ? '<button type="button" class="cat-clear-btn" id="clearCatBtn" aria-label="Réinitialiser la catégorie">✕</button>' : '') +
    '</div>' +
    (sortOpts.length ? '<select class="sort-select" id="sortSelect" aria-label="Trier">' + sortOpts.map(([v, lbl]) => '<option value="' + v + '" ' + (curSort === v ? 'selected' : '') + '>' + esc(lbl) + '</option>').join('') + '</select>' : '') +
    '</div>';
  if (S.section === 'movies' || S.section === 'series') {
    filterHtml += buildLangFilterHtml(S.lang[S.section] || '', Boolean(S.subFr[S.section]));
  }
  filtersEl.innerHTML = filterHtml;
  $('openCatPicker').onclick = () => openCatPicker();
  if ($('clearCatBtn')) $('clearCatBtn').onclick = () => { S.selectedCat = ''; $('tabBrowse').scrollTop = 0; void loadSection(true); };
  if ($('sortSelect')) $('sortSelect').onchange = (e) => { S.sort[S.section] = e.target.value; void loadSection(true); };
  if (S.section === 'movies' || S.section === 'series') {
    filtersEl.querySelectorAll('[data-lang-audio]').forEach((btn) => {
      btn.onclick = () => {
        S.lang[S.section] = btn.dataset.langAudio || '';
        $('tabBrowse').scrollTop = 0;
        void loadSection(true);
      };
    });
    const subBtn = filtersEl.querySelector('[data-lang-subfr]');
    if (subBtn) {
      subBtn.onclick = () => {
        S.subFr[S.section] = !S.subFr[S.section];
        $('tabBrowse').scrollTop = 0;
        void loadSection(true);
      };
    }
  }

  if (!b.items.length) {
    const emptyHint = S.counts && S.counts.movies === 0 && S.counts.series === 0 && S.counts.live === 0
      ? 'Catalogue vide. Touchez <strong>↻</strong> en haut à droite pour charger vos films et séries.'
      : 'Aucun contenu avec ces filtres.';
    resEl.innerHTML = '<div class="empty">' + emptyHint + '</div>';
    return;
  }
  let html = '';
  if (S.section === 'live') {
    html += '<div class="live-list" id="browseList">' + b.items.map(liveRowHtml).join('') + '</div>';
  } else {
    const k = S.section === 'movies' ? 'movie' : 'series';
    html += '<div class="poster-grid" id="browseList">' + b.items.map((i) => cardHtml(k, i)).join('') + '</div>';
  }
  if (b.items.length < b.total) {
    html += '<button type="button" class="load-more" id="loadMoreBtn">Afficher plus (' + b.items.length + ' / ' + b.total + ')</button>';
  }
  resEl.innerHTML = html;
  bindBrowseHandlers(resEl);
  if ($('loadMoreBtn')) {
    const triggerMore = () => { S.page++; void loadSection(false); };
    $('loadMoreBtn').onclick = triggerMore;
    setupInfiniteScroll('loadMoreBtn', triggerMore);
  }
}

function appendBrowseItems(newItems) {
  const list = $('browseList');
  if (!list) { renderBrowseResults(); return; }
  const html = S.section === 'live'
    ? newItems.map(liveRowHtml).join('')
    : newItems.map((i) => cardHtml(S.section === 'movies' ? 'movie' : 'series', i)).join('');
  list.insertAdjacentHTML('beforeend', html);
  bindBrowseHandlers(list);
  const lm = $('loadMoreBtn');
  if (lm) {
    if (S.browse.items.length < S.browse.total) {
      lm.disabled = false;
      lm.textContent = 'Afficher plus (' + S.browse.items.length + ' / ' + S.browse.total + ')';
      setupInfiniteScroll('loadMoreBtn', () => { S.page++; void loadSection(false); });
    } else {
      if (infiniteObs) { infiniteObs.disconnect(); infiniteObs = null; }
      lm.remove();
    }
  }
}

/* --- Playback routing (respects global target: Samsung TV vs PC vs iPhone) --- */
function toTizenNextEp(nextEp) {
  if (!nextEp || !nextEp.payload) return undefined;
  return {
    payload: nextEp.payload,
    title: nextEp.titleHint || nextEp.label || 'Épisode suivant',
    ...(nextEp.startSecs > 0 ? { startSecs: Math.floor(nextEp.startSecs) } : {})
  };
}

async function playByTarget(payload, opts = {}) {
  if (S.target === 'phone') {
    if (S.hlsAvailable && canNativeHls()) {
      await watchInSafari(payload, opts);
    } else {
      await withBusy(opts.btn, () => watchInVlc(payload, opts));
    }
    return;
  }
  await withBusy(opts.btn, () => triggerPlay(payload, S.target, opts));
}

let pendingLaunchTimer = null;
async function triggerPlay(payload, screenTarget, opts = {}) {
  const tgt = screenTarget === 'samsung' ? 'samsung' : screenTarget === 'pc' ? 'pc' : (S.target === 'samsung' ? 'samsung' : 'pc');
  try {
    const body = { ...payload, target: tgt };
    if (tgt === 'samsung' && opts.nextEp) {
      const nextCmd = toTizenNextEp(opts.nextEp);
      if (nextCmd) body.nextEp = nextCmd;
    }
    const r = await post('/api/play', body);
    closeSheets();
    S.playerView = tgt;
    if (tgt === 'samsung') S.lastSamsungPayload = payload;
    else S.pcPayload = payload;
    S.pendingLaunch = {
      target: tgt,
      title: r.title || opts.titleHint || 'Lecture en cours',
      until: Date.now() + 12000
    };
    clearTimeout(pendingLaunchTimer);
    pendingLaunchTimer = setTimeout(() => {
      if (S.pendingLaunch && Date.now() >= S.pendingLaunch.until) {
        S.pendingLaunch = null;
        if (S.tab === 'player') renderPlayer();
      }
    }, 12200);
    const where = tgt === 'samsung' ? 'la TV Samsung' : 'le PC';
    toast('Lancement sur ' + where + (r.title ? ' : ' + r.title : ''));
    switchTab('player');
  } catch (e) { toast(e.message); }
}

/* --- Built-in Safari HLS playback + progress sync + episode chaining --- */
let lastVlcStreamUrl = '';
let hlsDragSeek = false;
let hlsReqSeq = 0;
let hlsLastProgressSentAt = 0;

function syncHlsProgress(force = false) {
  if (!S.hls || !S.hls.started || S.hls.live) return;
  const p = S.hls.payload;
  if (!p || p.type === 'live') return;
  const now = Date.now();
  if (!force && now - hlsLastProgressSentAt < 15000) return;
  const v = $('hlsVideo');
  const pos = (S.hls.startSecs || 0) + Math.floor(v?.currentTime || 0);
  if (pos < 5) return;
  hlsLastProgressSentAt = now;
  void fetch('/api/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: p.type,
      id: p.id,
      seriesId: p.seriesId,
      ...(p.sourceId ? { sourceId: p.sourceId } : {}),
      title: $('hlsTitle').textContent || '',
      positionSecs: pos,
      durationSecs: S.hls.durationSecs || null
    }),
    keepalive: true
  }).catch(() => {});
}

function stopHlsPlayback(notifyServer = true) {
  syncHlsProgress(true);
  hlsReqSeq++;
  const v = $('hlsVideo');
  if (v) {
    try { v.pause(); } catch {}
    v.removeAttribute('src');
    try { v.load(); } catch {}
  }
  $('hlsPlayOverlay').classList.remove('show');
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
  if (!keepOpen) closeSheets(false, true);
  $('hlsTitle').textContent = opts.titleHint || 'Lecture sur cet iPhone';
  $('hlsSeekWrap').style.display = 'none';
  $('hlsAudioWrap').style.display = 'none';
  $('hlsRetryBtn').style.display = 'none';
  $('hlsPlayOverlay').classList.remove('show');
  const nextEp = opts.nextEp || null;
  $('hlsNextEpBtn').style.display = nextEp ? 'flex' : 'none';
  if (nextEp) $('hlsNextEpBtn').textContent = '⏭ Suivant : ' + nextEp.label;

  const v = $('hlsVideo');
  try { v.pause(); } catch {}
  v.removeAttribute('src');
  try { v.load(); } catch {}

  if (!canNativeHls()) {
    S.hls = { payload, nextEp, sessionId: null, started: false, startSecs: 0, durationSecs: null, audioTracks: [], selectedAudio: 0, live: payload.type === 'live', local: false };
    $('hlsBadge').textContent = 'Safari iOS / Mac requis';
    $('hlsBadge').className = 'badge';
    $('hlsStatus').style.display = 'block';
    $('hlsStatus').className = 'hls-note';
    $('hlsStatus').textContent = 'Ce navigateur ne lit pas la vidéo intégrée (Safari iPhone/iPad/Mac requis). Touchez « Ouvrir dans VLC » ci-dessous.';
    openSheet('hlsSheet');
    return;
  }

  $('hlsBadge').textContent = 'Préparation de la vidéo…';
  $('hlsBadge').className = 'badge';
  $('hlsStatus').style.display = 'block';
  $('hlsStatus').className = 'hls-note';
  $('hlsStatus').textContent = 'Préparation en cours (1 à 3 secondes)…';
  S.hls = { payload, nextEp, sessionId: null, started: true, startSecs: opts.startSecs || 0, durationSecs: null, audioTracks: [], selectedAudio: 0, live: payload.type === 'live', local: false };
  openSheet('hlsSheet');

  try {
    const reqBody = { ...payload };
    if (typeof opts.startSecs === 'number' && opts.startSecs > 0) reqBody.startSecs = Math.floor(opts.startSecs);
    if (typeof opts.audioOrder === 'number' && opts.audioOrder >= 0) reqBody.audioOrder = opts.audioOrder;
    const r = await post('/api/hls/start', reqBody, { timeoutMs: 25000 });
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
      nextEp,
      sessionId: r.sessionId,
      started: true,
      startSecs: r.startSecs || 0,
      durationSecs: r.durationSecs || null,
      audioTracks: Array.isArray(r.audioTracks) ? r.audioTracks : [],
      selectedAudio: r.selectedAudio || 0,
      live: Boolean(r.live),
      local: Boolean(r.local)
    };
    hlsLastProgressSentAt = 0;
    $('hlsTitle').textContent = r.title || 'Lecture sur cet iPhone';
    $('hlsBadge').textContent = r.local
      ? 'Fichier local • Sans couper la TV'
      : (r.live ? 'Direct via le PC' : 'Streaming via le PC');
    $('hlsBadge').className = 'badge' + (r.local ? ' badge-ok' : '');

    if (!r.live && r.durationSecs > 0) {
      $('hlsSeekWrap').style.display = 'block';
      $('hlsSeekBar').max = String(Math.floor(r.durationSecs));
      $('hlsSeekBar').value = String(r.startSecs || 0);
      $('hlsTimeSummary').textContent = fmtTime(r.startSecs || 0) + ' / ' + fmtTime(r.durationSecs);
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
        opt.textContent = parts.join(' — ');
        if (t.audioOrder === S.hls.selectedAudio) opt.selected = true;
        sel.appendChild(opt);
      });
      $('hlsAudioWrap').style.display = 'flex';
    }

    const validPlaylist = typeof r.playlistUrl === 'string' && (r.playlistUrl.startsWith('http://') || r.playlistUrl.startsWith('https://'));
    if (!validPlaylist) throw new Error('Flux vidéo invalide.');

    $('hlsStatus').style.display = 'none';
    v.src = r.playlistUrl;
    v.play().catch(() => {
      $('hlsPlayOverlay').classList.add('show');
    });
  } catch (e) {
    if (mySeq !== hlsReqSeq) return;
    $('hlsBadge').textContent = 'Indisponible';
    $('hlsStatus').style.display = 'block';
    $('hlsStatus').className = 'hls-note err';
    $('hlsStatus').textContent = e.message || 'Impossible de préparer la lecture sur cet iPhone.';
    $('hlsRetryBtn').style.display = 'flex';
  }
}

async function watchInVlc(payload, opts = {}) {
  try {
    const r = await post('/api/media-link', { ...payload, standalone: isStandalonePwa() });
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
    S.vlcNext = opts.nextEp || null;
    $('vlcNextEpBtn').style.display = S.vlcNext ? 'flex' : 'none';
    if (S.vlcNext) $('vlcNextEpBtn').textContent = '⏭ Suivant dans VLC : ' + S.vlcNext.label;
    $('vlcTitle').textContent = r.title || 'Ouvrir dans VLC';
    const badge = $('vlcBadge');
    badge.textContent = r.local ? 'Fichier local • Sans couper la TV' : 'Streaming via le PC';
    badge.className = 'badge' + (r.local ? ' badge-ok' : '');
    $('vlcOpenLink').href = targetUrl;
    $('vlcUrlTxt').textContent = lastVlcStreamUrl;
    closeSheets(false, true);
    openSheet('vlcSheet');
    if ((isIos || isAndroid) && targetUrl !== '#') {
      toast('Ouverture dans VLC…');
      location.href = targetUrl;
    }
  } catch (e) { toast(e.message); }
}

/* --- Detail sheets (thumb-first sticky footer with primary CTA) --- */
let detailReqSeq = 0;

function openDetailContainer(title, bodyHtml, footHtml = '') {
  $('detailTitle').textContent = title;
  $('detailBody').innerHTML = bodyHtml;
  $('detailBody').scrollTop = 0;
  const foot = $('detailFoot');
  if (footHtml) {
    foot.innerHTML = footHtml;
    foot.style.display = 'block';
  } else {
    foot.innerHTML = '';
    foot.style.display = 'none';
  }
  openSheet('detailSheet');
}

function buildPrimaryFooterPlayBtn(prefix, resumeSecs, labelOverride) {
  const playTxt = labelOverride || (resumeSecs ? 'Reprendre (' + fmtTime(resumeSecs) + ')' : 'Lire');
  if (S.target === 'phone') {
    if (S.hlsAvailable) {
      return '<button type="button" class="btn-hls" id="' + prefix + 'Primary" style="margin-bottom:8px">▶ ' + playTxt + ' sur cet iPhone</button>';
    }
    return '<button type="button" class="btn-vlc" id="' + prefix + 'Primary" style="margin-bottom:8px">▶ ' + playTxt + ' dans VLC</button>';
  }
  if (S.target === 'samsung') {
    return '<button type="button" class="btn-primary" id="' + prefix + 'Primary">📺 ' + playTxt + ' sur la TV Samsung</button>';
  }
  return '<button type="button" class="btn-primary" id="' + prefix + 'Primary">🖥 ' + playTxt + ' sur le PC</button>';
}

function buildAltScreenButtons(prefix) {
  const btns = [];
  if (S.target !== 'samsung') btns.push('<button type="button" class="btn-sec" id="' + prefix + 'Samsung">📺 Sur la TV</button>');
  if (S.target !== 'pc') btns.push('<button type="button" class="btn-sec" id="' + prefix + 'Pc">🖥 Sur le PC</button>');
  if (S.target !== 'phone' && S.hlsAvailable) btns.push('<button type="button" class="btn-hls" id="' + prefix + 'Hls">▶ Sur iPhone</button>');
  btns.push('<button type="button" class="btn-vlc" id="' + prefix + 'Vlc">Ouvrir dans VLC</button>');
  let html = '<div class="row-btns">' + btns.slice(0, 2).join('') + '</div>';
  if (btns.length === 3) html += '<div style="margin-bottom:8px">' + btns[2] + '</div>';
  else if (btns.length >= 4) html += '<div class="row-btns">' + btns.slice(2, 4).join('') + '</div>';
  return html;
}

function fromStartLabel() {
  if (S.target === 'phone') return '↺ Depuis le début (iPhone)';
  if (S.target === 'samsung') return '↺ Depuis le début (TV Samsung)';
  return '↺ Depuis le début (PC)';
}

function playFromStart(payload, titleHint, btn) {
  if (S.target === 'phone') {
    if (S.hlsAvailable && canNativeHls()) return watchInSafari(payload, { titleHint, startSecs: 0 });
    return withBusy(btn, () => watchInVlc(payload));
  }
  return withBusy(btn, () => triggerPlay({ ...payload, fromStart: true }, S.target, { titleHint }));
}

function openResumeEpisodeSheet(item) {
  const payload = { type: 'episode', id: item.id, seriesId: item.seriesId || undefined, ...(item.sourceId ? { sourceId: item.sourceId } : {}) };
  let html = '<div class="detail-head">';
  if (item.image) html += '<img class="detail-poster" src="' + esc(item.image) + '" data-fb-kind="hide" alt="" />';
  html += '<div class="detail-meta"><h3>' + esc(item.title) + '</h3>' +
    '<div class="sub">' + (item.nextUp ? 'Épisode suivant prêt' : ('Reprise à ' + fmtTime(item.positionSecs))) + '</div>' +
    (item.nextUp ? '<span class="badge">✨ À suivre</span>' : (item.local ? '<span class="badge badge-ok">Local • Hors-ligne</span>' : '')) +
    '</div></div>';
  html += buildAltScreenButtons('re');
  if (item.positionSecs > 0) {
    html += '<button type="button" class="btn-sec" style="width:100%;margin-bottom:8px" id="reStart">' + fromStartLabel() + '</button>';
  }
  if (item.seriesId) {
    html += '<button type="button" class="btn-sec" id="reOpenSeries" style="width:100%">Voir tous les épisodes de la série</button>';
  }
  const footHtml = buildPrimaryFooterPlayBtn('re', item.nextUp ? 0 : item.positionSecs);
  openDetailContainer(item.title, html, footHtml);
  $('rePrimary').onclick = () => void playByTarget(payload, { titleHint: item.title, startSecs: item.nextUp ? 0 : (item.positionSecs || 0), btn: $('rePrimary') });
  if ($('reSamsung')) $('reSamsung').onclick = () => void withBusy($('reSamsung'), () => triggerPlay(payload, 'samsung', { titleHint: item.title }));
  if ($('rePc')) $('rePc').onclick = () => void withBusy($('rePc'), () => triggerPlay(payload, 'pc', { titleHint: item.title }));
  if ($('reHls')) $('reHls').onclick = () => void watchInSafari(payload, { titleHint: item.title, startSecs: item.nextUp ? 0 : (item.positionSecs || 0) });
  if ($('reVlc')) $('reVlc').onclick = () => void withBusy($('reVlc'), () => watchInVlc(payload));
  if ($('reStart')) $('reStart').onclick = () => void playFromStart(payload, item.title, $('reStart'));
  if ($('reOpenSeries') && item.seriesId) $('reOpenSeries').onclick = () => void openSeriesDetail(item.seriesId, item.sourceId);
}

function findLibraryItem(libId, fallbackTitle) {
  return (
    S.library?.movies?.find((x) => x.libraryId === libId) ||
    S.library?.others?.find((x) => x.libraryId === libId) ||
    S.searchRes?.library?.find((x) => x.libraryId === libId) ||
    (fallbackTitle ? { libraryId: libId, title: fallbackTitle } : null)
  );
}

function openLibraryMovie(libId, fallbackTitle) {
  const m = findLibraryItem(libId, fallbackTitle);
  if (!m) return;
  const payload = { type: 'library', id: libId };
  const subParts = [m.seriesName, fmtSize(m.sizeBytes)].filter(Boolean);
  const badgeTxt = m.source === 'extra' ? 'NAS • Hors-ligne' : 'Fichier local • Hors-ligne';
  let html = '<div class="detail-head">';
  if (m.image) html += '<img class="detail-poster" src="' + esc(m.image) + '" data-fb-kind="hide" alt="" />';
  html += '<div class="detail-meta"><h3>' + esc(m.title) + '</h3>' +
    (subParts.length ? '<div class="sub">' + esc(subParts.join(' • ')) + '</div>' : '') +
    '<span class="badge badge-ok">' + badgeTxt + '</span></div></div>';
  html += buildAltScreenButtons('lib');
  let footHtml = buildPrimaryFooterPlayBtn('lib', m.resumeSecs);
  if (m.resumeSecs) footHtml += '<button type="button" class="btn-sec" style="width:100%" id="libStartBtn">' + fromStartLabel() + '</button>';
  openDetailContainer(m.title, html, footHtml);
  $('libPrimary').onclick = () => void playByTarget(payload, { titleHint: m.title, startSecs: m.resumeSecs || 0, btn: $('libPrimary') });
  if ($('libSamsung')) $('libSamsung').onclick = () => void withBusy($('libSamsung'), () => triggerPlay(payload, 'samsung', { titleHint: m.title }));
  if ($('libPc')) $('libPc').onclick = () => void withBusy($('libPc'), () => triggerPlay(payload, 'pc', { titleHint: m.title }));
  if ($('libHls')) $('libHls').onclick = () => void watchInSafari(payload, { titleHint: m.title, startSecs: m.resumeSecs || 0 });
  if ($('libVlc')) $('libVlc').onclick = () => void withBusy($('libVlc'), () => watchInVlc(payload));
  if ($('libStartBtn')) $('libStartBtn').onclick = () => void playFromStart(payload, m.title, $('libStartBtn'));
}

function stripSeriesPrefix(epTitle, seriesTitle) {
  if (!epTitle || !seriesTitle) return epTitle || '';
  const cleanEp = String(epTitle).trim();
  const cleanSer = String(seriesTitle).trim();
  if (cleanEp.toLowerCase().startsWith(cleanSer.toLowerCase())) {
    const rest = cleanEp.slice(cleanSer.length).replace(/^[\\s\\-:–—]+/, '').trim();
    if (rest.length >= 2) return rest;
  }
  return cleanEp;
}

function openLibrarySeries(idx) {
  const s = S.library?.series[idx];
  if (!s) return;
  const modeCls = S.target === 'phone' ? ' phone' : '';
  const modeLbl = modeTagLabel();
  let html = '<div class="detail-head">';
  if (s.image) html += '<img class="detail-poster" src="' + esc(s.image) + '" data-fb-kind="hide" alt="" />';
  html += '<div class="detail-meta"><h3>' + esc(s.title) + '</h3><div class="sub">' + s.episodes.length + ' épisode(s) • ' + esc(fmtSize(s.totalSizeBytes)) + '</div><span class="badge badge-ok">Hors-ligne</span></div></div>';
  html += '<div class="ep-list">' + s.episodes.map((ep, i) => {
    const shortTitle = stripSeriesPrefix(ep.title, s.title);
    const tag = ep.resumeSecs ? '<span class="mode-tag">' + fmtTime(ep.resumeSecs) + '</span>' : ep.watched ? '<span class="mode-tag ok">✓ Vu</span>' : '';
    return '<div class="row-wrap in-sheet"><div class="row-head">' +
      '<button type="button" class="ep-row" data-lib-ep-idx="' + i + '">' +
        '<span class="ep-title">' + esc(shortTitle) + '</span>' +
        '<span class="ep-meta-tags">' + tag + '<span class="mode-tag' + modeCls + '" data-auto-mode="1">' + modeLbl + '</span></span>' +
      '</button>' +
      '<button type="button" class="more-btn" data-toggle-drawer aria-label="Plus d’options">⋯</button>' +
      '</div><div class="row-drawer">' +
        '<button type="button" class="act-mini tv" data-lib-ep-samsung="' + i + '">📺 TV</button>' +
        '<button type="button" class="act-mini" data-lib-ep-pc="' + i + '">🖥 PC</button>' +
        (S.hlsAvailable ? '<button type="button" class="act-mini phone" data-lib-ep-hls="' + i + '">▶ iPhone</button>' : '') +
        '<button type="button" class="act-mini vlc" data-lib-ep-vlc="' + i + '">VLC</button>' +
      '</div></div>';
  }).join('') + '</div>';

  // Smart primary footer button: in-progress episode, else first unwatched, else first
  const primaryIdx = (() => {
    const inProg = s.episodes.findIndex((e) => e.resumeSecs > 0);
    if (inProg >= 0) return inProg;
    const unwatched = s.episodes.findIndex((e) => !e.watched);
    return unwatched >= 0 ? unwatched : 0;
  })();
  const primaryEp = s.episodes[primaryIdx];
  const primaryShort = primaryEp ? stripSeriesPrefix(primaryEp.title, s.title) : '';
  const footHtml = primaryEp
    ? buildPrimaryFooterPlayBtn('libSer', primaryEp.resumeSecs, (primaryEp.resumeSecs ? 'Reprendre ' : 'Lire ') + primaryShort.slice(0, 26))
    : '';
  openDetailContainer(s.title, html, footHtml);

  const buildNext = (i) => {
    const nxt = s.episodes[i + 1];
    if (!nxt) return null;
    return { payload: { type: 'library', id: nxt.libraryId }, label: stripSeriesPrefix(nxt.title, s.title), titleHint: nxt.title, startSecs: nxt.resumeSecs || 0, nextEp: buildNext(i + 1) };
  };
  if ($('libSerPrimary') && primaryEp) {
    $('libSerPrimary').onclick = () => void playByTarget(
      { type: 'library', id: primaryEp.libraryId },
      { titleHint: primaryEp.title, startSecs: primaryEp.resumeSecs || 0, nextEp: buildNext(primaryIdx), btn: $('libSerPrimary') }
    );
  }
  const body = $('detailBody');
  bindBrowseHandlers(body);
  body.querySelectorAll('[data-lib-ep-idx]').forEach((b) => {
    const i = Number(b.dataset.libEpIdx);
    const ep = s.episodes[i];
    b.onclick = () => void playByTarget({ type: 'library', id: ep.libraryId }, { titleHint: ep.title, startSecs: ep.resumeSecs || 0, nextEp: buildNext(i), btn: b });
  });
  body.querySelectorAll('[data-lib-ep-samsung]').forEach((b) => {
    const i = Number(b.dataset.libEpSamsung);
    const ep = s.episodes[i];
    b.onclick = () => void withBusy(b, () => triggerPlay({ type: 'library', id: ep.libraryId }, 'samsung', { titleHint: ep.title, nextEp: buildNext(i) }));
  });
  body.querySelectorAll('[data-lib-ep-pc]').forEach((b) => {
    const ep = s.episodes[Number(b.dataset.libEpPc)];
    b.onclick = () => void withBusy(b, () => triggerPlay({ type: 'library', id: ep.libraryId }, 'pc', { titleHint: ep.title }));
  });
  body.querySelectorAll('[data-lib-ep-hls]').forEach((b) => {
    const i = Number(b.dataset.libEpHls);
    const ep = s.episodes[i];
    b.onclick = () => void watchInSafari({ type: 'library', id: ep.libraryId }, { titleHint: ep.title, startSecs: ep.resumeSecs || 0, nextEp: buildNext(i) });
  });
  body.querySelectorAll('[data-lib-ep-vlc]').forEach((b) => {
    const i = Number(b.dataset.libEpVlc);
    const ep = s.episodes[i];
    b.onclick = () => void withBusy(b, () => watchInVlc({ type: 'library', id: ep.libraryId }, { nextEp: buildNext(i) }));
  });
}

async function openMovieDetail(id, sourceId) {
  const mySeq = ++detailReqSeq;
  openDetailContainer('Chargement…', '<div class="empty">Chargement de la fiche…</div>');
  try {
    const qs = sourceId ? '&sourceId=' + encodeURIComponent(sourceId) : '';
    const m = await req('/api/movie?id=' + id + qs);
    if (mySeq !== detailReqSeq) return;
    const effSrc = m.sourceId || sourceId || undefined;
    const payload = { type: 'movie', id, ...(effSrc ? { sourceId: effSrc } : {}) };
    const scoreTxt = m.tmdbRating
      ? '★ ' + m.tmdbRating + ' TMDB' + (m.tmdbVoteCount ? ' (' + m.tmdbVoteCount + ')' : '')
      : m.rating ? '★ ' + m.rating : null;
    let html = '<div class="detail-head">';
    if (m.image) html += '<img class="detail-poster" src="' + esc(m.image) + '" data-fb-kind="hide" alt="" />';
    html += '<div class="detail-meta"><h3>' + esc(m.title) + '</h3><div class="sub">' + [m.year, fmtDur(m.durationSecs), m.genre].filter(Boolean).map(esc).join(' • ') + '</div>';
    html += '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">';
    html += m.local ? '<span class="badge badge-ok">Téléchargé • Hors-ligne</span>' : '<span class="badge">Catalogue IPTV</span>';
    if (m.sourceName) html += '<span class="badge" style="color:#fde68a;border-color:rgba(245,158,11,0.45);background:rgba(245,158,11,0.16)">' + esc(m.sourceName) + '</span>';
    if (scoreTxt) html += '<span class="badge" style="color:#fcd34d;border-color:rgba(252,211,77,0.35);background:rgba(252,211,77,0.12)">' + esc(scoreTxt) + '</span>';
    if (m.imdbId) html += '<a class="imdb-link" href="https://www.imdb.com/title/' + encodeURIComponent(m.imdbId) + '/" target="_blank" rel="noopener noreferrer">IMDb ↗</a>';
    html += '</div></div></div>';

    if (m.plot) html += '<p class="meta-line" style="margin:0 0 10px">' + esc(m.plot) + '</p>';
    html += buildAltScreenButtons('m');
    if (m.resumeSecs) html += '<button type="button" class="btn-sec" style="width:100%;margin-bottom:8px" id="mStart">' + fromStartLabel() + '</button>';
    if (m.director) html += '<p class="meta-line"><strong>Réalisation :</strong> ' + esc(m.director) + '</p>';
    if (m.cast) html += '<p class="meta-line"><strong>Casting :</strong> ' + esc(m.cast) + '</p>';

    const dlDisabled = m.local || m.queued;
    const dlLabel = m.local ? '✓ Téléchargé' : m.queued ? '✓ En file' : '⬇ Télécharger (PC)';
    const footHtml = buildPrimaryFooterPlayBtn('m', m.resumeSecs) +
      '<div class="row-btns" style="margin-bottom:0">' +
        '<button type="button" class="btn-sec" id="mFav"' + (m.local ? ' style="grid-column:1/-1"' : '') + '>' + (m.favorite ? '★ Favori' : '☆ Favori') + '</button>' +
        (m.local ? '' : '<button type="button" class="btn-sec" id="mDl"' + (dlDisabled ? ' disabled' : '') + '>' + dlLabel + '</button>') +
      '</div>';

    openDetailContainer(m.title, html, footHtml);
    $('mPrimary').onclick = () => void playByTarget(payload, { titleHint: m.title, startSecs: m.resumeSecs || 0, btn: $('mPrimary') });
    if ($('mSamsung')) $('mSamsung').onclick = () => void withBusy($('mSamsung'), () => triggerPlay(payload, 'samsung', { titleHint: m.title }));
    if ($('mPc')) $('mPc').onclick = () => void withBusy($('mPc'), () => triggerPlay(payload, 'pc', { titleHint: m.title }));
    if ($('mHls')) $('mHls').onclick = () => void watchInSafari(payload, { titleHint: m.title, startSecs: m.resumeSecs || 0 });
    if ($('mVlc')) $('mVlc').onclick = () => void withBusy($('mVlc'), () => watchInVlc(payload));
    if ($('mStart')) $('mStart').onclick = () => void playFromStart(payload, m.title, $('mStart'));
    $('mFav').onclick = () => void withBusy($('mFav'), async () => {
      try {
        const r = await post('/api/favorite', { kind: 'movie', id, favorite: !m.favorite, ...(effSrc ? { sourceId: effSrc } : {}) });
        m.favorite = r.favorite;
        $('mFav').textContent = m.favorite ? '★ Favori' : '☆ Favori';
        toast(m.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris');
        if (S.section === 'favorites') void loadSection(true);
      } catch (e) { toast(e.message); }
    });
    if ($('mDl')) $('mDl').onclick = () => void withBusy($('mDl'), async () => {
      try {
        await post('/api/download', { kind: 'movie', id, ...(effSrc ? { sourceId: effSrc } : {}) });
        $('mDl').textContent = '✓ En file';
        $('mDl').dataset.done = '1';
        toast('Téléchargement ajouté à la file');
      } catch (e) { toast(e.message); }
    }).then(() => { if ($('mDl')?.dataset.done === '1') $('mDl').disabled = true; });
  } catch (e) {
    if (mySeq === detailReqSeq) openDetailContainer('Erreur', '<div class="empty">' + esc(e.message) + '</div>');
  }
}

async function openSeriesDetail(id, sourceId) {
  const mySeq = ++detailReqSeq;
  openDetailContainer('Chargement…', '<div class="empty">Chargement des saisons…</div>');
  try {
    const qs = sourceId ? '&sourceId=' + encodeURIComponent(sourceId) : '';
    const s = await req('/api/series?id=' + id + qs);
    if (mySeq !== detailReqSeq) return;
    const effSrc = s.sourceId || sourceId || undefined;
    const srcPart = effSrc ? { sourceId: effSrc } : {};

    // Smart default season:
    // 1. Season with an in-progress episode
    // 2. Partially watched season
    // 3. Next season after the last completed season
    // 4. First season
    let selSeason = s.seasons[0]?.seasonNumber ?? 1;
    const inProgSeason = s.seasons.find((sn) => sn.episodes.some((ep) => ep.resumeSecs > 0));
    if (inProgSeason) {
      selSeason = inProgSeason.seasonNumber;
    } else {
      const partiallyWatched = s.seasons.find((sn) => sn.episodes.some((ep) => ep.watched) && sn.episodes.some((ep) => !ep.watched));
      if (partiallyWatched) {
        selSeason = partiallyWatched.seasonNumber;
      } else {
        let lastWatchedIdx = -1;
        s.seasons.forEach((sn, idx) => {
          if (sn.episodes.some((ep) => ep.watched)) lastWatchedIdx = idx;
        });
        if (lastWatchedIdx >= 0 && s.seasons[lastWatchedIdx + 1]) {
          selSeason = s.seasons[lastWatchedIdx + 1].seasonNumber;
        }
      }
    }

    // Hydrate queued episodes from persistent backend state
    const queuedEps = new Set();
    s.seasons.forEach((sn) => sn.episodes.forEach((ep) => { if (ep.queued) queuedEps.add(ep.id); }));
    let plotExpanded = false;
    let dlSeasonArmed = false;
    let dlSeasonTimer = null;

    const draw = (preserveScroll = false) => {
      const prevScroll = preserveScroll ? $('detailBody').scrollTop : 0;
      const season = s.seasons.find((x) => x.seasonNumber === selSeason) || s.seasons[0];
      const modeCls = S.target === 'phone' ? ' phone' : '';
      const modeLbl = modeTagLabel();
      dlSeasonArmed = false;
      clearTimeout(dlSeasonTimer);

      let html = '<div class="detail-head">';
      if (s.image) html += '<img class="detail-poster" src="' + esc(s.image) + '" data-fb-kind="hide" alt="" />';
      html += '<div class="detail-meta"><h3>' + esc(s.title) + '</h3><div class="sub">' + [s.year, s.genre, s.rating ? '★ ' + s.rating : null].filter(Boolean).map(esc).join(' • ') + '</div>';
      html += '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">';
      html += '<button type="button" class="btn-sec" id="sFav" style="padding:8px 12px;font-size:13px">' + (s.favorite ? '★ Favori' : '☆ Favori') + '</button>';
      if (s.sourceName) html += '<span class="badge" style="color:#fde68a;border-color:rgba(245,158,11,0.45);background:rgba(245,158,11,0.16)">' + esc(s.sourceName) + '</span>';
      html += '</div></div></div>';

      if (s.plot) {
        const longPlot = s.plot.length > 120;
        html += '<p class="meta-line' + (longPlot && !plotExpanded ? ' plot-clamp' : '') + '" style="margin:0 0 4px">' + esc(s.plot) + '</p>';
        if (longPlot) {
          html += '<button type="button" class="plot-toggle" id="sPlotToggle">' + (plotExpanded ? 'Réduire ▲' : 'Lire la suite ▼') + '</button>';
        }
      }

      if (s.seasons.length > 1) {
        if (s.seasons.length <= 12) {
          html += '<div class="season-pills" id="seasonPills">' + s.seasons.map((sn) => {
            const allWatched = sn.episodes.length > 0 && sn.episodes.every((e) => e.watched);
            return '<button type="button" class="season-pill' + (sn.seasonNumber === selSeason ? ' active' : '') + '" data-season-num="' + sn.seasonNumber + '">S' + sn.seasonNumber + (allWatched ? ' ✓' : '') + '</button>';
          }).join('') + '</div>';
        } else {
          html += '<select class="cat-select" id="seasonSel" aria-label="Saison" style="margin-bottom:8px">' + s.seasons.map((sn) => '<option value="' + sn.seasonNumber + '" ' + (sn.seasonNumber === selSeason ? 'selected' : '') + '>Saison ' + sn.seasonNumber + ' (' + sn.episodes.length + ' ép.)</option>').join('') + '</select>';
        }
      }

      let footHtml = '';
      let primaryEp = null;
      let primaryEpIdx = 0;
      if (season) {
        const remaining = season.episodes.filter((ep) => !ep.local && !queuedEps.has(ep.id)).length;
        html += '<button type="button" class="btn-sec" id="dlSeasonBtn" style="width:100%;margin-bottom:10px"' + (remaining === 0 ? ' disabled' : '') + '>' +
          (remaining === 0 ? '✓ Saison ' + season.seasonNumber + ' téléchargée ou en file' : '⬇ Télécharger la saison ' + season.seasonNumber + ' (' + remaining + ' ép.)') +
          '</button>';
        html += '<div class="ep-list">' + season.episodes.map((ep, i) => {
          const isDone = ep.local || queuedEps.has(ep.id);
          const epCode = 'E' + String(ep.episodeNum).padStart(2, '0');
          const shortTitle = stripSeriesPrefix(ep.title, s.title);
          const statusTag = ep.resumeSecs
            ? '<span class="mode-tag">' + fmtTime(ep.resumeSecs) + '</span>'
            : ep.watched
              ? '<span class="mode-tag ok">✓</span>'
              : ep.local
                ? '<span class="mode-tag ok">Local</span>'
                : '';
          return '<div class="row-wrap in-sheet"><div class="row-head">' +
            '<button type="button" class="ep-row" data-ep-idx="' + i + '">' +
              '<span class="ep-title"><strong>' + epCode + '</strong> — ' + esc(shortTitle) + '</span>' +
              '<span class="ep-meta-tags">' + statusTag + '<span class="mode-tag' + modeCls + '" data-auto-mode="1">' + modeLbl + '</span></span>' +
            '</button>' +
            '<button type="button" class="dl-inline-btn' + (isDone ? ' done' : '') + '" data-ep-dl="' + ep.id + '" aria-label="Télécharger sur PC"' + (isDone ? ' disabled' : '') + '>' + (ep.local ? '✓' : queuedEps.has(ep.id) ? '⏳' : '⬇') + '</button>' +
            '<button type="button" class="more-btn" data-toggle-drawer aria-label="Plus d’options">⋯</button>' +
            '</div><div class="row-drawer">' +
              '<button type="button" class="act-mini tv" data-ep-samsung="' + i + '">📺 TV</button>' +
              '<button type="button" class="act-mini" data-ep-pc="' + i + '">🖥 PC</button>' +
              (S.hlsAvailable ? '<button type="button" class="act-mini phone" data-ep-hls="' + i + '">▶ iPhone</button>' : '') +
              '<button type="button" class="act-mini vlc" data-ep-vlc="' + i + '">VLC</button>' +
            '</div></div>';
        }).join('') + '</div>';

        const inProgIdx = season.episodes.findIndex((e) => e.resumeSecs > 0);
        const unwatchedIdx = season.episodes.findIndex((e) => !e.watched);
        primaryEpIdx = inProgIdx >= 0 ? inProgIdx : (unwatchedIdx >= 0 ? unwatchedIdx : 0);
        primaryEp = season.episodes[primaryEpIdx] || null;
        if (primaryEp) {
          const code = 'S' + String(primaryEp.season).padStart(2, '0') + 'E' + String(primaryEp.episodeNum).padStart(2, '0');
          const lbl = primaryEp.resumeSecs
            ? 'Reprendre ' + code + ' (' + fmtTime(primaryEp.resumeSecs) + ')'
            : 'Lire ' + code;
          footHtml = buildPrimaryFooterPlayBtn('ser', primaryEp.resumeSecs, lbl);
        }
      }

      openDetailContainer(s.title, html, footHtml);
      if (preserveScroll) $('detailBody').scrollTop = prevScroll;

      const body = $('detailBody');
      bindBrowseHandlers(body);
      const epFullTitle = (ep) => s.title + ' S' + String(ep.season).padStart(2, '0') + 'E' + String(ep.episodeNum).padStart(2, '0');
      const buildNext = (i) => {
        if (!season) return null;
        const nxt = season.episodes[i + 1];
        if (!nxt) return null;
        return {
          payload: { type: 'episode', id: nxt.episodeId ?? nxt.id, seriesId: id, ...srcPart },
          label: 'E' + String(nxt.episodeNum).padStart(2, '0'),
          titleHint: epFullTitle(nxt),
          startSecs: nxt.resumeSecs || 0,
          nextEp: buildNext(i + 1)
        };
      };

      if ($('serPrimary') && primaryEp) {
        $('serPrimary').onclick = () => void playByTarget(
          { type: 'episode', id: primaryEp.id, seriesId: id, ...srcPart },
          { titleHint: epFullTitle(primaryEp), startSecs: primaryEp.resumeSecs || 0, nextEp: buildNext(primaryEpIdx), btn: $('serPrimary') }
        );
      }
      if ($('sPlotToggle')) {
        $('sPlotToggle').onclick = () => { plotExpanded = !plotExpanded; draw(true); };
      }
      $('sFav').onclick = () => void withBusy($('sFav'), async () => {
        try {
          const r = await post('/api/favorite', { kind: 'series', id, favorite: !s.favorite, ...srcPart });
          s.favorite = r.favorite;
          $('sFav').textContent = s.favorite ? '★ Favori' : '☆ Favori';
          toast(s.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris');
          if (S.section === 'favorites') void loadSection(true);
        } catch (e) { toast(e.message); }
      });
      if ($('seasonSel')) $('seasonSel').onchange = (e) => { selSeason = Number(e.target.value); draw(false); };
      if ($('seasonPills')) {
        $('seasonPills').querySelectorAll('[data-season-num]').forEach((b) => {
          b.onclick = () => { selSeason = Number(b.dataset.seasonNum); draw(false); };
        });
      }
      if ($('dlSeasonBtn') && season) {
        $('dlSeasonBtn').onclick = () => {
          const rem = season.episodes.filter((ep) => !ep.local && !queuedEps.has(ep.id)).length;
          if (rem > 3 && !dlSeasonArmed) {
            dlSeasonArmed = true;
            $('dlSeasonBtn').classList.add('armed');
            $('dlSeasonBtn').textContent = 'Confirmer : télécharger ' + rem + ' épisodes ?';
            clearTimeout(dlSeasonTimer);
            dlSeasonTimer = setTimeout(() => {
              dlSeasonArmed = false;
              if ($('dlSeasonBtn')) {
                $('dlSeasonBtn').classList.remove('armed');
                $('dlSeasonBtn').textContent = '⬇ Télécharger la saison ' + season.seasonNumber + ' (' + rem + ' ép.)';
              }
            }, 3500);
            return;
          }
          dlSeasonArmed = false;
          clearTimeout(dlSeasonTimer);
          void withBusy($('dlSeasonBtn'), async () => {
            try {
              const r = await post('/api/download', { kind: 'season', seriesId: id, seasonNumber: season.seasonNumber, ...srcPart });
              season.episodes.forEach((ep) => { if (!ep.local) queuedEps.add(ep.id); });
              toast(r.added > 0 ? r.added + ' épisode(s) ajouté(s) à la file' : 'Déjà téléchargé ou en file');
              draw(true);
            } catch (e) { toast(e.message); }
          });
        };
      }

      if (season) {
        body.querySelectorAll('[data-ep-idx]').forEach((b) => {
          const i = Number(b.dataset.epIdx);
          const ep = season.episodes[i];
          b.onclick = () => void playByTarget(
            { type: 'episode', id: ep.id, seriesId: id, ...srcPart },
            { titleHint: epFullTitle(ep), startSecs: ep.resumeSecs || 0, nextEp: buildNext(i), btn: b }
          );
        });
        body.querySelectorAll('[data-ep-samsung]').forEach((b) => {
          const i = Number(b.dataset.epSamsung);
          const ep = season.episodes[i];
          b.onclick = () => void withBusy(b, () => triggerPlay({ type: 'episode', id: ep.id, seriesId: id, ...srcPart }, 'samsung', { titleHint: epFullTitle(ep), nextEp: buildNext(i) }));
        });
        body.querySelectorAll('[data-ep-pc]').forEach((b) => {
          const ep = season.episodes[Number(b.dataset.epPc)];
          b.onclick = () => void withBusy(b, () => triggerPlay({ type: 'episode', id: ep.id, seriesId: id, ...srcPart }, 'pc', { titleHint: epFullTitle(ep) }));
        });
        body.querySelectorAll('[data-ep-hls]').forEach((b) => {
          const i = Number(b.dataset.epHls);
          const ep = season.episodes[i];
          b.onclick = () => void watchInSafari(
            { type: 'episode', id: ep.id, seriesId: id, ...srcPart },
            { titleHint: epFullTitle(ep), startSecs: ep.resumeSecs || 0, nextEp: buildNext(i) }
          );
        });
        body.querySelectorAll('[data-ep-vlc]').forEach((b) => {
          const i = Number(b.dataset.epVlc);
          const ep = season.episodes[i];
          b.onclick = () => void withBusy(b, () => watchInVlc({ type: 'episode', id: ep.id, seriesId: id, ...srcPart }, { nextEp: buildNext(i) }));
        });
        body.querySelectorAll('[data-ep-dl]').forEach((b) => {
          b.onclick = async () => {
            const epId = Number(b.dataset.epDl);
            b.disabled = true;
            try {
              await post('/api/download', { kind: 'series', id: epId, seriesId: id, ...srcPart });
              queuedEps.add(epId);
              b.classList.add('done');
              b.textContent = '⏳';
              toast('Épisode ajouté à la file');
              const rem = season.episodes.filter((ep) => !ep.local && !queuedEps.has(ep.id)).length;
              const sb = $('dlSeasonBtn');
              if (sb) {
                sb.disabled = rem === 0;
                sb.classList.remove('armed');
                sb.textContent = rem === 0
                  ? '✓ Saison ' + season.seasonNumber + ' téléchargée ou en file'
                  : '⬇ Télécharger la saison ' + season.seasonNumber + ' (' + rem + ' ép.)';
              }
            } catch (e) { toast(e.message); b.disabled = false; }
          };
        });
      }
    };
    draw(false);
  } catch (e) {
    if (mySeq === detailReqSeq) openDetailContainer('Erreur', '<div class="empty">' + esc(e.message) + '</div>');
  }
}

/* --- D-Pad with pointer capture & safe timer cleanup --- */
const activeRepeatStoppers = new Set();
function stopAllDpadRepeat() {
  activeRepeatStoppers.forEach((fn) => fn());
  activeRepeatStoppers.clear();
}
function sendNav(action) {
  if (navigator.vibrate) navigator.vibrate(12);
  void post('/api/nav', { action, target: getRemoteNavScreen() }).catch((e) => toast(e.message));
}
function bindRepeat(btn, action) {
  let holdTimer = null, repTimer = null;
  const stop = () => {
    clearTimeout(holdTimer);
    clearInterval(repTimer);
    holdTimer = null;
    repTimer = null;
    activeRepeatStoppers.delete(stop);
  };
  btn.onpointerdown = (e) => {
    e.preventDefault();
    try { btn.setPointerCapture(e.pointerId); } catch {}
    sendNav(action);
    if (['up','down','left','right'].includes(action)) {
      activeRepeatStoppers.add(stop);
      holdTimer = setTimeout(() => { repTimer = setInterval(() => sendNav(action), 130); }, 360);
    }
  };
  btn.onpointerup = stop;
  btn.onpointercancel = stop;
  btn.onlostpointercapture = stop;
}
$('tabRemote').querySelectorAll('[data-nav]').forEach((b) => bindRepeat(b, b.dataset.nav));
$('remoteTargetBtn').onclick = () => {
  S.remoteTarget = getRemoteNavScreen() === 'samsung' ? 'pc' : 'samsung';
  updateTargetUi();
  toast(S.remoteTarget === 'samsung' ? 'Télécommande : TV Samsung' : 'Télécommande : PC');
};
$('toggleTvKbd').onclick = () => {
  const form = $('tvSearchForm');
  const open = form.classList.toggle('open');
  $('toggleTvKbd').classList.toggle('active', open);
  if (open) $('tvQ').focus();
  else $('tvQ').blur();
};
$('tvSearchForm').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('tvQ').value.trim();
  if (!q) return;
  try {
    const tgt = getRemoteNavScreen();
    await post('/api/tv-search', { query: q, target: tgt });
    $('tvQ').value = '';
    $('tvQ').blur();
    $('tvSearchForm').classList.remove('open');
    $('toggleTvKbd').classList.remove('active');
    toast(tgt === 'samsung' ? 'Recherche envoyée à la TV Samsung' : 'Recherche envoyée au PC');
  } catch (err) { toast(err.message); }
};
$('vDown').onclick = () => void post('/api/player', { action: 'volumeDelta', value: -5, target: 'pc' }).catch((e) => toast(e.message));
$('vUp').onclick = () => void post('/api/player', { action: 'volumeDelta', value: 5, target: 'pc' }).catch((e) => toast(e.message));
$('vMute').onclick = () => void post('/api/player', { action: 'mute', target: 'pc' }).catch((e) => toast(e.message));

/* --- TV Samsung & PC Player tab (optimistic launch + 1-tap iPhone handoff + thumb zone) --- */
let dragSeek = false, dragVol = false;
let seekLockUntil = 0, volLockUntil = 0, lastVolSentAt = 0;
let stopConfirmTimer = null, stopArmed = false;

async function handoffToPhone(screen, payload, title, startSecs) {
  try {
    await post('/api/player', { action: 'stop', target: screen });
  } catch {}
  S.pendingLaunch = null;
  setTimeout(() => {
    void watchInSafari(payload, { titleHint: title, startSecs: startSecs > 5 ? Math.floor(startSecs) : 0 });
  }, 260);
}

function renderPlayer() {
  const root = $('tabPlayer');
  clearPendingIfStarted();
  const screen = getActivePlayerScreen();
  if (!screen) {
    dragSeek = false;
    dragVol = false;
    stopArmed = false;
    clearTimeout(stopConfirmTimer);
    if (S.pendingLaunch && Date.now() < S.pendingLaunch.until) {
      const where = S.pendingLaunch.target === 'samsung' ? 'la TV Samsung' : 'le PC';
      root.innerHTML = '<div class="empty" id="playerPendingRoot" style="margin:auto 0">' +
        '<div class="pulsing" style="font-size:40px;margin-bottom:10px">' + (S.pendingLaunch.target === 'samsung' ? '📺' : '🖥') + '</div>' +
        '<strong style="color:var(--text);font-size:15.5px">Démarrage sur ' + where + '…</strong><br/>' +
        '<div style="margin:8px 0 18px;color:#c7d2fe;font-weight:600">' + esc(S.pendingLaunch.title) + '</div>' +
        '<button type="button" class="btn-sec" style="max-width:220px;margin:0 auto" id="goBrowse">Retour au catalogue</button></div>';
      $('goBrowse').onclick = () => switchTab('browse');
      return;
    }
    if (!$('playerEmptyRoot')) {
      root.innerHTML = '<div class="empty" id="playerEmptyRoot" style="margin:auto 0"><div style="font-size:38px;margin-bottom:10px">📺</div><strong style="color:var(--text);font-size:15px">Aucune lecture en cours</strong><br/><br/>Sélectionnez un film, une série, une chaîne ou un programme du Guide TV dans le Catalogue.<br/><br/><button type="button" class="btn-primary" style="max-width:220px;margin:0 auto" id="goBrowse">Ouvrir le catalogue</button></div>';
      $('goBrowse').onclick = () => switchTab('browse');
    }
    return;
  }

  const isSamsung = screen === 'samsung';
  const bothActive = isSamsungPlayerActive() && isPcPlayerActive();
  const p = isSamsung ? S.tizen.player : S.player;
  const isVod = isSamsung ? !p.live : (typeof p.durationSecs === 'number' && p.durationSecs > 0);
  const hasDur = isSamsung
    ? (!p.live && typeof p.durationSecs === 'number' && p.durationSecs > 0)
    : (typeof p.durationSecs === 'number' && p.durationSecs > 0);
  const handoffPayload = isSamsung ? (p.payload || S.lastSamsungPayload) : S.pcPayload;
  const canHandoff = Boolean(S.hlsAvailable && canNativeHls() && handoffPayload);
  const layoutKey = screen + ':' + (isVod ? 'v' : 'l') + ':' + (hasDur ? '1' : '0') + ':' + (bothActive ? '2' : '1') + ':' + (canHandoff ? 'h' : 'n');
  const existing = $('playerActiveRoot');

  if (!existing || existing.dataset.layoutKey !== layoutKey) {
    dragSeek = false;
    dragVol = false;
    stopArmed = false;
    clearTimeout(stopConfirmTimer);
    root.innerHTML = '<div class="player-wrap" id="playerActiveRoot" data-layout-key="' + layoutKey + '">' +
      '<div class="player-top">' +
        (bothActive
          ? '<div class="player-switch">' +
              '<button type="button" id="swSamsung" class="' + (isSamsung ? 'active' : '') + '">📺 TV Samsung</button>' +
              '<button type="button" id="swPc" class="' + (!isSamsung ? 'active' : '') + '">🖥 PC</button>' +
            '</div>'
          : '') +
        '<span class="badge" id="pBadge"></span>' +
        '<div class="player-title" id="pTitle"></div>' +
        '<div class="player-meta" id="pMeta"></div>' +
      '</div>' +
      '<div class="player-controls">' +
        (hasDur ? '<div class="seek-wrap"><input type="range" class="range" id="seekBar" min="0" max="1" value="0" aria-label="Progression" /><div class="time-row"><span id="pPos">00:00</span><span id="pDur">00:00</span></div></div>' : '') +
        '<div class="transport">' +
          '<button type="button" class="tr-sec" id="trPrev">' + (isVod ? '−10s' : (isSamsung ? '−30s' : '◀ Préc.')) + '</button>' +
          '<button type="button" class="tr-main" id="trToggle" aria-label="Lecture / Pause">▶</button>' +
          '<button type="button" class="tr-sec" id="trNext">' + (isVod ? '+30s' : (isSamsung ? '+30s' : 'Suiv. ▶')) + '</button>' +
        '</div>' +
        (isSamsung
          ? '<div style="font-size:12px;color:var(--muted);text-align:center">Volume : télécommande TV ou barre de son</div>'
          : '<div class="vol-row"><button type="button" class="icon-btn" id="pMuteBtn" aria-label="Muet">🔊</button><input type="range" class="range" id="volBar" min="0" max="100" value="100" aria-label="Volume" /><span id="pVolPct" style="width:40px;text-align:right;font-size:13px">100%</span></div>') +
        '<div class="player-actions">' +
          '<button type="button" class="act-chip" id="pAudio">🎵 Audio</button>' +
          '<button type="button" class="act-chip" id="pSub">💬 Sous-titres</button>' +
          (isSamsung ? '<button type="button" class="act-chip" id="pResync">🔄 Sync son</button>' : '') +
          (isSamsung && !isVod ? '<button type="button" class="act-chip" id="pLiveSync">🛡 Anti-décalage</button>' : '') +
          (!isSamsung && hasDur ? '<button type="button" class="act-chip" id="pPrevCh">⏮ Précédent</button><button type="button" class="act-chip" id="pNextCh">⏭ Suivant</button>' : '') +
          (!isSamsung ? '<button type="button" class="act-chip" id="pFs">⛶ Plein écran</button>' : '') +
          '<button type="button" class="act-chip stop" id="pStop"' + (isSamsung ? ' style="grid-column:1/-1"' : '') + '>⏹ Arrêter</button>' +
          (canHandoff ? '<button type="button" class="act-chip handoff" id="pHandoffPhone">📱 Basculer sur cet iPhone</button>' : '') +
        '</div>' +
      '</div></div>';

    if ($('swSamsung')) $('swSamsung').onclick = () => { S.playerView = 'samsung'; renderPlayer(); renderMini(); };
    if ($('swPc')) $('swPc').onclick = () => { S.playerView = 'pc'; renderPlayer(); renderMini(); };

    const act = (action, value, msg) => post('/api/player', { action, value, target: screen }).then((r) => {
      if (r.player) S.player = r.player;
      if (r.tizen) S.tizen = r.tizen;
      renderPlayer();
      renderMini();
      if (msg) toast(msg);
    }).catch((e) => toast(e.message));

    const sb = $('seekBar');
    if (sb) {
      const startSeek = () => { dragSeek = true; };
      const endSeek = () => { dragSeek = false; seekLockUntil = Date.now() + 1200; };
      sb.addEventListener('pointerdown', startSeek);
      sb.addEventListener('touchstart', startSeek, { passive: true });
      sb.addEventListener('pointerup', endSeek);
      sb.addEventListener('pointercancel', endSeek);
      sb.addEventListener('touchend', endSeek);
      sb.addEventListener('touchcancel', endSeek);
      sb.oninput = (e) => { if ($('pPos')) $('pPos').textContent = fmtTime(Number(e.target.value)); };
      sb.onchange = (e) => { dragSeek = false; seekLockUntil = Date.now() + 1400; void act('seek', Number(e.target.value)); };
    }
    const vb = $('volBar');
    if (vb) {
      const startVol = () => { dragVol = true; };
      const endVol = () => { dragVol = false; volLockUntil = Date.now() + 800; };
      vb.addEventListener('pointerdown', startVol);
      vb.addEventListener('touchstart', startVol, { passive: true });
      vb.addEventListener('pointerup', endVol);
      vb.addEventListener('pointercancel', endVol);
      vb.addEventListener('touchend', endVol);
      vb.addEventListener('touchcancel', endVol);
      vb.oninput = (e) => {
        const v = Math.round(Number(e.target.value));
        if ($('pVolPct')) $('pVolPct').textContent = v + '%';
        const now = Date.now();
        if (now - lastVolSentAt >= 150) {
          lastVolSentAt = now;
          volLockUntil = now + 800;
          void post('/api/player', { action: 'volume', value: v, target: 'pc' }).catch(() => {});
        }
      };
      vb.onchange = (e) => { dragVol = false; volLockUntil = Date.now() + 1000; void act('volume', Number(e.target.value)); };
    }

    if ($('pMuteBtn')) $('pMuteBtn').onclick = () => void act('mute');
    $('trToggle').onclick = () => void act('toggle');
    $('trPrev').onclick = () => void (isVod ? act('seekDelta', -10) : (isSamsung ? act('seekDelta', -30) : act('previous')));
    $('trNext').onclick = () => void (isVod ? act('seekDelta', 30) : (isSamsung ? act('seekDelta', 30) : act('next')));
    $('pAudio').onclick = () => void act('cycleAudio', undefined, 'Changement de piste audio demandé');
    $('pSub').onclick = () => void act('cycleSubtitle', undefined, 'Changement de sous-titres demandé');
    if ($('pResync')) $('pResync').onclick = () => void act('resync', undefined, 'Resynchronisation son/image demandée');
    if ($('pLiveSync')) $('pLiveSync').onclick = () => void act('toggleLiveSync', undefined, 'Bascule du mode anti-décalage PC demandée');
    if ($('pPrevCh')) $('pPrevCh').onclick = () => void act('previous');
    if ($('pNextCh')) $('pNextCh').onclick = () => void act('next');
    if ($('pFs')) $('pFs').onclick = () => void act('fullscreen');
    if ($('pHandoffPhone')) {
      $('pHandoffPhone').onclick = () => void withBusy($('pHandoffPhone'), () => {
        const curP = isSamsung ? S.tizen.player : S.player;
        const hp = isSamsung ? (curP.payload || S.lastSamsungPayload) : S.pcPayload;
        if (!hp) return Promise.resolve();
        const curPos = !curP.live && curP.positionSecs > 5 ? curP.positionSecs : 0;
        return handoffToPhone(screen, hp, curP.title || 'Lecture sur cet iPhone', curPos);
      });
    }
    $('pStop').onclick = () => {
      const btn = $('pStop');
      if (!stopArmed) {
        stopArmed = true;
        btn.classList.add('armed');
        btn.textContent = 'Confirmer l’arrêt ?';
        clearTimeout(stopConfirmTimer);
        stopConfirmTimer = setTimeout(() => {
          stopArmed = false;
          if ($('pStop')) { $('pStop').classList.remove('armed'); $('pStop').textContent = '⏹ Arrêter'; }
        }, 2500);
        return;
      }
      stopArmed = false;
      clearTimeout(stopConfirmTimer);
      void act('stop');
    };
  }

  $('pBadge').textContent = isSamsung
    ? (isVod ? '📺 En lecture sur la TV Samsung' : '📡 En direct sur la TV Samsung')
    : (isVod ? '🖥 En lecture sur le PC' : '📡 En direct sur le PC');
  $('pTitle').textContent = p.title || 'Lecture en cours';
  const metaParts = isSamsung
    ? [p.local ? 'Fichier local (4K)' : 'Streaming', p.audioTrack, p.subtitleTrack ? ('ST: ' + p.subtitleTrack) : null]
    : [p.source === 'local' ? 'Fichier local' : 'Streaming', p.audioTrack];
  $('pMeta').textContent = metaParts.filter(Boolean).join(' • ');
  $('pAudio').textContent = p.audioTrack ? ('🎵 ' + String(p.audioTrack).slice(0, 14)) : '🎵 Audio';
  $('pSub').textContent = p.subtitleTrack ? ('💬 ' + String(p.subtitleTrack).slice(0, 14)) : '💬 Sous-titres';
  $('trToggle').textContent = p.state === 'playing' ? '⏸' : '▶';
  if ($('pMuteBtn')) $('pMuteBtn').textContent = p.muted ? '🔇' : '🔊';
  if ($('pFs')) $('pFs').classList.toggle('active', Boolean(p.fullscreen));
  const now = Date.now();
  if (hasDur && $('seekBar')) {
    const dur = Math.floor(p.durationSecs);
    const pos = Math.floor(p.positionSecs || 0);
    $('seekBar').max = String(dur);
    $('pDur').textContent = fmtTime(dur);
    if (!dragSeek && now >= seekLockUntil) {
      $('seekBar').value = String(pos);
      $('pPos').textContent = fmtTime(pos);
    }
  }
  if (!isSamsung && !dragVol && now >= volLockUntil && $('volBar')) {
    const vol = Math.round(p.volume ?? 100);
    $('volBar').value = String(vol);
    $('pVolPct').textContent = vol + '%';
  }
}

function renderMini() {
  const mp = $('mini');
  const screen = getActivePlayerScreen();
  if (!screen || S.tab === 'player') {
    mp.classList.add('hidden');
    document.body.classList.remove('mini-shown');
    return;
  }
  const isSamsung = screen === 'samsung';
  const p = isSamsung ? S.tizen.player : S.player;
  const label = isSamsung ? 'TV Samsung' : 'PC';
  mp.classList.remove('hidden');
  document.body.classList.add('mini-shown');
  $('miniTitle').textContent = p.title || ('Lecture sur ' + label);
  const hasDur = isSamsung ? (!p.live && p.durationSecs > 0) : Boolean(p.durationSecs);
  $('miniSub').textContent = hasDur
    ? ((p.state === 'playing' ? label + ' • ' : label + ' en pause • ') + fmtTime(p.positionSecs))
    : ('En direct • ' + label);
  $('miniToggle').textContent = p.state === 'playing' ? '⏸' : '▶';
  const pct = hasDur && p.durationSecs > 0 ? Math.max(0, Math.min(100, Math.round(((p.positionSecs || 0) / p.durationSecs) * 100))) : 0;
  if ($('miniProgFill')) $('miniProgFill').style.width = pct + '%';
}

/* --- Persistent 3-panel tab switching (preserves Browse scroll!) --- */
function switchTab(next) {
  stopAllDpadRepeat();
  S.tab = next;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === S.tab));
  $('tabBrowse').classList.toggle('active', S.tab === 'browse');
  $('tabRemote').classList.toggle('active', S.tab === 'remote');
  $('tabPlayer').classList.toggle('active', S.tab === 'player');
  if (S.tab === 'remote') $('tabRemote').scrollTop = 0;
  if (S.tab === 'player') { $('tabPlayer').scrollTop = 0; renderPlayer(); }
  if ($('scrollTopBtn')) {
    $('scrollTopBtn').classList.toggle('show', S.tab === 'browse' && $('tabBrowse').scrollTop > 450);
  }
  renderMini();
}

/* --- Bottom sheet open/close + swipe-down + History API back-swipe --- */
const SHEET_IDS = ['targetSheet', 'detailSheet', 'hlsSheet', 'vlcSheet', 'refreshSheet', 'powerSheet'];
let pushedSheetState = false;

function hasOpenSheet() {
  return SHEET_IDS.some((id) => $(id).classList.contains('open'));
}
function openSheet(id) {
  if (!hasOpenSheet() && !pushedSheetState) {
    try { history.pushState({ tvSheet: true }, ''); pushedSheetState = true; } catch {}
  }
  $(id).classList.add('open');
  document.body.classList.add('sheet-open');
  if (id === 'hlsSheet') document.body.classList.add('hls-open');
}
let ignoreNextPopstate = 0;
function closeSheets(fromPopstate = false, keepHistory = false) {
  const wasOpen = hasOpenSheet();
  const hlsWasOpen = $('hlsSheet').classList.contains('open');
  SHEET_IDS.forEach((id) => $(id).classList.remove('open'));
  document.body.classList.remove('sheet-open');
  document.body.classList.remove('hls-open');
  if (hlsWasOpen) stopHlsPlayback(true);
  S.pendingPower = null;
  $('pwrConfirm').style.display = 'none';
  if (wasOpen && pushedSheetState && !fromPopstate && !keepHistory) {
    pushedSheetState = false;
    ignoreNextPopstate++;
    try { history.back(); } catch { ignoreNextPopstate = Math.max(0, ignoreNextPopstate - 1); }
  } else if (fromPopstate) {
    pushedSheetState = false;
  }
}
window.addEventListener('popstate', () => {
  if (ignoreNextPopstate > 0) { ignoreNextPopstate--; return; }
  if (hasOpenSheet()) closeSheets(true);
});
// Delegated image error fallback (CSP-safe: zero inline onerror handlers)
document.addEventListener('error', (e) => {
  const el = e.target;
  if (!el || el.tagName !== 'IMG') return;
  const kind = el.getAttribute('data-fb-kind');
  if (kind === 'poster') _fbPoster(el);
  else if (kind === 'logo') _fbLogo(el);
  else if (kind === 'hide') _hideImg(el);
}, true);

// Close on backdrop only when both pointerdown & pointerup target the backdrop (no drag-out close)
SHEET_IDS.forEach((id) => {
  const bd = $(id);
  let downOnBackdrop = false;
  bd.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === bd; });
  bd.addEventListener('pointerup', (e) => {
    if (downOnBackdrop && e.target === bd) closeSheets();
    downOnBackdrop = false;
  });
});

// Swipe-down to dismiss on every sheet header
document.querySelectorAll('[data-swipe-close]').forEach((head) => {
  const sheet = head.closest('.sheet');
  let startY = 0, dy = 0, tracking = false;
  head.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
    dy = 0;
    tracking = true;
    sheet.style.transition = 'none';
  }, { passive: true });
  head.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    sheet.style.transform = 'translateY(' + dy + 'px)';
  }, { passive: true });
  const endSwipe = () => {
    if (!tracking) return;
    tracking = false;
    sheet.style.transition = '';
    sheet.style.transform = '';
    if (dy > 65) closeSheets();
  };
  head.addEventListener('touchend', endSwipe);
  head.addEventListener('touchcancel', endSwipe);
});

document.addEventListener('click', (e) => {
  if (e.target.closest && e.target.closest('[data-close-sheet]')) closeSheets();
});

/* --- Search wiring (scoped, non-flickering, paginated, persistent input) --- */
let searchReqSeq = 0;
let searchAbort = null;

async function runSearch(query, resetPage = true) {
  const mySeq = ++searchReqSeq;
  const apiScope = getApiScopeForSearch();
  if (resetPage) {
    if (searchAbort) searchAbort.abort();
    searchAbort = new AbortController();
    S.searchPage = 1;
    S.searchLoadingMore = false;
    $('browseResults').classList.add('loading-fade');
  } else {
    if (S.searchLoadingMore) return;
    S.searchLoadingMore = true;
    const btn = $('searchMoreBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Chargement…'; }
  }
  const page = resetPage ? 1 : (S.searchPage + 1);
  const pageSize = apiScope === 'all' ? 20 : 30;
  const curSrc = S.sourceScope || 'master';
  const qs = new URLSearchParams({ q: query, scope: apiScope, page: String(page), pageSize: String(pageSize), source: curSrc });
  if (apiScope === 'movie' || apiScope === 'series' || apiScope === 'all') {
    if (S.searchLang) qs.set('audio', S.searchLang);
    if (S.searchSubFr) qs.set('subFr', '1');
  }
  try {
    const res = await req('/api/search?' + qs.toString(), { signal: resetPage ? searchAbort.signal : undefined });
    if (mySeq !== searchReqSeq || S.search.trim() !== query || S.section === 'guide') return;
    S.searchQueryFetched = query;
    S.searchScopeFetched = apiScope;
    S.searchSourceFetched = curSrc;
    if (resetPage || !S.searchRes) {
      S.searchPage = 1;
      S.searchRes = res;
    } else {
      S.searchPage = page;
      S.searchRes = {
        ...res,
        movies: apiScope === 'movie' ? [...(S.searchRes.movies || []), ...(res.movies || [])] : (res.movies || []),
        series: apiScope === 'series' ? [...(S.searchRes.series || []), ...(res.series || [])] : (res.series || []),
        live: apiScope === 'live' ? [...(S.searchRes.live || []), ...(res.live || [])] : (res.live || []),
        library: apiScope === 'library' ? [...(S.searchRes.library || []), ...(res.library || [])] : (res.library || [])
      };
    }
    S.searchLoadingMore = false;
    renderBrowseResults();
  } catch (err) {
    S.searchLoadingMore = false;
    if (err && err.name === 'AbortError' && searchAbort?.signal.aborted) return;
    if (mySeq === searchReqSeq) toast(err.message);
  } finally {
    if (mySeq === searchReqSeq) $('browseResults').classList.remove('loading-fade');
  }
}

async function runGuideSearch(query) {
  const mySeq = ++searchReqSeq;
  if (searchAbort) searchAbort.abort();
  searchAbort = new AbortController();
  S.guideLoading = true;
  S.guideError = null;
  S.guideRes = null;
  renderBrowseResults();
  try {
    const res = await req('/api/guide/search?q=' + encodeURIComponent(query) + '&source=' + encodeURIComponent(S.sourceScope || 'master'), {
      signal: searchAbort.signal,
      timeoutMs: 65000
    });
    if (mySeq !== searchReqSeq || S.search.trim() !== query || S.section !== 'guide') return;
    S.guideLoading = false;
    S.guideRes = res;
    renderBrowseResults();
  } catch (err) {
    if (err && err.name === 'AbortError' && searchAbort?.signal.aborted) return;
    if (mySeq === searchReqSeq) {
      S.guideLoading = false;
      S.guideError = err.message || 'Erreur lors de la recherche dans le guide TV.';
      renderBrowseResults();
    }
  }
}

function triggerActiveSearch(q) {
  if (!q) {
    renderBrowseResults();
    return;
  }
  if (S.section === 'guide') {
    if (q.length >= 2) void runGuideSearch(q);
    else renderBrowseResults();
    return;
  }
  const eff = getEffectiveSearchScope();
  if (eff === 'favorites' && !S.favorites) {
    void req('/api/favorites').then((d) => { S.favorites = d; renderBrowseResults(); }).catch(() => {});
  }
  if (eff === 'resume' && !S.resume) {
    void req('/api/resume').then((d) => { S.resume = d; renderBrowseResults(); }).catch(() => {});
  }
  // Always fetch scoped/totals from backend (gives live counts for scope chips & rescue links)
  void runSearch(q, true);
}

$('searchInput').onfocus = () => {
  S.searchInputFocused = true;
  renderRecentSearches();
};
$('searchInput').onblur = () => {
  setTimeout(() => {
    S.searchInputFocused = false;
    renderRecentSearches();
  }, 150);
};
$('searchInput').oninput = (e) => {
  S.search = e.target.value;
  $('searchClear').classList.toggle('visible', Boolean(S.search));
  renderRecentSearches();
  clearTimeout(S.searchTimer);
  const q = S.search.trim();
  if (!q) {
    if (searchAbort) searchAbort.abort();
    S.searchRes = null;
    S.searchScopeOverride = null;
    S.searchQueryFetched = '';
    S.searchScopeFetched = '';
    S.guideRes = null;
    S.guideLoading = false;
    S.guideError = null;
    renderBrowseResults();
    return;
  }
  if (S.section === 'guide') {
    if (q.length < 2) {
      if (searchAbort) searchAbort.abort();
      S.guideRes = null;
      S.guideLoading = false;
      S.guideError = null;
      renderBrowseResults();
      return;
    }
    S.guideLoading = true;
    S.guideError = null;
    renderBrowseResults();
    S.searchTimer = setTimeout(() => void runGuideSearch(q), 340);
    return;
  }
  // Keep previous results visible (non-destructive loading-fade) instead of flickering
  const eff = getEffectiveSearchScope();
  if (eff === 'favorites' || eff === 'resume') {
    renderBrowseResults();
  } else {
    renderScopeChips();
    $('browseResults').classList.add('loading-fade');
  }
  S.searchTimer = setTimeout(() => {
    S.searchTimer = null;
    triggerActiveSearch(q);
  }, 240);
};

$('searchForm').onsubmit = (e) => {
  e.preventDefault();
  const hadPendingTimer = Boolean(S.searchTimer);
  clearTimeout(S.searchTimer);
  S.searchTimer = null;
  const q = S.search.trim();
  $('searchInput').blur();
  if (!q) return;
  addRecentSearch(q);
  if (S.section === 'guide') {
    if (q.length >= 2 && (hadPendingTimer || !S.guideRes)) void runGuideSearch(q);
    return;
  }
  const apiScope = getApiScopeForSearch();
  if (hadPendingTimer || S.searchQueryFetched !== q || S.searchScopeFetched !== apiScope || S.searchSourceFetched !== (S.sourceScope || 'master')) {
    triggerActiveSearch(q);
  }
};

$('searchClear').onclick = () => {
  clearTimeout(S.searchTimer);
  S.searchTimer = null;
  if (searchAbort) searchAbort.abort();
  S.search = '';
  S.searchRes = null;
  S.searchScopeOverride = null;
  S.searchQueryFetched = '';
  S.searchScopeFetched = '';
  S.guideRes = null;
  S.guideLoading = false;
  S.guideError = null;
  $('searchInput').value = '';
  $('searchClear').classList.remove('visible');
  renderRecentSearches();
  renderBrowseResults();
};

$('openTarget').onclick = () => openSheet('targetSheet');
$('targetSamsung').onclick = () => { setTarget('samsung'); closeSheets(); };
$('targetPc').onclick = () => { setTarget('pc'); closeSheets(); };
$('targetPhone').onclick = () => { setTarget('phone'); closeSheets(); };
$('catFilterInput').oninput = (e) => renderCatPickerList(e.target.value);
$('tabBrowse').addEventListener('scroll', () => {
  const show = $('tabBrowse').scrollTop > 450 && S.tab === 'browse';
  $('scrollTopBtn').classList.toggle('show', show);
}, { passive: true });
$('scrollTopBtn').onclick = () => {
  $('tabBrowse').scrollTo({ top: 0, behavior: 'smooth' });
};

$('sectionPills').querySelectorAll('.pill').forEach((p) => {
  p.onclick = () => {
    clearTimeout(S.searchTimer);
    S.searchTimer = null;
    if (searchAbort) searchAbort.abort();
    const activeQ = S.search.trim();
    S.userPickedSection = true;
    S.section = p.dataset.sec;
    S.selectedCat = '';
    S.searchScopeOverride = null;
    S.guideRes = null;
    S.guideLoading = false;
    S.guideError = null;
    $('tabBrowse').scrollTop = 0;
    updateSectionPills();
    scrollActivePillIntoView();

    // Preserve active search query when switching sections (e.g. Films → Séries → Guide)
    if (activeQ) {
      if (S.section === 'guide') {
        if (activeQ.length >= 2) void runGuideSearch(activeQ);
        else renderBrowseResults();
        return;
      }
      triggerActiveSearch(activeQ);
      return;
    }

    if (S.section === 'guide') {
      renderBrowseResults();
      $('searchInput').focus();
      return;
    }
    void loadSection(true);
  };
});

$('refreshBannerBtn').onclick = () => {
  $('refreshBanner').classList.remove('show');
  $('tabBrowse').scrollTop = 0;
  const q = S.search.trim();
  if (q) {
    triggerActiveSearch(q);
  } else {
    void loadSection(true);
  }
};

/* --- Tabbar, mini-player, HLS, VLC, Refresh & Power wiring --- */
document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => switchTab(t.dataset.tab)));
$('miniOpen').onclick = () => switchTab('player');
$('miniToggle').onclick = () => {
  const screen = getActivePlayerScreen() || 'pc';
  const cur = screen === 'samsung' ? S.tizen.player : S.player;
  const nextPlaying = cur.state !== 'playing';
  $('miniToggle').textContent = nextPlaying ? '⏸' : '▶';
  void post('/api/player', { action: 'toggle', target: screen }).catch((e) => { toast(e.message); renderMini(); });
};
let fbCategory = 'bug';
$('openFeedback').onclick = () => {
  const st = $('fbStatus');
  if (st) { st.style.display = 'none'; st.textContent = ''; }
  openSheet('feedbackSheet');
};
document.querySelectorAll('[data-fb-cat]').forEach((btn) => {
  btn.onclick = () => {
    fbCategory = btn.getAttribute('data-fb-cat') || 'other';
    document.querySelectorAll('[data-fb-cat]').forEach((b) => b.classList.toggle('active', b === btn));
  };
});
$('fbForm').onsubmit = async (e) => {
  e.preventDefault();
  const msg = ($('fbMessage').value || '').trim();
  const title = ($('fbTitle').value || '').trim();
  const st = $('fbStatus');
  const submitBtn = $('fbSubmit');
  if (msg.length < 5) {
    st.style.display = 'block';
    st.style.background = 'rgba(239,68,68,0.15)';
    st.style.color = '#fca5a5';
    st.textContent = 'Veuillez décrire brièvement votre retour (5 caractères minimum).';
    return;
  }
  submitBtn.disabled = true;
  submitBtn.textContent = 'Envoi en cours…';
  st.style.display = 'none';
  try {
    const r = await post('/api/feedback', {
      category: fbCategory,
      title,
      message: msg,
      includeLogs: $('fbLogs').checked,
      source: 'iphone-remote'
    });
    st.style.display = 'block';
    st.textContent = '';
    if (r.mode === 'relay') {
      st.style.background = 'rgba(16,185,129,0.16)';
      st.style.color = '#a7f3d0';
      st.appendChild(document.createTextNode('Merci ! Retour enregistré sur GitHub' + (r.issueNumber ? (' (#' + r.issueNumber + ')') : '') + '. '));
      if (r.issueUrl) {
        const a = document.createElement('a');
        a.href = r.issueUrl;
        a.target = '_blank';
        a.rel = 'noreferrer';
        a.style.color = '#6ee7b7';
        a.textContent = 'Voir le ticket';
        st.appendChild(a);
      }
      $('fbTitle').value = '';
      $('fbMessage').value = '';
    } else {
      st.style.background = 'rgba(245,158,11,0.16)';
      st.style.color = '#fde68a';
      st.appendChild(document.createTextNode((r.relayError || 'Relai indisponible') + ' '));
      if (r.fallbackUrl) {
        const a = document.createElement('a');
        a.href = r.fallbackUrl;
        a.target = '_blank';
        a.rel = 'noreferrer';
        a.style.color = '#fcd34d';
        a.textContent = 'Ouvrir sur GitHub';
        st.appendChild(a);
      }
    }
  } catch (err) {
    st.style.display = 'block';
    st.style.background = 'rgba(239,68,68,0.15)';
    st.style.color = '#fca5a5';
    st.textContent = err && err.message ? err.message : 'Erreur lors de l’envoi.';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Envoyer le retour';
  }
};
$('openRefresh').onclick = () => { renderRefreshUi(); openSheet('refreshSheet'); };
$('openPower').onclick = () => openSheet('powerSheet');

$('hlsSwitchVlc').onclick = () => {
  const payload = S.hls?.payload;
  const nextEp = S.hls?.nextEp || null;
  if (!payload) { closeSheets(); return; }
  closeSheets(false, true);
  void watchInVlc(payload, { nextEp });
};
$('hlsNextEpBtn').onclick = () => {
  const nxt = S.hls?.nextEp;
  if (!nxt) return;
  void watchInSafari(nxt.payload, { keepOpen: true, titleHint: nxt.titleHint || nxt.label, startSecs: nxt.startSecs || 0, nextEp: nxt.nextEp });
};
$('vlcNextEpBtn').onclick = () => {
  const nxt = S.vlcNext;
  if (!nxt) return;
  void watchInVlc(nxt.payload, { nextEp: nxt.nextEp });
};
$('hlsRetryBtn').onclick = () => {
  if (!S.hls?.payload) return;
  void watchInSafari(S.hls.payload, { keepOpen: true, titleHint: $('hlsTitle').textContent, startSecs: S.hls.startSecs || 0, audioOrder: S.hls.selectedAudio, nextEp: S.hls.nextEp });
};
$('hlsOverlayBtn').onclick = () => {
  $('hlsPlayOverlay').classList.remove('show');
  $('hlsVideo').play().catch(() => {});
};
if ($('hlsFsBtn')) {
  $('hlsFsBtn').onclick = () => {
    const hv = $('hlsVideo');
    if (!hv) return;
    if (typeof hv.webkitEnterFullscreen === 'function') {
      try { hv.webkitEnterFullscreen(); return; } catch {}
    }
    if (typeof hv.requestFullscreen === 'function') {
      void hv.requestFullscreen().catch(() => {});
    }
  };
}

{
  const hv = $('hlsVideo');
  const hsb = $('hlsSeekBar');
  hv.onplaying = () => {
    $('hlsPlayOverlay').classList.remove('show');
    $('hlsStatus').style.display = 'none';
  };
  hv.onpause = () => syncHlsProgress(true);
  hv.onended = () => {
    syncHlsProgress(true);
    if (S.hls?.nextEp) {
      $('hlsStatus').style.display = 'block';
      $('hlsStatus').className = 'hls-note';
      $('hlsStatus').textContent = 'Épisode terminé ! Touchez « ⏭ Suivant » pour lancer la suite.';
    }
  };
  hv.onerror = () => {
    if (!S.hls?.started || S.hls.preemptedByTv) return;
    $('hlsStatus').style.display = 'block';
    $('hlsStatus').className = 'hls-note err';
    $('hlsStatus').textContent = 'La lecture a été interrompue. Touchez « Réessayer » ou « Ouvrir dans VLC ».';
    $('hlsRetryBtn').style.display = 'flex';
  };
  hv.ontimeupdate = () => {
    if (!S.hls) return;
    syncHlsProgress(false);
    if (!S.hls.durationSecs) return;
    const abs = Math.min(S.hls.durationSecs, (S.hls.startSecs || 0) + Math.floor(hv.currentTime || 0));
    if (!hlsDragSeek) {
      hsb.value = String(abs);
      $('hlsTimeSummary').textContent = fmtTime(abs) + ' / ' + fmtTime(S.hls.durationSecs);
    }
  };
  const jumpHls = (delta) => {
    if (!S.hls?.payload || !S.hls.durationSecs) return;
    const cur = (S.hls.startSecs || 0) + Math.floor(hv.currentTime || 0);
    const target = Math.max(0, Math.min(Math.floor(S.hls.durationSecs) - 2, cur + delta));
    void watchInSafari(S.hls.payload, { keepOpen: true, titleHint: $('hlsTitle').textContent, startSecs: target, audioOrder: S.hls.selectedAudio, nextEp: S.hls.nextEp });
  };
  $('hlsBack15').onclick = () => jumpHls(-15);
  $('hlsFwd30').onclick = () => jumpHls(30);
  const hStart = () => { hlsDragSeek = true; };
  const hEnd = () => { hlsDragSeek = false; };
  hsb.addEventListener('pointerdown', hStart);
  hsb.addEventListener('touchstart', hStart, { passive: true });
  hsb.addEventListener('pointerup', hEnd);
  hsb.addEventListener('pointercancel', hEnd);
  hsb.addEventListener('touchend', hEnd);
  hsb.addEventListener('touchcancel', hEnd);
  hsb.oninput = (e) => {
    if (S.hls?.durationSecs) $('hlsTimeSummary').textContent = fmtTime(Number(e.target.value)) + ' / ' + fmtTime(S.hls.durationSecs);
  };
  hsb.onchange = (e) => {
    hlsDragSeek = false;
    if (!S.hls?.payload) return;
    const targetSecs = Math.max(0, Math.floor(Number(e.target.value) || 0));
    void watchInSafari(S.hls.payload, { keepOpen: true, titleHint: $('hlsTitle').textContent, startSecs: targetSecs, audioOrder: S.hls.selectedAudio, nextEp: S.hls.nextEp });
  };
  $('hlsAudioSel').onchange = (e) => {
    if (!S.hls?.payload) return;
    const nextAudio = Number(e.target.value);
    const curPos = (S.hls.startSecs || 0) + Math.floor(hv.currentTime || 0);
    void watchInSafari(S.hls.payload, { keepOpen: true, titleHint: $('hlsTitle').textContent, startSecs: S.hls.live ? 0 : curPos, audioOrder: nextAudio, nextEp: S.hls.nextEp });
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
  ta.setAttribute('inputmode', 'none');
  ta.setAttribute('contenteditable', 'false');
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  ta.style.fontSize = '16px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  const range = document.createRange();
  range.selectNodeContents(ta);
  const sel = window.getSelection();
  if (sel) { sel.removeAllRanges(); sel.addRange(range); }
  ta.setSelectionRange(0, ta.value.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } catch {}
  ta.remove();
  toast(copied ? 'Lien copié dans le presse-papiers' : 'Ouvrez « Aide & lien réseau brut » ci-dessous');
};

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
  shutdown: 'Confirmer l’extinction complète du PC ?'
};
document.querySelectorAll('[data-pwr]').forEach((b) => (b.onclick = () => {
  if (b.disabled) return;
  S.pendingPower = b.dataset.pwr;
  $('pwrConfirmTxt').textContent = PWR_TXT[S.pendingPower];
  $('pwrConfirm').style.display = 'block';
  $('pwrConfirm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}));
$('pwrCancel').onclick = () => { S.pendingPower = null; $('pwrConfirm').style.display = 'none'; };
$('pwrDo').onclick = () => void withBusy($('pwrDo'), async () => {
  if (!S.pendingPower) return;
  try {
    await post('/api/power', { action: S.pendingPower, confirm: true });
    toast('Commande envoyée');
    closeSheets();
  } catch (e) { toast(e.message); }
});

$('brandReconnect').onclick = () => {
  connectSse();
  void loadState();
  toast('Reconnexion à TV2026…');
};
{
  const ua = navigator.userAgent || '';
  const isIosSafari = /iPhone|iPad|iPod/i.test(ua) && !isStandalonePwa();
  let dismissed = false;
  try { dismissed = localStorage.getItem('tv2026_a2hs_dismissed') === '1'; } catch {}
  if (isIosSafari && !dismissed) $('a2hsTip').classList.add('show');
  $('a2hsDismiss').onclick = () => {
    $('a2hsTip').classList.remove('show');
    try { localStorage.setItem('tv2026_a2hs_dismissed', '1'); } catch {}
  };
}

/* --- Smart initial landing: Reprendre (if non-empty) → Bibliothèque (if non-empty) → Films --- */
async function bootInitialSection() {
  try {
    const [resumeData, libData] = await Promise.all([
      req('/api/resume').catch(() => null),
      req('/api/library').catch(() => null)
    ]);
    if (resumeData) S.resume = resumeData;
    if (libData) S.library = libData;
    if (S.userPickedSection || S.search.trim()) return;
    const hasResume = Boolean(resumeData && Array.isArray(resumeData.items) && resumeData.items.length > 0);
    const hasLib = Boolean(libData && (libData.movies.length || libData.series.length || libData.others.length));
    if (hasResume) {
      S.section = 'resume';
      updateSectionPills();
      renderBrowseResults();
      return;
    }
    if (hasLib) {
      S.section = 'library';
      updateSectionPills();
      renderBrowseResults();
      return;
    }
    S.section = 'movies';
    void loadSection(true);
  } catch {
    if (!S.userPickedSection) void loadSection(true);
  }
}

updateTargetUi();
updateSectionPills();
void loadState();
void bootInitialSection();
connectSse();
renderPlayer();
</script>
</body>
</html>`
}
