import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type SVGProps
} from 'react'
import {
  IconBroadcast,
  IconFilm,
  IconHome,
  IconPause,
  IconPlay,
  IconStop,
  IconX
} from '@renderer/components/ui/icons'
import { cn } from '@renderer/components/ui/cn'
import { Spinner } from '@renderer/components/ui/Spinner'
import { fmtTime } from '../lib/format'
import { canPlayHere, continuePayload, continueOnPhone } from '../lib/launch'
import { useNav } from '../lib/nav'
import {
  choosePilot,
  playingOnScreen,
  reachable,
  remoteActions,
  sendPlayer,
  skipSteps,
  stillHeld,
  useDrivenScreen,
  type RemoteAction,
  type RemoteScreen
} from '../lib/remote'
import { playingOn } from '../lib/screens'
import { usePhone } from '../lib/store'
import { activeScreens, onScreen, screenLabel } from '../lib/target'
import { IconButton } from '../ui/Button'
import { Frame } from '../ui/Frame'
import { IconBack, IconKeyboard, IconMore, IconPhone, IconSwap } from '../ui/icons'
import { Pad } from '../ui/Pad'
import { ScreenIcon } from '../ui/ScreenIcon'
import { Slider } from '../ui/Slider'
import { useAboveKeyboard } from '../ui/useAboveKeyboard'
import { useAsked } from '../ui/useAsked'
import { useNavKeys } from '../ui/useNavKeys'
import { RemoteKeyboard } from './RemoteKeyboard'
import { RemoteVolume } from './RemoteVolume'
import type { PlayerStatus } from '@shared/types/player'
import type { TvPlayerState } from '@shared/types/phoneApi'

const STOP_ARMED_MS = 3000

type Playing = TvPlayerState | PlayerStatus

