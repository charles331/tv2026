import type { ComponentType, ReactElement } from 'react'
import { useNav, type Route, type Section, type SheetName } from './lib/nav'
import { Catalogue } from './screens/Catalogue'
import { CategorySheet } from './screens/CategorySheet'
import { FeedbackSheet } from './screens/FeedbackSheet'
import { Home } from './screens/Home'
import { LibraryMovie } from './screens/LibraryMovie'
import { LibrarySeries } from './screens/LibrarySeries'
import { Live } from './screens/Live'
import { MenuSheet } from './screens/MenuSheet'
import { Mine } from './screens/Mine'
import { MoreSheet } from './screens/MoreSheet'
import { MovieDetail } from './screens/MovieDetail'
import { PhonePlayer } from './screens/PhonePlayer'
import { PowerSheet } from './screens/PowerSheet'
import { RefreshSheet } from './screens/RefreshSheet'
import { Remote } from './screens/Remote'
import { Search } from './screens/Search'
import { SeriesDetail } from './screens/SeriesDetail'
import { SourcesSheet } from './screens/SourcesSheet'
import { TargetSheet } from './screens/TargetSheet'
import { Dock } from './ui/Dock'
import { Frame } from './ui/Frame'
import { Header } from './ui/Header'
import { InstallHint } from './ui/InstallHint'
import { Sections } from './ui/Sections'
import { SheetLayer } from './ui/Sheet'
import { Toast } from './ui/Toast'
import { VlcSheet } from './ui/VlcSheet'

/** Le contenu des rubriques, posé dans le cadre commun. */
const SECTIONS: Record<Section, ComponentType> = {
  home: Home,
  movies: () => <Catalogue kind="movie" />,
  series: () => <Catalogue kind="series" />,
  live: Live,
  mine: Mine
}

/** Les pages. Chacune pose son propre `Frame`. */
const PAGES: { [P in Route['page']]: ComponentType<{ route: Extract<Route, { page: P }> }> } = {
  section: SectionPage,
  movie: MovieDetail,
  series: SeriesDetail,
  libraryMovie: LibraryMovie,
  librarySeries: LibrarySeries,
  search: Search,
  remote: Remote,
  player: PhonePlayer
}

/** Les feuilles. Chacune pose son propre `Sheet` ; `data` vient de `openSheet`. */
const SHEETS: Partial<Record<SheetName, ComponentType<{ data?: unknown }>>> = {
  target: TargetSheet,
  menu: MenuSheet,
  sources: SourcesSheet,
  refresh: RefreshSheet,
  feedback: FeedbackSheet,
  power: PowerSheet,
  category: CategorySheet,
  more: MoreSheet,
  vlc: VlcSheet
}

function SectionPage({
  route: { section }
}: {
  route: Extract<Route, { page: 'section' }>
}): ReactElement {
  const Content = SECTIONS[section]
  return (
    <Frame
      top={
        <Header>
          <Sections />
        </Header>
      }
      bottom={<Dock />}
    >
      <InstallHint />
      <Content key={section} />
    </Frame>
  )
}

export function App(): ReactElement {
  const { route, sheet, pageId } = useNav()
  const Page = PAGES[route.page] as ComponentType<{ route: Route }>
  const SheetContent = sheet && SHEETS[sheet.name]
  return (
    <>
      <div inert={Boolean(SheetContent)}>
        {/* D'une rubrique à l'autre, le cadre reste et garde le focus. */}
        <Page key={route.page === 'section' ? 'section' : pageId} route={route} />
      </div>
      {SheetContent && (
        <SheetLayer>
          <SheetContent key={sheet.name} data={sheet.data} />
        </SheetLayer>
      )}
      <Toast />
    </>
  )
}
