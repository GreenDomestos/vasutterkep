#!/usr/bin/env python3
"""Valódi nyomvonal keresése állomástól állomásig az OpenStreetMap sínjein. A meglévő adattáblákhoz nem nyúl.

Minden vonalat egyben old meg: állomásonként több lehetséges sínt vesz figyelembe, és azt a láncot választja,
amelyik végig a legkevesebb kitérővel járható (nem egyszerűen „a legközelebbi sínt”). Éles kanyart váltóban nem enged.
Megszűnt szakasznál a felhagyott pályák darabjai közti hiányt egyenessel hidalja át, és ezt külön megjelöli.

Kell hozzá:  pip install pyarrow shapely numpy
A szakaszok listáját a terkep_szakaszai.js adja: pontosan azt oldja meg, amit a térkép rajzol.
Használat:   python3 nyomvonal_kereso.py LETOLTOTT_MAPPA SZAKASZOK.json KIMENET.json [vonalszám,vonalszám…]
"""
import csv, heapq, json, math, os, sys, multiprocessing as mp
from collections import defaultdict
import pyarrow.parquet as pq, shapely, shapely.ops
from shapely.strtree import STRtree
from shapely.geometry import LineString, Point

ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'adatok')
KX, KY = 111.32 * math.cos(math.radians(47.2)) * 1000, 111200.0     # fok → méter (közelítő síkvetület)
SUGAR, SUGAR_BECSULT = 400, 1500      # ilyen messze keresünk sínt az állomástól (m)
HEZAG = 2500                          # legfeljebb ekkora hiányt hidalunk át két felhagyott pályadarab között (m)
MA = '2026.12.28.'

def xy(lon, lat): return (lon * KX, lat * KY)
def tav(a, b): return math.hypot(a[0] - b[0], a[1] - b[1])
def szog(a, b, c):
    """Irányváltás b-ben, fok (0 = egyenes tovább)."""
    d = math.atan2(c[1] - b[1], c[0] - b[0]) - math.atan2(b[1] - a[1], b[0] - a[0])
    return abs((math.degrees(d) + 180) % 360 - 180)

class Halo:
    def __init__(s, mappa):
        s.el = []; s.csp = {}; s.ki = defaultdict(list)     # el: (u, v, vonal, hossz, állapot, fajta)
        ny = []
        for x in pq.read_table(os.path.join(mappa, 'sinek.parquet')).to_pylist():
            if x['class'] in ('tram', 'subway', 'funicular', 'monorail'): continue
            f = {v for j in (x['rail_flags'] or []) for v in (j['values'] or [])}
            all_ = 'felhagyott' if 'is_abandoned' in f else 'hasznalaton_kivul' if 'is_disused' in f else 'epul' if 'is_under_construction' in f else 'el'
            if all_ == 'epul': continue
            g = LineString([xy(*p[:2]) for p in shapely.from_wkb(x['geometry']).coords])
            ny.append([g, all_, x['class'], [(c['at'], c['connector_id']) for c in x['connectors']]])
        # szabad pályavégek: ha egy másik sín 150 m-en belül elhalad mellettük, odakötjük
        fok = defaultdict(int)
        for g, _, _, cs in ny:
            for at, c in cs: fok[c] += 1 if at in (0.0, 1.0) else 2
        fa = STRtree([n[0] for n in ny]); kotes = []
        for i, (g, _, _, cs) in enumerate(ny):
            for at, c in cs:
                if at not in (0.0, 1.0) or fok[c] != 1: continue
                p = Point(g.coords[0] if at == 0 else g.coords[-1]); jo = None
                for j in fa.query(p, predicate='dwithin', distance=150):
                    d = ny[j][0].distance(p)
                    if j != i and (jo is None or d < jo[0]): jo = (d, j)
                if jo:
                    h = ny[jo[1]][0]; uj = f'k{i}-{at}'
                    kotes.append((c, uj)); ny[jo[1]][3].append((h.project(p) / h.length if h.length else 0, uj))
        for g, a, faj, cs in ny:
            if not g.length: continue
            hely = sorted(cs)
            for (a0, c0), (a1, c1) in zip(hely, hely[1:]):
                if a1 - a0 < 1e-9:
                    s.csp.setdefault(c0, g.interpolate(a0, normalized=True).coords[0]); s.csp.setdefault(c1, s.csp[c0]); s._el(c0, c1, [s.csp[c0], s.csp[c1]], a, faj); continue
                d = shapely.ops.substring(g, a0, a1, normalized=True)
                s.csp.setdefault(c0, d.coords[0]); s.csp.setdefault(c1, d.coords[-1]); s._el(c0, c1, list(d.coords), a, faj)
        for a, b in kotes:
            if a in s.csp and b in s.csp: s._el(a, b, [s.csp[a], s.csp[b]], 'kotes', '')
        s.valodi = [i for i, e in enumerate(s.el) if e[4] != 'kotes' and e[3] > 1]
        s.geo = [LineString(s.el[i][2]) for i in s.valodi]; s.fa = STRtree(s.geo)
        # szabad végek (megszűnt szakaszok áthidalásához)
        s.veg = [c for c in s.csp if fok.get(c) == 1]
        s.vegfa = STRtree([Point(s.csp[c]) for c in s.veg]); s.vegszam = set(s.veg)
    def _el(s, u, v, pts, a, faj):
        i = len(s.el); h = sum(tav(p, q) for p, q in zip(pts, pts[1:]))
        s.el.append((u, v, pts, h, a, faj)); s.ki[u].append((i, 1)); s.ki[v].append((i, -1))
    def irany(s, i, d): p = s.el[i][2]; return p if d == 1 else p[::-1]
    def jeloltek(s, p, r, db=7):
        P = Point(p); t = []
        for k in s.fa.query(P, predicate='dwithin', distance=r):
            t.append((s.geo[k].distance(P), s.valodi[k], s.geo[k].project(P)))
        t.sort(); ki = []; fajtak = defaultdict(int)
        for d, e, f in t:      # párhuzamos vágányokból néhány elég, de minden állapotból legyen
            a = s.el[e][4]
            if fajtak[a] < db: fajtak[a] += 1; ki.append(('sin', e, f, d))
        return ki

