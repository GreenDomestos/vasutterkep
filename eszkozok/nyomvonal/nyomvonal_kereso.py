#!/usr/bin/env python3
"""Valódi nyomvonal keresése állomástól állomásig az OpenStreetMap sínjein. A meglévő adattáblákhoz nem nyúl.

Minden vonalat egyben old meg: állomásonként több lehetséges sínt vesz figyelembe, és azt a láncot választja,
amelyik végig a legkevesebb kitérővel járható (nem egyszerűen „a legközelebbi sínt”). Éles kanyart váltóban nem enged.
Megszűnt szakasznál a felhagyott pályák darabjai közti hiányt egyenessel hidalja át, és ezt külön megjelöli.

Kell hozzá:  pip install pyarrow shapely numpy
A szakaszok listáját a terkep_szakaszai.js adja: pontosan azt oldja meg, amit a térkép rajzol.
Használat:   python3 nyomvonal_kereso.py LETOLTOTT_MAPPA SZAKASZOK.json KIMENET.json [vonalszám,vonalszám…]
"""
import csv, glob, heapq, json, math, os, re, sys, multiprocessing as mp
from collections import defaultdict
import pyarrow.parquet as pq, shapely, shapely.ops
from shapely.strtree import STRtree
from shapely.geometry import LineString, Point

ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'adatok')
KX, KY = 111.32 * math.cos(math.radians(47.2)) * 1000, 111200.0     # fok → méter (közelítő síkvetület)
SUGAR, SUGAR_BECSULT = 400, 1500      # ilyen messze keresünk sínt az állomástól (m)
HEZAG = 2500                          # legfeljebb ekkora hiányt hidalunk át két felhagyott pályadarab között (m)

VILLAMOS_TERULET = [(18.85, 47.3, 19.4, 47.7), (20.6, 48.0, 20.9, 48.2)]     # Budapest és Miskolc

def xy(lon, lat): return (lon * KX, lat * KY)
def tav(a, b): return math.hypot(a[0] - b[0], a[1] - b[1])
def szog(a, b, c):
    """Irányváltás b-ben, fok (0 = egyenes tovább)."""
    d = math.atan2(c[1] - b[1], c[0] - b[0]) - math.atan2(b[1] - a[1], b[0] - a[0])
    return abs((math.degrees(d) + 180) % 360 - 180)

