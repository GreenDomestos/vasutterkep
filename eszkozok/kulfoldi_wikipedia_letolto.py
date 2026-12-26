#!/usr/bin/env python3
"""A határon túli vonalak cikkeinek letöltése a szlovák, román, horvát, szerb, német... Wikipédiából.

Bemenet: kulfoldi_vonalak.json (ugyanabban a mappában). Minden vonalhoz a végpontok helyi neveivel keres,
majd letölti a találatok forrásszövegét (a dátumok kiolvasását én végzem).
Kimenet: kulfoldi_wikipedia/kulfoldi_cikkek.json és KESZ_kulfoldi_wikipedia.zip. Megszakadás után folytatja.
Kb. 300-400 kérés, 3 mp szünettel és a Wikipédia lassításaival kb. 1-2 óra. Csak a Python alapkönyvtárát használja.
"""
import argparse, json, os, re, sys, time, unicodedata, urllib.parse, urllib.request, urllib.error, zipfile

UA = "VTT-railway-history-research/1.0 (low volume; cached)"

def norm(s):
    s = unicodedata.normalize("NFKD", s.lower()); s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9 ]+", " ", s).split()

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
                ido = int(e.headers.get("Retry-After", "0") or 0) or 30 * (k + 1)
                print(f"  HTTP {e.code}, várok {ido} mp", flush=True); time.sleep(ido)
            except (urllib.error.URLError, OSError, ValueError) as e:
                print(f"  hiba: {e}", flush=True); time.sleep(15 * (k + 1))
        sys.exit("Túl sok hiba, leállok. Indítsd újra később.")

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--bemenet", default="kulfoldi_vonalak.json")
    ap.add_argument("--kimenet", default="kulfoldi_wikipedia"); ap.add_argument("--szunet", type=float, default=3.0)
    a = ap.parse_args()
    os.makedirs(a.kimenet, exist_ok=True)
    fn = os.path.join(a.kimenet, "kulfoldi_cikkek.json")
    adat = json.load(open(fn, encoding="utf-8")) if os.path.exists(fn) else {"kereses": {}, "cikkek": {}}
    vonalak = json.load(open(a.bemenet, encoding="utf-8"))
    kl = Kliens(a.szunet)
    for i, v in enumerate(vonalak, 1):
        if v["szam"] in adat["kereses"]: continue
        talalat = []
        lekerdezesek = []
        for x, y in [(v["elso"][-1] if len(v["elso"]) > 1 else v["elso"][0], v["utolso"][-1] if len(v["utolso"]) > 1 else v["utolso"][0]),
                     (v["elso"][1] if len(v["elso"]) > 1 else v["elso"][0], v["utolso"][1] if len(v["utolso"]) > 1 else v["utolso"][0]),
                     (v["elso"][0], v["utolso"][0])]:
            if (x, y) not in lekerdezesek: lekerdezesek.append((x, y))
        vegek = [set(sum([norm(n) for n in v["elso"]], [])), set(sum([norm(n) for n in v["utolso"]], []))]
        for x, y in lekerdezesek[:3]:
            r = kl.get(v["nyelv"], {"action": "query", "list": "search", "srsearch": f"{x} {y}", "srlimit": 5, "format": "json", "srprop": ""})
            cimek = [h["title"] for h in r.get("query", {}).get("search", [])]
            talalat += [c for c in cimek if c not in talalat]
            if any(vegek[0] & set(norm(c)) and vegek[1] & set(norm(c)) for c in cimek): break   # van olyan cím, amiben mindkét végpont szerepel
        adat["kereses"][v["szam"]] = {"nyelv": v["nyelv"], "cimek": talalat}
        if i % 20 == 0:
            json.dump(adat, open(fn, "w", encoding="utf-8"), ensure_ascii=False); print(f"keresés {i}/{len(vonalak)}", flush=True)
    json.dump(adat, open(fn, "w", encoding="utf-8"), ensure_ascii=False)
    kell = {}
    for sz, k in adat["kereses"].items():
        for c in k["cimek"]:
            if f'{k["nyelv"]}:{c}' not in adat["cikkek"]: kell.setdefault(k["nyelv"], set()).add(c)
    for ny, cs in kell.items():
        cs = sorted(cs)
        for k in range(0, len(cs), 20):
            r = kl.get(ny, {"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
                            "format": "json", "formatversion": 2, "titles": "|".join(cs[k:k + 20]), "redirects": 1})
            for p in r.get("query", {}).get("pages", []):
                if "revisions" in p: adat["cikkek"][f'{ny}:{p["title"]}'] = p["revisions"][0]["slots"]["main"]["content"][:40000]
            for c in cs[k:k + 20]: adat["cikkek"].setdefault(f"{ny}:{c}", adat["cikkek"].get(f"{ny}:{c}", ""))
            json.dump(adat, open(fn, "w", encoding="utf-8"), ensure_ascii=False)
            print(f"cikkek ({ny}) {min(k+20, len(cs))}/{len(cs)}", flush=True)
    zn = os.path.join(a.kimenet, "KESZ_kulfoldi_wikipedia.zip")
    with zipfile.ZipFile(zn, "w", zipfile.ZIP_DEFLATED) as z: z.write(fn, "kulfoldi_cikkek.json")
    print("KÉSZ! Ezt a fájlt küldd el:", os.path.abspath(zn))

if __name__ == "__main__": main()
