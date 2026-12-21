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
A módosítások a böngészőben piszkozatként megmaradnak. A „Változások letöltése” gomb a módosított táblákat teljes CSV-ként
és egy módosítási naplót ad; ezeket kell kicserélni az `adatok/` mappában.
