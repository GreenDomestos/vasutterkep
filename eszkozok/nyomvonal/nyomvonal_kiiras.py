#!/usr/bin/env python3
"""A nyomvonal_kereso.py eredményéből a térképnek való, tömör fájl (nyomvonalak.js) készítése.

Csak az kerül bele valódi nyomvonalként, ami átment az ellenőrzésen; a gyanús szakasz légvonal marad.
Használat:  python3 nyomvonal_kiiras.py KERESO.json KIMENET.js [vonalszám,vonalszám…]
"""
import csv, json, math, os, re, sys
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
ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'adatok', 'allomasok.csv')
ALL = {a['allomas_id']: a for a in csv.DictReader(open(ADAT, encoding='utf-8-sig'))}
HELYEK = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kivetelek.json'), encoding='utf-8'))['helyek']
def tav(a, b): return math.hypot((a[0] - b[0]) * 111200, (a[1] - b[1]) * 111200 * math.cos(math.radians(47.2)))

def igazitott(sorok):
    """A becsült helyű állomások új helye: az elfogadott nyomvonal pontja, ahol a szakaszhatár van. {id: [lat, lon, eltolás m, 1 ha forrásból]}"""
    ki = {}
    for r in sorok:
        if r['jegy'] == 'legvonal' or r['jelzes']: continue
        for k, (v, q), n in ((r['a'], r['darabok'][0], 0), (r['b'], r['darabok'][-1], -1)):
            a = ALL.get(k)
            if not a or a['koordinata_becsult'] != 'igen': continue
            d = tav(q[n], (float(a['szelesseg']), float(a['hosszusag'])))
            if not v and d < 5: continue      # a hiány magához az állomáshoz vezet: nem mozdult
            if d <= (6000 if re.search('km szerint|egyenlő távolságra', a['megjegyzes']) else 2500) and (k not in ki or d < ki[k][2]): ki[k] = [round(q[n][0], 5), round(q[n][1], 5), round(d), int(k in HELYEK)]
    return ki