class Halo:
    def __init__(s, mappa, villamos=False):
        s.el = []; s.csp = {}; s.ki = defaultdict(list)     # el: (u, v, vonal, hossz, állapot, fajta)
        ny = []
        for x in pq.read_table(os.path.join(mappa, 'sinek.parquet')).to_pylist():
            if x['class'] in ('subway', 'funicular', 'monorail') or (x['class'] == 'tram' and not villamos): continue
            f = {v for j in (x['rail_flags'] or []) for v in (j['values'] or [])}
            all_ = 'felhagyott' if 'is_abandoned' in f else 'hasznalaton_kivul' if 'is_disused' in f else 'epul' if 'is_under_construction' in f else 'el'
            if all_ == 'epul': continue
            g = shapely.from_wkb(x['geometry'])
            if villamos and not any(a < g.bounds[0] < c and b < g.bounds[1] < d for a, b, c, d in VILLAMOS_TERULET): continue
            g = LineString([xy(*p[:2]) for p in g.coords])
            ny.append([g, all_, x['class'], [(c['at'], c['connector_id']) for c in x['connectors']]])
        ny += s.felszedett(mappa, ny, VILLAMOS_TERULET if villamos else None)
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
        s.elofa = STRtree([g for g, i in zip(s.geo, s.valodi) if s.el[i][4] == 'el'])
        # szabad végek (megszűnt szakaszok áthidalásához)
        s.veg = [c for c in s.csp if fok.get(c) == 1]
        s.vegfa = STRtree([Point(s.csp[c]) for c in s.veg]); s.vegszam = set(s.veg)
    @staticmethod
    def felszedett(mappa, ny, terulet):
        """A felszedett pályák (osm_felszedett_letoltese.py). A csomópontjaikat a koordináta köti össze egymással és a többi sínnel."""
        JO = {'rail', 'narrow_gauge', 'light_rail', 'yes', 'razed', 'abandoned', 'dismantled', 'demolished', 'disused', 'removed'} | ({'tram'} if terulet else set())
        kulcs = lambda p: (round(p[0], 6), round(p[1], 6)); utak = {}
        for f in glob.glob(os.path.join(mappa, 'felszedett', '*.json')):
            for e in json.load(open(f)):
                t = e.get('tags', {}); g = [(p['lon'], p['lat']) for p in e.get('geometry', []) if p]
                ert = [t[k + ':railway'] for k in ('razed', 'dismantled', 'demolished', 'removed', 'historic', 'abandoned', 'disused') if t.get(k + ':railway')]
                fo = t.get('railway')
                if len(g) < 2 or (fo and fo not in ('razed', 'dismantled', 'demolished', 'removed', 'historic')): continue      # a többi az Overture-ben is benne van
                if ert and ert[0] not in JO or 'building' in t: continue
                if terulet and not any(a < g[0][0] < c and b < g[0][1] < d for a, b, c, d in terulet): continue
                mm = t.get('gauge', '').split(';')[0]
                utak[e['id']] = (g, 'narrow_gauge' if (ert and ert[0] == 'narrow_gauge') or (mm.isdigit() and int(mm) < 1435) else 'standard_gauge' if mm == '1435' else 'unknown')
        ov = {}
        for g, _, _, cs in ny:
            for at, c in cs: p = g.interpolate(at, normalized=True); ov.setdefault(kulcs((p.x / KX, p.y / KY)), c)
        db = defaultdict(int)
        for g, _ in utak.values():
            for k in {kulcs(p) for p in g}: db[k] += 1
        ki = []
        for g, faj in utak.values():
            L = LineString([xy(*p) for p in g]); o = [0.0]
            for a, b in zip(L.coords, L.coords[1:]): o.append(o[-1] + tav(a, b))
            if not o[-1]: continue
            cs = []
            for n, p in enumerate(g):
                k = kulcs(p)
                if n in (0, len(g) - 1) or db[k] > 1 or k in ov: cs.append((0.0 if n == 0 else 1.0 if n == len(g) - 1 else o[n] / o[-1], ov.get(k, 'f%.6f,%.6f' % k)))
            ki.append([L, 'felhagyott', faj, cs])
        print('felszedett pálya:', len(ki), file=sys.stderr, flush=True)
        return ki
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

REGI_SULY = 9      # kiváltott nyomvonalnál ennyire kerüljük a mai pályát (lásd regi_lanc)

def suly(a, faj, nyitott, keskeny):
    if nyitott is None: return {'el': REGI_SULY, 'kotes': 3, 'hasznalaton_kivul': 1, 'felhagyott': 1}[a]      # kiváltott, régi pálya: ne a mai sínre
    w = {'el': 1, 'kotes': 3, 'hasznalaton_kivul': 2.5, 'felhagyott': 5}[a] if nyitott else {'el': 2, 'kotes': 3, 'hasznalaton_kivul': 1, 'felhagyott': 1}[a]
    if faj in ('standard_gauge', 'narrow_gauge') and (faj == 'narrow_gauge') != keskeny: w *= 2 if keskeny else 1.3      # régi nagyvasút helyén ma kisvasút is járhat (Felcsút)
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

def allapot(s, vonal):
    """True: ma is nyitott; False: bezárt; None: kiváltott, régi nyomvonal."""
    return None if not s['ma'] or vonal in REGI_VONAL else nyitott_ma(s)

def zart_allomas(a):
    return any(x.strip().endswith('-') for x in a['bezarasok'].replace('|', ',').split(','))

