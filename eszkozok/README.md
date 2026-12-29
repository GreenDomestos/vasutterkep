# Eszközök

## vasutallomasok_letolto.py
A vasutallomasok.hu szöveges adatait (név, típus, ország, koordináta, dátumos adatsorok, leírás, vonalak sorrendje km-ekkel) tölti le egy saját SQLite adatbázisba, és CSV-ket exportál belőle. Fotót nem tölt le. Udvarias (2 mp szünet), gyorsítótáras, megszakítás után folytatható. A használata a fájl elején olvasható.

## datum_potlo.py
Éjszakára hagyható szkript (először tömeges Wikidata- és OSM-lekérdezés, utána cikkes keresés a maradékra), amely a dátum nélküli (főleg külföldi) vonalakhoz dátumjelölteket gyűjt külföldi nyelvű Wikipédia-cikkekből, a Wikidatából és az OpenStreetMap-ből. Nem ír az adatbázisba: javaslat-táblázatot készít (`datum_potlas/datum_javaslatok.csv`, `vonalankent_osszegzes.csv`), minden dátumhoz forrás-linkkel, szó szerinti idézettel és bizonytalansággal. Megszakítás után folytatja, udvarias (3 mp szünet). Használat a fájl elején. Bemenete: `adatok/irodalom/datum_nelkuli_vonalak.csv`.
