#!/usr/bin/env python3
"""A magyar Wikipédia vasútvonal-cikkeinek kigyűjtése a vonalak dátumaihoz.

Bemenet: vasutallomasok_adatbazis/vonalak.csv (szam,nev), amit a vasutallomasok_letolto.py készít.
Minden vonalhoz megkeresi a legvalószínűbb cikkeket (kereső), letölti a cikkek forrásszövegét,
és elmenti belőle: a bevezetőt, az információs dobozt (infobox) és a "Története" részt.
Kimenet: wikipedia_vonalak/vonalak_cikkek.json (+ gyorsítótár). Megszakadás után folytatja.
Csak a Python alapkönyvtárát használja. Kb. 600 kérés, 1,5 mp szünettel kb. 20-30 perc.

Használat:  python3 wikipedia_vonalak_letolto.py   [--limit N] [--szunet MP]
"""
import argparse, csv, json, os, re, sys, time, urllib.parse, urllib.request, urllib.error

API = "https://hu.wikipedia.org/w/api.php"
UA = "VTT-railway-history-research/1.0 (low volume; cached)"

class Kliens:
    def __init__(self, szunet): self.szunet, self.utolso = szunet, 0.0
    def get(self, params):
        url = API + "?" + urllib.parse.urlencode(params)
        for k in range(8):
            v = self.szunet - (time.time() - self.utolso)
            if v > 0: time.sleep(v)
            self.utolso = time.time()
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60) as r:
                    return json.loads(r.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                ido = int(e.headers.get("Retry-After", "0") or 0) or 30 * (k + 1)
                print(f"  HTTP {e.code}, várok {ido} mp", flush=True); time.sleep(ido)
            except (urllib.error.URLError, OSError, ValueError) as e:
                print(f"  hiba: {e}", flush=True); time.sleep(15 * (k + 1))
        sys.exit("Túl sok hiba, leállok. Indítsd újra később.")

def szakasz(szoveg):
    """bevezető + infobox + Története rész, rövidítve"""
    out = {"bevezeto": szoveg[:4500]}
    m = re.search(r"\{\{\s*(?:Infobox|Vasútvonal|vasútvonal)[^}]*?\n.*?\n\}\}", szoveg, flags=re.S | re.I)
    out["infobox"] = m.group(0)[:3000] if m else ""
    m = re.search(r"==\s*(?:Története|Történet|A vonal története|Vasúttörténet)[^=]*==(.*?)(?:\n==[^=]|\Z)", szoveg, flags=re.S | re.I)
    out["tortenet"] = m.group(1)[:7000] if m else ""
    return out

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--vonalak", default="vasutallomasok_adatbazis/vonalak.csv")
    ap.add_argument("--kimenet", default="wikipedia_vonalak"); ap.add_argument("--szunet", type=float, default=1.5)
    ap.add_argument("--limit", type=int, default=0); a = ap.parse_args()
    os.makedirs(a.kimenet, exist_ok=True)
    cache_fn = os.path.join(a.kimenet, "vonalak_cikkek.json")
    adat = json.load(open(cache_fn, encoding="utf-8")) if os.path.exists(cache_fn) else {"kereses": {}, "cikkek": {}}
    kl = Kliens(a.szunet)
    sorok = list(csv.DictReader(open(a.vonalak, encoding="utf-8-sig")))
    if a.limit: sorok = sorok[:a.limit]
    # 1) keresés vonalanként
    for i, s in enumerate(sorok, 1):
        if s["szam"] in adat["kereses"]: continue
        nev = re.sub(r"\(.*?\)", "", s["nev"]); nev = re.sub(r"\s*[-–]\s*", " ", nev).strip()
        r = kl.get({"action": "query", "list": "search", "srsearch": nev + " vasútvonal", "srlimit": 5, "format": "json", "srprop": ""})
        adat["kereses"][s["szam"]] = [h["title"] for h in r.get("query", {}).get("search", [])]
        if i % 25 == 0:
            json.dump(adat, open(cache_fn, "w", encoding="utf-8"), ensure_ascii=False); print(f"keresés {i}/{len(sorok)}", flush=True)
    json.dump(adat, open(cache_fn, "w", encoding="utf-8"), ensure_ascii=False)
    # 2) cikkek letöltése, 20-asával
    kell = sorted({t for ts in adat["kereses"].values() for t in ts} - set(adat["cikkek"]))
    for k in range(0, len(kell), 20):
        cs = kell[k:k + 20]
        r = kl.get({"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
                    "format": "json", "formatversion": 2, "titles": "|".join(cs), "redirects": 1})
        for p in r.get("query", {}).get("pages", []):
            if "revisions" in p: adat["cikkek"][p["title"]] = szakasz(p["revisions"][0]["slots"]["main"]["content"])
        for c in cs: adat["cikkek"].setdefault(c, adat["cikkek"].get(c, {}))
        json.dump(adat, open(cache_fn, "w", encoding="utf-8"), ensure_ascii=False)
        print(f"cikkek {min(k+20,len(kell))}/{len(kell)}", flush=True)
    import zipfile
    zn = os.path.join(a.kimenet, "KESZ_wikipedia_vonalak.zip")
    with zipfile.ZipFile(zn, "w", zipfile.ZIP_DEFLATED) as z: z.write(cache_fn, "vonalak_cikkek.json")
    print("KÉSZ! Ezt a fájlt küldd el:", os.path.abspath(zn))

if __name__ == "__main__": main()