def egy_vonal(arg):
    global HALO
    vonal, sorok, keskeny = arg; ki = []; lancok = []; HALO = HALO_V if vonal in KIVETEL['villamos'] else HALO_F
    if vonal in KIVETEL['kihagy']: return [kihagyott(vonal, s, 'kihagy') for s in sorok]
    for s in sorok:      # összefüggő láncok; a kézi kivételeknél megszakad
        k = s['honnan_id'] + '|' + s['hova_id']; k2 = s['hova_id'] + '|' + s['honnan_id']
        if k in KIVETEL['nincs'] or k2 in KIVETEL['nincs']: ki.append(kihagyott(vonal, s, 'nincs')); lancok.append([]); continue
        if s['honnan_id'] in KIVETEL['vegek'] or s['hova_id'] in KIVETEL['vegek']: ki.append(csonka(vonal, s, keskeny)); lancok.append([]); continue
        via = KIVETEL['at'].get(k) or KIVETEL['at'].get(k2)
        if via:
            d = lanc_megold(vonal, [dict(s, hova_id=via), dict(s, honnan_id=via)], keskeny); lancok.append([])
            A, B = (xy(float(ALL[x]['hosszusag']), float(ALL[x]['szelesseg'])) for x in (s['honnan_id'], s['hova_id']))
            x = minosit(dict(d[0], b=s['hova_id'], legvonal=tav(A, B), tav_b=d[1]['tav_b'], darabok=osszefuz(d[0]['darabok'] + d[1]['darabok'])), A, B)
            x['jelzes'] = [] if all(y['jegy'] == 'valodi' for y in d) else ['hosszu_kerulo']; x['kezi'] = True; ki.append(x); continue
        if lancok and lancok[-1] and lancok[-1][-1]['hova_id'] == s['honnan_id']: lancok[-1].append(s)
        else: lancok.append([s])
    for L in lancok:
        if L: ki += regi_lanc(vonal, L, keskeny)
    # oda-vissza járás: csak akkor gyanús, ha a vonat elmegy a következő állomásig, majd visszajön, vagy nagyon hosszú a közös rész
    ki.sort(key=lambda x: x['sorrend'])
    for x, y in zip(ki, ki[1:]):
        if x.get('kezi') or y.get('kezi') or x['b'] != y['a'] or not x['jegy'] in ('valodi', 'reszben') or y['jegy'] not in ('valodi', 'reszben'): continue
        gx, gy = (LineString([p for v, q in z['darabok'] for p in q]) for z in (x, y))
        o = gx.intersection(gy).length
        if o < 200: continue
        C, A_ = (Point(xy(float(ALL[i]['hosszusag']), float(ALL[i]['szelesseg']))) for i in (y['b'], x['a']))
        if o > 3000 or (gx.distance(C) < 80 and o > .8 * gy.length) or (gy.distance(A_) < 80 and o > .8 * gx.length):
            x['jelzes'].append('visszafordul'); y['jelzes'].append('visszafordul')
    return ki

def csonka(vonal, s, keskeny):
    """Az egyik állomás már megszűnt, ezért a használaton kívüli és a felszedett vágányok is ugyanolyan jók, mint az élők (Józsefváros, kőbányai delta)."""
    r = lanc_megold(vonal, [dict(s, elbontas='igen')], keskeny)[0]
    r['nyitott'] = nyitott_ma(s); r['kezi'] = True
    return r

def kihagyott(vonal, s, ok):
    A, B = (xy(float(ALL[x]['hosszusag']), float(ALL[x]['szelesseg'])) for x in (s['honnan_id'], s['hova_id']))
    return dict(vonal=vonal, sorrend=int(s['sorrend']), a=s['honnan_id'], b=s['hova_id'], nev=s['honnan'] + ' – ' + s['hova'], nyitott=nyitott_ma(s), becsult=False, legvonal=tav(A, B),
                hossz=0, kiteres=0, valodi_arany=0, tav_a=None, tav_b=None, darabok=[['', [A, B]]], jelzes=[], elteres='', jegy=ok)

