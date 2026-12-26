import type { ReactElement } from 'react'
import { IconStar } from '@renderer/components/ui/icons'
import { favoriteKey, setFavorite, type FavoriteTarget } from '../lib/actions'
import { isBusy, patch, useSending } from '../lib/resource'
import { Button, IconButton } from './Button'
import { IconStarOutline } from './icons'

/** L'étoile d'une fiche. `page` : la clé de la réponse qui porte `favorite`. */
export function FavoriteButton({
  page,
  title,
  favorite,
  iconOnly = false
}: {
  page: string
  title: FavoriteTarget
  favorite: boolean
  iconOnly?: boolean
}): ReactElement {
  useSending()
  const toggle = (): void => {
    const show = (value: boolean): void =>
      patch<{ favorite: boolean }>(page, (data) => ({ ...data, favorite: value }))
    void setFavorite(page, title, !favorite, () => {
      show(!favorite)
      return () => show(favorite)
    })
  }
  const busy = isBusy(favoriteKey(title))
  const icon = favorite ? (
    <IconStar size={iconOnly ? 22 : 19} className="text-amber-300" />
  ) : (
    <IconStarOutline size={iconOnly ? 22 : 19} />
  )
  return iconOnly ? (
    <IconButton label="Favori" aria-pressed={favorite} disabled={busy} onClick={toggle}>
      {icon}
    </IconButton>
  ) : (
    <Button tone="secondary" aria-pressed={favorite} disabled={busy} onClick={toggle}>
      {icon}
      Favori
    </Button>
  )
}
