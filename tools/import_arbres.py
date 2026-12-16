#!/usr/bin/env python3
"""Importe un geojson de points dans la table Supabase `arbres`.

Usage :
  export SUPABASE_URL="https://xxxx.supabase.co"
  export SUPABASE_SERVICE_ROLE="sb_secret_..."   # cle secrete (Project Settings > API) — JAMAIS dans le code ni le depot

  python3 tools/import_arbres.py arbres/OliveDu93.geojson                # simulation (rien n'est envoye)
  python3 tools/import_arbres.py arbres/OliveDu93.geojson --go          # insertion reelle
  python3 tools/import_arbres.py arbres/OliveDu93.geojson --go --upsert # met a jour les arbres deja presents (memes ids)
  option : --statut attente (par defaut : valide) --lot 200

Sans --go, aucune requete n'est envoyee (les variables d'environnement ne sont pas requises).
La cle service_role contourne la RLS : a n'utiliser que sur ta machine, jamais dans le navigateur ni dans un commit.
"""
import argparse
import json
import os
import sys
import urllib.request

COLS = ["id", "nom", "type", "production", "espece", "hauteur_m", "circonference_cm",
        "annee_plantation", "etat", "photo", "notes", "kids_friendly", "acces_pieton",
        "statut", "jour", "ramasse", "pas_cueillette", "besoin_echelle",
        "besoin_caisses", "besoin_rateau", "besoin_bache"]

ap = argparse.ArgumentParser(description="Import geojson -> table Supabase arbres")
ap.add_argument("fichier", help="fichier .geojson (FeatureCollection de points)")
ap.add_argument("--go", action="store_true", help="envoie reellement (sinon simulation)")
ap.add_argument("--upsert", action="store_true", help="met a jour les lignes existantes (memes ids)")
ap.add_argument("--statut", default="valide", choices=["valide", "attente"],
                help="statut des arbres importes (defaut : valide)")
ap.add_argument("--lot", type=int, default=200, help="taille des lots (defaut : 200)")
args = ap.parse_args()

URL = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE") or ""
if args.go and (not URL or not KEY):
    sys.exit("Erreur : definis SUPABASE_URL et SUPABASE_SERVICE_ROLE pour --go.")

data = json.load(open(args.fichier, encoding="utf-8"))
rows = []
for f in data.get("features", []):
    p = f.get("properties") or {}
    r = {}
    for k in COLS:
        if p.get(k) not in (None, "", False):
            r[k] = p[k]
    r.setdefault("statut", args.statut)
    lng, lat = f["geometry"]["coordinates"]
    r["lng"], r["lat"] = float(lng), float(lat)
    rows.append(r)

mode = "IMPORT REEL" if args.go else "SIMULATION (aucun envoi)"
print(f"{len(rows)} arbres a importer dans {URL or '(URL ?)'} — {mode}, statut={args.statut}, upsert={args.upsert}")
if not args.go:
    for r in rows[:2]:
        print("  exemple :", json.dumps(r, ensure_ascii=False)[:200])
    print("Relance avec --go pour importer.")

ok = 0
for i in range(0, len(rows), args.lot):
    batch = rows[i:i + args.lot]
    if not args.go:
        continue
    req = urllib.request.Request(
        f"{URL}/rest/v1/arbres",
        data=json.dumps(batch).encode("utf-8"),
        headers={
            "apikey": KEY,
            "Authorization": f"Bearer {KEY}",
            "Content-Type": "application/json",
            "Prefer": ("resolution=merge-duplicates," if args.upsert else "") + "return=minimal",
        },
        method="POST",
    )
    with urllib.request.urlopen(req) as resp:
        print(f"  lot {i // args.lot + 1} : {len(batch)} lignes -> HTTP {resp.status}")
        ok += len(batch)
print("Import termine." if args.go else "Simulation OK.")