def jo(r): return r['jegy'] == 'valodi' and not r['jelzes']

def regi_lanc(vonal, L, keskeny):
    """Kiváltott, régi nyomvonal: a két végén gyakran a mai pályán indul (pl. Vasvár–Oszkó), de végig azon csak akkor mehet,
       ha a régi állomás tényleg mellette volt. Ha a megengedő keresés a mai vonalra csúszik, a szigorúbb eredmény marad."""
    global REGI_SULY
    szigoru = puha_lanc(vonal, L, keskeny)
    if not any(allapot(s, vonal) is None for s in L): return szigoru
    REGI_SULY = 2.5
    try: laza = puha_lanc(vonal, L, keskeny)
    finally: REGI_SULY = 9
    def elfogad(r):
        if r['jelzes'] or r['jegy'] == 'legvonal': return False
        h = {v: sum(LineString(q).length for w, q in r['darabok'] if w == v) for v in 'EF'}
        return h['F'] > .1 * r['hossz'] or (r['jegy'] == 'valodi' and r['hossz'] < 1.15 * r['legvonal'] and max(r['tav_a'] or 0, r['tav_b'] or 0) <= 60)
    return [y if allapot(s, vonal) is None and elfogad(y) and y['valodi_arany'] > (0 if x['jelzes'] else x['valodi_arany']) else x for s, x, y in zip(L, szigoru, laza)]

def puha_lanc(vonal, L, keskeny):
    """A pontatlan helyű vagy megszűnt közbülső állomás nem kényszeríti magához a vonalat: a biztos állomások közt keresünk
       utat, a bizonytalan állomás helyét utána vetítjük rá. Ha így nem jön ki jó út, marad az állomásonkénti keresés."""
    csop = [[L[0]]]
    for s, t in zip(L, L[1:]):
        a = ALL[t['honnan_id']]; ny = allapot(t, vonal); p = Point(xy(float(a['hosszusag']), float(a['szelesseg'])))
        puha = a['koordinata_becsult'] == 'igen'
        if ny and not puha: puha = not len(HALO.elofa.query(p, predicate='dwithin', distance=60 if zart_allomas(a) else 150))
        if not ny and not puha: puha = not len(HALO.fa.query(p, predicate='dwithin', distance=SUGAR))      # megszűnt vonal: a közelében semmilyen nyom
        if puha and allapot(s, vonal) == ny: csop[-1].append(t)
        else: csop.append([t])
    if len(csop) == len(L): return lanc_megold(vonal, L, keskeny)
    R = [dict(c[0], hova_id=c[-1]['hova_id'], hova=c[-1]['hova']) for c in csop]
    uj = lanc_megold(vonal, R, keskeny, [{s['hova_id'] for s in c[:-1]} for c in csop]); regi = None; ki = []; n = 0
    for c, r in zip(csop, uj):
        # megszűnt vonalnál a hiányos (de nem gyanús) út is használható: a hiány becsült ív lesz
        d = [r] if len(c) == 1 else szetoszt(vonal, c, r) if jo(r) or (r['jegy'] == 'reszben' and not r['jelzes'] and not r['nyitott'] and r['valodi_arany'] > .5) else None
        if d is None or not all(jo(x) for x in d):
            if regi is None: regi = lanc_megold(vonal, L, keskeny)
            e = regi[n:n + len(c)]; ertek = lambda l: sum(0 if x['jelzes'] or x['jegy'] == 'legvonal' else x['valodi_arany'] * x['legvonal'] for x in l)
            if d is None or ertek(e) > ertek(d): d = e
        ki += d; n += len(c)
    return ki

