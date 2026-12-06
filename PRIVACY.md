# Politique de confidentialité — TV2026

**TV2026** est un lecteur multimédia local et open source. **Aucune donnée personnelle ni télémétrie n’est collectée, vendue ou transmise à l’auteur ou à des tiers.**

---

## 1. Données stockées localement uniquement

Toutes vos données restent exclusivement sur vos propres appareils :

- **Sur PC (Windows / Linux)** :
  - Vos identifiants Xtream Codes ou URL M3U et votre éventuelle clé API TMDB sont chiffrés à l’aide du trousseau du système d’exploitation (`Electron safeStorage` : DPAPI sous Windows, GNOME Keyring / KWallet sous Linux).
  - Le catalogue, le guide TV (EPG), les favoris, l’historique de reprise et les préférences sont stockés dans une base SQLite locale dans votre dossier utilisateur.
  - Les journaux techniques locaux masquent automatiquement les mots de passe, jetons et URLs de flux.
- **Sur TV Samsung (Tizen)** :
  - Le jeton d’appairage LAN et, en mode autonome, vos accès Xtream sont stockés localement sur la TV (chiffrés en AES-256-GCM via WebCrypto). Vous pouvez les effacer à tout moment dans `⚙ Connexion`.
- **Sur téléphone (PWA / Safari)** :
  - Un cookie de session `HttpOnly; SameSite=Strict` propre à votre réseau local mémorise l’appairage avec votre PC.

## 2. Connexions réseau effectuées par l’application

TV2026 ne contacte **que** les services suivants :

1. **Votre propre fournisseur IPTV** (Xtream Codes ou playlist M3U/XMLTV) configuré par vos soins.
2. **Votre réseau local (LAN)** uniquement si vous activez volontairement l’option *Télécommande sur téléphone / TV Samsung* (désactivée par défaut).
3. **TMDB** (`api.themoviedb.org`) uniquement si vous choisissez de saisir votre propre clé API TMDB dans les Réglages.
4. **GitHub Releases** (`github.com`) pour vérifier la disponibilité des mises à jour de TV2026 (aucune donnée utilisateur n’est envoyée).

## 3. Contenu & responsabilité

TV2026 est un **lecteur multimédia vide** : il ne fournit, n’héberge ni ne recommande aucun flux, chaîne ou contenu audiovisuel.
