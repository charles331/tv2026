import { useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import type { ChannelItem, LiveNowItem } from '@shared/types/phoneApi'
import { IconBroadcast, IconStar } from '@renderer/components/ui/icons'
import { cn } from '@renderer/components/ui/cn'
import { ProgressBar } from '@renderer/components/ui/ProgressBar'
import { programmeProgress, useClock } from '../lib/clock'
import { fmtClock } from '../lib/format'
import { IconButton } from './Button'
import { IconStarOutline } from './icons'
import { OtherScreen } from './OtherScreen'

type ProgrammeNow = Pick<LiveNowItem, 'title' | 'startSecs' | 'endSecs'>

/** Une chaîne et, s'il est connu, son programme en cours. */
export function ChannelRow({
  channel,
  now,
  note,
  source,
  favorite,
  even = false,
  onPlay,
  onOtherScreen,
  onFavorite
}: {
  channel: Pick<ChannelItem, 'title' | 'image' | 'number'>
  now?: ProgrammeNow
  /** Ce qui ne va pas avec cette chaîne. */
  note?: string
  /** Sa source, si ce n'est pas la principale : deux sources ont souvent la même chaîne. */
  source?: string
  /** Absent : pas encore connu, l'étoile n'est pas montrée. */
  favorite?: boolean
  /** Toujours la même hauteur : le programme qui arrive ne déplace pas les lignes. */
  even?: boolean
  onPlay: () => void
  /** Absent : rien à lancer. */
  onOtherScreen?: () => void
  onFavorite: () => void
}): ReactElement {
  return (
    <div
      className={cn('flex items-center gap-3 px-4', even ? 'h-[74px]' : 'min-h-[60px] py-[9px]')}
    >
      <button
        type="button"
        onClick={onPlay}
        className="flex min-h-[46px] min-w-0 flex-1 items-center gap-3 rounded-xl text-left"
      >
        <ChannelMark channel={channel} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate text-[15px] font-semibold">{channel.title}</span>
            {source && (
              <span className="max-w-[45%] flex-none truncate text-xs text-gray-400">{source}</span>
            )}
          </span>
          {note && <span className="block text-[13px] text-amber-300">{note}</span>}
          {now && <Programme programme={now} />}
        </span>
      </button>
      <div className="-mr-1.5 -ml-1 flex flex-none">
        {onOtherScreen && <OtherScreen name={channel.title} onClick={onOtherScreen} />}
        {favorite === undefined ? (
          <span className="size-11 flex-none" />
        ) : (
          <IconButton
            label={
              favorite
                ? `Retirer ${channel.title} des favoris`
                : `Ajouter ${channel.title} aux favoris`
            }
            onClick={onFavorite}
            className={favorite ? 'text-amber-300' : 'text-gray-400'}
          >
            {favorite ? <IconStar size={22} /> : <IconStarOutline />}
          </IconButton>
        )}
      </div>
    </div>
  )
}

function Programme({ programme }: { programme: ProgrammeNow }): ReactElement {
  const progress = programmeProgress(programme, useClock())
  const until = `jusqu’à ${fmtClock(programme.endSecs)}`
  const line = useRef<HTMLSpanElement>(null)
  /** Le titre est coupé : après « … », pas de virgule, qui aurait l'air détachée. */
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const el = line.current!
    // Mesuré avec la virgule, pour ne pas osciller.
    const measure = (): void => {
      const [title, suffix] = el.children as unknown as [HTMLElement, HTMLElement]
      const comma = suffix.firstElementChild as HTMLElement
      comma.hidden = false
      const over = title.scrollWidth > title.clientWidth
      comma.hidden = over
      setCut(over)
    }
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(el)
    return () => resized.disconnect()
  }, [programme.title, until])
  return (
    <>
      {/* Sous 360 px, l'heure de fin passe à la ligne : le titre aurait trop peu de place. */}
      <span
        ref={line}
        className="flex text-[13px] text-gray-400 max-[359px]:flex-col max-[359px]:leading-[1.3]"
      >
        <span className="truncate">{programme.title}</span>
        <span className="flex-none whitespace-pre max-[359px]:whitespace-normal">
          <span hidden={cut} className="max-[359px]:hidden">
            ,
          </span>{' '}
          {until}
        </span>
      </span>
      {progress !== null && <ProgressBar value={progress} className="mt-1.5 h-1! bg-gray-800!" />}
    </>
  )
}

/** Le numéro de la chaîne, sinon son logo. */
function ChannelMark({
  channel: { number, image }
}: {
  channel: Pick<ChannelItem, 'image' | 'number'>
}): ReactElement {
  const [failed, setFailed] = useState(false)
  let mark = <IconBroadcast size={22} className="text-gray-400" />
  if (number != null) mark = <>{number}</>
  else if (image && !failed) {
    mark = (
      <img
        src={image}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="size-full object-contain p-1.5"
      />
    )
  }
  return (
    <span className="grid size-[46px] flex-none place-items-center overflow-hidden rounded-xl bg-surface-overlay text-sm font-extrabold">
      {mark}
    </span>
  )
}
