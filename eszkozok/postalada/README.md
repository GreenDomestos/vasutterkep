# A javítások postaládájának beállítása (egyszer, kb. 10 perc)

A beküldések egy Google-táblázatba érkeznek. Az a táblázat abban a Google-fiókban lesz, amelyikkel létrehozod, ezért **nyiss a projektnek egy külön, ingyenes Google-fiókot**, és minden lépést abban végezz. Így semmi nem kerül a saját dolgaid közé, és a hozzáférés később másnak is átadható.

1. Lépj be a projekt Google-fiókjával, nyiss egy új táblázatot (https://sheets.new), és nevezd el, például „Vasúttérkép javítások”.
2. Menü: **Bővítmények → Apps Script**. Töröld, ami ott van, és másold be a `Kod.gs` teljes tartalmát. Mentés.
3. Fent válaszd ki a **beallitas** függvényt, és nyomd meg a **Futtatás** gombot. A Google engedélyt kér, hogy a program elérje a táblázatot.
4. Jobb felül **Üzembe helyezés → Új üzembe helyezés**, típus: **Webalkalmazás**. Végrehajtás: **Én**. Hozzáférés: **Bárki**. Üzembe helyezés.
5. A kapott, `https://script.google.com/macros/s/…/exec` alakú cím kerül a `szerkeszto/postalada.js` fájl `POSTALADA_CIM` sorába. Ez a cím nyilvános lehet.
6. A táblázat **Kulcs** lapján lévő hosszú kulcsot csak a mentő oldalra másold be (`szerkeszto/mentes.html`). Ezt ne add tovább, és ne tedd a tárolóba.

## Szakember meghívása

Töltsd újra a táblázatot. A felső menüben megjelenik a **Vasúttérkép → Új szakember meghívása**. Írd be a nevét, és küldd el neki a kapott linket. A link csak az övé, erről tudjuk, kinek a véleménye. Ha törlöd a sorát a **Szakértők** lapról, a linkje többé nem működik.

## Hogyan dől el egy javítás?

- Beküldeni bárki tud, véleményt mondani csak meghívóval lehet.
- A meghívott beküldő saját javítása egy „jó” szavazatnak számít, de a sajátjára nem szavazhat.
- A meghívott beküldő visszavonhatja a saját beküldését, amíg más nem mondott róla véleményt.
- A meghívottak a javítások alatt beszélgethetnek is. A saját hozzászólását mindenki törölheti; a hozzászólás nem számít szavazatnak.
- Elfogadva: kettővel több a „jó”, mint a „nem jó”. Elvetve: kettővel több a „nem jó”. A kettő között vitás, és bárki hozzászólhat.
- A térkép gazdája nem ellenőriz: a `szerkeszto/mentes.html` oldalon egy gombbal kiteszi az elfogadottakat.
