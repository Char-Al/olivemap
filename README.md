# 🫒 Olivemap

Carte interactive d'arbres avec leurs informations — 100 % statique, hébergée gratuitement sur **GitHub Pages**.

- Carte OpenStreetMap avec marqueurs cliquables (popup : propriétaire, rendement, espèce, hauteur, circonférence, année de plantation, état, notes, photo…)
- **2 couleurs de points** : vert = arbre d'un particulier, bleu = arbre public
- **Rendement 1→3** (●○○) affiché dans le popup, le survol et la légende — et le marqueur affiche **1, 2 ou 3 olives 🫒** selon le rendement, visible d'un coup d'œil sur la carte
- **Interface épurée** : header (menu ☰ dépliant sur mobile), **footer dépliant** « Jours · Légende » — la carte occupe tout l'écran, rien ne la recouvre en permanence
- **Légende toujours visible dans la barre du footer** (sans avoir à déplier) : un clic sur « Particulier » ou « Public » masque/affiche chaque type de point (les deux actifs par défaut) ; le bouton 🧺 « À ramasser » (header, menu ☰ sur mobile) isole les arbres pas encore ramassés
- **Pilule 📍 Logistique sur la carte** (haut droite) : affiche/masque les points logistiques en un clic, synchronisée avec la ligne « Logistique » de la légende
- **Barre de recherche d'adresse** (haut gauche de la carte) : autocomplétion [Photon](https://photon.komoot.io/) (données © OpenStreetMap), orientée sur le centre du projet — un clic sur un résultat fait voler la carte vers l'adresse avec un marqueur temporaire
- **Proposition d'un arbre par n'importe quel visiteur** (appui long 👉 sur la carte, ou bouton ➕ « Proposer ») : le point part dans la base Supabase et attend la validation d'un admin
- Bouton de géolocalisation
- Responsive, fonctionne sur mobile

## 🚀 Activer le site

Les 10 oliviers d'exemple sont placés à **Claret (34270)** autour du village.

## ☁️ Supabase — propositions ouvertes aux visiteurs

Un **appui long sur la carte** (ou un clic droit sur ordinateur) permet à n'importe qui de proposer un arbre **sans compte GitHub** : le point est enregistré dans une base Supabase avec le statut `attente`, puis affiché sur la carte dès que **tu le valides**.

**Mise en place (une fois, ~2 min) :**

