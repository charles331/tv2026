/**
 * Tous les composants partagés de la page du téléphone, avec des données
 * inventées, pour les contrôler et les regarder sans attendre les écrans qui les
 * emploient. Construit et ouvert par `phone.mjs` ; jamais livré.
 * Adresses `/gallery-long`, `-late`, `-pending` : titres de 90 caractères et
 * affiches absentes ; contenu en retard, comme une réponse du PC ; un lancement
 * qui attend son écran. `/gallery-app` : la vraie page, avec ses lancements dans
 * `window.zapp`, tant qu'aucun écran ne les propose.
 */
import { useEffect, useState, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { continueOnPhone, continueOnTv, launch, openInVlc } from '@phone/lib/launch'
import { nav, useNav } from '@phone/lib/nav'
import { loadState, phoneStore } from '@phone/lib/store'
import { Button } from '@phone/ui/Button'
import { ChannelRow } from '@phone/ui/ChannelRow'
import { Chips } from '@phone/ui/Chips'
import { Dock } from '@phone/ui/Dock'
import { Frame } from '@phone/ui/Frame'
import { BackHeader } from '@phone/ui/Header'
import { Block, Rail } from '@phone/ui/Rail'
import { Sheet, SheetLayer, SheetRow } from '@phone/ui/Sheet'
import { Empty, ErrorState, PosterSkeletons } from '@phone/ui/States'
import { TitleCard, TitleGrid } from '@phone/ui/TitleCard'
import { TitleRow } from '@phone/ui/TitleRow'
import '@phone/styles.css'

const params = location.pathname.split('-')
const long = params.includes('long')
const late = params.includes('late')
const LONG =
  'L’extraordinaire et interminable traversée des Hauts Plateaux anticonstitutionnellement vôtre'
const t = (title: string): string => (long ? LONG.slice(0, 90) : title)
const poster = (n: number): string | null => (long ? null : `/fixture/poster-${n}.svg`)
/** Le plus long message que le PC envoie. */
const LONG_MESSAGE =
  'La TV utilise déjà la connexion IPTV. Arrête la lecture sur la TV, ou télécharge la vidéo pour regarder à deux en même temps.'
const nothing = (): void => {}
const now = Math.floor(Date.now() / 1000)

const CHIPS = [
  { value: 'resume', label: 'En cours' },
  { value: 'favorites', label: 'Favoris' },
  { value: 'library', label: 'Bibliothèque' }
] as const

if (params.includes('pending')) {
  const until = Date.now() + 60_000
  phoneStore.set({ pending: { screen: 'samsung', title: t('La Marée haute'), until } })
}

void loadState()

function Gallery(): ReactElement {
  const [ready, setReady] = useState(!late)
  useEffect(() => {
    if (!late) return
    const timer = setTimeout(() => setReady(true), 300)
    return () => clearTimeout(timer)
  }, [])
  return (
    <Frame top={<BackHeader title={t('Composants')} />} bottom={<Dock />}>
      {ready ? <Everything /> : <PosterSkeletons count={3} />}
    </Frame>
  )
}

function Everything(): ReactElement {
  const [chip, setChip] = useState<(typeof CHIPS)[number]['value']>('resume')
  return (
    <>
      <Chips label="Afficher" options={CHIPS} value={chip} onChange={setChip} />
      <TitleGrid>
        <TitleCard
          title={t('Les Hauts Plateaux')}
          image={poster(1)}
          caption={t('Reste 23 min')}
          progress={0.56}
          onOpen={nothing}
        />
        <TitleCard
          title={t('La Marée haute')}
          image={poster(3)}
          caption="Reste 1 h 02"
          onOpen={nothing}
        />
        <TitleCard title={t('Quai 9')} image={poster(2)} onOpen={nothing} />
        <TitleCard title={t('Trois Sommets')} image={null} onOpen={nothing} />
      </TitleGrid>
      <Block title="Pour toi" action={{ label: 'Tout voir', onClick: nothing }}>
        <Rail>
          {[2, 3, 4, 1].map((n) => (
            <TitleCard
              key={n}
              title={t('Minuit rue Basse')}
              image={poster(n)}
              caption={t('Comme Quai 9')}
              onOpen={nothing}
            />
          ))}
        </Rail>
      </Block>
      <Block title="En direct">
        <ChannelRow
          channel={{ title: t('Chaîne Une'), image: null, number: 1 }}
          now={{ title: t('Le grand journal'), startSecs: now - 600, endSecs: now + 1800 }}
          favorite
          onPlay={nothing}
          onFavorite={nothing}
        />
        <ChannelRow
          channel={{ title: 'Durée nulle', image: null, number: 3 }}
          now={{ title: 'Annonce', startSecs: now, endSecs: now }}
          favorite={false}
          onPlay={nothing}
          onFavorite={nothing}
        />
        <ChannelRow
          channel={{ title: t('Ciné Sept'), image: poster(1) }}
          favorite={false}
          onPlay={nothing}
          onFavorite={nothing}
        />
      </Block>
      <Block title="Fichiers">
        <TitleRow
          title={t('Souvenirs de juillet')}
          image={null}
          caption={t('Enregistrement, 700 Mo')}
          trailing={
            <Button tone="secondary" onClick={nothing}>
              Lire
            </Button>
          }
          onOpen={() => nav.push({ page: 'movie', id: 7, sourceId: 'b' })}
        />
      </Block>
      <Empty>Rien à reprendre pour l’instant. Choisis un film ou une série.</Empty>
      <ErrorState message={t('PC injoignable.')} onRetry={nothing} />
      <PosterSkeletons count={6} />
    </>
  )
}

/** Deux feuilles, dont la première ouvre l'autre à sa place. */
function Sheets(): ReactElement | null {
  const { sheet } = useNav()
  if (!sheet) return null
  return (
    <SheetLayer>
      {sheet.name === 'sources' ? (
        <Sheet key="sources" name="sources" title="Seconde feuille">
          <SheetRow title="Une ligne" onSelect={nothing} />
        </Sheet>
      ) : sheet.name === 'category' ? (
        <Sheet key="category" name="category" title="Longue liste">
          {Array.from({ length: 30 }, (_, i) => (
            <SheetRow
              key={i}
              title={`Ligne ${i + 1}`}
              onSelect={() => phoneStore.set({ toast: LONG_MESSAGE })}
            />
          ))}
        </Sheet>
      ) : (
        <Sheet key="first" name={sheet.name} title="Première feuille">
          <SheetRow title="Remplacer" onSelect={() => nav.openSheet('sources')} />
          <SheetRow title="Longue liste" onSelect={() => nav.openSheet('category')} />
        </Sheet>
      )}
    </SheetLayer>
  )
}

function App(): ReactElement {
  const { route, pageId } = useNav()
  if (route.page === 'section') {
    return (
      <>
        <Gallery key={pageId} />
        <Sheets />
      </>
    )
  }
  return (
    <Frame key={pageId} top={<BackHeader />}>
      <Empty>Une fiche</Empty>
    </Frame>
  )
}

if (params.includes('app')) {
  Object.assign(window, { zapp: { launch, openInVlc, continueOnPhone, continueOnTv } })
  void import('@phone/main')
} else {
  createRoot(document.getElementById('root')!).render(<App />)
}
