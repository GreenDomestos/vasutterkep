#!/usr/bin/env python3
"""Második, célzott letöltő: a határon túli vonalak, amelyekhez még nincs nyitási dátum (147 db); kb. 400 kérés, 6 mp szünettel.

Az első körben csak egy nyelven és a végpontok néhány névváltozatával kerestünk. Most minden vonalhoz
- több nyelven keresünk (a vonal országának nyelve + angol + a szomszédos nyelvek: a szerb vonalaknál horvát is, a romániaiaknál magyar nélkül),
- minden névváltozattal, cirill és latin írással is (a szerb neveket átírjuk),
- és "vasútvonal" szavakkal is ("pruga", "пруга", "calea ferată", "trať", "railway") kombinálva.
Bemenet: kulfoldi_hianyzo_vonalak.json (ugyanabban a mappában). Kimenet: kulfoldi_hianyzo/hianyzo_cikkek.json és KESZ_kulfoldi_hianyzo.zip.
Megszakadás után folytatja. Csak a Python alapkönyvtárát használja; futtatás: futtat_kulfoldi_hianyzo.bat vagy python kulfoldi_hianyzo_letolto.py
"""
import argparse, json, os, re, sys, time, urllib.parse, urllib.request, urllib.error, zipfile

UA = "VTT-railway-history-research/1.0 (low volume; cached)"
CIRILL = {'a':'а','b':'б','c':'ц','č':'ч','ć':'ћ','d':'д','đ':'ђ','e':'е','f':'ф','g':'г','h':'х','i':'и','j':'ј','k':'к','l':'л','m':'м','n':'н','o':'о','p':'п','r':'р','s':'с','š':'ш','t':'т','u':'у','v':'в','z':'з','ž':'ж'}
SZO = {'sr': ['pruga', 'пруга'], 'hr': ['pruga', 'željeznička pruga'], 'ro': ['calea ferată', 'linia'], 'sk': ['trať', 'železničná trať'], 'de': ['Bahnstrecke'], 'cs': ['trať'], 'en': ['railway line']}
TOBB = {'sr': ['hr'], 'hr': [], 'ro': [], 'sk': [], 'de': [], 'cs': []}   # csak a főnyelv + ahol kell, egy szomszéd: kevés kérés, hogy a Wikipédia ne lassítson

def cirillre(s):
    if re.search(r'[\u0400-\u04FF]', s): return s
    t = s.lower(); o = ''
    i = 0
    while i < len(t):
        if t[i:i+2] in ('lj', 'nj', 'dž'): o += {'lj': 'љ', 'nj': 'њ', 'dž': 'џ'}[t[i:i+2]]; i += 2; continue
        o += CIRILL.get(t[i], t[i]); i += 1
    return o[:1].upper() + o[1:]

class Kliens:
    def __init__(self, szunet): self.szunet, self.utolso = szunet, 0.0
    def get(self, nyelv, params):
        url = f"https://{nyelv}.wikipedia.org/w/api.php?" + urllib.parse.urlencode(params)
        for k in range(8):
            v = self.szunet - (time.time() - self.utolso)
            if v > 0: time.sleep(v)
            self.utolso = time.time()
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60) as r:
                    return json.loads(r.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                ido = int(e.headers.get("Retry-After", "0") or 0) or 60 * (k + 1)
                print(f"  HTTP {e.code}, várok {ido} mp", flush=True); time.sleep(ido)
            except (urllib.error.URLError, OSError, ValueError) as e:
                print(f"  hiba: {e}", flush=True); time.sleep(15 * (k + 1))
        sys.exit("Túl sok hiba, leállok. Indítsd újra később.")

def kereso_kifejezesek(v, ny):
    el = list(dict.fromkeys(v["elso"] + ([cirillre(n) for n in v["elso"]] if ny == 'sr' else [])))
    ut = list(dict.fromkeys(v["utolso"] + ([cirillre(n) for n in v["utolso"]] if ny == 'sr' else [])))
    q = []
    for x in el[:4]:
        for y in ut[:4]:
            if bool(re.search(r'[\u0400-\u04FF]', x)) == bool(re.search(r'[\u0400-\u04FF]', y)): q.append(f"{x} {y}")
    szavak = SZO.get(ny, [])
    for x in el[:2]:
        for y in ut[:2]:
            for sz in szavak[:2]: q.append(f"{sz} {x} {y}")
    return list(dict.fromkeys(q))[:4]

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--bemenet", default="kulfoldi_hianyzo_vonalak.json")
    ap.add_argument("--kimenet", default="kulfoldi_hianyzo"); ap.add_argument("--szunet", type=float, default=6.0)
    a = ap.parse_args()
    os.makedirs(a.kimenet, exist_ok=True)
    fn = os.path.join(a.kimenet, "hianyzo_cikkek.json")
    adat = json.load(open(fn, encoding="utf-8")) if os.path.exists(fn) else {"kereses": {}, "cikkek": {}}
    vonalak = json.load(open(a.bemenet, encoding="utf-8"))
    kl = Kliens(a.szunet)
    for i, v in enumerate(vonalak, 1):
        for ny in [v["nyelv"]] + TOBB.get(v["nyelv"], ['en']):
            kulcs = f'{v["szam"]}@{ny}'
            if kulcs in adat["kereses"]: continue
            talalat = []
            for q in kereso_kifejezesek(v, ny):
                r = kl.get(ny, {"action": "query", "list": "search", "srsearch": q, "srlimit": 5, "format": "json", "srprop": ""})
                talalat += [h["title"] for h in r.get("query", {}).get("search", []) if h["title"] not in talalat]
                if len(talalat) >= 3: break
            adat["kereses"][kulcs] = {"vonal": v["szam"], "nyelv": ny, "cimek": talalat}
        if i % 10 == 0:
            json.dump(adat, open(fn, "w", encoding="utf-8"), ensure_ascii=False); print(f"keresés {i}/{len(vonalak)}", flush=True)
    json.dump(adat, open(fn, "w", encoding="utf-8"), ensure_ascii=False)
    kell = {}
    for k in adat["kereses"].values():
        for c in k["cimek"]:
            if f'{k["nyelv"]}:{c}' not in adat["cikkek"]: kell.setdefault(k["nyelv"], set()).add(c)
    for ny, cs in kell.items():
        cs = sorted(cs)
        for k in range(0, len(cs), 20):
            r = kl.get(ny, {"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
                            "format": "json", "formatversion": 2, "titles": "|".join(cs[k:k + 20]), "redirects": 1})
            for p in r.get("query", {}).get("pages", []):
                if "revisions" in p: adat["cikkek"][f'{ny}:{p["title"]}'] = p["revisions"][0]["slots"]["main"]["content"][:40000]
            for c in cs[k:k + 20]: adat["cikkek"].setdefault(f"{ny}:{c}", "")
            json.dump(adat, open(fn, "w", encoding="utf-8"), ensure_ascii=False)
            print(f"cikkek ({ny}) {min(k+20, len(cs))}/{len(cs)}", flush=True)
    zn = os.path.join(a.kimenet, "KESZ_kulfoldi_hianyzo.zip")
    with zipfile.ZipFile(zn, "w", zipfile.ZIP_DEFLATED) as z: z.write(fn, "hianyzo_cikkek.json")
    print("KÉSZ! Ezt a fájlt küldd el:", os.path.abspath(zn))

if __name__ == "__main__": main()
