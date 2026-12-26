# Zapp sur téléphone — conception

Date : 2026-12-24 · Statut : validé par l’utilisateur (maquettes et document)
Maquettes : [`assets/2026-12-24-zapp-telephone-maquettes.html`](assets/2026-12-24-zapp-telephone-maquettes.html) (dix écrans fixes, titres inventés)

## 1. Intention

Refaire la page web que le PC sert au téléphone pour qu'elle devienne **Zapp sur téléphone** : même style que Zapp sur PC et TV, écrans pensés pour une main, et un design **partagé** avec l'app PC au lieu d'une copie.

Demande de l'utilisateur : « Page web servie par le PC, c'est ce que je veux pouvoir utiliser et réutiliser avec le design Zapp ».

Aujourd'hui, `src/main/remoteServer/mobileAppHtml.ts` (4 659 lignes) contient tout le HTML, le CSS et le JavaScript dans une chaîne de texte, avec sa propre palette indigo et le nom « TV2026 ».

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Les dix écrans des maquettes, avec les couleurs, polices et logo Zapp.
- Un thème unique : modifier une couleur dans `tailwind.config.cjs` change le PC et le téléphone.
- Aucune fonction perdue par rapport à la page actuelle (inventaire en 6).
- iPhone (Safari et écran d'accueil) et Android (Chrome).

**Non-objectifs**
- L'app Android native (`android/`), les apps TV, l'app PC (sauf extraction de composants partagés, sans changement visible).
- L'accès hors du réseau local, l'usage sans PC, le mode hors connexion.
- Renommer l'app PC (issue #122). Seule la page téléphone prend le nom Zapp.
- Régler le volume de la TV : le protocole TV n'a pas cette action.
- Gérer plusieurs TV : le serveur n'en connaît qu'une, sans nom. L'interface dit donc « TV », ni « Samsung » ni « LG ».

**Anti-objectifs (échec même si « ça marche »)**
- Un téléphone déjà appairé qui doit l'être à nouveau après la mise à jour.
- Un identifiant ou une URL fournisseur visible dans la page, l'API ou les journaux.
- Une rubrique cachée hors de l'écran (déjà interdit par la conception du 28/11).
- Une extinction du PC sans confirmation.
- Deux pages à maintenir durablement.

## 3. Approches

| | Principe | Compromis |
|---|---|---|
| A | Repeindre la page actuelle | Rapide et peu risqué, mais le design reste une copie et le fichier unique demeure |
| **B (choisie)** | Petite app React dans le même projet, qui partage le thème, les polices et des composants du PC | Plus longue, chaque fonction est à reprendre ; seule option qui partage vraiment le design |
| C | Garder le code, le découper en fichiers simples comme l'app TV | Conserve le code qui marche, mais pas de composants communs |

L'utilisateur a choisi **B**. Pour les écrans, il a choisi l'organisation **« Tout sous le pouce »** contre « Accueil d'abord » et « Télécommande d'abord », puis validé les dix écrans.

## 4. Les écrans

**Cadre commun**
- En haut : logo Zapp, bouton de l'écran de lecture (`TV`, `PC` ou `Téléphone`), menu `⋯`. Dessous : cinq rubriques toujours visibles, **Accueil, Films, Séries, Direct, Mes titres**.
- En bas : lecture en cours (si une lecture existe), champ de recherche, bouton rond de la télécommande.
- Pas de barre d'onglets.

**Accueil** — « Reprendre » (dernier titre commencé), « Pour toi » avec la raison de chaque suggestion (le texte fourni par `recoRepo`, sur deux lignes au plus ; ceux des maquettes sont inventés), « En direct ». Sans titre commencé, le bloc « Reprendre » disparaît.

**Films, Séries** — grille d'affiches (3 colonnes sur téléphone, davantage en paysage et sur tablette), catégorie avec recherche, langue et sous-titres, tri, chargement continu. *Non maquetté : mêmes chips et même grille que « Mes titres ».*

**Direct** — `Favorites`, `Toutes`, `Guide TV`. Programme en cours et sa progression sur chaque chaîne visible. Sans information, seulement le nom de la chaîne. « Guide TV » reste une recherche de programmes avec ses raccourcis (« Ce soir », chaînes), pas une grille horaire.

**Mes titres** — `En cours`, `Favoris`, `Bibliothèque` (avec les filtres Tous / Téléchargés / NAS et les tris actuels).

**Recherche** — champ au-dessus du clavier, résultats par type. La portée suit la rubrique ouverte, et on peut l'élargir à tout. Recherches récentes quand le champ est vide.

**Fiche film** — un grand bouton qui nomme l'écran (« Regarder sur la TV », « Reprendre à 38:05 sur le PC »), puis `Autre écran` et `Favori`. `Télécharger` s'ajoute si le film n'est pas déjà sur le PC, `Depuis le début` si le film est commencé.

**Fiche série** — s'ouvre sur la saison et l'épisode à reprendre (même règle qu'aujourd'hui). Épisodes vus, commencés, à voir ; téléchargement par épisode et par saison ; favori.

**Choix de l'écran** — TV, PC, Ce téléphone, avec l'état de chacun. Un écran éteint reste visible et explique quoi faire.

**Télécommande** — titre et progression, lecture, −10 s / +30 s, pavé directionnel, Retour, Accueil, Clavier, Plus, Continuer ici, Arrêter.
- Pour le PC : volume et muet en plus. Pour la TV : pas de volume.
- `Plus` contient audio, sous-titres et, selon l'écran, Sync son, Anti-décalage, précédent/suivant, plein écran.
- Si le PC et la TV lisent en même temps, le bouton de l'écran bascule de l'un à l'autre.
- Le pavé marche même sans lecture en cours ; les commandes de lecture disparaissent alors.

**Lecture sur le téléphone** — lecteur intégré quand le navigateur sait lire le HLS, sinon VLC. Piste audio, épisode suivant, plein écran, VLC. « Continuer sur la TV » enregistre la position, arrête la lecture locale, puis lance sur la TV.

**Menu** — Sources, Mettre à jour le catalogue (tout ou par type, avec l'avancement), Signaler un problème, Éteindre ou mettre en veille le PC (en deux temps ; quitter l'app aussi). L'heure de la dernière mise à jour ne s'affiche que si le serveur la connaît.

**États** — chargement, liste vide, erreur avec « Réessayer », PC injoignable (bandeau et reconnexion automatique), TV hors ligne.

**Page d'appairage** — même fonctionnement (QR code ou code à 6 chiffres), avec le style Zapp.

## 5. Construction

**Emplacement.** Code dans `src/phone/`, construit par une configuration Vite dédiée vers `out/phone/` et ajouté à `build`. `out/**` est déjà embarqué par `electron-builder.yml`. Une construction séparée évite de servir le code de l'app PC sur le réseau.

**Partage du design.**
- `tailwind.config.cjs`, polices et composants sans dépendance Electron ni navigation à la télécommande : `Badge`, `ProgressBar`, `Spinner`, `Poster`, `icons`, `cn`.
- Les composants liés à `FocusButton` ou à l'IPC ne sont pas importés tels quels. On extrait la partie visuelle quand elle sert aux deux, sinon on écrit une version tactile dans `src/phone/`.
- Les types des réponses passent dans `src/shared/`, utilisés par le serveur et la page.

**Service par le PC.**
- `GET /` renvoie le HTML construit ; `GET /phone-assets/<fichier>` sert les fichiers, à partir d'une liste établie au démarrage (jamais un chemin libre), avec un nom haché et un cache long.
- Les fichiers statiques ne contiennent aucune donnée : ils sont publics, comme les icônes. Toutes les routes `/api/*` et `/events` gardent leur contrôle.
- CSP au moins aussi stricte : `script-src 'self'`, sans script ni style en ligne ajouté par la nouvelle page ; `font-src 'self'`.
- La page d'appairage reste rendue par le serveur, sans dépendre des fichiers construits.

**Ce qui ne change pas.** Cookies, jetons, `/pair`, `/pair-pin`, `start_url` du manifeste, routes existantes, codes de statut et champs déjà renvoyés. Ajouter un champ ou reformuler un message d'erreur est permis. Les préférences `tv2026_target` et `tv2026_recent_q` du téléphone sont conservées. Le manifeste prend le nom « Zapp » et les icônes Zapp.

**Ajouts au serveur (deux routes en lecture).**
- `GET /api/for-you?source=&kind=` : s'appuie sur `recoRepo.forYou`, avec les images filtrées comme ailleurs. Pas de « Pas intéressé » dans cette version.
- `GET /api/live/now` : programme en cours pour les chaînes visibles, demandées par paires source + id (un id n'est unique que dans sa source), à partir de `getShortEpg`. Nombre de chaînes borné, appels limités en parallèle, réponse gardée jusqu'à la fin du programme. Un échec renvoie « pas d'information », jamais une erreur bloquante. Aucun flux vidéo n'est ouvert, donc le verrou de connexion n'est pas concerné.

**Corrections au serveur.**
- `GET /api/resume` ne renvoie pas `sourceId` et cherche l'épisode suivant sans source. Un titre commencé sur une source secondaire peut donc s'ouvrir sur le mauvais titre. On ajoute `sourceId`, on corrige cette recherche et on teste avec deux sources.
- Les messages d'erreur montrés au téléphone disent « la TV » et « Zapp » pour l'app TV, au lieu de « TV Samsung » et « TV2026 ». L'app PC garde son nom TV2026.

**Navigation.** Le geste retour ferme d'abord la feuille ouverte, puis revient à la page précédente, à la même hauteur de défilement.

**Accessibilité.** Cibles d'au moins 44 px, contraste AA, libellés sur les boutons en icône, zoom autorisé, animations réduites si le téléphone le demande.

## 6. Bascule sans perte

1. La nouvelle page est servie à `/zapp` pendant la construction ; `/` garde l'ancienne.
2. On coche l'inventaire ci-dessous, puis `/` passe à la nouvelle et l'ancienne est supprimée **dans la même PR**.

Inventaire à reprendre : appairage QR et code ; ajout à l'écran d'accueil ; reprise au retour au premier plan ; SSE avec surveillance ; sources (principale, secondaires, mélange) ; toutes les rubriques, tris et filtres ; recherche paginée, portée, récentes, guide ; films, séries, fichiers de la bibliothèque et du NAS ; lancement TV / PC / téléphone / VLC ; reprise, depuis le début, épisode suivant ; pistes audio, sous-titres, Sync son, Anti-décalage ; volume PC ; pavé avec répétition ; recherche envoyée à l'écran ; favoris ; téléchargements par film, épisode et saison (confirmation au-delà de trois) ; mise à jour des catalogues ; retour utilisateur ; quitter, veille, extinction ; messages de conflit quand la connexion IPTV est occupée.

## 7. Vérification

- Tests serveur : `/`, `/zapp`, fichiers statiques (type, cache, chemin inconnu ou `..` refusé), CSP, `401` sans cookie, les deux nouvelles routes, cookies et `start_url` inchangés.
- Tests unitaires de la logique de la page (écran cible, reprise, épisode suivant, portée de recherche).
- Navigateur masqué en 320, 390 et 430 px et en paysage : aucun débordement, parcours recherche → fiche → lancement → télécommande avec un faux catalogue.
- Vérification à la main par l'utilisateur sur son téléphone : appairage, lecture intégrée, VLC, passage TV ↔ téléphone. Un navigateur de bureau ne prouve pas ces points.
- `typecheck`, `lint`, `test`, `build` verts.

## 8. Laissé au constructeur

État et navigation dans la page (sans nouvelle dépendance d'exécution, sauf raison écrite), découpage des fichiers, rechargement à chaud en développement, détails des états vides, paramètres de cache et de limite du programme en cours.

## 9. Coordination

`mobileAppHtml.ts` a encore changé dans la PR #114 (21/12). Prévenir Charles avant la PR, et comparer ce fichier avec `main` juste avant la bascule. Rien n'est poussé ni fusionné sans l'accord de l'utilisateur.
