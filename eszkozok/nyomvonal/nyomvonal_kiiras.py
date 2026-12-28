#!/usr/bin/env python3
"""A nyomvonal_kereso.py eredményéből a térképnek való, tömör fájl (nyomvonalak.js) készítése.

Csak az kerül bele valódi nyomvonalként, ami átment az ellenőrzésen; a gyanús szakasz légvonal marad.
Használat:  python3 nyomvonal_kiiras.py KERESO.json KIMENET.js [vonalszám,vonalszám…]
"""
import csv, json, math, os, sys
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
            if not v or not a or a['koordinata_becsult'] != 'igen': continue
            d = tav(q[n], (float(a['szelesseg']), float(a['hosszusag'])))
            if d <= 2500 and (k not in ki or d < ki[k][2]): ki[k] = [round(q[n][0], 5), round(q[n][1], 5), round(d), int(k in HELYEK)]
    return ki

ki = {}; ellent = []; utana = []
for n, r in enumerate(sorok):
    if csak and r['vonal'] not in csak: continue
    if r['elteres'] == 'nalunk_bezart_osm_elo' and not r['jelzes']: ellent.append(f"{r['vonal']}|{r['a']}|{r['b']}")
    if 'utana' in r:      # a közbülső állomások bezárása óta ezen a pályán jár a vonat
        u = r['utana']; utana.append([u['datum'], u['nev'], [f"{x['vonal']}|{x['a']}|{x['b']}" for x in sorok[n:n + u['db']]], [[v, kodol(egyszerusit(q))] for v, q in u['darabok']]])
    if r['jegy'] in ('nincs', 'kihagy'): ki[f"{r['vonal']}|{r['a']}|{r['b']}"] = [r['jegy']]
    elif r['jegy'] == 'legvonal' or r['jelzes']:      # marad a légvonal; a megszűnt vonalnál ez rendben van
        ki[f"{r['vonal']}|{r['a']}|{r['b']}"] = ['regi' if not r['nyitott'] else r['jelzes'][0] if r['jelzes'] else '']
    else:
        ki[f"{r['vonal']}|{r['a']}|{r['b']}"] = [[v or ('' if r['nyitott'] else 'r'), kodol(egyszerusit(q))] for v, q in r['darabok']]
with open(sys.argv[2], 'w', encoding='utf-8') as f:
    f.write('/* Valódi nyomvonalak. © OpenStreetMap közreműködők, licenc: ODbL 1.0 (https://www.openstreetmap.org/copyright).\n'
            '   Gép írja: eszkozok/nyomvonal/. E = mai pálya, F = felhagyott pálya, üres = becsült egyenes, r = ugyanez megszűnt vonalon; pontok nélkül: marad a légvonal. */\n')
    f.write('window.VTT_NYOMVONALAK = ' + json.dumps(ki, ensure_ascii=False, separators=(',', ':')) + ';\n')
    f.write('/* Nálunk bezárt, az OpenStreetMap szerint ma is élő pálya: lehet, hogy a mai vonalat követi a régi helyett. */\n')
    f.write('window.VTT_NYOMVONAL_ELLENTMONDAS = ' + json.dumps(ellent, ensure_ascii=False, separators=(',', ':')) + ';\n')
    f.write('/* Becsült helyű állomások a megtalált sínre igazítva: [szélesség, hosszúság, eltolás méterben, 1 = forrásból ismert hely] */\n')
    f.write('window.VTT_NYOMVONAL_ALLOMASOK = ' + json.dumps(igazitott([r for r in sorok if not csak or r['vonal'] in csak]), separators=(',', ':')) + ';\n')
    f.write('/* Időfüggő nyomvonal: [mettől, név, a kiváltott szakaszok, a mai pálya] */\n')
    f.write('window.VTT_NYOMVONAL_UTANA = ' + json.dumps(utana, ensure_ascii=False, separators=(',', ':')) + ';\n')
