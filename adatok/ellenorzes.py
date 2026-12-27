"""Az adatok/ mappa tábláinak ellenőrzése a MODSZERTAN.md szabályai szerint.

Használat:
    python adatok/ellenorzes.py              # összesítő a képernyőre
    python adatok/ellenorzes.py --csv hibak.csv   # minden talált hiba soronként egy CSV-be

Két szint van:
    HIBA        – a térkép rosszul vagy sehogy nem tudja megjeleníteni (pl. hiányzó állomás, lehetetlen dátumsorrend).
                  Ha van ilyen, a szkript 1-es kóddal lép ki, így a GitHub-ellenőrzés pirosra vált.
    FIGYELMEZTETÉS – a szabálynak nem megfelelő, de még olvasható adat (pl. régi dátumformátum).
                  Ezeket a szakemberek fokozatosan javítják.
"""
import csv, os, re, sys, collections

DIR = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- szabályok
DATUM = re.compile(r'^(\d{4})(?:\.(\d{2})(?:\.(\d{2}))?)?\.\??$')   # 1884.07.15.  1884.07.  1884.  (+ ? a végén)
DATUM_EV = re.compile(r'^(\d{4})\??$')                                # 1884  vagy 1884? (pont nélkül is elfogadjuk)
TIPUSOK = {'állomás', 'megállóhely', 'feltételes megállóhely', 'megálló-rakodóhely',
           'szolgálati hely', 'teherpályaudvar', 'ismeretlen',
           'sosem létezett megállóhely'}   # az utóbbi kivétel: terv volt, sosem épült meg
NYOMTAV = {'', 'normál (1435)', 'keskeny (1000)', 'keskeny (760)', 'keskeny (600)', 'széles (1520)', 'egyéb'}
ELLENORZES = {'', 'nyers', 'ellenorzendo', 'ellenorzott'}
MAGYARORSZAG = (45.4, 48.9, 15.8, 23.2)   # tág keret a mai határok körül (déli, északi szélesség, nyugati, keleti hosszúság)
TORTENETI = (44.0, 49.7, 13.5, 27.0)      # a történeti Magyarország tág kerete


def datum(s):
    """Szabályos dátum → (év, hónap, nap, bizonytalan) vagy None."""
    s = s.strip()
    m = DATUM.match(s) or DATUM_EV.match(s)
    if not m:
        return None
    ev = int(m.group(1))
    ho = int(m.group(2)) if m.re is DATUM and m.group(2) else 0
    nap = int(m.group(3)) if m.re is DATUM and m.group(3) else 0
    if not (1800 <= ev <= 2100) or ho > 12 or nap > 31:
        return None
    return (ev, ho, nap, s.endswith('?'))


def sorszam(d, pontossag=3):
    """Összehasonlításhoz. pontossag: 1 = csak év, 2 = év+hónap, 3 = teljes dátum."""
    if not d:
        return None
    return d[0] * 10000 + (d[1] * 100 if pontossag >= 2 else 0) + (d[2] if pontossag >= 3 else 0)


def pontossag(d):
    return 1 if not d[1] else (2 if not d[2] else 3)


def kesobb(a, b):
    """Igaz, ha a biztosan később van, mint b (a kevésbé pontos dátum pontosságán összevetve)."""
    p = min(pontossag(a), pontossag(b))
    return sorszam(a, p) > sorszam(b, p)


def idoszakok(s):
    """'KEZDET - VÉGE | KEZDET - ' → [(kezdet, vége|None)], vagy None, ha nem szabályos."""
    out = []
    for part in [p.strip() for p in s.split('|') if p.strip()]:
        if ' - ' in part or part.endswith(' -'):
            a, _, b = part.partition(' -')
            a, b = a.strip(), b.strip()
        else:
            a, b = part, ''
        da = datum(a)
        db = datum(b) if b else None
        if not da or (b and not db):
            return None
        out.append((da, db))
    return out


# ---------------------------------------------------------------- futtatás
class Riport:
    def __init__(self):
        self.sorok = []

    def __call__(self, szint, tabla, kulcs, mezo, ertek, uzenet):
        self.sorok.append({'szint': szint, 'tabla': tabla, 'kulcs': kulcs, 'mezo': mezo,
                           'ertek': ertek, 'uzenet': uzenet})


