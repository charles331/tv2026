import { useState, type ReactElement } from 'react'
import type { PlayerStatus } from '@shared/types/player'
import {
  IconBroadcast,
  IconFilm,
  IconPause,
  IconPlay,
  IconSearch
} from '@renderer/components/ui/icons'
import { Spinner } from '@renderer/components/ui/Spinner'
import { api } from '../lib/api'
import { useNav, type Section } from '../lib/nav'
import { choosePilot } from '../lib/remote'
import { nowPlaying, type NowPlaying } from '../lib/screens'
import { applyPlayer, phoneStore, usePhone } from '../lib/store'
import { onScreen } from '../lib/target'
import { IconButton } from './Button'
import { IconRemote } from './icons'

const SEARCH_HINTS: Record<Section, string> = {
  home: 'Film, série, chaîne…',
  movies: 'Un film…',
  series: 'Une série…',
  live: 'Chaîne ou programme…',
  mine: 'Dans mes titres…'
}

/** Le bas des rubriques : la lecture en cours, la recherche et la télécommande. */
export function Dock(): ReactElement {
  const { push, section } = useNav()
  return (
    <div className="rounded-t-3xl bg-surface-raised px-safe">
      <div className="mx-auto max-w-[860px] px-3 pt-2.5 pb-safe-22 short:flex short:items-center short:gap-4 short:pt-1.5 short:pb-safe-6">
        <NowPlayingRow />
        <div className="flex gap-2.5 short:min-w-0 short:flex-1">
          <button
            type="button"
            aria-label={`Rechercher : ${SEARCH_HINTS[section]}`}
            onClick={() => push({ page: 'search' })}
            className="flex min-h-[52px] min-w-0 flex-1 items-center gap-2.5 rounded-full bg-surface-overlay px-[18px] text-left text-gray-300 active:bg-gray-700"
          >
            <IconSearch size={22} strokeWidth={2} className="flex-none" />
            <span className="truncate">{SEARCH_HINTS[section]}</span>
          </button>
          <IconButton
            label="Télécommande"
            onClick={() => push({ page: 'remote' })}
            className="size-[52px] bg-accent text-accent-fg active:bg-accent-hover"
          >
            <IconRemote />
          </IconButton>
        </div>
      </div>
    </div>
  )
}

function NowPlayingRow(): ReactElement | null {
  const { push } = useNav()
  const pending = usePhone((s) => s.pending)
  const now = usePhone(nowPlaying)
  const live = usePhone((s) => now?.screen === 'samsung' && s.tv?.player.live === true)
  if (!pending && !now) return null

  const title = pending?.title ?? now?.title
  const label = pending
    ? `Lancement ${onScreen(pending.screen)}…`
    : [now?.label, now?.elapsed].filter(Boolean).join(', ')
  const Icon = live && !pending ? IconBroadcast : IconFilm
  return (
    <div className="mb-2.5 flex items-center gap-2.5 short:mb-0 short:min-w-0 short:flex-1">
      <button
        type="button"
        onClick={() => {
          // La télécommande montre l'écran de la ligne touchée.
          const shown = pending ? pending.screen : now?.screen
          choosePilot(shown === 'phone' ? null : (shown ?? null))
          push({ page: 'remote' })
        }}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <span className="grid h-[51px] w-[34px] flex-none place-items-center rounded-md bg-surface-overlay text-gray-400">
          {pending ? <Spinner size={18} /> : <Icon size={18} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-[1.35] font-bold">{title}</span>
          <span className="block truncate text-xs text-emerald-400 tabular-nums">{label}</span>
        </span>
      </button>
      {now && !pending && <PlayPause now={now} />}
    </div>
  )
}

function PlayPause({ now }: { now: NowPlaying }): ReactElement {
  const [busy, setBusy] = useState(false)
  const toggle = async (): Promise<void> => {
    setBusy(true)
    try {
      const { player } = await api.post<{ player?: PlayerStatus }>('/api/player', {
        action: 'toggle',
        target: now.screen
      })
      // La TV, elle, annonce son nouvel état par le direct.
      if (player) applyPlayer(player)
    } catch (e) {
      phoneStore.set({ toast: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  const Icon = now.playing ? IconPause : IconPlay
  return (
    <IconButton
      label={now.playing ? 'Pause' : 'Lecture'}
      disabled={busy}
      onClick={() => void toggle()}
    >
      <Icon size={24} />
    </IconButton>
  )
}
