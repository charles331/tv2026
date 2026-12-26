# Bascule de Zapp téléphone — inventaire

Ce que faisait l'ancienne page (`mobileAppHtml.ts`, supprimée), relue fonction par
fonction, et où chaque chose se trouve maintenant. Demandé par la partie 6 de la
[conception](../specs/2026-12-24-zapp-telephone-design.md) : une ligne sans preuve
bloque la bascule.

Lire les preuves : `nav`, `launch`… = `test/phone/<nom>.test.ts` ; « nom » =
essai de `test/e2e/phone.mjs` (navigateur masqué, PC inventé) ; `serveur/<nom>` =
`test/main/<nom>.test.ts`. Aucune ne remplace un vrai téléphone : voir la fin.

## La liste de la conception

| Fonction | Place dans Zapp | Preuve |
|---|---|---|
| Appairage par QR | `/pair` (inchangé), puis `/` | serveur/remoteServer « enforces QR pairing » ; serveur/phoneBundle « garde les téléphones appairés avant la bascule » |
| Appairage par code | `unpairedHtml.ts` | serveur/remotePwa « saisie du code… » et « pairs via 6-digit PIN » |
| Ajout à l'écran d'accueil | manifeste, `index.html`, `InstallHint` | serveur/remotePwa « serves opaque PNG icons… », « dans les deux têtes de page » ; `menu` « astuce d'écran d'accueil » ; « écran d'accueil, iOS / Android », « écran d'accueil, déjà installée » |
| Reprise au premier plan | `lib/events.ts`, `useResource` | `events` « se reconnecte au réveil… » ; `resource` ; « relue après une lecture » |
| SSE surveillé (10 s / 40 s) | `lib/events.ts` | `events` « se reconnecte seul après 40 s de silence », « remplace un flux fermé… » ; « PC injoignable » |
| Sources : principale, secondaires, mélange | `SourcesSheet` | « menu, sources », « films, catégories de deux sources », « deux films n° 7 » ; `browse` « oublie la catégorie dès que la source change » |
| Rubriques | `Sections`, `App` | « cadre » (4 tailles), « navigation » |
| Tris et filtres | `Catalogue`, `Live`, `Mine` | `browse` « envoie les filtres comme l'ancienne page », `mine` « filtre… », « trie… » ; « films, filtres et catégorie », « direct », « retour à Mes titres » |
| Recherche paginée | `lib/search.ts` | `search` « ajoute la page suivante sans doublon… » ; « recherche, pages suivantes » |
| Portée de la recherche | idem | `search` « portée », « élargit à tout » ; « recherche, résultats d'un autre type » |
| Recherches récentes | idem, même clé | `search` « relit et complète les recherches de l'ancienne page » ; « recherche, fiche puis TV » |
| Guide TV | `Guide` | « guide », « guide vide », « guide mis à jour », « recherche, puis guide, puis recherche » |
| Films | `Catalogue`, `MovieDetail` | « films… », « fiche d'un film » |
| Séries | `SeriesDetail`, `lib/series.ts` | `series` « choix de la saison et de l'épisode » ; « fiche d'une série » |
| Fichiers de la bibliothèque et du NAS | `Mine`, `LibraryMovie`, `LibrarySeries` | `mine` ; « lancer depuis Mes titres », « retour à Mes titres », « bibliothèque sans NAS » |
| Lancement TV / PC / téléphone / VLC | `lib/launch.ts`, `TargetSheet` | `launch` ; « choix de l'écran », « lancer sur une TV éteinte », « VLC depuis le lecteur », « feuille VLC » |
| Reprise, depuis le début, épisode suivant | `lib/launch.ts`, `PlayBar` | `launch` « envoie source et épisode suivant à la TV », « depuis le début… » ; « deux films n° 7 », « lecture sur le téléphone » |
| Pistes audio, sous-titres | `MoreSheet`, `PhonePlayer` | « télécommande, lecture sur la TV », « lecture sur le téléphone » (« la piste change, au même endroit ») |
| Sync son, Anti-décalage | `MoreSheet` | `remote` « propose Sync son sur la TV… » ; « télécommande, lecture sur la TV » |
| Volume du PC | `RemoteVolume` | « télécommande, le PC » ; `remote` « les envois d'un curseur » |
| Pavé avec répétition (360 / 130 ms) | `Pad`, `useNavKeys` | `remote` « pavé : la répétition » ; « télécommande, le pavé », « …, le toucher » |
| Recherche envoyée à l'écran | `RemoteKeyboard` | « télécommande, clavier » |
| Favoris | `lib/actions.ts` | `actions` ; « fiche d'un film », « direct », « favori refusé », « favori indisponible » |
| Téléchargement : film, épisode, saison (> 3 : confirmation) | `MovieDetail`, `SeriesDetail` | `actions` « téléchargements » ; « téléchargement d'un film », « fiche d'une série » |
| Mise à jour des catalogues | `RefreshSheet` | `menu` ; « menu, mise à jour », « … en route », « menu, actualiser » |
| Retour utilisateur | `FeedbackSheet` | `menu` ; « menu, retour », « … sans relai », « … en échec » |
| Quitter, veille, extinction | `PowerSheet` | `menu` « alimentation » ; « menu, alimentation », « menu, PC sans veille » |
| Connexion IPTV occupée | message du PC, tel quel | serveur/remoteMediaStream « blocks 409 », serveur/remoteHlsSession, serveur/remoteTizen ; `api` « reprend le message du serveur » ; « commande refusée » |