JEL = {'el': 'E', 'hasznalaton_kivul': 'F', 'felhagyott': 'F', 'kotes': ''}

def suly(a, faj, nyitott, keskeny):
    w = {'el': 1, 'kotes': 3, 'hasznalaton_kivul': 2.5, 'felhagyott': 5}[a] if nyitott else {'el': 2.5, 'kotes': 3, 'hasznalaton_kivul': 1, 'felhagyott': 1}[a]
    if faj in ('standard_gauge', 'narrow_gauge') and (faj == 'narrow_gauge') != keskeny: w *= 2
    return w

def levag(pts, a, b):
    g = LineString(pts)
    if abs(a - b) < .01: return [g.interpolate(a).coords[0]] * 2
    r = list(shapely.ops.substring(g, min(a, b), max(a, b)).coords)
    return r if a < b else r[::-1]

def utak(H, jel, cel, A, B, nyitott, keskeny):
    """Egy induló jelöltből az összes cél jelöltbe: {cél index: (költség, darabok)}; darab = (valódi-e, pontok)."""
    legv = tav(A, B); HATAR = legv * 3 + 6000
    celel = defaultdict(list); ki = {}
    for k, c in enumerate(cel):
        if c[0] == 'sin': celel[c[1]].append((k, c[2]))
    w = lambda i: suly(H.el[i][4], H.el[i][5], nyitott, keskeny)
    sor = []; n = 0; best = {}; honnan = {}
    def tesz(k, all_, elozo, darab):
        nonlocal n
        if k < HATAR and k < best.get(all_, 1e18): best[all_] = k; honnan[all_] = (elozo, darab); n += 1; heapq.heappush(sor, (k, n, all_))
    def kesz(c, k, elozo, darab):
        if c not in ki or k < ki[c][0]: ki[c] = (k, elozo, darab)
    if jel[0] == 'sin':
        _, e, f, _ = jel; u, v, pts, h, *_ = H.el[e]
        for k, g in celel.get(e, []): kesz(k, abs(f - g) * w(e), None, (JEL[H.el[e][4]], levag(pts, f, g)))
        tesz((h - f) * w(e), (v, e, 1), None, (JEL[H.el[e][4]], levag(pts, f, h))); tesz(f * w(e), (u, e, -1), None, (JEL[H.el[e][4]], levag(pts, f, 0)))
    else:
        for k, c in enumerate(cel):
            if c[0] == 'pont': kesz(k, legv * 3.2 + 300, None, ('', [A, B]))
        if not nyitott:
            for j in H.vegfa.query(Point(A), predicate='dwithin', distance=HEZAG):
                c = H.veg[j]; p = H.csp[c]; tesz(tav(A, p) * 3 + 200, (c, -1, 0), None, ('', [A, p]))
    celpont = [k for k, c in enumerate(cel) if c[0] == 'pont']
    while sor:
        k, _, a = heapq.heappop(sor)
        if k > best[a]: continue
        if len(ki) == len(cel) and k > max(x[0] for x in ki.values()): break
        c, e0, d0 = a; p0 = H.irany(e0, d0) if e0 >= 0 else honnan[a][1][1]
        for e, d in H.ki[c]:
            if e == e0: continue
            p1 = H.irany(e, d)
            if tav(p0[0], p0[-1]) > 1 and H.el[e][3] > 1 and H.el[e][4] != 'kotes' and e0 >= 0 and H.el[e0][4] != 'kotes':
                q0 = next((q for q in reversed(p0[:-1]) if tav(q, p0[-1]) > 4), p0[0]); q1 = next((q for q in p1[1:] if tav(q, p1[0]) > 4), p1[-1])
                if szog(q0, p1[0], q1) > 50: continue
            h = H.el[e][3]; ww = w(e); val = JEL[H.el[e][4]]
            for kk, g in celel.get(e, []):
                r = g if d == 1 else h - g
                kesz(kk, k + r * ww, a, (val, levag(H.el[e][2], 0 if d == 1 else h, g)))
            tesz(k + h * ww, (H.el[e][1] if d == 1 else H.el[e][0], e, d), a, (val, p1))
        if not nyitott and c in H.vegszam and e0 >= 0:
            p = H.csp[c]
            for j in H.vegfa.query(Point(p), predicate='dwithin', distance=HEZAG):
                c2 = H.veg[j]
                if c2 != c: tesz(k + tav(p, H.csp[c2]) * 3 + 200, (c2, -1, 0), a, ('', [p, H.csp[c2]]))
            for kk in celpont:
                if tav(p, B) <= HEZAG: kesz(kk, k + tav(p, B) * 3 + 200, a, ('', [p, B]))
    er = {}
    for kk, (k, a, d) in ki.items():
        l = [d]
        while a is not None: a, d = honnan[a]; l.append(d)
        er[kk] = (k, l[::-1])
    return er

