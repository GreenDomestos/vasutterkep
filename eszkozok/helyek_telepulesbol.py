#!/usr/bin/env python3
"""Állomások helye a település (állomás) nevéből: döntés a nyers OSM-találatokból, beírás, és az egymásra eső állomások szétszórása.

1) --dont  EREDMENY.json [...]   a nyers találatokból (osm_helykereso.py) elkészíti az adatok/irodalom/helyek_telepulesbol.csv döntési táblát
2) --beir                       a döntési tábla „beirva” soraiból frissíti az adatok/allomasok.csv helyét (koordinata_becsult = igen marad, a megjegyzésben a forrás)
3) --szabaly [LETOLTES_MAPPA]  a névből kapott helyek ellenőrzése a vonal geometriájával; ami irreálisan messze esik, azt elveti (marad a szomszédokból számolt becslés)
4) --szetszor                   az egymásra eső (≈120 m-en belüli) becsült helyű állomásokat a vonaluk irányában szétteríti

Döntési szabály: csak névegyező találat jó (az OSM-név első tagja egyezik az állomás tisztított nevével).
Elsőbbség: vasúti megálló/állomás az OSM-ben > település (place) > település közigazgatási területe (boundary).
Több, 3 km-nél távolabbi jelölt esetén a becsült helyhez legközelebbi áll, ha 15 km-en belül van; különben „ellenorizendo”.
Ha a találat több mint 30 km-re van a korábbi becsléstől, szintén „ellenorizendo”.
"""
import csv, json, math, os, re, sys, unicodedata, collections
ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')
TABLA = os.path.join(ADAT, 'irodalom', 'helyek_telepulesbol.csv')
FEJ = ['allomas_id', 'nev', 'dontes', 'szelesseg', 'hosszusag', 'talalat', 'tipus', 'tavolsag_a_regi_becslestol_km']
JEL = 'hely a település nevéből becsült (OpenStreetMap: %s)'

def norm(x):
    x = unicodedata.normalize('NFD', (x or '').lower())
    return re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in x if unicodedata.category(c) != 'Mn')).strip()

def tav(a, b): return math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.68) * 111

def rang(c, t):
    if c == 'railway' and t in ('station', 'halt', 'stop'): return 0
    if c == 'place': return 1
    if c == 'boundary' and t == 'administrative': return 2
    if c == 'railway' and t in ('yard', 'site'): return 3
    return None

def dont(rec, ref):
    nm = norm(rec.get('kereso') or rec.get('nev'))
    if not nm: return 'nincs', None, None
    jel = []
    for x in rec.get('talalat') or []:
        r = rang(x[3], x[4]); first = norm(x[0].split(',')[0])
        if r is None or not first: continue
        if not (first == nm or first.startswith(nm.split()[0]) and nm.split()[0] == first.split()[0]): continue
        jel.append((r, tav((x[1], x[2]), ref) if ref else 0, x))
    if not jel: return 'nincs', None, None
    jel.sort(key=lambda j: (j[0], j[1]))
    csoport = []
    for r, d, x in jel:
        if all(tav((x[1], x[2]), (y[1], y[2])) > 3 for _, _, y in csoport): csoport.append((r, d, x))
    legjobb = min(jel, key=lambda j: (j[0] > 2, j[1])) if len(csoport) > 1 else jel[0]
    r, d, x = legjobb
    if not ref and len(csoport) > 1: return 'ellenorizendo', x, None   # nincs támpont az azonos nevű helyek közti választáshoz
    if ref and (d > 30 or (len(csoport) > 1 and d > 15)): return 'ellenorizendo', x, d
    return 'beirva', x, d

def olvas(n):
    with open(os.path.join(ADAT, n + '.csv'), encoding='utf-8-sig', newline='') as f:
        r = csv.DictReader(f); return r.fieldnames, list(r)

