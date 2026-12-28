/* Postaláda a szakemberek javításaihoz (Google Apps Script, egy Google-táblázathoz kötve).
 * A szerkesztő ide küldi a javításokat, és a szakemberek itt ellenőrzik egymást.
 * Beküldeni bárki tud. Véleményt mondani csak meghívóval lehet (Szakértők lap), a térképre menteni csak a kulccsal.
 * Beállítás: README.md ugyanebben a mappában. */
var LAP = 'Javítások', KULCSLAP = 'Kulcs', SZAKLAP = 'Szakértők', FEJLEC = ['id', 'ido', 'nev', 'allapot', 'leiras', 'javitas', 'kod', 'szavazatok', 'hozzaszolasok'];
var SZERKESZTO = 'https://greendomestos.github.io/vasutterkep/szerkeszto/';

function onOpen() { SpreadsheetApp.getUi().createMenu('Vasúttérkép').addItem('Új szakember meghívása', 'meghivas').addToUi(); }
function meghivas() {
  var ui = SpreadsheetApp.getUi(), v = ui.prompt('Új szakember', 'A szakember neve:', ui.ButtonSet.OK_CANCEL), nev = v.getResponseText().trim();
  if (v.getSelectedButton() === ui.Button.OK && nev) ui.alert('Küldd el neki ezt a linket. Csak az övé, ne tedd ki nyilvánosan:\n\n' + ujSzakerto(nev));
}
function ujSzakerto(nev) {
  var kod = Utilities.getUuid().replace(/-/g, ''), link = SZERKESZTO + '?kod=' + kod;
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SZAKLAP).appendRow([sima(nev, 80), kod, link]);
  return link;
}

/** Egyszer kell futtatni: elkészíti a lapokat és a mentő oldal kulcsát. */
function beallitas() {
  var t = SpreadsheetApp.getActiveSpreadsheet(), p = PropertiesService.getScriptProperties();
  if (!t.getSheetByName(LAP)) t.insertSheet(LAP).appendRow(FEJLEC);
  if (!t.getSheetByName(SZAKLAP)) t.insertSheet(SZAKLAP).appendRow(['név', 'kód', 'meghívó link']);
  if (!p.getProperty('KULCS')) p.setProperty('KULCS', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  var k = t.getSheetByName(KULCSLAP) || t.insertSheet(KULCSLAP);
  k.getRange(1, 1, 2, 1).setValues([['A mentő oldal kulcsa (ne add tovább):'], [p.getProperty('KULCS')]]);
}

function doGet() { return valasz({ ok: true, uzenet: 'A postaláda működik.' }); }

function doPost(e) {
  var zar = LockService.getScriptLock();
  try {
    var szoveg = e.postData.contents;
    if (szoveg.length > 500000) throw new Error('Túl nagy beküldés.');
    var k = JSON.parse(szoveg);
    zar.waitLock(20000);
    if (k.muvelet === 'bekuld') return valasz(bekuld(k));
    if (k.muvelet === 'ellenorzes') return valasz(ellenorzes(szakerto(k.kod, true)));
    if (k.muvelet === 'szavaz') return valasz(szavaz(k, szakerto(k.kod, true)));
    if (k.muvelet === 'hozzaszol') return valasz(hozzaszol(k, szakerto(k.kod, true)));
    if (k.muvelet === 'hozzatorol') return valasz(hozzatorol(k, szakerto(k.kod, true)));
    if (k.muvelet === 'visszavon') return valasz(visszavon(k, szakerto(k.kod, true)));
    if (!k.kulcs || k.kulcs !== PropertiesService.getScriptProperties().getProperty('KULCS')) throw new Error('Hibás kulcs.');
    if (k.muvelet === 'lista') return valasz({ ok: true, lista: lista() });
    if (k.muvelet === 'jelol') return valasz(jelol(k));
    throw new Error('Ismeretlen művelet.');
  } catch (h) {
    return valasz({ ok: false, hiba: String(h.message || h) });
  } finally { zar.releaseLock(); }
}

function lapja() { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LAP); }
function sorok() { return lapja().getDataRange().getValues().slice(1); }
// a táblázat ne értelmezze képletnek, amit valaki beírt
function sima(s, hossz) { s = String(s || '').slice(0, hossz); return /^[=+\-@]/.test(s) ? "'" + s : s; }

