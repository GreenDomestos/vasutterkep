# Magyar Vasúttörténeti Térkép

Interaktív térkép a magyar vasúthálózat fejlődéséről: vonalak és állomások nyitása, villamosítása és bezárása évről évre.

## Adatok frissítése

1. Cseréld le a `vasut_adatok_javitott.csv` fájlt az új változatra (ugyanazokkal az oszlopokkal).
2. Futtasd: `python csv_to_adatok.py vasut_adatok_javitott.csv` – ez újraírja az `adatok.js` fájlt.
3. Töltsd fel (commit) mindkét fájlt. A GitHub Pages pár perc alatt frissül.

Saját CSV kipróbálásához nyisd meg az oldalt `#feltoltes` végződéssel: ekkor megjelenik a CSV-feltöltő.

## Adatszerkesztő szakembereknek

**Egyszerű szerkesztő** (`szerkeszto/`): a nyilvános térkép fehér párja, négy füllel (Vonalak, Teendők, Ellenőrzés, Javításaim), szűrőkkel; a térkép mindig azt emeli ki, amit a lista mutat. A szakember fiók nélkül, a nevével és a forrással küldi be a javításait.
A beküldések egy Google-táblázatba érkeznek (beállítás: `eszkozok/postalada/README.md`), a szakemberek a szerkesztő Ellenőrzés fülén ellenőrzik egymást, és amit elfogadtak, azt a térkép gazdája a `szerkeszto/mentes.html` oldalon egy gombbal teszi ki.
Előnézetben, amíg nincs beállított postaláda, egy próba-postaláda működik, amely csak az adott böngészőben él.

**Részletes nézet** (`szerkeszto/reszletes.html`), haladóknak:

Ez egy térkép nélküli felület
az `adatok/` mappa négy táblájának szerkesztéséhez:

- **Ellenőrizendő:** a hiányos vagy ellentmondásos szakaszok és állomások (eltérő végpont-dátumok, hiányzó nyitás, koordináta, típus).
- **Vonalak:** a vonal állomásai és a köztük lévő szakaszok sorrendben, közvetlenül szerkeszthető dátumokkal; állomás beszúrható vagy levehető.
- **Állomások**, **Szakaszok:** kereshető listák.

A fejléc **Térkép** gombja egy kis térképet nyit a szerkesztő mellé: a szerkesztett vonalat (zöld), szakaszt vagy állomást (narancs) mutatja, és a térképre kattintva a szerkesztő odaugrik.
A dátumokat és időszakokat a felület ellenőrzi. Egy szakasz csak forrás megadásával jelölhető ellenőrzöttnek.
A módosítások a böngészőben piszkozatként megmaradnak. A **„Mentés a térképre”** gomb közvetlenül a `main` ágra menti őket
(egy commit a módosított `adatok/*.csv` táblákkal és az `adatok/modositasi_naplo.csv` naplóval), így a nyilvános térkép 1–2 perc múlva frissül.
Ehhez a szakembernek GitHub-fiók, közreműködői meghívás a tárolóba és egy `public_repo` jogú token kell (a szerkesztő GitHub-kapcsolat ablaka lépésenként leírja).
Mentéskor a szerkesztő a GitHubon lévő legfrissebb táblákra teszi rá a saját módosításait, így más közben mentett munkáját nem írja felül.
Kapcsolat nélkül a „Letöltés” gomb továbbra is CSV-ként adja a táblákat.
## Előnézet összevonás előtt

Minden pull requestnél (PR) automatikusan megjelenik egy megjegyzés „👀 Előnézet” címmel, két linkkel: **Térkép** és **Szerkesztő**.
Ezek a PR változatát mutatják a GitHub Pages-en (`https://greendomestos.github.io/vasutterkep/elonezet/pr-<szám>/`),
még az összevonás (merge) előtt. Az előnézeti oldalak alján narancssárga „ELŐNÉZET” sáv jelzi, hogy nem az élő oldalt látod.
A PR minden új módosításakor az előnézet pár perc alatt magától frissül; a PR lezárása után eltűnik.

A közzétételt a `.github/workflows/oldal.yml` végzi (a main ágat is ez teszi ki a főoldalra).
Feltétele: **Settings → Pages → Build and deployment → Source: „GitHub Actions”**.

## Angol felület

A nyilvános térkép alapból magyar, a cím melletti HU / EN gombbal (vagy a `?lang=en` linkkel) angolra vált. A fordítás egy szótár a `vtt-angol.js` fájlban: ha új magyar szöveg vagy új esemény kerül a térképre, ott kell angol párt adni neki, különben magyarul marad. Az állomás- és vonalnevek, forráscímek magyarul maradnak.
