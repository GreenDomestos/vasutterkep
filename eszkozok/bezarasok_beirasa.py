"""Bezárási dátumok beírása az irodalomkereső javaslatából (bezarasi_datumok_javaslat.csv).
Használat: python3 -I eszkozok/bezarasok_beirasa.py JAVASLAT.csv
Szabályok: csak üres szakasz-bezárást tölt ki (a kézi érték erősebb); a 944 és 961b nem kap bezárást;
a HÉV-átalakítások (254, 254a, 256) csak megjegyzést kapnak; más vonalakkal közös szakaszt nem zár le.
Minden beírt dátumnál a megjegyzésben ott a forrás és a megbízhatóság; a gyenge forrásúak „bizonytalan forrású” jelölést kapnak
(ezt jelöli ki a térkép „Bizonytalan forrású adatok” pipája)."""
import csv, re, sys, collections, os
ALL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'adatok')
def olvas(n):
    p = os.path.join(ALL, n + '.csv'); rows = list(csv.reader(open(p, encoding='utf-8-sig', newline='')))
    return p, rows[0], [dict(zip(rows[0], r)) for r in rows[1:]]
def ir(p, h, rs):
    with open(p, 'w', encoding='utf-8-sig', newline='') as o:
        w = csv.writer(o, lineterminator='\r\n'); w.writerow(h); w.writerows([[r.get(k, '') for k in h] for r in rs])
KIHAGY = {'944', '961b'}; ATALAKITAS = {'254', '254a', '256'}
DAT = re.compile(r'(kb\.\s*)?(\d{4})(?:\.(\d{2})(?:\.(\d{2}))?)?')
def datum(szoveg):
    m = DAT.search(szoveg)
    if not m: return None, False
    kb, y, mo, d = m.groups(); s = y + '.' + (mo + '.' if mo else '') + (d + '.' if d else '')
    return s, bool(kb)
def valaszt(b):
    if 'évek' in b and re.search(r'(\d{4})-es', b): return re.search(r'(\d{4})', b).group(1) + '.', 'évtized'
    parts = [x.strip() for x in b.split(';')]
    if '(személy)' in b: p = next(x for x in parts if '(személy)' in x)
    elif 'határátmenet' in b: p = next((x for x in parts if 'magyar' in x or 'csonka' in x), parts[-1])
    else: p = parts[0]
    s, kb = datum(p); return s, ('kb' if kb else '')
def main(fn):
    jav = {r['vonal']: r for r in csv.DictReader(open(fn, encoding='utf-8-sig'))}
    ps, hs, S = olvas('szakaszok')
    par = collections.defaultdict(set)
    for s in S: par[frozenset((s['honnan_id'], s['hova_id']))].add(s['vonal_szam'])
    zaro = {v for v, r in jav.items() if v not in KIHAGY and v not in ATALAKITAS and r['bezaras']}
    stat = collections.Counter(); vonal_kap = set(); kozos = 0
    for s in S:
        v = s['vonal_szam']; r = jav.get(v)
        if not r: continue
        if v in ATALAKITAS:
            if 'átalakítás' not in s['megjegyzes']:
                s['megjegyzes'] = (s['megjegyzes'] + '; ' if s['megjegyzes'] else '') + 'HÉV-ből villamos lett (átalakítás, nem sima bezárás): ' + r['bezaras'] + '; forrás: Gemini AI-keresés, megbízhatóság: alacsony; bizonytalan forrású; bezárási dátum nem lett beírva'
                stat['átalakítás-megjegyzés'] += 1
            continue
        if v not in zaro or s['bezarasok'].strip() or s['elbontas'].strip(): continue
        if not par[frozenset((s['honnan_id'], s['hova_id']))] <= zaro: kozos += 1; continue
        b = r['bezaras']; d, jel = valaszt(b)
        if not d: continue
        uj = d + ('?' if jel else '') + ' -'
        teher = ''
        if '(teher)' in b:
            t = next((x for x in b.split(';') if '(teher)' in x), ''); td, tj = datum(t)
            if td: teher = d + ('?' if jel else '') + ' - ' + td + ('?' if tj else '')
        s['bezarasok'] = uj
        if teher and not s.get('teher'): s['teher'] = teher
        gyenge = r['megbizhatosag'] == 'alacsony' or jel or 'Gemini' in r['forras']
        m = 'bezárás: ' + b + (' (kb.-ként beírva)' if jel else '') + ' [forrás: ' + r['forras'] + '; megbízhatóság: ' + (r['megbizhatosag'] or 'ismeretlen') + ']' + ('; bizonytalan forrású' if gyenge else '')
        s['megjegyzes'] = (s['megjegyzes'] + '; ' if s['megjegyzes'] else '') + m
        if r['forras'] and r['forras'] not in s['forras']: s['forras'] = (s['forras'] + '; ' if s['forras'] else '') + r['forras']
        if s['ellenorzes_allapot'] in ('', 'nyers'): s['ellenorzes_allapot'] = 'ellenorzendo'
        stat['szakasz'] += 1; vonal_kap.add(v)
        stat['bizonytalan_vonal' if gyenge else 'biztosabb_vonal'] += 0
    ir(ps, hs, S)
    gy = {v for v in vonal_kap if jav[v]['megbizhatosag'] == 'alacsony' or 'Gemini' in jav[v]['forras'] or DAT.search(jav[v]['bezaras']) and 'kb' in jav[v]['bezaras'] or 'évek' in jav[v]['bezaras']}
    print('bezárást kapott vonal:', len(vonal_kap), '| szakasz:', stat['szakasz'], '| ebből bizonytalan forrású vonal:', len(gy), '| közös pálya miatt kihagyott szakasz:', kozos, '| HÉV megjegyzés:', stat['átalakítás-megjegyzés'])
    print('javaslatban:', len(jav), '| nem kapott (kihagyott/üres):', sorted(set(jav) - vonal_kap))
if __name__ == '__main__': main(sys.argv[1])
