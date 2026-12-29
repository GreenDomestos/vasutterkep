#!/usr/bin/env python3
"""Hiányzó dátumok (nyitás, bezárás, villamosítás, építés kezdete) gyűjtése külföldi Wikipédia-cikkekből,
a Wikidatából és az OpenStreetMap/OpenRailwayMap vonaladataiból. ÉJSZAKÁRA IS HAGYHATÓ.

Amit tesz (gyors, háromlépéses)
  1. Országonként EGY lekérdezés a Wikidatából (vasútvonal-elemek, nyitás/megszűnés dátuma) és az OpenStreetMap-ből (minden start_date/end_date címkés vasúti pályaszakasz); a párosítás helyben történik.
  2. Ami így nyitási dátumot kapott, azt nem keresi tovább (kivéve: --minden-cikk).
  3. A maradék vonalakhoz keres cikket a vonal országának nyelvén a Wikipédián (lent: a régi, lassabb módszer).

A lassabb cikkes rész részletesen
  - Bemenet: adatok/irodalom/datum_nelkuli_vonalak.csv (a dátum nélküli vonalak) + adatok/ táblái (állomások, koordináták, helyi nevek).
  - Minden vonalhoz a végállomások helyi neveivel keres a vonal országának nyelvén (hr, sk, ro, sr, de, cs, ...) a Wikipédián,
    csak olyan cikket fogad el, amelynek címében/bevezetőjében a két végállomás szerepel, és a cikkből KIEMELI a dátumos mondatokat.
  - A cikkhez tartozó Wikidata-elemből kiolvassa a hivatalos nyitás / megszűnés dátumát, ha van.
  - Az OpenStreetMap-ból (Overpass) kigyűjti a vonal mentén futó, start_date / end_date címkés pályaszakaszokat.
Amit NEM tesz
  - Nem ír az adatbázisba. Nem talál ki semmit: minden dátumhoz ott a forrás linkje, a szó szerinti mondat és a bizonytalanság.
  - Az eredmény javaslat-táblázat, szakembernek kell átnéznie (kulcs: a „bizonyossag” és az „indoklas” oszlop).

Használat (csak a Python alapkönyvtára kell, Python 3.8+):
    python3 eszkozok/datum_potlo.py                      # mindent, kulfoldi vonalakkal kezdve; megszakítás után onnan folytatja
    python3 eszkozok/datum_potlo.py --csak 512,730,620   # néhány vonal kipróbálásra
    python3 eszkozok/datum_potlo.py --max 30             # legfeljebb 30 vonal (a gyorsítótárban már megvoltak nem számítanak)
    python3 eszkozok/datum_potlo.py --forrasok wikipedia,wikidata   # az OSM kihagyása (vagy: --forrasok osm)
Kimenet (alapból a datum_potlas/ mappa):
    datum_javaslatok.csv        egy sor = egy dátumjelölt, forrással (ezt kell átnézni)
    vonalankent_osszegzes.csv   egy sor = egy vonal: talált-e valamit, mi a legkorábbi nyitás-jelölt
    gyorsitotar/                minden letöltött válasz; ezért újraindításkor nem tölt le semmit kétszer
Futásidő: a tömeges rész kb. 10-30 perc (az OSM-lekérdezés országonként percekig tarthat), a cikkes rész a maradék vonalakra 1-4 óra. Udvarias: egyszerre egy kérés, szünetekkel,
Retry-After-t betartja, hiba esetén lassít, nem terheli tömegesen a szervereket.
"""
import argparse, csv, hashlib, json, math, os, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from collections import defaultdict
from datetime import date

UA = "VTT-railway-history-research/1.0 (low volume; cached; non-commercial)"
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)

# ---------- segédek ----------
def fold(s):
    """Kisbetű, ékezetek nélkül, de a hossza nem változik (így a találatok helye megmarad)."""
    return "".join(unicodedata.normalize("NFD", c)[0] for c in s).lower()

def toks(s):
    return re.findall(r"[a-z0-9]+", fold(s))

STOP = set("kolodvor pályaudvar palyaudvar glavni zapadni gara gară bahnhof hlavna stanica stanica zeleznicka stajaliste vasutallomas "
           "megallohely allomas rakodo hl st nad pod ob am der die das und sz orhaz km mav m.a.v".split())

def kulcs(nev):
    """A név 'kulcsszava': az első értelmes szó a megfeleltetéshez (ragozás miatt 5 betűs töve)."""
    for t in toks(nev):
        if t not in STOP and len(t) >= 3 and not t.isdigit():
            return t[:5] if len(t) > 5 else t
    return ""

def kulcs_egyezik(nevek, tokenek):
    ks = [kulcs(n) for n in nevek]
    return any(k and any(t.startswith(k) for t in tokenek) for k in ks)

def tisztit_nevek(nev, alt):
    out = []
    for n in [nev] + re.split(r"[,;()]", alt or ""):
        n = re.sub(r"\s+", " ", n).strip(" .")
        if len(n) >= 3 and not re.search(r"őrház|km\.|rakodó|sz\.\s*őr|megálló|^\d", n, re.I) and n not in out: out.append(n)
    return out[:7]

# ---------- adatok betöltése ----------
def olvas(fn):
    return list(csv.DictReader(open(fn, encoding="utf-8-sig")))

