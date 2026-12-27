#!/usr/bin/env python3
"""A vasutallomasok.hu-ról letöltött adatok (új vonalak és állomásaik) beillesztése az adatok/ táblákba.

Csak ÚJ vonalakat és ÚJ állomásokat ad hozzá; meglévő sort nem módosít. Idempotens: ami már benne van, azt kihagyja.
Minden új sor ellenorzes_allapot = nyers/ellenorzendo. A kikövetkeztetett dátum ?-t kap, a megjegyzésben a forrás.

Használat:
  python3 eszkozok/bovites_import.py --letoltes MAPPA [--vonaldatumok CSV] [--csak-magyar] [--szaraz]
MAPPA: a vasutallomasok_letolto.py kimenete (allomasok.csv, mezok.csv, vonalak.csv, vonal_allomasok.csv).
--vonaldatumok: a vonalak_nyitasi_datumok_javaslat.csv (vonal, wikipedia_cikk, jelolt, bizonyossag).
"""
import argparse, csv, collections, os, re, sys
csv.field_size_limit(10**9)
HON = {'január':1,'február':2,'március':3,'április':4,'május':5,'június':6,'július':7,'augusztus':8,'szeptember':9,'október':10,'november':11,'december':12}
TIPUSOK = {'állomás','megállóhely','feltételes megállóhely','megálló-rakodóhely','szolgálati hely','teherpályaudvar','ismeretlen'}
ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')
FORRAS = 'vasutallomasok.hu (2026.12.26. letöltés)'

def olvas(p): return list(csv.DictReader(open(p, encoding='utf-8-sig')))

def datum(s, bizonytalan=False):
    """'1884.07.15.' / '1931' / '2015. augusztus 20.' -> szabályos '1884.07.15.' alak, vagy ''"""
    s = (s or '').strip().lower().replace('\xa0', ' ')
    m = re.match(r'^(\d{4})\.?\s*(?:(\d{1,2})\.?\s*(?:(\d{1,2})\.?)?|(%s)\s*(\d{1,2})?\.?)?$' % '|'.join(HON), s)
    if not m: return ''
    y = m.group(1); mo = m.group(2) or (str(HON[m.group(4)]) if m.group(4) else ''); d = m.group(3) or m.group(5) or ''
    out = y + '.'
    if mo and 1 <= int(mo) <= 12:
        out += f'{int(mo):02d}.'
        if d and 1 <= int(d) <= 31: out += f'{int(d):02d}.'
    return out + ('?' if bizonytalan else '')

