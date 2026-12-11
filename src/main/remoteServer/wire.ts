/**
 * Production wiring of `remoteServer` to TV2026's real SQLite repositories,
 * player, download manager, credentials filter and Windows power helpers.
 */
import { execFile } from 'child_process'
import { join } from 'path'
import { app } from 'electron'
import type { EventEmitterFn } from '@shared/index'
import { requestAppQuit } from '../app/lifecycle'
import { powerCommand } from '../app/power'
import { downloadManager } from '../downloads/DownloadManager'
import { downloadSubfolder, sanitizeFileName } from '../downloads/helpers'
import { assertPathWithin } from '../ipc/validate'
import { resolveLibraryFile } from '../library/scanLibrary'
import { connectionLock } from '../lock/ConnectionLock'
import { appLog } from '../log/logger'
import { resolveStreamTarget } from '../m3u/m3uService'
import { playerController } from '../player/PlayerController'
import * as credentials from '../secrets/credentials'
import * as m3uConfig from '../secrets/m3uConfig'
import {
  catalogRepo,
  downloadsRepo,
  favoritesRepo,
  libraryRepo,
  liveRepo,
  progressRepo,
  seriesRepo,
  settingsRepo
} from '../store'
import { getVodInfo, refreshCatalog } from '../xtream/catalogService'
import { refreshGuide, refreshLive, searchGuide } from '../xtream/liveService'
import { getSeriesInfo, refreshSeries } from '../xtream/seriesService'
import { remoteServer } from './RemoteServer'

