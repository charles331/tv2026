import type { ReactElement, ReactNode } from 'react'
import { Poster } from '@renderer/components/ui/Poster'
import { Badge } from '@renderer/components/ui/Badge'
import { cn } from '@renderer/components/ui/cn'
import { ProgressBar } from '@renderer/components/ui/ProgressBar'

const ON_POSTER = 'bg-black/75! px-1.5! whitespace-nowrap text-gray-100!'

/** Une affiche et son titre. Prend la largeur de sa case (`TitleGrid`, `Rail`). */
export function TitleCard({
  title,
  image,
  caption,
  progress,
  badge,
  episodes,
  lang,
  rating,
  even = false,
  onOpen
}: {
  title: string
  image: string | null
  /** Une raison ou un reste à voir, sur deux lignes au plus. */
  caption?: string
  /** 0 à 1. */
  progress?: number
  /** Posée sur l'affiche, sur une ligne. */
  badge?: string
  /** À côté de `badge`, ou dessous s'il n'y a pas la place : ceux qui sont sur le PC. */
  episodes?: number
  /** Au bas de l'affiche : « VF », « VOSTFR »… et la note sur 10. */
  lang?: string | null
  rating?: number | null
  /** Toujours deux lignes de titre : toutes les cartes ont la même hauteur. */
  even?: boolean
  onOpen: () => void
}): ReactElement {
  const score = rating && rating > 0 ? `★ ${rating.toFixed(1).replace('.', ',')}` : null
  return (
    <button
      type="button"
      onClick={onOpen}
      className="relative block w-full min-w-0 rounded-[10px] text-left"
    >
      <span className="relative block overflow-hidden rounded-[10px]">
        <Poster src={image} alt="" className="aspect-[2/3] w-full" />
        {progress !== undefined && progress > 0 && (
          <span className="absolute inset-x-1.5 bottom-1.5 block">
            <ProgressBar value={progress} className="h-1! bg-black/60!" />
          </span>
        )}
      </span>
      <span
        className={cn(
          'mt-2 line-clamp-2 text-[13px] leading-[1.3] font-semibold hyphens-auto wrap-anywhere',
          even && 'h-[2.6em]'
        )}
      >
        {title}
      </span>
      {caption && (
        <span className="mt-0.5 line-clamp-2 text-xs leading-[1.35] hyphens-auto wrap-anywhere text-amber-300">
          {caption}
        </span>
      )}
      {(lang || score) && (
        <span className="absolute inset-x-0 top-0 flex aspect-[2/3] flex-wrap content-end justify-between gap-1 p-1">
          {lang ? <Badge className={ON_POSTER}>{lang}</Badge> : <span />}
          {score && <Badge className={ON_POSTER}>{score}</Badge>}
        </span>
      )}
      {badge && (
        <span className="absolute inset-x-1.5 top-1.5 flex flex-wrap gap-1">
          <Badge className={cn('max-w-full', ON_POSTER)}>
            <span className="truncate">{badge}</span>
          </Badge>
          {Boolean(episodes) && <Badge className={ON_POSTER}>{episodes} ép.</Badge>}
        </span>
      )}
    </button>
  )
}

/** 3 colonnes, 4 dès 412 px, 5 dès 640 px, 6 dès 900 px. */
export const TITLE_GRID =
  'grid grid-cols-3 items-start gap-x-3 gap-y-3.5 px-4 min-[412px]:grid-cols-4 min-[640px]:grid-cols-5 min-[900px]:grid-cols-6'

export function TitleGrid({ children }: { children: ReactNode }): ReactElement {
  return <div className={TITLE_GRID}>{children}</div>
}
