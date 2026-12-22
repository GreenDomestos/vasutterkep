"""Gépi átállás a MODSZERTAN.md szabályaira (egyszer futtatandó).

Mit csinál:
  1. Új oszlopok: allomasok (uzemelteto, bezarasok, forras, ellenorzes_allapot, ellenorizte, modositva),
     szakaszok (villamositas, bezarasok, elbontas, forras, ellenorzes_allapot, ellenorizte, modositva).
  2. Dátumok ÉÉÉÉ.HH.NN. formára (1884 → 1884., „2009. december 13” → 2009.12.13.).
  3. Bezárási időszakok „KEZDET - VÉGE | …” formára („Végleg megszűnt” → üres vége).
  4. Állomástípus: „(GySEV)” → uzemelteto; „megszűnt …” előtag le, ha az állomásnak van bezárási dátuma,
     ami máig tart; „megszűnt: 1968” → bezárás 1968.
  5. Ha egy állomás minden vonalán ugyanaz a bezárás, az állomás bezárása lesz (allomasok.bezarasok).
  6. Szakasz bezárása: ha a két végpont bezárása azonos, a szakasz kapja meg.
  7. Szakasz villamosítása: ha mindkét végponton van dátum, a legrégebbi (2026.12.22-től; korábban a későbbi).
  8. Gépi kitöltési hibák: évről évre léptetett dátumsorok és a nyitás utáni építési dátumok.
Amit nem tud eldönteni, azt változatlanul hagyja, és a kézi teendők listájára írja.

Használat: python adatok/atallas.py [kezi_teendok.csv]
"""
import csv, os, re, sys, collections

DIR = os.path.dirname(os.path.abspath(__file__))
MA = '2026.12.21.'
HONAP = {'január': 1, 'február': 2, 'március': 3, 'április': 4, 'május': 5, 'június': 6, 'július': 7,
         'augusztus': 8, 'august': 8, 'szeptember': 9, 'október': 10, 'november': 11, 'december': 12}
DATUM_OK = re.compile(r'^\d{4}\.(\d{2}\.(\d{2}\.)?)?\??$')
TIPUSOK = {'állomás', 'megállóhely', 'feltételes megállóhely', 'megálló-rakodóhely', 'szolgálati hely', 'teherpályaudvar'}

kezi = []   # (tabla, kulcs, mezo, ertek, teendo)


def load(nev):
    with open(os.path.join(DIR, nev + '.csv'), encoding='utf-8-sig', newline='') as f:
        r = csv.DictReader(f)
        return list(r.fieldnames), list(r)


