#!/usr/bin/env python3
"""Becsült helyű állomások keresése az OpenStreetMap kereshetőjével (Nominatim), az állomás neve alapján.

Minden becsült helyű állomásra (koordinata_becsult = igen) egyszer keres, a jelenlegi (becsült) hely körüli ±0,7° területen belül,
így az azonos nevű települések nem keverednek. Csak a nyers találatokat menti el (JSON); a döntést és a beírást a helyek_telepulesbol.py végzi.
Udvarias: másodpercenként legfeljebb 1 kérés, megszakadás után folytatja.

Használat:  python3 eszkozok/osm_helykereso.py KIMENET.json
"""
import csv, json, os, re, sys, time, urllib.parse, urllib.request
ADAT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')

def tisztit(n):
    n = re.sub(r'\(.*?\)', '', n)
    n = re.sub(r'\b(megállóhely|mh\.|állomás|vasútállomás|rakodó|kitérő|elágazás|pu\.|pályaudvar|HÉV|ÁEV|GV|felső|alsó|külső|belső)\b', '', n, flags=re.I)
    return re.sub(r'\s+', ' ', n.replace('-', ' ')).strip()

def kerdes(nev, lat, lon, d=0.7):
    p = {'q': nev, 'format': 'jsonv2', 'limit': 6, 'accept-language': 'hu', 'viewbox': f'{lon-d},{lat+d},{lon+d},{lat-d}', 'bounded': 1}
    u = 'https://nominatim.openstreetmap.org/search?' + urllib.parse.urlencode(p)
    for k in range(4):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'VTT-railway-history-research/1.0 (low volume)'}), timeout=60).read())
        except Exception:
            time.sleep(5 * (k + 1))

def main():
    out = sys.argv[1]
    A = list(csv.DictReader(open(os.path.join(ADAT, 'allomasok.csv'), encoding='utf-8-sig')))
    res = json.load(open(out, encoding='utf-8')) if os.path.exists(out) else {}
    for a in A:
        if a['koordinata_becsult'] != 'igen' or a['allomas_id'] in res: continue
        nm = tisztit(a['nev'])
        r = kerdes(nm, float(a['szelesseg']), float(a['hosszusag'])) if nm else []
        res[a['allomas_id']] = {'nev': a['nev'], 'kereso': nm, 'talalat': [(x['display_name'][:70], float(x['lat']), float(x['lon']), x['category'], x['type']) for x in (r or [])]}
        json.dump(res, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
        time.sleep(1.1)

if __name__ == '__main__': main()
