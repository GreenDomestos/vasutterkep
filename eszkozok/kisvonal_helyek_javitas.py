#!/usr/bin/env python3
"""Kézi helyjavítások néhány kisvasúti vonalon (a helyek így is becsültek maradnak: koordinata_becsult = igen, a térképen kérdőjel jelzi).

491  Szerencs–Prügy: a km-ből számolt becslés hol délre, hol északra ugrált; a közbülső állomások most egyenletesen a két megbízható végpont között vannak.
410  Cegléd–Tiszajenő: a ceglédi állomások a város keleti szélére torlódtak; Cegléd KCK a ceglédi vasútállomás (OpenStreetMap) helyére került,
     a következő hat a hely és Nyilas között egyenletesen.
484  Szeghalom–Cserepes: a km-ből és két téves településnév-találatból (Újtelep) számolt helyek oda-vissza ugráltak; Szeghalom és Kertészsziget között egyenletes.
486  Gyula–Bélzerind: a gyulai városi megállók (Törvényszék … Köröshíd) 7 km-rel nyugatabbra, Gyulától elfelé kerültek; Gyula és Gyulavári között egyenletes.
450b Kapuvár–Tőzeggyár: az Osli elágazás a településnévből északra, messze eltért az útvonaltól; a két szomszédja között becsüljük.

Használat: python eszkozok/kisvonal_helyek_javitas.py   (átírja az adatok/allomasok.csv-t)
"""
import csv, os
ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')
JEL = 'hely becsült: kézi javítás a vonal végpontjai között (kisvasúti helyjavítás)'

def fel(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)

with open(os.path.join(ADAT, 'allomasok.csv'), encoding='utf-8-sig', newline='') as f:
    r = csv.DictReader(f); fn = r.fieldnames; A = list(r)
B = {a['allomas_id']: a for a in A}
h = lambda i: (float(B[i]['szelesseg']), float(B[i]['hosszusag']))

def beir(i, c):
    a = B[i]; a['szelesseg'], a['hosszusag'] = f'{c[0]:.6f}', f'{c[1]:.6f}'; a['koordinata_becsult'] = 'igen'
    m = [t for t in a['megjegyzes'].split('; ') if t and 'hely becsült' not in t and 'település nevéből' not in t and 'egymásra eső' not in t]
    m.append(JEL); a['megjegyzes'] = '; '.join(m)

def egyenletes(azs):
    a, b = h(azs[0]), h(azs[-1])
    for k, i in enumerate(azs[1:-1], 1): beir(i, fel(a, b, k / (len(azs) - 1)))

egyenletes(['sznc', 'wrsm', 'wkng', 'wcgr', 'wurr', 'wpra'])
beir('wceg', (47.182470, 19.807437))
egyenletes(['wceg', 'wcev', 'wceb', 'wcek', 'wbed', 'wdoz', 'wcei', 'wnyl'])
egyenletes(['wkae', 'wose', 'wktf'])
egyenletes(['szgh', 'wkiu', 'wjou', 'wtem', 'wtuz', 'wsat', 'waju', 'wutk', 'wutp', 'wkad', 'wblk', 'wpfi', 'wtov', 'wkrs', 'waks', 'wkrz'])
egyenletes(['gyul', 'wtrv', 'wkms', 'wksg', 'wkrh', 'wkri', 'wglb', 'wprm', 'wkhi', 'wgyi'])
with open(os.path.join(ADAT, 'allomasok.csv'), 'w', encoding='utf-8-sig', newline='') as f:
    w = csv.DictWriter(f, fieldnames=fn); w.writeheader(); w.writerows(A)
print('kész')
