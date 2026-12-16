#!/usr/bin/env python3
"""Genere le script SQL d'import -> table Supabase `arbres` (projet OliveDu93).

Usage (depuis la racine du depot) :
  python3 donnees/gen_import_sql.py arbres/OliveDu93.geojson > donnees/import_oli93.sql

Le fichier donnees/import_oli93.sql du depot est deja genere a partir de
arbres/OliveDu93.geojson : relancer le script ne sert que si le geojson change.

Le script est idempotent : les ids sont des uuid5 deterministes
("lat,lng|nom"), et l'INSERT se termine par `on conflict (id) do nothing`.
"""
import json, sys, uuid

NS = uuid.UUID('6ba7b810-9dad-11d1-80b4-00c04fd430c8')  # uuid NAMESPACE_DNS


def esc(s):
    return s.replace("'", "''")


def main():
    src = sys.argv[1]
    data = json.load(open(src, encoding='utf-8'))
    rows = []
    for f in data.get('features', []):
        p = f.get('properties') or {}
        lng, lat = f['geometry']['coordinates']
        lng, lat = round(float(lng), 6), round(float(lat), 6)
        uid = str(uuid.uuid5(NS, f"{lat:.6f},{lng:.6f}|{p['nom']}"))
        notes = (p.get('notes') or '').strip() or None
        rows.append((uid, p['nom'], notes, lng, lat))
    n_total = len(rows)
    n_uniques = len(set(r[0] for r in rows))
    out = []
    out.append("-- Import des oliviers du 93 (uMap) -> table public.arbres")
    out.append(f"-- {n_total} lignes, {n_uniques} arbres uniques (les doublons exacts de la carte uMap partagent le meme id et sont ignores par on conflict).")
    out.append("-- Statut 'valide', type 'particulier'. Idempotent : relancer ne duplique rien.")
    out.append("-- Prerequis : le script supabase.sql doit avoir ete execute sur ce projet.")
    out.append("insert into public.arbres (id, nom, type, notes, statut, lng, lat)")
    out.append("values")
    vals = []
    for uid, nom, notes, lng, lat in rows:
        n = "'" + esc(notes) + "'" if notes is not None else 'null'
        vals.append(f"('{uid}', '{esc(nom)}', 'particulier', {n}, 'valide', {lng}, {lat})")
    out.append(",\n".join(vals))
    out.append("on conflict (id) do nothing;")
    sys.stdout.write("\n".join(out) + "\n")


main()