## L'ancienne page, morceau par morceau

**Au démarrage**

| Avant | Maintenant | Preuve |
|---|---|---|
| `?pair=` retiré de l'adresse | `lib/nav.ts` | « jeton d'appairage dans l'adresse » |
| `tv2026_target`, `tv2026_target_ts` (4 h) | mêmes clés, mêmes règles | `target` « garde les préférences de l'ancienne page », « écrit les mêmes clés » |
| `tv2026_recent_q` (6 au plus) | même clé | `search` « recherches récentes » |
| `tv2026_a2hs_dismissed` | même clé | `menu` « astuce d'écran d'accueil » |
| 401 : recharger la page | idem, une seule fois (clé de session `tv2026_reload_401`) | `api` « recharge la page une seule fois sur 401 », « ne recharge pas en boucle » |
| TV qui s'allume : on y passe, sauf choix récent | idem | `target` « passe sur la TV quand elle s'allume… » |
| « Lancement… » pendant 12 s | idem | `launch` « disparaît après 12 s » |
| Balises d'application web (plein écran, titre, barre) | `src/phone/index.html` | serveur/remotePwa « dans les deux têtes de page » — **manquaient, ajoutées** |

**Routes appelées.** `/api/state`, `/events` (`player`, `tizen`, `refresh`, `ping`),
`library`, `resume`, `favorites`, `browse`, `search`, `guide/search`, `movie`, `series`,
`play`, `media-link`, `hls/start`, `hls/stop`, `progress`, `player`, `nav`, `tv-search`,
`favorite`, `download`, `refresh`, `feedback`, `power` : la nouvelle page les appelle
toutes, le serveur les garde toutes. Un onglet resté sur l'ancienne page continue donc de
marcher jusqu'à son rechargement.

**Listes et cartes**

| Avant | Maintenant | Preuve |
|---|---|---|
| Langue et note sur l'affiche | au bas de l'affiche | « films, langue et note sur l'affiche » — **manquaient, ajoutées** |
| Nom de la source sur une chaîne | après le nom de la chaîne | « deux sources, la même chaîne » — **manquait, ajouté** |
| Nom de la source sur une affiche | badge de l'affiche ; « Sur le PC » passe avant, la fiche dit alors la source | « direct et recherche » (captures), `MovieDetail` |
| « ✓ » sur une saison toute vue | coche dans la pastille, « vue » au lecteur d'écran | « fiche d'une série » — **manquait, ajouté** |
| Tiroir « ⋯ » d'une ligne : TV, PC, iPhone, VLC | « … » sur une chaîne ou un épisode, « Autre écran » sur une fiche, l'appui lui-même sur un fichier ; tous ouvrent `TargetSheet`, avec « VLC sur ce téléphone » | « VLC sans passer par le lecteur » (4 tailles : aucune conversion, écran retenu inchangé), « VLC refusé », « choix de l'écran » — **VLC manquait, ajouté** |
| Reprise d'un épisode : cet épisode exactement, suggéré ou en cours | la fiche de la série, ouverte sur lui (`episodeId`, `proposeEpisode`) ; sinon le choix habituel | `series` « l'épisode demandé par une reprise » ; « reprise, l'épisode suggéré », « reprise, l'épisode en cours » — **manquait, ajouté** |
| « Biblio · N ép. » sur l'affiche d'une série | « Sur le PC » et « N ép. » | « affiches, épisodes sur le PC » (4 tailles) — **manquait, ajouté** |
| « Biblio » ou « NAS » sur un fichier trouvé | le titre « Bibliothèque » au-dessus des fichiers. « NAS » ne s'affichait jamais : l'ancienne page testait la provenance `extra`, qui n'existe pas dans `LibrarySource` | « recherche… » ; la fiche d'un film dit « Sur le NAS » |
| Nombre de programmes du guide | sous les résultats | « guide » — **manquait, ajouté** |
| Défilement continu, retour en haut | `WindowedGrid`, `BackToTop` | « films, chargement continu », « films, page en échec » |
| Catégories : recherche, nombre | `CategorySheet` | « films, filtres et catégorie » |

