# Zapp sur téléphone — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** remplacer la page web que le PC sert au téléphone par une petite app React au design Zapp, sans perdre une fonction ni un appairage.

**Architecture:** `src/phone/` est construit par une config Vite dédiée vers `out/phone/`. `RemoteServer` charge ce dossier une fois, le sert à `/zapp` pendant la construction, puis à `/`. La logique (écran cible, lancement, file d'épisodes, recherche) est dans des fonctions pures testées par vitest ; les écrans sont vérifiés dans un navigateur masqué contre un faux serveur.

**Tech Stack:** React 19, TypeScript 6, Tailwind 4, Vite 8, `node:http`, vitest 5, Playwright 1.65 (navigateur masqué).

**Spec:** `docs/superpowers/specs/2026-12-24-zapp-telephone-design.md`
**Maquettes:** `docs/superpowers/specs/assets/2026-12-24-zapp-telephone-maquettes.html`

## Global Constraints

- Dossier : `~/Workspace/personnal/tv2026-worktrees/phone`, branche `feat/zapp-phone`. Ne toucher à aucun autre worktree. Rien n'est poussé ni fusionné sans l'accord de l'utilisateur.
- Installation : `corepack pnpm@9 install --frozen-lockfile --ignore-scripts`. Aucune nouvelle dépendance.
- Vérifier une tâche : `corepack pnpm@9 run typecheck`, `run lint`, `exec vitest run <fichiers>`. Une seule suite lourde à la fois sur cette machine.
- Aucune fenêtre ne s'ouvre à l'écran : navigateur masqué ; Electron seulement sous Xvfb. Jamais de vrai fournisseur IPTV.
- Messages de commit en français, préfixe conventionnel, terminés par `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- Textes : français, tutoiement. La page s'appelle « Zapp » ; l'app PC « TV2026 ». On dit « la TV », jamais « Samsung » ni « LG ». La valeur technique `samsung` du protocole ne change pas.
- Cinq rubriques toujours visibles dès 320 px : `Accueil`, `Films`, `Séries`, `Direct`, `Mes titres`.
- Cibles tactiles ≥ 44 px, contraste AA, libellé sur chaque bouton en icône, zoom autorisé, animations coupées avec `prefers-reduced-motion`.
- CSP de la nouvelle page : `default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' http: https: data:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`.
- Inchangés : cookies, jetons, `/pair`, `/pair-pin`, `start_url`, codes de statut, champs déjà renvoyés. Ajouter un champ est permis.
- Un titre est toujours désigné par **source + id**. Un id seul n'est jamais une clé.
- Aucun identifiant ni URL fournisseur dans une réponse ou un journal ; les images passent par `sanitizeRemoteImage`.
- `src/phone/` n'importe ni `lib/ipc`, ni `lib/remote/*`, ni `FocusButton`. Du PC, il n'importe que `Badge`, `ProgressBar`, `Spinner`, `Poster`, `icons`, `cn`, par leur fichier et non par `ui/index.ts`.

## Review Focus

1. **Même numéro dans deux sources** : « Reprendre » ouvre le titre de la bonne source. → Tasks 2 et 7.
2. **La TV s'éteint entre le choix et l'appui** : message clair, choix d'écran proposé, aucun « Lancement… » bloqué. → Task 6.
3. **Téléphone ressorti de la poche** : la page se reconnecte et relit l'état, sans rechargement. → Task 4.
4. **Titre très long, affiche absente, à 320 px** : rien ne se chevauche ni ne déborde. → Task 5, puis chaque écran.
5. **Fichier du NAS sans fiche au catalogue** (`streamId` nul) : il se lance quand même, sans fiche vide. → Task 7.

## Fichiers

| Fichier | Rôle |
|---|---|
| `vite.phone.config.ts`, `src/phone/{index.html,main.tsx,styles.css,tailwind.config.cjs}` | construction et point d'entrée |
| `src/main/remoteServer/phoneBundle.ts` | charge et sert `out/phone` |
| `src/main/remoteServer/liveNow.ts` | programme en cours, borné et mis en cache |
| `src/main/remoteServer/unpairedHtml.ts` | page d'appairage |
| `src/shared/types/phoneApi.ts` | types des réponses, serveur et page |
| `src/phone/lib/{api,store,events,target,launch,phonePlayer,nav,search,format}.ts` | logique, sans DOM sauf `events` et `phonePlayer` |
| `src/phone/ui/*` | cadre, feuille, affiche, rangée, états |
| `src/phone/screens/*` | un fichier par écran |
| `test/phone/*.test.ts` | logique |
| `test/e2e/phone.mjs`, `test/e2e/phoneFixture.mjs` | écrans dans un navigateur masqué |

---

### Task 1: Construire la page et la servir à `/zapp`

**Files:**
- Create: `vite.phone.config.ts`, `src/phone/index.html`, `src/phone/main.tsx`, `src/phone/styles.css`, `src/phone/tailwind.config.cjs`, `src/renderer/src/assets/fonts.css`, `src/main/remoteServer/phoneBundle.ts`
- Modify: `src/renderer/src/assets/main.css` (les `@font-face` partent dans `fonts.css`, importé), `src/main/remoteServer/RemoteServer.ts`, `wire.ts`, `package.json`, `tsconfig.web.json`, `tsconfig.node.json`, `vitest.config.ts`
- Test: `test/main/phoneBundle.test.ts`

**Interfaces:**
- Produces:
  - `interface PhoneBundle { indexHtml: Buffer; assets: ReadonlyMap<string, { body: Buffer; type: string }> }`
  - `loadPhoneBundle(dir?: string): PhoneBundle | null` (défaut : `join(__dirname, '../phone')`, puis `join(process.cwd(), 'out/phone')`)
  - `PHONE_CSP: string`
  - `RemoteServerDeps.phoneBundle?: PhoneBundle | null`
  - alias `@phone` → `src/phone`

- [ ] **Step 1: Écrire les tests** (dossier temporaire avec `index.html`, `app-abc.js`, `style-abc.css`, `f-abc.woff2`, `notes.txt` ; serveur monté avec les `deps` minimales de `remotePwa.test.ts`)

```ts
it('charge seulement les types connus', () => {
  const b = loadPhoneBundle(dir)!
  expect([...b.assets.keys()].sort()).toEqual(['app-abc.js', 'f-abc.woff2', 'style-abc.css'])
  expect(b.assets.get('app-abc.js')!.type).toBe('text/javascript; charset=utf-8')
  expect(loadPhoneBundle(join(dir, 'absent'))).toBeNull()
})
it('sert /zapp aux téléphones appairés seulement', async () => {
  const anon = await fetch(`${base}/zapp`)
  expect(await anon.text()).toContain('id="pinForm"')
  const ok = await fetch(`${base}/zapp`, { headers: { cookie } })
  expect(ok.status).toBe(200)
  expect(ok.headers.get('content-security-policy')).toBe(PHONE_CSP)
  expect(ok.headers.get('cache-control')).toBe('no-store')
  expect(ok.headers.get('set-cookie')).toContain(`Max-Age=${COOKIE_MAX_AGE_SECS}`)
})
it('sert les fichiers avec un cache long, et rien d’autre', async () => {
  const js = await fetch(`${base}/phone-assets/app-abc.js`)
  expect(js.status).toBe(200)
  expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  expect(js.headers.get('x-content-type-options')).toBe('nosniff')
  for (const p of ['old-123.js', 'index.html', 'notes.txt', '..%2f..%2fpackage.json'])
    expect((await fetch(`${base}/phone-assets/${p}`)).status).toBe(404)
})
it('explique quoi faire si la page n’est pas construite', async () => {
  // deps.phoneBundle = null
  expect((await fetch(`${base}/zapp`, { headers: { cookie } })).status).toBe(503)
})
```

- [ ] **Step 2: Lancer** `exec vitest run test/main/phoneBundle.test.ts` → FAIL (module absent).
- [ ] **Step 3: Écrire `phoneBundle.ts` et les routes.** Lecture à plat du dossier ; types servis : `.js`, `.css`, `.woff2`, `.svg`, `.png`. `GET /phone-assets/<nom>` est public, avant le contrôle du cookie ; la clé est cherchée dans la `Map`, jamais sur le disque. `wire.ts` passe `phoneBundle: loadPhoneBundle()`.
- [ ] **Step 4: Écrire la construction.** `vite.phone.config.ts` : `root: 'src/phone'`, `base: '/phone-assets/'`, `build: { outDir: resolve('out/phone'), emptyOutDir: true, assetsDir: '', assetsInlineLimit: 0 }`, alias `@phone`, `@shared`, `@renderer`, plugin React. `src/phone/tailwind.config.cjs` : `{ ...require('../../tailwind.config.cjs'), content: ['./src/phone/**/*.{ts,tsx,html}', './src/renderer/src/components/ui/*.tsx'] }`. `styles.css` : `@import 'tailwindcss' source(none);`, `@config './tailwind.config.cjs';`, `@import` de `fonts.css`, fond `#100d18`. `index.html` : `lang="fr"`, `viewport-fit=cover` sans blocage du zoom, `theme-color` `#100d18`, liens manifeste et icône, titre `Zapp`. `main.tsx` affiche le titre « Zapp ».
- [ ] **Step 5: Scripts.** `build:phone` = `vite build -c vite.phone.config.ts` ; `build` = `npm run typecheck && electron-vite build && npm run build:phone` ; `dev` commence par `npm run build:phone &&`. Ajouter `src/phone/**/*` et l'alias à `tsconfig.web.json`, la config à `tsconfig.node.json`, l'alias à `vitest.config.ts`.
- [ ] **Step 6: Vérifier.** Tests → PASS. `run build:phone` → `out/phone/index.html` ne contient ni `<style` ni script en ligne, et le CSS contient `#ff7a59`. `run typecheck`, `run lint` → 0 erreur.
- [ ] **Step 7: Commit** `feat(telephone): construire la page Zapp et la servir à /zapp`

### Task 2: Types partagés, source des reprises, messages

**Files:**
- Create: `src/shared/types/phoneApi.ts`
- Modify: `src/shared/index.ts`, `src/main/remoteServer/RemoteServer.ts` (`/api/resume`, messages), `test/main/remoteTizen.test.ts:2552`
- Test: `test/main/remoteResumeSource.test.ts`

**Interfaces:**
- Produces, dans `phoneApi.ts`, à l'image exacte des réponses actuelles : `PhoneState`, `ResumeItem`, `LibraryResponse`, `LibraryMovie`, `LibrarySeries`, `LibraryEpisode`, `LibraryOther`, `FavoritesResponse`, `FavoriteEntry`, `BrowseResponse`, `CatalogItem`, `ChannelItem`, `CategoryItem`, `SearchResponse`, `GuideHit`, `MovieDetail`, `SeriesDetail`, `SeasonDetail`, `EpisodeDetail`, `TvStatus`, `RefreshState`, `HlsStartResponse`, `MediaLinkResponse`, et :

```ts
export interface MediaPayload {
  type: 'library' | 'movie' | 'episode' | 'live'
  id: number
  seriesId?: number
  sourceId?: string
}
```
  `ResumeItem` gagne `sourceId?: string` et `sourceName?: string`.

- [ ] **Step 1: Écrire les tests**

```ts
it('indique la source de chaque reprise', async () => {
  // progression : film 7 dans « a » et film 7 dans « b »
  const { items } = await get('/api/resume')
  expect(items.map((i) => [i.id, i.sourceId])).toEqual([[7, 'a'], [7, 'b']])
})
it('cherche l’épisode suivant dans la source de l’épisode vu', async () => {
  // série 3 vue dans « b » ; getCachedSeriesInfo renvoie des saisons différentes selon la source
  const { items } = await get('/api/resume')
  expect(getCachedSeriesInfo).toHaveBeenCalledWith(3, 'b')
  expect(items[0]).toMatchObject({ id: 302, seriesId: 3, sourceId: 'b', nextUp: true })
})
it('garde deux « à suivre » quand deux sources ont la même série 3', async () => {
  expect((await get('/api/resume')).items).toHaveLength(2)
})
it.each(['/api/play', '/api/player', '/api/nav', '/api/tv-search'])('%s : TV hors ligne', async (p) => {
  const r = await post(p, bodies[p])
  expect(r.status).toBe(409)
  expect((await r.json()).error).toBe('La TV est hors ligne. Ouvre Zapp sur la TV, puis réessaie.')
})
```

- [ ] **Step 2: Lancer** → FAIL (`sourceId` absent).
- [ ] **Step 3: Corriger `/api/resume`.** Les ensembles `activeSeriesIds`, `watchedSeriesIds` et `watchedEpisodeIds` sont indexés par `` `${sourceId ?? masterId}:${id}` `` ; `getCachedSeriesInfo` et `getCompletedDownloadPath` reçoivent la source.
- [ ] **Step 4: Messages.** Les quatre `TV Samsung hors ligne…` deviennent le texte du test. `TIZEN_BUSY_MSG` : `La TV utilise déjà cette connexion IPTV. Arrête la lecture sur la TV, télécharge la vidéo ou utilise ta deuxième source.` `TIZEN_HLS_BUSY_MSG` : `La TV utilise déjà la conversion vidéo du PC. Arrête la lecture sur la TV, ou utilise VLC pour un fichier de la bibliothèque.` `Impossible de préparer la lecture Safari.` devient `Impossible de préparer la lecture sur ce téléphone.` Les journaux ne changent pas. Adapter `remoteTizen.test.ts:2552` à `'La TV utilise déjà'`.
- [ ] **Step 5: Typer les réponses** avec `satisfies` sur les objets passés à `sendJson` pour les routes décrites, sans changer les données.
- [ ] **Step 6: Vérifier** `exec vitest run test/main/remote*.test.ts`, typecheck, lint → PASS.
- [ ] **Step 7: Commit** `fix(telephone): reprendre un titre dans sa source et parler de « la TV »`

### Task 3: Routes « Pour toi » et « programme en cours »

**Files:**
- Create: `src/main/remoteServer/liveNow.ts`
- Modify: `RemoteServer.ts`, `wire.ts`, `phoneApi.ts`
- Test: `test/main/liveNow.test.ts`, `test/main/remoteForYou.test.ts`

**Interfaces:**
- Produces:
  - `RemoteServerDeps.forYou?: (req: ForYouRequest, sourceIds: string[]) => RecoItem[]`, `RemoteServerDeps.getShortEpg?: (streamId: number, limit: number, sourceId?: string) => Promise<EpgEntry[]>`
  - `interface ChannelRef { id: number; sourceId: string }`
  - `interface LiveNowItem extends ChannelRef { title: string; startSecs: number; endSecs: number }`
  - `createLiveNow(fetchEpg, opts?: { maxParallel?: number; timeoutMs?: number; now?: () => number }): (refs: ChannelRef[]) => Promise<LiveNowItem[]>`
  - `interface ForYouItem { kind: 'movie' | 'series'; id: number; sourceId: string; title: string; image: string | null; reason: string }`
  - `GET /api/for-you?source=&kind=` → `{ items: ForYouItem[] }`
  - `GET /api/live/now?ch=<sourceId>:<id>&ch=…` → `{ items: LiveNowItem[] }` (coupe au dernier `:`)

- [ ] **Step 1: Écrire les tests**

```ts
it('ne lance jamais plus de 3 demandes à la fois', async () => { /* 10 chaînes */ expect(peak).toBe(3) })
it('garde la réponse jusqu’à la fin du programme', async () => {
  await liveNow([a]); clock = end - 1; await liveNow([a]); expect(fetchEpg).toHaveBeenCalledTimes(1)
  clock = end + 1; await liveNow([a]); expect(fetchEpg).toHaveBeenCalledTimes(2)
})
it('un échec ou une chaîne muette ne bloque pas les autres', async () => {
  expect((await liveNow([enPanne, tropLente, ok])).map((i) => i.id)).toEqual([ok.id])
})
it('ne redemande pas une chaîne en échec avant 60 s, sans guide avant 5 min', async () => { /* horloge */ })
it('distingue la même chaîne dans deux sources', async () => {
  expect(await get('/api/live/now?ch=a:5&ch=b:5')).toMatchObject({ items: [{ sourceId: 'a' }, { sourceId: 'b' }] })
})
it('refuse plus de 20 chaînes ou une référence mal formée', async () => { /* 400 dans les deux cas */ })
it('renvoie les suggestions nettoyées de la portée demandée', async () => {
  const { items } = await get('/api/for-you?source=mix&kind=movie')
  expect(forYou).toHaveBeenCalledWith({ kind: 'movie', limit: 24 }, ['a', 'b'])
  expect(items[0]).toEqual({ kind: 'movie', id: 7, sourceId: 'a', title: 'Titre', image: null, reason: 'Parce que tu regardes souvent Films' })
  // image : celle du faux contient l'identifiant fournisseur, donc null
})
it('sans cookie : 401 ; sans dépendance : liste vide', async () => { /* les deux routes */ })
```

- [ ] **Step 2: Lancer** → FAIL.
- [ ] **Step 3: Implémenter.** `maxParallel` 3, `timeoutMs` 4000, demandes identiques en cours partagées, cache borné à 500 entrées. Programme retenu : `startSecs <= now < endSecs`.
- [ ] **Step 4: Brancher `wire.ts`** sur `recoRepo.forYou` et `getShortEpg`.
- [ ] **Step 5: Vérifier** tests, typecheck, lint → PASS.
- [ ] **Step 6: Commit** `feat(telephone): suggestions et programme en cours pour la page Zapp`

### Task 4: Données et état de la page

**Files:**
- Create: `src/phone/lib/{api,store,events,target,format}.ts`
- Test: `test/phone/{api,target,events}.test.ts`

**Interfaces:**
- Consumes: types de `phoneApi.ts`
- Produces:
  - `api.get<T>(path: string, params?: Record<string, string | string[]>, opts?: { signal?: AbortSignal; timeoutMs?: number }): Promise<T>`, `api.post<T>(path, body, opts?)`, `class ApiError extends Error { status: number }`
  - `type Screen = 'samsung' | 'pc' | 'phone'`, `screenLabel(s): 'TV' | 'PC' | 'Téléphone'`, `onScreen(s): 'sur la TV' | 'sur le PC' | 'sur ce téléphone'`
  - `readTarget(storage, now): { screen: Screen; explicit: boolean }`, `writeTarget(storage, screen, now): void`, `targetAfterTvOnline(current, wasOnline, isOnline)`, `activeScreens(state): ('samsung' | 'pc')[]`, `remoteScreen(state): 'samsung' | 'pc'`
  - `usePhone(selector)`, `phoneStore.get()`, `phoneStore.set(patch)`, `useToast()`
  - `startEvents({ createSource, now, onReconnect }): { stop(): void; wake(): void }`
  - `titleKey({ kind, sourceId, id }): string`

- [ ] **Step 1: Écrire les tests**

```ts
it('garde les préférences de l’ancienne page', () => {
  storage.setItem('tv2026_target', 'phone'); storage.setItem('tv2026_target_ts', String(now - 3600_000))
  expect(readTarget(storage, now)).toEqual({ screen: 'phone', explicit: true })
  expect(readTarget(storage, now + 4 * 3600_000)).toEqual({ screen: 'phone', explicit: false })
})
it('supporte un stockage bloqué ou abîmé', () => {
  expect(readTarget(storageQuiJette, now)).toEqual({ screen: 'pc', explicit: false })
})
it('passe sur la TV quand elle s’allume, sauf choix récent', () => {
  expect(targetAfterTvOnline({ screen: 'pc', explicit: false }, false, true).screen).toBe('samsung')
  expect(targetAfterTvOnline({ screen: 'pc', explicit: true }, false, true).screen).toBe('pc')
})
it('se reconnecte au réveil si rien n’est arrivé depuis 25 s', () => {
  clock += 26_000; events.wake()
  expect(createSource).toHaveBeenCalledTimes(2); expect(onReconnect).toHaveBeenCalled()
})
it('ne se reconnecte pas pour un aller-retour de 5 s', () => { /* createSource : 1 fois */ })
it('se reconnecte seul après 40 s de silence', () => { /* minuterie de 10 s */ })
it('traduit une panne réseau et un délai dépassé', async () => {
  await expect(api.get('/api/state')).rejects.toThrow('PC injoignable. Vérifie le Wi-Fi et que TV2026 est ouvert.')
})
it('recharge la page une seule fois sur 401', async () => { /* reload simulé : 1 appel pour 3 réponses 401 */ })
```

- [ ] **Step 2: Lancer** → FAIL.
- [ ] **Step 3: Implémenter.** État avec `useSyncExternalStore`. Délai par défaut 12 s, 25 s pour `/api/hls/start`. `startEvents` écoute `player`, `tizen`, `refresh`, `ping` ; `main.tsx` appelle `wake()` sur `visibilitychange`, `pageshow` et `online`.
- [ ] **Step 4: Vérifier** tests, typecheck, lint → PASS.
- [ ] **Step 5: Commit** `feat(telephone): état, connexion et écran de lecture`

### Task 5: Cadre, navigation et essai en navigateur masqué

**Files:**
- Create: `src/phone/lib/nav.ts`, `src/phone/ui/{Frame,Header,Sections,Dock,Sheet,Chips,TitleCard,TitleRow,ChannelRow,States,Toast}.tsx`, `src/phone/screens/TargetSheet.tsx`, `src/phone/App.tsx`, `test/e2e/phone.mjs`, `test/e2e/phoneFixture.mjs`
- Modify: `src/phone/main.tsx`, `package.json` (`test:phone` = `npm run build:phone && node test/e2e/phone.mjs`)
- Test: `test/phone/nav.test.ts`, `test/e2e/phone.mjs`

**Interfaces:**
- Consumes: Task 4
- Produces:
  - `type Section = 'home' | 'movies' | 'series' | 'live' | 'mine'`
  - `type Route = { page: 'section'; section: Section } | { page: 'movie' | 'series'; id: number; sourceId?: string } | { page: 'libraryMovie'; libraryId: number } | { page: 'librarySeries'; key: string } | { page: 'search' } | { page: 'remote' } | { page: 'player' }`
  - `type SheetName = 'target' | 'menu' | 'sources' | 'refresh' | 'feedback' | 'power' | 'category' | 'more' | 'resume'`
  - `createNav(history): { push(r: Route): void; openSheet(s: SheetName, data?: unknown): void; back(): void; current(): { route: Route; sheet: { name: SheetName; data?: unknown } | null; scrollTop: number }; subscribe(fn): () => void }`, `useNav()`
  - `<TitleCard title image caption? progress? onOpen />`, `<ChannelRow channel now? onPlay onFavorite />`, `<Sheet name title>`, `<Empty>`, `<ErrorState message onRetry>`, `<PosterSkeletons count>`
  - `startPhoneFixture({ tvOnline?, longTitles?, empty?, failing? }): Promise<{ url; calls; sse(event, data); close() }>` : sert `out/phone` avec `PHONE_CSP` et des réponses inventées

- [ ] **Step 1: Écrire les tests de navigation**

```ts
it('retour ferme la feuille avant de quitter la page', () => {
  nav.push(film); nav.openSheet('target'); nav.back()
  expect(nav.current()).toMatchObject({ route: film, sheet: null })
  nav.back(); expect(nav.current().route).toEqual({ page: 'section', section: 'home' })
})
it('rend la hauteur de défilement de la page précédente', () => { /* 840 avant la fiche, 840 au retour */ })
it('changer de rubrique ne remplit pas l’historique', () => { /* 4 rubriques, longueur inchangée */ })
```

- [ ] **Step 2: Écrire `phone.mjs`.** Pour 320×640, 390×844, 430×932 et 844×390, avec et sans `longTitles` (titre de 90 caractères, affiche absente) :

```js
await expectNoOverflow(page)      // documentElement.scrollWidth === innerWidth
await expectNoOverlap(page)       // aucun texte visible n'en recouvre un autre
await expectTouchTargets(page)    // chaque bouton visible ≥ 44×44
await expectVisible(page, ['Accueil', 'Films', 'Séries', 'Direct', 'Mes titres'])
check('aucune erreur de console ni de CSP', errors.length === 0)
```
  Code de sortie 1 si un contrôle échoue ; captures dans `out/phone-shots/`. Navigateur : `chromium.launch({ headless: true })`, ou `PHONE_CHROMIUM` pour un exécutable donné.

- [ ] **Step 3: Lancer** les deux → FAIL.
- [ ] **Step 4: Implémenter le cadre** d'après les maquettes : en-tête (logo de `docs/brand/zapp-logo.svg`, bouton d'écran, menu), rubriques, dock (lecture en cours, recherche, télécommande). `Sheet` : `role="dialog"`, focus à l'ouverture et rendu à la fermeture, glisser vers le bas, appui à côté. Bandeau « PC injoignable. Nouvelle tentative… » quand la connexion tombe. Feuille d'écran : TV, PC, Ce téléphone ; TV éteinte : « Hors ligne. Ouvre Zapp sur la TV. »
- [ ] **Step 5: Vérifier** `exec vitest run test/phone`, `run test:phone`, regarder les captures à côté des maquettes.
- [ ] **Step 6: Commit** `feat(telephone): cadre, navigation et choix de l’écran`

