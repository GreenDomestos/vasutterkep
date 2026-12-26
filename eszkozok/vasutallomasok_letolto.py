#!/usr/bin/env python3
"""A vasutallomasok.hu oldal adatainak letöltése saját adatbázisba (SQLite + CSV).

Csak szöveges adatot ment: állomásnév, korábbi nevek, típus, ország, vonalak,
koordináta, a dátumos adatsorok (pl. "Megnyitás dátuma") és a leírások.
Fotót NEM tölt le. A letöltött oldalak a gyorsítótárban maradnak, így ugyanazt
az oldalt soha nem kérjük le kétszer; megszakadás után onnan folytatja, ahol
abbahagyta.

Használat:
  python3 vasutallomasok_letolto.py vonalak            # a vonallista letöltése
  python3 vasutallomasok_letolto.py allomasok --vonal 630 --vonal 520   # egy-két vonal
  python3 vasutallomasok_letolto.py allomasok          # minden állomás (hosszú!)
  python3 vasutallomasok_letolto.py exportal           # CSV-fájlok az adatbázisból
Kapcsolók: --kimenet MAPPA (adatbázis helye), --cache MAPPA (nyers oldalak),
--szunet MP (két kérés közti várakozás, alap: 2 mp), --limit N.
Csak a Python alapkönyvtárát használja.
"""
import argparse, csv, html, http.client, os, re, sqlite3, sys, time, urllib.request, urllib.error

ALAP = "https://vasutallomasok.hu/"
UA = "VTT-vasuttorteneti-terkep research tool (low volume, cached; contact via project owner)"

# ---------- letöltés (udvariasan, gyorsítótárral) ----------
class Letolto:
    def __init__(self, cache, szunet):
        self.cache, self.szunet, self.utolso = cache, szunet, 0.0
        os.makedirs(cache, exist_ok=True)
        self.hibak = 0

    def get(self, url_resz, kulcs):
        fn = os.path.join(self.cache, kulcs + ".html")
        if os.path.exists(fn):
            return open(fn, encoding="utf-8").read()
        for kiserlet in range(3):
            varj = self.szunet - (time.time() - self.utolso)
            if varj > 0: time.sleep(varj)
            self.utolso = time.time()
            try:
                req = urllib.request.Request(ALAP + url_resz, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=30) as r:
                    szoveg = r.read().decode("utf-8", errors="replace")
                open(fn, "w", encoding="utf-8").write(szoveg)
                self.hibak = 0
                return szoveg
            except urllib.error.HTTPError as e:
                if e.code in (404, 410, 500):   # tartósan hibás oldal: nem érdemes ismételni
                    print(f"  kihagyva ({kulcs}): HTTP {e.code}", file=sys.stderr)
                    return None
                print(f"  hiba ({kulcs}): {e}; újrapróbálom", file=sys.stderr)
                time.sleep(10 * (kiserlet + 1))
            except (urllib.error.URLError, OSError, http.client.HTTPException) as e:
                print(f"  hiba ({kulcs}): {e}; újrapróbálom", file=sys.stderr)
                time.sleep(10 * (kiserlet + 1))
        self.hibak += 1
        if self.hibak >= 5:
            sys.exit("Túl sok egymás utáni hiba, leállok (az oldal talán túlterhelt).")
        return None

# ---------- segédek ----------
def szoveg(s):
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s).replace("\xa0", " ").replace("\u2003", " ")
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n", s)).strip()

def tipus_orszag(s):
    """'megszűnt megállóhely SK (Szlovákia/Felvidék)' -> ('megszűnt megállóhely','SK')"""
    s = re.sub(r"\(.*?\)", "", s).strip()
    m = re.match(r"^(.*?)(?:\s+([A-Z]{1,3}))?$", s)
    return (m.group(1).strip(), m.group(2) or "") if m else (s, "")

# ---------- vonallista ----------
def vonalak_elemez(h):
    out = {}
    for num, nev in re.findall(r"index\.php\?o=vonkep&(?:amp;)?num=([\w]+)'[^>]*>(.*?)</a>", h, flags=re.S):
        nev = szoveg(nev)
        if nev and (num not in out or len(nev) > len(out[num])):
            out[num] = nev
    return out

# ---------- vonal oldal: állomások sorrendben ----------
def vonaloldal_elemez(h):
    """Visszaadja: [(az, sorrend, km)] a vonal állomásairól, a vonal sorrendjében."""
    rek, seen = [], set()
    for m in re.finditer(r"allomas\.php\?az=(\w+)", h):
        az = m.group(1)
        if az in seen: continue
        seen.add(az)
        km = re.search(r"\[([\d.,]+)\s*(?:&nbsp;|\s)*km\]", h[m.end():m.end() + 1500])
        rek.append((az, len(rek) + 1, km.group(1).replace(",", ".") if km else ""))
    return rek

