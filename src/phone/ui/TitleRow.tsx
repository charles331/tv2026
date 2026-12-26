import type { ReactElement, ReactNode } from 'react'
import { Poster } from '@renderer/components/ui/Poster'

/** Un titre en ligne, pour une liste : fichier, épisode ou résultat de recherche. */
export function TitleRow({
  title,
  image,
  caption,
  trailing,
  onOpen
}: {
  title: string
  image: string | null
  caption?: string
  /** À droite, hors du bouton : un second bouton y est permis. */
  trailing?: ReactNode
  onOpen: () => void
}): ReactElement {
  return (
    <div className="flex min-h-[60px] items-center gap-3 px-4 py-[9px]">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
      >
        <Poster src={image} alt="" className="aspect-[2/3] w-[46px] flex-none rounded-lg" />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] leading-[1.35] font-semibold hyphens-auto wrap-anywhere">
            {title}
          </span>
          {caption && (
            <span className="mt-0.5 block truncate text-[13px] text-gray-400">{caption}</span>
          )}
        </span>
      </button>
      {trailing}
    </div>
  )
}