1. Crée un projet gratuit sur [supabase.com](https://supabase.com)
2. Ouvre le **SQL Editor** du projet et exécute le script [`supabase.sql`](supabase.sql) (table + règles de sécurité RLS : lecture publique des arbres `valide`, insertion publique seulement en `attente`) — le script est idempotent : le ré-exécuter applique les mises à jour de schéma (p. ex. nouvelles colonnes `kids_friendly`, `acces_pieton`)
3. C'est tout — l'URL du projet et la clé *publishable* `sb_publishable_…` (publique par conception) sont déjà dans `index.html`

**🗺️ Zone de proposition — limite communale de Claret** : les propositions (_visiteurs_ comme _admins_) sont **limitées au territoire cadastral de la commune** — le contour est **affiché en permanence sur la carte**. Il est chargé depuis `limite-claret.geojson` (contour ADMIN EXPRESS via geo.api.gouv.fr, IGN — Licence Ouverte 2.0, arrondi à 6 décimales), avec repli automatique sur le cercle de 3 km si le fichier n'est pas disponible. Le contrôle est aussi côté base : la policy RLS d'insertion refuse toute coordonnée hors d'une bbox qui englobe la commune (`lat between 43.815 and 43.895`, `lng between 3.825 and 3.928` de `supabase.sql`) — ajuste-les si tu changes la commune (le vrai contrôle précis se fait côté front, la bbox n'est qu'un filet).

**🗓 Jours de cueillette** : les dates vivent sur des **jours de cueillette** créés par les admins (autant que nécessaire, table `jours`) — chaque arbre est rattaché (ou non) à un jour, la date ne se saisit jamais sur l'arbre. Les jours sont **numérotés automatiquement par ordre de date croissante** (les jours sans date en dernier) : ajouter, supprimer ou dater un jour re-numérote tout, et les arbres rattachés suivent.

**🙋 Participations** : dans la popup de tout arbre validé, n'importe qui peut s'inscrire (« 🙋 Je viens ») avec son pseudo et un nombre de personnes. Le total et la liste apparaissent dans la popup. Nécessite la section 8 de `supabase.sql`.

**📷 Photo réelle** : dans le formulaire (modes créer/modifier, donc admins), le bouton « 📷 Prendre / choisir une photo » ouvre l’appareil photo du téléphone, **redimensionne l’image à 1024 px** et l’envoie dans le bucket public Supabase Storage `photos` ; l’URL obtenue remplit automatiquement le champ photo (les visiteurs qui proposent un arbre collent une URL). Nécessite la section 9 de `supabase.sql` (bucket + politiques).

## 📲 Application installable + hors-ligne (PWA)

Olivemap est installable comme une vraie application :

- **Android/Chrome** : menu ⊝ → ⋮ → « Installer l'application » (ou la bannière 📲) ;
- **iOS/Safari** : Partager → « Sur l'écran d'accueil » ;
- **Desktop Chrome/Edge** : icône ⊕ dans la barre d'adresse.

Mode **hors-ligne** (service worker `sw.js`, cache `olivemap-v32`) :

- l'interface (HTML/CSS/JS, Leaflet) est préchargée ;
- la copie de sauvegarde `arbres/<id>.geojson` est mise en cache → combinée à la base de secours, la carte reste consultable sans réseau ;
- les **tuiles OSM déjà visitées** restent affichées (cache limité à 400) ;
- la base Supabase (participations, validations) exige du réseau : hors-ligne, le site bascule automatiquement sur la copie de sauvegarde.

**Après une mise à jour du site** : recharge la page (2 fois) pour récupérer la nouvelle version. Si besoin, incrémente `CACHE = 'olivemap-vN'` dans `sw.js` pour forcer le nettoyage des anciens caches.

**👑 Panneau admin (bouton 👑 du site)**

- Connexion par **identifiant (pseudo) + mot de passe** — pas d'email affiché. Le pseudo est mappé en interne vers le compte système Supabase `pseudo@olivemap.claret`. Le mot de passe n'est jamais stocké en clair (bcrypt + sel, côté Supabase).
- Voir les **demandes en attente**, **valider** ✅ ou **rejeter** 🗑️ en un clic
- Les demandes en attente apparaissent aussi **directement sur la carte** pour les admins connectés : point **en pointillés et translucide**, popup marquée « ⏳ En attente » avec boutons **Valider/Rejeter** directement dans le popup (invisibles pour les visiteurs, filtre RLS)
- **Édition complète depuis la popup** (admins) : bouton « ✏️ Modifier » (formulaire pré-rempli : tous les champs + jour de cueillette), « ⏳ Remettre en attente » et « 🗑 Supprimer » — protégé par la RLS côté base
- **Tableau récapitulatif de tous les arbres** en base (nom, propriétaire, rendement, espèce, jour, statut) avec actions rapides : valider/dévalider, supprimer
- **Gérer les administrateurs** : ajouter un pseudo (`＋`) ou en retirer — le premier admin doit néanmoins être inséré à la main : dans le SQL Editor, décommente la section 7 de `supabase.sql` avec ton pseudo (sous la forme du compte système) :

```sql
insert into public.admins (email) values ('ton-pseudo@olivemap.claret') on conflict (email) do nothing;
```

Crée ensuite le compte utilisateur correspondant **dans le tableau de bord Supabase** (il n'y a volontairement pas de bouton d'inscription sur le site) : *Authentication → Users → Add user*, avec comme email **`ton-pseudo@olivemap.claret`** (exactement, suffixe compris) et **le mot de passe de ton choix** — c'est celui que tu taperas sur le site. Supabase le stocke haché (bcrypt), jamais en clair. Puis sur le site : bouton 👑 → ton pseudo + mot de passe → **Se connecter** → tu es admin.

Pour ajouter **un autre admin** : crée d'abord son utilisateur dans *Authentication → Users → Add user* (email `pseudo@olivemap.claret` + mot de passe, à lui communiquer), puis ajoute simplement son pseudo dans la liste 👑 « Administrateurs ». Faute de la première étape, sa connexion sera refusée.

La sécurité est côté base (RLS) : un compte non-admin ne peut ni voir les demandes, ni valider, ni gérer la liste.

## 👉 Proposer un arbre / un point logistique depuis le site

**Tout le monde** : appui long à l'endroit voulu sur la carte (clic droit « contextmenu » sur ordinateur) → formulaire (nom, propriétaire, rendement 1–3, espèce, dimensions, état, photo, notes) → la proposition part dans la base Supabase avec le statut `attente` et **n'apparaît publiquement qu'après validation** par un admin. Les admins connectés la voient **immédiatement sur la carte** (point en pointillés), sans recharger la page.

Pour un **admin connecté**, l'appui long ouvre d'abord un choix :
- 🫒 **Arbre** → même formulaire de proposition (statut `attente`, validable depuis la popup) ;
- 📌 **Point logistique** → sélection du type (eau, bâches…) et création immédiate.

Les admins peuvent ensuite **valider, modifier ou supprimer** chaque proposition directement depuis la popup de l'arbre sur la carte. Aucun jeton GitHub, aucune clé secrète dans le navigateur : tout passe par Supabase (clé *publishable*, publique par conception).

## 🚀 Activer le site

1. Dans ce dépôt : **Settings → Pages**
2. **Source** : *Deploy from a branch*, branche `main`, dossier `/ (root)`
3. Attends ~1 minute : le site est en ligne sur
   `https://char-al.github.io/olivemap/`

## 💾 `arbres/<id>.geojson` : copie de sauvegarde

Les données vivent désormais **dans la base Supabase** ; le fichier du projet ([`arbres/claret.geojson`](arbres/claret.geojson)) est **uniquement une copie de secours** : si la base est injoignable (coupure réseau, quotas…), le site affiche automatiquement la carte depuis ce fichier (lecture seule) avec un avertissement.

Structure d'une entrée :

```json
{
  "type": "Feature",
  "properties": {
    "nom": "Mon arbre",
    "type": "particulier",
    "production": 2,
    "espece": "Olea europaea",
    "hauteur_m": 6,
    "circonference_cm": 90,
    "annee_plantation": 1990,
    "etat": "bon",
    "photo": "https://…/photo.jpg",
    "notes": "Remarques libres"
  },
  "geometry": { "type": "Point", "coordinates": [longitude, latitude] }
}
```

- `coordinates` : **[longitude, latitude]** (ordre GeoJSON, pas lat/lng !)
- `type` : `particulier` (point **vert**) ou `mairie` (point **bleu**, affiché « Public »)
- `production` : échelle de **1 à 3** affichée en ●●○, et le marqueur arbore **1, 2 ou 3 olives 🫒** en conséquence
- Tous les champs sauf `nom` sont optionnels ; ajoute tes propres clés, elles apparaîtront dans le popup
- `kids_friendly` : `true` si l'arbre est adapté aux enfants (affiché 👶 dans le popup)
- `acces_pieton` : `true` si l'accès est piéton uniquement (affiché 🚶 dans le popup)
- `jour` : numéro du jour de cueillette auquel l'arbre est rattaché (saisi par un admin) — affiché dans le popup avec la date du jour
- `pas_cueillette` : `true` si l'arbre est au repos cette année (exclu de la cueillette) — voir la section Jours de cueillette
- `etat` accepte : `bon`, `moyen`, `mauvais` (ou ton propre texte)
- Pour une photo : héberge-la (p. ex. dans un dossier `photos/` du dépôt) et mets son URL

## Cueillette collective en N jours (Jour 1, Jour 2, …)

Les **jours de cueillette** sont créés par les admins (autant que nécessaire, chacun avec sa date) ; chaque arbre est rattaché (ou non) à l'un d'eux :

- **Jour par arbre** : les admins choisissent dans la popup ✏️ Modifier → *Jour de cueillette* (liste des jours créés, ou *peu importe*). Le jour — et sa date — s'affiche dans le popup.
- **Filtres Jour (agenda)** : dans le **footer dépliant**, une ligne par jour **à venir** (libellé = date si renseignée, sinon « Jour n ») avec compteurs 🌳 / 👥 et matériel manquant ; un clic filtre la carte, un seul actif à la fois, aucun = tout afficher. Les jours **passés** sont regroupés sous une ligne « ▸ Passés (n) » dépliable (affichés alors en atténué). La liste est scrollable (max 40vh), donc un grand nombre de jours reste gérable. Sur mobile, le panneau des jours — comme le menu ☰ du header — se referme automatiquement quand on tape ailleurs dans l'app.
- **Annonce et jours** : les admins écrivent le rendez-vous / consignes, ajoutent des jours + leurs dates (➕ *Ajouter un jour*, 🗑 pour retirer) puis « 💾 Enregistrer » → bandeau visible par tous. Fermetable ; le message reste caché jusqu'à sa prochaine modification.
- **Matériel par arbre** : les cochent 🪜 Échelle / 🧺 Caisses / 🪮 Râteau / 🥅 Bâche ou filet nécessaires dans la fenêtre admin d'un arbre → affichés dans le popup.
- **J'apporte** : dans *Je viens*, le volontaire coche ce qu'il apporte (🪜 échelle, 🧺 caisses, 🪮 râteau, 🥅 bâche ou filet — plusieurs choix possibles) ; visible dans la liste des participants (suppression par les admins).
- **Partage** : bouton 🔗 Partager l'arbre dans le popup → lien direct `?arbre=<id>` qui ouvre la carte centrée sur l'arbre ; bouton 🧭 Itinéraire → navigation Google Maps.
- **Points logistiques** (table dédiée `pois`, indépendante des arbres) : **clic long** sur la carte à l'endroit voulu → 📌 « Point logistique » → choisis le type (eau 💧, WC 🚻, parking 🚗, accueil 🏠, pesée ⚖️) ; suppression par la liste ou le popup.
- **Suivi d'avancement** : dans le popup admin, ✔️ Ramassé / ↩️ À ramasser fait tourner les compteurs des lignes de jour du footer (4/7) ; les arbres faits ont un anneau vert.
- **Pas de cueillette cette année** : dans le popup admin, 🚫 « Pas cette année » met l'arbre au repos (malade, réserve ou accord privé) — anneau orange sur le marqueur, 🚫 dans le tooltip et le popup, colonne `pas_cueillette` en base. L'arbre est **exclu du filtre 🚮 À ramasser**, de la **feuille de cueillette imprimable** et du **compte de matériel manquant** des résumés de jour ; le bouton devient « ✅ Reprise de la cueillette » pour revenir en arrière.
- **Jour J** : quand la date d'un jour correspond à aujourd'hui, le filtre de ce jour s'active tout seul au chargement (📢 toast).
- **Feuille d'équipe imprimable** : un bouton 🖨️ par jour (libellé = date ou « Jour n ») dans le panneau admin → liste imprimable des arbres, matériel et volontaires, avec cases à cocher papier.

## 🗺️ Changer la zone par défaut

Dans `index.html`, ajuste :

```js
const DEFAULT_VIEW = { center: [latitude, longitude], zoom: 15 };
```

Si tu ne touches à rien d'autre, la carte se recadre automatiquement sur tes points au chargement.

## ❓ Aide dans l'app

Le bouton ❓ Aide de la barre du haut ouvre une FAQ intégrée (modal `#step-help`) qui répond aux questions courantes : c'est quoi Olivemap, comment s'inscrire à une cueillette, signification des couleurs et des anneaux, comment proposer un arbre, installation sur l'écran d'accueil, fonctionnement hors-ligne, données personnelles. Le contenu est dans l'index (aucune page externe), donc inclus dans le cache hors-ligne du service worker.

## 🏘️ Plusieurs projets (`?projet=`)

L'app supporte plusieurs **projets** — un village, une association, une entreprise... Chaque projet a sa propre base Supabase, son territoire (limite geojson + bbox de validation, optionnels) et ses fichiers geojson. Les projets sont déclarés dans le dossier [`projets/`](projets) (JSON, un fichier par projet) ; le projet actif est choisi via l'URL `?projet=<id>` (défaut : `claret`, mémorisé en localStorage). Les liens partagés (partage, QR, lien d'arbre) transportent le projet courant ; les textes (intro, FAQ, toasts, partage) sont dynamiques via `PROJET.nom`. Un bouton 🏘️ **Projet** dans le menu permet de basculer d'un projet à l'autre (liste dans la modal) ; il n'apparaît que si le dossier `projets/` contient au moins deux projets. Côté hors-ligne, le service worker ne précache plus des geojson en dur : la page lui envoie (`PRECACHE_PROJET`) les fichiers `fallback`/`limite` du projet actif.

### ☁️ Créer un nouveau projet (multi-instances)

Chaque projet = **une base Supabase dédiée** (approche « une instance par projet », le free tier suffit) + un fichier JSON dans le dossier `projets/`. Étapes (~10 min) :

**1. Base Supabase**

1. Sur [supabase.com](https://supabase.com), crée un **nouveau projet** (région proche des utilisateurs, p. ex. `eu-west-3`).
2. Ouvre son **SQL Editor** et exécute **tout** le script [`supabase.sql`](supabase.sql) — il est idempotent et crée tout : tables, RLS, fonctions, bucket photos.
3. Récupère les deux identifiants (projet sélectionné) : **⚙️ Project Settings → Data API** →
   - **Project URL** : `https://xxxxxxxx.supabase.co` (c'est le `supabaseUrl`),
   - **Publishable key** : `sb_publishable_…` (publique par conception, c'est le `publishableKey`).
4. **Admins** : comme pour Claret, crée le compte dans *Authentication → Users → Add user* (email `pseudo@ton-domaine` + mot de passe) puis insère-le dans la table :
   ```sql
   insert into public.admins (email) values ('ton-pseudo@ton-domaine') on conflict (email) do nothing;
   ```
5. **Territoire** : la policy RLS d'insertion contient une bbox Claret en dur (sections 5 et 12 de `supabase.sql`). Pour un autre territoire, ajuste les `lat between … / lng between …` ; pour un projet **sans restriction géographique**, supprime ces conditions de la policy (les propositions restent filtrées côté front).

**2. Fichiers geojson**

- `limite-<id>.geojson` (optionnel) : le contour affiché + zone de validation ; absents pour un projet sans limite géo (`limite: null`).
- `arbres/<id>.geojson` : la copie de sauvegarde hors-ligne (peut contenir une liste vide : `{"type":"FeatureCollection","features":[]}`).
- Dépose-les à la racine du dépôt (elles partent dans le déploiement Pages).

**3. Enregistrement dans le dossier `projets/`**

- [`projets/projets.json`](projets/projets.json) : l'**index** — le projet par défaut (`defaut`) et la liste des projets avec leur nom affiché. Ajoute simplement une ligne.
- `projets/<id>.json` : la **config complète** du projet (mêmes clés que les fichiers existants) :

```json
{
  "id": "mon-projet",
  "nom": "Projet démo",
  "supabaseUrl": "https://xxxxxxxx.supabase.co",
  "publishableKey": "sb_publishable_…",
  "center": [43.8619, 3.9047],
  "zoom": 16,
  "zoneFallback": { "lat": 43.8619, "lng": 3.9047, "km": 3 },
  "limite": "limite-demo.geojson",
  "fallback": "arbres/mon-projet.geojson",
  "adminDomain": "@olivemap.demo"
}
```

(`"zoneFallback": null` et `"limite": null` pour un projet **sans restriction géographique**.)

Dès que l'index `projets/projets.json` contient au moins deux projets, le bouton 🏘️ **Projet** apparaît dans le menu et permet de basculer (la page se recharge avec `?projet=<id>`).

## 🛠️ Stack

HTML (`index.html`) / CSS (`styles.css`) / JS (`app.js`) vanilla + [Leaflet](https://leafletjs.com/) et [Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster) (CDN) + tuiles OpenStreetMap. Aucun build, aucune dépendance à installer, aucune clé API.

## 📜 Licence

Copyright (c) 2026 Char-Al (https://github.com/Char-Al)

**Required Notice: Copyright (c) 2026 Char-Al (https://github.com/Char-Al)**

Ce projet est sous licence [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) — texte complet dans [LICENSE](LICENSE).

- ✅ usage personnel, associatif, éducatif, environnemental et non commercial
- ✅ copie, modification et redistribution pour ces usages, en conservant la mention ci-dessus
- ❌ toute utilisation commerciale (vente, service payant, usage lucratif…)

Détail des licences des composants : [CREDITS.md](CREDITS.md).

La licence couvre le code et les données du dépôt. Les tuiles © contributeurs [OpenStreetMap](https://www.openstreetmap.org/copyright) et le contour communal [IGN ADMIN EXPRESS](https://geoservices.ign.fr/) restent soumis à leurs licences respectives.