### Task 6: Lancer une lecture, y compris sur le téléphone

**Files:**
- Create: `src/phone/lib/{launch,phonePlayer}.ts`, `src/phone/screens/PhonePlayer.tsx`, `src/phone/ui/VlcSheet.tsx`
- Test: `test/phone/{launch,phonePlayer}.test.ts`, `test/e2e/phone.mjs`

**Interfaces:**
- Consumes: `api`, `phoneStore`, `useNav`
- Produces:
  - `interface PlayRequest { payload: MediaPayload; title: string; startSecs?: number; fromStart?: boolean; next?: PlayRequest }`
  - `launch(req: PlayRequest, screen?: Screen): Promise<void>` (défaut : écran choisi)
  - `playLabel(screen: Screen, resumeSecs: number): string`
  - `continueOnPhone(): Promise<void>`, `continueOnTv(): Promise<void>`
  - `createPhonePlayer(deps): { start(req): Promise<void>; seek(secs): Promise<void>; setAudio(order): Promise<void>; stop(): Promise<void> }`

- [ ] **Step 1: Écrire les tests**

```ts
it('nomme l’écran sur le bouton', () => {
  expect(playLabel('samsung', 0)).toBe('Regarder sur la TV')
  expect(playLabel('pc', 2285)).toBe('Reprendre à 38:05 sur le PC')
  expect(playLabel('phone', 0)).toBe('Regarder sur ce téléphone')
})
it('TV éteinte entre-temps : message, choix d’écran, pas d’attente bloquée', async () => {
  post.mockRejectedValue(new ApiError('La TV est hors ligne. Ouvre Zapp sur la TV, puis réessaie.', 409))
  await launch(film, 'samsung')
  expect(state().pending).toBeNull(); expect(state().toast).toContain('hors ligne'); expect(openSheet).toHaveBeenCalledWith('target')
})
it('« Lancement… » disparaît après 12 s sans réponse de l’écran', () => { /* horloge */ })
it('un double appui n’envoie qu’un lancement', async () => { /* post : 1 fois */ })
it('envoie source et épisode suivant à la TV', async () => {
  expect(post).toHaveBeenCalledWith('/api/play', expect.objectContaining({ target: 'samsung', sourceId: 'b', nextEp: { payload: { type: 'episode', id: 302, seriesId: 3, sourceId: 'b' }, title: 'Titre S01E02' } }))
})
it('« Continuer sur la TV » enregistre, arrête, puis lance', async () => {
  expect(paths).toEqual(['/api/progress', '/api/hls/stop', '/api/play'])
})
it('« Continuer sur la TV » garde la lecture locale si la TV est hors ligne', async () => { /* aucun appel */ })
it('« Continuer ici » arrête l’écran, puis reprend à sa position', async () => { /* player stop, puis hls/start startSecs 1752 */ })
it('ferme la session arrivée après un abandon', async () => { /* start lent, stop, puis hls/stop avec ce sessionId */ })
it('enregistre la position toutes les 15 s et à la fermeture, jamais avant 5 s ni en direct', async () => { /* horloge */ })
it('sans HLS, propose VLC au lieu du lecteur', async () => { /* media-link appelé, pas hls/start */ })
```

