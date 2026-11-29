# Télécommande sur téléphone (serveur réseau local) — conception

Date : 2026-11-28 · Statut : validé par l'utilisateur (maquette interactive testée sur données réelles)

## 1. Intention

L'utilisateur veut piloter TV2026 depuis son téléphone (ou tout appareil sur le même réseau Wi-Fi domestique) **sans acheter de télécommande matérielle**, et pouvoir **fouiller confortablement dans tout son catalogue** depuis l'écran du téléphone avant de lancer la lecture sur la TV.

Réussite = on active le serveur dans *Réglages*, on scanne le QR code avec son téléphone, et depuis le canapé on peut :
- parcourir et rechercher dans **tout le catalogue** (Ma Bibliothèque locale, Films, Séries + épisodes, Direct, Reprendre, Favoris) et lancer/reprendre une lecture sur la TV ;
- piloter l'interface TV2026 au pavé directionnel (`↑ ↓ ← →`, OK, Retour, Accueil, envoi de recherche texte) ;
- contrôler la lecture en cours en temps réel (Play/Pause, −10 s / +30 s, barre de progression, volume, pistes audio/sous-titres, zapping/épisode suivant, Arrêter) ;
- quitter TV2026, mettre le PC en veille ou éteindre le PC avec confirmation explicite.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Serveur HTTP local **désactivé par défaut** (opt-in dans *Réglages → Application*), démarrable/arrêtable à chaud, port configurable (`8765` par défaut).
- **Authentification obligatoire par QR code** : jeton cryptographique échangé contre un cookie `HttpOnly; SameSite=Strict`, révocation en un clic (« Régénérer le QR code »).
- **Web-app mobile-first** servie directement par TV2026 (zéro application à installer, thème sombre identique à TV2026), à 3 onglets : **Catalogue**, **Télécommande**, **Lecteur** (+ mini-barre persistante et tiroir **Alimentation du PC**).
- Navigation des 6 sections en **grille 3 × 2 sans scroll horizontal caché** : `Bibliothèque | Films | Séries` puis `Direct | Reprendre | Favoris`.
- Synchronisation temps réel lecteur → téléphone via **SSE** (*Server-Sent Events*, `node:http` natif, zéro dépendance serveur).
- Synchronisation téléphone → TV lors du lancement d'un média (barre de lecture, voisins épisode/chaîne, mode TV, reprise).