def betolt(adat):
    al = {r["allomas_id"]: r for r in olvas(os.path.join(adat, "allomasok.csv"))}
    sor = defaultdict(list)
    for r in olvas(os.path.join(adat, "vonal_allomasok.csv")): sor[r["vonal_szam"]].append(r)
    for v in sor.values(): v.sort(key=lambda r: int(r["sorrend"]))
    return al, sor

def allomas_info(r, al):
    a = al.get(r["allomas_id"], {})
    try: ll = (float(a["szelesseg"]), float(a["hosszusag"]))
    except (KeyError, ValueError, TypeError): ll = None
    return {"nevek": tisztit_nevek(r["allomas_nev"], a.get("alternativ_nevek", "")), "ll": ll}

NYELV = [  # (vonalszám-tartomány, nyelvek: az első kapja a legtöbb keresést)
    (500, 599, ["hr", "de", "sl", "en"]), (600, 699, ["sk", "cs", "de", "en"]), (700, 799, ["ro", "de", "en"]),
    (800, 899, ["sr", "hr", "ro", "en"]), (900, 999, ["hu", "de", "en"]), (1, 499, ["hu", "en", "de"])]
EXTRA = {"uk": ["Ungvár", "Munkács", "Huszt", "Körösmező", "Beregszász", "Szolyva", "Nagyszőlős"], "pl": ["Zwardon", "Zakopane", "Orlov"]}
SZO = {"hr": "željeznička pruga", "sl": "železniška proga", "sk": "železničná trať", "cs": "železniční trať", "de": "Bahnstrecke",
       "ro": "cale ferată", "sr": "železnička pruga", "en": "railway line", "hu": "vasútvonal", "pl": "linia kolejowa", "uk": "залізниця"}

def nyelvek_a_vonalhoz(szam, vegek):
    n = int(re.match(r"\d+", szam).group())
    ny = next((l for a, b, l in NYELV if a <= n <= b), ["en", "de"])[:]
    szoveg = " ".join(vegek)
    for k, helyek in EXTRA.items():
        if any(h in szoveg for h in helyek) and k not in ny: ny.insert(1, k)
    return ny

# ---------- hálózat: udvarias, gyorsítótáras ----------
class Halo:
    def __init__(self, mappa, szunet, naplo):
        self.mappa, self.szunet, self.naplo = mappa, szunet, naplo
        os.makedirs(mappa, exist_ok=True); self.utolso = defaultdict(float); self.uj = 0; self.hibak = 0; self.tiltott = set()

    def _fn(self, kulcs): return os.path.join(self.mappa, hashlib.sha1(kulcs.encode()).hexdigest() + ".json")

    def kerj(self, kulcs, url, adat=None, host=None, szunet=None, proba=5):
        """Gyorsítótárból ad, ha van; különben letölt. Hiba esetén None (és nem menti, így legközelebb újra próbálja)."""
        fn = self._fn(kulcs)
        if os.path.exists(fn): return json.load(open(fn, encoding="utf-8"))
        host = host or urllib.parse.urlparse(url).netloc; sz = self.szunet if szunet is None else szunet
        if host in self.tiltott: return None
        for k in range(proba):
            v = sz - (time.time() - self.utolso[host])
            if v > 0: time.sleep(v)
            self.utolso[host] = time.time()
            try:
                rq = urllib.request.Request(url, data=adat, headers={"User-Agent": UA, "Accept": "application/json"})
                with urllib.request.urlopen(rq, timeout=120) as r: ered = json.loads(r.read().decode("utf-8"))
                json.dump(ered, open(fn, "w", encoding="utf-8"), ensure_ascii=False); self.uj += 1
                return ered
            except urllib.error.HTTPError as e:
                if e.code in (403, 404): self.naplo(f"  HTTP {e.code}: {host}, kihagyom"); break
                ido = int(e.headers.get("Retry-After", "0") or 0) or 20 * (k + 1)
                if ido > 300:   # a szerver hosszú tiltást kért: nem várjuk végig, ezt a kérést kihagyjuk (legközelebb újra próbálja)
                    self.naplo(f"  HTTP {e.code} ({host}): a szerver {ido} mp várakozást kér, ezt most kihagyom, a többivel folytatom"); break
                self.naplo(f"  HTTP {e.code} ({host}), várok {ido} mp"); time.sleep(ido)
            except (urllib.error.URLError, OSError, ValueError) as e:
                if "403" in str(e) and "Tunnel" in str(e):   # a hálózat nem engedi ezt a szervert: nincs értelme próbálkozni
                    self.tiltott.add(host); self.naplo(f"  a(z) {host} nem érhető el ebből a hálózatból (tiltott), a futás végéig kihagyom"); return None
                self.naplo(f"  hiba ({host}): {e}"); time.sleep(10 * (k + 1))
        self.hibak += 1
        return None

# ---------- dátumkinyerés ----------
HONAP = {}
for h, nevek in {1: "januar januara janner jenner january ianuarie ledna leden sijecnja sijecanj stycznia januarja",
                 2: "februar februara february februarie unora unor veljace veljaca lutego februarja",
                 3: "marz marec marca march martie brezna brezen ozujka ozujak marta marcius",
                 4: "april aprila aprilie dubna duben travnja travanj kwietnia aprilis",
                 5: "mai maj maja may kvetna kveten svibnja svibanj maja majus",
                 6: "juni juna junija june iunie cervna cerven lipnja lipanj czerwca junius jun",
                 7: "juli jula julija july iulie cervence cervenec srpnja srpanj lipca julius jul",
                 8: "august augusta avgusta augusztus srpna srpen kolovoza kolovoz sierpnia avgust",
                 9: "september septembra septembrie szeptember zari zari rujna rujan wrzesnia",
                 10: "oktober oktobra october octombrie oktober rijna rijen pazdziernika",
                 11: "november novembra november noiembrie listopadu listopad studenoga studenog studeni listopada",
                 12: "dezember decembra december decembrie prosince prosinec prosinca prosinac grudnia"}.items():
    for n in nevek.split(): HONAP.setdefault(n, h)