def ir(n, fn, sorok):
    with open(os.path.join(ADAT, n + '.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fn); w.writeheader(); w.writerows(sorok)

def cmd_dont(fajlok):
    _, A = olvas('allomasok'); B = {a['allomas_id']: a for a in A}
    sorok = {}
    for fn in fajlok:
        for az, rec in json.load(open(fn, encoding='utf-8')).items():
            a = B.get(az); ref = (float(a['szelesseg']), float(a['hosszusag'])) if a and a['szelesseg'] else rec.get('ref')
            d, x, t = dont(rec, tuple(ref) if ref else None)
            sorok[az] = {'allomas_id': az, 'nev': rec['nev'], 'dontes': d, 'szelesseg': f'{x[1]:.6f}' if x else '', 'hosszusag': f'{x[2]:.6f}' if x else '',
                         'talalat': x[0] if x else '', 'tipus': f'{x[3]}/{x[4]}' if x else '', 'tavolsag_a_regi_becslestol_km': f'{t:.1f}' if t is not None else ''}
    os.makedirs(os.path.dirname(TABLA), exist_ok=True)
    with open(TABLA, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=FEJ); w.writeheader(); w.writerows(sorok.values())
    print(collections.Counter(s['dontes'] for s in sorok.values()))

def cmd_beir():
    fn, A = olvas('allomasok'); B = {a['allomas_id']: a for a in A}
    db = 0
    for s in csv.DictReader(open(TABLA, encoding='utf-8-sig')):
        a = B.get(s['allomas_id'])
        if not a or s['dontes'] != 'beirva' or 'a település nevéből becsült' in a['megjegyzes']: continue
        if a['koordinata_becsult'] != 'igen': continue
        # csak a szomszédokból számolt becslést írjuk felül; a kézzel vagy AI-val keresett becsült helyet nem
        if 'hely becsült a vonal szomszédos állomásaiból' not in a['megjegyzes']: continue
        a['szelesseg'], a['hosszusag'] = s['szelesseg'], s['hosszusag']
        m = [x for x in a['megjegyzes'].split('; ') if x and not x.startswith('hely becsült a vonal szomszédos')]
        m.append(JEL % s['talalat'].split(',')[0]); a['megjegyzes'] = '; '.join(m); db += 1
    ir('allomasok', fn, A); print('beírt hely:', db)

def cmd_szabaly(letoltes=None):
    """A névből kapott hely ellenőrzése: középső állomásnál legfeljebb 6 km-re lehet a két szomszédját összekötő szakasztól (és a kerülő ne legyen >1,5-szörös),
    végállomásnál legfeljebb 1,6 × a km-különbség + 4 km-re a szomszédjától (km hiányában 25 km). Ami megbukik, azt elvetjük: a vonal állomásai közti arányos becslés marad."""
    fn, A = olvas('allomasok'); B = {a['allomas_id']: a for a in A}
    _, VA = olvas('vonal_allomasok'); vonalon = collections.defaultdict(list)
    for r in VA: vonalon[r['vonal_szam']].append(r)
    for v in vonalon.values(): v.sort(key=lambda r: float(r['sorrend']))
    km = {}
    if letoltes:
        for r in csv.DictReader(open(os.path.join(letoltes, 'vonal_allomasok.csv'), encoding='utf-8-sig')):
            try: km[(r['vonal'], r['az'])] = float(r['km'])
            except ValueError: pass
    hely = lambda a: (float(a['szelesseg']), float(a['hosszusag']))
    def dseg(p, a, b):
        k = 0.68; ax, ay, bx, by, px, py = a[0], a[1]*k, b[0], b[1]*k, p[0], p[1]*k
        dx, dy = bx-ax, by-ay; L = dx*dx+dy*dy
        t = 0 if L == 0 else max(0, min(1, ((px-ax)*dx+(py-ay)*dy)/L))
        return math.hypot(px-(ax+t*dx), py-(ay+t*dy))*111
    def jo(az, ln):
        """Megbízható horgony = a vonal azon állomása, amelynek a helye nem becsült. Az ellenőrzés a két legközelebbi horgonyhoz képest történik,
        így a szomszédos, szintén névből kapott (és ugyanúgy elcsúszott) helyek nem igazolják egymást."""
        azs = [r['allomas_id'] for r in vonalon[ln]]; i = azs.index(az); P = hely(B[az])
        fix = lambda j: B[azs[j]]['koordinata_becsult'] != 'igen'
        p = next((j for j in range(i-1, -1, -1) if fix(j)), None); n = next((j for j in range(i+1, len(azs)) if fix(j)), None)
        if p is not None and n is not None:
            a, b = hely(B[azs[p]]), hely(B[azs[n]]); L = tav(a, b)
            return dseg(P, a, b) <= 6 + 0.1*L and tav(a, P) + tav(P, b) <= 1.4*L + 8
        q = p if p is not None else n
        if q is None: return True
        return tav(P, hely(B[azs[q]])) <= 3*abs(i-q) + 5
    elvetett = []
    for az, a in B.items():
        if 'a település nevéből becsült' not in a['megjegyzes']: continue
        lines = [ln for ln, v in vonalon.items() if any(r['allomas_id'] == az for r in v)]
        if lines and not any(jo(az, ln) for ln in lines): elvetett.append(az)
    # elvetett állomások: arányos becslés a vonal legközelebbi érvényes állomásai között
    rossz = set(elvetett)
    for az in elvetett:
        ln = next(l for l, v in vonalon.items() if any(r['allomas_id'] == az for r in v))
        azs = [r['allomas_id'] for r in vonalon[ln]]; i = azs.index(az)
        p = next((j for j in range(i-1, -1, -1) if azs[j] not in rossz), None); n = next((j for j in range(i+1, len(azs)) if azs[j] not in rossz), None)
        if p is not None and n is not None:
            t = (i-p)/(n-p); c1, c2 = hely(B[azs[p]]), hely(B[azs[n]]); c = (c1[0]+(c2[0]-c1[0])*t, c1[1]+(c2[1]-c1[1])*t)
        elif p is not None or n is not None: c = hely(B[azs[p if p is not None else n]])
        else: continue
        a = B[az]; a['szelesseg'], a['hosszusag'] = f'{c[0]:.6f}', f'{c[1]:.6f}'
        m = [x for x in a['megjegyzes'].split('; ') if x and 'a település nevéből becsült' not in x]
        m.append('hely becsült a vonal szomszédos állomásaiból; a névből kapott OSM-hely irreálisan messze esett, elvetve'); a['megjegyzes'] = '; '.join(m)
    ir('allomasok', fn, A)
    ossz = sum(1 for a in A if 'a település nevéből becsült' in a['megjegyzes'])
    print('elvetett névből kapott hely:', len(elvetett), '| megmaradt:', ossz)
    for az in elvetett[:60]: print('  ', B[az]['nev'])

def cmd_szetszor(sugar_m=120):
    fn, A = olvas('allomasok'); B = {a['allomas_id']: a for a in A}
    _, VA = olvas('vonal_allomasok'); vonalon = collections.defaultdict(list)
    for r in VA: vonalon[r['vonal_szam']].append(r)
    for v in vonalon.values(): v.sort(key=lambda r: float(r['sorrend']))
    hely = lambda a: (float(a['szelesseg']), float(a['hosszusag']))
    g = collections.defaultdict(list)
    for a in A: g[(round(hely(a)[0], 3), round(hely(a)[1], 3))].append(a)
    mozgatott = 0
    for k, tagok in g.items():
        if len(tagok) < 2: continue
        rogzitett = [a for a in tagok if a['koordinata_becsult'] != 'igen']
        movers = [a for a in tagok if a['koordinata_becsult'] == 'igen']
        if rogzitett: kotveny = hely(rogzitett[0]); 
        else: kotveny = hely(movers[0]); movers = movers[1:]
        for i, a in enumerate(movers, 1):
            irany = None
            for ln, v in vonalon.items():
                azs = [r['allomas_id'] for r in v]
                if a['allomas_id'] not in azs: continue
                p = azs.index(a['allomas_id'])
                for q in sorted(range(len(azs)), key=lambda q: abs(q - p)):
                    if q == p: continue
                    h = hely(B[azs[q]])
                    if tav(h, kotveny) > 0.4: irany = (h[0] - kotveny[0], (h[1] - kotveny[1]) * 0.68); break
                if irany: break
            if not irany: irany = (0.0, 1.0)
            n = math.hypot(*irany) or 1.0
            lat = kotveny[0] + irany[0] / n * (sugar_m * i / 111000.0)
            lon = kotveny[1] + irany[1] / n * (sugar_m * i / 111000.0) / 0.68
            a['szelesseg'], a['hosszusag'] = f'{lat:.6f}', f'{lon:.6f}'
            if 'az egymásra eső állomások egymás mellé téve' not in a['megjegyzes']:
                a['megjegyzes'] = (a['megjegyzes'] + '; ' if a['megjegyzes'] else '') + 'az egymásra eső állomások egymás mellé téve (hely becsült)'
            mozgatott += 1
    ir('allomasok', fn, A); print('szétszórt állomás:', mozgatott)

if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == '--dont': cmd_dont(a[1:])
    elif a == ['--beir']: cmd_beir()
    elif a and a[0] == '--szabaly': cmd_szabaly(a[1] if len(a) > 1 else None)
    elif a == ['--szetszor']: cmd_szetszor()
    else: print(__doc__)
