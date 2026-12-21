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
  7. Szakasz villamosítása: ha mindkét végponton van dátum, a későbbi.
  8. Gépi kitöltési hibák: évről évre léptetett dátumsorok és a nyitás utáni építési dátumok.
Amit nem tud eldönteni, azt változatlanul hagyja, és a kézi teendők listájára írja.

Használat: python adatok/atallas.py [kezi_teendok.csv]
"""
import csv, os, re, sys, collections

DIR = os.path.dirname(os.path.abspath(__file__))
MA = '2026.12.21.'
HONAP = {'január': 1, 'február': 2, 'március': 3, 'április': 4, 'május': 5, 'június': 6, 'július': 7,
         'augusztus': 8, 'szeptember': 9, 'október': 10, 'november': 11, 'december': 12}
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
    m = re.match(r'^(\d{4})\.\s*([a-záéíóöőúüű]+)\.?(?:\s*(\d{1,2})\.?)?$', s, re.I)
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

    for uj, utana in (('uzemelteto', 'tipus'), ('bezarasok', 'allomas_epites'), ('forras', 'forras_link'),
                      ('ellenorzes_allapot', None), ('ellenorizte', None), ('modositva', None)):
        oszlop_be(fa, uj, utana)
    for uj, utana in (('villamositas', 'nyitas'), ('bezarasok', 'villamositas'), ('elbontas', 'bezarasok'),
                      ('forras', 'megjegyzes'), ('ellenorzes_allapot', None), ('ellenorizte', None), ('modositva', None)):
        oszlop_be(fs, uj, utana)
    for fejlec, sorok in ((fa, allomasok), (fs, szakaszok)):
        for s in sorok:
            for k in fejlec:
                s.setdefault(k, '')
            if not s['ellenorzes_allapot']:
                s['ellenorzes_allapot'] = 'nyers'

    # --- 2. dátumok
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
            else:
                kezi.append(('allomasok', a['allomas_id'], 'tipus', orig,
                             'megszűntként jelölt, de nincs (máig tartó) bezárási dátum: add meg, mikor szűnt meg'))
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

    for s in szakaszok:
        kulcs = f"{s['vonal_szam']}:{s['honnan_id']}-{s['hova_id']}"
        ba, bb = bezaras_vegpont(s['vonal_szam'], s['honnan_id']), bezaras_vegpont(s['vonal_szam'], s['hova_id'])
        csomopont = len(vonalai.get(s['honnan_id'], [])) > 1 or len(vonalai.get(s['hova_id'], [])) > 1
        if ba and ba == bb and not s['bezarasok'] and idoszakok(ba) is not None and not csomopont:
            s['bezarasok'] = ba
            stat['szakaszbezárás a végpontokból'] += 1
        elif ba and ba == bb and not s['bezarasok'] and csomopont:
            # csomóponti állomásnál a pálya gyakran közös egy másik, nyitva maradt vonallal: ezt ember döntse el
            kezi.append(('szakaszok', kulcs, 'bezarasok', ba,
                         'a két végpont bezárása azonos, de csomópont (közös pálya lehet): döntsd el, zárt-e a pálya'))
        elif (ba or bb) and ba != bb and not s['bezarasok']:
            kezi.append(('szakaszok', kulcs, 'bezarasok', f'{ba or "–"} / {bb or "–"}',
                         'a két végpont bezárása eltér: döntsd el, zárt-e a pálya, vagy csak az állomás'))
        va_a = vaidx.get((s['vonal_szam'], s['honnan_id']), {}).get('villamositas', '').strip()
        va_b = vaidx.get((s['vonal_szam'], s['hova_id']), {}).get('villamositas', '').strip()
        da, db = (datum(x) if x not in ('nem', '?') else '' for x in (va_a, va_b))
        if da and db and not s['villamositas']:
            s['villamositas'] = max(da, db, key=ev_ho) if ev_ho(da) != ev_ho(db) else da
            stat['szakaszvillamosítás a végpontokból'] += 1
            if ev_ho(da) != ev_ho(db):
                jelol(s, f'villamosítás: a két végpont eltért ({da} / {db}), a későbbi került be')
        elif bool(da) != bool(db):
            kezi.append(('szakaszok', kulcs, 'villamositas', f'{va_a or "–"} / {va_b or "–"}',
                         'csak az egyik végponton van villamosítás: a térkép nem villamosítottnak mutatja'))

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

    for a in allomasok:
        if not (a['szelesseg'].strip() and a['hosszusag'].strip()):
            kezi.append(('allomasok', a['allomas_id'], 'szelesseg/hosszusag', a['nev'], 'nincs koordináta: nem jelenik meg a térképen'))

    save('allomasok', fa, allomasok)
    save('vonal_allomasok', fva, va)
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
