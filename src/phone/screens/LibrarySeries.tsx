import { Fragment, type ReactElement } from 'react'
import { Poster } from '@renderer/components/ui/Poster'
import type {
  LibraryEpisode,
  LibraryResponse,
  LibrarySeries as Series
} from '@shared/types/phoneApi'
import { fmtSize, fmtTime } from '../lib/format'
import { launch } from '../lib/launch'
import { nav, type Route } from '../lib/nav'
import { usePageData } from '../lib/pageData'
import { episodeCode, episodeName, libraryEpisodeRequest, pickEpisode } from '../lib/series'
import { usePhone } from '../lib/store'
import { onScreen } from '../lib/target'
import { EpisodeRow } from '../ui/EpisodeRow'
import { Frame } from '../ui/Frame'
import { BackHeader } from '../ui/Header'
import { PageState } from '../ui/PageState'
import { PlayBar } from '../ui/PlayBar'
import { Empty } from '../ui/States'

export function LibrarySeries({
  route: { key }
}: {
  route: Extract<Route, { page: 'librarySeries' }>
}): ReactElement {
  const { data, error, retry } = usePageData<LibraryResponse>('library', '/api/library')
  const series = data?.series.find((s) => s.key === key)
  const current = series ? pickEpisode(series) : null
  const screen = usePhone((s) => s.target.screen)
  return (
    <Frame
      top={<BackHeader />}
      bottom={
        series &&
        current && (
          <PlayBar
            request={libraryEpisodeRequest(series, series.episodes.indexOf(current))}
            label={`${current.resumeSecs > 0 ? 'Reprendre' : 'Regarder'} ${shortName(current)} ${onScreen(screen)}`}
          />
        )
      }
    >
      {series ? (
        <Episodes series={series} current={current} />
      ) : data ? (
        <Empty>Cette série n’est plus dans la bibliothèque.</Empty>
      ) : (
        <PageState error={error} onRetry={retry} />
      )}
    </Frame>
  )
}

const shortName = ({ season, episode }: LibraryEpisode): string =>
  season != null && episode != null
    ? episodeCode(season, episode)
    : episode != null
      ? `l’épisode ${episode}`
      : 'la suite'

function Episodes({
  series,
  current
}: {
  series: Series
  current: LibraryEpisode | null
}): ReactElement {
  const { episodes, title } = series
  const seasons = new Set(episodes.map((e) => e.season)).size
  return (
    <>
      <div className="flex items-end gap-4 px-4 pb-3">
        <Poster
          src={series.image}
          alt=""
          className="aspect-[2/3] w-[72px] flex-none rounded-[10px]"
        />
        <div className="min-w-0 flex-1">
          <h1 className="mb-1 text-[23px] leading-[1.1] font-extrabold hyphens-auto wrap-anywhere">
            {title}
          </h1>
          <p className="text-sm text-gray-300">
            {[
              `${episodes.length} ${episodes.length > 1 ? 'épisodes' : 'épisode'}`,
              fmtSize(series.totalSizeBytes),
              'sur le PC'
            ]
              .filter(Boolean)
              .join(', ')}
          </p>
        </div>
      </div>
      {episodes.map((e, i) => {
        const number = e.episode ?? i + 1
        return (
          <Fragment key={e.libraryId}>
            {seasons > 1 && e.season !== episodes[i - 1]?.season && (
              <h2 className="px-4 pt-3 pb-1 text-base font-bold">
                {e.season == null ? 'Autres épisodes' : `Saison ${e.season}`}
              </h2>
            )}
            <EpisodeRow
              number={number}
              name={episodeName(e.title, title, number)}
              detail={[
                e.resumeSecs > 0 ? `À ${fmtTime(e.resumeSecs)}` : e.watched && 'Vu',
                fmtSize(e.sizeBytes)
              ]
                .filter(Boolean)
                .join(', ')}
              seen={e.watched}
              current={e === current}
              onPlay={() => void launch(libraryEpisodeRequest(series, i))}
              onOtherScreen={() =>
                nav.openSheet('target', { play: libraryEpisodeRequest(series, i) })
              }
            />
          </Fragment>
        )
      })}
    </>
  )
}
