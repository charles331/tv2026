# Installer TV2026 sur une TV Samsung (Tizen 5.5 — ex. Samsung 7 Series 50" / TU7000)

Ce guide explique comment installer le client dédié **TV2026** directement sur votre téléviseur Samsung **Tizen 5.5** (modèles 2020 **TU7000 / TU7100**, firmware `T-KTSU2DEUC`, ou tout téléviseur Samsung Tizen 5.0+) pour lire vos films téléchargés, vos séries et vos chaînes en direct directement avec la télécommande Samsung.

---

## Avant de commencer : est-ce que mon PC devra rester allumé ?

**Non, plus obligatoirement !** L’application Samsung **TV2026** fonctionne désormais en **mode hybride** :

| Mode | Quand il s’active | Ce qui fonctionne |
|---|---|---|
| **🖥 Mode PC (recommandé)** | Automatique dès que le PC est allumé (TV2026 réduit dans la barre des tâches, écran PC éteint possible) | **Tout** : Bibliothèque locale (films téléchargés sur le PC), catalogue IPTV, synchro Reprendre/Favoris avec PC & iPhone, conversion audio **DTS / TrueHD → Dolby 5.1 / AAC** sur le PC (~2 % CPU), verrou 1 connexion. |
| **⚡ Mode Autonome (PC éteint)** | Automatique si le PC est éteint (ou seul sans jamais configurer de PC), après saisie unique de vos accès Xtream dans `⚙ Connexion` | **Films, Séries et Direct IPTV** en direct depuis votre fournisseur, recherche, Favoris & Reprendre locaux sur la TV. *(Limites PC éteint : pas d’accès aux fichiers du disque dur PC, pistes audio uniquement DTS/TrueHD non décodées par Samsung 2020.)* |

Vous pouvez basculer ou **Reconnecter au PC** en 1 clic depuis le menu latéral de la TV dès que vous rallumez le PC.

---

## Prérequis (à faire 1 seule fois)

### 1. Fixer l’adresse IP du PC sur votre box internet
Pour que la TV retrouve toujours le PC sans ressaisir l’adresse :
1. Ouvrez l’interface d’administration de votre box (Proximus / Livebox / Freebox / Bbox).
2. Allez dans **Réseau local → DHCP statique / Baux statiques**.
3. Associez l’adresse MAC de votre PC Windows à son IP actuelle (par exemple **`192.168.1.54`**).

### 2. Configurer TV2026 sur le PC
Dans **TV2026 → Réglages → Application → Télécommande sur téléphone** :
1. Activez **Serveur de télécommande** (port par défaut **`8765`**).
2. Activez **Réduire dans la barre des tâches à la fermeture**.
3. Activez **Empêcher la mise en veille du PC** (recommandé pour que le PC reste joignable depuis le salon ou depuis l’iPhone).
4. Notez l’**adresse IP** du PC et le **code PIN à 6 chiffres** affichés sur cette page.

### 3. Autoriser le port 8765 dans le pare-feu Windows (réseau Privé)
Si ce n’est pas déjà fait, ouvrez **PowerShell en administrateur** sur Windows et exécutez :

```powershell
New-NetFirewallRule -DisplayName "TV2026 Serveur Local" -Direction Inbound -Protocol TCP -LocalPort 8765 -Profile Private -Action Allow
```

*(Assurez-vous que votre connexion Wi-Fi/Ethernet Windows est bien définie en profil **Privé** et non Public.)*

---

## Étape 1 : Activer le Mode Développeur sur la TV Samsung (2 minutes)

1. Allumez la TV Samsung et assurez-vous qu’elle est sur le **même réseau local** que le PC.
2. Appuyez sur la touche **Home** de la télécommande Samsung puis ouvrez **Apps**.
3. Sur l’écran **Apps**, tapez la séquence **`1 2 3 4 5`** sur la télécommande :
   - Sur une télécommande Samsung Smart Remote sans pavé numérique : appuyez sur la touche **`123`** pour afficher les chiffres à l’écran, puis cliquez **`1` `2` `3` `4` `5`**.
