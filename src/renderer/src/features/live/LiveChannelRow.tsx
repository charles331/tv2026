import { memo, useEffect, useRef, useState, type ReactElement } from 'react'
import { displayName } from '@shared/displayName'
import type { EpgEntry, LiveStream } from '@shared/index'
import { api } from '../../lib/ipc'
import { formatClockFromEpochSecs } from '../../lib/format'
import { Button, FocusButton, Poster, IconPlay, IconTv } from '../../components/ui'
import { SourceBadge } from '../../components/SourceScopeBar'
import { FavoriteButton } from '../favorites/FavoriteButton'

/**
 * One channel row. The short EPG (now/next) is fetched lazily the first time the
 * row scrolls into view, so we never request the guide for thousands of unseen
 * channels. Results are cached in the main process for 60s.
 */
function LiveChannelRowImpl({
  channel,
  onPlay,
  onOpenGuide
}: {
  channel: LiveStream
  onPlay: (channel: LiveStream) => void
  /** Open the full programme guide (with reminder/record actions). */
  onOpenGuide: (channel: LiveStream) => void
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  const [epg, setEpg] = useState<EpgEntry[] | null>(null)
  const requested = useRef(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || requested.current) return
        requested.current = true
        io.disconnect()
        void api()
          .live.epg(channel.streamId, 2, channel.sourceId)
          .then((r) => setEpg(r.ok ? r.data : []))
          .catch(() => setEpg([]))
      },
      { rootMargin: '200px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [channel.streamId, channel.sourceId])

  const now = epg?.find((e) => e.nowPlaying) ?? epg?.[0] ?? null
  const next = epg && now ? (epg.find((e) => e !== now) ?? null) : null

  return (
    <div
      ref={ref}
      className="flex items-center gap-3 rounded-lg border border-white/10 bg-surface-raised p-3"
    >
      {/* Logo + name + programme: one click target that plays the channel. */}
      <FocusButton
        type="button"
        onClick={() => onPlay(channel)}
        title={`Regarder ${displayName(channel.name)}`}
        className="group flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span className="block h-10 w-16 shrink-0 overflow-hidden rounded bg-surface-sunken">
          <Poster src={channel.icon} alt={displayName(channel.name)} className="h-full w-full object-contain" />
        </span>
        <span className="block min-w-0 flex-1">
          <span className="flex items-center gap-2 truncate text-sm font-medium text-gray-100 group-hover:text-white group-hover:underline">
            <span className="truncate">
              {channel.number != null && <span className="text-gray-500">{channel.number} · </span>}
              {displayName(channel.name)}
            </span>
            <SourceBadge sourceId={channel.sourceId} />
          </span>
          {now ? (
            <span className="block truncate text-xs text-gray-400">
              <span className="text-emerald-400">● </span>
              {now.title}
              {now.endSecs != null && (
                <span className="text-gray-600">
                  {' '}
                  · jusqu’à {formatClockFromEpochSecs(now.endSecs)}
                </span>
              )}
              {next && <span className="text-gray-600"> — puis {next.title}</span>}
            </span>
          ) : (
            <span className="block text-xs text-gray-600">
              {epg === null ? 'Programme…' : 'Pas de guide'}
            </span>
          )}
        </span>
      </FocusButton>
      <Button
        size="sm"
        variant="ghost"
        icon={<IconTv size={14} />}
        title="Guide des programmes"
        onClick={() => onOpenGuide(channel)}
      >
        Guide
      </Button>
      <Button
        size="sm"
        variant="secondary"
        icon={<IconPlay size={14} />}
        onClick={() => onPlay(channel)}
      >
        Regarder
      </Button>
      <FavoriteButton
        variant="icon"
        req={{
          sourceId: channel.sourceId,
          kind: 'live',
          itemId: channel.streamId,
          name: channel.name,
          image: channel.icon,
          containerExtension: 'ts',
          categoryId: channel.categoryId
        }}
      />
    </div>
  )
}

export const LiveChannelRow = memo(LiveChannelRowImpl)