- [ ] **Step 2: Lancer** → FAIL.
- [ ] **Step 3: Implémenter**, en reprenant les règles de `watchInSafari`, `watchInVlc`, `syncHlsProgress`, `handoffToPhone` et `triggerPlay` de `mobileAppHtml.ts`. Le lien VLC choisi : iOS `vlcIosUrl`, Android `vlcAndroidUrl`, sinon `streamUrl` ; n'accepter que `vlc-x-callback://`, `intent://`, `http(s)://`. `standalone` est transmis. `continueOnTv` relit d'abord l'état de la TV.
- [ ] **Step 4: Écran `PhonePlayer`** selon la maquette : `playsinline`, progression, −15 s / +30 s, piste audio s'il y en a plusieurs, épisode suivant, plein écran, VLC, « Continuer sur la TV », bouton « Lancer la lecture » si le navigateur bloque le départ, « Réessayer » en cas d'échec. Interruption quand un autre écran prend la connexion : « Lecture arrêtée : un autre écran utilise la connexion IPTV. »
- [ ] **Step 5: Vérifier** tests, puis `run test:phone` avec l'écran `player` ajouté.
- [ ] **Step 6: Commit** `feat(telephone): lancer et poursuivre une lecture d’un écran à l’autre`

### Task 7: Fiches et Mes titres