/** A meghívó kódja alapján: { nev, kod }, vagy null, ha nincs ilyen. Aki kikerül a lapról, annak a kódja megszűnik. */
function szakerto(kod, kell) {
  var s = kod && SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SZAKLAP).getDataRange().getValues().slice(1).filter(function (x) { return String(x[1]).length >= 16 && x[1] === kod; })[0];
  if (!s && kell) throw new Error('Ez a meghívó nem érvényes. Kérj újat a térkép gazdájától.');
  return s ? { nev: String(s[0]), kod: kod } : null;
}
// ugyanez a szabály van a szerkeszto/postalada.js-ben
function allapota(szakertoKuldte, sz) {
  var igen = (szakertoKuldte ? 1 : 0) + sz.filter(function (x) { return x.igen; }).length, nem = sz.filter(function (x) { return !x.igen; }).length;
  return igen - nem >= 2 ? 'elfogadva' : nem - igen >= 2 ? 'elutasitva' : nem ? 'vitas' : 'uj';
}

function bekuld(k) {
  var en = szakerto(k.kod), nev = en ? en.nev : String(k.nev || '').trim(), j = k.javitasok;
  if (!nev || !Array.isArray(j) || !j.length || j.length > 300) throw new Error('Hiányos beküldés.');
  var tar = CacheService.getScriptCache(), db = Number(tar.get('db') || 0) + j.length;
  if (db > 1500) throw new Error('Most túl sok javítás érkezett. Próbáld újra egy óra múlva.');
  var megvan = {}; sorok().forEach(function (s) { megvan[s[0]] = true; });
  var ujak = j.filter(function (x) { return x && /^[\w-]{8,64}$/.test(x.id) && !megvan[x.id]; }).map(function (x) {
    var adat = JSON.stringify(x);
    if (adat.length > 45000) throw new Error('Egy javítás túl hosszú.');
    return [x.id, new Date().toISOString(), sima(nev, 80), 'uj', sima(x.leiras, 500), adat, en ? en.kod : '', '[]', '[]'];
  });
  if (ujak.length) { var l = lapja(); l.getRange(l.getLastRow() + 1, 1, ujak.length, FEJLEC.length).setValues(ujak); }
  tar.put('db', String(db), 3600);
  return { ok: true, db: ujak.length };
}

function kiadas(s, kod) {
  return { id: s[0], ido: s[1] instanceof Date ? s[1].toISOString() : s[1], nev: String(s[2]), allapot: s[3], javitas: JSON.parse(s[5]), szakerto: !!s[6], sajat: !!kod && s[6] === kod,
    szavazatok: JSON.parse(s[7] || '[]').map(function (x) { return { nev: x.nev, igen: x.igen, miert: x.miert, id: x.id, ido: x.ido, en: !!kod && x.kod === kod }; }),
    hozza: JSON.parse(s[8] || '[]').map(function (x) { return { id: x.id, ido: x.ido, nev: x.nev, szoveg: x.szoveg, valasz: x.valasz, en: !!kod && x.kod === kod }; }) };   // a kódok nem mennek ki
}
function lista() { return sorok().filter(function (s) { return s[3] === 'elfogadva'; }).map(function (s) { return kiadas(s); }); }
/** Minden nyitott javítás és a legutóbb eldőlt harminc. */
function ellenorzes(en) {
  var s = sorok(), nyitott = s.filter(function (x) { return x[3] === 'uj' || x[3] === 'vitas'; }), eldolt = s.filter(function (x) { return x[3] === 'elfogadva' || x[3] === 'elutasitva'; }).slice(-30);
  return { ok: true, en: en.nev, lista: nyitott.concat(eldolt).map(function (x) { return kiadas(x, en.kod); }) };
}
function szavaz(k, en) {
  var i = sorok().map(function (s) { return s[0]; }).indexOf(k.id), s = sorok()[i];
  if (!s || s[3] === 'visszavonva' || s[3] === 'kesz' && JSON.parse(s[5]).t !== 'uzenet') throw new Error('Ez a javítás már lezárult. Töltsd újra az oldalt.');
  if (s[6] === en.kod) throw new Error('A saját javításodat másnak kell ellenőriznie.');
  var sz = JSON.parse(s[7] || '[]').filter(function (x) { return x.kod !== en.kod; }), uzenet = JSON.parse(s[5]).t === 'uzenet';
  if (k.igen !== null) sz.push({ id: Utilities.getUuid(), nev: en.nev, kod: en.kod, igen: k.igen === true, miert: String(k.miert || '').slice(0, 600), ido: new Date().toISOString() });
  lapja().getRange(i + 2, 8).setValue(JSON.stringify(sz));
  lapja().getRange(i + 2, 4).setValue(uzenet && k.igen === true ? 'kesz' : allapota(!!s[6], sz));
  return ellenorzes(en);
}