def load(nev):
    path = os.path.join(DIR, nev + '.csv')
    if not os.path.exists(path):
        return None
    with open(path, encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def ellenoriz():
    r = Riport()
    HIBA, FIGY = 'HIBA', 'FIGYELMEZTETÉS'
    allomasok, vonalak = load('allomasok'), load('vonalak')
    va, sz = load('vonal_allomasok'), load('szakaszok')

    def datum_mezo(tabla, kulcs, mezo, ertek, megengedett=('nem',)):
        ertek = (ertek or '').strip()
        if not ertek or ertek in megengedett:
            return None
        d = datum(ertek)
        if d is None:
            if re.search(r'\d{4}', ertek):
                r(FIGY, tabla, kulcs, mezo, ertek, 'nem ÉÉÉÉ.HH.NN. formátum')
            else:
                r(HIBA, tabla, kulcs, mezo, ertek, 'nem dátum')
        return d

    def idoszak_mezo(tabla, kulcs, mezo, ertek, nyitas=None):
        ertek = (ertek or '').strip()
        if not ertek:
            return
        p = idoszakok(ertek)
        if p is None:
            r(FIGY, tabla, kulcs, mezo, ertek, 'nem „KEZDET - VÉGE | …” formátum')
            return
        for a, b in p:
            if b and not kesobb(b, a):
                r(HIBA, tabla, kulcs, mezo, ertek, 'az időszak vége nem későbbi a kezdeténél')
            if nyitas and kesobb(nyitas, a):
                r(HIBA, tabla, kulcs, mezo, ertek, 'bezárás a nyitás előtt')

    # --- állomások
    ids = set()
    if allomasok is None:
        r(HIBA, 'allomasok', '', '', '', 'hiányzik az allomasok.csv')
        allomasok = []
    for a in allomasok:
        k = a['allomas_id'].strip()
        if not k:
            r(HIBA, 'allomasok', a.get('nev', ''), 'allomas_id', '', 'üres azonosító')
        elif k in ids:
            r(HIBA, 'allomasok', k, 'allomas_id', k, 'kétszer szereplő azonosító')
        elif not re.match(r'^[a-z0-9_]+$', k):
            r(FIGY, 'allomasok', k, 'allomas_id', k, 'az azonosítóban csak kisbetű, szám és _ lehet')
        ids.add(k)
        if not a.get('nev', '').strip():
            r(HIBA, 'allomasok', k, 'nev', '', 'üres név')
        tip = a.get('tipus', '').strip()
        if tip.startswith('megszűnt ') and tip[9:] in TIPUSOK and ' - ' in (a.get('bezarasok', '').split('|')[-1] or ' - '):
            tip = tip[9:]   # megszűnt, de a dátum nem ismert: megengedett (MODSZERTAN 4.6)
        if a.get('koordinata_becsult') == 'igen':
            r(FIGY, 'allomasok', k, 'koordinata_becsult', '', 'becsült hely (két szomszéd között): pontosítandó')
        if tip and tip not in TIPUSOK:
            r(FIGY, 'allomasok', k, 'tipus', tip, 'nem a típuslista eleme (a „megszűnt” és a „GySEV” külön mezőbe kerül)')
        elif not tip:
            r(FIGY, 'allomasok', k, 'tipus', '', 'üres típus')
        try:
            lat, lon = float(a['szelesseg']), float(a['hosszusag'])
            if not (TORTENETI[0] <= lat <= TORTENETI[1] and TORTENETI[2] <= lon <= TORTENETI[3]):
                r(HIBA, 'allomasok', k, 'szelesseg/hosszusag', f'{lat}, {lon}', 'a koordináta kívül esik a térképen (felcserélt szélesség és hosszúság?)')
            elif not (MAGYARORSZAG[0] <= lat <= MAGYARORSZAG[1] and MAGYARORSZAG[2] <= lon <= MAGYARORSZAG[3]):
                r(FIGY, 'allomasok', k, 'szelesseg/hosszusag', f'{lat}, {lon}', 'a mai országhatáron kívül: ellenőrizendő')
        except (ValueError, KeyError):
            r(HIBA, 'allomasok', k, 'szelesseg/hosszusag', f"{a.get('szelesseg', '')}, {a.get('hosszusag', '')}", 'hiányzó vagy hibás koordináta')
        ep = datum_mezo('allomasok', k, 'allomas_epites', a.get('allomas_epites'))
        ny = datum_mezo('allomasok', k, 'allomas_nyitas', a.get('allomas_nyitas'))
        if ep and ny and kesobb(ep, ny):
            r(HIBA, 'allomasok', k, 'allomas_epites', a['allomas_epites'], 'építés a nyitás után')
        if 'bezarasok' in a:
            idoszak_mezo('allomasok', k, 'bezarasok', a['bezarasok'], ny)
        if a.get('ellenorzes_allapot', '') not in ELLENORZES:
            r(FIGY, 'allomasok', k, 'ellenorzes_allapot', a['ellenorzes_allapot'], 'ismeretlen ellenőrzési állapot')

    # --- vonalak
    vszamok = set()
    for v in vonalak or []:
        k = v['vonal_szam'].strip()
        if k in vszamok:
            r(HIBA, 'vonalak', k, 'vonal_szam', k, 'kétszer szereplő vonalszám')
        vszamok.add(k)
        if v.get('nyomtav', '').strip() not in NYOMTAV:
            r(FIGY, 'vonalak', k, 'nyomtav', v['nyomtav'], 'nem a nyomtávlista eleme')
        for m in ('epites_kezdete', 'nyitas'):
            if m in v:
                datum_mezo('vonalak', k, m, v[m])
        if not v.get('vonal_nev', '').strip():
            r(FIGY, 'vonalak', k, 'vonal_nev', '', 'üres vonalnév')

    # --- vonal–állomás
    sorrend = collections.defaultdict(list)
    for x in va or []:
        k = f"{x['vonal_szam']}/{x['sorrend']}"
        if x['vonal_szam'] not in vszamok:
            r(HIBA, 'vonal_allomasok', k, 'vonal_szam', x['vonal_szam'], 'nincs ilyen vonal a vonalak.csv-ben')
        if x['allomas_id'] not in ids:
            r(HIBA, 'vonal_allomasok', k, 'allomas_id', x['allomas_id'], 'nincs ilyen állomás az allomasok.csv-ben')
        sorrend[x['vonal_szam']].append((int(x['sorrend']), x['allomas_id'], x.get('nyomvonal', '').strip()))
        if 'villamositas' in x:
            datum_mezo('vonal_allomasok', k, 'villamositas', x['villamositas'], megengedett=('nem', '?'))
        if 'bezaras_intervallum' in x:
            idoszak_mezo('vonal_allomasok', k, 'bezaras_intervallum', x['bezaras_intervallum'])
    for vsz, lst in sorrend.items():
        nums = sorted(n for n, *_ in lst)
        if nums != list(range(1, len(nums) + 1)):
            r(HIBA, 'vonal_allomasok', vsz, 'sorrend', '', 'a sorrend nem 1-től folyamatos')

    # --- állomásköz-szabály: két szomszédos állomás között ne legyen irreálisan nagy a távolság
    import math
    koord = {}
    for a in allomasok or []:
        try: koord[a['allomas_id']] = (float(a['szelesseg']), float(a['hosszusag']), 'kisvasút' in a.get('megjegyzes', ''), a['nev'])
        except (ValueError, KeyError): pass
    for vsz, lst in sorrend.items():
        lst = sorted(lst)
        for (_, x, _n1), (_, y, _n2) in zip(lst, lst[1:]):
            if x in koord and y in koord:
                p, q = koord[x], koord[y]
                km = 6371 * math.hypot(math.radians(q[1] - p[1]) * math.cos(math.radians((p[0] + q[0]) / 2)), math.radians(q[0] - p[0]))
                kis = p[2] or q[2]
                if km > (20 if kis else 45):
                    r(FIGY, 'vonal_allomasok', vsz, 'allomas_id', f'{p[3]} – {q[3]}', f'irreálisan nagy állomásköz ({km:.0f} km): valamelyik hely téves (javítás: eszkozok/vonal_allomasko_javitas.py)')

    # --- szakaszok (az üres építés / nyitás a vonal alapértékét követi)
    vonal_ertek = {v['vonal_szam']: v for v in vonalak or []}
    for s in sz or []:
        for m in ('epites_kezdete', 'nyitas'):
            if not s.get(m, '').strip() and vonal_ertek.get(s['vonal_szam'], {}).get(m, '').strip():
                s[m] = vonal_ertek[s['vonal_szam']][m]
    seen = set()
    # szomszédos párok nyomvonalanként: a fő vonal a közös (üres) állomásokon át, egy nyomvonal a közös és a sajátjain át
    szomszedok = collections.defaultdict(set)
    for vsz, lst in sorrend.items():
        lst = sorted(lst)
        for nv in {n for *_, n in lst}:
            sor = [a for _, a, n in lst if n in ('', nv)]
            szomszedok[vsz] |= set(zip(sor, sor[1:]))
    datumos_vonalak = {x['vonal_szam'] for x in (sz or []) if x.get('nyitas', '').strip()}
    for s in sz or []:
        k = f"{s['vonal_szam']}:{s['honnan_id']}-{s['hova_id']}"
        if k in seen:
            r(HIBA, 'szakaszok', k, '', '', 'kétszer szereplő szakasz')
        seen.add(k)
        for m in ('honnan_id', 'hova_id'):
            if s[m] not in ids:
                r(HIBA, 'szakaszok', k, m, s[m], 'nincs ilyen állomás')
        par = (s['honnan_id'], s['hova_id'])
        if szomszedok.get(s['vonal_szam']) and par not in szomszedok[s['vonal_szam']] and par[::-1] not in szomszedok[s['vonal_szam']]:
            r(HIBA, 'szakaszok', k, 'honnan_id/hova_id', '', 'a két állomás nem szomszédos ezen a vonalon (vonal_allomasok)')
        ep = datum_mezo('szakaszok', k, 'epites_kezdete', s.get('epites_kezdete'))
        ny = datum_mezo('szakaszok', k, 'nyitas', s.get('nyitas'))
        if not s.get('nyitas', '').strip() and not s.get('tervezes', '').strip():
            if s['vonal_szam'] in datumos_vonalak:
                r(HIBA, 'szakaszok', k, 'nyitas', '', 'nincs nyitási dátum: a szakasz nem jelenik meg a térképen')
            else:   # az egész vonalnak nincs dátuma: ismeretlen idejű réteg (a térképen pipával, lilán)
                r(FIGY, 'szakaszok', k, 'nyitas', '', 'dátum nélküli vonal: csak a „Dátum nélküli vonalak” pipával látszik (lila)')
        if ep and ny and kesobb(ep, ny):
            r(HIBA, 'szakaszok', k, 'epites_kezdete', s['epites_kezdete'], 'építés a nyitás után')
        if 'villamositas' in s:
            vi = datum_mezo('szakaszok', k, 'villamositas', s['villamositas'])
            if vi and ny and kesobb(ny, vi):
                r(HIBA, 'szakaszok', k, 'villamositas', s['villamositas'], 'villamosítás a nyitás előtt')
        if 'bezarasok' in s:
            idoszak_mezo('szakaszok', k, 'bezarasok', s['bezarasok'], ny)
        if 'elbontas' in s:
            el = datum_mezo('szakaszok', k, 'elbontas', s['elbontas'])
            if el and ny and kesobb(ny, el):
                r(HIBA, 'szakaszok', k, 'elbontas', s['elbontas'], 'elbontás a nyitás előtt')
        if 'eltér' in s.get('megjegyzes', '') or 'hiányzik' in s.get('megjegyzes', ''):
            r(FIGY, 'szakaszok', k, 'megjegyzes', s['megjegyzes'], 'a szétbontáskor megjelölt, ellenőrizendő szakasz')
        if s.get('ellenorzes_allapot', '') not in ELLENORZES:
            r(FIGY, 'szakaszok', k, 'ellenorzes_allapot', s['ellenorzes_allapot'], 'ismeretlen ellenőrzési állapot')
        if s.get('ellenorzes_allapot') == 'ellenorzott' and not s.get('forras', '').strip():
            r(HIBA, 'szakaszok', k, 'forras', '', 'ellenőrzöttnek jelölt szakasz forrás nélkül')
    # --- közös pálya: azonos állomáspár több vonalon, a nem leválasztott sorok adatai egyezzenek
    KOZOS = ('epites_kezdete', 'nyitas', 'villamositas', 'bezarasok', 'elbontas', 'forras', 'ellenorzes_allapot')
    csoport = collections.defaultdict(list)
    for s in sz or []:
        if s.get('kulon_adat', '').strip() != 'igen':
            csoport[tuple(sorted((s['honnan_id'], s['hova_id'])))].append(s)
    for par, ss in csoport.items():
        for m in KOZOS:
            if len(ss) > 1 and m in ss[0] and len({x[m] for x in ss}) > 1:
                r(FIGY, 'szakaszok', '-'.join(par), m, ' / '.join(f"{x['vonal_szam']}: {x[m] or 'üres'}" for x in ss),
                  'közös pálya, de a vonalak adata eltér (egységesítsd, vagy jelöld kulon_adat = igen)')
    # --- dátumváltozatok (a szerkesztő választója): létező sorra, létező forrásra, szabályos dátummal
    if os.path.exists(os.path.join(DIR, 'datum_valtozatok.csv')):
        kulcsok = {
            'allomasok': {a['allomas_id'] for a in allomasok or []},
            'vonal_allomasok': {x['vonal_szam'] + '|' + x['allomas_id'] for x in va or []},
            'szakaszok': {'|'.join((s['vonal_szam'], s['honnan_id'], s['hova_id'])) for s in sz or []},
        }
        forras_id = {f['id'] for f in load('valtozat_forrasok') or []}
        for x in load('datum_valtozatok'):
            t, k = 'datum_valtozatok', f"{x['tabla']}|{x['kulcs']}"
            if x['kulcs'] not in kulcsok.get(x['tabla'], ()):
                r(FIGY, t, k, x['mezo'], x['ertek'], 'nincs ilyen sor a fő táblában (azóta törölték vagy átnevezték)')
            if x['eredet'] not in ('eredeti', 'ai_kereses', 'irodalom'):
                r(HIBA, t, k, 'eredet', x['eredet'], 'ismeretlen eredet')
            if set(filter(None, x['forrasok'].split(';'))) - forras_id:
                r(HIBA, t, k, 'forrasok', x['forrasok'], 'hiányzó forrás-azonosító')
            if x['eredet'] in ('ai_kereses', 'irodalom') and x['mezo'] != 'tipus':
                for d in filter(None, re.split(r'\s*\|\s*|\s+-\s*', x['ertek'])):
                    if d != 'nem' and datum(d) is None:
                        r(HIBA, t, k, x['mezo'], x['ertek'], 'nem szabályos dátum')
    return r.sorok


def main():
    sorok = ellenoriz()
    if '--csv' in sys.argv:
        path = sys.argv[sys.argv.index('--csv') + 1]
        with open(path, 'w', encoding='utf-8-sig', newline='') as f:
            w = csv.DictWriter(f, fieldnames=['szint', 'tabla', 'kulcs', 'mezo', 'ertek', 'uzenet'])
            w.writeheader()
            w.writerows(sorok)
        print(f'{len(sorok)} sor kiírva: {path}')
    osszes = collections.Counter((s['szint'], s['tabla'], s['mezo'], s['uzenet']) for s in sorok)
    for szint in ('HIBA', 'FIGYELMEZTETÉS'):
        tetel = [(k, n) for k, n in osszes.items() if k[0] == szint]
        print(f"\n{szint}: {sum(n for _, n in tetel)} db")
        for (_, tabla, mezo, uzenet), n in sorted(tetel, key=lambda t: -t[1]):
            print(f'  {n:5d}  {tabla}.{mezo}: {uzenet}')
    hibak = [s for s in sorok if s['szint'] == 'HIBA']
    if hibak:
        print('\nPéldák a hibákra:')
        for s in hibak[:15]:
            print(f"  {s['tabla']} {s['kulcs']} {s['mezo']}={s['ertek']!r}: {s['uzenet']}")
    sys.exit(1 if hibak else 0)


if __name__ == '__main__':
    main()
