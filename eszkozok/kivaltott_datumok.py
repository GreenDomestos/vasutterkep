#!/usr/bin/env python3
"""Régi–új állomáspárok dátumainak egységesítése (adatok/kivaltott.csv: atugras = igen, helyettesito).

Elv: az új állomás akkor nyílik, amikor a régi bezár.
- Ha a régi állomásnak van bezárása, az új állomás nyitása ugyanez (azon a vonalon, ahol mindkettő áll;
  ha az új állomás csak egy vonalon áll, az állomás saját nyitása is).
- Ha a régi állomásnak nincs bezárása, de az új állomásnak van nyitása, a régi bezárása az új nyitása.
Kézzel megadott, biztos dátumok: MANUALIS. Használat: python3 eszkozok/kivaltott_datumok.py [--ir]
"""
import csv, os, re, sys
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')
MANUALIS = {   # régi állomás → (új állomás, váltás dátuma): forrás: Dömötör (1977. április 16-án megnyílt a jelenlegi Biatorbágy állomás)
    'biar': ('biat', '1977.04.16.'),
}
def tolt(n):
    with open(os.path.join(R, n + '.csv'), encoding='utf-8-sig', newline='') as f:
        return list(csv.reader(f))
def ment(n, sorok):
    with open(os.path.join(R, n + '.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        csv.writer(f, lineterminator='\r\n').writerows(sorok)
def tabla(sorok): return sorok[0], [dict(zip(sorok[0], r)) for r in sorok[1:]]
def elso(t):
    m = re.match(r'\s*(\d{4}(?:\.\d{1,2}(?:\.\d{1,2})?)?\.?\??)', t or '')
    return m.group(1) if m else ''

ir = '--ir' in sys.argv
al_s = tolt('allomasok'); va_s = tolt('vonal_allomasok')
ah, A = tabla(al_s); vh, V = tabla(va_s)
Ai = {r['allomas_id']: r for r in A}
par = {}
with open(os.path.join(R, 'kivaltott.csv'), encoding='utf-8', newline='') as f:
    for k in csv.DictReader(f):
        if k['tabla'] == 'allomas' and k['atugras'] == 'igen' and k['helyettesito']:
            par[k['kulcs']] = k['helyettesito']
for x, (y, t) in MANUALIS.items(): par[x] = y
vonalak = lambda i: {r['vonal_szam'] for r in V if r['allomas_id'] == i}
valt = 0
for x, y in par.items():
    X, Y = Ai[x], Ai[y]
    T = MANUALIS[x][1] if x in MANUALIS else (elso(X['bezarasok']) or elso(Y['allomas_nyitas']))
    if not T: continue
    kozos = vonalak(x) & vonalak(y)
    egyedul = len(vonalak(y)) == 1
    uzenet = []
    if x in MANUALIS or not elso(X['bezarasok']):
        X['bezarasok'] = T + ' -'; uzenet.append('régi bezárása ← ' + T)
    if elso(Y['allomas_nyitas']) != T and egyedul:
        if Y['allomas_nyitas']: uzenet.append('új nyitása ' + Y['allomas_nyitas'] + ' → ' + T)
        else: uzenet.append('új nyitása ← ' + T)
        Y['allomas_nyitas'] = T
    for r in V:
        if r['allomas_id'] == y and r['vonal_szam'] in kozos and r['allomas_nyitas_ezen_a_vonalon'] != T:
            r['allomas_nyitas_ezen_a_vonalon'] = T; uzenet.append('új nyitása a ' + r['vonal_szam'] + '. vonalon ← ' + T)
    if uzenet:
        valt += 1
        print(f"{X['nev']} → {Y['nev']}: " + '; '.join(uzenet))
if ir:
    ment('allomasok', [ah] + [[r[h] for h in ah] for r in A])
    ment('vonal_allomasok', [vh] + [[r[h] for h in vh] for r in V])
    print('Beírva.')
else:
    print('(próba: nem írtam be; --ir kapcsolóval ír)')