def szetoszt(vonal, c, r):
    """A biztos állomások közti utat felosztja a bizonytalan állomásoknál. None, ha valamelyik túl messze esik tőle."""
    pts = [p for _, q in r['darabok'] for p in q]; g = LineString(pts); H = g.length; t = [0.0]; tavok = [r['tav_a']]
    hely = [xy(float(ALL[s['hova_id']]['hosszusag']), float(ALL[s['hova_id']]['szelesseg'])) for s in c]
    messze = [s for s, P in zip(c[:-1], hely) if g.distance(Point(P)) > (2500 if ALL[s['hova_id']]['koordinata_becsult'] == 'igen' else 1000)]
    if messze:      # a pálya megvan, csak az állomás esik messze tőle: a vonal akkor is a sínen megy, ha ez biztosan ugyanaz a vonal
        if r['nyitott'] and all(zart_allomas(ALL[s['hova_id']]) for s in c[:-1]): return None      # régi út volt: lásd bezaras_utan
        if not r['nyitott'] and sum(LineString(q).length for v, q in r['darabok'] if v == 'F') < .3 * H: return None
    for s, P in zip(c[:-1], hely):
        d = g.distance(Point(P))
        t.append(g.project(Point(P))); tavok.append(d)
    t.append(H); tavok.append(r['tav_b'])
    if len(c) > 1 and all(ALL[s['hova_id']]['koordinata_becsult'] == 'igen' and re.search('km szerint|egyenlő távolságra', ALL[s['hova_id']]['megjegyzes']) for s in c[:-1]):
        # a helyet eleve a km-ből becsültük egy egyenesen: a pályán is ugyanolyan arányban osztjuk el
        A = xy(float(ALL[c[0]['honnan_id']]['hosszusag']), float(ALL[c[0]['honnan_id']]['szelesseg'])); l = [0.0]
        for p, q in zip([A] + hely, hely): l.append(l[-1] + max(tav(p, q), 1))
        t = [x / l[-1] * H for x in l]
    if any(b - a < 30 for a, b in zip(t, t[1:])):      # rossz sorrendben vagy egymásra vetülnek: a legközelebbi pont körül, sorrendben, kis közökkel
        kz = min(200, H / len(t) / 2); cs = []
        for n, x in enumerate(t[1:-1], 1):
            cs.append([x - n * kz, 1])
            while len(cs) > 1 and cs[-2][0] > cs[-1][0]: x2, m2 = cs.pop(); x1, m1 = cs.pop(); cs.append([(x1 * m1 + x2 * m2) / (m1 + m2), m1 + m2])
        t = [0.0] + [min(max(x, 0), H - len(t) * kz) + n * kz for n, x in enumerate([x for x, m in cs for _ in range(m)], 1)] + [H]
    hat = []; o = 0
    for v, q in r['darabok']: h = LineString(q).length; hat.append((v, q, o, o + h)); o += h
    ki = []; E = [xy(float(ALL[c[0]['honnan_id']]['hosszusag']), float(ALL[c[0]['honnan_id']]['szelesseg']))] + hely
    for n, s in enumerate(c):
        dd = [[v, levag(q, max(t[n], a) - a, min(t[n + 1], b) - a)] for v, q, a, b in hat if min(t[n + 1], b) - max(t[n], a) > .5]
        x = minosit(dict(r, vonal=vonal, sorrend=int(s['sorrend']), a=s['honnan_id'], b=s['hova_id'], nev=s['honnan'] + ' – ' + s['hova'], becsult=True,
                         legvonal=tav(E[n], E[n + 1]), tav_a=tavok[n], tav_b=tavok[n + 1], darabok=dd or r['darabok']), E[n], E[n + 1])
        x['jelzes'] = []; ki.append(x)      # az egész út már átment az ellenőrzésen
    return ki

def lanc_megold(vonal, L, keskeny, puhak=None):
    H, A = HALO, ALL; ki = []
    for L in [L]:
        idk = [L[0]['honnan_id']] + [s['hova_id'] for s in L]
        P = [xy(float(A[i]['hosszusag']), float(A[i]['szelesseg'])) for i in idk]
        bec = [A[i]['koordinata_becsult'] == 'igen' for i in idk]
        J = [H.jeloltek(p, SUGAR_BECSULT if b else SUGAR) + [('pont', None, 0, 0)] for p, b in zip(P, bec)]
        ossz = [{k: (0 if c[0] == 'pont' else c[3] * (1 if bec[0] else 3)) for k, c in enumerate(J[0])}]; vissza = []
        for n, s in enumerate(L):
            ny = allapot(s, vonal); uj = {}; ho = {}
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
                becsult=bec[n] or bec[n + 1], legvonal=lv, tav_a=t0, tav_b=t1, darabok=dd), P[n], P[n + 1], puhak[n] if puhak else ()))
    return ki

