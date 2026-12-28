# Adatbázis-módszertan: szerkesztés és olvasás

Ez a leírás a Magyar Vasúttörténeti Térkép adatainak közös szabálykönyve. Annak szól, aki az adatokat **szerkeszti** (szakemberek, a szerkesztőfelület), annak, aki **ellenőrzi és jóváhagyja**, és annak, ami az adatokat **olvassa** (a nyilvános térkép).

Ha a szerkesztőfelület, a térkép vagy egy szkript mást csinál, mint ami itt áll, akkor vagy a programot, vagy ezt a leírást kell javítani, hogy újra egyezzenek.

**Tartalom**

1. [Alapelvek](#1-alapelvek)
2. [A négy tábla és kapcsolataik](#2-a-négy-tábla-és-kapcsolataik)
3. [Mezők táblánként](#3-mezők-táblánként)
4. [Formátumszabályok](#4-formátumszabályok)
5. [Állapotok: hogyan lesz a dátumokból térkép](#5-állapotok-hogyan-lesz-a-dátumokból-térkép)
6. [Források és bizonytalan adatok](#6-források-és-bizonytalan-adatok)
7. [Szerkesztési és jóváhagyási folyamat](#7-szerkesztési-és-jóváhagyási-folyamat)
8. [Verziókezelés és mentés](#8-verziókezelés-és-mentés)
9. [Olvasási módszertan: így olvassa a térkép az adatokat](#9-olvasási-módszertan-így-olvassa-a-térkép-az-adatokat)
10. [Ellenőrző szkript és a mostani állapot](#10-ellenőrző-szkript-és-a-mostani-állapot)
11. [Átállás a régi mezőkről](#11-átállás-a-régi-mezőkről)
12. [Szójegyzék](#12-szójegyzék)

---

## 1. Alapelvek

1. **Minden adat egy helyen van.** Egy állomás adatai az `allomasok` táblában, egy pályadarab adatai a `szakaszok` táblában szerepelnek, egyszer. Semmit nem másolunk több sorba.
2. **Az állomás és a pálya két külön dolog.** Egy megálló bezárása nem zárja le a pályát, és egy pálya bezárása nem szünteti meg az állomásépületet.
3. **Az állapotot nem írjuk be, hanem kiszámoljuk.** Nincs „aktív” vagy „megszűnt” oszlop. Csak eseménydátumok vannak (építés, nyitás, villamosítás, bezárás, elbontás), és a térkép ezekből számolja ki, mi látszik egy adott hónapban.
4. **Nincs adat forrás nélkül.** Minden új vagy módosított dátum mellé forrás kerül.
5. **A bizonytalanságot jelöljük, nem eltitkoljuk.** A pontatlan dátum is jobb a semminél, ha jelölve van, hogy pontatlan.
6. **Sort nem törlünk, és azonosítót nem írunk át.** Ami megszűnt, az bezárási dátumot kap. Törölni csak a hibásan felvett, soha nem létezett tételt lehet (lásd [7.5](#75-mit-nem-szabad)).

---

## 2. A négy tábla és kapcsolataik

```
 vonalak                vonal_allomasok                 allomasok
┌──────────────┐       ┌──────────────────────┐        ┌───────────────────┐
│ vonal_szam ◄─┼───────┤ vonal_szam           │        │ allomas_id ◄──┐   │
│ vonal_nev    │       │ sorrend (1, 2, 3 …)  │        │ nev, tipus    │   │
└──────▲───────┘       │ allomas_id ──────────┼───────►│ koordináta    │   │
       │               │ (megállás ezen a     │        │ nyitás, bezárás   │
       │               │  vonalon)            │        └───────────────┼───┘
       │               └──────────────────────┘                        │
       │                szakaszok                                      │
       │               ┌──────────────────────┐                        │
       └───────────────┤ vonal_szam           │                        │
                       │ honnan_id ───────────┼────────────────────────┤
                       │ hova_id ─────────────┼────────────────────────┘
                       │ építés, nyitás,      │
                       │ villamosítás,        │
                       │ bezárások, elbontás  │
                       └──────────────────────┘
```

| Tábla | Egy sor = | Kulcs |
|---|---|---|
| `allomasok.csv` | egy állomás, megállóhely vagy egyéb szolgálati hely | `allomas_id` |
| `vonalak.csv` | egy vasútvonal (a menetrendi vonalszám szerint) | `vonal_szam` |
| `vonal_allomasok.csv` | egy állomás egy adott vonalon, a sorrendjével | `vonal_szam` + `sorrend` |
| `szakaszok.csv` | a pálya két, egy vonalon szomszédos állomás között | `vonal_szam` + `honnan_id` + `hova_id` |

Egy állomás több vonalon is szerepelhet (pl. Budapest-Keleti), de az `allomasok` táblában csak egyszer van. Egy vonal állomássorrendjét a `vonal_allomasok` adja meg, a szakaszok ebből a sorrendből következnek: az 1. és a 2. állomás közti szakasz, a 2. és a 3. közti, és így tovább.

**Közös pálya.** Ha ugyanaz az állomáspár több vonalon is szerepel (pl. Budapest-Déli–Budapest-Kelenföld az 1-es, a 30-as és a 40-es vonalon), az egyetlen fizikai pálya. Ilyenkor a `szakaszok` táblában vonalanként külön sor van, de **az adataik azonosak**: a nyitás, az építés, a villamosítás, a bezárás, az elbontás, a forrás és az ellenőrzési adatok. Ha valaki az egyiket átírja, a szerkesztő a többit is átírja. A csoportot mindig az állomáspár adja, iránytól függetlenül, külön azonosító nincs. Kivételt, vagyis egy vonal saját, eltérő adatát csak kézzel lehet beállítani a `kulon_adat = igen` jelöléssel. A `megjegyzes` vonalanként külön marad.

---

## 3. Mezők táblánként

A táblázatokban a **Kötelező** oszlop jelentése: **igen** = enélkül a sor hibás; **ha van** = ki kell tölteni, ha az adat ismert; **nem** = kiegészítő. A ⏳ jellel jelölt mezők **tervezettek**: még nincsenek benne a mostani fájlokban, az átállás során kerülnek be (lásd [11. fejezet](#11-átállás-a-régi-mezőkről)).

### 3.1 `allomasok`

| Mező | Kötelező | Jelentés | Példa |
|---|---|---|---|
| `allomas_id` | igen | Állandó azonosító. A vasutallomasok.hu `az=` kódja; ha nincs ilyen, `uj_` előtag és ékezet nélküli név. Kisbetű, szám és `_`. | `bukl`, `uj_kisbarapati` |
| `nev` | igen | A mai (vagy utolsó) hivatalos név. | `Budapest-Keleti` |
| `alternativ_nevek` | nem | Korábbi és más nyelvű nevek, vesszővel elválasztva. Ha ismert, zárójelben az időszak. | `Budapest központi pályaudvar (1884–1892)` |
| `tipus` | igen | Zárt lista, lásd [4.6](#46-zárt-listák). Mindig a legutolsó működő állapot típusa. | `megállóhely` |
| `koordinata_becsult` | nem | `igen`, ha a hely nem mért, hanem a vonal két legközelebbi ismert szomszédja között, egyenlő távolságra becsült. A térkép négyzetes jellel mutatja. Pontos hely megadásakor törölni kell. | `igen` |
| `uzemelteto` ⏳ | nem | Ha nem a MÁV: `GySEV`, magánvasút neve stb. | `GySEV` |
| `szelesseg`, `hosszusag` | igen | WGS84 koordináta, tizedesponttal, legalább 5 tizedesjegy. Az épület / a peron közepe. | `47.500332`, `19.082716` |
| `allomas_epites` | nem | Az állomás építésének kezdete, ha eltér a vonalétól. | `1882.` |
| `allomas_nyitas` | ha van | Az állomás forgalomba helyezése, **ha eltér** a vonalnyitástól (pl. később létesített megálló). Üres = a vonallal együtt nyílt. | `1911.05.01.` |
| `bezarasok` ⏳ | ha van | Az állomás mint utasforgalmi hely bezárásának időszakai, lásd [4.3](#43-időszakok). | `1979.05.27. -` |
| `megjegyzes` | nem | Szabad szöveg. Dátumot ide ne írj, annak saját mezője van. | |
| `forras_link`, `forras` ⏳ | igen | Lásd [6.1](#61-forrásmegjelölés). | |
| `wikipedia_cikk`, `wikipedia_vonalok`, `wikipedia_vonal_szamok` | nem | Kapcsolódó Wikipédia-adatok, a térkép a fotóhoz és a leíráshoz használja. | |
| `ellenorzes_allapot`, `ellenorizte`, `modositva` ⏳ | igen | Lásd [7.2](#72-ellenőrzési-állapotok). | |

### 3.2 `vonalak`

| Mező | Kötelező | Jelentés | Példa |
|---|---|---|---|
| `vonal_szam` | igen | A vonal száma, ahogy a forrás használja. Betű is lehet benne. | `1`, `8a` |
| `vonal_nev` | igen | A vonal neve a számmal együtt, végpontokkal. | `1 Budapest - Hegyeshalom - Bruck-Királyhida` |
| `nyomtav` | nem | A vonal nyomtávja: `normál (1435)`, `keskeny (1000)`, `keskeny (760)`, `keskeny (600)`, `széles (1520)`, `egyéb`. Üres = normál. | |
| `epites_kezdete`, `nyitas` | nem | A vonal szakaszainak **alapértéke**. Ami a szakaszon üres, azt a vonal értékét követi (öröklés); ha a szakaszon van érték, az a felülírás. Egy vonal alapértékét tehát egyszer, a vonalnál kell megadni, és nem kell minden szakaszra kiírni. Kivétel: a közös pályás szakaszok (lásd [2. fejezet](#2-a-négy-tábla-és-kapcsolataik)) kiírva maradnak, mert azokat több vonal osztja, és ott a vonalak értéke eltérhet. | `1884.07.15.` |
| `wikipedia_vonal_szam`, `wikipedia_vonal_nev` | nem | A mai MÁV-szám és a Wikipédia-cikk címe. | `1`, `Budapest–Hegyeshalom–Rajka-vasútvonal` |

A térkép és az ellenőrzés a szakasz **tényleges** értékét használja: a szakasz saját értékét, ha van, különben a vonalét. „A vonal nyitása” a panelen = a legkorábbi szakasz nyitása, „a vonal teljes átadása” = a legkésőbbi.

### 3.3 `vonal_allomasok`

| Mező | Kötelező | Jelentés |
|---|---|---|
| `vonal_szam` | igen | Hivatkozás a `vonalak` táblára. |
| `sorrend` | igen | 1-től folyamatosan, a vonal elejétől a végéig. Új állomás beszúrásakor a mögötte lévők sorszáma eggyel nő. |
| `allomas_id` | igen | Hivatkozás az `allomasok` táblára. |
| `allomas_nev` | nem | Csak olvashatóság miatt, a szerkesztő magától tölti ki. Ha eltér az `allomasok.nev`-től, az `allomasok` érvényes. |
| `allomas_nyitas_ezen_a_vonalon` | nem | Ha az állomás ezen a vonalon később kezdett kiszolgálni, mint maga az állomás megnyílt (pl. csatlakozó vonal). |
| `bezarasok` ⏳ (most: `bezaras_intervallum`) | nem | Időszakok, amikor **ezen a vonalon** nem állnak meg itt a vonatok, de a pálya járható. |
| ~~`villamositas`~~ | – | Törölve. A villamosítás csak a szakaszon van (`szakaszok.villamositas`). |
| `alternativ_nyomvonalon` | nem | `igen`, ha az állomás egy régi vagy kerülő nyomvonalon van (pl. „Biatorbágy régi”). A kezelése még nincs kidolgozva, lásd [3.5](#35-alternatív-nyomvonal). |
| `vonal_zar` | nem | `igen, DÁTUM`, ha a vonal itt végződik egy adott időponttól (pl. határlezárás). Átállás után a túloldali szakasz bezárása lesz belőle. |

### 3.4 `szakaszok`

| Mező | Kötelező | Jelentés | Példa |
|---|---|---|---|
| `vonal_szam` | igen | Hivatkozás a `vonalak` táblára. | `1` |
| `sorrend` | nem | A szakasz sorszáma a vonalon, a szerkesztő számolja. | `3` |
| `honnan_id`, `hova_id` | igen | A két végpont; a `vonal_allomasok` szerint szomszédosnak kell lenniük. | `bukf`, `koer` |
| `honnan`, `hova` | nem | A nevek, csak olvashatóság miatt. | |
| `tervezes` ⏳ | nem | Az első hivatalos terv vagy engedély dátuma. Csak akkor, ha a térképen tervezettként is meg kell jelennie. | `1880.` |
| `epites_kezdete` | ha van | Az építés kezdete (első kapavágás). Üres = a vonal alapértékét követi; ha a vonalnak sincs, a térkép a nyitás előtti 12 hónapot veszi. Csak akkor írd ide, ha eltér a vonaltól. | `1882.` |
| `nyitas` | igen | A forgalom megindulása. Üres = a vonal alapértékét követi. Csak akkor írd ide, ha eltér a vonaltól (vagy a szakasz közös pályás). | `1884.07.15.` |
| `villamositas` ⏳ | ha van | A villamos üzem kezdete. Üres = nem villamosított. | `1932.09.12.` |
| `bezarasok` ⏳ | ha van | Időszakok, amikor a pályán nincs forgalom (szünetel), lásd [4.3](#43-időszakok). | `2009.12.13. - 2010.12.12.` |
| `teher` ⏳ | ha van | Időszakok, amikor a személyforgalom szempontjából bezárt (`bezarasok`) szakaszon még jártak tehervonatok. A térképen **sárga**. Csak a `bezarasok` időszakán belül számít. | `2009.12.13. -` |
| `turisztikai` ⏳ | ha van | Időszakok, amikor a bezárt szakaszon csak turisztikai vagy múzeumi vonatok jártak. A térképen **kék**; ha a teher is jár, a turisztikai a mérvadó. | `1999.05.01. -` |
| `elbontas` ⏳ | ha van | A sínek felszedése. Ettől kezdve a pálya „elbontott”. | `1972.` |
| `kulon_adat` | nem | `igen`, ha ez a sor kézzel le van választva a közös pályáról, és saját adatot tart (lásd [2. fejezet](#2-a-négy-tábla-és-kapcsolataik)). Üres = a közös adatot követi. | |
| `megjegyzes` | nem | Szabad szöveg. A szétbontáskor ide kerültek a gyanús esetek; javítás után törölhető. | |
| `forras` ⏳ | igen | Lásd [6.1](#61-forrásmegjelölés). | |
| `ellenorzes_allapot`, `ellenorizte`, `modositva` ⏳ | igen | Lásd [7.2](#72-ellenőrzési-állapotok). | |

### 3.5 Alternatív nyomvonal

Előfordul, hogy egy vonal egy része új nyomvonalra kerül, és az új pálya kihagy egy régi állomást. Ennek a leírása **még nincs eldöntve**, mert az alternatív nyomvonalak többnyire csak egy ideig működtek, és ezt a mostani modell még nem kezeli jól. Addig a régi `alternativ_nyomvonalon` jelölés marad (20 állomás), és ezekhez a sorokhoz nem nyúlunk.

---

## 4. Formátumszabályok

### 4.1 Dátumok

Egyetlen formátum van: **`ÉÉÉÉ.HH.NN.`**, kétjegyű hónappal és nappal, a végén ponttal.

| Amit tudsz | Ezt írd | A térkép így érti |
|---|---|---|
| pontos nap | `1884.07.15.` | 1884. július |
| csak a hónap | `1884.07.` | 1884. július |
| csak az év | `1884.` | 1884. január |
| bizonytalan | `1884.?` vagy `1884.07.15.?` | mint fent, a panelen „kb.” jelöléssel |
| semmit | üresen hagyod | nincs ilyen esemény / nem ismert |

**Nem megengedett:** `1884. július 15`, `1884-07-15`, `15.07.1884`, `1884 körül`, `?` egyedül, `ismeretlen`, `nem`. A régi adatokban ilyenek még vannak, a térkép elolvassa őket, de javítani kell őket (az ellenőrző szkript kilistázza).

A térkép hónapos léptékű, ezért a nap a térképen nem látszik, de az adatbázisban megőrizzük, mert a panel kiírja, és a sorrend eldöntéséhez kell.

**Pontosság összevetésénél** mindig a kevésbé pontos dátum számít: `1896.` és `1896.08.11.` nem mond ellent egymásnak, `1897.04.01.` és `1896.08.11.` igen.

### 4.2 Üres, „nem” és „?”

- **Üres cella:** az esemény nem történt meg, vagy nem ismert. A kettőt nem különböztetjük meg a cellában; ha fontos, írd a `megjegyzes` mezőbe („nem villamosították”, „a nyitás dátuma nem ismert”).
- A régi `villamositas` mezőben szereplő `nem` és `?` értékek az átálláskor üres cellává válnak, a `?` pedig `ellenorzes_allapot = ellenorzendo` jelölést kap.

### 4.3 Időszakok

Bezárásnál és szünetelésnél egy cellába több időszak is kerülhet:

```
KEZDET - VÉGE | KEZDET - VÉGE | KEZDET -
```

- A kötőjel előtt és után szóköz van.
- A **KEZDET** az első nap forgalom nélkül, nem az utolsó üzemnap (a 2007-es bezárásoknál március 4., nem 3.), és nem a későbbi jogi megszüntetés napja.
- A **VÉGE** az újranyitás napja (az első nap, amikor újra van forgalom).
- **Üres vége** (`1979.05.27. -`, vagy csak `1979.05.27.`) = azóta is zárva van.
- Az időszakok időrendben követik egymást, és nem fedhetik egymást.
- A „Végleg megszűnt” szöveg helyett az üres vége használandó; ha a pályát fel is szedték, azt az `elbontas` mező jelzi.

Példa: `2007.03.04. - 2009.12.13. | 2012.12.09. -` = 2007-ben bezárták, 2009-ben újranyitották, 2012 óta ismét szünetel.

### 4.4 Szövegek

- UTF-8 kódolás, magyar ékezetekkel. A CSV vesszővel elválasztott, a vesszőt tartalmazó cella idézőjelben van (ezt a táblázatkezelők és a szerkesztő maguktól megoldják).
- Állomásneveknél a hivatalos írásmód: kötőjel szóköz nélkül (`Budapest-Keleti`), vonalneveknél a végpontok között ` - ` (szóköz-kötőjel-szóköz).
- Ne írj HTML-t (`&nbsp;`, `<br>`) a cellákba.

### 4.5 Koordináták

- WGS84, tizedes fokban, tizedesponttal: szélesség ~45,5–48,9, hosszúság ~16–23 a mai ország területén. Határon túli állomásoknál ennél nagyobb lehet a tartomány.
- Ha a szélesség 16–23 közé esik, valószínűleg fel van cserélve a hosszúsággal.
- Forrás: OpenStreetMap, Google Maps, vagy régi állomásnál a korabeli térkép alapján becsült hely, ilyenkor `megjegyzes`: „hely becsült”.

### 4.6 Zárt listák

**`tipus` (állomás típusa):** `állomás`, `megállóhely`, `feltételes megállóhely`, `megálló-rakodóhely`, `szolgálati hely`, `teherpályaudvar`, `ismeretlen` (ha a típus nem tudható). Kivétel: `sosem létezett megállóhely` (terv volt, nem épült meg; a térkép külön szűrővel mutatja).

A „megszűnt” elsősorban nem típus: hogy egy hely megszűnt, azt a bezárás dátuma mondja meg. **Kivétel:** ha a megszűnés dátuma nem ismert, a típus egyszerűen `megszűnt` (nincs „megszűnt megállóhely”, „megszűnt állomás” stb.: egyetlen kategória van), és a `bezarasok` üres marad. A térkép az ilyen helyeket külön, megszűntként jelöli. Ha a dátum később kiderül, a típus visszakerül a valódira, a dátum pedig a `bezarasok`-ba. A „GySEV” sem típus, hanem az `uzemelteto` mezőbe kerül.

**`ellenorzes_allapot`:** `nyers`, `ellenorzendo`, `ellenorzott` (lásd [7.2](#72-ellenőrzési-állapotok)).

### 4.7 Azonosítók

- Az `allomas_id` **soha nem változik**, akkor sem, ha az állomást átnevezik, és törölt állomás azonosítója sem használható újra. A térkép, a hivatkozások és a módosítási előzmények mind erre épülnek.
- Új állomás: ha van vasutallomasok.hu oldala, az `az=` kód; ha nincs, `uj_` + ékezet nélküli, kisbetűs név, szóköz helyett `_` (`uj_kisbarapati`). Ha ez már foglalt, sorszám kerül a végére (`uj_kisbarapati_2`).
- A szakasz kulcsa a `vonal_szam` + `honnan_id` + `hova_id` hármas. A `sorrend` változhat, ezért nem kulcs.

---

## 5. Állapotok: hogyan lesz a dátumokból térkép

A térkép minden hónapra kiszámolja minden szakasz és állomás állapotát. Ezt a táblázatot kell követnie a térképnek és a szerkesztő előnézetének is.

### 5.1 Szakasz (pálya) állapota egy adott hónapban

A pálya állapota **kizárólag a szakasz saját mezőiből** jön. Az állomások bezárása nem zárja le a pályát, és fordítva. A szabályokat **fentről lefelé** kell nézni, az első teljesülő számít.

| # | Ha… | Állapot | Térképi jel |
|---|---|---|---|
| 1 | van `elbontas`, és már elmúlt | **elbontott** | szürke vékony vonal (vagy rejtve, a szűrő szerint) |
| 2 | a hónap egy `bezarasok` időszakba esik | **szünetel** | piros |
| 3 | van `villamositas`, már elmúlt, és a `nyitas` is | **villamosított** | aktív szín + villamos jelölés |
| 4 | a `nyitas` elmúlt | **aktív** | zöld |
| 5 | az `epites_kezdete` elmúlt (ha üres: a nyitás előtti 12 hónap) | **épül** | sárga pontozott |
| 6 | van `tervezes`, és már elmúlt | **tervezett** | halvány szaggatott |
| 7 | egyébként | nem látszik | – |

Megjegyzések:

- A bezárás „erősebb” a villamosításnál: egy villamosított, de szünetelő pálya pirosként látszik.
- Ha a bezárás üres végű, és nincs elbontás, a pálya a mai napig „szünetel” (piros). Ha tudjuk, hogy felszedték, de nem tudjuk mikor, írj becsült dátumot `?`-lel.

### 5.2 Állomás állapota

| # | Ha… | Állapot |
|---|---|---|
| 1 | a hónap az állomás `bezarasok` időszakába esik | **zárva** (az állomás nem fogad utast) |
| 2 | az állomás nyitása elmúlt (saját `allomas_nyitas`, ha nincs, a hozzá csatlakozó legkorábbi szakasz nyitása) | **nyitva** |
| 3 | építés alatt van valamelyik csatlakozó szakasza | **épül** |
| 4 | egyébként | nem látszik |

Egy állomás akkor jelenik meg nyitottként egy adott vonalon, ha nyitva van, ezen a vonalon nincs `vonal_allomasok.bezarasok` időszakban, és legalább az egyik csatlakozó szakasza nem elbontott.

### 5.3 Állomás bezárása kontra pálya bezárása

Ez a leggyakoribb hibaforrás, ezért külön:

| Mi történt? | Hova kerül a dátum? |
|---|---|
| A megállót megszüntették, a vonatok továbbra is áthaladnak. | `allomasok.bezarasok` |
| Ezen a vonalon nem állnak meg, de a másik vonal vonatai igen. | `vonal_allomasok.bezarasok` |
| A vonalon szünetel a forgalom (pl. 2009-es mellékvonal-bezárások). | Az érintett **minden szakasz** `bezarasok` mezője. Az állomásoké nem, hacsak nem szűntek meg külön is. |
| A síneket felszedték. | Az érintett szakaszok `elbontas` mezője (a `bezarasok` is maradjon kitöltve). |
| A vonal egy része új nyomvonalra került. | A régi szakaszok `bezarasok` + `nyomvonal = régi`, az új szakaszok saját `nyitas`-sal. |

### 5.4 Vonal szintű adatok

A vonalnak nincs saját állapota. A panelen megjelenő összesítők a szakaszokból számolódnak: nyitás = legkorábbi szakasz nyitása, teljes átadás = legkésőbbi, villamosított = minden szakasza villamosított, megszűnt = minden szakasza szünetel vagy elbontott.

---

## 6. Források és bizonytalan adatok

### 6.1 Forrásmegjelölés

- Minden módosított dátum mellé forrás kell a sor `forras` mezőjébe. Ha egy sorban több forrás van, `;`-vel elválasztva, és ha csak egy mezőre vonatkozik, a mező nevével: `nyitas: Mihály 1990, 45. o.; villamositas: MÁV Évkönyv 1933`.
- Elfogadott forrás: nyomtatott irodalom (szerző, év, oldal), korabeli menetrend vagy hivatalos lap (cím, év, szám), levéltári anyag (jelzet), megbízható weboldal teljes linkkel (vasutallomasok.hu, MÁV, Wikipédia csak ha ő maga is forrást ad meg).
- A `forras_link` mező (vasutallomasok.hu) az eredeti adatgyűjtés forrása, ezt ne írd felül, új forrást a `forras` mezőbe írj.

### 6.2 Ellentmondó források

1. A korabeli elsődleges forrás (menetrend, Vasúti és Közlekedési Közlöny, MÁV-rendelet) erősebb a későbbi összefoglalónál.
2. Ha nem dönthető el, a **legrégebbi** dátum az alap, a másik a `megjegyzes` mezőbe kerül forrással: `más forrás szerint 1897.05.01. (Lányi 1975)`. Ha a későbbi dátum láthatóan jobban alátámasztott, azt is jelezd a megjegyzésben, a döntés a szakemberé.
3. A sor `ellenorzendo` állapotban marad, amíg egy második szakember nem dönt.

**Vonalhatárnál nem ez a szabály érvényes.** Ha egy szakasz két végállomásán azért áll más dátum, mert ott két külön megnyitott vonalrész találkozik, akkor nem a források mondanak ellent egymásnak. Ilyenkor azt kell megnézni, melyik vonalrészhez tartozik a szakasz, és annak a megnyitása a helyes. Példa: Pest–Vác 1846-ban, Vác–Szob 1850-ben nyílt meg, ezért a Vác–Verőce szakasz nyitása 1850, hiába szerepel Vácnál 1846. Forrás nélkül egyik végpont dátuma sem fogadható el automatikusan, a szakasz `ellenorzendo` marad.

### 6.3 Becslés

Becsült adatot (pl. a nyitási évből visszaszámolt építési kezdet) csak `?`-lel lehet beírni, és a `megjegyzes` mezőben jelezni kell, miből becsülted. Automatikusan kitöltött, minden sorban egyformán léptetett dátum (pl. minden szakasz +1 év) nem forrás: az ilyen sorokat javítani kell.

### 6.4 Az AI által keresett adatok

- **Mit jelent:** a dátumot AI kereste nyilvános webes forrásokból, a forrása meg van adva, de szakember még nem ellenőrizte. A szerkesztőben lila „AI” jel mutatja. A jel akkor tűnik el, ha valaki más dátumot választ vagy ír be, szakasznál akkor is elhalványul, ha ellenőrzöttnek jelölik.
- **Hol van:** a fő táblákban mindig egyetlen, érvényes érték áll, a térkép ezt rajzolja. Mellette a `datum_valtozatok.csv` tárolja, milyen dátumok közül lehet választani: `tabla`, `kulcs` (szakasznál `vonal|honnan_id|hova_id`), `mezo`, `ertek`, `eredet` (`eredeti`, `ai_kereses` vagy `irodalom`), `biztossag`, `indoklas`, `forrasok` (azonosítók a `valtozat_forrasok.csv`-ből). Az üres `ertek` azt jelenti: nem volt ilyen esemény.
- **Biztosság:** `biztos` = legalább két forrás alátámasztja; `valószínű` = egy forrás; `ellentmondó` = a források nem egyeznek.
- **Mikor lesz érvényes AI-dátum:** ha `biztos`, vagy ha a mező eredetileg üres volt (az ellentmondó ilyenkor `?`-lel). Ahol volt eredeti dátum, a bizonytalan találat nem írja felül, csak választható. Ezek az „AI más dátumot talált” szűrővel listázhatók.
- **Választás:** a mező melletti ▾ gombbal az eredeti, az AI által keresett vagy saját dátum adható meg. A választással a `forras` mező hozzá tartozó része is cserélődik, közös pályán a többi vonalon is.

### 6.5 Irodalmi forrás: Frisnyák Zsuzsa krónikája

- **Mi ez:** Frisnyák Zsuzsa: *A magyarországi közlekedés krónikája 1750–2000* (História Könyvtár, Kronológiák, adattárak 7., MTA Történettudományi Intézet, Budapest, 2001). Kronológia: napra pontos bejegyzések, köztük a vonalszakaszok megnyitása.
- **Mit vettünk át:** kizárólag tényadatot: a nyitás napját, a két végállomást, a hosszt (km) és az oldalszámot. A mű szövegéből semmit nem másoltunk át; a leírások saját szavaink. A kiolvasott bejegyzések listája: `irodalom/frisnyak_nyitasok.csv`, a jelenlegi adattól eltérők: `irodalom/frisnyak_elteresek.csv`.
- **Szabály:** csak szakaszok **nyitási** dátuma, és csak ha a mű két végállomása egyértelműen megfeleltethető a vonal állomásainak (a köztük lévő összes szakasz kapja a dátumot). Dátum nélküli vonalat ez a forrás nem tölt ki (a krónika szinte csak a nagyobb, ma is létező vonalakat sorolja).
- **Jelölés az adatban:** a `szakaszok.forras` mezőben `nyitas: Frisnyák Zsuzsa: …, <oldal> o.` bejegyzés áll; ha a mű eltér az érvényes dátumtól, a `datum_valtozatok.csv`-ben `eredet = irodalom` sorként választható (a szerkesztőben zöld „Irod.” jel). A térképen a szakasz fölé víve a nyitás dátuma mellett a forrás is látszik.
- **Mikor írja át a mű a dátumot:** csak ha a jelenlegi érték ugyanazon évre szól, a mű pontosabb (pl. `1891.` → `1891.11.09.`), és sem az eddigi adatok, sem az AI-keresés nem mond mást ugyanabban az évben. Minden más eltérés csak választható változat.

---

## 7. Szerkesztési és jóváhagyási folyamat

### 7.1 Szerepek

| Szerep | Mit tehet |
|---|---|
| **Szerkesztő** (szakember) | Adatot visz fel és javít, forrással. A saját módosítását nem hagyhatja jóvá. |
| **Ellenőr** (tapasztalt szakember) | Átnézi a más által módosított sorokat, jóváhagyja vagy visszaküldi. |
| **Gazda** (a projekt vezetője) | Szerepeket oszt, dönt a vitás kérdésekben, kiadja az új adatváltozatot a nyilvános térképre. |

### 7.2 Ellenőrzési állapotok

Minden sorban:

| Mező | Tartalom |
|---|---|
| `ellenorzes_allapot` | `nyers` = a régi adatgyűjtésből, még senki nem nézte át; `ellenorzendo` = módosították, vagy kérdéses, átnézésre vár; `ellenorzott` = egy második ember forrás alapján megnézte, és rendben van. |
| `ellenorizte` | Az ellenőr neve vagy monogramja. |
| `modositva` | Az utolsó módosítás dátuma, ÉÉÉÉ.HH.NN. formában (a szerkesztő magától tölti ki). |

Bármilyen módosítás után a sor `ellenorzendo` lesz, akkor is, ha előtte `ellenorzott` volt.

### 7.3 A munka menete

1. **Válassz munkát.** Elsőként az ellenőrző szkript HIBA sorait, utána a szétbontáskor megjelölt (megjegyzéssel ellátott) szakaszokat, végül vonalanként a `nyers` sorokat érdemes átnézni.
2. **Szerkessz.** Egy vonalat vagy egy témát (pl. „a 2009-es bezárások”) egyszerre, ne szétszórva.
3. **Írd be a forrást** és szükség esetén a megjegyzést.
4. **Futtasd az ellenőrzést** (a szerkesztő magától, fájlos munkánál `python adatok/ellenorzes.py`). HIBA-val nem lehet beküldeni.
5. **Ellenőrzés.** Egy második ember átnézi, és `ellenorzott`-ra állítja, vagy megjegyzéssel visszaküldi.
6. **Kiadás.** A gazda időnként az ellenőrzött állapotot kiadja a nyilvános térképre (lásd [8](#8-verziókezelés-és-mentés)).

**Az egyszerű szerkesztőből** (`szerkeszto/`) érkező javítást a szakemberek egymás között ellenőrzik („Szerinted is jó?” lap): két szakember egyetértése kell, vitánál kettővel több „jó”, mint „nem jó”. A gazda nem bírál el semmit, csak kiteszi az elfogadottakat (`szerkeszto/mentes.html`). A dátum mellé a `forras` mezőbe a beküldő forrása kerül, `(beküldte: Név, ellenőrizte: Név)` jelöléssel. A főoldal „Honnan vannak az adatok?” nézete és százaléka ez alapján számolja szakember által ellenőrzöttnek az adatot (`vtt-eredet.js`). A sor állapota `ellenorzendo` marad, mert a többi dátumát még nem nézte meg senki.

### 7.4 Gyakori feladatok

- **Új megállóhely egy meglévő vonalon:** új sor az `allomasok`-ban (új azonosító, `allomas_nyitas` = a megálló megnyitása), beszúrás a `vonal_allomasok`-ba a helyére, és a régi A–B szakasz helyett két új: A–új és új–B, **mindkettő a régi szakasz dátumaival**, hiszen a pálya ugyanaz.
- **Megállóhely megszűnése:** csak az `allomasok.bezarasok` kap dátumot. A szakaszok maradnak.
- **Vonal bezárása:** minden érintett szakasz `bezarasok` mezője megkapja ugyanazt az időszakot.
- **Közös pálya szerkesztése:** egy közös szakasz dátumát egyszer írod át, és minden vonalon átíródik. Ha az egyik vonalnak tényleg más az adata (pl. egy vonal később kapott saját vágányt ugyanott), azt a sort „Leválasztás”-sal `kulon_adat = igen`-re állítod, és külön szerkeszted. Ha egy vonal csak nem jár egy közös pályán, de a pálya nyitva van, az nem leválasztás: a megállók `bezarasok` mezője jelzi.
- **Átnevezés:** az új név a `nev` mezőbe, a régi az `alternativ_nevek`-be az időszakkal. Az azonosító marad.

### 7.5 Mit nem szabad

- Azonosítót átírni, vagy egy megszűnt állomás azonosítóját másra használni.
- Sort törölni azért, mert a hely megszűnt (helyette: bezárási dátum).
- Szakasz dátumát a két végállomás soraiba írni (a régi táblában így volt, most a `szakaszok` táblába kerül).
- Az `allomas_nev` és `honnan`/`hova` mezőkkel eltérő nevet adni: ezek csak tükrözik az `allomasok.nev` értékét.
- Forrás nélkül `ellenorzott`-ra állítani bármit.

---

## 8. Verziókezelés és mentés

### 8.1 Az egyetlen hiteles példány

A hiteles adat a GitHub-tároló `adatok/` mappájának CSV-fájljai a `main` ágon. A nyilvános térkép mindig innen olvas.

A szerkesztőfelület (`szerkeszto/` mappa) most így ment: a módosítások a szakember böngészőjében piszkozatként maradnak meg, és a munka végén a módosított táblákat CSV-ként tölti le, egy `modositasi_naplo.csv` fájllal együtt (oszlopai: `ido`, `ki`, `tabla`, `kulcs`, `mezo`, `regi`, `uj`). Ezeket a gazda (vagy egy jogosult szakember) tölti fel a GitHubra, a napló alapján írt commit-leírással. Mivel két ember egymástól függetlenül is letöltheti és módosíthatja ugyanazt a táblát, **egyszerre egy vonalon egy ember dolgozzon**, és feltöltés előtt mindig a legfrissebb `main` állapotból induljon. Ha később közös online adatbázis lesz, az lesz a munkapéldány, és a kiadás az a pillanat, amikor a kimentése bekerül a `main` ágba.

### 8.2 Szabályok

- **Fájlformátum:** UTF-8 (BOM-mal, hogy az Excel jól nyissa meg), vesszővel elválasztva, a fejlécsor változatlan. Sorrend: az `allomasok` azonosító szerint, a többi vonalszám és sorrend szerint. Így két változat összevetésekor (diff) csak a valódi változás látszik.
- **Egy módosítás = egy commit**, értelmes leírással: mit és milyen forrás alapján. Pl. „11-es vonal: építési dátumok javítása (Mihály 1990)”.
- **Nagyobb munkát külön ágon** (branch) végezz, és pull requestben add be. A pull requestnél automatikusan lefuthat az ellenőrző szkript.
- **Kiadásnál** a gazda címkét (tag) tesz a commitra, dátummal: `adatok-2027.01.15`. Így bármikor vissza lehet nézni, hogy egy adott napon mi volt a térképen.
- Excelben szerkesztésnél mentéskor „CSV UTF-8 (vesszővel tagolt)” formátumot válassz, különben elvesznek az ékezetek, és a dátumokat ne hagyd átformázni (a cellák formátuma legyen „Szöveg”).

### 8.3 Előzmények

Hogy egy adat honnan jött és ki módosította, azt a Git-előzmények mutatják (`git log -p adatok/szakaszok.csv`, vagy a GitHubon a fájl „History” gombja). A szerkesztő `modositasi_naplo.csv` fájlja mezőnként, régi és új értékkel rögzíti a változásokat; érdemes ezt is feltölteni az `adatok/naplo/` mappába, a feltöltés dátumával a fájlnévben.

---

## 9. Olvasási módszertan: így olvassa a térkép az adatokat

### 9.1 Most

A nyilvános térkép (index.html + vtt-ui.js) jelenleg még a régi, egy táblás `vasut_adatok_javitott.csv`-ből készült `adatok.js`-t olvassa. A szakaszok állapotát a két végállomás sorából számolja: a nyitás a kettő közül a későbbi, a villamosítás csak akkor él, ha mindkét végén van, a bezárás az állomás sorából jön. Ezek a pontatlanságok szűnnek meg az új táblákkal.

### 9.2 Az új táblákra átállva

A térkép betöltéskor:

1. **Beolvassa** a négy CSV-t (vagy az egy fájlba összefűzött `adatok.js`-t, amit egy szkript készít belőlük).
2. **Dátumokat értelmez** a [4.1](#41-dátumok) szerint: év, hónap, pontosság, bizonytalanság. A régi szöveges formákat („1884. július 15”) az átmeneti időszakban még elfogadja.
3. **Összeköti** a táblákat az azonosítókon át. Ha egy hivatkozott állomás hiányzik, vagy nincs koordinátája, a szakaszt kihagyja, és a böngésző konzoljára figyelmeztetést ír.
4. **Hónaponként kiszámolja** minden szakasz és állomás állapotát az [5. fejezet](#5-állapotok-hogyan-lesz-a-dátumokból-térkép) szabályai szerint.
5. **Csak a szakasztábla számít:** a szakasz állapotát (épül, nyitva, villamosított, zárt, elbontott) csak a `szakaszok` sorából veszi, a végpontok bezárásából nem. Bezárt állomás mellett a pálya ugyanúgy megmarad, csak a megálló látszik zártnak. Ha egy szakasznak egyáltalán nincs sora (ez hibának számít), a régi módon, a végpontokból számol.
6. **A panelen** kiírja a dátumokat a megadott pontossággal („1884. július”, „1884”), a bizonytalanokat „kb.” jelzéssel, és megmutatja a forrást.

### 9.3 Más felhasználók

Az adatok nyilvánosak. Aki más célra (kutatás, másik térkép) használja, a CSV-ket közvetlenül letöltheti a GitHubról, és ugyanez a leírás érvényes rájuk. A dátumoknál mindig a pontosságot is figyelembe kell venni: az `1884.` nem 1884. január 1-jét jelenti, hanem „valamikor 1884-ben”.

---

## 10. Ellenőrző szkript és a mostani állapot

Az `adatok/ellenorzes.py` a fenti szabályokat ellenőrzi:

```
python adatok/ellenorzes.py                  # összesítő
python adatok/ellenorzes.py --csv hibak.csv  # minden tétel soronként, táblázatban
```

- **HIBA:** a térkép rosszul vagy sehogy nem jelenítené meg (hiányzó hivatkozás, koordináta vagy nyitás, lehetetlen dátumsorrend, nem szomszédos szakasz). Ha van ilyen, a szkript hibakóddal áll le, így beküldés előtt javítani kell.
- **FIGYELMEZTETÉS:** szabálytalan, de olvasható adat (régi dátumformátum, régi típusnév, gyanúsnak jelölt szakasz).

Az átállás után (2026.12.21.) ezt találja:

| Szint | Darab | Mi |
|---|---|---|
| HIBA | 3 | állomás koordináta nélkül, a vonal végén, ezért becsülni sem lehetett |
| FIGY. | 153 | becsült hely, pontosítandó |
| FIGY. | 140 | megjegyzéssel jelölt, ellenőrizendő szakasz (szétbontáskor vagy gépi javításkor jelölve) |

Az ellenőrzés azt is figyeli, hogy a közös pálya nem leválasztott sorai azonosak-e.

---

## 11. Átállás a régi mezőkről

Az átállást az `adatok/atallas.py` végezte el 2026.12.21-én. Egyszer kellett lefuttatni; újra futtatva már nem változtat semmin.

**Amit gépileg megcsinált:**

- Felvette az új oszlopokat. Minden sor `ellenorzes_allapot = nyers`; a gépi javítással érintettek `ellenorzendo` állapotot és megjegyzést kaptak, a szerkesztő ezeket az Ellenőrizendő listában mutatja.
- Dátumok `ÉÉÉÉ.HH.NN.` formára (1426 cella), bezárások `KEZDET - VÉGE | …` formára (474 cella). A „Végleg megszűnt” üres végű időszak lett.
- Ha egy állomás minden vonalán ugyanaz a bezárás, az az állomás bezárása lett (`allomasok.bezarasok`, 365 állomás).
- Típusok: a „(GySEV)” az `uzemelteto` mezőbe került. A „megszűnt …” előtag lekerült ott, ahol van máig tartó bezárási dátum (248 állomás); ahol a dátum nem ismert, maradt (lásd [4.6](#46-zárt-listák)).
- Szakaszbezárás: ha a két végpont bezárása azonos, a szakasz megkapta (378 szakasz). Kivétel a közös pálya: ha ugyanez az állomáspár egy másik vonalon is szerepel, a pálya nem zárt, csak ez a vonal nem járt rajta (42 szakasz). Ha a két végpont bezárása eltér, az csak az állomás bezárása, a pálya nyitva marad.
- Szakaszvillamosítás: ha mindkét végponton van dátum, a későbbi (819 szakasz); ha csak az egyiken, az (17 szakasz, ellenőrzendő).
- Közös pálya (91 állomáspár): a vonalak adata egyesítve. Nyitás, építés és villamosítás a legkorábbi, bezárás és elbontás csak akkor, ha minden vonalon azonos volt, különben üres, mert a pálya addig nyitva volt, amíg valamelyik vonal használta. A korábbi értékeket a megjegyzés őrzi.
- Egyvonalas állomások bezárása az állomásra került, a `vonal_allomasok.villamositas` oszlop törölve.
- Vonalszintű alapérték: a `vonalak.nyitas` (99 vonal) és `epites_kezdete` (18 vonal) a vonal szakaszain leggyakoribb dátum lett, ha az a szakaszok legalább felénél szerepelt. A vele azonos szakaszértékek lekerültek a szakaszról (1399 nyitás, 385 építés), a közös pályás szakaszok kivételével. Ahol a szakasz építése üres volt, ott most a vonal építése érvényes (12 szakasz a 70-es vonalon, 1 az 1-esen). Új oszlop a `vonalak.nyomtav` (mind üres = normál).
- Típus: az üres és a hibás (`&nbsp`) típus `ismeretlen` lett, a csak „megszűnt” jelölésű `megszűnt ismeretlen`.
- Nyitás nélküli szakaszok (12): a más vonalon szereplő azonos pálya legkorábbi nyitása, ha nincs ilyen, a legközelebbi szakaszé (nem korábbi az építésnél).
- Koordináta nélküli állomások (153): a vonal két legközelebbi ismert helyű szomszédja közé, egyenlő távolságra, `koordinata_becsult = igen` jelöléssel.
- Gépi kitöltési hibák: a vonalanként évről évre léptetett dátumsorok (11-es vonal építés, 30b nyitás) javítva, a nyitás utáni építési dátumok törölve (ilyenkor a térkép a nyitás előtti 12 hónapot veszi).
- Egyedi esetek: „táblás megállóként” nyílt megálló dátuma és megjegyzése szétválasztva; a 70-es vonal megszakított villamosítása („1923 – 1945, majd 1971”) 1923-mal maradt, a teljes szöveg a szakasz megjegyzésébe került, mert megszakított villamosításra még nincs mező.

**Ellenőrzés:** a régi és az új adatokkal évenként (1845–2026) összevetettük a térképen minden szakasz és állomás állapotát. A változások a fenti szabályokból következnek: a közös pályák a legkorábbi nyitástól és villamosítástól látszanak; a bezárt megálló melletti pálya már nem piros, csak a megálló zárt; a javított dátumsorok (11, 20, 30b vonal); a most megjelenő 12 szakasz; és a „megszűnt: évszám” típusú állomások, amelyek most a megadott évtől látszanak bezártnak.

**Ami szakemberre vár:** a 3 koordináta nélküli állomás, a 153 becsült hely pontosítása, az `ismeretlen` típusok, és az `ellenorzendo` sorok forrásos átnézése.

A `vonal_allomasok.bezaras_intervallum` csak a több vonalon szereplő állomásoknál maradt meg, jelentése: ezen a vonalon nem áll meg itt a vonat (lásd [5.3](#53-állomás-bezárása-kontra-pálya-bezárása)).

---

## 12. Szójegyzék

| Fogalom | Jelentés |
|---|---|
| **Állomás** | Minden hely, ahol a vonatok megállhatnak vagy forgalmi szolgálat van: állomás, megállóhely, szolgálati hely stb. (a `tipus` mondja meg, melyik). |
| **Vonal** | Számmal jelölt útvonal, állomások sorrendjével. Egy pályadarab több vonalhoz is tartozhat. |
| **Szakasz** | A pálya két, egy vonalon szomszédos állomás között. Ennek vannak építési, nyitási, villamosítási, bezárási és elbontási dátumai. |
| **Szünetel** | A pálya megvan, de nincs rajta (személy)forgalom. Újranyitható. |
| **Elbontott** | A síneket felszedték. |
| **Tervezett** | Hivatalos terv vagy engedély van, építés még nincs. |
| **Kiadás** | Az adatok egy ellenőrzött állapota, amelyet a nyilvános térkép mutat. |


## Utólagos javítás (2026.12.22.)

- A `szakaszok.villamositas` és a bezárások egy régi böngészős piszkozat miatt kiestek a mentésekből; a módszertan szerinti állapot helyre lett állítva (894 villamosítás, 375 szakaszbezárás, 371 állomásbezárás), a kézi javítások megmaradtak.
- Az összes „megszűnt …” típus egyetlen `megszűnt` típus lett (375 állomás). A korábbi állomás/megállóhely megkülönböztetés a git-előzményekben megvan.
- A nyitott végű bezárások egységesen `DÁTUM -` alakot kaptak.
- A szerkesztő a piszkozatot csak akkor tölti be, ha ugyanezekre a táblákra épül; különben félreteszi.
- A szerkesztőben megszűnt az „Itt nem állt meg” oszlop: az állomások sorában a Bezárás oszlop mutatja a dátumot. Ha az állomás több vonalon szerepel és csak az egyiken szűnt meg, az adat továbbra is a `vonal_allomasok.bezaras_intervallum` mezőben van (a térkép így tudja, hogy a másik vonalon működik tovább); egyedül Zalalövő került át az állomás saját bezárásába.
- **Több dátum:** ha egy szakasz két végpontjánál más dátum szerepel (nyitás, építés, villamosítás), mindig a legrégebbi kerül be, a másik a megjegyzésben marad. A gépi átállás korábban a későbbit írta be; ezt 2026.12.22-én javítottuk (60 nyitás, 30 villamosítás, 4 építés szakasz, közös pályáknál a társak is; 8 szakasznál a legrégebbi nyitás az építés elé esett volna, ott a későbbi maradt, kézi döntésre).
- **A „mindig a legrégebbi” szabály javítása:** a forrásellenőrzés szerint a két végpont eltérése többnyire vonalhatárt jelent, nem ellentmondó forrást, ezért ott a legrégebbi dátum gyakran hibás. A legrégebbi dátum csak akkor az alap, ha a források tényleg vitatkoznak (lásd [6.2](#62-ellentmondó-források)). A legalább két forrással megerősített nyitási dátumok bekerültek a `szakaszok` táblába, a forrással és a korábbi dátummal együtt. A még el nem döntött szakaszok „Több dátum” jelzése megmaradt.
- **Bezárások, villamosítás és megszűnt állomások ellenőrzése (2026.12.22.):** a két végpontból számolt dátum a lezárt vagy villamosított szakaszok szélén rendszeresen hibás volt: a nyitott csomópont melletti első és utolsó szakaszról lemaradt a bezárás, a villamosítás határán pedig a következő szakasz is a korábbi dátumot kapta. Csak a legalább két oldallal alátámasztott adat került be, a forrása a `forras` mezőben `bezarasok:` és `villamositas:` kezdettel áll. Az ellentmondó, az egy forrásból ismert és a felszedési (`elbontas`) dátumok döntésre várnak, a táblákban a régi érték maradt.
- **Az AI által keresett adatok külön jelölve (2026.12.22.):** az összes talált dátum bekerült az adatbázisba (`datum_valtozatok.csv`), az eredeti adatokkal együtt; az eddig üres mezők (53 szakaszbezárás, 45 állomásbezárás, 17 elbontás, 2 villamosítás) kitöltve. Szabály: [6.4](#64-az-ai-által-keresett-adatok).
- **A két végpontból számolt dátumok takarítása (2026.12.22.):** a gépi szakaszra bontás a két végállomás dátumából választott, ezért csomópontoknál a szomszéd vonal dátuma is bekerülhetett. Az ilyen, forrással meg nem erősített nyitások (22) és villamosítások (8) helyére a forrásból talált adat került, ellentmondó forrásnál `?`-lel; a korábbi dátum a ▾ választóból visszavehető. A már eldőlt szakaszokról lekerült a „két végpont eltér” megjegyzés, tíz szakasznál maradt, ahol a forrás sem döntött. A megerősített nyitási dátumok mellé bekerült a forrásuk.
- **2009-es bezárások ellenőrzése (2026.12.22.):** a Wikipédia „2009-es magyarországi vasútbezárások” táblája szerint mind a 21 érintett vonal bezárási és újranyitási dátuma egyezik az adatbázissal (pl. 4, 45, 98, 113, 114: 2010.12.12.; 5, 103, 142: 2010.07.04.; 77: 2022.12.11.; 47: 2026.08.01.), eltérés nem volt. Új adat: a 42. (Mezőfalva–Paks) és a 130. vonal (Hódmezővásárhely–Makói elágazás) szakaszain a `teher` mező kitöltve 2009.12.13-tól (18 szakasz), a forrás a `forras` mezőben `teher:` kezdettel áll. A 22. vonalon a vágányokat a 86-os útnál elbontották, de dátum nincs, ezért az `elbontas` üres maradt.
- **Személyforgalom megszűnése, 1950–1990 (2026.12.22.):** a 91 vonalcikk átnézése alapján a főtáblákban nem változott semmi, mert az adatbázis vonalaiból csak 5-nél esik bezárás 1960–1990 közé, és ezeknél a dátum már megvan. Két javaslat került a `datum_valtozatok.csv`-be (AI által keresett, „valószínű”, egy forrásból): a 127. vonal Körösszeg–Nagyvárad szakasza (1997–2013.08.21., 2015.03.15–) és a 23. vonal Lendva–Csáktornya szakasza (1991–2014).
- **Becsült helyek pontosítása (2026.12.22.):** 26 állomás valódi helye megvan a Wikidatából vagy az OpenStreetMapből (`megjegyzes`: „hely: AI által keresett”, a link a `forras` mezőben `hely:` kezdettel, a becsült jelölés lekerült). 48 állomás helye jobb becslés lett: a róla elnevezett település, tanya vagy buszmegálló alapján a vonal hozzá legközelebbi pontja (`koordinata_becsult` marad `igen`). A többi továbbra is két szomszédja között áll, egyenlő távolságra.
- **Megszűnt állomások bezárási dátuma (2026.12.22.):** a 305 `megszűnt` típusú állomás oldalát egyenként átnéztük a vasutallomasok.hu-n. 188 állomás kapott bezárási dátumot és visszakapta a valódi típusát (104 pontos nap vagy hónap, 84 becsült, `?`-lel). Ha csak annyi ismert, hogy az egyik menetrendben még szerepelt, a későbbiben már nem, a beírt év az első ismert év, amikor már nem állt meg vonat; a tartomány a ▾ választó indoklásában áll. Ahol csak az utolsó ismert működési év van meg, a `bezarasok` üres maradt, az év a `megjegyzes` mezőbe került. 23 állomás nyitási dátumot, 10 pontos helyet kapott ugyanonnan. A forrás minden sornál az adott állomás oldalának linkje; az oldal tartalma csak a forrás (vasutallomasok.hu) jól látható feltüntetésével közölhető.

### Szakasz státusza a térképen

A szakasz állapota nem külön mező, hanem a meglévő időszakokból következik, ebben a sorrendben: felszedett (`elbontas`, szürke pontozott vékony vonal) → turisztikai (kék) → teher (sárga) → bezárt, nincs forgalom (`bezarasok`, piros) → nyitott, személyforgalom (zöld). Az épülő szakasz narancssárga és villog. Alapértelmezés: minden szakasz a nyitásától személyforgalmú; a `teher` és a `turisztikai` csak a kivételeket tartalmazza, ezért üresek, amíg valaki nem tölti ki őket. A kilométerszámláló csak a személyforgalmú (zöld) szakaszokat számolja.

## Vonal állapota az állomásaiból (térkép és szerkesztő)

Ha egy vonal egyetlen szakaszán sincs bezárás vagy elbontás (a kézzel megadott állapot mindig erősebb), a térkép az állomásaiból következtet. Csak a vonal saját állomásait nézi (a más vonalakkal közösöket nem).

- **Valószínűleg megszűnt** (halvány (50% átlátszó) zöld, külön jelmagyarázat): a saját állomások legalább 80%-a megszűnt, vagy a végpont megszűnt és legalább a fele. A vonal a nyitásától fix 50% átlátszósággal látszik, a saját állomásaival együtt (nincs időzítés), és a múltban beleszámít a km-összegbe. A jelenben (idei évtől) piros, mert ma már biztosan nem működik.
- **Részben megszűnt**: van megszűnt állomás, de kevesebb a fenti küszöbnél. A térképen nyitottként látszik, a szerkesztő a vonal tetején jelzi.
- A szerkesztő a vonal tetején kiírja, miért kapta az állapotot. Az adatot ez nem írja át, csak megjelenítés.

## Bezárási dátumok az irodalomkereső javaslatából

`eszkozok/bezarasok_beirasa.py` a szakaszok üres `bezarasok` mezőjébe írja a javasolt bezárási dátumot (kézi érték nem íródik felül; más vonallal közös szakasz nem zárul le). A „kb.” évszám évként kerül be `ÉÉÉÉ.? -` alakban, az „1970-es évek” az évtized elejére. A szakasz megjegyzése őrzi a forrást és a megbízhatóságot. A gyenge forrásúak (alacsony megbízhatóság, Gemini, kb. dátum) „bizonytalan forrású” jelzést kapnak, ezeket a térkép „Bizonytalan forrású adatok” pipája jelöli ki (az AI-val keresett helyű állomásokkal együtt). A 944 és a 961b nem kapott bezárást; a HÉV-átalakítások (254, 254a, 256) csak megjegyzést.


## Állomásköz-szabály (értelmezési szabály a helyekre)

Két szomszédos állomás között a távolság normál vonalon legfeljebb 45 km, kisvasúton legfeljebb 20 km lehet (több lépésnyi hézagnál lépésenként +15, illetve +6 km).
Ennél nagyobb köz azt jelzi, hogy valamelyik állomás helye téves (leggyakrabban: azonos nevű, másik településről kapott OSM-találat, vagy egy hibás szomszédból számolt becslés).
Az `adatok/ellenorzes.py` ilyenkor figyelmeztet; a `eszkozok/vonal_allomasko_javitas.py --beir` megjavítja: horgonynak a nem becsült helyű és a településnévből (OSM) kapott állomásokat veszi,
a köztük lévő túl nagy ugrásnál a névből kapott hibás helyet elveti, a többi állomást pedig a horgonyok között, a sorrend szerint egyenletesen helyezi el.
Első alkalmazás: a 455-ös vonal (Lepsény–Dég), ahol Attilapuszta és Ágostonpuszta között 70 km volt.

### Kiváltott (régi) nyomvonal – `adatok/kivaltott.csv`

Ha egy állomást vagy vonalrészt új nyomvonal váltott ki (nem szűnt meg, csak már nem ott megy a vonat), a `kivaltott.csv` jelöli. Oszlopok: `tabla` (`allomas` vagy `vonal`), `kulcs` (állomásazonosító vagy vonalszám), `megjegyzes`, `forras`.
A térkép a jelölt, bezárt állomást és a jelölt vonal bezárt szakaszait **barnával** rajzolja (piros helyett). A nyitott időszakban a szokásos színt kapják. A bezárási dátumot továbbra is az `allomasok` és `szakaszok` táblák adják.
Külön sortípus: `epules_nelkul` (kulcs: `vonalszám|szakasz sorrendje`): az ilyen szakasz a nyitás előtt nem jelenik meg „épülőként”, csak a nyitás évétől látszik.
Állomásra: `epules_nelkul_allomas` (kulcs: állomásazonosító).
`gumivasut` (kulcs: vonalszám): meg nem épült vonal, amelyen vasúti díjszabással busz járt (961b). A szakasz `nyitas` és `bezarasok` mezője a buszjárat idejét adja; saját, pontozott jelet kap, a vasúti km-összegekbe nem számít bele. A `megjegyzes` a vonal kártyáján olvasható.
`epites_leallt` (kulcs: `vonalszám|szakasz sorrendje|dátum`): az építkezés leállítása; utána a szakasz nem látszik épülőként.

**Átugrás** (`kivaltott.csv`, oszlopok: `atugras` = igen, `helyettesito` = az új állomás azonosítója, vagy üres): a vonal a váltás előtt az újat, utána a régit kihagyja az összekötésből, és a két szomszéd között megy tovább (áthidalt szakasz, a szakaszok tábla köztes sorainak adataival). Váltás ideje: a régi állomás első bezárása, ennek hiányában az új állomás nyitása; dátum nélküli pár nem hat. Helyettesítő nélkül (pl. Oszkó) a régi állomás a bezárásától marad ki. A párokat az `eszkozok/kivaltott_parositas.py` gyártja (mai magyar területű, azonos nevű régi–új párok, ugyanazon a vonalon); sima bezárt állomás, amelyen a vonal átmegy, nem kerül be.
Elv a párokra: az új állomás akkor nyílik, amikor a régi bezár (`eszkozok/kivaltott_datumok.py`); az új a váltás előtt nem látszik semmilyen jelzéssel. Két szomszédos régi állomás között a régi pálya a bezárás után barnán megmarad.