def tipus_tisztit(t):
    """(típus a zárt listából, kisvasút-e, megszűnt-e)"""
    t = (t or '').strip()
    kis = 'kisvasút' in t
    megsz = t.startswith('megszűnt')
    alap = re.sub(r'^megszűnt\s*|kisvasúti\s*', '', t).strip()
    return (alap if alap in TIPUSOK else 'ismeretlen'), kis, megsz

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--letoltes', required=True)
    ap.add_argument('--vonaldatumok'); ap.add_argument('--csak-magyar', action='store_true'); ap.add_argument('--szaraz', action='store_true'); ap.add_argument('--csak-datumos', action='store_true', help='csak azok a vonalak, amelyeknek van nyitási dátuma')
    ap.add_argument('--datum-nelkuliek', help='ide írja a kihagyott, dátum nélküli vonalak listáját (CSV)')
    ap.add_argument('--helyek', help='adatok/irodalom/helyek_telepulesbol.csv: a koordináta nélküli állomások helye a település nevéből (csak a „beirva” sorok)')
    ap.add_argument('--strach', help='JSON: vonal -> [{azs, datum, forras}] (Strach-szakaszok); az ilyen vonalak csak a könyvben datált szakaszaikkal kerülnek be')
    a = ap.parse_args(); D = a.letoltes
    import json
    strach = json.load(open(a.strach, encoding='utf-8')) if a.strach else {}
    S = {r['az']: r for r in olvas(os.path.join(D, 'allomasok.csv'))}
    mezok = collections.defaultdict(dict)
    for m in olvas(os.path.join(D, 'mezok.csv')): mezok[m['az']].setdefault(m['cimke'], m['ertek'])
    vonalak = {r['szam']: r['nev'] for r in olvas(os.path.join(D, 'vonalak.csv'))}
    va = collections.defaultdict(list)
    for r in olvas(os.path.join(D, 'vonal_allomasok.csv')): va[r['vonal']].append((int(r['sorrend']), r['az'], r['km']))
    vd = {}
    if a.vonaldatumok:
        for r in olvas(a.vonaldatumok):
            if r.get('bizonyossag') in ('magas', 'közepes (ellenőrizendő)') and r['legkorabbi_nyitas_jelolt']:
                vd[r['vonal']] = r
    # meglévő táblák
    T = {n: olvas(os.path.join(ADAT, n + '.csv')) for n in ('allomasok', 'vonalak', 'vonal_allomasok', 'szakaszok')}
    H = {n: list(csv.DictReader(open(os.path.join(ADAT, n + '.csv'), encoding='utf-8-sig')).fieldnames) for n in T}
    van_all = {r['allomas_id'] for r in T['allomasok']}; van_vonal = {r['vonal_szam'] for r in T['vonalak']}
    ujak = {n: [] for n in T}
    # becsült koordináták a vonal szomszédaiból (km szerint)
    coord = {az: (float(r['szelesseg']), float(r['hosszusag'])) for az, r in S.items() if r['szelesseg']}
    telep = {}   # település nevéből becsült hely (OSM) a koordináta nélküli állomásokra
    if a.helyek:
        for h in olvas(a.helyek):
            if h['dontes'] == 'beirva' and h['allomas_id'] in S and h['allomas_id'] not in coord:
                telep[h['allomas_id']] = (float(h['szelesseg']), float(h['hosszusag']), h['talalat'].split(',')[0])
    coord_eredeti = dict(coord)
    for az_, t_ in telep.items(): coord[az_] = t_[:2]   # a településből becsült hely támpont a köztes állomások becsléséhez
    becs = {}
    for ln, it in va.items():
        it.sort(); idx = [i for i, (s, az, km) in enumerate(it) if az in coord]
        for i, (s, az, km) in enumerate(it):
            if az in coord or az in becs or not idx: continue
            p = max([j for j in idx if j < i], default=None); n = min([j for j in idx if j > i], default=None)
            def f(x):
                try: return float(x)
                except: return None
            if p is not None and n is not None:
                c1, c2 = coord[it[p][1]], coord[it[n][1]]; k0, k1, k = f(it[p][2]), f(it[n][2]), f(km)
                t = (k - k0) / (k1 - k0) if None not in (k0, k1, k) and k1 > k0 and k0 <= k <= k1 else (i - p) / (n - p)
                becs[az] = (c1[0] + (c2[0]-c1[0])*t, c1[1] + (c2[1]-c1[1])*t)
            else: becs[az] = coord[it[p if p is not None else n][1]]
    uj_all = set(); kihagyott = []
    for ln, nev in vonalak.items():
        if ln in van_vonal or ln not in va: continue
        azs = [az for s, az, km in sorted(va[ln]) if az in S and S[az]['nev'].strip() and (az in coord or az in telep or az in becs or az in van_all)]   # koordináta nélküli állomás kimarad
        szt = strach.get(ln)
        pardat = {}   # (x, y) -> (dátum, forrás) a könyvből
        if szt:
            for sp in szt:
                for x, y in zip(sp['azs'], sp['azs'][1:]): pardat[(x, y)] = (sp['datum'], sp['forras'])
            azs = [az for az in azs if any(az in sp['azs'] for sp in szt)]
        if not azs: continue
        if a.csak_magyar:
            kulf = sum(1 for az in azs if S[az]['orszag']); 
            if kulf > 0.4 * len(azs): continue
        kis = sum(1 for az in azs if 'kisvasút' in S[az]['tipus']) > 0.5 * len(azs)
        j = vd.get(ln); wiki = (j or {}).get('wikipedia_cikk', '')
        if a.csak_datumos and not j and not szt:
            kihagyott.append([ln, nev, len(azs)]); continue
        nyit = datum(j['legkorabbi_nyitas_jelolt'], True) if j else ''
        nyit_vonal = nyit or (datum(min(sp['datum'] for sp in szt).replace('-', '.')) if szt else '')
        ujak['vonalak'].append({'vonal_szam': ln, 'vonal_nev': nev, 'nyomtav': 'egyéb' if kis else '', 'wikipedia_vonal_szam': '',
                                'wikipedia_vonal_nev': wiki, 'epites_kezdete': '', 'nyitas': nyit_vonal})
        for k, az in enumerate(azs, 1):
            ujak['vonal_allomasok'].append({'vonal_szam': ln, 'sorrend': k, 'allomas_id': az, 'allomas_nev': S[az]['nev'],
                'allomas_nyitas_ezen_a_vonalon': '', 'bezaras_intervallum': '', 'nyomvonal': '', 'vonal_zar': ''})
            if az not in van_all and az not in uj_all:
                uj_all.add(az); r = S[az]; tip, kk, megsz = tipus_tisztit(r['tipus'])
                zar = datum(mezok[az].get('Megszűnés dátuma', ''))
                if megsz and not zar: tip_ki = 'megszűnt ' + tip
                else: tip_ki = tip
                c = coord.get(az) or becs.get(az)
                megj = []
                if az in telep: megj.append('hely a település nevéből becsült (OpenStreetMap: %s)' % telep[az][2])
                elif az in becs and az not in coord_eredeti: megj.append('hely becsült a vonal szomszédos állomásaiból (km szerint)')
                if kk: megj.append('kisvasúti állomás')
                if r['orszag']: megj.append('ország: ' + r['orszag'])
                ujak['allomasok'].append({'allomas_id': az, 'nev': r['nev'], 'alternativ_nevek': r['alt_nevek'].replace('\n', ' ').strip(),
                    'tipus': tip_ki, 'uzemelteto': '', 'szelesseg': f'{c[0]:.6f}' if c else '', 'hosszusag': f'{c[1]:.6f}' if c else '',
                    'koordinata_becsult': 'igen' if ((az in becs or az in telep) and az not in coord_eredeti) else '',
                    'allomas_nyitas': datum(mezok[az].get('Megnyitás dátuma', '')), 'allomas_epites': '', 'bezarasok': zar,
                    'megjegyzes': '; '.join(megj), 'forras_link': f'http://www.vasutallomasok.hu/allomas.php?az={az}', 'forras': FORRAS,
                    'wikipedia_cikk': '', 'wikipedia_vonalak': '', 'wikipedia_vonal_szamok': '', 'ellenorzes_allapot': 'nyers', 'ellenorizte': '', 'modositva': '2026.12.26.'})
        for k in range(len(azs) - 1):
            x, y = azs[k], azs[k + 1]
            if x == y: continue
            nyi, megj = '', []
            kony = pardat.get((x, y))
            if szt and not kony: continue   # a könyv által nem datált szakasz nem kerül be
            if kony:
                nyi = kony[0]; megj.append('nyitás: ' + kony[1])
            elif nyit:
                nyi = nyit; megj.append('nyitás kikövetkeztetve a vonal nyitásából (hu.wikipedia: %s); szakaszonként eltérhet' % wiki)
            ujak['szakaszok'].append({'vonal_szam': ln, 'sorrend': k + 1, 'honnan_id': x, 'hova_id': y, 'honnan': S[x]['nev'], 'hova': S[y]['nev'],
                'epites_kezdete': '', 'nyitas': nyi, 'villamositas': '', 'bezarasok': '', 'elbontas': '', 'kulon_adat': '',
                'megjegyzes': '; '.join(megj), 'forras': (FORRAS + '; ' + kony[1]) if kony else FORRAS + ('; hu.wikipedia.org' if nyit else ''), 'ellenorzes_allapot': 'ellenorzendo' if (nyit or kony) else 'nyers', 'ellenorizte': '', 'modositva': '2026.12.26.'})
    if a.datum_nelkuliek:
        with open(a.datum_nelkuliek, 'w', newline='', encoding='utf-8-sig') as f:
            w = csv.writer(f); w.writerow(['vonal', 'nev', 'allomasok_szama']); w.writerows(kihagyott)
    print('kihagyott (dátum nélküli) vonal:', len(kihagyott))
    print({n: len(v) for n, v in ujak.items()}, 'dátumos vonal:', sum(1 for v in ujak['vonalak'] if v['nyitas']))
    if a.szaraz: return
    for n in T:
        with open(os.path.join(ADAT, n + '.csv'), 'a', newline='', encoding='utf-8') as f:
            w = csv.DictWriter(f, fieldnames=H[n]); w.writerows([{k: r.get(k, '') for k in H[n]} for r in ujak[n]])

if __name__ == '__main__': main()