**Télécommande et lecteur**

| Avant | Maintenant | Preuve |
|---|---|---|
| Lecture, −10 / +30 s, position, arrêt en deux temps | `Remote` | « télécommande, la position », « télécommande, arrêter » |
| Précédent, suivant, plein écran du PC | `MoreSheet` | « télécommande, le PC » |
| Choix PC / TV quand les deux lisent | bouton de bascule | « télécommande, PC et TV » |
| « Basculer sur cet iPhone » | « Continuer ici » | « télécommande, continuer ici » ; `launch` « continuer sur le téléphone » |
| Lecteur : départ bloqué, −15 / +30 s, curseur, piste, plein écran, suivant, fin, échec | `PhonePlayer` | « lecture sur le téléphone », « départ bloqué », « lecture en échec » |
| Position enregistrée toutes les 15 s, dès 5 s, et à la fermeture | `lib/phonePlayer.ts` | `phonePlayer` « enregistre la position toutes les 15 s… », « quand la page se ferme… » |
| Interruption par un autre écran | idem | `launch` « un autre écran prend la connexion » |
| VLC : iOS, Android, copie, adresse brute, suivant | `VlcSheet` | `vlc` ; « VLC depuis le lecteur », « feuille VLC rechargée » |
| Ligne de lecture en bas, temps écoulé | `Dock` | « lecture en cours », « lecture en cours, le temps » ; `screens` « dit où en est la lecture… » — **le temps manquait, ajouté** |
| Contrôles natifs de la vidéo : AirPlay, image dans l'image | boutons du lecteur, seulement si le navigateur en est capable | `videoModes` ; « lecteur, AirPlay, image dans l'image et volume » (4 tailles), « lecteur d'un iPhone » — **manquaient, ajoutés** |
| Contrôles natifs de la vidéo : son coupé, volume | idem, là où la page règle le volume ; un iPhone garde ses touches | idem — **manquaient, ajoutés** |

## Laissé de côté exprès

| Avant | Pourquoi | Décision |
|---|---|---|
| Toucher le logo pour se reconnecter | reconnexion seule, et « Réessayer » sur le bandeau | contrôleur, Task 11 |
| Numéro de chaîne dans les favorites | l'API des favoris ne le donne pas | contrôleur, Task 9 |
| « Tout voir » de « Pour toi » (maquette, pas l'ancienne page) | pas de page à ouvrir | contrôleur, Task 7 |
| Année et catégorie sous l'affiche | la fiche donne l'année, le filtre la catégorie | choix du constructeur, noté au rapport de la Task 8 ; la conception ne demande que « la même grille que Mes titres » |
| Catégorie sous une chaîne | la ligne montre le programme en cours | conception (4), Direct : « programme en cours […] sans information, seulement le nom de la chaîne » |
| Barre de progression de la ligne du bas | la maquette n'en a pas ; la télécommande la montre | maquette « Accueil » |
| Volume, précédent et suivant pour la TV | l'ancienne ne les avait pas non plus | conception (2), non-objectifs : « le protocole TV n'a pas cette action », pour le volume |
| Onglets du bas, rubrique « Reprendre » | cinq rubriques en haut, « En cours » dans Mes titres | conception (4) : « cinq rubriques toujours visibles », « pas de barre d'onglets » |
| Nombre de résultats sur chaque portée de recherche | totaux par type dans « Tout », « N résultats ailleurs » sinon | choix du constructeur, Task 9 ; la conception demande « résultats par type » et d'élargir à tout |
| Bouton « mettre à jour le guide » quand une recherche ne trouve rien | reste quand le guide est vide ; sinon par le menu | plan, Task 9, étape 4 : « si aucun programme n'est chargé » |
| Motif technique quand le relais des retours échoue | rien d'interne n'est affiché ; la feuille dit que l'envoi a échoué et propose GitHub | choix du constructeur, noté au rapport de la Task 11 |
| Reprise d'un épisode sans série ni fichier | elle ne pouvait qu'échouer | contrôleur, Task 10 |

## Ce que seul un vrai appareil prouve

Appairage et icône d'écran d'accueil, lecture HLS dans Safari, plein écran, ouverture de
VLC, appui long et vibration du pavé, clavier, lecteur d'écran, passage TV ↔ téléphone,
veille et extinction du PC.
