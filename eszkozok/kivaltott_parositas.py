#!/usr/bin/env python3
"""Régi és új állomás párosítása (adatok/kivaltott.csv: `atugras` = igen, `helyettesito` = az új állomás azonosítója).

A térkép a páros állomások közül a váltás előtt az újat, utána a régit hagyja ki a vonal összekötéséből.
Váltás ideje: a régi állomás bezárása, ennek hiányában az új állomás nyitása. Dátum nélküli párt nem veszünk fel.
Csak mai magyar területen lévő állomások; olyan pár sem kerül be, ahol az új állomásnak ugyanaz a bezárása (a teljes vonal zárt).
Használat (a tároló gyökeréből): python3 eszkozok/kivaltott_parositas.py
"""
import csv, json, collections, os, re
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')
def olvas(n): return list(csv.DictReader(open(os.path.join(R, n), encoding='utf-8-sig', newline='')))
A = {r['allomas_id']: r for r in olvas('allomasok.csv')}
V = olvas('vonal_allomasok.csv')
g = json.load(open(os.path.join(R, 'magyarorszag_hatar.json')))['gyuru']
def hu(la, lo):
    be = False; j = len(g) - 1
    for i in range(len(g)):
        xi, yi = g[i]; xj, yj = g[j]
        if (yi > la) != (yj > la) and lo < (xj - xi) * (la - yi) / (yj - yi) + xi: be = not be
        j = i
    return be
ures = lambda v: not (v or '').strip()
by = collections.defaultdict(list)
for r in V: by[r['vonal_szam']].append(r)
uj = {}
for v, rows in by.items():
    nevek = {A[r['allomas_id']]['nev']: r['allomas_id'] for r in rows if r['allomas_id'] in A}
    for r in rows:
        x = A.get(r['allomas_id'])
        if not x or not x['nev'].endswith(' régi'): continue
        y = nevek.get(x['nev'][:-5])
        if not y: continue
        Y = A[y]
        try: if_hu = hu(float(x['szelesseg']), float(x['hosszusag'])) and hu(float(Y['szelesseg']), float(Y['hosszusag']))
        except ValueError: continue
        if not if_hu: continue
        if ures(x['bezarasok']) and ures(Y['allomas_nyitas']): continue      # nincs váltási dátum
        if not ures(x['bezarasok']) and x['bezarasok'] == Y['bezarasok']: continue
        ev = lambda t: int(re.findall(r'\d{4}', t)[0]) if re.findall(r'\d{4}', t or '') else None
        if ev(x['bezarasok']) and ev(Y['allomas_nyitas']) and ev(Y['allomas_nyitas']) < ev(x['bezarasok']) - 2: continue  # az új már régóta nyitva: nem váltás
        uj[x['allomas_id']] = (y, x['nev'], Y['nev'])
ut = os.path.join(R, 'kivaltott.csv')
sorok = list(csv.DictReader(open(ut, encoding='utf-8', newline='')))
fej = ['tabla', 'kulcs', 'megjegyzes', 'forras', 'atugras', 'helyettesito']
by_kulcs = {(s['tabla'], s['kulcs']): s for s in sorok}
def beallit(xid, yid, megj):
    s = by_kulcs.get(('allomas', xid))
    if not s:
        s = {'tabla': 'allomas', 'kulcs': xid, 'megjegyzes': megj, 'forras': 'vasutallomasok.hu'}
        sorok.append(s); by_kulcs[('allomas', xid)] = s
    s['atugras'] = 'igen'; s['helyettesito'] = yid
for xid, (yid, xn, yn) in uj.items():
    beallit(xid, yid, f'{xn}: régi állomás, az új {yn} váltotta ki')
for xid, (yid, xn, yn) in uj.items():   # az új állomás a váltás előtt nem látszik (sem „épülőként”)
    if ('epules_nelkul_allomas', yid) not in by_kulcs:
        sor = {'tabla': 'epules_nelkul_allomas', 'kulcs': yid, 'megjegyzes': f'{yn}: új állomás, a régi ({xn}) bezárásáig nem látszik', 'forras': 'vasutallomasok.hu'}
        sorok.append(sor); by_kulcs[('epules_nelkul_allomas', yid)] = sor
beallit('oszk', '', '')   # Oszkó: helyettesítő nélkül, a bezárástól átugorja a vonal
with open(ut, 'w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=fej, lineterminator='\n', restval='')
    w.writeheader(); w.writerows(sorok)
print(len(uj), 'pár:', ', '.join(f'{a}→{b[0]}' for a, b in uj.items()))
