/**
 * Main process entry point.
 *
 * Responsibilities:
 *  - Single-instance lock (provider allows 1 connection; 1 app instance too).
 *  - Create the BrowserWindow with hardened security settings.
 *  - Initialize the SQLite store + run migrations + reconcile interrupted state.
 *  - Register the typed IPC handlers and event wiring.
 *  - Graceful shutdown (release the connection lock, close the DB).
 */

import { join } from 'path'
import { app, BrowserWindow, screen, session, shell } from 'electron'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { initDatabase, closeDatabase, downloadsRepo, settingsRepo } from './store'
import {
  registerIpcHandlers,
  unregisterIpcHandlers,
  wireConnectionLockEvents,
  makeEmitter
} from './ipc/register'
import { connectionLock } from './lock/ConnectionLock'
import { downloadManager } from './downloads/DownloadManager'
import { playerController } from './player/PlayerController'
import { createProgressSink } from './player/progressTracker'
import { addRecording, backfillLibraryOnce } from './library/libraryFeed'
import { reminderScheduler } from './reminders/ReminderScheduler'
import { remoteServer } from './remoteServer/RemoteServer'
import { wireRemoteServer } from './remoteServer/wire'
import { initAutoUpdates } from './updater'
import { appLog } from './log/logger'
import { EventChannels } from '@shared/index'
import { parseLaunchFlags } from './app/launchFlags'
import { initTvMode, forceTvModeForSession, onTvModeChange, refreshTvMode } from './app/tvMode'

let mainWindow: BrowserWindow | null = null
let unwireLock: (() => void) | null = null

/** Restrictive CSP applied to every renderer response. */
function installCsp(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    // No remote code; allow self + inline styles (Tailwind injects a <style>).
    // 'unsafe-inline' for styles only; scripts are strictly self — except on the
    // `pnpm dev` server, where React Fast Refresh needs its inline preamble
    // (otherwise React never mounts: empty dark window). The packaged app never
    // has ELECTRON_RENDERER_URL, so it keeps the strict policy.
    const devServer = is.dev && Boolean(process.env['ELECTRON_RENDERER_URL'])
    const csp = [
      "default-src 'self'",
      devServer ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      // Posters come from the provider over http(s); allow remote images + data URIs.
      "img-src 'self' data: http: https:",
      "media-src 'self'",
      "font-src 'self' data:",
      "connect-src 'self'",
      "object-src 'none'",
      "frame-src 'none'",
      "base-uri 'self'",
      "form-action 'none'"
    ].join('; ')
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp]
      }
    })
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 940,
    minHeight: 600,
    show: false,
    backgroundColor: '#0f1115',
    autoHideMenuBar: true,
    title: 'TV2026',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // --- security hardening ---
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  // Never leave an orphan mpv process when the window goes away.
  mainWindow.on('closed', () => {
    playerController.disposeForShutdown()
    mainWindow = null
  })

  // Block in-app navigation to remote origins; open external links in the OS browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isDevServer = is.dev && process.env['ELECTRON_RENDERER_URL']
    if (!(isDevServer && url.startsWith(process.env['ELECTRON_RENDERER_URL']!))) {
      event.preventDefault()
    }
  })

  // Load renderer: dev server URL in dev, built file in prod.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function getWindows(): BrowserWindow[] {
  return mainWindow ? [mainWindow] : []
}

