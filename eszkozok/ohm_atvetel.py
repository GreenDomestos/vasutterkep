#!/usr/bin/env python3
"""OpenHistoricalMap (CC0) Magyarország-határrelációiból korszakonkénti körvonalak (adatok/hatarok.js).
Használat: python3 ohm_atvetel.py <ohm_relaciok.json> <kimenet.js>
A bemenet az OHM Overpass-ból jön:  relation(id:...);out geom;   (https://overpass-api.openhistoricalmap.org/api/interpreter)
A Horvát–Szlavón Királyság relációi (2746845, 2746844, 2692704) is kellenek a bemenetbe.
Szükséges: pip install shapely"""
import json, sys
from shapely.geometry import LineString, box
from shapely.ops import linemerge, unary_union, polygonize

KLIP = box(13.0, 43.4, 27.6, 50.8)
TOL = 0.005
def poly(e):
    ways = [LineString([(p['lon'], p['lat']) for p in m['geometry']]) for m in e['members'] if m['type'] == 'way' and m.get('geometry') and m.get('role') in ('outer', '')]
    g = unary_union(list(polygonize(unary_union(ways))))
    return g
def gyurak(g):
    g = g.intersection(KLIP).simplify(TOL, preserve_topology=True)
    ps = [g] if g.geom_type == 'Polygon' else [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']
    ps = [p for p in ps if p.area > 0.01]
    return [[[round(y, 3), round(x, 3)] for x, y in p.exterior.coords] for p in ps]
def cimke(g):
    ps = [g] if g.geom_type == 'Polygon' else list(g.geoms)
    p = max(ps, key=lambda q: q.area).representative_point()
    return [round(p.y, 2), round(p.x, 2)]

def N(*t): return [list(x) for x in t]
# (relációazonosító, mikortól, meddig, nevek)
KORSZAKOK = [
 (2983281, '1800-01', '1848-03', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2694213, '1848-04', '1860-11', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2694212, '1860-12', '1867-04', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2746838, '1867-05', '1873-07', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2692352, '1873-08', '1901-12', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2800214, '1902-01', '1920-05', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2693462, '1920-06', '1921-10', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2695633, '1921-11', '1938-10', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2747873, '1938-11', '1939-02', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2747872, '1939-03', '1939-03', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2747871, '1939-04', '1940-08', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2747817, '1940-09', '1941-03', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2692359, '1941-04', '1945-01', N(('1800-01', 'Magyar Királyság', 'Kingdom of Hungary'))),
 (2878067, '1945-02', '1949-07', N(('1800-01', 'Magyar Köztársaság', 'Republic of Hungary'))),
 (2878068, '1949-08', '1989-09', N(('1800-01', 'Magyar Népköztársaság', 'People’s Republic of Hungary'))),
 (2692358, '1989-10', '9999-12', N(('1800-01', 'Magyarország', 'Hungary'))),
]
# A Horvát–Szlavón Királyság a Szent István-i Magyarország része volt: Trianonig egy közös külső körvonalba kerül
HORVAT = [('1871-08', 2746845), ('1881-08', 2746844), ('9999-12', 2692704)]
def horvat(tol):
    for ig, rid in HORVAT:
        if tol < ig: return rid
rel = {e['id']: e for e in json.load(open(sys.argv[1]))['elements']}
ki = []
for rid, tol, ig, nev in KORSZAKOK:
    g = poly(rel[rid])
    if tol < '1920-06':
        h = poly(rel[horvat(tol)])
        g = unary_union([g.buffer(0.01), h.buffer(0.01)]).buffer(-0.01)
    print(rid, tol, round(g.area, 2), len(gyurak(g)), sum(len(r) for r in gyurak(g)))
    ki.append(dict(tol=tol, ig=ig, hun=dict(r=gyurak(g), c=cimke(g.intersection(KLIP)), n=nev), cs=[]))
s = json.dumps(ki, ensure_ascii=False, separators=(',', ':'))
open(sys.argv[2], 'w').write('/* Magyarország korabeli határának körvonala – forrás: OpenHistoricalMap (CC0), eszkozok/ohm_atvetel.py; egyszerűsített. A határok közelítések. */\nwindow.VTT_HATAROK=' + s + ';\n')
print(len(s) // 1024, 'KB')