# ---------- állomás oldal ----------
def allomas_elemez(h, az):
    d = {"az": az}
    t = re.search(r"<title>(.*?)</title>", h, flags=re.S)
    d["cim"] = szoveg(t.group(1)).split(" - Magyarország")[0] if t else ""
    m = re.search(r"<font size='5'[^>]*><b>(.*?)</b></font>(.*?)(?=<table width='113'|<td align='right')", h, flags=re.S)
    d["nev"] = szoveg(m.group(1)) if m else d["cim"]
    fej = m.group(2) if m else ""
    # a fejléc: [más nevek <br><br>] típus [ikonok] <br> vonallinkek
    elo = fej.split("index.php?o=vonkep")[0]
    elo = re.sub(r"<a [^>]*>.*?</a>|<img[^>]*>|<a [^>]*$", "", elo, flags=re.S)
    if "<br><br>" in elo:
        nev_html, tip_html = elo.rsplit("<br><br>", 1)
    else:
        nev_html, tip_html = "", elo
    alt = szoveg(nev_html).strip()
    d["alt_nevek_fejlec"] = re.sub(r"^\(|\)$", "", alt.rstrip("*").strip()).strip()
    sorok_t = [x for x in szoveg(tip_html).split("\n") if x.strip() and not x.strip().startswith("<")]
    d["tipus"], d["orszag"] = tipus_orszag(sorok_t[0]) if sorok_t else ("", "")
    if re.fullmatch(r"[A-Z]{1,3}", d["tipus"]):      # csak országkód áll a típus helyén
        d["tipus"], d["orszag"] = "", d["tipus"]
    d["vonalak"] = " | ".join(szoveg(x) for n, x in
                              re.findall(r"index\.php\?o=vonkep&num=(\w+)'><font size='2'>(.*?)</font>", fej, flags=re.S))
    # koordináta
    c = re.search(r"N(\d+\.\d+)°\s*E(\d+\.\d+)°", h)
    d["szelesseg"], d["hosszusag"] = (c.group(1), c.group(2)) if c else ("", "")
    # leírás: a koordinátatábla és az "Elnevezés" közti szöveg, címsorokkal
    i = h.find("Az állomás földrajzi koordinátái")
    j = h.find("name='korabbinev'")
    leiras = ""
    if i >= 0:
        seg = h[i: j if j > i else i + 20000]
        seg = seg[seg.find("</table>") + 8:] if "</table>" in seg else seg
        seg = re.sub(r"<h3>(.*?)</h3>", lambda mm: "\n## " + szoveg(mm.group(1)) + "\n", seg, flags=re.S)
        leiras = szoveg(seg)
    d["leiras"] = leiras
    # korábbi nevek (megjegyzéssel)
    nevek = []
    if j >= 0:
        nev_seg = h[j: j + 6000].split("<table", 1)[0]
        for n, megj in re.findall(r"- <font[^>]*><b>(.*?)</b></font>(.*?)<br>", nev_seg, flags=re.S):
            nevek.append((szoveg(n), szoveg(megj)))
    d["nevek"] = nevek
    # adatsorok: <th>címke</th><td>érték</td><td>megjegyzés</td>
    sorok = []
    for th, td1, td2 in re.findall(r"<th class='normal'[^>]*>(.*?)</th>\s*<td[^>]*>(.*?)</td>\s*<td[^>]*>(.*?)</td>", h, flags=re.S):
        sorok.append((szoveg(th), szoveg(td1), szoveg(td2)))
    d["mezok"] = sorok
    d["hozzaszolasok_szama"] = len(re.findall(r"elfogadott&nbsp;hozz", h))
    d["kep_szam"] = len(re.findall(r"kepek/p\d+/[sp]\d+\.jpg", h))
    return d