def save(nev, fejlec, sorok):
    with open(os.path.join(DIR, nev + '.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fejlec)
        w.writeheader()
        w.writerows(sorok)


def oszlop_be(fejlec, uj, utana=None):
    if uj in fejlec:
        return
    fejlec.insert(fejlec.index(utana) + 1 if utana in fejlec else len(fejlec), uj)


def datum(s):
    """Szabályos alakra hoz egy dátumot; None, ha nem sikerül."""
    s = s.strip()
    if not s:
        return ''
    if DATUM_OK.match(s):
        return s
    m = re.match(r'^(\d{4})(\?)?$', s)
    if m:
        return m[1] + '.' + (m[2] or '')
    m = re.match(r'^(\d{4})\.(\d{2})\.(\d{2})$', s)
    if m:
        return s + '.'
    m = re.match(r'^(\d{4})\.?\s*([a-záéíóöőúüű]+)\.?(?:\s*(\d{1,2})\.?)?$', s, re.I)
    if m and m[2].lower() in HONAP:
        out = f'{m[1]}.{HONAP[m[2].lower()]:02d}.'
        return out + (f'{int(m[3]):02d}.' if m[3] else '')
    return None


def idoszakok(s):
    """Bezárási cella szabályos alakra, ugyanúgy darabolva, ahogy a térkép teszi; None, ha nem sikerül."""
    s = s.strip()
    if not s:
        return ''
    reszek = [p.strip() for x in s.split('|') for p in re.split(r',\s*(?=\d{4}|V[eé]gleg\s+megszűnt)', x, flags=re.I)]
    out = []
    for p in filter(None, reszek):
        if ' - ' in p:
            a, b = p.split(' - ', 1)
        else:
            a, b = p, ''
        vegleg = re.search(r'v[eé]gleg\s+megszűnt', a + b, re.I)
        a = re.sub(r'v[eé]gleg\s+megszűnt', '', a, flags=re.I).strip()
        b = '' if vegleg else b.strip()
        da, db = datum(a), datum(b)
        if not da or db is None:
            return None
        out.append(f'{da} - {db}' if db else da)
    return ' | '.join(out)


def ev_ho(d):
    m = re.match(r'^(\d{4})\.(?:(\d{2})\.)?', d or '')
    return (int(m[1]), int(m[2] or 1)) if m else None


def utolso_nyitott_vegu(bez):
    """Igaz, ha az utolsó bezárási időszaknak nincs vége (máig zárva)."""
    return bool(bez) and ' - ' not in bez.split(' | ')[-1]


def jelol(sor, megj):
    sor['ellenorzes_allapot'] = 'ellenorzendo'
    sor['modositva'] = MA
    sor['megjegyzes'] = '; '.join(x for x in [sor.get('megjegyzes', '').strip(), 'gépi javítás: ' + megj] if x)


def main():
    stat = collections.Counter()
    fa, allomasok = load('allomasok')
    fv, vonalak = load('vonalak')
    fva, va = load('vonal_allomasok')
    fs, szakaszok = load('szakaszok')

    for uj, utana in (('koordinata_becsult', 'hosszusag'), ('uzemelteto', 'tipus'), ('bezarasok', 'allomas_epites'), ('forras', 'forras_link'),
                      ('ellenorzes_allapot', None), ('ellenorizte', None), ('modositva', None)):
        oszlop_be(fa, uj, utana)
    for uj, utana in (('villamositas', 'nyitas'), ('bezarasok', 'villamositas'), ('elbontas', 'bezarasok'), ('kulon_adat', 'elbontas'),
                      ('forras', 'megjegyzes'), ('ellenorzes_allapot', None), ('ellenorizte', None), ('modositva', None)):
        oszlop_be(fs, uj, utana)
    for fejlec, sorok in ((fa, allomasok), (fs, szakaszok)):
        for s in sorok:
            for k in fejlec:
                s.setdefault(k, '')
            if not s['ellenorzes_allapot']:
                s['ellenorzes_allapot'] = 'nyers'

    # --- 1b. a vonal alapértékét követő (üres) szakaszok kiírása; a végén újra kiszedjük (így az átállás újrafuttatható)
    vonal_ertek = {v['vonal_szam']: v for v in vonalak}
    for s in szakaszok:
        for m in ('epites_kezdete', 'nyitas'):
            if not s[m].strip() and vonal_ertek.get(s['vonal_szam'], {}).get(m, '').strip():
                s[m] = vonal_ertek[s['vonal_szam']][m]

    # --- 2. dátumok
    for a in allomasok:
        m = re.match(r'^(\d{4}\.\d{2}\.\d{2})\.?\s*\((.+)\)$', a['allomas_nyitas'].strip())
        if m:
            a['allomas_nyitas'] = m[1] + '.'
            a['megjegyzes'] = '; '.join(x for x in [a['megjegyzes'].strip(), f'nyitás: {m[2]}'] if x)
    tobb_villamositas = {}   # (vonal, állomás) → eredeti szöveg, ha a villamosítás közben megszűnt
    for r in va:
        v = r.get('villamositas', '').strip()
        m = re.match(r'^(\d{4}\.\s*[a-záéíóöőúüű]+\s*\d{1,2})\.?\s*-\s*\d{4}', v, re.I)
        if m and datum(m[1]):
            tobb_villamositas[(r['vonal_szam'], r['allomas_id'])] = v
            r['villamositas'] = datum(m[1])
    def dat_mezo(tabla, kulcs, sor, mezo, kivetel=()):
        v = sor.get(mezo, '').strip()
        if not v or v in kivetel:
            return
        d = datum(v)
        if d is None:
            kezi.append((tabla, kulcs, mezo, v, 'a dátum nem alakítható ÉÉÉÉ.HH.NN. formára'))
        elif d != v:
            sor[mezo] = d
            stat['dátum átírva'] += 1
    for a in allomasok:
        for m in ('allomas_nyitas', 'allomas_epites'):
            dat_mezo('allomasok', a['allomas_id'], a, m)
    for r in va:
        dat_mezo('vonal_allomasok', f"{r['vonal_szam']}/{r['allomas_id']}", r, 'allomas_nyitas_ezen_a_vonalon')
        dat_mezo('vonal_allomasok', f"{r['vonal_szam']}/{r['allomas_id']}", r, 'villamositas', ('nem', '?'))
    for s in szakaszok:
        for m in ('epites_kezdete', 'nyitas'):
            dat_mezo('szakaszok', f"{s['vonal_szam']}:{s['honnan_id']}-{s['hova_id']}", s, m)

    # --- 3. bezárási időszakok
    for r in va:
        v = r['bezaras_intervallum'].strip()
        if not v:
            continue
        n = idoszakok(v)
        if n is None:
            kezi.append(('vonal_allomasok', f"{r['vonal_szam']}/{r['allomas_id']}", 'bezaras_intervallum', v,
                         'a bezárás nem alakítható „KEZDET - VÉGE” formára'))
        elif n != v:
            r['bezaras_intervallum'] = n
            stat['bezárás átírva'] += 1

    # --- 5. állomás minden vonalán azonos bezárás → az állomás bezárása
    vonalai = collections.defaultdict(list)
    for r in va:
        vonalai[r['allomas_id']].append(r)
    for a in allomasok:
        rs = vonalai.get(a['allomas_id'], [])
        ertekek = {r['bezaras_intervallum'] for r in rs}
        if len(ertekek) == 1 and '' not in ertekek and idoszakok(next(iter(ertekek))) is not None:
            a['bezarasok'] = next(iter(ertekek))
            for r in rs:
                r['bezaras_intervallum'] = ''
            stat['állomásbezárás áthelyezve'] += 1

    # --- 4. típusok
    for a in allomasok:
        t = a['tipus'].strip()
        orig = t
        if t in ('&nbsp', '&nbsp;'):
            t = ''
        if '(GySEV)' in t:
            a['uzemelteto'] = 'GySEV'
            t = t.replace('(GySEV)', '').strip()
        m = re.match(r'^megszűnt(?:\s+([^:]+?))?(?::\s*(.+))?$', t)
        if m:
            alap, mikor = (m[1] or '').strip(), (m[2] or '').strip()
            if mikor and not a['bezarasok'] and not any(r['bezaras_intervallum'] for r in vonalai.get(a['allomas_id'], [])):
                d = datum(mikor)
                if d:
                    a['bezarasok'] = d
            if utolso_nyitott_vegu(a['bezarasok']):
                t = alap
                stat['„megszűnt” típus dátumra cserélve'] += 1
            # különben marad a „megszűnt …” típus: a megszűnés dátuma nem ismert (MODSZERTAN 4.6)
        if t != orig:
            a['tipus'] = t
            if t and t not in TIPUSOK and not t.startswith('megszűnt'):
                kezi.append(('allomasok', a['allomas_id'], 'tipus', t, 'nem a típuslista eleme'))
            if not t:
                kezi.append(('allomasok', a['allomas_id'], 'tipus', orig, 'a típus nem ismert, add meg'))

    # --- 6–7. szakaszok: bezárás és villamosítás a végpontokból
    allomas = {a['allomas_id']: a for a in allomasok}
    vaidx = {(r['vonal_szam'], r['allomas_id']): r for r in va}

    def bezaras_vegpont(vsz, aid):
        # pontosan úgy, ahogy a térkép összefűzi: vonalon érvényes + az állomás saját bezárása
        r, a = vaidx.get((vsz, aid), {}), allomas.get(aid, {})
        return ' | '.join(x for x in (r.get('bezaras_intervallum', ''), a.get('bezarasok', '')) if x)

    parok = collections.defaultdict(set)
    for s in szakaszok:
        parok[tuple(sorted((s['honnan_id'], s['hova_id'])))].add(s['vonal_szam'])
    parok_mas_vonalon = collections.defaultdict(set)
    for p, vsz in parok.items():
        for v in vsz:
            if vsz - {v}:
                parok_mas_vonalon[v].add(p)
    for s in szakaszok:
        kulcs = f"{s['vonal_szam']}:{s['honnan_id']}-{s['hova_id']}"
        ba, bb = bezaras_vegpont(s['vonal_szam'], s['honnan_id']), bezaras_vegpont(s['vonal_szam'], s['hova_id'])
        # közös pálya: ugyanez az állomáspár egy másik vonalon is szerepel → a pálya nem zárt, csak ez a vonal nem járt rajta
        kozos = tuple(sorted((s['honnan_id'], s['hova_id']))) in parok_mas_vonalon[s['vonal_szam']]
        if ba and ba == bb and not s['bezarasok'] and idoszakok(ba) is not None and not kozos:
            s['bezarasok'] = ba
            stat['szakaszbezárás a végpontokból'] += 1
        elif ba and ba == bb and not s['bezarasok'] and kozos:
            stat['közös pálya, nem zárva'] += 1
        va_a = vaidx.get((s['vonal_szam'], s['honnan_id']), {}).get('villamositas', '').strip()
        va_b = vaidx.get((s['vonal_szam'], s['hova_id']), {}).get('villamositas', '').strip()
        da, db = (datum(x) if x not in ('nem', '?') else '' for x in (va_a, va_b))
        if da and db and not s['villamositas']:
            s['villamositas'] = max(da, db, key=ev_ho) if ev_ho(da) != ev_ho(db) else da
            stat['szakaszvillamosítás a végpontokból'] += 1
            if ev_ho(da) != ev_ho(db):
                jelol(s, f'villamosítás: a két végpont eltért ({da} / {db}), a későbbi került be')
        elif bool(da) != bool(db) and not s['villamositas']:
            s['villamositas'] = da or db
            jelol(s, f'villamosítás: csak az egyik végponton volt megadva ({da or db})')
            stat['egyoldali villamosítás a szakaszra'] += 1
        for k in ((s['vonal_szam'], s['honnan_id']), (s['vonal_szam'], s['hova_id'])):
            if k in tobb_villamositas and 'villamosítás régi adata' not in s['megjegyzes']:
                s['megjegyzes'] = '; '.join(x for x in [s['megjegyzes'].strip(), f'villamosítás régi adata: {tobb_villamositas[k]}'] if x)
                break

    # --- 8. gépi kitöltési hibák
    vonalon = collections.defaultdict(list)
    for s in szakaszok:
        vonalon[s['vonal_szam']].append(s)
    for vsz, ss in vonalon.items():
        ss.sort(key=lambda s: int(s['sorrend']))
        for mezo in ('epites_kezdete', 'nyitas'):
            i = 0
            while i < len(ss):
                j = i
                while j + 1 < len(ss):
                    a, b = ss[j][mezo], ss[j + 1][mezo]
                    ma, mb = re.match(r'^(\d{4})(\..+)$', a), re.match(r'^(\d{4})(\..+)$', b)
                    if ma and mb and int(mb[1]) == int(ma[1]) + 1 and ma[2] == mb[2]:
                        j += 1
                    else:
                        break
                if j - i + 1 >= 3:
                    elso, utolso = ss[i][mezo], ss[j][mezo]
                    for s in ss[i:j + 1]:
                        regi = s[mezo]
                        if mezo == 'epites_kezdete':
                            s[mezo] = ''
                            jelol(s, f'építés törölve ({regi}): évről évre léptetett, gépi kitöltésű sor ({elso}–{utolso})')
                        elif regi != elso:
                            s[mezo] = elso
                            jelol(s, f'nyitás {regi} → {elso}: évről évre léptetett, gépi kitöltésű sor ({elso}–{utolso})')
                        stat[f'léptetett {mezo} javítva'] += 1
                    kezi.append(('szakaszok', f'{vsz}. vonal', mezo, f'{elso}–{utolso}',
                                 'évről évre léptetett dátumsor gépileg javítva: forrással ellenőrizendő'))
                i = j + 1
    for s in szakaszok:
        if not s['nyitas']:
            ep = ev_ho(s['epites_kezdete'])
            jo = lambda x: x['nyitas'] and (not ep or ev_ho(x['nyitas']) >= ep)   # nyitás nem lehet az építés előtt
            masik = sorted((x for x in szakaszok if x is not s and jo(x) and {x['honnan_id'], x['hova_id']} == {s['honnan_id'], s['hova_id']}),
                           key=lambda x: ev_ho(x['nyitas']))
            ss = vonalon[s['vonal_szam']]
            i = ss.index(s)
            szomszed = [ss[j] for j in sorted(range(len(ss)), key=lambda j: (abs(j - i), j > i)) if j != i and jo(ss[j])]
            if masik:
                s['nyitas'] = masik[0]['nyitas']
                jelol(s, f"nyitás átvéve a {masik[0]['vonal_szam']}. vonal azonos szakaszáról")
                stat['nyitás közös pályáról'] += 1
            elif szomszed:
                s['nyitas'] = szomszed[0]['nyitas']
                jelol(s, f"nyitás átvéve a szomszédos szakaszról ({szomszed[0]['honnan']}–{szomszed[0]['hova']})")
                stat['nyitás szomszédos szakaszról'] += 1

    for s in szakaszok:
        ep, ny = ev_ho(s['epites_kezdete']), ev_ho(s['nyitas'])
        if ep and ny:
            pontos = min(s['epites_kezdete'].count('.'), s['nyitas'].count('.'))
            if (ep if pontos > 1 else ep[:1]) > (ny if pontos > 1 else ny[:1]):
                regi = s['epites_kezdete']
                s['epites_kezdete'] = ''
                jelol(s, f'építés törölve ({regi}), mert a nyitás ({s["nyitas"]}) utánra esett')
                stat['nyitás utáni építés törölve'] += 1
        if not s['nyitas']:
            kezi.append(('szakaszok', f"{s['vonal_szam']}:{s['honnan_id']}-{s['hova_id']}", 'nyitas', '',
                         'nincs nyitási dátum: a szakasz nem jelenik meg a térképen'))

    # --- 9. hiányzó koordináták: a vonalon a két legközelebbi, ismert helyű szomszéd közé, egyenlő távolságra
    van = lambda a: a['szelesseg'].strip() and a['hosszusag'].strip() and a.get('koordinata_becsult') != 'igen'
    sorrendben = collections.defaultdict(list)
    for r in sorted(va, key=lambda r: int(r['sorrend'])):
        sorrendben[r['vonal_szam']].append(r['allomas_id'])
    for a in allomasok:
        if a['szelesseg'].strip() and a['hosszusag'].strip():
            continue
        for vsz in [r['vonal_szam'] for r in vonalai.get(a['allomas_id'], [])]:
            lst = sorrendben[vsz]
            i = lst.index(a['allomas_id'])
            e = next((j for j in range(i - 1, -1, -1) if lst[j] in allomas and van(allomas[lst[j]])), None)
            u = next((j for j in range(i + 1, len(lst)) if lst[j] in allomas and van(allomas[lst[j]])), None)
            if e is None or u is None:
                continue
            t = (i - e) / (u - e)
            pa, pb = allomas[lst[e]], allomas[lst[u]]
            lat = float(pa['szelesseg']) + t * (float(pb['szelesseg']) - float(pa['szelesseg']))
            lon = float(pa['hosszusag']) + t * (float(pb['hosszusag']) - float(pa['hosszusag']))
            a['szelesseg'], a['hosszusag'], a['koordinata_becsult'] = f'{lat:.6f}', f'{lon:.6f}', 'igen'
            a['megjegyzes'] = '; '.join(x for x in [a['megjegyzes'].strip(),
                                        f"hely becsült: {pa['nev']} és {pb['nev']} között, egyenlő távolságra ({vsz}. vonal)"] if x)
            a['ellenorzes_allapot'], a['modositva'] = 'ellenorzendo', MA
            stat['koordináta becsülve'] += 1
            break

    # --- 10. közös pálya: azonos állomáspár több vonalon = egy pálya, egy adat (a kulon_adat = igen sorok kivételek)
    csoport = collections.defaultdict(list)
    for s in szakaszok:
        if s.get('kulon_adat', '').strip() != 'igen':
            csoport[tuple(sorted((s['honnan_id'], s['hova_id'])))].append(s)
    for ss in csoport.values():
        if len(ss) < 2:
            continue
        def legkorabbi(m):
            v = [x[m] for x in ss if x[m]]
            return min(v, key=lambda d: (ev_ho(d) or (9999, 99), d)) if v else ''
        def azonos(m):
            v = {x[m] for x in ss}
            return v.pop() if len(v) == 1 else ''
        uj = {'epites_kezdete': legkorabbi('epites_kezdete'), 'nyitas': legkorabbi('nyitas'),
              'villamositas': legkorabbi('villamositas'), 'bezarasok': azonos('bezarasok'), 'elbontas': azonos('elbontas'),
              'forras': '; '.join(dict.fromkeys(x['forras'] for x in ss if x['forras']))}
        if uj['epites_kezdete'] and uj['nyitas'] and ev_ho(uj['epites_kezdete']) > ev_ho(uj['nyitas']):
            uj['epites_kezdete'] = ''
        valtozott = any(x[m] != uj[m] for x in ss for m in uj)
        allapot = 'ellenorzendo' if valtozott or any(x['ellenorzes_allapot'] == 'ellenorzendo' for x in ss) else azonos('ellenorzes_allapot') or 'nyers'
        vonalak_ = ', '.join(x['vonal_szam'] for x in ss)
        for x in ss:
            regi = {m: x[m] for m in uj if x[m] != uj[m]}
            x.update(uj)
            x['ellenorzes_allapot'] = allapot
            if regi:
                x['modositva'] = MA
                x['megjegyzes'] = '; '.join(y for y in [x['megjegyzes'].strip(), f'gépi javítás: közös pálya ({vonalak_}. vonal), adatok egyesítve; korábban: '
                                            + ', '.join(f'{m} {v or "üres"}' for m, v in regi.items())] if y)
        for x in ss:
            x['ellenorizte'], x['modositva'] = azonos('ellenorizte'), max(y['modositva'] for y in ss)
        if valtozott:
            stat['közös pálya egyesítve'] += 1

    # --- 11. egyvonalas állomás bezárása az állomásra (a pálya a szakasztáblából jön, nem zár be vele)
    for a in allomasok:
        rs = vonalai.get(a['allomas_id'], [])
        if len(rs) == 1 and rs[0]['bezaras_intervallum']:
            b = rs[0]['bezaras_intervallum']
            if not a['bezarasok'] or a['bezarasok'] == b:
                a['bezarasok'] = b
                rs[0]['bezaras_intervallum'] = ''
                stat['egyvonalas állomásbezárás az állomásra'] += 1
            else:
                kezi.append(('allomasok', a['allomas_id'], 'bezarasok', f"{a['bezarasok']} / {b}", 'az állomás és a vonal bezárása eltér'))

    # --- 12. villamosítás csak a szakaszokon
    if 'villamositas' in fva:
        fva.remove('villamositas')
        for r in va:
            r.pop('villamositas', None)

    # --- 13. ismeretlen típus
    for a in allomasok:
        t = a['tipus'].strip()
        if t in ('', '&nbsp', '&nbsp;'):
            a['tipus'] = 'ismeretlen'
        elif t == 'megszűnt':
            a['tipus'] = 'megszűnt ismeretlen'

    for a in allomasok:
        if not (a['szelesseg'].strip() and a['hosszusag'].strip()):
            kezi.append(('allomasok', a['allomas_id'], 'szelesseg/hosszusag', a['nev'], 'nincs koordináta: nem jelenik meg a térképen'))

    # --- 14. vonalszintű adatok: nyomtáv (üres = normál), építés és nyitás alapértéke (a szakaszok értékei kiírva maradnak)
    for uj in ('nyomtav', 'epites_kezdete', 'nyitas'):
        oszlop_be(fv, uj, 'vonal_nev' if uj == 'nyomtav' else None)
    for v in vonalak:
        for k in ('nyomtav', 'epites_kezdete', 'nyitas'):
            v.setdefault(k, '')
        ss = vonalon.get(v['vonal_szam'], [])
        for m in ('epites_kezdete', 'nyitas'):
            gy = collections.Counter(x[m] for x in ss if x[m]).most_common(1)
            # az üres szakasz a vonal értékét örökli: építésnél ez csak akkor jó, ha nem esik a szakasz nyitása utánra
            rossz = m == 'epites_kezdete' and gy and any(
                not x[m] and x['nyitas'] and ev_ho(x['nyitas']) < ev_ho(gy[0][0]) for x in ss)
            if not v[m] and gy and gy[0][1] >= len(ss) / 2 and not rossz:
                v[m] = gy[0][0]
                stat[f'vonalszintű {m}'] += 1

    # --- 15. ami a vonal alapértékével azonos, az a szakaszról lekerül (a közös pályás szakaszok kiírva maradnak)
    parszam = collections.Counter(tuple(sorted((x['honnan_id'], x['hova_id']))) for x in szakaszok)
    for x in szakaszok:
        if parszam[tuple(sorted((x['honnan_id'], x['hova_id'])))] > 1:
            continue
        vo = vonal_ertek.get(x['vonal_szam'], {})
        for m in ('epites_kezdete', 'nyitas'):
            if vo.get(m) and x[m] == vo[m]:
                x[m] = ''
                stat[f'szakasz {m} a vonalra áthelyezve'] += 1

    save('allomasok', fa, allomasok)
    save('vonal_allomasok', fva, va)
    save('vonalak', fv, vonalak)
    save('szakaszok', fs, szakaszok)

    for k, n in stat.items():
        print(f'{n:5d}  {k}')
    teendok = collections.Counter(t[-1] for t in kezi)
    print('\nKézi teendők:')
    for k, n in teendok.most_common():
        print(f'{n:5d}  {k}')
    if len(sys.argv) > 1:
        with open(sys.argv[1], 'w', encoding='utf-8-sig', newline='') as f:
            w = csv.writer(f)
            w.writerow(['tabla', 'kulcs', 'mezo', 'ertek', 'teendo'])
            w.writerows(kezi)


if __name__ == '__main__':
    main()