// --- single-instance lock ---
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    // The mini PC's shortcut (--tv) launched while the app already runs.
    if (parseLaunchFlags(argv).tv) forceTvModeForSession()
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    // Must match `appId` in electron-builder.yml (Windows taskbar grouping,
    // notifications). Neutral id — no employer domain leaked.
    electronApp.setAppUserModelId('io.github.charles331.tv2026')

    appLog.info('app', `TV2026 ${app.getVersion()} démarré (Electron ${process.versions.electron})`)

    // Crash traps: journal them so the Réglages viewer explains "why it died".
    // uncaughtException is logged then continues (desktop-app pragmatism: a
    // background hiccup shouldn't kill playback); the journal keeps the trace.
    process.on('uncaughtException', (e) => {
      appLog.error('app', `uncaughtException : ${e?.stack ?? e?.message ?? String(e)}`)
    })
    process.on('unhandledRejection', (reason) => {
      appLog.warn('app', `unhandledRejection : ${String(reason).slice(0, 500)}`)
    })
    app.on('render-process-gone', (_e, _wc, details) => {
      appLog.error('app', `Renderer terminé : ${details.reason} (code ${details.exitCode ?? '?'})`)
    })
    app.on('child-process-gone', (_e, details) => {
      // GPU/utility process losses often explain video glitches.
      if (details.reason === 'clean-exit') return
      appLog.error('app', `Processus ${details.type} terminé : ${details.reason}`)
    })

    // Initialize store + reconcile any download left mid-flight by a crash.
    initDatabase()
    downloadsRepo.reconcileOnStartup()
    // Bibliothèque: once per install, list the downloads already on disk.
    void backfillLibraryOnce()

    installCsp()
    registerIpcHandlers()
    unwireLock = wireConnectionLockEvents(getWindows)

    // Wire the download engine: typed event emitter + start the sequential queue.
    // Items left 'paused' by reconcileOnStartup are resumable on demand; queued
    // items (e.g. enqueued just before quit) resume automatically.
    downloadManager.attachEmitter(makeEmitter(getWindows))
    downloadManager.start()

    // Wire the mpv player: typed event emitter. mpv renders in its own video
    // window. Playback acquires the connection lock; the download queue pauses
    // while the player holds it (handled in DownloadManager via the lock).
    // Mirror player state/position ticks to connected phone remotes over SSE.
    const rawEmit = makeEmitter(getWindows)
    const playerEmit: typeof rawEmit = (channel, payload) => {
      rawEmit(channel, payload)
      if (channel === EventChannels.PLAYER_STATE || channel === EventChannels.PLAYER_POSITION) {
        remoteServer.notifyPlayerChanged()
      }
    }
    playerController.attach(playerEmit)
    playerController.attachProgress(createProgressSink(rawEmit))
    playerController.attachRecordingSink(addRecording)

    // Wire the optional LAN phone remote server (opt-in via Réglages).
    wireRemoteServer(rawEmit)
    const initialSettings = settingsRepo.getSettings()
    void remoteServer.configure({
      enabled: initialSettings.remoteServerEnabled,
      port: initialSettings.remoteServerPort
    })

    // Wire + start the reminder/recording scheduler: native notifications at
    // start−lead, scheduled headless recordings (padding + ConnectionLock +
    // conflict ASK flow), and "missed" detection for shows that elapsed while
    // the app was closed. Runs only while the app is open (background = later).
    reminderScheduler.attach(makeEmitter(getWindows), getWindows)
    reminderScheduler.start()

    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    createWindow()

    // TV mode (setting or --tv): full screen + renderer notified on every change.
    initTvMode(parseLaunchFlags(process.argv))
    const emitTv = makeEmitter(getWindows)
    playerController.attachTvSupport({
      confDir: app.getPath('userData'),
      // Pin mpv to the same monitor as the TV2026 window on multi-monitor setups.
      getScreenIndex: () => {
        if (!mainWindow || mainWindow.isDestroyed()) return null
        const displays = screen.getAllDisplays()
        if (displays.length <= 1) return null
        const winDisplay = screen.getDisplayMatching(mainWindow.getBounds())
        const idx = displays.findIndex((d) => d.id === winDisplay.id)
        return idx >= 0 ? idx : null
      },
      // Leaving the video (Back, end, error): the app comes back in front.
      focusApp: () => {
        if (!mainWindow) return
        if (mainWindow.isMinimized()) mainWindow.restore()
        mainWindow.show()
        // Windows may refuse focus() to a background window (it only flashes
        // the taskbar): a moment always-on-top lifts it above mpv first.
        mainWindow.setAlwaysOnTop(true)
        mainWindow.focus()
        mainWindow.moveTop()
        mainWindow.setAlwaysOnTop(false)
      }
    })
    // Remotes / mouse « back » button on Windows arrive as an app command.
    mainWindow?.on('app-command', (_e, command) => {
      if (command === 'browser-backward') emitTv(EventChannels.APP_BACK, {})
    })
    onTvModeChange((on) => {
      playerController.setTvMode(on)
      mainWindow?.setFullScreen(on)
      emitTv(EventChannels.APP_TV_MODE, { tvMode: on })
    })
    refreshTvMode()

    // Check GitHub Releases for a newer version (packaged builds only). The
    // check only DETECTS: download + visible install are user-driven, and the
    // lifecycle streams to the renderer via UPDATE_STATUS events.
    initAutoUpdates(makeEmitter(getWindows))

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// Graceful shutdown: release the shared connection, tear down IPC + DB.
app.on('before-quit', () => {
  void remoteServer.stop()
  reminderScheduler.stop()
  playerController.disposeForShutdown()
  downloadManager.stop()
  unwireLock?.()
  connectionLock.reset()
  unregisterIpcHandlers()
  closeDatabase()
})
