#!/usr/bin/env python3
"""A határon túli Wikipédiákból kiolvasott nyitási dátumok beírása a már felvett, dátum nélküli vonalakra.

Bemenet: adatok/irodalom/kulfoldi_wikipedia_datumok.csv (vonal, nyelv, cikk, nyitas_jelolt, bizonyossag, mondat).
Csak ÜRES nyitási dátumot tölt ki (vonalak.nyitas és a vonal üres szakaszainak nyitas mezője); meglévő dátumot
(könyv, magyar Wikipédia, kézi javítás) soha nem ír felül. A beírt dátum ?-t kap, a megjegyzésben és a forrásban
a cikk neve áll, az állapot ellenorzendo. Idempotens.
Használat: python3 eszkozok/kulfoldi_datumok_beirasa.py [--szaraz]
"""
import csv, os, re, sys, collections
csv.field_size_limit(10**9)
ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')

def olvas(n):
    f = open(os.path.join(ADAT, n), encoding='utf-8-sig', newline=''); r = csv.DictReader(f); return list(r), list(r.fieldnames)

def iro(n, rows, hdr):
    with open(os.path.join(ADAT, n), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.DictWriter(f, fieldnames=hdr); w.writeheader(); w.writerows(rows)

def szabalyos(d):
    m = re.match(r'^(\d{4})(?:\.(\d{2})(?:\.(\d{2}))?)?\.?$', d.strip())
    if not m: return ''
    return d.strip().rstrip('.') + '.' + '?'

def main():
    szaraz = '--szaraz' in sys.argv
    P = {r['vonal']: r for r in olvas('irodalom/kulfoldi_wikipedia_datumok.csv')[0]}
    V, hv = olvas('vonalak.csv'); S, hs = olvas('szakaszok.csv')
    kapott = collections.Counter(); szak = 0; kihagy = collections.Counter()
    for v in V:
        p = P.get(v['vonal_szam'])
        if not p: continue
        if v['nyitas'].strip(): kihagy['már van dátuma'] += 1; continue
        d = szabalyos(p['nyitas_jelolt'])
        if not d: kihagy['dátum nem szabályos'] += 1; continue
        v['nyitas'] = d; kapott[p['orszag']] += 1; p['_ok'] = 1
    for s in S:
        p = P.get(s['vonal_szam'])
        if not p or not p.get('_ok') or s['nyitas'].strip(): continue
        s['nyitas'] = szabalyos(p['nyitas_jelolt'])
        s['megjegyzes'] = (s['megjegyzes'] + '; ' if s['megjegyzes'] else '') + f"nyitás kikövetkeztetve a vonal nyitásából ({p['nyelv']}.wikipedia: {p['cikk']}); szakaszonként eltérhet"
        s['forras'] = (s['forras'] + '; ' if s['forras'] else '') + f"{p['nyelv']}.wikipedia.org: {p['cikk']}"
        s['ellenorzes_allapot'] = 'ellenorzendo'; s['modositva'] = '2026.12.27.'; szak += 1
    print('vonal új dátummal, országonként:', dict(kapott), 'összesen', sum(kapott.values()), '| szakasz:', szak, '| kihagyva:', dict(kihagy))
    if not szaraz: iro('vonalak.csv', V, hv); iro('szakaszok.csv', S, hs)

if __name__ == '__main__': main()
