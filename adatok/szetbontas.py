"""A régi, egy táblás CSV szétbontása négy táblára:
allomasok.csv, vonalak.csv, vonal_allomasok.csv (melyik állomás melyik vonalon, milyen sorrendben),
szakaszok.csv (két szomszédos állomás közti pályadarab).
Használat: python adatok/szetbontas.py vasut_adatok_javitott.csv adatok/
"""
import csv, collections, re, sys, os

src = sys.argv[1] if len(sys.argv) > 1 else 'vasut_adatok_javitott.csv'
out = sys.argv[2] if len(sys.argv) > 2 else 'adatok'
rows = list(csv.DictReader(open(src, encoding='utf-8-sig')))

def sid(r):
    m = re.search(r'az=([^&]+)', r['forras_link'])
    return m.group(1) if m else re.sub(r'\W+', '_', r['allomas_nev'].lower())

def first(vals):
    for x in vals:
        if x.strip():
            return x
    return ''

def joined(vals):
    seen = []
    for x in vals:
        for part in [p.strip() for p in x.split(' | ')]:
            if part and part not in seen:
                seen.append(part)
    return ' | '.join(seen)

by_station = collections.defaultdict(list)
by_line = collections.defaultdict(list)
for r in rows:
    by_station[sid(r)].append(r)
    by_line[r['vonal_szam']].append(r)

# --- állomások
ST = ['allomas_id', 'nev', 'alternativ_nevek', 'tipus', 'szelesseg', 'hosszusag', 'allomas_nyitas',
      'allomas_epites', 'megjegyzes', 'forras_link', 'wikipedia_cikk', 'wikipedia_vonalok', 'wikipedia_vonal_szamok']
allomasok = []
for k, rs in by_station.items():
    allomasok.append({
        'allomas_id': k, 'nev': rs[0]['allomas_nev'],
        'alternativ_nevek': first(r['allomas_alternativ_nevek'] for r in rs),
        'tipus': first(r['allomas_tipus'] for r in rs),
        'szelesseg': first(r['allomas_koodrinata_szelesseg'] for r in rs),
        'hosszusag': first(r['allomas_koodrinata_hosszusag'] for r in rs),
        'allomas_nyitas': first(r['allomas_nyitas'] for r in rs),
        'allomas_epites': first(r['allomas_epites'] for r in rs),
        'megjegyzes': joined(r['allomas_megjegyzes'] for r in rs),
        'forras_link': rs[0]['forras_link'],
        'wikipedia_cikk': first(r['wikipedia_allomas_cikk'] for r in rs),
        'wikipedia_vonalok': first(r['wikipedia_vonalok'] for r in rs),
        'wikipedia_vonal_szamok': first(r['wikipedia_vonal_szamok'] for r in rs),
    })
station_open = {a['allomas_id']: a['allomas_nyitas'] for a in allomasok}

# --- vonalak
LN = ['vonal_szam', 'vonal_nev', 'wikipedia_vonal_szam', 'wikipedia_vonal_nev']
vonalak = [{'vonal_szam': k, 'vonal_nev': rs[0]['vonal_nev'],
            'wikipedia_vonal_szam': first(r['wikipedia_vonal_szam'] for r in rs),
            'wikipedia_vonal_nev': first(r['wikipedia_vonal_nev'] for r in rs)} for k, rs in by_line.items()]

# --- vonal–állomás kapcsolat (sorrend + a vonalon érvényes állomásadatok)
VA = ['vonal_szam', 'sorrend', 'allomas_id', 'allomas_nev', 'allomas_nyitas_ezen_a_vonalon', 'villamositas',
      'bezaras_intervallum', 'alternativ_nyomvonalon', 'vonal_zar']
SZ = ['vonal_szam', 'sorrend', 'honnan_id', 'hova_id', 'honnan', 'hova', 'epites_kezdete', 'nyitas', 'megjegyzes']
va, sz = [], []
for k, rs in by_line.items():
    for i, r in enumerate(rs, 1):
        own = r['allomas_nyitas']
        va.append({'vonal_szam': k, 'sorrend': i, 'allomas_id': sid(r), 'allomas_nev': r['allomas_nev'],
                   'allomas_nyitas_ezen_a_vonalon': own if own and own != station_open[sid(r)] else '',
                   'villamositas': r['allomas_villamositas'], 'bezaras_intervallum': r['vonal_bezaras_intervallum'],
                   'alternativ_nyomvonalon': r['alternativ_nyomvonalon'], 'vonal_zar': r['vonal_zar']})
    # szakaszok: a mai térkép a két végpont sorának vonal_epites / vonal_nyitas értékéből számol;
    # itt minden szakasz a saját dátumait kapja, végpontonként eltérésnél jelölve.
    for i, (a, b) in enumerate(zip(rs, rs[1:]), 1):
        notes = []
        oa = a['vonal_nyitas'] or a['allomas_nyitas']   # a térkép is így számol: ha nincs vonalnyitás, az állomásé
        ob = b['vonal_nyitas'] or b['allomas_nyitas']
        if a['vonal_epites'] and b['vonal_epites'] and a['vonal_epites'] != b['vonal_epites']:
            notes.append(f"építés: a két végpont eltér ({a['vonal_epites']} / {b['vonal_epites']}), a későbbi került be")
        if oa and ob and oa != ob:
            notes.append(f'nyitás: a két végpont eltér ({oa} / {ob}), a későbbi került be')
        if not (oa and ob):
            # a térkép eddig sem rajzolta ki: üresen hagyjuk, a megjegyzés őrzi a meglévő értéket
            notes.append('nyitás: legalább az egyik végponton hiányzik' + (f' (a másik végpont: {oa or ob})' if (oa or ob) else ''))
        def later(x, y):
            return max([x, y], key=lambda s: s.replace(' ', '')) if x and y else (x or y)
        sz.append({'vonal_szam': k, 'sorrend': i, 'honnan_id': sid(a), 'hova_id': sid(b),
                   'honnan': a['allomas_nev'], 'hova': b['allomas_nev'],
                   'epites_kezdete': later(a['vonal_epites'], b['vonal_epites']),
                   'nyitas': later(oa, ob) if (oa and ob) else '',
                   'megjegyzes': '; '.join(notes)})

os.makedirs(out, exist_ok=True)
for name, fields, data in (('allomasok', ST, allomasok), ('vonalak', LN, vonalak),
                           ('vonal_allomasok', VA, va), ('szakaszok', SZ, sz)):
    with open(os.path.join(out, name + '.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(data)
    print(f'{name}.csv: {len(data)} sor')