/** Hozzászólás egy javításhoz. valasz: melyik véleményre vagy hozzászólásra felel; mélyebb szint nincs. */
function hozzaszol(k, en) {
  var i = sorok().map(function (s) { return s[0]; }).indexOf(k.id), s = sorok()[i], szoveg = String(k.szoveg || '').trim().slice(0, 600);
  if (!s || s[3] === 'kesz' || s[3] === 'visszavonva') throw new Error('Ez a javítás már lezárult. Töltsd újra az oldalt.');
  if (!szoveg) throw new Error('Üres hozzászólás.');
  var h = JSON.parse(s[8] || '[]'), fo = JSON.parse(s[7] || '[]').concat(h.filter(function (x) { return !x.valasz; })).some(function (x) { return x.id === k.valasz; });
  if (h.length >= 60) throw new Error('Ehhez a javításhoz már túl sok hozzászólás van.');
  var uj = { id: Utilities.getUuid(), ido: new Date().toISOString(), nev: en.nev, kod: en.kod, szoveg: szoveg, valasz: fo ? k.valasz : null };
  lapja().getRange(i + 2, 9).setValue(JSON.stringify(h.concat([uj])));
  var v = ellenorzes(en); v.hid = uj.id; return v;
}
function hozzatorol(k, en) {
  var i = sorok().map(function (s) { return s[0]; }).indexOf(k.id), h = i < 0 ? [] : JSON.parse(sorok()[i][8] || '[]');
  if (!h.some(function (x) { return x.id === k.hid && x.kod === en.kod; })) throw new Error('Csak a saját hozzászólásodat törölheted.');
  lapja().getRange(i + 2, 9).setValue(JSON.stringify(h.filter(function (x) { return x.id !== k.hid; })));
  return ellenorzes(en);
}

/** A beküldő visszaveheti a saját javításait, amíg más nem mondott róluk véleményt. */
function visszavon(k, en) {
  if (!Array.isArray(k.idk)) throw new Error('Hiányos kérés.');
  var l = lapja(), sajat = sorok().map(function (s, i) { return { s: s, i: i }; }).filter(function (x) { return k.idk.indexOf(x.s[0]) >= 0 && x.s[6] === en.kod; });
  if (sajat.length !== k.idk.length) throw new Error('Csak a saját javításodat vonhatod vissza.');
  if (sajat.some(function (x) { return x.s[3] !== 'uj'; })) throw new Error('Már más is véleményt mondott róla.');
  sajat.forEach(function (x) { l.getRange(x.i + 2, 1).setValue('visszavonva-' + x.s[0]); l.getRange(x.i + 2, 4).setValue('visszavonva'); });   // így ugyanaz újra beküldhető
  return { ok: true };
}

function jelol(k) {
  if (k.allapot !== 'kesz') throw new Error('Ismeretlen állapot.');
  var l = lapja();
  sorok().forEach(function (s, i) { if (s[3] === 'elfogadva' && k.idk.indexOf(s[0]) >= 0) l.getRange(i + 2, 4).setValue('kesz'); });
  return { ok: true };
}

function valasz(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