**Non-objectifs**
- Accès depuis l'extérieur du réseau local (pas de tunnel, pas de cloud, pas d'UPnP).
- Lecture vidéo sur l'écran du téléphone (le téléphone pilote la TV ; `mpv` lit sur le PC).
- Suppression de fichiers en Bibliothèque depuis le téléphone (reste exclusive à l'écran TV avec double confirmation).
- Accès aux réglages, identifiants Xtream ou clé TMDB depuis le téléphone.

**Anti-objectifs (échec même si « ça marche »)**
- Un appareil non appairé qui peut envoyer une commande ou lire le catalogue sans avoir scanné le QR code.
- Une fuite d'identifiant ou d'URL fournisseur dans l'API mobile ou dans les journaux.
- Une extinction accidentelle du PC sans confirmation explicite.
- Un onglet ou une section cachée hors écran sur smartphone (le test sur maquette a montré que le scroll horizontal sans barre masque « Séries » et « Direct » → interdit).
- Une lecture lancée depuis le téléphone qui contourne `ConnectionLock` ou désynchronise la barre de lecture de TV2026.

## 3. Contraintes & cas réels vérifiés

- **Pile** : Node `node:http` + `crypto` + `os` côté `src/main/remoteServer/`, zéro nouvelle dépendance runtime. QR code généré hors-ligne en SVG (ISO 18004, mode Byte, EC M).
- **Limite 1 connexion fournisseur** : un film/épisode déjà présent dans la Bibliothèque locale ou `downloadsRepo` est toujours joué **hors-ligne** (`kind: 'local'`) sans prendre `ConnectionLock`. Un flux streaming passe par le chemin standard (priorité lecture → pause auto des téléchargements).
- **Cas réels vérifiés sur le compte IPTV (`.env`)** :
  - Catégories avec préfixes et symboles (`|FR| ✪ FILMS_2024`, `|FR| ✪ ULTRA ᵁᴴᴰ`, `|FR| ✪ TNT HD`) → nettoyage `displayName()` + sélecteur déroulant compact.
  - Titres longs, variantes (`VOST`, `MULTI`) et noms d'épisodes verbeux → troncature maîtrisée sur 2 lignes en grille + détail complet dans la fiche.
  - Notes à `0` → badge étoile masqué.
  - Chaînes Direct multi-qualité (`TF1 ᵁᴴᴰ`, `TF1 HD`, `TF1 HD +4`, `TF1 ˢᴰ`) → liste horizontale dédiée avec fallback monogramme.

## 4. Conception technique

### 4.1 Authentification & sécurité LAN
- Jeton stocké dans `userData/remote-token.json` (mode `0600`), généré par `crypto.randomBytes(24).toString('base64url')` ; jamais dans SQLite `settings`, jamais dans les logs.
- `GET /pair?t=<token>` compare en temps constant (`crypto.timingSafeEqual`), pose un cookie `tv2026_remote=<session>; HttpOnly; SameSite=Strict; Path=/` dérivé par HMAC-SHA256 du jeton courant, et redirige (`302`) vers `/`.
- Régénérer le jeton invalide immédiatement tous les cookies existants et ferme les flux SSE ouverts.
- Toutes les routes `/api/*` et `/events` exigent un cookie valide (`401` sinon). `GET /` sans cookie valide renvoie une page sobre invitant à scanner le QR code dans *TV2026 → Réglages*.
- Aucun chemin disque accepté par l'API : la lecture se fait uniquement par `libraryId` / `streamId` / `seriesId` + `episodeId` / `channelId`, résolus côté `main` avec `resolveLibraryFile`.
- Les URLs d'affiches renvoyées au téléphone sont filtrées (HTTP/HTTPS uniquement, rejet de toute URL contenant les identifiants Xtream).

### 4.2 Endpoints HTTP (surface fermée)
- `GET /` — web-app mobile (ou écran « Scanner le QR code » si non appairé).
- `GET /pair?t=...` — appairage QR → cookie + redirect `/`.
- `GET /events` — flux SSE (`player` : état + position/durée/volume/audio/recording ; `ping` keepalive).
- `GET /api/state` — état initial (`player`, `platform`, `powerCapabilities`, `counts`).
- `GET /api/library` — Bibliothèque locale (films, séries groupées, enregistrements, autres fichiers) + progressions.
- `GET /api/resume` — liste *Reprendre* (`progressRepo.listProgress()`).
- `GET /api/favorites` — favoris (`movie`, `series`, `live`).
- `GET /api/browse?kind=movie|series|live&categoryId=&page=&pageSize=&sortBy=&sortDir=` — catégories + page de contenus avec les mêmes critères de tri que TV2026 (`addedAt:desc`, `name:asc`, `rating:desc`, `year:desc` ; `lastModified:desc` pour les séries ; `number:asc` pour le direct).
- `GET /api/search?q=...` — recherche globale tolérante (FTS SQLite : films, séries, chaînes).
- `GET /api/series?id=...` — fiche série + saisons/épisodes (cache SQLite ou `seriesService.getSeriesInfo` à la demande).
- `POST /api/refresh` — rafraîchit les catalogues fournisseur séquentiellement (`all` | `movie` | `series` | `live`), pousse l'avancement via SSE (`event: refresh`) et synchronise la TV (`REMOTE_WEB_CATALOG_REFRESHED`).
- `POST /api/play` — lance un média par ID (`library`, `movie`, `episode`, `live`) ; résout le fichier local si dispo + position de reprise, puis émet `EventChannels.REMOTE_WEB_PLAY` vers le renderer pour synchroniser la barre de lecture et les voisins (`next`/`previous`).
- `POST /api/player` — actions fermées sur `PlayerController` (`pause`, `resume`, `toggle`, `stop`, `seek`, `seekDelta`, `volume`, `mute`, `fullscreen`, `cycleAudio`, `cycleSubtitle`, `next`, `previous`).
- `POST /api/nav` — navigation (`up`, `down`, `left`, `right`, `ok`, `back`, `home`) → vers `mpv` si une lecture TV est active, sinon événement IPC `REMOTE_WEB_NAV` vers `RemoteRuntime`.
- `POST /api/tv-search` — envoie une requête texte à la recherche globale sur l'écran TV (`REMOTE_WEB_SEARCH`).
- `POST /api/favorite` — ajoute ou retire un favori (`movie`, `series`, `live`).
- `POST /api/download` — ajoute un film ou un épisode à la file `DownloadManager`.
- `POST /api/power` — `quit` | `sleep` | `shutdown` (confirmé côté client en 2 temps, `confirm: true` exigé dans le payload ; `sleep`/`shutdown` uniquement sous Windows via `power.ts`).

### 4.3 Réglages & détection réseau
- `AppSettings` : `remoteServerEnabled: boolean` (défaut `false`), `remoteServerPort: number` (défaut `8765`, borné `1024..65535`).
- Filtrage `os.networkInterfaces()` : privilégie une IPv4 LAN privée (`192.168.x.x`, `10.x.x.x`, `172.16-31.x.x`) sur interface physique (en écartant Docker/WSL/VirtualBox/Hyper-V/VPN quand une interface LAN existe), et propose `localhost` dans les adresses secondaires (pratique pour tester sous WSL2).
- Carte **Télécommande sur téléphone** dans *Réglages → Application* : interrupteur marche/arrêt, état & nombre de téléphones connectés, URL locale + port configurable, QR code SVG, bouton « Régénérer le QR code », note pare-feu Windows.

## 5. Qualité & vérification

- **Tests unitaires Vitest** :
  - `test/main/qrSvg.test.ts` — conformité du générateur QR ISO 18004 (tailles, motifs de repère, versions, SVG valide, caractères spéciaux).
  - `test/main/remoteAuth.test.ts` — génération/rotation jeton, comparaison temps constant, cookies signés, rejet après rotation.
  - `test/main/remoteNetwork.test.ts` — tri/filtrage des interfaces réseau privées vs virtuelles.
  - `test/main/remoteServer.test.ts` — tests HTTP complets sur port éphémère (`0`) : 401 sans cookie, flow `/pair`, SSE, nav, player, power (`confirm: true` requis), sanitize images, recherche & lecture par ID.
- **Test E2E** (`test/e2e/smoke.mjs`) : activation dans Réglages, récupération du statut, appairage HTTP + appel API réel sur l'instance Electron packagée/buildée.
- **Validation complète** : `pnpm run typecheck`, `pnpm run lint`, `pnpm test`, `pnpm run build`, `pnpm run test:e2e`.

## 6. Évolutions livrées suite aux tests terrain

- **Mise à jour des catalogues depuis le téléphone** (`POST /api/refresh`, bouton ↻ en haut de la web-app) : rafraîchissement séquentiel (`Tout`, `Films`, `Séries` ou `Direct`) avec retour d'état temps réel par SSE et rafraîchissement automatique de l'écran TV.
- **Sélecteur de tri identique à TV2026** sur Films, Séries et Direct (défauts alignés sur `CatalogScreen`, `SeriesScreen` et `LiveScreen`).