HN = "|".join(sorted(HONAP, key=len, reverse=True)); EV = r"(1[89]\d\d|20[0-3]\d)"
DATUM_MINTAK = [  # (regex, (ev, ho, nap) csoportindexek)
    (re.compile(rf"\b{EV}-(\d\d)-(\d\d)\b"), (1, 2, 3)),
    (re.compile(rf"\b(\d{{1,2}})\s?\.\s?(\d{{1,2}})\s?\.\s?{EV}\b"), (3, 2, 1)),
    (re.compile(rf"\b(\d{{1,2}})\.?\s+({HN})\.?,?\s+{EV}\b"), (3, "n2", 1)),
    (re.compile(rf"\b({HN})\s+(\d{{1,2}}),?\s+{EV}\b"), (3, "n1", 2)),
    (re.compile(rf"\b({HN})\.?,?\s+{EV}\b"), (2, "n1", None)),
    (re.compile(rf"\b{EV}\b"), (1, None, None))]

def datumok(mondat):
    """A mondat összes dátuma: [(kezdet, vég, 'YYYY.MM.DD.' részletességgel, részletesség)]."""
    f = fold(mondat); foglalt = [False] * len(f); ki = []
    for rx, (ie, ih, in_) in DATUM_MINTAK:
        for m in rx.finditer(f):
            if any(foglalt[m.start():m.end()]): continue
            def g(ix):
                if ix is None: return None
                if isinstance(ix, str): return HONAP.get(m.group(int(ix[1:])))
                return int(m.group(ix)) if m.group(ix).isdigit() else HONAP.get(m.group(ix))
            ev, ho, nap = g(ie), g(ih), g(in_)
            if not ev or (ho and not 1 <= ho <= 12) or (nap and not 1 <= nap <= 31): continue
            for i in range(m.start(), m.end()): foglalt[i] = True
            s = f"{ev}." + (f"{ho:02d}." if ho else "") + (f"{nap:02d}." if ho and nap else "")
            ki.append((m.start(), m.end(), s, "nap" if nap else "hónap" if ho else "év"))
    return ki

KULCSSZO = {  # mező -> a mondatban keresett (ékezet nélküli) szótövek, minden nyelven
    "nyitas": r"eroffn|in betrieb genommen|betriebsaufnahme|inbetriebnahme|dem verkehr ubergeben|verkehr aufgenommen|\bopened\b|\bopening\b|inaugurat|put into (service|operation)|"
              r"megnyit|atadtak|atadas|forgalomba|forgalmat|otvoren|otvorena|otevren|pustena u promet|pusten u promet|puštena|u promet|uvedena? do (prevadzky|provozu)|"
              r"do prevadzky|do provozu|odprt|sprejet|dat(a)? in (folosinta|exploatare|circulatie)|deschis|dare in (folosinta|exploatare)|punere in functiune|"
              r"otwar|oddan|uruchomion|відкри|введен|пуштена|отворена",
    "bezaras": r"stillgelegt|stilllegung|eingestellt|abgebaut|ruckgebaut|\bclosed\b|closure|discontinued|dismantled|abandoned|megszunt|megszuntet|bezart|bezaras|felszed|lebont|"
               r"zrusen|zrusena|zastaven|zruseni|ukoncen|ukinut|ukinuta|zatvoren|obustav|demontir|ukidanj|zaprt|opusten|"
               r"desfiintat|desfiintare|sistat|inchis|ridicat|demontat|zamknieto|likwid|zawieszon|rozebran|закрит|закрито",
    "villamositas": r"elektrifiz|elektrischer betrieb|elektrisch betrieben|electrif|villamosit|villamos uzem|elektrifik|elektrizov|elektrific|elektrizir|electrific|electrizat|zelektryfik|електрифік|електрифік|електрифик",
    "epites_kezdete": r"baubeginn|spatenstich|bau begann|mit dem bau|construction (began|started|commenced|work)|building began|epites kezdete|epiteset megkezd|"
                      r"vystavba zacala|zacali stavat|zahajena vystavba|zacatek vystavby|gradnja je poceta|pocetak gradnje|gradnja pocela|inceperea lucrarilor|lucrarile au inceput|"
                      r"rozpoczeto budowe|gradnja se zacela"}
KULCS_RX = {k: re.compile(v) for k, v in KULCSSZO.items()}

def mondatok(szoveg):
    szoveg = re.sub(r"\s*\n+\s*", " ¶ ", szoveg)
    return [m.strip(" ¶") for m in re.split(r"(?<=[a-zA-ZÀ-ž\)\]\"])[.!?]\s+(?=[A-ZÀ-Ž¶0-9„\"])|¶", szoveg) if len(m.strip()) > 25]

