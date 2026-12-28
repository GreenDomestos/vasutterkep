/* Postaláda a szakemberek javításaihoz (Google Apps Script, egy Google-táblázathoz kötve).
 * A szerkesztő ide küldi a javításokat, a jóváhagyó oldal innen olvassa őket.
 * Beküldeni bárki tud, olvasni és jelölni csak a kulccsal lehet. Beállítás: README.md ugyanebben a mappában. */
var LAP = 'Javítások', KULCSLAP = 'Kulcs', FEJLEC = ['id', 'ido', 'nev', 'allapot', 'leiras', 'javitas'];

/** Egyszer kell futtatni: elkészíti a lapokat és a jóváhagyó oldal kulcsát. */
function beallitas() {
  var t = SpreadsheetApp.getActiveSpreadsheet(), p = PropertiesService.getScriptProperties();
  if (!t.getSheetByName(LAP)) t.insertSheet(LAP).appendRow(FEJLEC);
  if (!p.getProperty('KULCS')) p.setProperty('KULCS', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  var k = t.getSheetByName(KULCSLAP) || t.insertSheet(KULCSLAP);
  k.getRange(1, 1, 2, 1).setValues([['A jóváhagyó oldal kulcsa (ne add tovább):'], [p.getProperty('KULCS')]]);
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

function bekuld(k) {
  var nev = String(k.nev || '').trim(), j = k.javitasok;
  if (!nev || !Array.isArray(j) || !j.length || j.length > 300) throw new Error('Hiányos beküldés.');
  var tar = CacheService.getScriptCache(), db = Number(tar.get('db') || 0) + j.length;
  if (db > 1500) throw new Error('Most túl sok javítás érkezett. Próbáld újra egy óra múlva.');
  var megvan = {}; sorok().forEach(function (s) { megvan[s[0]] = true; });
  var ujak = j.filter(function (x) { return x && /^[\w-]{8,64}$/.test(x.id) && !megvan[x.id]; }).map(function (x) {
    var adat = JSON.stringify(x);
    if (adat.length > 45000) throw new Error('Egy javítás túl hosszú.');
    return [x.id, new Date().toISOString(), sima(nev, 80), 'uj', sima(x.leiras, 500), adat];
  });
  if (ujak.length) { var l = lapja(); l.getRange(l.getLastRow() + 1, 1, ujak.length, FEJLEC.length).setValues(ujak); }
  tar.put('db', String(db), 3600);
  return { ok: true, db: ujak.length };
}

function lista() {
  return sorok().filter(function (s) { return s[3] === 'uj'; }).map(function (s) {
    return { id: s[0], ido: s[1] instanceof Date ? s[1].toISOString() : s[1], nev: String(s[2]), allapot: s[3], javitas: JSON.parse(s[5]) };
  });
}

function jelol(k) {
  if (['elfogadva', 'elutasitva'].indexOf(k.allapot) < 0) throw new Error('Ismeretlen állapot.');
  var l = lapja();
  sorok().forEach(function (s, i) { if (k.idk.indexOf(s[0]) >= 0) l.getRange(i + 2, 4).setValue(k.allapot); });
  return { ok: true };
}

function valasz(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
