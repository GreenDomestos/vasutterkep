#!/usr/bin/env python3
"""A felszedett (razed, dismantled …) pályák letöltése az OpenStreetMapből. Ezeket az Overture-kiadás kihagyja, az OpenRailwayMap viszont mutatja.

Csempénként kérdez az Overpass-kiszolgálótól; ami már megvan, azt nem tölti le újra, így megszakadás után folytatható.
Használat:   python3 osm_felszedett_letoltese.py CELMAPPA [KISZOLGALO]
Licenc: ODbL, © OpenStreetMap közreműködők.
"""
import json, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

cel = sys.argv[1]; url = sys.argv[2] if len(sys.argv) > 2 else 'https://overpass.kumi.systems/api/interpreter'
mappa = os.path.join(cel, 'felszedett'); os.makedirs(mappa, exist_ok=True)
CS = 1.6; X, Y = (15.8, 26.8), (45.0, 49.4)      # csempeméret fokban, terület
fajtak = 'razed|dismantled|demolished|removed|historic'

def le(t):
    x, y = t[:2]; m = t[2] if len(t) > 2 else CS; f = os.path.join(mappa, f'{x:.1f}_{y:.1f}.json' if m == CS else f'{x:.2f}_{y:.2f}_{m:.2f}.json')
    if os.path.exists(f): return 0
    b = f'({y:.2f},{x:.2f},{y + m:.2f},{x + m:.2f})'
    k = f'[out:json][timeout:60];(way["railway"~"^({fajtak})$"]{b};' + ''.join(f'way["{e}:railway"]{b};' for e in fajtak.split('|') + ['abandoned', 'disused']) + ');out tags geom;'
    for i in range(3):
        r = subprocess.run(['curl', '-s', '-m', '70', '-A', 'railway-map-check/1.0', '--data-urlencode', 'data=' + k, url], capture_output=True)
        try: d = json.loads(r.stdout)
        except ValueError: d = None
        if d and 'elements' in d and 'remark' not in d:
            json.dump(d['elements'], open(f, 'w')); print(f'{x:.2f} {y:.2f}: {len(d["elements"])}', flush=True); return 0
        time.sleep(8 * (i + 1))
    if m > .5:      # túl nagy falat: negyedekben
        h = sum(le((x + i * m / 2, y + j * m / 2, m / 2)) for i in (0, 1) for j in (0, 1))
        if not h: json.dump([], open(f, 'w'))
        return h
    print(f'{x:.2f} {y:.2f}: nem sikerült', flush=True); return 1

cs = [(X[0] + i * CS, Y[0] + j * CS) for i in range(int((X[1] - X[0]) / CS) + 1) for j in range(int((Y[1] - Y[0]) / CS) + 1)]
cs.sort(key=lambda t: abs(t[0] + CS / 2 - 19.3) + 2 * abs(t[1] + CS / 2 - 47.2))      # Magyarország először
with ThreadPoolExecutor(2) as p: print('hiányzik:', sum(p.map(le, cs)))