def jeloltek(szoveg):
    """[(mező, dátum, részletesség, mondat)] – a szóhoz legközelebbi dátum, 130 karakteren belül."""
    ered, latott = [], set()
    for mo in mondatok(szoveg):
        mo = mo[:600]; ds = datumok(mo)
        if not ds: continue
        f = fold(mo)
        for mezo, rx in KULCS_RX.items():
            for m in rx.finditer(f):
                # előbb ugyanabban a tagmondatban (vessző/pontosvessző között) keres, ha ott nincs dátum, akkor a legközelebbit veszi
                ah = max([x.end() for x in re.finditer(r"[,;]", f[:m.start()])] + [0]); bh = min([m.end() + x.start() for x in re.finditer(r"[,;]", f[m.end():])] + [len(f)])
                ugyanott = [d for d in ds if ah <= d[0] and d[1] <= bh]
                kozel = min(ugyanott or ds, key=lambda d: min(abs(d[0] - m.end()), abs(d[1] - m.start())))
                tav = min(abs(kozel[0] - m.end()), abs(kozel[1] - m.start()))
                if tav <= 130 and (mezo, kozel[2], mo[:60]) not in latott:
                    latott.add((mezo, kozel[2], mo[:60])); ered.append((mezo, kozel[2], kozel[3], mo)); break
    return ered

# ---------- Wikipédia ----------
def wiki_api(h, ny, params, kulcs):
    return h.kerj(f"wiki:{ny}:{kulcs}", f"https://{ny}.wikipedia.org/w/api.php?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": 2}))

def wikipedia_vonal(h, szam, ny, elso, utolso, hossz_kereses):
    """A cikkek, amelyek a két végpontot tartalmazzák. -> [(cim, egyezes 0-2, kivonat, wikidata_elem)]"""
    lekerdezesek = []
    for x in elso[:2] or [""]:
        for y in utolso[:2] or [""]:
            q = f"{x} {y} {SZO.get(ny, '')}".strip()
            if q not in lekerdezesek: lekerdezesek.append(q)
    lekerdezesek = lekerdezesek[:hossz_kereses]
    cimek = []
    for q in lekerdezesek:
        r = wiki_api(h, ny, {"action": "query", "list": "search", "srsearch": q, "srlimit": 5, "srprop": ""}, "S|" + q)
        if r:
            for p in r.get("query", {}).get("search", []):
                if p["title"] not in cimek: cimek.append(p["title"])
        if cimek and len(cimek) >= 3: break
    ered = []
    for c in cimek[:5]:
        r = wiki_api(h, ny, {"action": "query", "prop": "extracts|pageprops", "explaintext": 1, "exsectionformat": "plain", "ppprop": "wikibase_item",
                             "titles": c, "redirects": 1}, "X|" + c)
        if not r or not r.get("query", {}).get("pages"): continue
        p = r["query"]["pages"][0]; szoveg = p.get("extract") or ""
        if not szoveg: continue
        cim_t = toks(p["title"]); lead_t = toks(szoveg[:3000])
        cim_e = sum(kulcs_egyezik(v, cim_t) for v in (elso, utolso)); lead_e = sum(kulcs_egyezik(v, cim_t + lead_t) for v in (elso, utolso))
        egyezes = 2 if cim_e == 2 else 1 if (cim_e >= 1 and lead_e == 2) else 0
        ered.append((p["title"], egyezes, szoveg[:80000], (p.get("pageprops") or {}).get("wikibase_item")))
    return ered

def ido_wikidata(v):
    m = re.match(r"([+-]?)(\d{4})-(\d\d)-(\d\d)", v.get("time", ""))
    if not m or m.group(1) == "-": return None
    p = v.get("precision", 9); ev, ho, nap = int(m.group(2)), int(m.group(3)), int(m.group(4))
    return (f"{ev}.", "év") if p <= 9 or not ho else (f"{ev}.{ho:02d}.", "hónap") if p == 10 or not nap else (f"{ev}.{ho:02d}.{nap:02d}.", "nap")

def wikidata(h, qid):
    r = h.kerj(f"wd:{qid}", "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(
        {"action": "wbgetentities", "ids": qid, "props": "claims|labels", "languages": "en", "format": "json"}), szunet=2)
    ki = []
    if not r: return ki
    e = r.get("entities", {}).get(qid, {})
    for prop, mezo, mit in (("P1619", "nyitas", "hivatalos nyitás dátuma (P1619)"), ("P571", "nyitas", "alapítás/létrehozás dátuma (P571)"),
                            ("P576", "bezaras", "megszűnés dátuma (P576)")):
        for cl in e.get("claims", {}).get(prop, []):
            v = (cl.get("mainsnak", {}).get("datavalue") or {}).get("value")
            d = ido_wikidata(v) if isinstance(v, dict) else None
            if d: ki.append((mezo, d[0], d[1], mit))
    return ki

# ---------- OpenStreetMap (Overpass) ----------
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
VASUT = "rail|narrow_gauge|disused|abandoned|razed|preserved|light_rail|construction|tram"

def tav_m(a, b):
    k = 111320.0; dx = (a[1] - b[1]) * k * math.cos(math.radians((a[0] + b[0]) / 2)); dy = (a[0] - b[0]) * k
    return math.hypot(dx, dy)

