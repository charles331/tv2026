import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { displayName } from '@shared/displayName'
import { setFocus } from '@noriginmedia/norigin-spatial-navigation'
import type { Episode, SeriesInfo, SeriesStream } from '@shared/index'
import { api, describeError, unwrap } from '../../lib/ipc'
import { FocusZone, useBackHandler, useReturnFocus } from '../../lib/remote/focus'
import { useDownloads } from '../../lib/downloads'
import { useToast } from '../../lib/toast'
import { useProgress } from '../../lib/progress'
import { resumeStart } from '@shared/index'
import { WatchProgressBar } from '../progress/ProgressBar'
import {
  Badge,
  Button,
  Poster,
  Spinner,
  ErrorState,
  IconDownload,
  IconPlay,
  IconStar,
  IconX,
  IconCheck,
  FocusButton
} from '../../components/ui'
import { formatClock, formatDuration, formatRating } from '../../lib/format'
import { FavoriteButton } from '../favorites/FavoriteButton'
import { SourceBadge } from '../../components/SourceScopeBar'

/** "S01E04" tag from a season/episode pair. */
function tag(season: number, episodeNum: number): string {
  const p = (n: number): string => n.toString().padStart(2, '0')
  return `S${p(season)}E${p(episodeNum)}`
}

export function SeriesDetail({
  series,
  onClose,
  onPlayEpisode
}: {
  series: SeriesStream
  onClose: () => void
  /** `fromStart` ignores the saved position (default: resume). */
  onPlayEpisode: (episode: Episode, seriesName: string, fromStart?: boolean) => void
}): ReactElement {
  const { add, downloadedStreamIds } = useDownloads()
  const progressStore = useProgress()
  const toast = useToast()
  const [info, setInfo] = useState<SeriesInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyEpisodeId, setBusyEpisodeId] = useState<number | null>(null)
  /** Scope of an in-flight bulk enqueue ('season' | 'all'), or null when idle. */
  const [bulkBusy, setBulkBusy] = useState<'season' | 'all' | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    api()
      .series.getInfo(series.seriesId, series.sourceId)
      .then((r) => {
        const data = unwrap(r)
        setInfo(data)
        setSelectedSeason(data.seasons[0]?.seasonNumber ?? null)
      })
      .catch((e) => setError(describeError(e)))
      .finally(() => setLoading(false))
  }, [series.seriesId, series.sourceId])

  useEffect(() => {
    load()
  }, [load])

  // Back (Escape, remote) closes: the remote-control runtime handles the key.
  useBackHandler(onClose)

  const title = info?.name || series.name
  const rating = info?.rating ?? series.rating
  const poster = info?.cover ?? series.cover
  // Poster, series and numbers kept with a queued episode, for the Bibliothèque.
  const episodeLibraryInfo = useCallback(
    (ep: Episode) => ({
      image: poster ?? null,
      seriesId: series.seriesId,
      seriesName: title,
      season: ep.season,
      episodeNum: ep.episodeNum
    }),
    [poster, series.seriesId, title]
  )
  const backdrop = info?.backdropUrls?.[0] ?? null
  const season = useMemo(
    () => info?.seasons.find((s) => s.seasonNumber === selectedSeason) ?? null,
    [info, selectedSeason]
  )

  // Remote control: the selection stays in the page and starts on the episode
  // to resume (else the first one); it goes back to the series card on close.
  useReturnFocus()
  useEffect(() => {
    setFocus('series-detail')
  }, [])
  const placedSelection = useRef(false)
  useEffect(() => {
    if (placedSelection.current || !season || season.episodes.length === 0) return
    placedSelection.current = true
    const resume = season.episodes.find(
      (ep) => resumeStart(progressStore.get('series', ep.episodeId)) != null
    )
    const target = resume ?? season.episodes[0]
    if (target) setFocus(`series-ep-${target.episodeId}`)
  }, [season, progressStore])

  const handleDownloadEpisode = useCallback(
    async (ep: Episode) => {
      setBusyEpisodeId(ep.episodeId)
      setActionError(null)
      try {
        await add({
          sourceId: series.sourceId,
          streamId: ep.episodeId,
          kind: 'series',
          name: `${title} ${tag(ep.season, ep.episodeNum)}`,
          containerExtension: ep.containerExtension,
          ...episodeLibraryInfo(ep)
        })
      } catch (e) {
        setActionError(describeError(e))
      } finally {
        setBusyEpisodeId(null)
      }
    },
    [add, title, series.sourceId, episodeLibraryInfo]
  )

  // Enqueue every episode in `episodes` that isn't already downloaded or queued.
  // The download engine processes them sequentially (single connection). `scope`
  // drives which button shows a spinner.
  const enqueueEpisodes = useCallback(
    async (episodes: Episode[], scope: 'season' | 'all', scopeLabel: string) => {
      const pending = episodes.filter((ep) => !downloadedStreamIds.has(ep.episodeId))
      if (pending.length === 0) {
        toast.show(`${scopeLabel} : déjà téléchargé ou dans la file.`, 'info')
        return
      }
      setBulkBusy(scope)
      setActionError(null)
      let added = 0
      try {
        for (const ep of pending) {
          await add({
            sourceId: series.sourceId,
            streamId: ep.episodeId,
            kind: 'series',
            name: `${title} ${tag(ep.season, ep.episodeNum)}`,
            containerExtension: ep.containerExtension,
            ...episodeLibraryInfo(ep)
          })
          added++
        }
        const s = added > 1 ? 's' : ''
        toast.show(`${added} épisode${s} ajouté${s} à la file (${scopeLabel}).`, 'success')
      } catch (e) {
        setActionError(describeError(e))
        if (added > 0) toast.show(`${added} épisode(s) ajouté(s) avant l’erreur.`, 'info')
      } finally {
        setBulkBusy(null)
      }
    },
    [add, downloadedStreamIds, title, series.sourceId, toast, episodeLibraryInfo]
  )

  /** Count of not-yet-downloaded/queued episodes in a list (for button labels). */
  const pendingCount = useCallback(
    (episodes: Episode[]): number =>
      episodes.filter((ep) => !downloadedStreamIds.has(ep.episodeId)).length,
    [downloadedStreamIds]
  )

  const allEpisodes = useMemo(() => (info?.seasons ?? []).flatMap((s) => s.episodes), [info])

  return (
    <div
      className="fixed inset-0 z-40 flex justify-center bg-black/70 p-0 backdrop-blur-sm sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <FocusZone
        focusKey="series-detail"
        boundary
        className="fade-in relative h-full w-full max-w-4xl overflow-hidden rounded-none bg-surface-raised shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative h-44 w-full overflow-hidden sm:h-56">
          {backdrop ? (
            <img
              src={backdrop}
              alt=""
              className="h-full w-full object-cover opacity-60"
              loading="lazy"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-surface-overlay to-surface" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-surface-raised via-surface-raised/40 to-transparent" />
          <FocusButton
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 rounded-full bg-black/50 p-2 text-gray-200 backdrop-blur transition-colors hover:bg-black/70 hover:text-white"
            aria-label="Fermer"
          >
            <IconX size={18} />
          </FocusButton>
        </div>

        <div className="max-h-[calc(90vh-14rem)] overflow-y-auto p-5 sm:p-6">
          <div className="-mt-20 flex gap-5">
            <div className="hidden w-32 shrink-0 sm:block">
              <div className="aspect-[2/3] overflow-hidden rounded-lg shadow-poster ring-1 ring-white/10">
                <Poster src={poster} alt={displayName(title)} className="h-full w-full" />
              </div>
            </div>

            <div className="min-w-0 flex-1 pt-16 sm:pt-20">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl font-semibold tracking-tight text-white">{displayName(title)}</h2>
                <SourceBadge sourceId={series.sourceId} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-400">
                {(info?.year ?? series.year) != null && <span>{info?.year ?? series.year}</span>}
                {rating != null && rating > 0 && (
                  <span
                    className="flex items-center gap-1 text-amber-300"
                    title="Note du fournisseur"
                  >
                    <IconStar size={13} /> {formatRating(rating)}
                  </span>
                )}
                {info?.genre && <span>{info.genre}</span>}
              </div>
              <div className="mt-4">
                <FavoriteButton
                  size="md"
                  req={{
                    sourceId: series.sourceId,
                    kind: 'series',
                    itemId: series.seriesId,
                    name: title,
                    image: poster,
                    containerExtension: null,
                    categoryId: series.categoryId
                  }}
                />
              </div>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 py-10 text-gray-400">
              <Spinner size={16} /> Chargement des épisodes…
            </div>
          ) : error ? (
            <div className="py-8">
              <ErrorState message={error} onRetry={load} retryLabel="Réessayer" />
            </div>
          ) : (
            <>
              {info?.plot && (
                <p className="mt-4 text-sm leading-relaxed text-gray-300">{info.plot}</p>
              )}

              {actionError && <p className="mt-3 text-sm text-red-300">{actionError}</p>}

              {/* Season selector */}
              {info && info.seasons.length > 0 && (
                <div className="mt-5 flex flex-wrap gap-2">
                  {info.seasons.map((s) => (
                    <FocusButton
                      key={s.seasonNumber}
                      type="button"
                      onClick={() => setSelectedSeason(s.seasonNumber)}
                      className={
                        'rounded-lg px-3 py-1.5 text-sm transition-colors ' +
                        (s.seasonNumber === selectedSeason
                          ? 'bg-accent/20 font-medium text-accent-hover'
                          : 'bg-white/[0.06] text-gray-300 hover:bg-white/[0.12]')
                      }
                    >
                      Saison {s.seasonNumber}
                    </FocusButton>
                  ))}
                </div>
              )}

              {/* Bulk download: the selected season and (if several) all seasons. */}
              {info && season && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<IconDownload size={14} />}
                    loading={bulkBusy === 'season'}
                    disabled={bulkBusy !== null || pendingCount(season.episodes) === 0}
                    onClick={() =>
                      void enqueueEpisodes(
                        season.episodes,
                        'season',
                        `Saison ${season.seasonNumber}`
                      )
                    }
                  >
                    {pendingCount(season.episodes) === 0
                      ? 'Saison déjà dans la file'
                      : `Télécharger la saison (${pendingCount(season.episodes)})`}
                  </Button>
                  {info.seasons.length > 1 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<IconDownload size={14} />}
                      loading={bulkBusy === 'all'}
                      disabled={bulkBusy !== null || pendingCount(allEpisodes) === 0}
                      onClick={() => void enqueueEpisodes(allEpisodes, 'all', 'Toutes les saisons')}
                    >
                      {pendingCount(allEpisodes) === 0
                        ? 'Tout est dans la file'
                        : `Télécharger toutes les saisons (${pendingCount(allEpisodes)})`}
                    </Button>
                  )}
                </div>
              )}

              {/* Episodes */}
              <ul className="mt-4 space-y-2">
                {(season?.episodes ?? []).map((ep) => {
                  const inQueue = downloadedStreamIds.has(ep.episodeId)
                  const watchProgress = progressStore.get('series', ep.episodeId, series.sourceId)
                  const resumeAt = resumeStart(watchProgress)
                  const watched = watchProgress?.watched === true
                  return (
                    <li
                      key={ep.episodeId}
                      className="flex items-center gap-3 rounded-lg border border-white/10 bg-surface-sunken p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-100">
                          <span className="text-gray-500">{tag(ep.season, ep.episodeNum)}</span>{' '}
                          {ep.title}
                        </p>
                        <p className="text-xs text-gray-500">
                          {ep.durationSecs != null &&
                            ep.durationSecs > 0 &&
                            formatDuration(ep.durationSecs)}
                          {resumeAt != null && (
                            <span className="text-accent-hover">
                              {ep.durationSecs ? ' · ' : ''}arrêté à{' '}
                              {formatClock(watchProgress?.positionSecs)}
                            </span>
                          )}
                        </p>
                        <WatchProgressBar progress={watchProgress} className="mt-1 max-w-xs" />
                      </div>
                      <FocusButton
                        type="button"
                        onClick={() =>
                          void progressStore.setWatched({
                            sourceId: series.sourceId,
                            kind: 'series',
                            itemId: ep.episodeId,
                            watched: !watched,
                            name: `${title} ${tag(ep.season, ep.episodeNum)}`,
                            image: ep.image ?? series.cover,
                            containerExtension: ep.containerExtension,
                            seriesId: series.seriesId
                          })
                        }
                        title={watched ? 'Marquer comme non vu' : 'Marquer comme vu'}
                        aria-label={watched ? 'Marquer comme non vu' : 'Marquer comme vu'}
                        aria-pressed={watched}
                        className={
                          'flex h-7 items-center gap-1 rounded-full px-2 text-xs transition-colors ' +
                          (watched
                            ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                            : 'text-gray-600 hover:bg-white/[0.08] hover:text-gray-200')
                        }
                      >
                        <IconCheck size={12} /> {watched ? 'Vu' : ''}
                      </FocusButton>
                      {resumeAt != null && (
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Relire depuis le début"
                          onClick={() => onPlayEpisode(ep, title, true)}
                        >
                          Début
                        </Button>
                      )}
                      <Button
                        focusKey={`series-ep-${ep.episodeId}`}
                        size="sm"
                        variant="secondary"
                        icon={<IconPlay size={14} />}
                        onClick={() => onPlayEpisode(ep, title)}
                      >
                        {resumeAt != null ? 'Reprendre' : 'Lire'}
                      </Button>
                      {inQueue ? (
                        <Badge tone="success">
                          <IconCheck size={11} /> File / téléchargé
                        </Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<IconDownload size={14} />}
                          loading={busyEpisodeId === ep.episodeId}
                          disabled={bulkBusy !== null}
                          onClick={() => handleDownloadEpisode(ep)}
                        >
                          Télécharger
                        </Button>
                      )}
                    </li>
                  )
                })}
                {season && season.episodes.length === 0 && (
                  <li className="py-6 text-center text-sm text-gray-500">
                    Aucun épisode dans cette saison.
                  </li>
                )}
              </ul>
            </>
          )}
        </div>
      </FocusZone>
    </div>
  )
}
