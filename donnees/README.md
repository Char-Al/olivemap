# Import des données OliveDu93 dans Supabase

Ce dossier contient le jeu de données de la carte uMap « Oliviers du 93 »
(1039 points → **1035 arbres uniques**, les doublons exacts de la carte
partagent le même id et sont ignorés automatiquement) et le script SQL pour
l'importer dans la table `arbres` du projet Supabase OliveDu93.

## Contenu

- **`import_oli93.sql`** — le script à exécuter (1039 lignes `INSERT`,
  terminées par `on conflict (id) do nothing` : relancer ne duplique rien).
- **`gen_import_sql.py`** — le générateur : il recrée le SQL depuis
  `arbres/OliveDu93.geojson` (le fallback hors-ligne de l'app), pour que la
  base et les données embarquées restent cohérentes.

## Prérequis

1. Le script **`supabase.sql`** (racine du dépôt) doit avoir été exécuté sur
   le projet Supabase OliveDu93 (Dashboard → SQL Editor) — c'est lui qui crée
   la table `arbres` et les policies RLS.
2. Avoir `psql` installé :
   - macOS : `brew install libpq` (puis `brew link --force libpq`)
   - Windows : installeur PostgreSQL (EDB) ou `winget install PostgreSQL.PostgreSQL`
   - Linux : `sudo apt install postgresql-client`

## Import avec psql

1. Récupérer la chaîne de connexion : **Dashboard Supabase → Project Settings
   (⚙️) → Database → Connection string → URI** (forme *Session pooler* ou
   *Direct connection*). Remplacer `[YOUR-PASSWORD]` par le mot de passe de la
   base (celui choisi à la création du projet ; en cas de perte :
   **Reset database password** sur la même page).

2. Exécuter :

   ```bash
   psql "postgresql://postgres.<ref>:MOT-DE-PASSE@aws-0-eu-west-3.pooler.supabase.com:5432/postgres" \
     -f donnees/import_oli93.sql
   ```

3. Vérifier :

   ```bash
   psql "..." -c "select count(*) from arbres;"
   ```

   → **1035** attendu.

## Import depuis un téléphone (sans ordi, sans psql)

Si tu n'as pas de terminal sous la main, le dossier **`morceaux/`** contient le
même import découpé en **13 petits fichiers autonomes** (~12 Ko chacun —
c'est la taille d'un gros INSERT d'un coup qui faisait échouer le copier-coller
dans le SQL Editor).

Sur le téléphone :

1. Ouvre le dossier `donnees/morceaux/` sur github.com.
2. Pour chaque fichier **dans l'ordre** (`morceau-01.sql` → `morceau-13.sql`) :
   - ouvre le fichier, bouton **Raw** (ou icône copier en haut à droite),
   - sélectionne tout / copie,
   - colle dans **Dashboard Supabase → SQL Editor → New query**, puis **Run**.
3. Chaque morceau se termine par `on conflict (id) do nothing` : si un morceau
   échoue ou est relancé, rien ne se duplique.

Vérification finale : SQL Editor → `select count(*) from arbres;` → **1035**.

## Notes

- **Idempotent** : le script peut être relancé sans créer de doublons
  (les ids sont des uuid5 déterministes de `lat,lng|nom`).
- 4 points géocodés hors Île-de-France par Nominatim (Gard ×2, Tunisie,
  Normandie) sont inclus et marqués « ⚠️ Position à vérifier » dans les notes.
- Le contenu des notes provient des descriptions uMap, complétées par
  l'adresse géocodée (« 📍 … ») quand elle n'est pas déjà dans le nom.
- Les métadonnées de géocodage Nominatim (osm_*, district, postcode…) ne sont
  volontairement **pas** importées dans la table.
