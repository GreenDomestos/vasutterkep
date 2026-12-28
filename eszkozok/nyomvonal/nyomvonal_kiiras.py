#!/usr/bin/env python3
"""A nyomvonal_kereso.py eredményéből a térképnek való, tömör fájl (nyomvonalak.js) készítése.

Csak az kerül bele valódi nyomvonalként, ami átment az ellenőrzésen; a gyanús szakasz légvonal marad.
Használat:  python3 nyomvonal_kiiras.py KERESO.json KIMENET.js [vonalszám,vonalszám…]
"""
import json, math, sys
from shapely.geometry import LineString

TURES = 4 / 111200      # ennyivel (kb. 4 m) térhet el az egyszerűsített vonal az eredetitől

def kodol(pontok):
    """Google „encoded polyline”, 5 tizedes (kb. 1 m)."""
    ki = []; e = [0, 0]
    for p in pontok:
        for i in (0, 1):
            v = round(p[i] * 1e5); d = v - e[i]; e[i] = v; d = ~(d << 1) if d < 0 else d << 1
            while d >= 32: ki.append(chr((32 | (d & 31)) + 63)); d >>= 5
            ki.append(chr(d + 63))
    return ''.join(ki)

def egyszerusit(q):
    c = math.cos(math.radians(47.2))
    return [(y, x / c) for x, y in LineString([(b * c, a) for a, b in q]).simplify(TURES).coords]

sorok = json.load(open(sys.argv[1], encoding='utf-8'))
csak = set(sys.argv[3].split(',')) if len(sys.argv) > 3 else None
ki = {}; ellent = []
for r in sorok:
    if csak and r['vonal'] not in csak: continue
    if r['elteres'] == 'nalunk_bezart_osm_elo' and not r['jelzes']: ellent.append(f"{r['vonal']}|{r['a']}|{r['b']}")
    if r['jegy'] == 'legvonal' or r['jelzes']:
        ki[f"{r['vonal']}|{r['a']}|{r['b']}"] = [r['jelzes'][0] if r['jelzes'] else '']   # marad a légvonal
    else:
        ki[f"{r['vonal']}|{r['a']}|{r['b']}"] = [[v, kodol(egyszerusit(q))] for v, q in r['darabok']]
with open(sys.argv[2], 'w', encoding='utf-8') as f:
    f.write('/* Valódi nyomvonalak. © OpenStreetMap közreműködők, licenc: ODbL 1.0 (https://www.openstreetmap.org/copyright).\n'
            '   Gép írja: eszkozok/nyomvonal/. E = mai pálya, F = felhagyott pálya, üres = becsült egyenes; pontok nélkül: marad a légvonal. */\n')
    f.write('window.VTT_NYOMVONALAK = ' + json.dumps(ki, ensure_ascii=False, separators=(',', ':')) + ';\n')
    f.write('/* Nálunk bezárt, az OpenStreetMap szerint ma is élő pálya: lehet, hogy a mai vonalat követi a régi helyett. */\n')
    f.write('window.VTT_NYOMVONAL_ELLENTMONDAS = ' + json.dumps(ellent, ensure_ascii=False, separators=(',', ':')) + ';\n')
