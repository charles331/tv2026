import type { ReactElement, ReactNode } from 'react'
import { Poster } from '@renderer/components/ui/Poster'

/** L'affiche d'une fiche et, à côté, son titre et ses repères. */
export function TitleHead({
  title,
  image,
  children
}: {
  title: string
  image: string | null
  children?: ReactNode
}): ReactElement {
  return (
    <div className="flex items-end gap-4 px-4 pb-4">
      <Poster
        src={image}
        alt=""
        className="aspect-[2/3] w-[124px] flex-none rounded-[10px] max-[359px]:w-[92px] short:w-[92px]"
      />
      <div className="min-w-0 flex-1">
        <h1 className="mb-2 text-[27px] leading-[1.08] font-extrabold hyphens-auto wrap-anywhere max-[359px]:text-[21px]">
          {title}
        </h1>
        <div className="text-sm text-gray-300">{children}</div>
      </div>
    </div>
  )
}
