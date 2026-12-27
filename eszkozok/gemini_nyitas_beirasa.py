"""Gemini-válaszból származó nyitási dátumok beírása (adatok/irodalom/gemini_nyitasi_datumok.csv).
Csak üres nyitású vonalra/szakaszra ír; a „bizonytalan: igen” sorok „bizonytalan forrású” jelölést kapnak.
A 408-as vonalnál a szakaszonkénti pontos dátumok külön szerepelnek. Használat: python3 -I eszkozok/gemini_nyitas_beirasa.py"""
import csv, os
ALL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')
def olvas(n):
    p = os.path.join(ALL, n + '.csv'); rows = list(csv.reader(open(p, encoding='utf-8-sig', newline='')))
    return p, rows[0], [dict(zip(rows[0], r)) for r in rows[1:]]
def ir(p, h, rs):
    with open(p, 'w', encoding='utf-8-sig', newline='') as o:
        w = csv.writer(o, lineterminator='\r\n'); w.writerow(h); w.writerows([[r.get(k, '') for k in h] for r in rs])
SZAKASZ = {('408', 1): '1970.11.06.?', ('408', 2): '1972.07.08.?'}
J = list(csv.DictReader(open(os.path.join(ALL, 'irodalom', 'gemini_nyitasi_datumok.csv'), encoding='utf-8-sig')))
pv, hv, V = olvas('vonalak'); ps, hs, S = olvas('szakaszok')
jav = {r['vonal']: r for r in J}; n = 0; ns = 0
for v in V:
    r = jav.get(v['vonal_szam'])
    if r and not v['nyitas'].strip(): v['nyitas'] = r['nyitas']; n += 1
for s in S:
    r = jav.get(s['vonal_szam'])
    if not r or s['nyitas'].strip(): continue
    s['nyitas'] = SZAKASZ.get((s['vonal_szam'], int(s['sorrend'])), r['nyitas'])
    uj = 'nyitás: ' + r['nyitas'] + (' (' + r['megjegyzes'] + ')' if r['megjegyzes'] else '') + ' [forrás: ' + ('' if r['forras'].startswith('Gemini-becslés') else 'Gemini AI-keresés: ' if r['bizonytalan'] == 'igen' else 'hu.wikipedia (Gemini-keresés után ellenőrizve): ') + r['forras'] + ']' + ('; bizonytalan forrású' if r['bizonytalan'] == 'igen' else '')
    s['megjegyzes'] = (s['megjegyzes'] + '; ' if s['megjegyzes'] else '') + uj
    s['forras'] = (s['forras'] + '; ' if s['forras'] else '') + (r['forras'] if r['forras'].startswith('Gemini-becslés') else 'Gemini AI-keresés (Dömötör másolta be)' if r['bizonytalan'] == 'igen' else 'hu.wikipedia.org')
    if s['ellenorzes_allapot'] in ('', 'nyers'): s['ellenorzes_allapot'] = 'ellenorzendo'
    ns += 1
ir(pv, hv, V); ir(ps, hs, S); print('vonal:', n, '| szakasz:', ns)