def pont_szakasz_tav(p, a, b):
    k = 111320.0; c = math.cos(math.radians(p[0]))
    ax, ay, bx, by, px, py = a[1] * k * c, a[0] * k, b[1] * k * c, b[0] * k, p[1] * k * c, p[0] * k
    dx, dy = bx - ax, by - ay; l2 = dx * dx + dy * dy
    t = 0 if l2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))

def osm_datum(s):
    """OSM dátumcímke -> (magyar alak, részletesség) vagy None. Kerekítéseket (~, 'C19', 'before') nem fogad el."""
    s = (s or "").strip()
    m = re.fullmatch(r"(\d{4})(?:-(\d\d)(?:-(\d\d))?)?", s)
    if not m or not 1800 <= int(m.group(1)) <= 2030: return None
    ev, ho, nap = m.group(1), m.group(2), m.group(3)
    return (f"{ev}.{ho}.{nap}.", "nap") if nap else (f"{ev}.{ho}.", "hónap") if ho else (f"{ev}.", "év")

def osm_vonal(pool, pontok):
    """A vonal állomásait összekötő törtvonal mentén futó, dátumcímkés OSM-szakaszok. -> {mező: [(dátum, részl, [way-ek...], hossz-arány)]}"""
    if len(pontok) < 2: return {}
    la, lo = [p[0] for p in pontok], [p[1] for p in pontok]
    ways = {el["id"]: el for el in pool if any(g and min(la) - .02 <= g["lat"] <= max(la) + .02 and min(lo) - .03 <= g["lon"] <= max(lo) + .03 for g in el.get("geometry", [])[:1] + el.get("geometry", [])[-1:])}
    seg = list(zip(pontok, pontok[1:])); hossz_ossz = sum(tav_m(a, b) for a, b in seg) or 1
    csop = defaultdict(list)
    for w in ways.values():
        t = w.get("tags", {}); geo = [(g["lat"], g["lon"]) for g in w.get("geometry", [])]
        if len(geo) < 2 or t.get("service") or t.get("usage") in ("industrial", "military") and False: continue
        kozel = sum(min(pont_szakasz_tav(p, a, b) for a, b in seg) <= 900 for p in geo) / len(geo)
        if kozel < .8: continue
        hossz = sum(tav_m(a, b) for a, b in zip(geo, geo[1:]))
        for mezo, cimkek in (("nyitas", ("start_date", "opening_date")), ("bezaras", ("end_date",))):
            for c in cimkek:
                d = osm_datum(t.get(c))
                if d: csop[(mezo, d[0], d[1])].append({"id": w["id"], "hossz": hossz, "cimke": c, "railway": t.get("railway"), "name": t.get("name", "")})
    ki = defaultdict(list)
    for (mezo, d, rs), l in csop.items(): ki[mezo].append((d, rs, l, sum(x["hossz"] for x in l) / hossz_ossz))
    return ki

# ---------- TÖMEGES lekérdezések (országonként egyszer, nem vonalanként) ----------
ORSZAG_WD = {"HR": "Q224", "SK": "Q214", "RO": "Q218", "RS": "Q403", "SI": "Q215", "AT": "Q40", "UA": "Q212", "CZ": "Q213", "PL": "Q36", "BA": "Q225", "HU": "Q28"}
ORSZAGOK = [(500, 599, ["HR", "SI", "AT", "BA"]), (600, 699, ["SK", "CZ", "PL", "UA", "AT"]), (700, 799, ["RO", "UA", "RS"]),
            (800, 899, ["RS", "HR", "RO", "BA"]), (900, 999, ["AT", "HU"]), (1, 499, ["HU"])]
def orszagok_a_vonalhoz(szam):
    n = int(re.match(r"\d+", szam).group()); return next((o for a, b, o in ORSZAGOK if a <= n <= b), [])

def wikidata_orszag(h, iso):
    """Egy ország összes vasútvonal-eleme, többnyelvű címkékkel és dátumokkal. -> {qid: {"cimkek": [...], "d": [(mezo, datum, rs, mit)]}}"""
    opt = " ".join("OPTIONAL{?l p:%s/psv:%s [wikibase:timeValue ?%s; wikibase:timePrecision ?%sp]}" % (P, P, P.lower(), P.lower()) for P in ("P1619", "P571", "P576"))
    q = ("SELECT ?l ?lab ?p1619 ?p1619p ?p571 ?p571p ?p576 ?p576p WHERE { ?l wdt:P31/wdt:P279* wd:Q728937 . ?l wdt:P17 wd:%s . %s ?l rdfs:label ?lab . "
         "FILTER(LANG(?lab) IN ('hr','sk','cs','ro','sr','sh','sl','de','en','hu','pl','uk','bs','sr-el')) }" % (ORSZAG_WD[iso], opt))
    r = h.kerj(f"wdbulk:{iso}", "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"}), szunet=5, proba=4)
    if r is None: return None
    ki = {}
    for b in r["results"]["bindings"]:
        qid = b["l"]["value"].rsplit("/", 1)[1]; e = ki.setdefault(qid, {"cimkek": set(), "d": set()})
        e["cimkek"].add(b["lab"]["value"])
        for k, mezo, mit in (("p1619", "nyitas", "hivatalos nyitás dátuma (P1619)"), ("p571", "nyitas", "alapítás/létrehozás dátuma (P571)"), ("p576", "bezaras", "megszűnés dátuma (P576)")):
            if k in b:
                d = ido_wikidata({"time": b[k]["value"], "precision": int(b.get(k + "p", {}).get("value", 9))})
                if d: e["d"].add((mezo, d[0], d[1], mit))
    return ki

