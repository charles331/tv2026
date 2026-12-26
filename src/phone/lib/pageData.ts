/**
 * Une réponse du PC pour une page, relue quand une lecture commence ou finit, et
 * quand une mise à jour du catalogue se termine.
 */
import { useState } from 'react'
import { api, type Params } from './api'
import { phonePlayer } from './launch'
import { useResource } from './resource'
import { usePhone } from './store'
import { activeScreens } from './target'

/** La désignation d'un titre dans l'adresse d'une fiche. */
export const titleParams = (id: number, sourceId?: string): Params => ({
  id: String(id),
  ...(sourceId ? { sourceId } : {})
})

/** `params` à `null` : ils ne sont pas encore connus, rien n'est demandé. */
export function usePageData<T>(
  key: string,
  path: string,
  params?: Params | null,
  timeoutMs?: number
): ReturnType<typeof useResource<T>> {
  // `null` pendant qu'elle tourne, ignoré : on garde la fin d'avant.
  const finishedAt = usePhone((s) => s.refresh?.finishedAt ?? null)
  const [updatedAt, setUpdatedAt] = useState(finishedAt)
  if (finishedAt !== null && finishedAt !== updatedAt) setUpdatedAt(finishedAt)
  const playing = usePhone((s) =>
    [s.connected, activeScreens(s), s.tv?.player.title, s.player?.title].join()
  )
  const stamp = `${playing},${updatedAt}`
  return useResource<T>(
    key,
    params === null
      ? null
      : async (signal) => {
          // La position d'une lecture d'ici part encore : la relire après, pas avant.
          await phonePlayer.settled()
          return api.get<T>(path, params, { signal, timeoutMs })
        },
    stamp
  )
}