export function wireRemoteServer(emit: EventEmitterFn): void {
  remoteServer.setUserDataDir(app.getPath('userData'))
  remoteServer.attach({
    platform: process.platform,
    emit,
    getForbiddenUrlTokens: () => {
      const tokens: string[] = []
      const creds = credentials.getCredentials()
      if (creds) {
        if (creds.username) tokens.push(creds.username)
        if (creds.password) tokens.push(creds.password)
      }
      const m3u = m3uConfig.getM3uConfig()
      if (m3u && m3u.inputKind === 'url') {
        try {
          const u = new URL(m3u.location)
          if (u.username) tokens.push(u.username)
          if (u.password) tokens.push(u.password)
          for (const [k, v] of u.searchParams.entries()) {
            if (/^(?:username|user|password|pass|token|key|auth|secret)$/i.test(k) && v.length >= 3) {
              tokens.push(v)
            }
          }
        } catch {
          // ignore unparseable URL
        }
      }
      return tokens
    },
    log: (level, message) => appLog[level]('remote', message),

    listLibrary: libraryRepo.listLibraryItems,
    getLibraryItem: libraryRepo.getLibraryItem,
    findLibraryByStream: libraryRepo.findLibraryItemByStream,
    resolveLibraryFile,
    getCompletedDownloadPath: downloadsRepo.getCompletedPath,
    listCompletedMovieIds: downloadsRepo.listCompletedStreamIds,

    listVodCategories: catalogRepo.listCategories,
    listVodStreams: catalogRepo.listStreams,
    searchVodStreams: catalogRepo.searchStreams,
    getVodStream: catalogRepo.getStream,
    getVodInfo: (id) => getVodInfo(id).catch(() => catalogRepo.getCachedVodInfo(id)),
    catalogCounts: catalogRepo.catalogCounts,

    listSeriesCategories: seriesRepo.listCategories,
    listSeries: seriesRepo.listSeries,
    searchSeries: seriesRepo.searchSeries,
    getSeries: seriesRepo.getSeries,
    getSeriesInfo: (id) => getSeriesInfo(id),
    getCachedSeriesInfo: (id) => seriesRepo.getCachedSeriesInfo(id),
    seriesCounts: seriesRepo.seriesCounts,

    listLiveCategories: liveRepo.listCategories,
    listLiveChannels: liveRepo.listChannels,
    searchLiveChannels: liveRepo.searchChannels,
    getLiveChannel: liveRepo.getChannel,
    liveCounts: liveRepo.liveCounts,

    refreshMovies: () => refreshCatalog(true),
    refreshSeries: () => refreshSeries(true),
    refreshLive: () => refreshLive(true),
    searchGuide: (query, limit) => searchGuide(query, limit),
    refreshGuide: () => refreshGuide(),

    listFavorites: favoritesRepo.listFavorites,
    addFavorite: favoritesRepo.addFavorite,
    removeFavorite: favoritesRepo.removeFavorite,

    listProgress: progressRepo.listProgress,
    getProgress: progressRepo.getProgress,
    saveProgress: progressRepo.saveProgress,

    listActiveDownloads: () =>
      downloadManager.list().map((d) => ({ kind: d.kind, streamId: d.streamId, status: d.status })),
    enqueueDownload: async ({ kind, streamId, seriesId }) => {
      const settings = settingsRepo.getSettings()
      if (!settings.downloadDir) {
        return {
          ok: false,
          message: 'Aucun dossier de téléchargement configuré dans TV2026 (Réglages → Téléchargements).'
        }
      }
      if (!credentials.getCredentialsStatus().hasCredentials) {
        return { ok: false, message: 'Aucun identifiant IPTV configuré.' }
      }
      if (kind === 'movie') {
        const movie = catalogRepo.getStream(streamId)
        if (!movie) return { ok: false, message: 'Film introuvable dans le catalogue.' }
        const rawExt = movie.containerExtension.replace(/[^a-z0-9]/gi, '').toLowerCase()
        const ext = /^(?:mkv|mp4|avi|ts|m4v|mov|webm|flv|mpg|mpeg|wmv)$/.test(rawExt) ? rawExt : 'mkv'
        const safeName = sanitizeFileName(`${movie.name}.${ext}`)
        const destDir = join(settings.downloadDir, downloadSubfolder('movie'))
        const destPath = assertPathWithin(join(destDir, safeName), settings.downloadDir)
        const item = downloadManager.add({
          streamId: movie.streamId,
          kind: 'movie',
          name: movie.name,
          containerExtension: ext,
          fileName: safeName,
          destPath,
          image: movie.streamIcon
        })
        return { ok: true, item }
      }

      if (!seriesId) return { ok: false, message: 'Identifiant de série requis.' }
      const info = await getSeriesInfo(seriesId)
      const ep = info.seasons.flatMap((s) => s.episodes).find((e) => e.episodeId === streamId)
      if (!ep) return { ok: false, message: 'Épisode introuvable.' }
      const rawExt = ep.containerExtension.replace(/[^a-z0-9]/gi, '').toLowerCase()
      const ext = /^(?:mkv|mp4|avi|ts|m4v|mov|webm|flv|mpg|mpeg|wmv)$/.test(rawExt) ? rawExt : 'mkv'
      const pad = (n: number): string => String(n).padStart(2, '0')
      const name = `${info.name} S${pad(ep.season)}E${pad(ep.episodeNum)}`
      const safeName = sanitizeFileName(`${name}.${ext}`)
      const destDir = join(settings.downloadDir, downloadSubfolder('series'))
      const destPath = assertPathWithin(join(destDir, safeName), settings.downloadDir)
      const item = downloadManager.add({
        streamId: ep.episodeId,
        kind: 'series',
        name,
        containerExtension: ext,
        fileName: safeName,
        destPath,
        image: ep.image ?? info.cover,
        seriesId: info.seriesId,
        seriesName: info.name,
        season: ep.season,
        episodeNum: ep.episodeNum
      })
      return { ok: true, item }
    },

    player: {
      getStatus: () => playerController.getStatus(),
      pause: () => playerController.pause(),
      resume: () => playerController.resume(),
      stopFromUser: () => playerController.stopFromUser(),
      seek: (positionSecs) => playerController.seek({ positionSecs }),
      setVolume: (volume, muted) => playerController.setVolume({ volume, muted }),
      setFullscreen: (fullscreen) => playerController.setFullscreen({ fullscreen }),
      cycleAudio: () => playerController.cycleAudio(),
      cycleSubtitle: () => playerController.cycleSubtitle(),
      relayKey: (key) => playerController.relayKey(key)
    },

    runPowerAction: (action) => {
      if (action === 'quit') {
        appLog.info('app', 'Alimentation (télécommande téléphone) : quit')
        setTimeout(() => requestAppQuit(), 150)
        return { ok: true }
      }
      const cmd = powerCommand(action, process.platform)
      if (!cmd) {
        return {
          ok: false,
          message: 'La veille et l’extinction du PC ne sont disponibles que sous Windows.'
        }
      }
      appLog.info('app', `Alimentation (télécommande téléphone) : ${action}`)
      setTimeout(() => {
        execFile(cmd.file, cmd.args, (err) => {
          if (err) appLog.error('app', `Commande d’alimentation en échec : ${err.message}`)
        })
      }, 150)
      return { ok: true }
    },

    resolveMediaStream: (req) => resolveStreamTarget(req),

    streamLock: {
      current: () => connectionLock.current(),
      acquire: () => connectionLock.acquire('playback'),
      release: (token) => connectionLock.release(token)
    },

    getXtreamCredentials: () =>
      settingsRepo.getSettings().sourceType === 'xtream' ? credentials.getCredentials() : null
  })
}
