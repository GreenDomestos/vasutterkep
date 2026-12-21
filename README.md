# Magyar Vasúttörténeti Térkép

Interaktív térkép a magyar vasúthálózat fejlődéséről: vonalak és állomások nyitása, villamosítása és bezárása évről évre.

## Adatok frissítése

1. Cseréld le a `vasut_adatok_javitott.csv` fájlt az új változatra (ugyanazokkal az oszlopokkal).
2. Futtasd: `python csv_to_adatok.py vasut_adatok_javitott.csv` – ez újraírja az `adatok.js` fájlt.
3. Töltsd fel (commit) mindkét fájlt. A GitHub Pages pár perc alatt frissül.

Saját CSV kipróbálásához nyisd meg az oldalt `#feltoltes` végződéssel: ekkor megjelenik a CSV-feltöltő.

## Adatszerkesztő szakembereknek

A `szerkeszto/` oldal (élesben: https://greendomestos.github.io/vasutterkep/szerkeszto/) egy térkép nélküli felület
az `adatok/` mappa négy táblájának szerkesztéséhez:

- **Ellenőrizendő:** a hiányos vagy ellentmondásos szakaszok és állomások (eltérő végpont-dátumok, hiányzó nyitás, koordináta, típus).
- **Vonalak:** a vonal állomásai és a köztük lévő szakaszok sorrendben, közvetlenül szerkeszthető dátumokkal; állomás beszúrható vagy levehető.
- **Állomások**, **Szakaszok:** kereshető listák.

A dátumokat és időszakokat a felület ellenőrzi. Egy szakasz csak forrás megadásával jelölhető ellenőrzöttnek.
A módosítások a böngészőben piszkozatként megmaradnak. A **„Mentés a térképre”** gomb közvetlenül a `main` ágra menti őket
(egy commit a módosított `adatok/*.csv` táblákkal és az `adatok/modositasi_naplo.csv` naplóval), így a nyilvános térkép 1–2 perc múlva frissül.
Ehhez a szakembernek GitHub-fiók, közreműködői meghívás a tárolóba és egy `public_repo` jogú token kell (a szerkesztő GitHub-kapcsolat ablaka lépésenként leírja).
Mentéskor a szerkesztő a GitHubon lévő legfrissebb táblákra teszi rá a saját módosításait, így más közben mentett munkáját nem írja felül.
Kapcsolat nélkül a „Letöltés” gomb továbbra is CSV-ként adja a táblákat.
## Előnézet összevonás előtt

Minden pull requestnél (PR) automatikusan megjelenik egy megjegyzés „👀 Előnézet” címmel, két linkkel: **Térkép** és **Szerkesztő**.
Ezek a PR változatát mutatják, még az összevonás (merge) előtt, így a módosítás megnézhető, mielőtt az élő oldalra kerül.
A linkek a PR minden új módosításakor maguktól frissülnek (1–2 perc). A beállítás a `.github/workflows/elonezet.yml` fájlban van;
a linkeket a raw.githack.com ingyenes szolgáltatás adja, fiók nem kell hozzá.