def bezaras_utan(R):
    """Ahol a ma is járt vonalon a közbülső, azóta bezárt állomásokhoz nem vezet sín, de a két szélső közt van jó pálya:
       a bezárásig a régi (egyenes) út igaz, utána a mai pálya. A mai út a futam első szakaszához kerül ('utana')."""
    futam = []
    for r in R:
        if not r['nyitott'] or r['jegy'] in ('nincs', 'kihagy') or jo(r): continue
        if futam and futam[-1][-1]['vonal'] == r['vonal'] and futam[-1][-1]['b'] == r['a']: futam[-1].append(r)
        else: futam.append([r])
    for f in futam:
        kozte = [ALL[r['b']] for r in f[:-1]]
        if not kozte or not all(zart_allomas(a) for a in kozte): continue
        s = dict(sorrend=f[0]['sorrend'], honnan_id=f[0]['a'], hova_id=f[-1]['b'], honnan=f[0]['nev'].split(' – ')[0], hova=f[-1]['nev'].split(' – ')[-1], bezarasok='', elbontas='', ma=True)
        x = lanc_megold(f[0]['vonal'], [s], False)[0]
        if jo(x): f[0]['utana'] = dict(datum=max(a['bezarasok'].split(',')[-1].split(' -')[0].strip() for a in kozte), db=len(f), nev=x['nev'], darabok=x['darabok'])

def papiron(R):
    """Kézi szabály: a közbülső állomás csak papíron volt ezen a vonalon, ezért végig a két szomszédja közti pálya látszik."""
    for x, y in zip(R, R[1:]):
        if x['vonal'] != y['vonal'] or x['b'] != y['a'] or f"{x['vonal']}|{x['b']}" not in KIVETEL['papiron']: continue
        s = dict(sorrend=x['sorrend'], honnan_id=x['a'], hova_id=y['b'], honnan=x['nev'].split(' – ')[0], hova=y['nev'].split(' – ')[-1], bezarasok='', elbontas='', ma=True)
        r = lanc_megold(x['vonal'], [s], False)[0]
        if jo(r): x['utana'] = dict(datum='', db=2, nev=r['nev'], darabok=r['darabok'])

def mas_allomason_at(r, A, B, kiv):
    """Átmegy-e az út egy harmadik, ma is élő állomásunkon? (Akkor kerülő, nem csak kanyargós pálya.)"""
    g = LineString([p for _, q in r['darabok'] for p in q])
    return any(ALLOMASOK[k][0] not in kiv and min(tav(ALLOMASOK[k][1], A), tav(ALLOMASOK[k][1], B)) > 700 for k in ALLFA.query(g, predicate='dwithin', distance=60))