def wikidata_orszag_api(h, iso):
    """Tartalék: ha a SPARQL-szerver tiltja a kérést, a közönséges Wikidata-API-n át (keresés + elemek letöltése 50-esével) kérjük le ugyanazt."""
    qids, off = [], 0
    while off < 3000:
        r = h.kerj(f"wdapi-s:{iso}:{off}", "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(
            {"action": "query", "list": "search", "srsearch": f"haswbstatement:P31=Q728937 haswbstatement:P17={ORSZAG_WD[iso]}", "srlimit": 500, "sroffset": off, "srprop": "", "format": "json"}), szunet=3)
        if r is None: return None
        van = [x["title"] for x in r.get("query", {}).get("search", [])]; qids += van
        if len(van) < 500: break
        off += 500
    ki = {}
    for i in range(0, len(qids), 50):
        r = h.kerj(f"wdapi-e:{'|'.join(qids[i:i + 50])}", "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(
            {"action": "wbgetentities", "ids": "|".join(qids[i:i + 50]), "props": "claims|labels", "format": "json"}), szunet=3)
        if r is None: continue
        for qid, e in r.get("entities", {}).items():
            cim = {l["value"] for l in e.get("labels", {}).values()}; d = set()
            for prop, mezo, mit in (("P1619", "nyitas", "hivatalos nyitás dátuma (P1619)"), ("P571", "nyitas", "alapítás/létrehozás dátuma (P571)"), ("P576", "bezaras", "megszűnés dátuma (P576)")):
                for cl in e.get("claims", {}).get(prop, []):
                    v = (cl.get("mainsnak", {}).get("datavalue") or {}).get("value")
                    x = ido_wikidata(v) if isinstance(v, dict) else None
                    if x: d.add((mezo, x[0], x[1], mit))
            ki[qid] = {"cimkek": cim, "d": d}
    return ki

def wikidata_vonalhoz(adat_orszagok, elso, utolso, mind=()):
    """Wikidata-elemek, amelyek címkéjében a vonal két végállomása (egyezés 2), vagy legalább két állomása (egyezés 1) szerepel.
    -> [(qid, cimke, egyezes, [(mezo, datum, rs, mit)])]"""
    ki = []
    kulcsok = [{k for k in (kulcs(x) for x in n) if len(k) >= 5} for n in mind if n]
    gyak = defaultdict(int)
    for ks in kulcsok:
        for k in ks: gyak[k] += 1
    kulcsok = [{k for k in ks if gyak[k] == 1} for ks in kulcsok]    # csak a vonalon egyedi nevek (a „Zagreb” több állomás nevében is szerepel)
    for iso, elemek in adat_orszagok.items():
        for qid, e in elemek.items():
            if not e["d"]: continue
            for c in sorted(e["cimkek"]):
                t = toks(c)
                if kulcs_egyezik(elso, t) and kulcs_egyezik(utolso, t): ki.append((qid, c, 2, sorted(e["d"]))); break
                if len({k for ks in kulcsok for k in ks if any(x.startswith(k) for x in t)}) >= 2: ki.append((qid, c, 1, sorted(e["d"]))); break
    return ki

def osm_orszag(h, iso):
    """Az ország összes dátumcímkés vasúti pályaszakasza egyetlen lekérdezéssel."""
    q = (f'[out:json][timeout:600][maxsize:1073741824];area["ISO3166-1"="{iso}"][admin_level=2]->.a;'
         f'(way["railway"~"^({VASUT})$"]["start_date"](area.a);way["railway"~"^({VASUT})$"]["opening_date"](area.a);way["railway"~"^({VASUT})$"]["end_date"](area.a););out tags geom;')
    for u in OVERPASS:
        r = h.kerj(f"osmbulk:{iso}", u, adat=urllib.parse.urlencode({"data": q}).encode(), szunet=15, proba=3)
        if r is not None: return r.get("elements", [])
    return None

# ---------- fő folyamat ----------
FEJ_J = ["vonal", "vonal_neve", "mezo", "datum", "reszletesseg", "forras_tipus", "nyelv", "cikk_vagy_elem", "forras_link", "idezet_vagy_adat",
         "cikk_egyezes", "bizonyossag", "indoklas", "megtalalva"]
FEJ_O = ["vonal", "vonal_neve", "vizsgalt_nyelvek", "elfogadott_cikkek", "jeloltek_szama", "legkorabbi_nyitas_jelolt", "legkorabbi_nyitas_bizonyossag",
         "bezaras_jelolt", "villamositas_jelolt", "epites_kezdete_jelolt", "allapot"]

def link_wiki(ny, cim): return f"https://{ny}.wikipedia.org/wiki/" + urllib.parse.quote(cim.replace(" ", "_"))