/** La télécommande de la TV ou du PC, à une main et sans regarder. */
export function Remote(): ReactElement {
  const screen = useDrivenScreen()
  const enabled = usePhone((s) => reachable(s, screen))
  const playing = usePhone((s) => playingOnScreen(s, screen))
  const actions = remoteActions(screen, playing)
  const has = (action: (typeof actions)[number]): boolean => actions.includes(action)
  const { openSheet } = useNav()
  const keys = useNavKeys(screen, enabled)
  const [typing, setTyping] = useState(false)
  const style = useAboveKeyboard()
  /** Ce qui est en cours : un autre titre ou un autre écran repart de zéro. */
  const id = playing && 'payload' in playing ? playing.payload?.id : undefined
  const subject = `${screen}:${id ?? ''}:${playing?.title ?? ''}`

  return (
    <Frame top={<RemoteHeader screen={screen} />} style={style} fill>
      <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-evenly gap-2.5 px-5 short:grid short:max-w-[860px] short:grid-cols-2 short:content-start short:gap-x-5">
        <div className="flex flex-col gap-2.5 short:col-start-1">
          {typing ? (
            <RemoteKeyboard screen={screen} disabled={!enabled} onDone={() => setTyping(false)} />
          ) : (
            <NowPlaying screen={screen} playing={playing} />
          )}
          {playing && (
            <Controls
              key={subject}
              screen={screen}
              playing={playing}
              actions={actions}
              disabled={!enabled}
              seekable={!typing && has('seekBar')}
            />
          )}
        </div>
        <div className="flex flex-col gap-2.5 short:col-start-2 short:row-span-2 short:row-start-1">
          <Pad keys={keys} disabled={!enabled} />
          <div className="grid auto-cols-fr grid-flow-col gap-2">
            <Key
              icon={<IconBack size={20} />}
              disabled={!enabled}
              onClick={() => keys.press('back')}
            >
              Retour
            </Key>
            <Key
              icon={<IconHome size={20} />}
              disabled={!enabled}
              onClick={() => keys.press('home')}
            >
              Accueil
            </Key>
            <Key
              icon={<IconKeyboard size={20} />}
              disabled={!enabled}
              expanded={typing}
              onClick={() => setTyping(!typing)}
            >
              Clavier
            </Key>
            {playing && (
              <Key
                icon={<IconMore size={20} />}
                disabled={!enabled}
                onClick={() => openSheet('more')}
              >
                Plus
              </Key>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-2 short:col-start-1">
          {has('volume') && <RemoteVolume disabled={!enabled} />}
          {playing && (
            <div className="flex gap-2">
              <ContinueHere screen={screen} disabled={!enabled} />
              <Stop key={subject} screen={screen} disabled={!enabled} />
            </div>
          )}
        </div>
      </div>
    </Frame>
  )
}

/** Le bouton de l'écran passe à l'autre dès que celui-ci lit. */
function RemoteHeader({ screen }: { screen: RemoteScreen }): ReactElement {
  const { back, openSheet } = useNav()
  const enabled = usePhone((s) => reachable(s, screen))
  const other = screen === 'samsung' ? 'pc' : 'samsung'
  const swap = usePhone((s) => activeScreens(s).includes(other))
  return (
    <header className="flex h-14 items-center gap-2 pr-1.5 pl-4">
      <h1 className="min-w-0 flex-1 truncate text-[21px] font-extrabold max-[359px]:text-lg">
        Télécommande
      </h1>
      <button
        type="button"
        aria-label={`Pilotage : ${screenLabel(screen)}. ${swap ? `Passer ${other === 'pc' ? 'au PC' : 'à la TV'}` : 'Choisir l’écran'}`}
        onClick={() => (swap ? choosePilot(other) : openSheet('target'))}
        className="flex h-11 flex-none items-center gap-1.5 rounded-full bg-surface-overlay px-3 text-sm font-semibold active:bg-gray-700"
      >
        <ScreenIcon
          screen={screen}
          size={19}
          className={enabled ? 'text-emerald-400' : 'text-gray-400'}
        />
        {screenLabel(screen)}
        {swap && (
          <span data-swap aria-hidden>
            <IconSwap size={16} />
          </span>
        )}
      </button>
      <IconButton label="Fermer" onClick={back}>
        <IconX size={22} strokeWidth={2} />
      </IconButton>
    </header>
  )
}

/** Le titre et son état ; sans lecture, pourquoi il n'y a rien. */
function NowPlaying({
  screen,
  playing
}: {
  screen: RemoteScreen
  playing: Playing | null
}): ReactElement {
  const pending = usePhone((s) => (s.pending?.screen === screen ? s.pending.title : null))
  const label = usePhone((s) =>
    activeScreens(s).includes(screen) ? playingOn(screen, s).label : null
  )
  const tv = usePhone((s) => (screen === 'samsung' ? (s.tv ? s.tv.online : null) : true))

  let title = playing?.title || (playing ? 'Lecture en cours' : null)
  let detail = label
  let details: string | null = null
  if (pending) {
    title = pending
    detail = `Lancement ${onScreen(screen)}…`
  } else if (playing) {
    const tracks = [
      'subtitleTrack' in playing
        ? playing.local && 'Fichier du PC'
        : playing.source === 'local' && 'Fichier du PC',
      playing.audioTrack,
      'subtitleTrack' in playing && playing.subtitleTrack && `ST : ${playing.subtitleTrack}`
    ]
    details = tracks.filter(Boolean).join(' · ')
  } else if (tv === false) {
    title = 'La TV est hors ligne. Ouvre Zapp sur la TV.'
  } else if (tv === null) {
    title = 'Vérification de la TV…'
  } else {
    title = `Rien ne joue ${onScreen(screen)}`
  }
  const Icon = playing && 'live' in playing && playing.live ? IconBroadcast : IconFilm
  return (
    <div role="status" className="flex min-h-[66px] items-center gap-3.5">
      <span className="grid h-[66px] w-11 flex-none place-items-center rounded-lg bg-surface-raised text-gray-400">
        {pending ? <Spinner size={20} /> : <Icon size={20} />}
      </span>
      <div className="min-w-0 flex-1">
        <h2
          className={cn(
            'line-clamp-2 leading-tight font-bold wrap-anywhere',
            playing || pending ? 'text-xl' : 'text-base'
          )}
        >
          {title}
        </h2>
        {detail && <p className="truncate text-[13px] text-emerald-400">{detail}</p>}
        {details && <p className="truncate text-xs text-gray-400">{details}</p>}
      </div>
    </div>
  )
}

const ROUND =
  'grid size-[60px] flex-none place-items-center rounded-full bg-surface-raised text-[13px] font-bold active:bg-surface-overlay disabled:opacity-50'

/** La barre et les boutons de la lecture, qui partagent la position demandée. */
function Controls({
  screen,
  playing,
  actions,
  disabled,
  seekable
}: {
  screen: RemoteScreen
  playing: Playing
  actions: RemoteAction[]
  disabled: boolean
  seekable: boolean
}): ReactElement {
  const [position, ask] = useAsked(Math.floor(playing.positionSecs), stillHeld, 8000)
  const duration = Math.floor(playing.durationSecs ?? 0)
  const [busy, setBusy] = useState(false)
  const isPlaying = playing.state === 'playing'
  const Icon = isPlaying ? IconPause : IconPlay
  const side = (label: string, run: () => void, name?: string): ReactElement => (
    <button type="button" aria-label={name} disabled={disabled} onClick={run} className={ROUND}>
      {label}
    </button>
  )
  /** Numéro du dernier saut demandé : le refus d'un ancien ne défait pas le suivant. */
  const latest = useRef(0)
  const order = (action: 'seek' | 'seekDelta', value: number): void => {
    const mine = ++latest.current
    void sendPlayer(screen, action, value).then((sent) => {
      if (!sent && mine === latest.current) ask(null)
    })
  }
  /** Un saut déplace aussi la position qu'on attend encore, sans dépasser la fin. */
  const skip = (by: number): void => {
    ask((asked) => {
      if (!asked) return null
      const to = Math.max(0, asked.to + by)
      return { to: duration ? Math.min(duration, to) : to, at: Date.now() }
    })
    order('seekDelta', by)
  }
  const zap = (action: 'previous' | 'next'): void => void sendPlayer(screen, action)
  const [before, after] = skipSteps(playing)
  return (
    <>
      {seekable && (
        <Slider
          label="Position dans la vidéo"
          value={position}
          max={duration}
          disabled={disabled}
          valueText={(at) => `${fmtTime(at)} sur ${fmtTime(duration)}`}
          onCommit={(to) => {
            ask({ to, at: Date.now() })
            order('seek', to)
          }}
        >
          {(at) => (
            <p className="-mt-2 flex justify-between text-xs text-gray-400 tabular-nums">
              <span>{fmtTime(at)}</span>
              <span>−{fmtTime(duration - at)}</span>
            </p>
          )}
        </Slider>
      )}
      <div className="flex items-center justify-center gap-[26px]">
        {actions.includes('skip') && side(`−${-before} s`, () => skip(before))}
        {actions.includes('zap') && side('Préc.', () => zap('previous'), 'Chaîne précédente')}
        <button
          type="button"
          aria-label={isPlaying ? 'Pause' : 'Lecture'}
          disabled={disabled || busy}
          onClick={() => {
            setBusy(true)
            void sendPlayer(screen, 'toggle').finally(() => setBusy(false))
          }}
          className={cn(ROUND, 'size-[68px]! bg-accent! text-accent-fg active:bg-accent-hover!')}
        >
          <Icon size={24} />
        </button>
        {actions.includes('skip') && side(`+${after} s`, () => skip(after))}
        {actions.includes('zap') && side('Suiv.', () => zap('next'), 'Chaîne suivante')}
      </div>
    </>
  )
}

/** Une des touches sous le pavé. */
function Key({
  icon,
  disabled,
  expanded,
  onClick,
  children
}: {
  icon: ReactElement<SVGProps<SVGSVGElement>>
  disabled?: boolean
  expanded?: boolean
  onClick: () => void
  children: ReactNode
}): ReactElement {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-expanded={expanded}
      onClick={onClick}
      className={cn(
        'flex min-h-14 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-[14px] bg-surface-raised text-xs text-gray-300 select-none active:bg-surface-overlay disabled:opacity-40',
        expanded && 'bg-surface-overlay text-gray-100'
      )}
    >
      {icon}
      {children}
    </button>
  )
}

const WIDE =
  'flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-surface-overlay px-2 text-center text-sm font-semibold active:bg-gray-700 disabled:opacity-60'

function ContinueHere({
  screen,
  disabled
}: {
  screen: RemoteScreen
  disabled: boolean
}): ReactElement | null {
  const offered = usePhone((s) => canPlayHere(s) && continuePayload(s, screen) !== null)
  const [busy, setBusy] = useState(false)
  if (!offered) return null
  return (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={() => {
        setBusy(true)
        void continueOnPhone(screen).finally(() => setBusy(false))
      }}
      className={WIDE}
    >
      {busy ? <Spinner size={18} /> : <IconPhone size={18} />}
      Continuer ici
    </button>
  )
}

/** Deux appuis : un seul, dans le noir, ne coupe rien. */
function Stop({ screen, disabled }: { screen: RemoteScreen; disabled: boolean }): ReactElement {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmed(false), STOP_ARMED_MS)
    return () => clearTimeout(timer)
  }, [armed])
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        setArmed(!armed)
        if (armed) void sendPlayer(screen, 'stop')
      }}
      className={cn(WIDE, armed ? 'bg-red-700! text-white' : 'text-[#ff8fb0]')}
    >
      <IconStop size={18} />
      {armed ? 'Confirmer l’arrêt ?' : 'Arrêter'}
    </button>
  )
}
