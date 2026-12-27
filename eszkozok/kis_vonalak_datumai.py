#!/usr/bin/env python3
"""A dátum nélküli (kis) magyar vonalak nyitási dátumának beírása az adatok/ táblákba.

Bemenet: adatok/irodalom/kis_vonalak_wikipedia.csv (vonal, nyitas, wikipedia_cikk, mi_alapjan, konyv_oldal): a Frisnyák-krónikából (ha van konyv_oldal; a könyv az elsődleges)
és a magyar Wikipédiából kiolvasott dátumok, forrásmegjelöléssel. Csak olyan vonalat tölt ki, amelynek még nincs nyitási dátuma (meglévő dátumot nem ír át).
A dátum a vonal minden, még üres nyitású szakaszára kerül; a sor `ellenorzendo` állapotú, a megjegyzésben a forrás áll.
Idempotens: másodszor futtatva nem változtat semmit.

Használat:  python3 eszkozok/kis_vonalak_datumai.py [--szaraz]
"""
import csv, os, sys
ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')

def olvas(n):
    with open(os.path.join(ADAT, n + '.csv'), encoding='utf-8-sig', newline='') as f:
        r = csv.DictReader(f); return r.fieldnames, list(r)

def ir(n, fn, sorok):
    with open(os.path.join(ADAT, n + '.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fn); w.writeheader(); w.writerows(sorok)

def main():
    szaraz = '--szaraz' in sys.argv
    _, forras = olvas('irodalom/kis_vonalak_wikipedia')
    fv, vonalak = olvas('vonalak'); fs, szakaszok = olvas('szakaszok')
    V = {v['vonal_szam']: v for v in vonalak}
    db_v = db_s = 0
    for f in forras:
        v = V.get(f['vonal'])
        if not v or v['nyitas'].strip(): continue
        v['nyitas'] = f['nyitas']
        if not v.get('wikipedia_vonal_nev') and f['wikipedia_cikk']: v['wikipedia_vonal_nev'] = f['wikipedia_cikk']
        db_v += 1
        for s in szakaszok:
            if s['vonal_szam'] != f['vonal'] or s['nyitas'].strip(): continue
            s['nyitas'] = f['nyitas']
            if f.get('konyv_oldal'):   # könyv > Wikipédia
                kv = 'Frisnyák Zsuzsa: A magyarországi közlekedés krónikája 1750–2000, Bp. 2001, %s. o.' % f['konyv_oldal']
                s['megjegyzes'] = 'nyitás kikövetkeztetve a vonal nyitásából (%s); szakaszonként eltérhet' % f['mi_alapjan']
                s['forras'] = 'vasutallomasok.hu (2026.12.26. letöltés); nyitas: ' + kv
            else:
                s['megjegyzes'] = 'nyitás kikövetkeztetve a vonal nyitásából (hu.wikipedia: %s; %s); szakaszonként eltérhet' % (f['wikipedia_cikk'], f['mi_alapjan'])
                s['forras'] = 'vasutallomasok.hu (2026.12.26. letöltés); hu.wikipedia.org: ' + f['wikipedia_cikk']
            s['ellenorzes_allapot'] = 'ellenorzendo'
            db_s += 1
    print('dátumot kapott vonal:', db_v, '| szakasz:', db_s)
    if szaraz: return
    ir('vonalak', fv, vonalak); ir('szakaszok', fs, szakaszok)

if __name__ == '__main__': main()
