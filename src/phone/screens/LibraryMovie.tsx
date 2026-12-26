import type { ReactElement } from 'react'
import type { LibraryResponse } from '@shared/types/phoneApi'
import { fmtSize } from '../lib/format'
import type { Route } from '../lib/nav'
import { usePageData } from '../lib/pageData'
import { Frame } from '../ui/Frame'
import { BackHeader } from '../ui/Header'
import { PageState } from '../ui/PageState'
import { PlayBar } from '../ui/PlayBar'
import { Empty } from '../ui/States'
import { TitleHead } from '../ui/TitleHead'

/** La fiche d'un fichier du PC ou du NAS, comme avant : sans passer par le catalogue. */
export function LibraryMovie({
  route: { libraryId }
}: {
  route: Extract<Route, { page: 'libraryMovie' }>
}): ReactElement {
  const { data, error, retry } = usePageData<LibraryResponse>('library', '/api/library')
  const movie = data?.movies.find((m) => m.libraryId === libraryId)
  const file = movie ?? data?.others.find((o) => o.libraryId === libraryId)
  return (
    <Frame
      top={<BackHeader />}
      bottom={
        file && (
          <PlayBar
            request={{
              title: file.title,
              startSecs: movie?.resumeSecs ?? 0,
              payload: { type: 'library', id: libraryId }
            }}
          />
        )
      }
    >
      {file ? (
        <>
          <TitleHead title={file.title} image={file.image}>
            {file.sizeBytes ? <p>{fmtSize(file.sizeBytes)}</p> : null}
          </TitleHead>
          <p className="px-4 text-sm text-gray-300">
            <span className="font-semibold text-emerald-400">
              {file.nas ? 'Sur le NAS' : 'Sur le PC'}
            </span>
            , lisible sans connexion
          </p>
        </>
      ) : data ? (
        <Empty>Ce fichier n’est plus dans la bibliothèque.</Empty>
      ) : (
        <PageState error={error} onRetry={retry} />
      )}
    </Frame>
  )
}