def ev_of(d): return d.split(".")[0]

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--vonalak", default=os.path.join(ROOT, "adatok", "irodalom", "datum_nelkuli_vonalak.csv"))
    ap.add_argument("--adatok", default=os.path.join(ROOT, "adatok")); ap.add_argument("--kimenet", default="datum_potlas")
    ap.add_argument("--szunet", type=float, default=3.0, help="másodperc két kérés között ugyanahhoz a szerverhez (alap: 3)")
    ap.add_argument("--csak", default="", help="vesszővel elválasztott vonalszámok"); ap.add_argument("--max", type=int, default=0)
    ap.add_argument("--forrasok", default="wikipedia,wikidata,osm"); ap.add_argument("--nyelvek", default="", help="a nyelvek felülírása, pl. hr,de")
    ap.add_argument("--keresesek", type=int, default=3, help="legfeljebb ennyi keresés nyelvenként és vonalanként")
    ap.add_argument("--minden-cikk", action="store_true", help="a cikkes keresést azokra a vonalakra is lefuttatja, amikhez a tömeges források már adtak nyitási dátumot")
    ap.add_argument("--hu-kihagy", action="store_true", help="a magyar Wikipédiát kihagyja (az már korábban át lett nézve)")
    ap.add_argument("--kapcsolat", default=os.environ.get("VTT_KAPCSOLAT", ""), help="elérhetőséged (e-mail vagy weboldal), a Wikimedia kéri a letöltőprogramoktól; nem kötelező, de csökkenti a 429-es hibákat")
    a = ap.parse_args()
    global UA
    if a.kapcsolat: UA = f"VTT-railway-history-research/1.0 (low volume; cached; contact: {a.kapcsolat})"
    forr = set(a.forrasok.split(",")); os.makedirs(a.kimenet, exist_ok=True)
    nfn = open(os.path.join(a.kimenet, "futas_naplo.txt"), "a", encoding="utf-8")
    def naplo(s):
        s = f"{time.strftime('%H:%M:%S')} {s}"; print(s, flush=True); nfn.write(s + "\n"); nfn.flush()
    h = Halo(os.path.join(a.kimenet, "gyorsitotar"), a.szunet, naplo)
    al, sor = betolt(a.adatok)
    vonalak = olvas(a.vonalak)
    if a.csak: kell = set(a.csak.split(",")); vonalak = [v for v in vonalak if v["vonal"] in kell]
    vonalak.sort(key=lambda v: (not (500 <= int(re.match(r"\d+", v["vonal"]).group()) <= 899), v["vonal"]))   # külföldiek előre
    if a.max: vonalak = vonalak[:a.max]
    naplo(f"Indul: {len(vonalak)} vonal, források: {', '.join(sorted(forr))}")
    # 1. lépés: országonként EGY lekérdezés a Wikidatából és az OSM-ből (percek alatt megvan, utána csak helyben párosítunk)
    wd_pool, osm_pool = {}, {}
    kello = sorted({o for v in vonalak for o in orszagok_a_vonalhoz(v["vonal"])})
    for iso in kello:
        if "wikidata" in forr:
            naplo(f"Wikidata, {iso}: összes vasútvonal-elem lekérése"); r = wikidata_orszag(h, iso)
            if r is None: naplo("  a SPARQL-szerver nem válaszolt, tartalékként a Wikidata-API-t használom"); r = wikidata_orszag_api(h, iso)
            if r is not None: wd_pool[iso] = r; naplo(f"  {len(r)} elem")
        if "osm" in forr:
            naplo(f"OpenStreetMap, {iso}: összes dátumcímkés vasútszakasz lekérése (több percig tarthat)"); r = osm_orszag(h, iso)
            if r is not None: osm_pool[iso] = r; naplo(f"  {len(r)} pályaszakasz")
    sorok, osszegzes = [], []
    most = date.today().strftime("%Y.%m.%d.")
    for i, v in enumerate(vonalak, 1):
        szam = v["vonal"]; st = [allomas_info(r, al) for r in sor.get(szam, [])]
        if len(st) < 2: naplo(f"[{i}/{len(vonalak)}] {szam}: nincs két állomás az adatbázisban, kihagyom"); continue
        elso, utolso = st[0]["nevek"], st[-1]["nevek"]
        nyelvek = a.nyelvek.split(",") if a.nyelvek else nyelvek_a_vonalhoz(szam, elso + utolso + [v["nev"]])
        if a.hu_kihagy and "hu" in nyelvek: nyelvek.remove("hu")
        naplo(f"[{i}/{len(vonalak)}] {szam} {v['nev']} ({'/'.join(elso[:2])} – {'/'.join(utolso[:2])}) nyelvek: {','.join(nyelvek)}")
        jel, elfogadott = [], []
        wdk = {o: wd_pool[o] for o in orszagok_a_vonalhoz(szam) if o in wd_pool}
        for qid, cimke, egy_w, ds in wikidata_vonalhoz(wdk, elso, utolso, [x['nevek'] for x in st]):
            for mezo, d, rs, mit in ds:
                jel.append(dict(mezo=mezo, datum=d, rs=rs, tip="wikidata", ny="", cim=f"{cimke} ({qid})", link=f"https://www.wikidata.org/wiki/{qid}", idezet=mit, egy=egy_w))
        if "osm" in forr:
            pontok = [s["ll"] for s in st if s["ll"]]
            pool = [el for o in orszagok_a_vonalhoz(szam) for el in osm_pool.get(o, [])]
            for mezo, l in (osm_vonal(pool, pontok) or {}).items():
                for d, rs, ways, resz in l:
                    azon = ", ".join(f"way/{w['id']}" for w in ways[:6])
                    jel.append(dict(mezo=mezo, datum=d, rs=rs, tip="osm", ny="", cim=f"{len(ways)} pályaszakasz", link="https://www.openstreetmap.org/" + f"way/{ways[0]['id']}",
                                    idezet=f"{azon}{' …' if len(ways) > 6 else ''}; a vonal hosszának kb. {resz*100:.0f}%-a; címke: {ways[0]['cimke']}", egy=None, resz=resz))
        if "wikipedia" in forr and (a.minden_cikk or not any(j["mezo"] == "nyitas" for j in jel)):
            for k, ny in enumerate(nyelvek):
                for cim, egy, szoveg, qid in wikipedia_vonal(h, szam, ny, elso, utolso, a.keresesek if k == 0 else 1):
                    if egy == 0: continue
                    elfogadott.append(f"{ny}:{cim}")
                    for mezo, d, rs, mo in jeloltek(szoveg):
                        jel.append(dict(mezo=mezo, datum=d, rs=rs, tip="wikipedia", ny=ny, cim=cim, link=link_wiki(ny, cim), idezet=mo[:400], egy=egy))
                    if "wikidata" in forr and qid:
                        for mezo, d, rs, mit in wikidata(h, qid):
                            jel.append(dict(mezo=mezo, datum=d, rs=rs, tip="wikidata", ny=ny, cim=qid, link=f"https://www.wikidata.org/wiki/{qid}", idezet=mit, egy=egy))
        # bizonyosság: hány független forrás (típus+nyelv) adja ugyanazt az évet
        forr_ev = defaultdict(set)
        for j in jel: forr_ev[(j["mezo"], ev_of(j["datum"]))].add((j["tip"], j["ny"]))
        for j in jel:
            n = len(forr_ev[(j["mezo"], ev_of(j["datum"]))])
            if j["tip"] == "osm":
                j["biz"], j["ok"] = ("közepes", f"OSM-címke; a vonal hosszának kb. {j['resz']*100:.0f}%-át fedi") if j["resz"] >= .5 else ("alacsony", f"OSM-címke, csak a vonal kis részét fedi ({j['resz']*100:.0f}%), lehet részszakasz")
            elif j["egy"] == 1:
                j["biz"], j["ok"] = "alacsony", "a cikk/elem címében nem mindkét végállomás szerepel (csak a vonal két állomása): lehet, hogy részszakasz vagy nagyobb vonal"
            elif j["mezo"] == "epites_kezdete":
                j["biz"], j["ok"] = "alacsony", "kulcsszavas mondat, az építés kezdetét nehéz gépiesen biztosan kiolvasni"
            elif j["tip"] == "wikidata":
                j["biz"], j["ok"] = "közepes", "Wikidata-adat"
            else:
                j["biz"], j["ok"] = "közepes", "mindkét végállomás a cikk címében, kulcsszavas mondat"
            if n >= 2 and j["biz"] != "alacsony": j["biz"], j["ok"] = "magas", f"{n} különböző forrás/nyelv ugyanazt az évet adja (de a nyelvi változatok gyakran egymás fordításai)"
            elif n >= 2: j["ok"] += f"; {n} forrás adja ugyanezt az évet"
            if j["rs"] == "év" and j["biz"] == "magas" and j["mezo"] != "nyitas": j["biz"] = "közepes"
        egyedi = {(j["mezo"], j["datum"], j["tip"], j["ny"], j["idezet"][:50]): j for j in jel}.values()
        for j in egyedi:
            sorok.append([szam, v["nev"], j["mezo"], j["datum"], j["rs"], j["tip"], j["ny"], j["cim"], j["link"], j["idezet"],
                          j["egy"] if j["egy"] is not None else "", j["biz"], j["ok"], most])
        def legk(mezo, minimum=True):
            c = sorted(j["datum"] for j in egyedi if j["mezo"] == mezo); return (c[0] if minimum else c[-1]) if c else ""
        nyj = [j for j in egyedi if j["mezo"] == "nyitas"]; lk = legk("nyitas")
        bizk = {"magas": 3, "közepes": 2, "alacsony": 1}
        osszegzes.append([szam, v["nev"], ",".join(nyelvek), "; ".join(elfogadott), len(list(egyedi)), lk,
                          max((j["biz"] for j in nyj if j["datum"] == lk), key=lambda b: bizk[b]) if lk else "",
                          legk("bezaras", False), legk("villamositas", False), legk("epites_kezdete"),
                          "talált jelöltet" if egyedi else ("volt cikk, de dátum nélkül" if elfogadott else "nincs találat")])
        # köztes mentés: ha megszakad, nem vész el
        if i % 10 == 0 or i == len(vonalak): kiir(a.kimenet, sorok, osszegzes)
    kiir(a.kimenet, sorok, osszegzes)
    van = sum(1 for o in osszegzes if o[10] == "talált jelöltet"); nyit = sum(1 for o in osszegzes if o[5])
    naplo(f"KÉSZ. {len(osszegzes)} vonalból {van}-hoz/-hez találtunk valamilyen dátumjelöltet, ebből {nyit}-hoz nyitási dátumot. "
          f"Új letöltés: {h.uj}, sikertelen kérés: {h.hibak} (újraindításkor azokat újra próbálja). Eredmény: {os.path.abspath(a.kimenet)}")

def kiir(mappa, sorok, osszegzes):
    for fn, fej, adat in (("datum_javaslatok.csv", FEJ_J, sorok), ("vonalankent_osszegzes.csv", FEJ_O, osszegzes)):
        with open(os.path.join(mappa, fn), "w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f); w.writerow(fej); w.writerows(adat)

if __name__ == "__main__": main()