def osszefuz(darabok):
    ki = []
    for val, pts in darabok:
        if ki and ki[-1][0] == val: ki[-1][1].extend(pts[1:])
        elif len(pts) > 1: ki.append([val, list(pts)])
    return [k for k in ki if LineString(k[1]).length > .5]

def nyitott_ma(s):
    if not s['ma']: return False       # korábbi korszak: új nyomvonal váltotta ki
    if s['elbontas'].strip(): return False
    for r in s['bezarasok'].replace(';', ',').split(','):
        r = r.strip()
        if r and (r.rstrip().endswith('-') or '-' not in r): return False
    return True

def egy_vonal(arg):
    H, A = HALO, ALL
    vonal, sorok, keskeny = arg; ki = []
    # összefüggő láncok
    lancok = []
    for s in sorok:
        if lancok and lancok[-1][-1]['hova_id'] == s['honnan_id']: lancok[-1].append(s)
        else: lancok.append([s])
    for L in lancok:
        idk = [L[0]['honnan_id']] + [s['hova_id'] for s in L]
        P = [xy(float(A[i]['hosszusag']), float(A[i]['szelesseg'])) for i in idk]
        bec = [A[i]['koordinata_becsult'] == 'igen' for i in idk]
        J = [H.jeloltek(p, SUGAR_BECSULT if b else SUGAR) + [('pont', None, 0, 0)] for p, b in zip(P, bec)]
        ossz = [{k: (0 if c[0] == 'pont' else c[3] * (1 if bec[0] else 3)) for k, c in enumerate(J[0])}]; vissza = []
        for n, s in enumerate(L):
            ny = nyitott_ma(s); uj = {}; ho = {}
            for k, c0 in ossz[-1].items():
                for kk, (kt, d) in utak(H, J[n][k], J[n + 1], P[n], P[n + 1], ny, keskeny).items():
                    c = J[n + 1][kk]; t = c0 + kt + (0 if c[0] == 'pont' else c[3] * (1 if bec[n + 1] else 3))
                    if t < uj.get(kk, 1e18): uj[kk] = t; ho[kk] = (k, d)
            # a lánc nem szakadhat el: ha innen nincs út, légvonal (és onnan minden jelölt újraindulhat)
            alap = min(ossz[-1].items(), key=lambda z: z[1]); lv = tav(P[n], P[n + 1])
            for kk, c in enumerate(J[n + 1]):
                t = alap[1] + lv * 4 + 1500 + (0 if c[0] == 'pont' else c[3] * 3)
                if t < uj.get(kk, 1e18): uj[kk] = t; ho[kk] = (alap[0], None)
            ossz.append(uj); vissza.append(ho)
        k = min(ossz[-1], key=ossz[-1].get); er = []
        for n in range(len(L) - 1, -1, -1):
            k0, d = vissza[n][k]; er.append((n, d, J[n][k0][3] if J[n][k0][0] == 'sin' else None, J[n + 1][k][3] if J[n + 1][k][0] == 'sin' else None)); k = k0
        for n, d, t0, t1 in er[::-1]:
            s = L[n]; lv = tav(P[n], P[n + 1]); dd = osszefuz(d) if d else []
            if not dd: dd = [['', [P[n], P[n + 1]]]]
            ki.append(minosit(dict(vonal=vonal, sorrend=int(s['sorrend']), a=s['honnan_id'], b=s['hova_id'], nev=s['honnan'] + ' – ' + s['hova'], nyitott=nyitott_ma(s),
                becsult=bec[n] or bec[n + 1], legvonal=lv, tav_a=t0, tav_b=t1, darabok=dd), P[n], P[n + 1]))
    # szomszédos szakaszok egymásra futása (oda-vissza járás)
    for x, y in zip(ki, ki[1:]):
        if x['b'] != y['a'] or 'legvonal' in (x['jegy'], y['jegy']): continue
        gx = LineString([p for v, q in x['darabok'] for p in q]); gy = LineString([p for v, q in y['darabok'] for p in q])
        o = gx.intersection(gy).length
        if o > 200: x['jelzes'].append('visszafordul'); y['jelzes'].append('visszafordul')
    return ki