# ---------- adatbázis ----------
SEMA = """
CREATE TABLE IF NOT EXISTS vonalak(szam TEXT PRIMARY KEY, nev TEXT);
CREATE TABLE IF NOT EXISTS vonal_allomasok(vonal TEXT, sorrend INT, az TEXT, km TEXT, PRIMARY KEY(vonal, az));
CREATE TABLE IF NOT EXISTS allomasok(az TEXT PRIMARY KEY, nev TEXT, tipus TEXT, orszag TEXT, szelesseg TEXT, hosszusag TEXT,
  alt_nevek TEXT, vonalak TEXT, leiras TEXT, kep_szam INT, hozzaszolasok_szama INT, letoltve TEXT);
CREATE TABLE IF NOT EXISTS mezok(az TEXT, cimke TEXT, ertek TEXT, megjegyzes TEXT);
CREATE TABLE IF NOT EXISTS nevek(az TEXT, nev TEXT, megjegyzes TEXT);
"""
def db_nyit(kimenet):
    os.makedirs(kimenet, exist_ok=True)
    db = sqlite3.connect(os.path.join(kimenet, "vasutallomasok.sqlite"))
    db.executescript(SEMA)
    return db

def allomas_ment(db, d):
    db.execute("DELETE FROM allomasok WHERE az=?", (d["az"],))
    db.execute("DELETE FROM mezok WHERE az=?", (d["az"],))
    db.execute("DELETE FROM nevek WHERE az=?", (d["az"],))
    db.execute("INSERT INTO allomasok VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        (d["az"], d["nev"], d["tipus"], d["orszag"], d["szelesseg"], d["hosszusag"], d["alt_nevek_fejlec"],
         d["vonalak"], d["leiras"], d["kep_szam"], d["hozzaszolasok_szama"], time.strftime("%Y-%m-%d")))
    db.executemany("INSERT INTO mezok VALUES(?,?,?,?)", [(d["az"], *s) for s in d["mezok"]])
    db.executemany("INSERT INTO nevek VALUES(?,?,?)", [(d["az"], *n) for n in d["nevek"]])

def exportal(db, kimenet):
    for tabla in ["vonalak", "vonal_allomasok", "allomasok", "mezok", "nevek"]:
        cur = db.execute(f"SELECT * FROM {tabla}")
        with open(os.path.join(kimenet, f"{tabla}.csv"), "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f); w.writerow([c[0] for c in cur.description]); w.writerows(cur)
    print("CSV-k kész:", kimenet)

# ---------- fő program ----------
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("parancs", choices=["vonalak", "allomasok", "exportal"])
    ap.add_argument("--vonal", action="append", help="csak ez a vonalszám (többször is megadható)")
    ap.add_argument("--kimenet", default="vasutallomasok_adatbazis")
    ap.add_argument("--cache", default="vasutallomasok_cache")
    ap.add_argument("--szunet", type=float, default=2.0)
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    db = db_nyit(a.kimenet)
    le = Letolto(a.cache, a.szunet)
    if a.parancs == "exportal":
        return exportal(db, a.kimenet)
    h = le.get("vonalak.php", "vonalak")
    vonalak = vonalak_elemez(h)
    db.executemany("INSERT OR REPLACE INTO vonalak VALUES(?,?)", vonalak.items()); db.commit()
    print(f"{len(vonalak)} vonal a listában.")
    if a.parancs == "vonalak":
        return
    szamok = a.vonal or sorted(vonalak, key=lambda x: (not x.isdigit(), int(x) if x.isdigit() else 0, x))
    kell = []
    for n in szamok:
        oldal = le.get(f"index.php?o=vonkep&num={n}", f"vonal_{n}")
        if not oldal: continue
        for az, sor, km in vonaloldal_elemez(oldal):
            db.execute("INSERT OR REPLACE INTO vonal_allomasok VALUES(?,?,?,?)", (n, sor, az, km))
            if az not in kell: kell.append(az)
        db.commit()
        print(f"vonal {n}: {len(kell)} állomás eddig")
    if a.limit: kell = kell[:a.limit]
    for k, az in enumerate(kell, 1):
        oldal = le.get(f"allomas.php?az={az}", f"allomas_{az}")
        if not oldal: continue
        allomas_ment(db, allomas_elemez(oldal, az))
        if k % 25 == 0:
            db.commit(); print(f"  {k}/{len(kell)} állomás kész ({time.strftime('%H:%M')})", flush=True)
        if k % 500 == 0:
            exportal(db, a.kimenet)   # közbenső mentés, ha megszakadna
    db.commit()
    exportal(db, a.kimenet)
    import zipfile
    zn = os.path.join(a.kimenet, "KESZ_vasutallomasok_adatok.zip")
    with zipfile.ZipFile(zn, "w", zipfile.ZIP_DEFLATED) as z:
        for f in os.listdir(a.kimenet):
            if f.endswith((".csv", ".sqlite")): z.write(os.path.join(a.kimenet, f), f)
    print("KÉSZ! Ezt a fájlt küldd el:", os.path.abspath(zn))

if __name__ == "__main__":
    main()