def ivel(P, Q, be, ki_):
    """Becsült darab P-ből Q-ba: a két végén a szomszédos pályához simuló ív (nem adat, csak szebb rajz). be, ki_: irány (egységvektor) vagy None."""
    k = math.cos(math.radians(47.2)); p, q = ((x[1] * k, x[0]) for x in (P, Q)); d = (q[0] - p[0], q[1] - p[1]); L = math.hypot(*d)
    if L * 111200 < 150: return [P, Q]
    alap = math.atan2(d[1], d[0]); sz = []
    for t in (be, ki_):
        a = 0 if t is None else (math.atan2(t[1], t[0]) - alap + math.pi) % (2 * math.pi) - math.pi
        sz.append(0 if abs(a) > math.radians(120) else max(-1.05, min(1.05, a)))      # visszaforduló pályához nem simítunk, 60 foknál élesebben sem
    if max(map(abs, sz)) < .03: return [P, Q]
    c1 = (p[0] + L / 3 * math.cos(alap + sz[0]), p[1] + L / 3 * math.sin(alap + sz[0])); c2 = (q[0] - L / 3 * math.cos(alap + sz[1]), q[1] - L / 3 * math.sin(alap + sz[1]))
    n = max(6, min(16, round(L * 111200 / 250))); er = []
    for i in range(n + 1):
        t = i / n; w = ((1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3)
        er.append([sum(a * b[1] for a, b in zip(w, (p, c1, c2, q))), sum(a * b[0] for a, b in zip(w, (p, c1, c2, q))) / k])
    return er

def egyseg(P, Q):
    k = math.cos(math.radians(47.2)); d = ((Q[1] - P[1]) * k, Q[0] - P[0]); h = math.hypot(*d); return (d[0] / h, d[1] / h) if h > 1e-9 else None

def palyairany(q, vege):
    """A pályadarab iránya a végén (vagy az elején), kb. 150 méteren mérve."""
    if vege: return egyseg(next((p for p in reversed(q) if tav(p, q[-1]) > 150), q[0]), q[-1])
    return egyseg(q[0], next((p for p in q if tav(p, q[0]) > 150), q[-1]))

def ivek(sorok, uj):
    """Minden rajzolt darab sorban; a becsült egyenesekből ív lesz. {sorszám: a szakasz rajzolt darabjai}"""
    ki = {}
    def pont(k, p): return uj[k][:2] if k in uj else [float(ALL[k]['szelesseg']), float(ALL[k]['hosszusag'])] if k in ALL else p
    for n, r in enumerate(sorok):
        if r['jegy'] in ('nincs', 'kihagy'): continue
        ki[n] = [['', [pont(r['a'], r['darabok'][0][1][0]), pont(r['b'], r['darabok'][-1][1][-1])]]] if r['jegy'] == 'legvonal' or r['jelzes'] else [list(d) for d in r['darabok']]
    lanc = [(n, i) for n in ki for i in range(len(ki[n]))]; regi = {k: ki[k[0]][k[1]] for k in lanc}; regi = {k: (v, q) for k, (v, q) in regi.items()}
    kezd, veg = {}, {}
    for n in ki: kezd.setdefault((sorok[n]['vonal'], sorok[n]['a']), []).append(n); veg.setdefault((sorok[n]['vonal'], sorok[n]['b']), []).append(n)
    for n, i in lanc:
        v, q = regi[(n, i)]
        if v or len(q) != 2: continue
        def szomszed(d):
            if 0 <= i + d < len(ki[n]): return regi[(n, i + d)]
            r = sorok[n]; m = min((kezd if d > 0 else veg).get((r['vonal'], r['b'] if d > 0 else r['a']), []), key=lambda m: abs(m - n), default=None)
            return None if m is None or m == n else regi[(m, 0 if d > 0 else len(ki[m]) - 1)]
        ir = []; u = egyseg(*q); h = tav(*q)
        for d in (-1, 1):
            s = szomszed(d)
            if s is None or u is None: ir.append(None); continue
            sv, sq = s; vagas = tav(sq[-1], q[0]) if d < 0 else tav(sq[0], q[-1])
            if vagas > 300: ir.append(None)
            elif sv or len(sq) > 2: ir.append(palyairany(sq, d < 0))
            else:      # két becsült darab találkozása: közös érintő, a rövidebb darab iránya számít jobban
                w = egyseg(*sq); g = tav(*sq)
                ir.append((u[0] * g + w[0] * h, u[1] * g + w[1] * h) if w and u[0] * w[0] + u[1] * w[1] > -.5 else None)
        ki[n][i] = ['', ivel(q[0], q[1], *ir)]
    return ki

sorok = [r for r in sorok if not csak or r['vonal'] in csak]
uj = igazitott(sorok); rajz = ivek(sorok, uj)
ki = {}; ellent = []; utana = []
for n, r in enumerate(sorok):
    if r['elteres'] == 'nalunk_bezart_osm_elo' and not r['jelzes']: ellent.append(f"{r['vonal']}|{r['a']}|{r['b']}")
    if 'utana' in r:      # a közbülső állomások bezárása óta ezen a pályán jár a vonat
        u = r['utana']; utana.append([u['datum'], u['nev'], [f"{x['vonal']}|{x['a']}|{x['b']}" for x in sorok[n:n + u['db']]], [[v, kodol(egyszerusit(q))] for v, q in u['darabok']]])
    if r['jegy'] in ('nincs', 'kihagy'): ki[f"{r['vonal']}|{r['a']}|{r['b']}"] = [r['jegy']]
    elif r['jegy'] == 'legvonal' or r['jelzes']:      # marad a légvonal; a megszűnt vonalnál ez rendben van
        ki[f"{r['vonal']}|{r['a']}|{r['b']}"] = ['regi' if not r['nyitott'] else r['jelzes'][0] if r['jelzes'] else ''] + ([kodol(rajz[n][0][1])] if len(rajz[n][0][1]) > 2 else [])
    else:
        ki[f"{r['vonal']}|{r['a']}|{r['b']}"] = [[v or ('' if r['nyitott'] else 'r'), kodol(egyszerusit(q))] for v, q in rajz[n]]
with open(sys.argv[2], 'w', encoding='utf-8') as f:
    f.write('/* Valódi nyomvonalak. © OpenStreetMap közreműködők, licenc: ODbL 1.0 (https://www.openstreetmap.org/copyright).\n'
            '   Gép írja: eszkozok/nyomvonal/. E = mai pálya, F = felhagyott pálya, üres = becsült egyenes, r = ugyanez megszűnt vonalon; csak ok (és ív): nincs pálya, becsült ív a légvonal helyén. */\n')
    f.write('window.VTT_NYOMVONALAK = ' + json.dumps(ki, ensure_ascii=False, separators=(',', ':')) + ';\n')
    f.write('/* Nálunk bezárt, az OpenStreetMap szerint ma is élő pálya: lehet, hogy a mai vonalat követi a régi helyett. */\n')
    f.write('window.VTT_NYOMVONAL_ELLENTMONDAS = ' + json.dumps(ellent, ensure_ascii=False, separators=(',', ':')) + ';\n')
    f.write('/* Becsült helyű állomások a megtalált sínre igazítva: [szélesség, hosszúság, eltolás méterben, 1 = forrásból ismert hely] */\n')
    f.write('window.VTT_NYOMVONAL_ALLOMASOK = ' + json.dumps(uj, separators=(',', ':')) + ';\n')
    f.write('/* Időfüggő nyomvonal: [mettől, név, a kiváltott szakaszok, a mai pálya] */\n')
    f.write('window.VTT_NYOMVONAL_UTANA = ' + json.dumps(utana, ensure_ascii=False, separators=(',', ':')) + ';\n')
