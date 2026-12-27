# Adattáblák

A térkép az `adatok/` mappa négy táblájából dolgozik:

- `allomasok.csv` – állomásonként egy sor (név, régi nevek, típus, koordináta, saját dátumok)
- `vonalak.csv` – vonalanként egy sor
- `vonal_allomasok.csv` – melyik állomás melyik vonalon, hányadikként; a vonalon érvényes villamosítás és bezárási időszakok
- `szakaszok.csv` – két szomszédos állomás közti pályadarab: építés kezdete, nyitás, villamosítás, bezárások, teher- és turisztikai forgalom (kivételek a bezárások között), elbontás

Mellettük két segédtábla van, ezeket a térkép nem olvassa, csak a szerkesztő:

- `datum_valtozatok.csv` – az eredeti és az AI által keresett dátumok egymás mellett, biztossággal és indoklással; ebből választ a szerkesztő ▾ gombja
- `valtozat_forrasok.csv` – a változatokhoz tartozó webes források

Egy szakasz akkor jelenik meg, ha van nyitási dátuma. Ha a szakasznak saját bezárása vagy elbontása van, az dönti el,
mikor piros; ha nincs, a térkép a régi módon a két végállomás bezárásaiból számol.

Ha a táblák nem tölthetők be (pl. a fájlt helyben, böngészőben nyitod meg), vagy a cím végén `#regi` áll,
a térkép a beágyazott `adatok.js`-t használja (a régi, egy táblás CSV).
A táblákat eredetileg az `adatok/szetbontas.py` gyártotta a `vasut_adatok_javitott.csv`-ből.
Az `adatok/atallas.py` hozta a táblákat a `MODSZERTAN.md` szerinti formára (új oszlopok, egységes dátumok, szakaszonkénti bezárás és villamosítás). A szerkesztési szabályok az `adatok/MODSZERTAN.md`-ben vannak.

Saját CSV kipróbálásához nyisd meg az oldalt `#feltoltes` végződéssel: ekkor megjelenik a CSV-feltöltő.

## Dátum nélküli vonalak

Ha egy vonal egyik szakaszának sincs nyitási dátuma, az adatban benne van (a vasutallomasok.hu-ról), de a térképen alapból rejtett.
A **Szűrők → „Dátum nélküli vonalak”** pipával lilán jelenik meg, az időcsúszkától függetlenül. Az ellenőrző szkript ezekre
nem hibát, hanem figyelmeztetést ad. Amint egy szakasz nyitási dátumot kap, a vonal a szokásos módon az időben jelenik meg.

## „Csak Magyarország” szűrő

A Szűrők → „Csak Magyarország (mai határok)” pipa alapból be van kapcsolva: ekkor azok a vonalak látszanak, amelyeknek legalább egy állomása a mai Magyarország területén van,
**végig a végpontjukig**, vagyis a határon túli részük is (a határt az `adatok/magyarorszag_hatar.json` adja, a böngésző számolja ki az állomások koordinátájából).
Az ilyen vonalak állomásai is látszanak. Kikapcsolva minden vonal megjelenik. A „Dátum nélküli vonalak” pipától független.
Ahol egy vonal átlépi a határt, a térképen kis „határ” jel áll (nagyítva látszik), a jobb oldali vonallistában pedig „határ” felirat.

## Térkép-jelzések

- **Állomások** pipa (Szűrők): az állomás-jelek ki- és bekapcsolása.
- Kisvasúti állomások fele akkora jellel jelennek meg, mint a normálok.
- Az állomás követi a vonal állapotát: ha a rajta átmenő látható szakaszok mind bezártak, az állomás is piros. Fordítva nem: az állomás saját bezárása nem zárja a vonalat.
- Lejátszáskor az épülő szakasz villog, a frissen megnyílt szakasz pedig egy pillanatra felvillan; a lejátszás sebessége az eltelt valós időtől függ, nem a gép gyorsaságától.

## Állomások helye a település nevéből

Ahol az állomásnak nincs saját koordinátája, a hely becsült (`koordinata_becsult = igen`, a térképen négyzetes jel). Ezt a becslést két úton javítottuk:
az állomás nevéből az OpenStreetMap keresőjével (`eszkozok/osm_helykereso.py`, majd `eszkozok/helyek_telepulesbol.py --dont/--beir`),
a döntéseket a `irodalom/helyek_telepulesbol.csv` tartalmazza (`beirva` = beírt hely, `ellenorizendo` = több jelölt vagy messze esik a régi becsléstől, `nincs` = nem találtuk).
A beírt helyek megjegyzése: „hely a település nevéből becsült (OpenStreetMap: …)”. Az egymásra eső becsült helyű állomásokat a `--szetszor` parancs a vonaluk irányában szétteríti (kb. 120 m-enként).