def minosit(r, A, B, kiv=()):
    """Automatikus ellenőrzés. jegy: valodi / reszben / legvonal; a jelzes lista a gyanús dolgokat sorolja."""
    val = sum(LineString(q).length for v, q in r['darabok'] if v); mind = sum(LineString(q).length for v, q in r['darabok'])
    elo = sum(LineString(q).length for v, q in r['darabok'] if v == 'E')
    r['hossz'], r['valodi_arany'] = mind, val / mind if mind else 0
    pts = [p for _, q in r['darabok'] for p in q]; lv = r['legvonal']; j = r['jelzes'] = []
    r['kiteres'] = max(LineString([A, B]).distance(Point(p)) for p in pts) if lv > 1 else 0
    if val:
        if mind > lv * 1.5 + 700 or r['kiteres'] > lv * .4 + 500:
            if mind > lv * 3.5 + 3000 or mas_allomason_at(r, A, B, kiv): j.append('hosszu_kerulo')
        if max(r['tav_a'] or 0, r['tav_b'] or 0) > 300 and not r['becsult']: j.append('messze_a_sin')
    # az adat ellentmondása, nem a rajzé: nálunk bezárt, az OSM-ben élő pálya, vagy fordítva
    r['elteres'] = 'nalunk_bezart_osm_elo' if val and not r['nyitott'] and elo > .3 * mind else 'nalunk_nyitott_osm_felhagyott' if val and r['nyitott'] and val - elo > .1 * mind else ''
    r['jegy'] = 'legvonal' if r['valodi_arany'] < .15 else 'valodi' if r['valodi_arany'] > .97 else 'reszben'
    return r

def main():
    global HALO, HALO_F, HALO_V, ALL, KIVETEL, REGI_VONAL, ALLOMASOK, ALLFA
    mappa, szakaszok, kimenet = sys.argv[1:4]; csak = set(sys.argv[4].split(',')) if len(sys.argv) > 4 else None
    o = lambda n: list(csv.DictReader(open(os.path.join(ADAT, n), encoding='utf-8-sig')))
    ALL = {a['allomas_id']: a for a in o('allomasok.csv')}
    KIVETEL = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kivetelek.json'), encoding='utf-8'))
    for k, h in KIVETEL['helyek'].items(): ALL[k]['szelesseg'], ALL[k]['hosszusag'] = map(str, h['hely'])
    REGI_VONAL = {k['kulcs'] for k in o('kivaltott.csv') if k['tabla'] == 'vonal'}
    ALLOMASOK = [(k, xy(float(a['hosszusag']), float(a['szelesseg']))) for k, a in ALL.items() if a['szelesseg'] and a['koordinata_becsult'] != 'igen' and not zart_allomas(a)]
    ALLFA = STRtree([Point(p) for _, p in ALLOMASOK])
    ny = {v['vonal_szam']: v['nyomtav'].strip() for v in o('vonalak.csv')}
    V = defaultdict(list)
    for t in json.load(open(szakaszok, encoding='utf-8')):
        s = dict(sorrend=t['sorrend'], honnan_id=t['a'], hova_id=t['b'], honnan=t['na'], hova=t['nb'], bezarasok=t['bezarasok'], elbontas=t['elbontas'], ma=t['ma'])
        if (csak is None or t['vonal'] in csak) and all(ALL.get(t[k], {}).get('szelesseg') for k in 'ab'): V[t['vonal']].append(s)
    HALO = HALO_F = Halo(mappa); HALO_V = Halo(mappa, True) if any(v in V for v in KIVETEL['villamos']) else None; print('háló kész:', len(HALO.el), 'él', file=sys.stderr, flush=True)
    fel = [(v, sorted(l, key=lambda s: (not s['ma'], int(s['sorrend']))), ny.get(v, '') not in ('', '1435', '1435 mm')) for v, l in V.items()]
    fel.sort(key=lambda t: -len(t[1])); ki = []
    with mp.get_context('fork').Pool(os.cpu_count()) as pool:
        for r in pool.imap_unordered(egy_vonal, fel): ki += r
    ki.sort(key=lambda r: (r['vonal'], r['sorrend']))
    HALO = HALO_F; bezaras_utan(ki); papiron(ki)
    for r in [r['utana'] for r in ki if 'utana' in r] + ki:
        r['darabok'] = [[v, [[round(p[1] / KY, 6), round(p[0] / KX, 6)] for p in q]] for v, q in r['darabok']]
        for k in ('legvonal', 'hossz', 'kiteres', 'tav_a', 'tav_b'):
            if k in r: r[k] = r[k] if r[k] is None else round(r[k])
    json.dump(ki, open(kimenet, 'w', encoding='utf-8'), ensure_ascii=False)

if __name__ == '__main__': main()