4. Une fenêtre **Developer mode** s’ouvre :
   - Passez **Developer mode** sur **ON**.
   - Dans **Host PC IP**, saisissez l’IP de votre PC Windows (ex. **`192.168.1.54`**).
   - Validez avec **OK**.
5. **Redémarrez complètement la TV** (obligatoire !) :
   - Maintenez la touche **Power** de la télécommande enfoncée pendant ~5 secondes jusqu’à l’apparition du logo **Samsung** (ou débranchez la TV 10 secondes puis rebranchez).
6. Notez l’**adresse IP de la TV** : `Paramètres TV → Général → Réseau → État du réseau → Paramètres IP` (ex. `192.168.1.42`).

---

## Étape 2 : Installer l’app TV2026 sur la TV (1 seule fois, ~10 minutes)

Samsung impose que toute application installée sur un téléviseur soit signée avec un **certificat développeur Samsung gratuit** lié à l’identifiant matériel (DUID) de votre TV.

### Méthode recommandée sur Windows : Tizen Studio

1. **Installer Tizen Studio** :
   - Téléchargez **Tizen Studio with IDE installer** (gratuit) depuis [developer.tizen.org](https://developer.tizen.org/development/tizen-studio/download).
   - À la fin de l’installation, **Package Manager** s’ouvre automatiquement :
     - Dans l’onglet **Main SDK**, installez **Tizen SDK tools** (déjà coché).
     - Dans l’onglet **Extension SDK**, installez **TV Extensions** (version 5.5 ou supérieure) et **Samsung Certificate Extension**.

2. **Connecter Tizen Studio à votre TV Samsung** :
   - Ouvrez **Tizen Studio → Tools → Device Manager**.
   - Cliquez sur l’icône **Remote Device Manager** (en haut à droite) → **+** :
     - Name : `Samsung-Salon`
     - IP : l’adresse IP de votre TV (ex. `192.168.1.42`)
     - Port : `26101`
   - Activez le bouton **ON** à côté de `Samsung-Salon`. La TV apparaît dans Device Manager.

3. **Créer votre certificat Samsung (valable 1 an)** :
   - Ouvrez **Tizen Studio → Tools → Certificate Manager**.
   - Cliquez sur **+** → choisissez **Samsung** (très important : *pas* « Tizen »).
   - Type d’appareil : **TV**.
   - Nom du profil : par exemple `TV2026Cert`.
   - Créez un nouveau **Author Certificate** (connectez-vous avec votre compte Samsung gratuit).
   - Créez un nouveau **Distributor Certificate** : le **DUID** de votre TV connectée est rempli automatiquement ! Validez **Finish**.

4. **Importer et installer le dossier `tizen-app/`** :
   - Dans Tizen Studio : **File → Import → Tizen → Tizen Project → Root directory** → sélectionnez le dossier `tizen-app` de ce dépôt.
   - Faites un clic droit sur le projet **TV2026** → **Run As → Tizen Web Application**.
   - Tizen Studio signe automatiquement l’app avec `TV2026Cert` et l’installe sur la TV en 5 secondes ! L’app **TV2026** se lance immédiatement à l’écran.

### Méthode alternative en ligne de commande (Linux / WSL2 / Git Bash)

Si `tizen` et `sdb` sont déjà dans votre `PATH` et votre profil Samsung déjà créé :

```bash
# Génère le paquet brut tizen-app/dist/TV2026.wgt (vérifie la compatibilité Tizen 5.5 ES2017)
npm run tizen:package

# Connecte la TV, signe et installe en une commande
./scripts/tizen-deploy.sh 192.168.1.42 TV2026Cert
```

---

## Étape 3 : Connecter la TV (PC et/ou Mode Autonome PC éteint)

1. Sur la TV Samsung, ouvrez l’application **TV2026** (dans **Apps**, puis vous pouvez l’épingler à l’écran d’accueil).
2. **Onglet « 🖥 Serveur PC TV2026 (recommandé) »** :
   - Saisissez l’**adresse IP du PC** (ex. `192.168.1.54`), laissez le port **`8765`**, puis entrez le **code PIN à 6 chiffres** affiché dans **TV2026 → Réglages → Application → Télécommande sur téléphone**.
   - Cliquez **Connecter au PC**.
3. **Onglet « ⚡ Mode Autonome (PC éteint) »** *(optionnel mais recommandé pour regarder PC éteint)* :
   - Ouvrez **⚙ Connexion → Mode Autonome (PC éteint)**.
   - Saisissez l’**adresse serveur Xtream**, votre **identifiant** et votre **mot de passe** *(astuce : avec l’app gratuite Samsung SmartThings sur votre iPhone, le clavier du téléphone s’ouvre automatiquement pour coller l’URL en 2 secondes !)*
   - Cliquez **Tester & Activer le mode autonome**.
4. **Au quotidien** : à chaque lancement, la TV vérifie en 2 secondes si le PC est allumé. Si oui → mode PC complet ; sinon → bascule automatique en mode autonome IPTV !

---

## Étape 4 : Télécommande Samsung & modes de lecture

### Raccourcis de la télécommande pendant un film
| Touche Samsung | Action |
|---|---|
| **OK / Play / Pause** | Pause / Reprendre + afficher la barre d’infos |
| **Flèche Gauche / Droite** | Naviguer sur les boutons du lecteur (`-10s`, `+30s`, `-1m`, `+1m`, Audio, Sous-titres, Épisode suivant) |
| **Retour arrière (`<<`) / Avance (`>>`)** | Reculer / Avancer de 30 secondes |
| **Touche Rouge** | Changer de piste audio (VF / VO) |
| **Touche Verte** | Activer / Changer / Désactiver les sous-titres internes |
| **Retour / Stop** | Quitter le lecteur (la position est sauvegardée sur le PC !) |

### Direct Play vs Audio DTS automatique
- **Direct Play 4K HDR** : 0 % CPU sur le PC pour tous les fichiers H.264 / HEVC + AC3 / E-AC3 / AAC.
- **Conversion DTS automatique** : détectée par le PC qui convertit uniquement l’audio en Dolby Digital 5.1 (AC3) ou AAC tout en gardant la vidéo 4K intacte (~2 % CPU).
- **Mises à jour automatiques (OTA)** : une fois le `.wgt` installé sur votre TV, chaque fois que vous mettez à jour TV2026 sur le PC, la TV télécharge et applique **automatiquement** la nouvelle interface TV au lancement (avec cache local pour le mode PC éteint et retour automatique à la version embarquée en cas d’erreur). *(Seul le certificat développeur Samsung est à renouveler une fois par an dans Tizen Studio.)*

---

## Dépannage

| Symptôme | Solution |
|---|---|
| **« PC injoignable » sur la TV** | Vérifiez que le PC est allumé (pas en veille), que l’icône TV2026 est active dans la barre des tâches Windows, et que la règle pare-feu TCP 8765 est active sur le profil **Privé**. |
| **Le Mode Développeur ne s’ouvre pas avec `1 2 3 4 5`** | Assurez-vous d’être bien dans l’écran **Apps** (et non sur l’écran d’accueil), puis tapez `1 2 3 4 5` assez rapidement. |
| **`sdb connect` échoue** | Vérifiez que **Host PC IP** dans le Mode Développeur de la TV correspond bien à l’IP du PC qui lance `sdb`, et que la TV a bien subi un redémarrage complet (maintien Power 5 s). |
| **L’app ne s’ouvre plus au bout d’un an** | Les certificats développeur Samsung expirent au bout d’1 an. Ouvrez **Certificate Manager** dans Tizen Studio, renouvelez le certificat, puis refaites **Run As → Tizen Web Application** (2 minutes, aucun réglage perdu sur le PC). |
| **L’app disparaît après une mise à jour Samsung** | Certaines grosses mises à jour firmware Tizen nettoient les apps développeur : relancez simplement **Run As → Tizen Web Application** (ou `./scripts/tizen-deploy.sh`). |
