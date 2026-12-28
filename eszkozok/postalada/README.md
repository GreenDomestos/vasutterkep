# A javítások postaládájának beállítása (egyszer, kb. 5 perc)

1. Nyiss egy új Google-táblázatot (https://sheets.new), és nevezd el, például „Vasúttérkép javítások”.
2. Menü: **Bővítmények → Apps Script**. Töröld, ami ott van, és másold be a `Kod.gs` teljes tartalmát. Mentés.
3. Fent válaszd ki a **beallitas** függvényt, és nyomd meg a **Futtatás** gombot. A Google engedélyt kér, hogy a program elérje a táblázatodat.
4. Jobb felül **Üzembe helyezés → Új üzembe helyezés**, típus: **Webalkalmazás**. Végrehajtás: **Én**. Hozzáférés: **Bárki**. Üzembe helyezés.
5. A kapott, `https://script.google.com/macros/s/…/exec` alakú cím kerül a `szerkeszto/postalada.js` fájl `POSTALADA_CIM` sorába. Ez a cím nyilvános lehet.
6. A táblázat **Kulcs** lapján lévő hosszú kulcsot csak a jóváhagyó oldalra másold be (`szerkeszto/jovahagyas.html`). Ezt ne add tovább, és ne tedd a tárolóba.

Beküldeni bárki tud, aki eléri a szerkesztőt; olvasni és jóváhagyni csak a kulccsal lehet. A térképre semmi nem kerül ki jóváhagyás nélkül.
