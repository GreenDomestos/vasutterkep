# Irodalmi források

## Frisnyák Zsuzsa: A magyarországi közlekedés krónikája 1750–2000

História Könyvtár, Kronológiák, adattárak 7., MTA Történettudományi Intézet, Budapest, 2001.

Csak tényadat került át (nyitás napja, két végállomás, hossz, oldalszám); a mű szövege nem.

- `frisnyak_nyitasok.csv` – minden kiolvasott és az állomásokhoz hozzárendelt nyitási bejegyzés.
  `allapot`: `tiszta` (a hozzárendelt szakaszok nem mondanak ellent), `reszben` (egy-két szakasz ellentmond, valószínűleg
  a szakaszsor határa téves), `ellenorizendo` (nem épült be).
  `oldal` = a nyomtatott könyv oldalszáma, `pdf_oldal` = a PDF-fájl oldala.
- `frisnyak_elteresek.csv` – szakaszonként, ahol a mű dátuma eltér az érvényestől, vagy a párosítás bizonytalan.

Az érvényes adatokban a forrás a `szakaszok.forras` mezőben és a `datum_valtozatok.csv` `eredet = irodalom` soraiban látszik
(lásd `../MODSZERTAN.md` 6.5).

Módszer: a PDF szövegét oszloponként kiolvasva a „Megnyílik / forgalomba helyezik …” bejegyzések „A–B közötti” vonalszakaszait
az állomásnevek (és régi nevek) alapján a vonalak állomássorához rendeltük; a két végállomás közti összes szakasz kapta a dátumot.
Ellenőrzés: ahol a mű megadja a hosszt, az állomások koordinátáiból számolt hosszhoz hasonlítottuk.

## Strach: Geschichte der Eisenbahnen der Österreichisch-Ungarischen Monarchie, III. kötet (1898)

- `strach_probakor.csv` – a próbakörben gépi felismeréssel kiolvasott nyitási bejegyzések (34 db).
- `strach_bizonytalan.csv` – azok, amelyeknél a vonalszám-hozzárendelés vagy a dátum nem egyértelmű (24 db): ezek NEM kerültek be az adatokba, kézi ellenőrzést várnak.
- Bekerült: 11 bejegyzés, ahol mindkét végállomás egyértelműen azonosítható a vonalon és a dátum napra pontos (`eszkozok/strach_felismeres.py`, majd `bovites_import.py --strach`).
- Forrásprioritás: könyv > Wikipédia. Ahol könyv-adat van, az számít; a Wikipédia csak ott marad, ahol könyv nincs.

## Kis magyar vonalak: hu.wikipedia (kis_vonalak_wikipedia.csv)

A mellékvonalak, kisvasutak és HÉV-vonalak nyitási dátumát először a Frisnyák-krónika teljes szövegéből (6 vonal, oldalszámmal), utána a magyar Wikipédia vonalcikkeiből olvastuk ki (35 vonal; `eszkozok/kis_vonalak_datumai.py` írja be).
Csak tényadat (év, nap) került át, a `mi_alapjan` oszlop saját szavunkkal mondja meg, a cikk melyik állítására épül.
A `?` végű dátum bizonytalan (pl. a vonal egy része épült akkor, vagy csak az építés éve ismert). Minden ilyen sor `ellenorzendo` állapotú.
Ahol a könyv és a Wikipédia eltér (pl. a szentendrei HÉV: 1889.01.05. a könyvben, 1888.08.17. a Wikipédiában), a könyv dátuma áll, `?`-lel, és a megjegyzés említi az eltérést.