def minosit(r, A, B):
    """Automatikus ellenőrzés. jegy: valodi / reszben / legvonal; a jelzes lista a gyanús dolgokat sorolja."""
    val = sum(LineString(q).length for v, q in r['darabok'] if v); mind = sum(LineString(q).length for v, q in r['darabok'])
    elo = sum(LineString(q).length for v, q in r['darabok'] if v == 'E')
    r['hossz'], r['valodi_arany'] = mind, val / mind if mind else 0
    pts = [p for _, q in r['darabok'] for p in q]; lv = r['legvonal']; j = r['jelzes'] = []
    r['kiteres'] = max(LineString([A, B]).distance(Point(p)) for p in pts) if lv > 1 else 0
    if val:
        if mind > lv * 1.5 + 700: j.append('hosszu_kerulo')
        if r['kiteres'] > lv * .4 + 500: j.append('messze_tavolodik')
        if max(r['tav_a'] or 0, r['tav_b'] or 0) > 200 and not r['becsult']: j.append('messze_a_sin')
        for p, q in zip(pts, pts[1:]):
            if tav(p, q) > 3000: j.append('ugras'); break
    # az adat ellentmondása, nem a rajzé: nálunk bezárt, az OSM-ben élő pálya, vagy fordítva
    r['elteres'] = 'nalunk_bezart_osm_elo' if val and not r['nyitott'] and elo > .3 * mind else 'nalunk_nyitott_osm_felhagyott' if val and r['nyitott'] and val - elo > .1 * mind else ''
    r['jegy'] = 'legvonal' if r['valodi_arany'] < .15 else 'valodi' if r['valodi_arany'] > .97 else 'reszben'
    return r

def main():
    global HALO, ALL
    mappa, szakaszok, kimenet = sys.argv[1:4]; csak = set(sys.argv[4].split(',')) if len(sys.argv) > 4 else None
    o = lambda n: list(csv.DictReader(open(os.path.join(ADAT, n), encoding='utf-8-sig')))
    ALL = {a['allomas_id']: a for a in o('allomasok.csv')}
    ny = {v['vonal_szam']: v['nyomtav'].strip() for v in o('vonalak.csv')}
    V = defaultdict(list)
    for t in json.load(open(szakaszok, encoding='utf-8')):
        s = dict(sorrend=t['sorrend'], honnan_id=t['a'], hova_id=t['b'], honnan=t['na'], hova=t['nb'], bezarasok=t['bezarasok'], elbontas=t['elbontas'], ma=t['ma'])
        if (csak is None or t['vonal'] in csak) and all(ALL.get(t[k], {}).get('szelesseg') for k in 'ab'): V[t['vonal']].append(s)
    HALO = Halo(mappa); print('háló kész:', len(HALO.el), 'él', file=sys.stderr, flush=True)
    fel = [(v, sorted(l, key=lambda s: (not s['ma'], int(s['sorrend']))), ny.get(v, '') not in ('', '1435', '1435 mm')) for v, l in V.items()]
    fel.sort(key=lambda t: -len(t[1])); ki = []
    with mp.get_context('fork').Pool(os.cpu_count()) as pool:
        for r in pool.imap_unordered(egy_vonal, fel): ki += r
    ki.sort(key=lambda r: (r['vonal'], r['sorrend']))
    for r in ki:
        r['darabok'] = [[v, [[round(p[1] / KY, 6), round(p[0] / KX, 6)] for p in q]] for v, q in r['darabok']]
        for k in ('legvonal', 'hossz', 'kiteres', 'tav_a', 'tav_b'): r[k] = r[k] if r[k] is None else round(r[k])
    json.dump(ki, open(kimenet, 'w', encoding='utf-8'), ensure_ascii=False)

if __name__ == '__main__': main()
