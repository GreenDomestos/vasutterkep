#!/usr/bin/env python3
"""Irreálisan nagy állomásköz javítása egy vonalon (értelmezési szabály, lásd MODSZERTAN.md „Állomásköz-szabály”).

Szabály: két szomszédos állomás között a távolság legfeljebb
    normál vonalon  45 km + 15 km × (lépések száma − 1)
    kisvasúton      20 km +  6 km × (lépések száma − 1)
lehet. Ha ennél nagyobb, akkor a vonal állomásai közül „horgonyt” választunk:
  - a nem becsült helyű állomások, és
  - a településnévből kapott (OSM) helyek (a döntési táblából: irodalom/helyek_telepulesbol.csv, „beirva”).
A szomszédos horgonyok közti túl nagy ugrásnál a névből kapott helyet (nem a megbízható koordinátát) dobjuk el,
a többi állomás helyét pedig a horgonyok között, a sorrend szerint egyenletesen becsüljük.

Használat:
    python eszkozok/vonal_allomasko_javitas.py            # csak kiírja, mit javítana
    python eszkozok/vonal_allomasko_javitas.py --beir     # át is írja az adatok/allomasok.csv-t
"""
import csv, math, os, sys, collections
ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')
NEVBOL = 'a település nevéből becsült'
JEL = 'hely becsült a vonal horgony-állomásai között (állomásköz-szabály)'

def olvas(n):
    with open(os.path.join(ADAT, n + '.csv'), encoding='utf-8-sig', newline='') as f:
        r = csv.DictReader(f); return r.fieldnames, list(r)

def tav(a, b):
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2)); y = math.radians(b[0] - a[0])
    return 6371 * math.hypot(x, y)

def hatar(lepes, kis): return (20 + 6 * (lepes - 1)) if kis else (45 + 15 * (lepes - 1))

def main(beir):
    fn, A = olvas('allomasok'); B = {a['allomas_id']: a for a in A}
    _, VA = olvas('vonal_allomasok'); vonalon = collections.defaultdict(list)
    for r in VA: vonalon[r['vonal_szam']].append(r)
    tabla = {}
    p = os.path.join(ADAT, 'irodalom', 'helyek_telepulesbol.csv')
    if os.path.exists(p):
        for s in csv.DictReader(open(p, encoding='utf-8-sig')):
            if s['dontes'] == 'beirva': tabla[s['allomas_id']] = (float(s['szelesseg']), float(s['hosszusag']), s['talalat'].split(',')[0])
    hely = lambda a: (float(a['szelesseg']), float(a['hosszusag']))
    valtozott = 0
    for ln, v in sorted(vonalon.items()):
        v.sort(key=lambda r: float(r['sorrend'])); azs = [r['allomas_id'] for r in v]
        kis = any('kisvasút' in B[a]['megjegyzes'] for a in azs)
        rossz = any(tav(hely(B[x]), hely(B[y])) > hatar(1, kis) for x, y in zip(azs, azs[1:]))
        if not rossz: continue
        # horgony: pozíció és az, hogy megbízható-e (nem becsült) vagy névből kapott
        kot = {}
        for i, a in enumerate(azs):
            if B[a]['koordinata_becsult'] != 'igen': kot[i] = (hely(B[a]), True)
            elif a in tabla: kot[i] = ((tabla[a][0], tabla[a][1]), False)
        while True:
            ks = sorted(kot); hiba = None
            for x, y in zip(ks, ks[1:]):
                if tav(kot[x][0], kot[y][0]) > hatar(y - x, kis): hiba = (x, y); break
            if not hiba: break
            x, y = hiba; nevbol = [i for i in hiba if not kot[i][1]]
            if not nevbol: print(f'  {ln}: két megbízható állomás között is túl nagy a köz ({B[azs[x]]["nev"]} – {B[azs[y]]["nev"]}), kézi javítás kell'); break
            del kot[nevbol[0] if len(nevbol) == 1 else max(nevbol, key=lambda i: sum(tav(kot[i][0], kot[j][0]) for j in ks if j != i))]
        ks = sorted(kot)
        if len(ks) < 2: continue
        print(f'{ln}: javítás, horgonyok: ' + ', '.join(B[azs[i]]['nev'] for i in ks))
        for i, a in enumerate(azs):
            if i in kot:
                if beir and a in tabla and B[a]['koordinata_becsult'] == 'igen' and not kot[i][1]:
                    B[a]['szelesseg'], B[a]['hosszusag'] = f'{kot[i][0][0]:.6f}', f'{kot[i][0][1]:.6f}'
                    m = [t for t in B[a]['megjegyzes'].split('; ') if t and 'hely becsült a vonal' not in t and 'irreálisan messze' not in t and NEVBOL not in t]
                    m.append(f'hely a település nevéből becsült (OpenStreetMap: {tabla[a][2]})'); B[a]['megjegyzes'] = '; '.join(m); valtozott += 1
                continue
            p_ = max((j for j in ks if j < i), default=None); n_ = min((j for j in ks if j > i), default=None)
            if p_ is None and n_ is None: continue
            if p_ is None or n_ is None: c = kot[p_ if p_ is not None else n_][0]
            else:
                t = (i - p_) / (n_ - p_); c1, c2 = kot[p_][0], kot[n_][0]; c = (c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t)
            print(f'   {B[a]["nev"]}: {B[a]["szelesseg"]},{B[a]["hosszusag"]} -> {c[0]:.6f},{c[1]:.6f}')
            if beir:
                B[a]['szelesseg'], B[a]['hosszusag'] = f'{c[0]:.6f}', f'{c[1]:.6f}'; B[a]['koordinata_becsult'] = 'igen'
                m = [t for t in B[a]['megjegyzes'].split('; ') if t and 'hely becsült a vonal' not in t and 'irreálisan messze' not in t and NEVBOL not in t and 'egymásra eső' not in t]
                m.append(JEL); B[a]['megjegyzes'] = '; '.join(m); valtozott += 1
    if beir:
        with open(os.path.join(ADAT, 'allomasok.csv'), 'w', encoding='utf-8-sig', newline='') as f:
            w = csv.DictWriter(f, fieldnames=fn); w.writeheader(); w.writerows(A)
    print('módosított állomás:', valtozott)

if __name__ == '__main__': main('--beir' in sys.argv)