**Files:**
- Create: `src/phone/screens/{MovieDetail,SeriesDetail,LibraryMovie,LibrarySeries,Mine,ResumeSheet}.tsx`, `src/phone/lib/series.ts`
- Test: `test/phone/series.test.ts`, `test/e2e/phone.mjs`

**Interfaces:**
- Consumes: `launch`, `playLabel`, `PlayRequest`, `useNav`, `TitleCard`
- Produces:
  - `pickSeason(s: SeriesDetail): number`, `pickEpisode(season: SeasonDetail): EpisodeDetail | null`
  - `episodeRequest(s: SeriesDetail, season: SeasonDetail, index: number): PlayRequest` (avec `next` en chaîne jusqu'à la fin de la saison)
  - `resumeRoute(item: ResumeItem): Route`, `openLibraryOther(item: LibraryOther): PlayRequest`

- [ ] **Step 1: Écrire les tests**

```ts
it('choisit la saison : en cours, puis entamée, puis suivante, puis première', () => { /* 4 cas */ })
it('choisit l’épisode : commencé, puis premier non vu, puis premier', () => { /* 3 cas */ })
it('porte la source et la suite', () => {
  const r = episodeRequest(serieB, saison1, 0)
  expect(r).toMatchObject({ title: 'Titre S01E01', payload: { type: 'episode', id: 301, seriesId: 3, sourceId: 'b' }, next: { payload: { id: 302, sourceId: 'b' } } })
})
it('ouvre le film 7 de la source « b », pas celui de la principale', () => {
  expect(resumeRoute({ kind: 'movie', id: 7, sourceId: 'b' } as ResumeItem)).toEqual({ page: 'movie', id: 7, sourceId: 'b' })
})
it('lance un fichier sans fiche au catalogue', () => {
  expect(openLibraryOther({ libraryId: 12, title: 'Vacances' } as LibraryOther).payload).toEqual({ type: 'library', id: 12 })
})
```

- [ ] **Step 2: Lancer** → FAIL.
- [ ] **Step 3: Fiches** selon les maquettes. Film : bouton principal, `Autre écran`, `Favori`, `Télécharger` si ni local ni en file (« Sur le PC », « En file » sinon), `Depuis le début` si `resumeSecs > 0`, note TMDB, lien IMDb, réalisation, distribution. Série : favori, saisons, épisodes (vu, commencé, à voir), téléchargement par épisode et par saison, confirmation au-delà de 3 épisodes : « Télécharger 8 épisodes ? ».
- [ ] **Step 4: `Mes titres`.** `En cours` (direct compris, « Épisode suivant » pour `nextUp`), `Favoris` (films, séries, chaînes ; indisponible signalé), `Bibliothèque` (films, séries, autres ; filtres `Tous`, `Téléchargés`, `NAS` ; tris `Récents`, `A→Z`, `Taille`). Un film local s'ouvre sur `LibraryMovie`, un autre fichier demande l'écran puis se lance.
- [ ] **Step 5: Vérifier** tests ; `test:phone` : ces écrans en quatre tailles et avec `longTitles`, plus le parcours « deux films n° 7 » qui doit appeler `/api/movie?id=7&sourceId=b`.
- [ ] **Step 6: Commit** `feat(telephone): fiches et Mes titres`

### Task 8: Accueil, Films et Séries

**Files:**
- Create: `src/phone/screens/{Home,Catalogue,CategorySheet}.tsx`, `src/phone/lib/browse.ts`
- Test: `test/phone/browse.test.ts`, `test/e2e/phone.mjs`

**Interfaces:**
- Consumes: `resumeRoute`, `launch`, `TitleCard`, `ChannelRow`, `Chips`
- Produces: `browseParams(kind: 'movie' | 'series' | 'live', f: BrowseFilters, page: number): Record<string, string>`, `mergePage(prev: BrowseResponse | null, next: BrowseResponse): BrowseResponse`, `interface BrowseFilters { source: string; categoryId: string; sort: string; audio: '' | 'fr' | 'vo' | 'multi'; subFr: boolean }`

- [ ] **Step 1: Écrire les tests**

```ts
it('envoie les filtres comme l’ancienne page', () => {
  expect(browseParams('movie', { source: 'mix', categoryId: '12', sort: 'rating:desc', audio: 'fr', subFr: true }, 2))
    .toEqual({ kind: 'movie', source: 'mix', categoryId: '12', sortBy: 'rating', sortDir: 'desc', audio: 'fr', subFr: '1', page: '2', pageSize: '30' })
})
it('ajoute une page sans doublon de source + id', () => { /* a:7 et b:7 gardés, a:7 répété retiré */ })
it('ignore une page arrivée après un changement de filtre', () => { /* réponse ancienne écartée */ })
```

- [ ] **Step 2: Lancer** → FAIL.
- [ ] **Step 3: Accueil.** `Reprendre` (premier de `/api/resume` hors direct ; le bouton lance, l'affiche ouvre la fiche), `Pour toi` (raison sur deux lignes au plus), `En direct` (3 dernières chaînes de `/api/resume`, sinon 3 favorites). Chaque bloc charge et échoue seul ; un bloc vide disparaît. Si tout est vide : « Rien à reprendre pour l'instant. Choisis un film ou une série. »
- [ ] **Step 4: Films et Séries.** Colonnes : 3, 4 dès 412 px, 5 dès 640 px, 6 dès 900 px. Catégorie avec recherche, langue `Toutes / VF / VO / Multi`, `ST FR`, tris de `SORT_OPTIONS`, chargement continu, bouton pour remonter.
- [ ] **Step 5: Vérifier** tests et `test:phone` (vide, échec d'un bloc, quatre tailles).
- [ ] **Step 6: Commit** `feat(telephone): accueil, films et séries`

### Task 9: Direct, guide et recherche

**Files:**
- Create: `src/phone/screens/{Live,Guide,Search}.tsx`, `src/phone/lib/{search,useLiveNow}.ts`
- Test: `test/phone/search.test.ts`, `test/e2e/phone.mjs`

**Interfaces:**
- Consumes: `browseParams`, `mergePage`, `ChannelRow`, `launch`
- Produces: `type Scope = 'movie' | 'series' | 'live' | 'library' | 'all'`, `scopeFor(section: Section): Scope`, `createSearch({ fetch, delayMs: 300 }): { set(q, scope); more(); clear() }`, `recentSearches(storage)` (clé `tv2026_recent_q`, 6 au plus), `useLiveNow(refs: ChannelRef[]): Map<string, LiveNowItem>`

- [ ] **Step 1: Écrire les tests**

```ts
it('cherche d’abord dans la rubrique ouverte', () => {
  expect([scopeFor('home'), scopeFor('movies'), scopeFor('live'), scopeFor('mine')]).toEqual(['all', 'movie', 'live', 'library'])
})
it('une réponse lente ne remplace pas la recherche suivante', async () => { /* « ma » arrive après « marée » */ })
it('élargit à tout sans retaper', () => { /* même q, scope all */ })
it('relit et complète les recherches de l’ancienne page', () => { /* tableau JSON, doublon remonté, 6 max */ })
```

- [ ] **Step 2: Lancer** → FAIL.
- [ ] **Step 3: Direct.** `Favorites` (rubrique ouverte par défaut, `Toutes` si aucun favori), `Toutes` (catégories, tri `Ordre` ou `A→Z`), `Guide TV`. `useLiveNow` demande seulement les chaînes visibles, par 20 au plus, et repart à la fin d'un programme. Sans programme : le nom seul, sans barre vide.
- [ ] **Step 4: Guide.** Recherche `/api/guide/search` dès 2 caractères, raccourcis `Ce soir`, `TF1`, `M6`, `Arte`, `Football`, `Film`, `Journal` ; en cours et à venir ; « Mettre à jour le guide » si aucun programme n'est chargé.
- [ ] **Step 5: Recherche.** Champ collé au-dessus du clavier (`visualViewport`), résultats par type avec totaux, « Voir plus », portée modifiable, « Chercher dans toutes les sources » quand il n'y a rien.
- [ ] **Step 6: Vérifier** tests et `test:phone` (dont recherche → fiche → lancement TV).
- [ ] **Step 7: Commit** `feat(telephone): direct, guide et recherche`

### Task 10: Télécommande

**Files:**
- Create: `src/phone/screens/{Remote,MoreSheet}.tsx`, `src/phone/lib/remote.ts`
- Test: `test/phone/remote.test.ts`, `test/e2e/phone.mjs`

**Interfaces:**
- Consumes: `remoteScreen`, `activeScreens`, `continueOnPhone`
- Produces: `createRepeat({ send, setTimer, clearTimer }): { down(a: NavAction): void; up(): void }`, `remoteActions(screen: 'samsung' | 'pc', player): RemoteAction[]`

- [ ] **Step 1: Écrire les tests**

```ts
it('répète une flèche tenue après 360 ms, toutes les 130 ms, et s’arrête', () => { /* 1 + n envois, 0 après up() */ })
it('ne répète ni OK ni Retour', () => { /* 1 envoi */ })
it('ne propose jamais le volume pour la TV', () => {
  expect(remoteActions('samsung', film)).not.toContain('volume'); expect(remoteActions('pc', film)).toContain('volume')
})
it('propose Sync son sur la TV, Anti-décalage en direct sur la TV seulement', () => { /* 4 cas */ })
```

- [ ] **Step 2: Lancer** → FAIL.
- [ ] **Step 3: Implémenter** selon la maquette. Retour, Accueil, Clavier (`/api/tv-search`), Plus (audio, sous-titres, Sync son, Anti-décalage, précédent/suivant et plein écran du PC). `Arrêter` demande un second appui. La progression ne saute pas pendant un glissement. Sans lecture, le pavé reste et les commandes de lecture disparaissent. La répétition s'arrête quand la page passe en arrière-plan.
- [ ] **Step 4: Vérifier** tests et `test:phone` (tout tient sans défilement à 390×844 ; défilement permis à 320×640).
- [ ] **Step 5: Commit** `feat(telephone): télécommande`

### Task 11: Menu

**Files:**
- Create: `src/phone/screens/{MenuSheet,SourcesSheet,RefreshSheet,FeedbackSheet,PowerSheet}.tsx`, `src/phone/ui/InstallHint.tsx`
- Test: `test/e2e/phone.mjs`

**Interfaces:**
- Consumes: `phoneStore`, `Sheet`, `api`

- [ ] **Step 1: Ajouter les contrôles à `phone.mjs`** : éteindre n'envoie rien au premier appui et envoie `{ action: 'shutdown', confirm: true }` au second ; veille et extinction absentes si `canPowerOff` est faux ; une source choisie change le `source` des demandes suivantes ; l'avancement reçu par SSE s'affiche ; un retour de moins de 5 caractères n'est pas envoyé et l'échec d'envoi garde le texte.
- [ ] **Step 2: Lancer** → FAIL.
- [ ] **Step 3: Implémenter** selon la maquette. Sources : principale, secondaires, `Toutes les sources`. Mise à jour : `Tout`, `Films`, `Séries`, `Direct`, `Guide TV` ; heure de fin seulement si `finishedAt` existe ; à la fin, bouton « Actualiser » plutôt qu'un rechargement forcé si la page a défilé. Retour : catégories `bug`, `sync`, `feature`, `other`, journaux joints au choix, `source: 'iphone-remote'`. Alimentation : `Quitter TV2026`, `Mettre en veille`, `Éteindre`. `InstallHint` : astuce d'ajout à l'écran d'accueil, clé `tv2026_a2hs_dismissed` conservée.
- [ ] **Step 4: Vérifier** `test:phone`, typecheck, lint → PASS.
- [ ] **Step 5: Commit** `feat(telephone): menu, sources, mises à jour et alimentation`

### Task 12: Appairage, nom et icônes Zapp

**Files:**
- Create: `src/main/remoteServer/unpairedHtml.ts`
- Modify: `mobileAppHtml.ts` (retirer `renderUnpairedHtml`), `iconPng.ts`, `RemoteServer.ts` (manifeste), `test/main/remotePwa.test.ts`, `test/main/remoteTizen.test.ts`
- Test: `test/main/remotePwa.test.ts`

**Interfaces:**
- Produces: `renderUnpairedHtml(message?: string, cspNonce?: string): string` depuis `unpairedHtml.ts` (signature inchangée)

- [ ] **Step 1: Écrire les tests** : manifeste `name` et `short_name` à `Zapp`, `start_url` inchangé ; icônes PNG opaques de 180 et 512 px ; page d'appairage avec `id="pinForm"`, `/pair-pin`, `Zapp`, sans `#6366f1` ; le script en ligne reste valide (`vm.Script`).
- [ ] **Step 2: Lancer** → FAIL.
- [ ] **Step 3: Implémenter.** Icônes tirées de `docs/brand/zapp-logo.svg` sur fond `#ff7a59` plein (sans coins transparents). Page : palette Zapp, polices du système, texte « Scanne le QR code dans TV2026 (Réglages → Application) ou saisis le code à 6 chiffres affiché sur le PC. »
- [ ] **Step 4: Vérifier** `exec vitest run test/main/remote*.test.ts` → PASS ; page à 320 px dans le navigateur masqué.
- [ ] **Step 5: Commit** `feat(telephone): appairage et icônes Zapp`

### Task 13: Bascule

**Files:**
- Delete: `src/main/remoteServer/mobileAppHtml.ts`
- Modify: `RemoteServer.ts`, `test/main/{remotePwa,remoteTizen,remoteMediaStream,remoteHlsSession}.test.ts`, `test/e2e/smoke.mjs`, `README.md`, `ARCHITECTURE.md`

- [ ] **Step 1: Comparer avec `main`.** `git fetch origin && git log 08d7442..origin/main -- src/main/remoteServer/mobileAppHtml.ts`. Reprendre chaque changement trouvé dans la nouvelle page, avec son test, avant de continuer.
- [ ] **Step 2: Cocher l'inventaire** de la partie 6 de la conception : pour chaque ligne, noter le test ou le contrôle de `phone.mjs` qui la couvre dans `docs/superpowers/plans/2026-12-24-zapp-telephone-inventaire.md`. Une ligne sans preuve bloque la bascule.
- [ ] **Step 3: Écrire les tests** : `/` et `/?pair=<jeton>` servent la nouvelle page avec `PHONE_CSP` et renouvellent le cookie ; un cookie émis avant la bascule reste valable ; `/zapp` redirige vers `/` (302) ; bundle absent → 503 à `/`, appairage toujours possible. Remplacer dans les anciens tests les recherches de texte dans `mobileAppHtml` par ces contrôles.
- [ ] **Step 4: Lancer** → FAIL, puis basculer les routes et supprimer l'ancien fichier et `buildHtmlCsp` s'il ne sert plus qu'à l'appairage (sinon le garder pour elle).
- [ ] **Step 5: Smoke Electron** sous Xvfb : `/` contient `/phone-assets/`, le fichier JavaScript référencé répond 200 depuis l'app construite.
- [ ] **Step 6: Tout vérifier**, une suite après l'autre : `typecheck`, `lint`, `test`, `build`, `test:phone`, smoke. Noter les résultats tels quels.
- [ ] **Step 7: Commit** `feat(telephone): Zapp remplace l’ancienne page`
- [ ] **Step 8: Remettre à l'utilisateur** la liste à essayer sur son téléphone : appairage existant conservé, ajout à l'écran d'accueil, lecture intégrée, VLC, « Continuer ici », « Continuer sur la TV », verrouillage puis réveil du téléphone. Demander son accord avant de prévenir Charles, de pousser ou d'ouvrir une PR.
