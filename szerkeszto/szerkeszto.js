/* Vasúttörténeti adatszerkesztő
 * Egyszerű, térkép nélküli felület az adatok/ mappa négy táblájának szerkesztéséhez.
 * A mentés a Tarolo objektumon keresztül megy, így a tárolás módja (helyi piszkozat + CSV-letöltés,
 * vagy később közös online adatbázis) a felülettől függetlenül cserélhető.
 */
'use strict';

const TABLAK = ['allomasok', 'vonalak', 'vonal_allomasok', 'szakaszok'];
// Oszlopok, amelyek a mostani CSV-kben még nincsenek, de a szerkesztő már kezeli őket.
const UJ_OSZLOPOK = {
  // az adatok/MODSZERTAN.md szerinti új mezők
  szakaszok: ['villamositas', 'bezarasok', 'teher', 'turisztikai', 'elbontas', 'forras', 'ellenorzes_allapot', 'ellenorizte', 'modositva', 'kulon_adat'],
  allomasok: ['bezarasok', 'uzemelteto', 'koordinata_becsult', 'forras'],
  vonalak: ['epites_kezdete', 'nyitas', 'nyomtav'],
};
const KULCS = {
  allomasok: r => r.allomas_id,
  vonalak: r => r.vonal_szam,
  vonal_allomasok: r => r.vonal_szam + '|' + r.allomas_id,
  szakaszok: r => r.vonal_szam + '|' + r.honnan_id + '|' + r.hova_id,
};
const TABLANEV = { allomasok: 'állomás', vonalak: 'vonal', vonal_allomasok: 'vonal–állomás', szakaszok: 'szakasz' };
const DATUM_MEZOK = new Set(['allomas_nyitas', 'allomas_epites', 'epites_kezdete', 'nyitas', 'villamositas', 'elbontas']);
const CIMKE = {
  allomas_id: 'Azonosító', nev: 'Név', alternativ_nevek: 'Korábbi / más nevek', tipus: 'Típus',
  szelesseg: 'Földrajzi szélesség', hosszusag: 'Földrajzi hosszúság', allomas_nyitas: 'Állomás nyitása',
  allomas_epites: 'Állomás építése', megjegyzes: 'Megjegyzés', forras_link: 'Forrás (link)',
  wikipedia_cikk: 'Wikipédia-cikk', vonal_nev: 'Vonal neve', wikipedia_vonal_szam: 'Wikipédia vonalszám',
  wikipedia_vonal_nev: 'Wikipédia vonalnév', epites_kezdete: 'Építés kezdete', nyitas: 'Nyitás',
  villamositas: 'Villamosítás', bezarasok: 'Bezárás (időszakok)', teher: 'Teherforgalom (időszakok)', turisztikai: 'Turisztikai forgalom (időszakok)', elbontas: 'Elbontás', forras: 'Forrás',
  bezaras_intervallum: 'Itt nem állt meg (ezen a vonalon)', kulon_adat: 'Leválasztás', nyomtav: 'Nyomtáv', uzemelteto: 'Üzemeltető',
};

// ---------- CSV ----------
function csvBeolvas(szoveg) {
  szoveg = szoveg.replace(/^\uFEFF/, '');
  const sorok = []; let sor = [], mezo = '', idezet = false;
  for (let i = 0; i < szoveg.length; i++) {
    const c = szoveg[i];
    if (idezet) {
      if (c === '"') { if (szoveg[i + 1] === '"') { mezo += '"'; i++; } else idezet = false; }
      else mezo += c;
    } else if (c === '"') idezet = true;
    else if (c === ',') { sor.push(mezo); mezo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && szoveg[i + 1] === '\n') i++;
      sor.push(mezo); sorok.push(sor); sor = []; mezo = '';
    } else mezo += c;
  }
  if (mezo !== '' || sor.length) { sor.push(mezo); sorok.push(sor); }
  const fejlec = sorok.shift();
  const adatok = sorok.filter(s => s.length > 1 || s[0] !== '').map(s => {
    const o = {}; fejlec.forEach((f, i) => o[f] = s[i] ?? ''); return o;
  });
  return { fejlec, adatok };
}
function csvIr(oszlopok, sorok) {
  const q = v => { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return '\uFEFF' + [oszlopok.join(','), ...sorok.map(r => oszlopok.map(o => q(r[o])).join(','))].join('\r\n') + '\r\n';
}

// A szakasz építése és nyitása üresen a vonal értékét örökli; csak az eltérés (felülírás) áll a szakaszon.
const OROKOLT_MEZOK = new Set(['epites_kezdete', 'nyitas']);
function vonalErtek(s, mezo) { return OROKOLT_MEZOK.has(mezo) ? ((IDX?.vonal?.get(s.vonal_szam) || {})[mezo] || '') : ''; }
function efektiv(s, mezo) { return (s[mezo] || '').trim() || vonalErtek(s, mezo); }

// ---------- Dátumok, ellenőrzés ----------
// ÉÉÉÉ, ÉÉÉÉ.HH. vagy ÉÉÉÉ.HH.NN.; a végén ? = bizonytalan
const DATUM_RE = /^(\d{4})(?:\.(\d{2})(?:\.(\d{2}))?)?\.?(\?)?$/;
const TIPUSOK = ['állomás', 'megállóhely', 'feltételes megállóhely', 'megálló-rakodóhely', 'szolgálati hely', 'teherpályaudvar', 'megszűnt', 'ismeretlen', 'sosem létezett megállóhely'];
const IDOSZAK_MEZOK = new Set(['bezarasok', 'teher', 'turisztikai']);
function datumHiba(ertek) {
  const m = DATUM_RE.exec(ertek);
  if (!m || (m[2] && (+m[2] < 1 || +m[2] > 12)) || (m[3] && (+m[3] < 1 || +m[3] > 31)))
    return 'Formátum: 1884.07.15., ha nem ismert pontosan 1884.07. vagy 1884; bizonytalan: 1884?';
  if (+m[1] < 1820 || +m[1] > 2100) return 'Ez az év valószínűleg elírás.';
  return '';
}
function datumSzam(v) {
  const m = DATUM_RE.exec((v || '').trim());
  return m ? (+m[1]) * 10000 + (+(m[2] || 0)) * 100 + (+(m[3] || 0)) : null;
}
function mezoHiba(tabla, mezo, ertek, sor) {
  ertek = (ertek || '').trim();
  if (!ertek) return '';
  if (DATUM_MEZOK.has(mezo)) {
    if (mezo === 'villamositas' && ertek === 'nem') return '';
    const h = datumHiba(ertek); if (h) return h;
  }
  if (IDOSZAK_MEZOK.has(mezo)) {
    for (const resz of ertek.split('|').map(x => x.trim())) {
      const m = /^(\S+)\s+-\s*(\S*)$/.exec(resz);
      if (!m && !datumHiba(resz)) continue;   // egyetlen dátum = attól kezdve, nyitott véggel
      if (!m || datumHiba(m[1]) || (m[2] && datumHiba(m[2])))
        return 'Formátum: KEZDET - VÉGE, több időszak | jellel, pl. 1976.05.23. - 1980 | 2009.12.13. -';
    }
  }
  if (mezo === 'tipus' && !TIPUSOK.includes(ertek.replace(/^megszűnt /, ''))) return 'Nem szerepel a típuslistában. A GySEV az üzemeltetőhöz kerül.';
  if (mezo === 'szelesseg' && !(+ertek >= 44 && +ertek <= 50)) return '44 és 50 közötti szám kell (pl. 47.4979).';
  // a történelmi Magyarország teljes területe: Fiumétól Erdély keleti széléig
  if (mezo === 'hosszusag' && !(+ertek >= 14 && +ertek <= 27)) return '14 és 27 közötti szám kell (pl. 19.0402).';
  if (sor && tabla === 'szakaszok') {
    const e = datumSzam(efektiv(sor, 'epites_kezdete')), n = datumSzam(efektiv(sor, 'nyitas')), v = datumSzam(sor.villamositas), b = datumSzam(sor.elbontas);
    if (mezo === 'nyitas' && e && n && e > n) return 'A nyitás nem lehet az építés kezdete előtt.';
    if (mezo === 'villamositas' && v && n && v < n) return 'A villamosítás nem lehet a nyitás előtt.';
    if (mezo === 'elbontas' && b && n && b < n) return 'Az elbontás nem lehet a nyitás előtt.';
  }
  return '';
}

// Tartalmi gond egy mezőben (hiányzik vagy ellentmond), amit már megnyitáskor pirossal jelzünk.
// Ha a szakember már módosította a mezőt, vagy a szakasz ellenőrzött, nem jelezzük tovább.
function adatGond(tabla, mezo, ertek, sor) {
  ertek = (ertek || '').trim();
  const ered = EIDX[tabla]?.get(KULCS[tabla](sor));
  const modositott = ered && (ered[mezo] || '') !== ertek;
  if (tabla === 'szakaszok') {
    if (sor.ellenorzes_allapot === 'ellenorzott') return '';
    if (mezo === 'nyitas' && !ertek && !vonalErtek(sor, 'nyitas')) return 'Hiányzik a nyitás dátuma, enélkül a szakasz nem jelenik meg a térképen. Add meg itt, vagy a vonalnál.';
    if (modositott) return '';
    const m = (sor.megjegyzes || '').split(';').map(x => x.trim()).find(x => x.startsWith(mezo === 'nyitas' ? 'nyitás' : mezo === 'epites_kezdete' ? 'építés' : '\u0000'));
    if (m) return 'Több dátum is szerepelt (' + (m.match(/\(([^)]*)\)/)?.[1] || '') + '). Ha itt két külön megnyitott vonalrész találkozik, annak a dátuma kell, amelyikhez a szakasz tartozik. Ha a források vitatkoznak, a legrégebbi az alap. Javítsd, ha kell, majd jelöld ellenőrzöttnek.';
  }
  if (tabla === 'allomasok') {
    if ((mezo === 'szelesseg' || mezo === 'hosszusag') && !ertek) return 'Hiányzik a koordináta, az állomás nem jelenik meg a térképen.';
    if ((mezo === 'szelesseg' || mezo === 'hosszusag') && sor.koordinata_becsult === 'igen' && !modositott) return 'Becsült hely. Ha tudod a pontosat, írd be (a becslés jelzése ekkor törlődik).';
    if (mezo === 'tipus' && (!ertek || ertek === '&nbsp')) return 'Hiányzik a típus.';
  }
  return '';
}

// ---------- Tárolás ----------
// Helyi tárolás: a böngészőben piszkozatként megmarad, a kész táblák CSV-ként letölthetők.
const PISZKOZAT = 'vtt-szerkeszto-piszkozat-v1';
const Tarolo = {
  nev: 'helyi',
  async betolt() {
    const eredeti = {};
    for (const t of TABLAK) {
      // GitHub-kapcsolattal a legfrissebb állapotot olvassuk (a weboldal 1–2 percet késhet egy mentés után)
      let szoveg = null;
      if (GH.token) { try { szoveg = await GH.fajl('adatok/' + t + '.csv'); } catch (e) { console.warn(e); } }
      if (szoveg == null) {
        const r = await fetch('../adatok/' + t + '.csv', { cache: 'no-cache' });
        if (!r.ok) throw new Error(t + '.csv nem tölthető be (' + r.status + ')');
        szoveg = await r.text();
      }
      const { fejlec, adatok } = csvBeolvas(szoveg);
      const oszlopok = [...fejlec, ...(UJ_OSZLOPOK[t] || []).filter(o => !fejlec.includes(o))];
      adatok.forEach(s => oszlopok.forEach(o => { if (s[o] == null) s[o] = ''; }));
      eredeti[t] = { oszlopok, sorok: adatok };
    }
    await Valtozatok.betolt();
    let piszkozat = null;
    try { piszkozat = JSON.parse(localStorage.getItem(PISZKOZAT) || 'null'); } catch (e) { /* sérült piszkozat */ }
    return { eredeti, piszkozat };
  },
  ment(allapot) {
    try { localStorage.setItem(PISZKOZAT, JSON.stringify({ ...allapot, alap: this.alap })); return true; }
    catch (e) { uzen('A piszkozat nem fért el a böngészőben. Töltsd le a változásokat!'); return false; }
  },
  torol() { localStorage.removeItem(PISZKOZAT); },
  // A piszkozat csak azokra a táblákra épülhet, amelyeket most is betöltöttünk; különben a régi adat
  // felülírná az újat. Ilyenkor félretesszük (nem töröljük).
  felretesz(piszkozat) { try { localStorage.setItem(PISZKOZAT + '-regi', JSON.stringify(piszkozat)); } catch (e) { /* nem fér el */ } this.torol(); },
};

// A betöltött táblák ujjlenyomata: ebből látszik, hogy a piszkozat ugyanazokra az adatokra épül-e.
function tablakUjjlenyomata() {
  let h = 0, n = 0;
  for (const t of TABLAK) {
    const sz = csvIr(E[t].oszlopok, E[t].sorok);
    for (let i = 0; i < sz.length; i++) h = (Math.imul(h, 31) + sz.charCodeAt(i)) | 0;
    n += sz.length;
  }
  return h + ':' + n;
}

// ---------- Dátumváltozatok: az eredeti (kézi) és az AI által keresett dátumok ----------
// Csak olvassuk: a szerkesztő sosem írja. A fő táblák egyetlen, érvényes értéket tartanak; itt van mellette, hogy
// honnan jött, és mi más közül lehet választani (adatok/MODSZERTAN.md 6.4). Ha a fájl hiányzik, nincs választó.
const AI_LEIRAS = 'AI által, nyilvános webes forrásokból keresett adat, szakember még nem ellenőrizte';
const Valtozatok = {
  tar: new Map(),
  async tabla(nev) {
    if (GH.token) { try { return csvBeolvas(await GH.fajl('adatok/' + nev + '.csv')).adatok; } catch (e) { console.warn(e); } }
    const r = await fetch('../adatok/' + nev + '.csv', { cache: 'no-cache' });
    if (!r.ok) throw new Error(nev + '.csv: ' + r.status);
    return csvBeolvas(await r.text()).adatok;
  },
  async betolt() {
    try {
      const [sorok, forrasok] = await Promise.all([this.tabla('datum_valtozatok'), this.tabla('valtozat_forrasok')]);
      const f = new Map(forrasok.map(x => [x.id, x]));
      this.tar = new Map();
      for (const x of sorok) {
        const k = x.tabla + '|' + x.kulcs + '|' + x.mezo;
        if (!this.tar.has(k)) this.tar.set(k, []);
        this.tar.get(k).push({ ...x, forrasok: x.forrasok.split(';').map(i => f.get(i)).filter(Boolean) });
      }
    } catch (e) { console.warn('A dátumváltozatok nem tölthetők be:', e); }
  },
};
function valtozatok(tabla, sor, mezo) { return Valtozatok.tar.get(tabla + '|' + KULCS[tabla](sor) + '|' + mezo) || []; }
// Az érvényes érték (szakasznál az örökölt is), és hogy AI kereste-e
function ervenyesErtek(tabla, sor, mezo) { return (tabla === 'szakaszok' ? efektiv(sor, mezo) : sor[mezo]) || ''; }
// A „?” csak a bizonytalanságot jelzi: 1896.08.01. és 1896.08.01.? ugyanaz a változat
function azonosDatum(a, b) { return (a || '').replace(/\?/g, '') === (b || '').replace(/\?/g, ''); }
function aiErtek(tabla, sor, mezo) {
  const most = ervenyesErtek(tabla, sor, mezo);
  const x = valtozatok(tabla, sor, mezo).find(v => azonosDatum(v.ertek, most));
  return x?.eredet === 'ai_kereses' ? x : null;
}
// Az érvényes dátum irodalmi forrásból (pl. Frisnyák krónikája) jön-e
function irodalomErtek(tabla, sor, mezo) {
  const most = ervenyesErtek(tabla, sor, mezo);
  return valtozatok(tabla, sor, mezo).find(v => v.eredet === 'irodalom' && azonosDatum(v.ertek, most)) || null;
}
// Az eredeti dátum van érvényben, de az AI mást (is) talált: ezt kell eldönteni
function aiMastTalalt(tabla, sor, mezo) {
  const lista = valtozatok(tabla, sor, mezo), most = ervenyesErtek(tabla, sor, mezo);
  return lista.some(x => x.eredet === 'ai_kereses') && lista.some(x => x.eredet === 'eredeti' && azonosDatum(x.ertek, most));
}

// ---------- Mentés közvetlenül a GitHubra ----------
// Minden szakember a saját GitHub-fiókjával és tokenjével ment (a tároló közreműködője kell legyen).
// A token csak ebben a böngészőben tárolódik. Mentéskor a GitHubon lévő legfrissebb táblákra
// tesszük rá a saját módosításainkat, így két szakember nem írja felül egymás munkáját.
const GH = {
  tulaj: 'GreenDomestos', tarolo: 'vasutterkep', ag: 'main',
  token: localStorage.getItem('vtt-gh-token') || '',
  login: localStorage.getItem('vtt-gh-login') || '',
  async api(ut, opciok = {}) {
    const r = await fetch('https://api.github.com/repos/' + this.tulaj + '/' + this.tarolo + ut, {
      ...opciok, cache: 'no-store',
      headers: { Authorization: 'Bearer ' + this.token, Accept: opciok.nyers ? 'application/vnd.github.raw' : 'application/vnd.github+json', ...(opciok.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    if (!r.ok) { const e = new Error('GitHub ' + r.status + ': ' + ((await r.json().catch(() => ({}))).message || r.statusText)); e.status = r.status; throw e; }
    return opciok.nyers ? r.text() : r.json();
  },
  async fajl(ut, ref) {
    try { return await this.api('/contents/' + ut + '?ref=' + (ref || this.ag), { nyers: true }); }
    catch (e) { if (e.status === 404) return null; throw e; }
  },
  async kapcsol(token) {
    this.token = token.trim();
    const repo = await this.api('');
    if (!repo.permissions?.push) throw new Error('Ehhez a tárolóhoz nincs írási jogod. Kérd meg a tulajdonost, hogy hívjon meg közreműködőnek.');
    const u = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + this.token } }).then(r => r.json());
    this.login = u.login || '';
    localStorage.setItem('vtt-gh-token', this.token); localStorage.setItem('vtt-gh-login', this.login);
  },
  bontas() { this.token = ''; this.login = ''; localStorage.removeItem('vtt-gh-token'); localStorage.removeItem('vtt-gh-login'); },
};

// A saját módosításokat (alap → saját) ráteszi a GitHubon lévő friss táblára.
function osszefesul(t, alap, sajat, tavoli) {
  const K = KULCS[t];
  const bM = new Map(alap.map(r => [K(r), r])), mM = new Map(sajat.map(r => [K(r), r])), rM = new Map(tavoli.map(r => [K(r), r]));
  // ha egy vonalon állomást szúrtunk be vagy vettünk le, annak a vonalnak a sorait egészben a sajátunkból vesszük
  const egeszVonal = new Set();
  if (t === 'vonal_allomasok' || t === 'szakaszok') {
    for (const k of mM.keys()) if (!bM.has(k)) egeszVonal.add(mM.get(k).vonal_szam);
    for (const k of bM.keys()) if (!mM.has(k)) egeszVonal.add(bM.get(k).vonal_szam);
  }
  const ki = [];
  for (const r of tavoli) {
    if (egeszVonal.has(r.vonal_szam)) continue;
    const k = K(r), m = mM.get(k), b = bM.get(k);
    if (b && !m) continue;                       // mi töröltük
    if (m && b) {                                // csak azokat a mezőket írjuk át, amiket mi módosítottunk
      const uj = { ...r };
      for (const c of Object.keys(m)) if ((m[c] || '') !== (b[c] || '')) uj[c] = m[c];
      ki.push(uj);
    } else ki.push(r);
  }
  for (const m of sajat) {
    const k = K(m);
    if (egeszVonal.has(m.vonal_szam) || (!bM.has(k) && !rM.has(k))) ki.push(m);
  }
  if (t === 'vonal_allomasok' || t === 'szakaszok') ki.sort((a, b) => vonalSzamRendez(a.vonal_szam, b.vonal_szam) || a.sorrend - b.sorrend);
  return ki;
}

async function mentesGithubra() {
  const v = valtozasok();
  if (!v.osszes) { uzen('Nincs mit menteni.'); return; }
  if (!GH.token) { githubAblak(); return; }
  if (!SZERKESZTO) nevBeker();
  const gomb = $('#githubMentes'); gomb.disabled = true; gomb.textContent = 'Mentés…';
  try {
    for (let probalkozas = 0; ; probalkozas++) {
      const ref = await GH.api('/git/ref/heads/' + GH.ag);
      const fejSha = ref.object.sha;
      const fej = await GH.api('/git/commits/' + fejSha);
      const ujTablak = {}, fajlok = [];
      for (const t of TABLAK) {
        if (!v[t].db) continue;
        const { fejlec, adatok } = csvBeolvas(await GH.fajl('adatok/' + t + '.csv', fejSha) || '');
        const oszlopok = [...fejlec, ...E[t].oszlopok.filter(o => !fejlec.includes(o))];
        const sorok = osszefesul(t, E[t].sorok, T[t], adatok);
        ujTablak[t] = { oszlopok, sorok };
        fajlok.push({ path: 'adatok/' + t + '.csv', mode: '100644', type: 'blob', content: csvIr(oszlopok, sorok) });
      }
      const regiNaplo = await GH.fajl('adatok/modositasi_naplo.csv', fejSha);
      const naploSorok = NAPLO.map(n => ({ ...n, ki: n.ki || SZERKESZTO || GH.login, ido: new Date(n.t).toLocaleString('hu-HU') }));
      const naploOszl = ['ido', 'ki', 'tabla', 'kulcs', 'mezo', 'regi', 'uj'];
      fajlok.push({ path: 'adatok/modositasi_naplo.csv', mode: '100644', type: 'blob',
        content: regiNaplo ? regiNaplo.replace(/\s*$/, '\r\n') + csvIr(naploOszl, naploSorok).split('\r\n').slice(1).join('\r\n') : csvIr(naploOszl, naploSorok) });
      const fa = await GH.api('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: fej.tree.sha, tree: fajlok }) });
      const commit = await GH.api('/git/commits', { method: 'POST', body: JSON.stringify({
        message: 'Szerkesztő: ' + v.osszes + ' módosított sor (' + (SZERKESZTO || GH.login) + ')', tree: fa.sha, parents: [fejSha] }) });
      try {
        await GH.api('/git/refs/heads/' + GH.ag, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
      } catch (e) {
        if (e.status === 422 && probalkozas < 3) continue;   // közben más is mentett: újra ráillesztjük
        throw e;
      }
      // a mentett állapot lesz az új kiindulópont
      for (const t of Object.keys(ujTablak)) { ujTablak[t].sorok.forEach(s => ujTablak[t].oszlopok.forEach(o => { if (s[o] == null) s[o] = ''; })); E[t] = ujTablak[t]; }
      for (const t of TABLAK) { EIDX[t] = new Map(E[t].sorok.map(r => [KULCS[t](r), r])); T[t] = E[t].sorok.map(r => ({ ...r })); }
      NAPLO = []; Tarolo.torol(); Tarolo.alap = tablakUjjlenyomata(); TORTENET.nulla();
      valtozott(); utvonal();
      uzen('Mentve a GitHubra. A nyilvános térképen 1–2 perc múlva látszik.');
      break;
    }
  } catch (e) {
    console.error(e);
    alert('A mentés nem sikerült, a módosításaid megmaradtak ebben a böngészőben.\n\n' + e.message);
  } finally {
    gomb.textContent = 'Mentés a térképre'; fejlecFrissit();
  }
}

function githubAblak() {
  const d = $('#githubAblak');
  const allapot = d.querySelector('.allapot'), inp = d.querySelector('input');
  inp.value = '';
  allapot.textContent = GH.token ? 'Kapcsolódva mint: ' + (GH.login || '?') : 'Nincs kapcsolat.';
  d.querySelector('.bont').hidden = !GH.token;
  d.querySelector('.bont').onclick = () => { GH.bontas(); fejlecFrissit(); d.close(); };
  d.querySelector('.kapcsol').onclick = async () => {
    allapot.textContent = 'Ellenőrzés…';
    try {
      await GH.kapcsol(inp.value);
      if (!SZERKESZTO && GH.login) { SZERKESZTO = GH.login; localStorage.setItem('vtt-szerkeszto-nev', SZERKESZTO); }
      fejlecFrissit(); d.close(); uzen('Kapcsolódva mint ' + GH.login + '. Most már menthetsz a térképre.');
    } catch (e) { GH.bontas(); allapot.textContent = e.status === 401 ? 'Hibás vagy lejárt token.' : e.message; }
  };
  d.showModal(); inp.focus();
}

// ---------- Állapot ----------
let E = {};        // eredeti táblák: {tabla: {oszlopok, sorok}}
let T = {};        // aktuális sorok: {tabla: [..]}
let NAPLO = [];    // módosítási napló
let EIDX = {};     // eredeti sorok kulcs szerint
let IDX = {};      // aktuális indexek
let SZERKESZTO = localStorage.getItem('vtt-szerkeszto-nev') || '';
let nezet = { fül: 'ellenorzes', kereses: '' };

function indexel() {
  IDX.allomas = new Map(T.allomasok.map(r => [r.allomas_id, r]));
  IDX.vonal = new Map(T.vonalak.map(r => [r.vonal_szam, r]));
  IDX.vonalAllomasai = new Map();
  for (const r of T.vonal_allomasok) {
    if (!IDX.vonalAllomasai.has(r.vonal_szam)) IDX.vonalAllomasai.set(r.vonal_szam, []);
    IDX.vonalAllomasai.get(r.vonal_szam).push(r);
  }
  for (const l of IDX.vonalAllomasai.values()) l.sort((a, b) => a.sorrend - b.sorrend);
  IDX.allomasVonalai = new Map();
  for (const r of T.vonal_allomasok) {
    if (!IDX.allomasVonalai.has(r.allomas_id)) IDX.allomasVonalai.set(r.allomas_id, []);
    IDX.allomasVonalai.get(r.allomas_id).push(r);
  }
  IDX.szakasz = new Map(T.szakaszok.map(r => [KULCS.szakaszok(r), r]));
  IDX.palya = new Map();
  for (const r of T.szakaszok) {
    const k = palyaKulcs(r);
    if (!IDX.palya.has(k)) IDX.palya.set(k, []);
    IDX.palya.get(k).push(r);
  }
  valtozasCache = null;
}

let valtozasCache = null;
function valtozasok() {
  if (valtozasCache) return valtozasCache;
  const ered = {};
  for (const t of TABLAK) {
    const most = new Map(T[t].map(r => [KULCS[t](r), r]));
    const uj = [], torolt = [], modositott = [];
    for (const [k, r] of most) {
      const o = EIDX[t].get(k);
      if (!o) uj.push(k);
      // a sorrend beszúráskor magától változik, ezért nem számít külön módosításnak
      else if (E[t].oszlopok.some(c => c !== 'sorrend' && (o[c] || '') !== (r[c] || ''))) modositott.push(k);
    }
    for (const k of EIDX[t].keys()) if (!most.has(k)) torolt.push(k);
    ered[t] = { uj, torolt, modositott, db: uj.length + torolt.length + modositott.length };
  }
  ered.osszes = TABLAK.reduce((s, t) => s + ered[t].db, 0);
  return (valtozasCache = ered);
}

// ---------- Visszavonás / újra ----------
// Minden felhasználói művelet után összevetjük a táblákat az előző állapottal, és csak a különbséget jegyezzük meg.
const TORTENET = {
  lepesek: [], hely: 0, utolso: null, naplo: '[]', LIMIT: 100,
  kep() {
    const o = {};
    for (const t of TABLAK) { const m = new Map(); for (const r of T[t]) m.set(KULCS[t](r), JSON.stringify(r)); o[t] = m; }
    return o;
  },
  nulla() { this.lepesek = []; this.hely = 0; this.utolso = this.kep(); this.naplo = JSON.stringify(NAPLO); },
  rogzit() {
    if (!this.utolso) return;
    const uj = this.kep(), kul = [];
    for (const t of TABLAK) {
      const regi = this.utolso[t];
      for (const [k, sz] of uj[t]) { const r = regi.get(k); if (r !== sz) kul.push({ t, k, regi: r ?? null, uj: sz }); }
      for (const [k, r] of regi) if (!uj[t].has(k)) kul.push({ t, k, regi: r, uj: null });
    }
    const naplo = JSON.stringify(NAPLO);
    if (kul.length) {
      this.lepesek.splice(this.hely);
      this.lepesek.push({ kul, naploElotte: this.naplo, naploUtana: naplo });
      if (this.lepesek.length > this.LIMIT) this.lepesek.shift();
      this.hely = this.lepesek.length;
    }
    this.utolso = uj; this.naplo = naplo;
  },
  alkalmaz(lepes, elore) {
    for (const t of TABLAK) {
      const mind = new Map(T[t].map(r => [KULCS[t](r), r]));
      for (const d of lepes.kul) {
        if (d.t !== t) continue;
        const cel = elore ? d.uj : d.regi;
        if (cel == null) mind.delete(d.k); else mind.set(d.k, JSON.parse(cel));
      }
      // a sorrend megmarad: a meglévő sorok a helyükön, az újak a végén
      const kulcsok = new Set(mind.keys()), rend = [];
      for (const r of T[t]) { const k = KULCS[t](r); if (kulcsok.has(k)) { rend.push(mind.get(k)); kulcsok.delete(k); } }
      for (const k of kulcsok) rend.push(mind.get(k));
      T[t] = rend;
    }
    NAPLO = JSON.parse(elore ? lepes.naploUtana : lepes.naploElotte);
    this.naplo = JSON.stringify(NAPLO);
    this.utolso = this.kep();
  },
  vissza() {
    if (this.hely < 1) { uzen('Nincs mit visszavonni.'); return; }
    const l = this.lepesek[--this.hely]; this.alkalmaz(l, false);
    this.frissit('Visszavonva: ' + this.leir(l));
  },
  ujra() {
    if (this.hely >= this.lepesek.length) { uzen('Nincs mit újra végrehajtani.'); return; }
    const l = this.lepesek[this.hely++]; this.alkalmaz(l, true);
    this.frissit('Újra: ' + this.leir(l));
  },
  leir(l) {
    const sorok = new Set(l.kul.map(d => d.t + '|' + d.k)).size;
    const d = l.kul[0], mezok = [...new Set(l.kul.map(x => x.t))];
    if (sorok === 1) {
      const a = d.regi && JSON.parse(d.regi), b = d.uj && JSON.parse(d.uj);
      const mezo = a && b ? Object.keys(b).find(c => (a[c] ?? '') !== (b[c] ?? '') && c !== 'modositva' && c !== 'ellenorzes_allapot' && c !== 'ellenorizte') : null;
      return mezo ? (CIMKE[mezo] || mezo) + ' (1 sor)' : '1 sor';
    }
    return sorok + ' sor';
  },
  frissit(szoveg) {
    valtozott(true); utvonal(true); uzen(szoveg);
  },
  gombok() {
    const v = $('#visszavon'), u = $('#ujraGomb');
    if (v) v.disabled = this.hely < 1;
    if (u) u.disabled = this.hely >= this.lepesek.length;
  },
};

let mentesIdozito = null;
function valtozott(nemRogzit) {
  if (!nemRogzit) queueMicrotask(() => { TORTENET.rogzit(); TORTENET.gombok(); });
  else TORTENET.gombok();
  indexel();
  clearTimeout(mentesIdozito);
  mentesIdozito = setTimeout(() => Tarolo.ment({ tablak: T, naplo: NAPLO, ido: Date.now() }), 300);
  fejlecFrissit();
  navFrissit();
}

function naploz(tabla, kulcs, mezo, regi, uj) {
  const utolso = NAPLO[NAPLO.length - 1];
  if (utolso && utolso.tabla === tabla && utolso.kulcs === kulcs && utolso.mezo === mezo && Date.now() - utolso.t < 60000) {
    utolso.uj = uj; utolso.t = Date.now(); return;
  }
  NAPLO.push({ t: Date.now(), ki: SZERKESZTO, tabla, kulcs, mezo, regi, uj });
}

// ---------- Közös pálya ----------
// Ugyanazt az állomáspárt (iránytól függetlenül) több vonal is használhatja: ez egy fizikai pálya.
// Ezek a mezők közösek: ha egy vonalon átírod, minden olyan vonalon átíródik, amelyik nincs leválasztva (kulon_adat = igen).
const KOZOS_ADAT = ['epites_kezdete', 'nyitas', 'villamositas', 'bezarasok', 'teher', 'turisztikai', 'elbontas', 'forras'];
const KOZOS_MEZOK = [...KOZOS_ADAT, 'ellenorzes_allapot', 'ellenorizte', 'modositva'];
function palyaKulcs(s) { return [s.honnan_id, s.hova_id].sort().join('|'); }
function palyaTarsai(s) { return (IDX.palya?.get(palyaKulcs(s)) || []).filter(x => x !== s); }
function kozosTarsai(s) { return s.kulon_adat === 'igen' ? [] : palyaTarsai(s).filter(x => x.kulon_adat !== 'igen'); }
function kozosElteres(s) {
  const tarsak = kozosTarsai(s);
  return KOZOS_ADAT.filter(f => tarsak.some(t => (t[f] || '') !== (s[f] || '')));
}
function kozosreMasol(forras, mezok = KOZOS_MEZOK) {
  for (const t of kozosTarsai(forras))
    for (const f of mezok)
      if ((t[f] || '') !== (forras[f] || '')) { naploz('szakaszok', KULCS.szakaszok(t), f, t[f] || '', forras[f] || ''); t[f] = forras[f] || ''; }
}

const HELY_JEGYZET = /^(hely becsült:|hely: AI által keresett)/;
function aiHely(a) { return (a.megjegyzes || '').includes('hely: AI által keresett'); }
function beallit(tabla, sor, mezo, ertek) {
  const regi = sor[mezo] || '';
  if (regi === ertek) return;
  naploz(tabla, KULCS[tabla](sor), mezo, regi, ertek);
  sor[mezo] = ertek;
  forrasKovet(tabla, sor, mezo, regi, ertek);
  if (tabla === 'szakaszok' && !['ellenorzes_allapot', 'ellenorizte', 'modositva'].includes(mezo)) {
    sor.modositva = new Date().toISOString().slice(0, 10).replace(/-/g, '.') + '.';
    if (sor.ellenorzes_allapot === 'ellenorzott') { sor.ellenorzes_allapot = 'ellenorzendo'; sor.ellenorizte = ''; }
  }
  // kézzel megadott hely: a becslésről, AI-keresésről szóló megjegyzés és a hozzá tartozó forrás már nem érvényes
  if (tabla === 'allomasok' && (mezo === 'szelesseg' || mezo === 'hosszusag') && (sor.megjegyzes || '').split('; ').some(x => HELY_JEGYZET.test(x))) {
    beallit(tabla, sor, 'megjegyzes', sor.megjegyzes.split('; ').filter(x => !HELY_JEGYZET.test(x)).join('; '));
    beallit(tabla, sor, 'forras', (sor.forras || '').split(' | ').filter(x => !x.startsWith('hely: ')).join(' | '));
  }
  if (tabla === 'allomasok' && (mezo === 'szelesseg' || mezo === 'hosszusag') && sor.koordinata_becsult === 'igen') { naploz(tabla, KULCS[tabla](sor), 'koordinata_becsult', 'igen', ''); sor.koordinata_becsult = ''; }
  if (tabla === 'szakaszok' && KOZOS_MEZOK.includes(mezo)) kozosreMasol(sor, [mezo, 'modositva', 'ellenorzes_allapot', 'ellenorizte']);
  valtozott();
}
// Ha a dátum a nyilvántartott változatok közül kerül ki (vagy azt váltja le), a „forras” mezőben a hozzá tartozó
// rész („nyitas: …”) is cserélődik, hogy a régi dátum forrása ne maradjon az új mellett. A kézzel írt forráshoz nem nyúl.
function forrasKovet(tabla, sor, mezo, regi, ertek) {
  const lista = valtozatok(tabla, sor, mezo);
  if (!lista.length || sor.forras == null) return;
  const szoveg = x => x?.forrasok.length ? mezo + ': ' + x.forrasok.map(f => f.nev + ' ' + f.link).join('; ') : '';
  const uj = szoveg(lista.find(x => azonosDatum(x.ertek, ertek)));
  const regiSzoveg = szoveg(lista.find(x => azonosDatum(x.ertek, regi)));
  const reszek = (sor.forras || '').split(' | ').filter(x => x && x !== regiSzoveg && x !== uj);
  if (uj) reszek.push(uj);
  const eredmeny = reszek.join(' | ');
  if (eredmeny !== (sor.forras || '')) beallit(tabla, sor, 'forras', eredmeny);
}
function szakaszJelolt(s) { return s.ellenorzes_allapot !== 'ellenorzott' && (!!s.megjegyzes || !efektiv(s, 'nyitas') || s.ellenorzes_allapot === 'ellenorzendo'); }
// Ha a megjegyzés szerint több dátum is szerepelt (a két végpontnál más volt), „Több dátum”; forrás alapján kell eldönteni (MODSZERTAN 6.2).
function megjOk(m) { return /a két végpont eltér/.test(m) ? 'Több dátum' : 'Módosítva, jóváhagyásra vár'; }

// ---------- Segédek ----------
const $ = s => document.querySelector(s);
function el(tag, attr = {}, ...gyerekek) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const g of gyerekek.flat()) if (g != null && g !== false) e.append(g.nodeType ? g : document.createTextNode(g));
  return e;
}
function norm(s) { return (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function vonalSzamRendez(a, b) { return (parseInt(a) - parseInt(b)) || String(a).localeCompare(String(b)); }
function uzen(szoveg) {
  const t = $('#toast'); t.textContent = szoveg; t.classList.add('lat');
  clearTimeout(uzen.t); uzen.t = setTimeout(() => t.classList.remove('lat'), 2600);
}
function allomasNev(id) { return IDX.allomas.get(id)?.nev || id; }

// Egy szerkeszthető mező: hibát jelez, mutatja az eredeti értéket, ha eltér.
function mezo(tabla, sor, nev, opciok = {}) {
  const ered = EIDX[tabla].get(KULCS[tabla](sor));
  const tipus = opciok.textarea ? 'textarea' : opciok.lista ? 'select' : 'input';
  const inp = el(tipus, { 'data-mezo': nev, placeholder: opciok.placeholder || (DATUM_MEZOK.has(nev) ? 'ÉÉÉÉ.HH.NN.' : ''), readonly: opciok.csakolvas });
  if (opciok.lista) {
    const ert = sor[nev] || '';
    const ops = [...new Set(['', ert, ...opciok.lista])];
    ops.forEach(o => inp.append(el('option', { value: o }, o || '—')));
  }
  inp.value = sor[nev] || '';
  const inpKeret = el('div', { class: 'valtozatos' });
  const hibaEl = el('div', { class: 'hibauzenet' });
  const eredEl = el('div', { class: 'eredeti' });
  const frissit = () => {
    const h = mezoHiba(tabla, nev, inp.value, { ...sor, [nev]: inp.value }) || adatGond(tabla, nev, inp.value, sor);
    hibaEl.textContent = h; inp.classList.toggle('hibas', !!h); doboz.classList.toggle('gond', !!h);
    const valt = ered && (ered[nev] || '') !== (sor[nev] || '');
    inp.classList.toggle('valtozott', !!valt);
    const vg = valtozatGomb(tabla, sor, nev, (opciok.cimke || CIMKE[nev] || nev), () => utvonal(true));
    inpKeret.replaceChildren(inp, ...(vg ? [vg] : []));
    eredEl.replaceChildren();
    if (valt) eredEl.append('Eredeti: ' + (ered[nev] || '(üres)') + ' ', el('button', { class: 'link', type: 'button', onclick: () => { inp.value = ered[nev] || ''; beallit(tabla, sor, nev, inp.value); frissit(); } }, 'visszaállít'));
  };
  inp.addEventListener('input', () => {
    const h = mezoHiba(tabla, nev, inp.value, { ...sor, [nev]: inp.value }) || adatGond(tabla, nev, inp.value, sor);
    hibaEl.textContent = h; inp.classList.toggle('hibas', !!h); doboz.classList.toggle('gond', !!h);
  });
  inp.addEventListener('change', () => {
    if (!SZERKESZTO) nevBeker();
    beallit(tabla, sor, nev, inp.value.trim());
    frissit();
    opciok.utana?.();
  });
  const doboz = el('div', { class: 'mezo' + (opciok.szeles ? ' szeles' : '') }, el('label', {}, opciok.cimke || CIMKE[nev] || nev), inpKeret, hibaEl, eredEl);
  frissit();
  return doboz;
}

// ---------- Fejléc, navigáció ----------
function fejlecFrissit() {
  const v = valtozasok();
  $('#szamlalo').innerHTML = v.osszes ? '<b>' + v.osszes + '</b> módosított sor, még nincs mentve' : 'Nincs módosítás';
  $('#letoltes').disabled = !v.osszes;
  $('#githubMentes').disabled = !v.osszes;
  $('#githubGomb').textContent = GH.token ? 'GitHub: ' + (GH.login || 'kapcsolódva') : 'GitHub-kapcsolat';
  $('#elvet').disabled = !v.osszes;
  $('#szerkesztoNev').textContent = SZERKESZTO || 'névtelen';
}

// Hibatípusok. A szakember pipával dönti el, melyik számít hibának: csak ezek jelennek meg az „Ellenőrizendő” fülön,
// és csak ezek miatt lesz piros egy elem a listákban. A választás megmarad a böngészőben.
const HIBA_CSOPORTOK = [
  ['Hiányzó vagy hibás adat', ['Nincs nyitási dátum', 'Nincs koordináta', 'Nincs típus', 'Hibás dátum vagy érték']],
  ['Ellenőrzésre vár', ['Több dátum', 'AI más dátumot talált', 'Módosítva, jóváhagyásra vár', 'Forrás megvan, jóváhagyásra vár', 'Közös pálya, eltérő adatok', 'Becsült koordináta']],
];
const HIBA_TIPUSOK = HIBA_CSOPORTOK.flatMap(([, t]) => t.map(n => [n, '']));
const HIBA_LEIRAS = {
  'Nincs nyitási dátum': 'szakasz: enélkül nem jelenik meg a térképen',
  'Nincs koordináta': 'állomás: enélkül nem jelenik meg a térképen',
  'Nincs típus': 'állomás',
  'Hibás dátum vagy érték': 'szakasz és állomás: elírt dátum, lehetetlen szám',
  'Több dátum': 'a két végpontnál más dátum volt; forrás alapján kell eldönteni, melyik vonalrészhez tartozik a szakasz',
  'Módosítva, jóváhagyásra vár': 'a szakaszt gép vagy te módosítottad, még nem jelölte ellenőrzöttnek senki',
  'Forrás megvan, jóváhagyásra vár': 'a dátumhoz van forrás, már csak szakembernek kell rábólintania; nem sürgős',
  'AI más dátumot talált': 'az eredeti dátum van érvényben, de a webes keresés mást talált; a mező melletti ▾ gombbal választhatsz',
  'Közös pálya, eltérő adatok': 'ugyanaz a pálya több vonalon, de más dátumokkal',
  'Becsült koordináta': 'állomás: a hely nem pontos',
};
const HIBA_ALAP_KI = ['Nincs koordináta', 'Forrás megvan, jóváhagyásra vár'];
let HIBA_KI = (() => {
  try { const o = JSON.parse(localStorage.getItem('vtt-hiba-ki-v3')); if (Array.isArray(o)) return new Set(o);
    const regi = JSON.parse(localStorage.getItem('vtt-hiba-ki-v2')); if (Array.isArray(regi)) return new Set([...regi, 'Forrás megvan, jóváhagyásra vár']); } catch (e) { /* alap */ }
  return new Set(HIBA_ALAP_KI);
})();
function hibaKiMent() { localStorage.setItem('vtt-hiba-ki-v3', JSON.stringify([...HIBA_KI])); }

const FORMAI_SZAKASZ = ['epites_kezdete', 'nyitas', 'villamositas', 'bezarasok', 'elbontas'];
const FORMAI_ALLOMAS = ['allomas_nyitas', 'allomas_epites', 'bezarasok', 'tipus', 'szelesseg', 'hosszusag'];

// Az összes elem minden hibája (típusonként), a pipáktól függetlenül.
function osszesHiba() {
  const tetelek = [];
  const latottPalya = new Set();
  for (const s of T.szakaszok) {
    const okok = [];
    if (kozosElteres(s).length) okok.push('Közös pálya, eltérő adatok');
    if (szakaszJelolt(s)) {
      if (!efektiv(s, 'nyitas')) okok.push('Nincs nyitási dátum');
      else if (s.megjegyzes) {
        okok.push(megjOk(s.megjegyzes));
      } else okok.push('Módosítva, jóváhagyásra vár');
      const i = okok.indexOf('Módosítva, jóváhagyásra vár');
      if (i >= 0 && /(^|\| )nyitas: /.test(s.forras)) okok[i] = 'Forrás megvan, jóváhagyásra vár';
    }
    if (s.ellenorzes_allapot !== 'ellenorzott' && FORMAI_SZAKASZ.some(m => aiMastTalalt('szakaszok', s, m))) okok.push('AI más dátumot talált');
    if (FORMAI_SZAKASZ.some(m => mezoHiba('szakaszok', m, s[m], s))) okok.push('Hibás dátum vagy érték');
    if (okok.length) tetelek.push({ tipus: 'szakasz', sor: s, okok });
  }
  for (const a of T.allomasok) {
    const okok = [];
    if (!a.szelesseg || !a.hosszusag) okok.push('Nincs koordináta');
    else if (a.koordinata_becsult === 'igen') okok.push('Becsült koordináta');
    if (!a.tipus || a.tipus === '&nbsp') okok.push('Nincs típus');
    if (aiMastTalalt('allomasok', a, 'bezarasok')) okok.push('AI más dátumot talált');
    if (FORMAI_ALLOMAS.some(m => mezoHiba('allomasok', m, a[m], a))) okok.push('Hibás dátum vagy érték');
    if (okok.length) tetelek.push({ tipus: 'allomas', sor: a, okok });
  }
  return tetelek;
}
// Csak a bekapcsolt hibatípusok: minden elemnél az „aktív” okok
function ellenorizendok() {
  const tetelek = [];
  for (const t of osszesHiba()) {
    const aktiv = t.okok.filter(o => !HIBA_KI.has(o));
    if (aktiv.length) tetelek.push({ ...t, okok: aktiv, ok: aktiv[0] });
  }
  return tetelek;
}
// Melyik elem piros a listákban: {szakasz|allomas|vonal} kulcsok halmaza
function hibasKulcsok() {
  const ki = { szakaszok: new Set(), allomasok: new Set(), vonalak: new Set() };
  for (const t of ellenorizendok()) {
    if (t.tipus === 'szakasz') { ki.szakaszok.add(KULCS.szakaszok(t.sor)); ki.vonalak.add(t.sor.vonal_szam); }
    else { ki.allomasok.add(t.sor.allomas_id); for (const r of IDX.allomasVonalai.get(t.sor.allomas_id) || []) ki.vonalak.add(r.vonal_szam); }
  }
  return ki;
}

const FULEK = [
  ['ellenorzes', 'Ellenőrizendő', () => ellenorizendok().length],
  ['vonalak', 'Vonalak', () => T.vonalak.length],
  ['allomasok', 'Állomások', () => T.allomasok.length],
  ['szakaszok', 'Szakaszok', () => T.szakaszok.length],
  ['modositasok', 'Saját módosítások', () => valtozasok().osszes],
];
function navFrissit() {
  const nav = $('#fulek'); nav.replaceChildren();
  for (const [id, nev, db] of FULEK)
    nav.append(el('button', { class: nezet.fül === id ? 'aktiv' : '', onclick: () => { nezet.fül = id; nezet.kereses = ''; $('#kereses').value = ''; navFrissit(); listaRajzol(); } }, nev, el('span', { class: 'db' }, String(db()))));
}

// ---------- Lista ----------
const LIMIT = 400;
function listaRajzol() {
  const q = norm(nezet.kereses);
  const ul = $('#listaElemek'); ul.replaceChildren();
  const szuroEl = $('#szuro'); szuroEl.replaceChildren(); szuroEl.hidden = true;
  let elemek = [];
  const hash = location.hash;
  const vv = valtozasok();
  const modJel = (t, k) => (vv[t].modositott.includes(k) || vv[t].uj.includes(k)) ? el('span', { class: 'jel mod' }, 'módosítva') : null;

  const piros = hibasKulcsok();
  if (nezet.fül === 'ellenorzes') {
    const osszes = osszesHiba();
    szuroEl.hidden = false;
    const aktivDb = ellenorizendok().length;
    const nyitva = szuroEl.dataset.nyitva === '1';
    szuroEl.open = nyitva;
    szuroEl.append(el('summary', {}, 'Mit tekintsek hibának? (' + (HIBA_TIPUSOK.length - HIBA_KI.size) + '/' + HIBA_TIPUSOK.length + ' bekapcsolva)'));
    for (const [csopNev, tipusok] of HIBA_CSOPORTOK) {
      const csopPipa = el('input', { type: 'checkbox', checked: tipusok.every(n => !HIBA_KI.has(n)) });
      csopPipa.indeterminate = !csopPipa.checked && tipusok.some(n => !HIBA_KI.has(n));
      csopPipa.addEventListener('change', () => { tipusok.forEach(n => csopPipa.checked ? HIBA_KI.delete(n) : HIBA_KI.add(n)); hibaKiMent(); szuroEl.dataset.nyitva = '1'; navFrissit(); listaRajzol(); });
      szuroEl.append(el('label', { class: 'csoport' }, csopPipa, csopNev));
      for (const nev of tipusok) {
        const db = osszes.filter(t => t.okok.includes(nev)).length;
        const pipa = el('input', { type: 'checkbox', checked: !HIBA_KI.has(nev) });
        pipa.addEventListener('change', () => { pipa.checked ? HIBA_KI.delete(nev) : HIBA_KI.add(nev); hibaKiMent(); szuroEl.dataset.nyitva = '1'; navFrissit(); listaRajzol(); });
        szuroEl.append(el('label', { class: 'tetel', title: HIBA_LEIRAS[nev] || '' }, pipa, nev, el('span', { class: 'db' }, String(db))));
      }
    }
    szuroEl.append(el('div', { class: 'sor' },
      el('button', { class: 'kicsi', type: 'button', onclick: () => { HIBA_KI.clear(); hibaKiMent(); szuroEl.dataset.nyitva = '1'; navFrissit(); listaRajzol(); } }, 'Mind be'),
      el('button', { class: 'kicsi', type: 'button', onclick: () => { HIBA_TIPUSOK.forEach(h => HIBA_KI.add(h[0])); hibaKiMent(); szuroEl.dataset.nyitva = '1'; navFrissit(); listaRajzol(); } }, 'Mind ki')));
    elemek = ellenorizendok().map(t => t.tipus === 'szakasz'
      ? { cel: '#szakasz/' + encodeURIComponent(KULCS.szakaszok(t.sor)), cim: t.sor.honnan + ' – ' + t.sor.hova, al: t.sor.vonal_szam + '. vonal · ' + t.okok.join(' · '), hibas: true, kereso: t.sor.honnan + ' ' + t.sor.hova + ' ' + t.sor.vonal_szam }
      : { cel: '#allomas/' + encodeURIComponent(t.sor.allomas_id), cim: t.sor.nev, al: 'állomás · ' + t.okok.join(' · '), hibas: true, kereso: t.sor.nev + ' ' + t.sor.allomas_id });
    if (!aktivDb) elemek = [];
  } else if (nezet.fül === 'vonalak') {
    elemek = [...T.vonalak].sort((a, b) => vonalSzamRendez(a.vonal_szam, b.vonal_szam)).map(v => ({
      cel: '#vonal/' + encodeURIComponent(v.vonal_szam), cim: v.vonal_nev, al: (IDX.vonalAllomasai.get(v.vonal_szam) || []).length + ' állomás · ' + (v.wikipedia_vonal_nev || ''),
      kereso: v.vonal_szam + ' ' + v.vonal_nev + ' ' + v.wikipedia_vonal_nev, mod: modJel('vonalak', v.vonal_szam), hibas: piros.vonalak.has(v.vonal_szam) }));
  } else if (nezet.fül === 'allomasok') {
    elemek = [...T.allomasok].sort((a, b) => a.nev.localeCompare(b.nev, 'hu')).map(a => ({
      cel: '#allomas/' + encodeURIComponent(a.allomas_id), cim: a.nev,
      al: [a.tipus, (IDX.allomasVonalai.get(a.allomas_id) || []).map(r => r.vonal_szam).join(', ') + '. vonal', a.allomas_nyitas && 'nyitás ' + a.allomas_nyitas].filter(Boolean).join(' · '),
      kereso: a.nev + ' ' + a.alternativ_nevek + ' ' + a.allomas_id, mod: modJel('allomasok', a.allomas_id), hibas: piros.allomasok.has(a.allomas_id) }));
  } else if (nezet.fül === 'szakaszok') {
    elemek = [...T.szakaszok].sort((a, b) => vonalSzamRendez(a.vonal_szam, b.vonal_szam) || a.sorrend - b.sorrend).map(s => ({
      cel: '#szakasz/' + encodeURIComponent(KULCS.szakaszok(s)), cim: s.honnan + ' – ' + s.hova,
      al: s.vonal_szam + '. vonal · nyitás ' + (efektiv(s, 'nyitas') || '?') + (s.villamositas ? ' · villamosítás ' + s.villamositas : ''),
      kereso: s.honnan + ' ' + s.hova + ' ' + s.vonal_szam, mod: modJel('szakaszok', KULCS.szakaszok(s)), hibas: piros.szakaszok.has(KULCS.szakaszok(s)) }));
  } else if (nezet.fül === 'modositasok') {
    for (const t of TABLAK) {
      const v = vv[t];
      const cel = k => t === 'allomasok' ? '#allomas/' + encodeURIComponent(k) : t === 'vonalak' ? '#vonal/' + encodeURIComponent(k) : '#vonal/' + encodeURIComponent(k.split('|')[0]);
      const leir = k => t === 'allomasok' ? allomasNev(k) : t === 'vonalak' ? (IDX.vonal.get(k)?.vonal_nev || k) : t === 'szakaszok' ? k.split('|')[0] + '. vonal: ' + allomasNev(k.split('|')[1]) + ' – ' + allomasNev(k.split('|')[2]) : k.split('|')[0] + '. vonal: ' + allomasNev(k.split('|')[1]);
      for (const [lista, szo] of [[v.uj, 'új'], [v.modositott, 'módosítva'], [v.torolt, 'törölve']])
        for (const k of lista) elemek.push({ cel: cel(k), cim: leir(k), al: TABLANEV[t] + ' · ' + szo, kereso: leir(k) });
    }
  }
  const talalat = q ? elemek.filter(e => norm(e.kereso).includes(q)) : elemek;
  for (const e of talalat.slice(0, LIMIT)) {
    ul.append(el('li', { class: (hash === e.cel ? 'kivalasztott' : '') + (e.hibas ? ' hibas-elem' : ''), title: e.hibas ? 'Hibás elem' : null, onclick: () => { location.hash = e.cel; } },
      el('div', { class: 'cim' }, e.cim, e.mod || null),
      el('div', { class: 'al' }, e.al)));
  }
  if (!talalat.length) ul.append(el('li', { class: 'tobb' }, nezet.fül === 'modositasok' ? 'Még nem módosítottál semmit.' : 'Nincs találat.'));
  if (talalat.length > LIMIT) ul.append(el('li', { class: 'tobb' }, 'További ' + (talalat.length - LIMIT) + ' találat. Szűkítsd a keresést.'));
}

// ---------- Kis térkép a szerkesztő mellett ----------
// Mindig a szerkesztett vonalat / szakaszt / állomást mutatja kiemelve; a térképre kattintva a szerkesztő odaugrik.
// A térkép a szerkesztő saját tábláiból rajzolódik (ugyanaz az adat, mint a nyilvános térképen), így a koordináta-javítás azonnal látszik.
const TERKEP = { nyitva: localStorage.getItem('vtt-terkep') === '1', map: null, csoport: null, pontok: new Map(), vonalak: new Map(), jel: '', sig: '', halo: null, betoltes: null, kattintas: false, celPontok: null };
const TERKEP_STILUS = { vonal: { color: '#b9b4a6', weight: 2, opacity: 0.9 }, vonalKi: { color: '#1f6f5c', weight: 4, opacity: 1 }, szakaszKi: { color: '#e0701b', weight: 7, opacity: 1 } };

function leafletBetolt() {
  return TERKEP.betoltes ||= new Promise((ok, hiba) => {
    if (window.L) return ok();
    document.head.append(el('link', { rel: 'stylesheet', href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css' }));
    const sc = el('script', { src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js' });
    sc.onload = ok; sc.onerror = () => { TERKEP.betoltes = null; hiba(new Error('A térkép nem tölthető be (nincs internetkapcsolat?).')); };
    document.head.append(sc);
  });
}
function terkepValt(nyitva) {
  TERKEP.nyitva = nyitva; localStorage.setItem('vtt-terkep', nyitva ? '1' : '0');
  document.body.classList.toggle('terkep-nyitva', nyitva);
  if (!nyitva) return;
  leafletBetolt().then(() => {
    if (!TERKEP.map) {
      TERKEP.map = L.map('terkepDiv', { preferCanvas: true, renderer: L.canvas({ tolerance: 7 }), zoomControl: true }).setView([47.16, 19.5], 7);
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 19, attribution: '© Esri, OpenStreetMap' }).addTo(TERKEP.map);
      TERKEP.map.createPane('allomasPane').style.zIndex = 450;   // az állomások mindig a vonalak fölött
      TERKEP.rendAll = L.canvas({ pane: 'allomasPane', tolerance: 6 });
      TERKEP.csoport = L.layerGroup().addTo(TERKEP.map); TERKEP.halo = L.layerGroup().addTo(TERKEP.map);
    }
    setTimeout(() => { TERKEP.map.invalidateSize(); TERKEP.jel = ''; TERKEP.sig = ''; terkepFrissit(); }, 50);
  }).catch(e => uzen(e.message));
}
function terkepAllomasHely(id) {
  const a = IDX.allomas.get(id);
  return a && a.szelesseg && a.hosszusag && !isNaN(+a.szelesseg) && !isNaN(+a.hosszusag) ? [+a.szelesseg, +a.hosszusag] : null;
}
function terkepEpit() {
  TERKEP.csoport.clearLayers(); TERKEP.pontok.clear(); TERKEP.vonalak.clear();
  for (const s of T.szakaszok) {
    const k = palyaKulcs(s);
    if (TERKEP.vonalak.has(k)) { TERKEP.vonalak.get(k).sz.push(s); continue; }
    const a = terkepAllomasHely(s.honnan_id), b = terkepAllomasHely(s.hova_id);
    if (!a || !b) continue;
    const pl = L.polyline([a, b], TERKEP_STILUS.vonal).addTo(TERKEP.csoport);
    const rek = { pl, sz: [s], a, b };
    pl.on('click', () => terkepSzakaszKatt(k));
    TERKEP.vonalak.set(k, rek);
  }
  for (const a of T.allomasok) {
    const h = terkepAllomasHely(a.allomas_id); if (!h) continue;
    const m = L.circleMarker(h, { radius: 3, color: '#8d8a80', weight: 1, fillColor: '#fff', fillOpacity: 1, pane: 'allomasPane', renderer: TERKEP.rendAll }).addTo(TERKEP.csoport);
    m.bindTooltip(a.nev, { direction: 'top' });
    m.on('click', () => terkepAllomasKatt(a.allomas_id));
    TERKEP.pontok.set(a.allomas_id, m);
  }
}
function aktualisVonal() {
  const [tipus, ...r] = location.hash.slice(1).split('/'), id = decodeURIComponent(r.join('/'));
  return tipus === 'vonal' ? id : tipus === 'szakasz' ? id.split('|')[0] : '';
}
// Állapot egy adott napon (ÉÉÉÉHHNN): zöld = nyitva, piros = zárva, szürke = még nincs / elbontva, lila = nincs nyitási dátum.
const TERKEP_SZIN = { nyitva: '#2e9e5b', zarva: '#d6453d', teher: '#e6b800', turisztikai: '#2f7fd8', nincs: '#c9c5b8', ismeretlen: '#7b61ff' };
function zartE(bezarasok, nap) {
  return idoszakBont(bezarasok).some(x => { const t = datumSzam(x.tol.replace(/\?$/, '')); const ig = x.ig ? datumSzam(x.ig.replace(/\?$/, '')) : null; return t != null && t <= nap && (ig == null || ig > nap); });
}
function szakaszAllapot(s, nap) {
  const ny = datumSzam(efektiv(s, 'nyitas').replace(/\?$/, ''));
  if (ny == null) return 'ismeretlen';
  if (ny > nap) return 'nincs';
  const el = datumSzam((s.elbontas || '').replace(/\?$/, ''));
  if (el != null && el <= nap) return 'nincs';
  if (!zartE(s.bezarasok, nap)) return 'nyitva';
  if (zartE(s.turisztikai, nap)) return 'turisztikai';
  return zartE(s.teher, nap) ? 'teher' : 'zarva';
}
function allomasAllapot(a, nap, korabbiNyitas) {
  const ny = datumSzam((a.allomas_nyitas || '').replace(/\?$/, '')) ?? korabbiNyitas;
  if (ny == null) return 'ismeretlen';
  if (ny > nap) return 'nincs';
  const vk = IDX.allomasVonalai.get(a.allomas_id) || [];
  if (vk.length && vk.every(r => zartE(r.bezaras_intervallum, nap))) return 'zarva'; // minden vonalán zárt
  if (zartE(a.bezarasok, nap) || (a.tipus === 'megszűnt' && !(a.bezarasok || '').trim())) return 'zarva';
  return 'nyitva';
}
function terkepNap() { return (+($('#terkepEv')?.value) || 2026) * 10000 + 1231; }

function terkepFrissit() {
  if (!TERKEP.nyitva || !TERKEP.map || !window.L) return;
  const sig = T.allomasok.map(a => a.szelesseg + ',' + a.hosszusag).join(';');
  if (sig !== TERKEP.sig) { TERKEP.sig = sig; terkepEpit(); TERKEP.jel = ''; }
  const szin = $('#terkepSzin')?.checked, nap = terkepNap();
  $('#terkepEvJel').textContent = nap > 20261230 ? '2026' : String(Math.floor(nap / 10000));
  // alapszínek
  const alapNyitas = new Map();   // állomás → legkorábbi nyitás a szakaszai közül (ha magának nincs)
  if (szin) for (const s of T.szakaszok) {
    const n = datumSzam(efektiv(s, 'nyitas').replace(/\?$/, ''));
    if (n == null) continue;
    for (const id of [s.honnan_id, s.hova_id]) if (!(alapNyitas.get(id) <= n)) alapNyitas.set(id, n);
  }
  for (const rek of TERKEP.vonalak.values()) rek.pl.setStyle(szin ? { color: TERKEP_SZIN[szakaszAllapot(rek.sz[0], nap)], weight: 2.5, opacity: 0.95 } : { ...TERKEP_STILUS.vonal });
  for (const [id, m] of TERKEP.pontok) {
    const c = szin ? TERKEP_SZIN[allomasAllapot(IDX.allomas.get(id), nap, alapNyitas.get(id) ?? null)] : '#8d8a80';
    m.setStyle(szin ? { radius: 4.5, color: '#fff', fillColor: c, fillOpacity: 1, weight: 1.5 } : { radius: 3, color: '#8d8a80', fillColor: '#fff', fillOpacity: 1, weight: 1 });
  }
  TERKEP.halo.clearLayers();
  const [tipus, ...r] = location.hash.slice(1).split('/'), id = decodeURIComponent(r.join('/'));
  const jel = tipus + '/' + id;
  const pontok = [];
  let cim = '', fitPontok = null, kozep = null;
  const vonalSz = vsz => {
    for (const s of T.szakaszok) if (s.vonal_szam === vsz) {
      const rek = TERKEP.vonalak.get(palyaKulcs(s));
      if (rek) { rek.pl.setStyle(szin ? { weight: 4.5 } : TERKEP_STILUS.vonalKi); rek.pl.bringToFront(); pontok.push(rek.a, rek.b); }
    }
    for (const va of IDX.vonalAllomasai.get(vsz) || []) {
      const m = TERKEP.pontok.get(va.allomas_id);
      if (m) { m.setStyle(szin ? { radius: 5.5, weight: 2, color: '#1d2321' } : { radius: 4, color: '#1f6f5c', fillColor: '#fff', weight: 2 }); m.bringToFront(); }
    }
  };
  if ((tipus === 'vonal' && IDX.vonal.has(id)) || (tipus === 'szakasz' && IDX.szakasz.has(id))) {
    const vsz = tipus === 'vonal' ? id : id.split('|')[0];
    cim = IDX.vonal.get(vsz)?.vonal_nev || '';
    vonalSz(vsz);
    fitPontok = [...pontok];
    if (tipus === 'szakasz') {
      const s = IDX.szakasz.get(id), rek = TERKEP.vonalak.get(palyaKulcs(s));
      cim += ' · ' + s.honnan + ' – ' + s.hova;
      if (rek) { L.polyline([rek.a, rek.b], { color: '#e0701b', weight: 12, opacity: 0.5, interactive: false }).addTo(TERKEP.halo); fitPontok = [rek.a, rek.b]; }
    }
  } else if (tipus === 'allomas' && IDX.allomas.has(id)) {
    cim = IDX.allomas.get(id).nev;
    kozep = terkepAllomasHely(id);
    if (kozep) L.circleMarker(kozep, { radius: 12, color: '#e0701b', weight: 4, fill: false, interactive: false }).addTo(TERKEP.halo);
  }
  $('#terkepCim').textContent = cim;
  TERKEP.celPontok = fitPontok && fitPontok.length ? fitPontok : kozep ? [kozep] : null;
  if (jel !== TERKEP.jel) {
    TERKEP.jel = jel;
    // Nem nagyít magától: ha a kijelölt elem kívül esik a látható részen, csak odébb tolja a térképet.
    // A térképre kattintás után egyáltalán nem mozdul.
    if (!TERKEP.kattintas && TERKEP.celPontok) {
      const kozepe = L.latLngBounds(TERKEP.celPontok).getCenter();
      if (!TERKEP.map.getBounds().pad(-0.1).contains(kozepe)) TERKEP.map.panTo(kozepe);
    }
  }
  TERKEP.kattintas = false;
}
function terkepRakozelit() {
  if (!TERKEP.celPontok) return;
  const b = L.latLngBounds(TERKEP.celPontok);
  if (TERKEP.celPontok.length === 1) TERKEP.map.setView(TERKEP.celPontok[0], Math.max(TERKEP.map.getZoom(), 13));
  else TERKEP.map.fitBounds(b, { padding: [30, 30], maxZoom: 13 });
}
function sorraUgrik(fajta, kulcs) {
  const sor = document.querySelector('#reszlet .vt-sor[data-fajta="' + fajta + '"][data-kulcs="' + CSS.escape(kulcs) + '"]');
  if (!sor) return false;
  sor.scrollIntoView({ block: 'center', behavior: 'smooth' });
  sor.classList.add('villan'); setTimeout(() => sor.classList.remove('villan'), 1300);
  return true;
}
function terkepAllomasKatt(id) {
  TERKEP.kattintas = true; setTimeout(() => { TERKEP.kattintas = false; }, 800);
  if (aktualisVonal() && (IDX.vonalAllomasai.get(aktualisVonal()) || []).some(va => va.allomas_id === id) && sorraUgrik('all', id)) return;
  location.hash = '#allomas/' + encodeURIComponent(id);
}
function terkepSzakaszKatt(k) {
  TERKEP.kattintas = true; setTimeout(() => { TERKEP.kattintas = false; }, 800);
  const rek = TERKEP.vonalak.get(k); if (!rek) return;
  const akt = aktualisVonal();
  const s = rek.sz.find(x => x.vonal_szam === akt) || rek.sz[0];
  const kulcs = KULCS.szakaszok(s);
  if (s.vonal_szam === akt && sorraUgrik('szak', kulcs)) return;
  location.hash = '#szakasz/' + encodeURIComponent(kulcs);
}

// ---------- Részletek ----------
function utvonal(megtart) {
  if (megtart instanceof Event) megtart = false;
  indexel();
  const [tipus, ...resz] = location.hash.slice(1).split('/');
  const id = decodeURIComponent(resz.join('/'));
  const r = $('#reszlet'); const g = r.scrollTop; r.replaceChildren();
  if (megtart) r.dataset.megtart = '1'; else delete r.dataset.megtart;
  const vonalmod = (tipus === 'vonal' && IDX.vonal.has(id)) || (tipus === 'szakasz' && IDX.szakasz.has(id));
  document.body.classList.toggle('vonalmod', vonalmod);
  if (!vonalmod) document.body.classList.remove('lista-lat');
  if (vonalmod) r.append(el('button', { class: 'kicsi listagomb', onclick: () => document.body.classList.toggle('lista-lat') }, '☰ Lista'));
  if (tipus === 'vonal' && IDX.vonal.has(id)) vonalNezet(id);
  else if (tipus === 'szakasz' && IDX.szakasz.has(id)) vonalNezet(id.split('|')[0], id);
  else if (tipus === 'allomas' && IDX.allomas.has(id)) allomasNezet(id);
  else r.append(el('div', { class: 'ures' }, el('p', {}, 'Válassz egy tételt a listából.'), el('p', {}, 'Az „Ellenőrizendő” fülön azok a szakaszok és állomások vannak, ahol az adat hiányzik vagy ellentmondásos. Érdemes ott kezdeni.')));
  r.scrollTop = megtart ? g : 0;
  listaRajzol();
  terkepFrissit();
}

// ---------- Vonalnézet: tömör táblázat ----------
// Minden sor egy állomás vagy egy szakasz; az oszlopok egymás alatt ugyanazt a fajta adatot mutatják.
// Oszloponként: [fejléc a szakaszhoz, szakasz mező, fejléc az állomáshoz, [tábla, mező] az állomásnál]
// Választható oszlopok. szak: [fejléc, mező] a szakaszsorhoz; all: [fejléc, tábla, mező] az állomássorhoz.
const OSZLOP_DEF = {
  tipus:     { szak: null, all: ['Típus', 'allomasok', 'tipus'], w: 112 },
  epites:    { szak: ['Építés kezdete', 'epites_kezdete'], all: ['Építés', 'allomasok', 'allomas_epites'], w: 84 },
  nyitas:    { szak: ['Nyitás', 'nyitas'], all: ['Nyitás', 'allomasok', 'allomas_nyitas'], w: 118 },
  vill:      { szak: ['Villamosítás', 'villamositas'], all: null, w: 124 },
  bezaras:   { szak: ['Bezárás', 'bezarasok'], all: ['Bezárás', 'allomasok', 'bezarasok'], w: 130,
    tipp: 'Állomásnál: mikortól szűnt meg. Ha az állomást több vonal is érinti, és csak ezen a vonalon szűnt meg, a dátum ehhez a vonalhoz tartozik (a másik vonalon az állomás működik tovább).' },
  teher:     { szak: ['Teher', 'teher'], all: null, w: 110,
    tipp: 'Időszakok, amikor a (személyforgalom szempontjából bezárt) szakaszon még jártak tehervonatok. A térképen sárga. Az időszak a Bezárás időszakán belül értendő.' },
  turisztikai:{ szak: ['Turisztikai', 'turisztikai'], all: null, w: 110,
    tipp: 'Időszakok, amikor a szakaszon csak turisztikai vagy múzeumi vonatok jártak. A térképen kék. Ha teher és turisztikai is jár, a térkép a turisztikait mutatja.' },
  elbontas:  { szak: ['Elbontás', 'elbontas'], all: null, w: 84 },
  forras:    { szak: ['Forrás', 'forras'], all: ['Forrás', 'allomasok', 'forras'], w: 110 },
  uzemelteto:{ szak: null, all: ['Üzemeltető', 'allomasok', 'uzemelteto'], w: 100 },
  megj:      { szak: ['Megjegyzés', 'megjegyzes'], all: ['Megjegyzés', 'allomasok', 'megjegyzes'], w: 180 },
  altnev:    { szak: null, all: ['Korábbi nevek', 'allomasok', 'alternativ_nevek'], w: 160 },
  koord:     { szak: null, all: ['Szélesség, hosszúság', 'allomasok', 'koord'], w: 150 },
  ellenorizte:{ szak: ['Ellenőrizte', 'ellenorizte'], all: null, w: 100 },
};
const ALAP_OSZLOPOK = ['tipus', 'epites', 'nyitas', 'vill', 'bezaras', 'teher', 'turisztikai', 'elbontas', 'forras'];
const IDOSZAK_CELLAK = new Set(['bezarasok', 'bezaras_intervallum', 'teher', 'turisztikai']);
let OSZL = (() => {
  try { const o = JSON.parse(localStorage.getItem('vtt-oszlopok')); if (o?.lista?.every(k => OSZLOP_DEF[k])) return o; } catch (e) { /* alap */ }
  return { lista: [...ALAP_OSZLOPOK], w: {}, nev: 160 };
})();
function oszlopMent() { localStorage.setItem('vtt-oszlopok', JSON.stringify(OSZL)); }
function oszlopSablon() {
  return '24px 30px ' + OSZL.nev + 'px ' + OSZL.lista.map(k => (OSZL.w[k] || OSZLOP_DEF[k].w) + 'px').join(' ') + ' 56px';
}
const NYOMTAVOK = ['normál (1435)', 'keskeny (1000)', 'keskeny (760)', 'keskeny (600)', 'széles (1520)', 'egyéb'];
const IKON_ALLOMAS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M2 9h20"/><path d="M3 9l2-4h14l2 4"/><path d="M4 9v11h16V9"/><circle cx="12" cy="13" r="2.6"/><path d="M12 11.8v1.4l.9.6"/><path d="M6 20v-3M18 20v-3"/><path d="M1.5 20h21"/></svg>';
const IKON_SIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 2v20M16 2v20"/><path d="M5 5h14M5 10h14M5 15h14M5 20h14"/></svg>';

let HIBAK = [];   // a vonalnézet hibái a jobb oldali sávhoz

// Dátumszínezés a vonalon belül: az azonos dátumú szakaszok azonos árnyalatot kapnak,
// a régebbi sötétebb, a frissebb világosabb. Építés: narancs, nyitás: zöld, villamosítás: kék.
const SZIN_ARNYALAT = { epites_kezdete: 28, nyitas: 135, villamositas: 210 };
let DATUMSZIN = {};
function datumSzinek(szakaszok) {
  DATUMSZIN = {};
  for (const [mezo, hue] of Object.entries(SZIN_ARNYALAT)) {
    const ertekek = [...new Set(szakaszok.map(s => efektiv(s, mezo)).filter(v => datumSzam(v.replace(/\?$/, ''))))]
      .sort((a, b) => datumSzam(a.replace(/\?$/, '')) - datumSzam(b.replace(/\?$/, '')));
    const n = ertekek.length;
    DATUMSZIN[mezo] = new Map(ertekek.map((v, i) => {
      const l = n === 1 ? 78 : 62 + Math.round(29 * i / (n - 1));    // 62% (legrégebbi) … 91% (legfrissebb)
      return [v, 'hsl(' + hue + ' 65% ' + l + '%)'];
    }));
  }
}
function hibaFelvesz(cel, hol, szoveg, gombok = [], tovabbi = []) {
  const h = { cel, hol, szoveg, gombok, mind: [cel, ...tovabbi].filter(Boolean) };
  HIBAK.push(h);
  for (const e of h.mind) {
    e.classList.add('hibas');
    e.addEventListener('mouseenter', () => h.elem?.classList.add('villan'));
    e.addEventListener('mouseleave', () => h.elem?.classList.remove('villan'));
  }
}

// Kis cella-mező: nincs címke, a hibát a jobb oldali sáv kapja.
function cella(tabla, sor, nev, hol, opciok = {}) {
  const ered = EIDX[tabla].get(KULCS[tabla](sor));
  const inp = opciok.lista ? el('select') : el('input', { placeholder: opciok.ph || '' });
  if (opciok.lista) [...new Set(['', sor[nev] || '', ...opciok.lista])].forEach(o => inp.append(el('option', { value: o }, o || '—')));
  inp.value = sor[nev] || '';
  inp.dataset.id = tabla + '|' + KULCS[tabla](sor) + '|' + nev;
  inp.title = (opciok.cim || CIMKE[nev] || nev) + ((ered && (ered[nev] || '') !== (sor[nev] || '')) ? ' · eredeti: ' + (ered[nev] || '(üres)') : '');
  if (ered && (ered[nev] || '') !== (sor[nev] || '')) inp.classList.add('valtozott');
  if (opciok.felulirt) inp.classList.add('felulirt');
  const orokolt = tabla === 'szakaszok' && OROKOLT_MEZOK.has(nev) && !(sor[nev] || '').trim() ? vonalErtek(sor, nev) : '';
  const szin = tabla === 'szakaszok' && DATUMSZIN[nev]?.get(efektiv(sor, nev));
  if (szin) { inp.style.background = szin; inp.classList.add('szinezett'); }
  if (orokolt) { inp.placeholder = orokolt; inp.classList.add('orokolt'); inp.title = (opciok.cim || CIMKE[nev] || nev) + ' · a vonal értékét örökli (' + orokolt + '). Írj be egy dátumot a felülíráshoz.'; }
  const formai = mezoHiba(tabla, nev, inp.value, sor);
  const tartalmi = !formai && adatGond(tabla, nev, inp.value, sor);
  // a végpont-eltérést a szakasz soránál egyszer jelezzük, a mező csak piros
  if (tartalmi && tabla === 'szakaszok' && sor.megjegyzes && opciok.sorHibak) { inp.classList.add('hibas'); opciok.sorHibak.push(inp); }
  else if (formai || tartalmi) hibaFelvesz(inp, hol + ' · ' + (opciok.cim || CIMKE[nev] || nev), formai || tartalmi);
  inp.addEventListener('input', () => inp.classList.toggle('hibas', !!mezoHiba(tabla, nev, inp.value, { ...sor, [nev]: inp.value })));
  inp.addEventListener('change', () => {
    if (!SZERKESZTO) nevBeker();
    (opciok.beallit || beallit)(tabla, sor, nev, inp.value.trim());
    ujrarajzol();
  });
  // felülírás törlése: a szakasz újra a vonal értékét örökli
  if (tabla === 'szakaszok' && OROKOLT_MEZOK.has(nev) && (sor[nev] || '').trim() && vonalErtek(sor, nev)) {
    return valtozatos(tabla, sor, nev, hol, opciok.cim, el('span', { class: 'cellaterv' }, inp, el('button', { class: 'felulirtorles', type: 'button',
      title: 'Felülírás törlése: a szakasz újra a vonal értékét örökli (' + vonalErtek(sor, nev) + ')',
      onclick: () => { if (!SZERKESZTO) nevBeker(); beallit('szakaszok', sor, nev, ''); ujrarajzol(); } }, '↺')));
  }
  return valtozatos(tabla, sor, nev, hol, opciok.cim, inp);
}

// Ha a mezőhöz több dátum tartozik (eredeti és AI által keresett), ▾ gomb kerül mellé; ha az AI által keresett az érvényes, „AI” jellel.
function valtozatos(tabla, sor, nev, hol, cim, mezoElem) {
  const gomb = valtozatGomb(tabla, sor, nev, (cim || CIMKE[nev] || nev) + ' – ' + hol, ujrarajzol);
  return gomb ? el('span', { class: 'valtozatos' }, mezoElem, gomb) : mezoElem;
}
function valtozatGomb(tabla, sor, nev, cim, utana) {
  if (nev === 'tipus' || !valtozatok(tabla, sor, nev).length) return null;
  const ai = aiErtek(tabla, sor, nev), dontes = !ai && aiMastTalalt(tabla, sor, nev), irod = !ai && irodalomErtek(tabla, sor, nev);
  const kesz = sor.ellenorzes_allapot === 'ellenorzott';
  const gomb = el('button', { type: 'button', class: 'valtozatgomb' + (ai ? ' ai' : '') + (irod ? ' irod' : '') + (dontes ? ' dontes' : '') + (kesz ? ' kesz' : ''),
    title: (ai ? (kesz ? 'AI által keresett adat, szakember ellenőrizte' : AI_LEIRAS) + ' (' + (ai.biztossag || 'nincs besorolva') + ').'
      : irod ? 'Az érvényes dátum irodalmi forrásból való (' + (irod.indoklas || 'lásd a választóablakot') + ').'
      : dontes ? 'Az eredeti dátum van érvényben, de az AI webes keresése mást talált.' : 'Több dátum közül választhatsz.') + ' Kattints a választáshoz.' }, ai ? 'AI ▾' : irod ? 'Irod. ▾' : '▾');
  gomb.onclick = e => { e.preventDefault(); valtozatAblak(gomb, tabla, sor, nev, cim, utana); };
  return gomb;
}
const BIZTOSSAG_LEIRAS = { biztos: 'legalább két forrás alátámasztja', 'valószínű': 'egy forrás alapján', 'ellentmondó': 'a források nem egyeznek' };
function valtozatAblak(horgony, tabla, sor, nev, cim, utana) {
  document.querySelector('.idoszakablak')?.remove();
  const most = ervenyesErtek(tabla, sor, nev);
  const lista = valtozatok(tabla, sor, nev);
  const valaszt = ertek => {
    ablak.remove();
    if (!SZERKESZTO) nevBeker();
    beallit(tabla, sor, nev, ertek);
    // az állomás típusa a bezárás dátumával együtt vált (dátum nélkül „megszűnt”, dátummal a valódi típus)
    if (tabla === 'allomasok' && nev === 'bezarasok') {
      const eredet = lista.find(x => azonosDatum(x.ertek, ertek))?.eredet || (ertek ? '' : 'eredeti');
      const tipus = valtozatok(tabla, sor, 'tipus').find(x => x.eredet === eredet);
      if (tipus) beallit(tabla, sor, 'tipus', tipus.ertek);
    }
    utana();
  };
  const tetel = x => el('div', { class: 'valtozat' + (azonosDatum(x.ertek, most) ? ' most' : '') },
    el('button', { type: 'button', class: 'valtozatertek', disabled: x.ertek === most, onclick: () => valaszt(x.ertek) },
      el('b', {}, x.ertek || (IDOSZAK_CELLAK.has(nev) ? 'nem volt bezárva (üres)' : 'nincs (üres)')), el('span', {}, x.ertek === most ? 'ez az érvényes' : azonosDatum(x.ertek, most) ? 'érvényes „?”-lel; legyen biztos' : 'ezt választom')),
    el('div', { class: 'valtozatinfo' },
      el('span', { class: 'eredetjel' + (x.eredet === 'ai_kereses' ? ' ai' : x.eredet === 'irodalom' ? ' irod' : '') }, x.eredet === 'ai_kereses' ? 'AI által keresett' : x.eredet === 'irodalom' ? 'Irodalmi forrás' : 'Eredeti adat'),
      x.biztossag ? el('span', { title: BIZTOSSAG_LEIRAS[x.biztossag] || '' }, x.biztossag + (BIZTOSSAG_LEIRAS[x.biztossag] ? ': ' + BIZTOSSAG_LEIRAS[x.biztossag] : '')) : null),
    x.indoklas ? el('p', {}, x.indoklas) : null,
    x.forrasok.length ? el('p', { class: 'valtozatforras' }, ...x.forrasok.flatMap((f, i) => [i ? ', ' : 'Forrás: ', f.link ? el('a', { href: f.link, target: '_blank', rel: 'noopener' }, f.nev + ' ↗') : el('span', {}, f.nev)])) : null);
  const sajat = el('input', { placeholder: IDOSZAK_CELLAK.has(nev) ? 'pl. 1979.05.27. -' : 'ÉÉÉÉ.HH.NN.', value: lista.some(x => azonosDatum(x.ertek, most)) ? '' : most });
  const hiba = el('div', { class: 'hibauzenet' });
  const sajatKesz = () => {
    const e = sajat.value.trim();
    const h = !e ? 'Írj be egy dátumot.' : mezoHiba(tabla, nev, e, { ...sor, [nev]: e });
    if (h) { hiba.textContent = h; sajat.classList.add('hibas'); return; }
    valaszt(e);
  };
  const ablak = el('div', { class: 'idoszakablak valtozatablak' }, el('div', { class: 'cim' }, cim),
    ...lista.map(tetel),
    el('div', { class: 'sajatsor' }, el('label', {}, 'Saját dátum'), sajat, el('button', { type: 'button', class: 'kicsi fo', onclick: sajatKesz }, 'Beírom')), hiba,
    most && nev !== 'nyitas' && !lista.some(x => !x.ertek) ? el('button', { type: 'button', class: 'link', onclick: () => valaszt('') }, 'Egyik sem: üresen hagyom') : null,
    el('div', { class: 'valtozatlab' }, 'AI által keresett: ' + AI_LEIRAS.replace(/^AI által, /, '') + '.'));
  document.body.append(ablak);
  const t = horgony.getBoundingClientRect();
  ablak.style.top = Math.max(8, Math.min(t.bottom + 4, innerHeight - ablak.offsetHeight - 8)) + 'px';
  ablak.style.left = Math.max(8, Math.min(t.left, innerWidth - ablak.offsetWidth - 8)) + 'px';
  ablak.addEventListener('keydown', e => { if (e.key === 'Escape') ablak.remove(); if (e.key === 'Enter' && e.target === sajat) sajatKesz(); });
}

// Újrarajzolás úgy, hogy a görgetés és a fókusz megmaradjon (pl. Tab után).
function ujrarajzol() {
  setTimeout(() => {
    const r = $('#reszlet'), g = r.scrollTop;
    const akt = document.activeElement?.dataset?.id;
    utvonal(true);
    r.scrollTop = g;
    if (akt) { const e = r.querySelector('[data-id="' + CSS.escape(akt) + '"]'); if (e) { e.focus(); e.select?.(); } }
  }, 0);
}

// A vonal építése / nyitása: csak a vonalat módosítja, a szakaszok üresen ezt öröklik.
function vonalDatumBeallit(tabla, v, mezo, ertek) {
  beallit(tabla, v, mezo, ertek);
}

function vonalNezet(vszam, fokuszKulcs) {
  const r = $('#reszlet');
  const v = IDX.vonal.get(vszam);
  const allomasok = IDX.vonalAllomasai.get(vszam) || [];
  HIBAK = [];
  if (SEL.vszam !== vszam) SEL = { vszam, fajta: '', anchor: '', set: new Set() };

  r.append(el('h2', {}, v.vonal_nev), el('div', { class: 'alcim' }, allomasok.length + ' állomás, ' + Math.max(0, allomasok.length - 1) + ' szakasz'));
  const vh = 'Vonal';
  { // Vonal állapota az állomásaiból (ugyanaz a szabály, mint a térképen); a szakaszokra kézzel írt bezárás erősebb
    const sz = T.szakaszok.filter(x => x.vonal_szam === vszam);
    const kezi = sz.some(x => (x.bezarasok || '').trim() || (x.elbontas || '').trim());
    const sajat = allomasok.filter(x => (IDX.allomasVonalai.get(x.allomas_id) || []).length === 1);
    const vizs = sajat.length ? sajat : allomasok;
    const zart = a => { const al = IDX.allomas.get(a.allomas_id) || {}; return (al.bezarasok || '').trim() || (a.bezaras_intervallum || '').trim() || /^megszűnt/.test(al.tipus || ''); };
    const zdb = vizs.filter(zart).length, arany = vizs.length ? zdb / vizs.length : 0;
    const vegZart = allomasok.length && (zart(allomasok[0]) || zart(allomasok[allomasok.length - 1]));
    let szoveg = '';
    if (kezi) szoveg = 'Állapot: a szakaszokra kézzel megadott bezárás/elbontás dönt (az állomásokból nem következtetünk).';
    else if (zdb && (arany >= 0.8 || (vegZart && arany >= 0.5))) szoveg = 'Állapot: valószínűleg megszűnt (a térképen halvány), mert ' + zdb + ' / ' + vizs.length + ' állomása megszűnt' + (vegZart ? ', köztük a végpont' : '') + '. A szakaszokra írt bezárási dátum felülírja.';
    else if (zdb) szoveg = 'Állapot: részben megszűnt (' + zdb + ' / ' + vizs.length + ' állomás megszűnt); a vonal a térképen nyitottként látszik.';
    if (szoveg) r.append(el('div', { class: 'alcim' }, szoveg));
    if ((v.nyomtav || '').trim() && !/^normál/.test(v.nyomtav) && /^[34]/.test(vszam)) r.append(el('div', { class: 'alcim' }, 'Keskeny nyomtávú kisvasút (becsült: nyomtáv-jelölés + 3xx/4xx vonalszám): a térképen vékony vonal.'));
  }
  r.append(el('div', { class: 'vonalfej' },
    el('label', { class: 'szeles2' }, el('span', {}, 'Vonal neve'), cella('vonalak', v, 'vonal_nev', vh)),
    el('label', {}, el('span', {}, 'Építés kezdete (vonal)'), cella('vonalak', v, 'epites_kezdete', vh, { ph: 'ÉÉÉÉ', cim: 'Építés kezdete (vonal)', beallit: vonalDatumBeallit })),
    el('label', {}, el('span', {}, 'Nyitás (vonal)'), cella('vonalak', v, 'nyitas', vh, { ph: 'ÉÉÉÉ.HH.NN.', cim: 'Nyitás (vonal)', beallit: vonalDatumBeallit })),
    el('label', {}, el('span', {}, 'Nyomtáv'), cella('vonalak', v, 'nyomtav', vh, { lista: NYOMTAVOK, cim: 'Nyomtáv' })),
    el('label', {}, el('span', {}, 'Wikipédia vonalnév'), cella('vonalak', v, 'wikipedia_vonal_nev', vh)),
    el('p', { class: 'sugo2' }, 'Az üres építés- és nyitásdátumú szakaszok a vonal értékét öröklik (halvány, dőlt szám). Ha egy szakasznál más a dátum, írd be ott: ez felülírás, kék szegély jelzi, a ↺ gombbal törölhető. Több sor együtt: kattints a sor számára vagy ikonjára (Ctrl: egyenként, Shift: tartomány), és jobbra közösen szerkesztheted vagy átmásolhatod az adataikat.')));

  datumSzinek(T.szakaszok.filter(s => s.vonal_szam === vszam));
  const tabla = el('div', { class: 'vt', style: '--cols:' + oszlopSablon() });
  tabla.append(fejlecSor(tabla));

  let fokuszEl = null;
  allomasok.forEach((va, i) => {
    if (i > 0) {
      const elozo = allomasok[i - 1];
      const sz = IDX.szakasz.get(vszam + '|' + elozo.allomas_id + '|' + va.allomas_id);
      const sor = szakaszSor(vszam, v, elozo, va, sz, fokuszKulcs);
      if (sz && KULCS.szakaszok(sz) === fokuszKulcs) fokuszEl = sor;
      tabla.append(sor);
    }
    tabla.append(allomasSor(vszam, va, i));
  });
  tabla.append(el('div', { class: 'vt-uj' }, el('button', { class: 'kicsi', onclick: () => allomasBeszur(vszam, allomasok.length) }, '+ állomás a vonal végére')));

  tabla.addEventListener('click', e => sorKattint(e, tabla));
  r.append(el('div', { class: 'vt-keret' }, el('div', { class: 'vt-gorget' }, tabla), el('div', { class: 'oldalsav' }, el('div', { id: 'tomegpanel' }), hibaSav())));
  tomegRajzol();
  if (fokuszEl && !r.dataset.megtart) setTimeout(() => fokuszEl.scrollIntoView({ block: 'center' }), 0);
}

function allomasSor(vszam, va, i) {
  const a = IDX.allomas.get(va.allomas_id) || { nev: va.allomas_nev };
  const hol = a.nev;
  const nevCella = el('span', { class: 'vt-nev' },
    el('button', { class: 'link', title: 'Az állomás összes adata', onclick: () => { location.hash = '#allomas/' + encodeURIComponent(va.allomas_id); } }, a.nev),
    el('small', {}, a.tipus || ''));
  if (!a.szelesseg || !a.hosszusag) hibaFelvesz(nevCella, hol, 'Hiányzik a koordináta, az állomás nem jelenik meg a térképen.', [['Megnyitás', () => { location.hash = '#allomas/' + encodeURIComponent(va.allomas_id); }]]);
  else if (a.koordinata_becsult === 'igen') nevCella.append(el('small', { class: 'becsultjel' }, 'becsült hely'));
  else if (aiHely(a)) nevCella.append(el('small', { class: 'aihely', title: 'A pontos helyet AI kereste nyilvános webes forrásból, szakember még nem ellenőrizte. A link az állomás Forrás mezőjében van.' }, 'AI által keresett hely'));
  const erintok = [...new Set((IDX.allomasVonalai.get(va.allomas_id) || []).map(x => x.vonal_szam))].sort(vonalSzamRendez);
  if (erintok.length > 1) nevCella.append(el('span', { class: 'vonalak' },
    ...erintok.map(x => x === vszam ? el('span', { class: 'vonalszam aktiv', title: 'Ez a vonal' }, x)
      : el('button', { class: 'vonalszam', title: 'Ugrás a(z) ' + x + '. vonalra', onclick: () => { location.hash = '#vonal/' + encodeURIComponent(x); } }, x))));
  const cellak = OSZL.lista.map(k => {
    const o = OSZLOP_DEF[k].all;
    if (!o || !IDX.allomas.has(va.allomas_id)) return el('span');
    const [cim, t, m] = o;
    const s = t === 'allomasok' ? a : va;
    if (m === 'koord') return el('span', { class: 'koordcella' }, cella(t, s, 'szelesseg', hol, { cim: 'Szélesség' }), cella(t, s, 'hosszusag', hol, { cim: 'Hosszúság' }));
    if (m === 'bezarasok') { const h = bezarasHely(a, va); return idoszakCella(h.tabla, h.sor, h.mezo, hol, h.tabla === 'allomasok' ? cim : cim + ' (csak ezen a vonalon)'); }
    if (IDOSZAK_CELLAK.has(m)) return idoszakCella(t, s, m, hol, cim);
    return cella(t, s, m, hol, { cim, lista: m === 'tipus' ? TIPUSOK : null });
  });
  return el('div', { class: 'vt-sor all', 'data-fajta': 'all', 'data-kulcs': va.allomas_id },
    el('span', { class: 'vt-ssz' }, String(i + 1)), el('span', { class: 'vt-ikon', html: IKON_ALLOMAS }), nevCella, ...cellak,
    el('span', { class: 'vt-muv' },
      el('button', { class: 'kicsi', title: 'Új állomás beszúrása ez után', onclick: () => allomasBeszur(vszam, i + 1) }, '+'),
      el('button', { class: 'kicsi', title: 'Állomás levétele erről a vonalról', onclick: () => allomasLevesz(vszam, va) }, '×')));
}

function szakaszSor(vszam, v, a, b, sz, fokuszKulcs) {
  const hol = allomasNev(a.allomas_id) + ' → ' + allomasNev(b.allomas_id);
  if (!sz) {
    const s = el('div', { class: 'vt-sor szak jelolt' }, el('span'), el('span', { class: 'vt-ikon', html: IKON_SIN }),
      el('span', { class: 'vt-nev' }, 'Nincs szakasz-sor'), el('span', { class: 'vt-teljes' },
        el('button', { class: 'kicsi', onclick: () => { szakaszLetrehoz(vszam, a.allomas_id, b.allomas_id); utvonal(true); } }, 'Szakasz létrehozása')));
    hibaFelvesz(s, hol, 'Nincs szakasz-sor a két állomás között.');
    return s;
  }
  const kesz = sz.ellenorzes_allapot === 'ellenorzott';
  const tarsak = palyaTarsai(sz);
  const nevCella = el('span', { class: 'vt-nev' }, el('small', {}, hol));
  if (tarsak.length) {
    const mind = [sz, ...tarsak].sort((x, y) => vonalSzamRendez(x.vonal_szam, y.vonal_szam));
    nevCella.append(el('span', { class: 'vonalak' },
      ...mind.map(x => x === sz ? el('span', { class: 'vonalszam aktiv', title: 'Ez a vonal' + (x.kulon_adat === 'igen' ? ' (külön adat)' : '') }, x.vonal_szam)
        : el('button', { class: 'vonalszam' + (x.kulon_adat === 'igen' ? ' kulon' : ''), title: 'Ugrás a(z) ' + x.vonal_szam + '. vonalra' + (x.kulon_adat === 'igen' ? ' (külön adat)' : ''), onclick: () => { location.hash = '#szakasz/' + encodeURIComponent(KULCS.szakaszok(x)); } }, x.vonal_szam)),
      sz.kulon_adat === 'igen'
        ? el('button', { class: 'link kicsilink', title: 'Újra a közös adatot követi', onclick: () => visszacsatol(sz) }, 'visszacsatol')
        : el('button', { class: 'link kicsilink', title: 'Csak akkor, ha ezen a vonalon tényleg más az adat', onclick: async () => {
            if (!await megerosit('Biztosan leválasztod?', 'A(z) ' + hol + ' szakasz adatai ennél a vonalnál (' + sz.vonal_szam + '.) külön élnek tovább: az itteni módosítás nem íródik át a többi vonalra, és a többiek módosítása sem ide. Visszacsatolni később lehet, és a Visszavonás gomb is visszahozza.', 'Leválasztom')) return;
            if (!SZERKESZTO) nevBeker(); beallit('szakaszok', sz, 'kulon_adat', 'igen'); utvonal(true); } }, 'leválaszt')));
  }
  const sorHibak = [];
  const cellak = OSZL.lista.map(k => {
    const o = OSZLOP_DEF[k].szak;
    if (!o) return el('span');
    const [cim, m] = o;
    if (IDOSZAK_CELLAK.has(m)) return idoszakCella('szakaszok', sz, m, hol, cim);
    const felulirt = (m === 'epites_kezdete' || m === 'nyitas') && v[m] && sz[m] && sz[m] !== v[m];
    return cella('szakaszok', sz, m, hol, { cim, felulirt, sorHibak, ph: m === 'villamositas' ? 'ÉÉÉÉ / nem' : m === 'forras' ? 'könyv, oldal, link' : '' });
  });
  const jelolt = szakaszJelolt(sz);
  const sor = el('div', { 'data-fajta': 'szak', 'data-kulcs': KULCS.szakaszok(sz), class: 'vt-sor szak' + (jelolt ? ' jelolt' : '') + (kesz ? ' kesz' : '') + (KULCS.szakaszok(sz) === fokuszKulcs ? ' fokusz' : '') },
    el('span'), el('span', { class: 'vt-ikon', html: IKON_SIN }), nevCella, ...cellak,
    el('span', { class: 'vt-muv' }, el('button', { class: 'kicsi pipa' + (kesz ? ' kesz' : ''), title: kesz ? 'Ellenőrizve' + (sz.ellenorizte ? ' (' + sz.ellenorizte + ')' : '') + '. Kattints a visszavonáshoz.' : 'Ellenőriztem, rendben (forrás kell)', onclick: () => jovahagy(sz, sor) }, '✓')));
  // hibák a jobb oldali sávba
  if (jelolt && sz.megjegyzes && !kozosElteres(sz).length)
    hibaFelvesz(sor, hol, (sz.megjegyzes.replace(/\.*$/, '.') + ' Végpontok nyitása: ' + allomasDatum(a.allomas_id) + ' / ' + allomasDatum(b.allomas_id) + '.').replace(/\.\.+/g, '.'), [['Ellenőriztem, rendben', () => jovahagy(sz, sor)]], sorHibak);
  const elteres = kozosElteres(sz);
  if (elteres.length) {
    const tarsai = kozosTarsai(sz);
    hibaFelvesz(sor, hol, 'Közös pálya, eltérő adat: ' + elteres.map(f => (CIMKE[f] || f) + ' ' + [sz, ...tarsai].map(x => x.vonal_szam + '.: ' + (x[f] || '–')).join(', ')).join('; ') + '.',
      [['Ennek a vonalnak az adatai legyenek a közösek', () => { if (!SZERKESZTO) nevBeker(); kozosreMasol(sz); valtozott(); utvonal(true); }]]);
  }
  return sor;
}

function jovahagy(sz, sor) {
  if (sz.ellenorzes_allapot === 'ellenorzott') { beallit('szakaszok', sz, 'ellenorzes_allapot', 'ellenorzendo'); beallit('szakaszok', sz, 'ellenorizte', ''); utvonal(true); return; }
  if (!(sz.forras || '').trim()) { uzen('Előbb add meg a forrást (link vagy irodalom).'); sor.querySelector('[data-id$="|forras"]')?.focus(); return; }
  if (!efektiv(sz, 'nyitas')) { uzen('Előbb add meg a nyitás dátumát (a szakasznál vagy a vonalnál).'); return; }
  if (!SZERKESZTO) nevBeker();
  beallit('szakaszok', sz, 'ellenorzes_allapot', 'ellenorzott'); beallit('szakaszok', sz, 'ellenorizte', SZERKESZTO);
  utvonal(true);
}

async function visszacsatol(sz) {
  if (!SZERKESZTO) nevBeker();
  const minta = palyaTarsai(sz).find(x => x.kulon_adat !== 'igen');
  const atvesz = minta && await megerosit('Melyik adat legyen a közös?', 'A szakasz újra a többi vonallal közös adatot követ. Átveszed a(z) ' + minta.vonal_szam + '. vonal adatait, vagy ennek a vonalnak az adatai legyenek a közösek?', 'Átveszem a ' + minta.vonal_szam + '. vonalét', 'Ennek a vonalnak az adata legyen');
  beallit('szakaszok', sz, 'kulon_adat', '');
  if (atvesz) {
    for (const f of KOZOS_MEZOK) if ((sz[f] || '') !== (minta[f] || '')) { naploz('szakaszok', KULCS.szakaszok(sz), f, sz[f] || '', minta[f] || ''); sz[f] = minta[f] || ''; }
  } else kozosreMasol(sz);
  valtozott(); utvonal(true);
}

// ---------- Fejléc: szélesség húzással, sorrend húzással, oszlop hozzáadása / elrejtése ----------
function fejlecSor(tabla) {
  const fej = el('div', { class: 'vt-fej' });
  const atmeretezo = (kulcs) => {
    const fog = el('span', { class: 'meretezo', title: 'Húzd a szélesség állításához' });
    fog.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      const kezd = e.clientX, alap = kulcs ? (OSZL.w[kulcs] || OSZLOP_DEF[kulcs].w) : OSZL.nev;
      fog.setPointerCapture(e.pointerId);
      const mozog = ev => {
        const w = Math.max(50, Math.round(alap + ev.clientX - kezd));
        if (kulcs) OSZL.w[kulcs] = w; else OSZL.nev = w;
        tabla.style.setProperty('--cols', oszlopSablon());
      };
      const vege = () => { fog.removeEventListener('pointermove', mozog); oszlopMent(); };
      fog.addEventListener('pointermove', mozog);
      fog.addEventListener('pointerup', vege, { once: true });
    });
    fog.addEventListener('dblclick', () => { if (kulcs) delete OSZL.w[kulcs]; else OSZL.nev = 160; oszlopMent(); tabla.style.setProperty('--cols', oszlopSablon()); });
    return fog;
  };
  const ketsor = (fent, lent) => el('span', { class: 'fejcim' },
    el('span', { class: 'fejszak' }, fent || '\u00a0'), el('span', { class: 'fejall' }, lent || '\u00a0'));
  fej.append(el('span', { class: 'vt-ssz' }, '#'),
    el('span', { class: 'fejikonok' }, el('span', { class: 'vt-ikon kicsi', html: IKON_SIN }), el('span', { class: 'vt-ikon kicsi all', html: IKON_ALLOMAS })),
    el('span', { class: 'fejcella' }, ketsor('Szakasz', 'Állomás'), atmeretezo(null)));
  OSZL.lista.forEach((k, i) => {
    const d = OSZLOP_DEF[k];
    const c = el('span', { class: 'fejcella huzhato', draggable: 'true', title: (d.tipp ? d.tipp + ' · ' : '') + 'Húzd át az oszlop áthelyezéséhez' },
      ketsor(d.szak?.[0], d.all?.[0]),
      el('button', { class: 'rejt', title: 'Oszlop elrejtése', onclick: e => { e.stopPropagation(); OSZL.lista.splice(i, 1); oszlopMent(); utvonal(true); } }, '×'),
      atmeretezo(k));
    c.addEventListener('dragstart', e => { e.dataTransfer.setData('text/oszlop', k); e.dataTransfer.effectAllowed = 'move'; c.classList.add('huzas'); });
    c.addEventListener('dragend', () => c.classList.remove('huzas'));
    c.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/oszlop')) { e.preventDefault(); c.classList.add('cel'); } });
    c.addEventListener('dragleave', () => c.classList.remove('cel'));
    c.addEventListener('drop', e => {
      e.preventDefault(); c.classList.remove('cel');
      const honnan = e.dataTransfer.getData('text/oszlop');
      if (!honnan || honnan === k) return;
      OSZL.lista.splice(OSZL.lista.indexOf(honnan), 1);
      OSZL.lista.splice(OSZL.lista.indexOf(k), 0, honnan);
      oszlopMent(); utvonal(true);
    });
    fej.append(c);
  });
  // „+” menü: a rejtett oszlopok hozzáadása, alaphelyzet
  const rejtett = Object.keys(OSZLOP_DEF).filter(k => !OSZL.lista.includes(k));
  const menu = el('div', { class: 'oszlopmenu', hidden: true },
    ...rejtett.map(k => el('button', { onclick: () => { OSZL.lista.push(k); oszlopMent(); utvonal(true); } },
      [OSZLOP_DEF[k].szak?.[0], OSZLOP_DEF[k].all?.[0]].filter((x, j, t) => x && t.indexOf(x) === j).join(' / '))),
    rejtett.length ? null : el('span', { class: 'al' }, 'Minden oszlop látszik.'),
    el('hr'),
    el('button', { onclick: () => { OSZL = { lista: [...ALAP_OSZLOPOK], w: {}, nev: 160 }; oszlopMent(); utvonal(true); } }, 'Alap oszlopok visszaállítása'));
  fej.append(el('span', { class: 'fejplusz' },
    el('button', { class: 'kicsi', title: 'Oszlop hozzáadása', onclick: e => { e.stopPropagation(); menu.hidden = !menu.hidden; } }, '+'), menu));
  document.addEventListener('click', e => { if (!menu.contains(e.target)) menu.hidden = true; });
  return fej;
}

// ---------- Időszak-mező: „tól – ig”, több időszak ----------
function idoszakBont(ertek) {
  return (ertek || '').split('|').map(x => x.trim()).filter(Boolean).map(x => {
    const m = /^(.*?)\s+-\s*(.*)$/.exec(x) || /^(.*?)-(.*)$/.exec(x);
    return m ? { tol: m[1].trim(), ig: m[2].trim() } : { tol: x, ig: '' };
  });
}
function idoszakIr(lista) {
  return lista.filter(x => x.tol || x.ig).map(x => x.tol + ' - ' + (x.ig || '')).join(' | ').replace(/ - $/, ' -').replace(/ - \|/g, ' - |');
}
function idoszakCella(tabla, sor, nev, hol, cim) {
  const ered = EIDX[tabla].get(KULCS[tabla](sor));
  const lista = idoszakBont(sor[nev]);
  const gomb = el('button', { class: 'idoszak', type: 'button', 'data-id': tabla + '|' + KULCS[tabla](sor) + '|' + nev, title: cim + ' · kattints a szerkesztéshez' },
    ...lista.map(x => el('span', { class: 'chip' }, (x.tol || '?') + ' – ' + (x.ig || 'máig'))),
    lista.length ? null : el('span', { class: 'ures-chip' }, '+'));
  if (ered && (ered[nev] || '') !== (sor[nev] || '')) gomb.classList.add('valtozott');
  const h = tabla !== 'vonal_allomasok' && mezoHiba(tabla, nev, sor[nev], sor);
  if (h) hibaFelvesz(gomb, hol + ' · ' + cim, h);
  gomb.onclick = () => idoszakAblak(gomb, cim + ' – ' + hol, lista, uj => {
    if (!SZERKESZTO) nevBeker();
    beallit(tabla, sor, nev, idoszakIr(uj)); utvonal(true);
  });
  return valtozatos(tabla, sor, nev, hol, cim, gomb);
}
function idoszakAblak(horgony, cim, lista, kesz) {
  document.querySelector('.idoszakablak')?.remove();
  const sorok = lista.length ? lista.map(x => ({ ...x })) : [{ tol: '', ig: '' }];
  const ablak = el('div', { class: 'idoszakablak' });
  const rajzol = () => {
    ablak.replaceChildren(el('div', { class: 'cim' }, cim),
      ...sorok.map((x, i) => {
        const tol = el('input', { value: x.tol, placeholder: 'tól (ÉÉÉÉ.HH.NN.)' });
        const ig = el('input', { value: x.ig, placeholder: 'ig (üres = máig)' });
        const jelol = () => { tol.classList.toggle('hibas', !!(tol.value && datumHiba(tol.value.trim()))); ig.classList.toggle('hibas', !!(ig.value && datumHiba(ig.value.trim()))); };
        tol.oninput = () => { x.tol = tol.value.trim(); jelol(); };
        ig.oninput = () => { x.ig = ig.value.trim(); jelol(); };
        jelol();
        return el('div', { class: 'idoszaksor' }, tol, el('span', {}, '–'), ig,
          el('button', { class: 'kicsi', title: 'Időszak törlése', onclick: () => { sorok.splice(i, 1); rajzol(); } }, '×'));
      }),
      el('button', { class: 'kicsi', onclick: () => { sorok.push({ tol: '', ig: '' }); rajzol(); ablak.querySelector('.idoszaksor:last-of-type input')?.focus(); } }, '+ újabb időszak'),
      el('div', { class: 'sor', style: 'justify-content:flex-end;margin-top:6px' },
        el('button', { class: 'kicsi', onclick: () => ablak.remove() }, 'Mégse'),
        el('button', { class: 'kicsi fo', onclick: () => {
          if (sorok.some(x => (x.tol && datumHiba(x.tol)) || (x.ig && datumHiba(x.ig)))) { uzen('Javítsd a pirossal jelölt dátumot.'); return; }
          if (sorok.some(x => !x.tol && x.ig)) { uzen('Minden időszaknak legyen kezdete.'); return; }
          ablak.remove(); kesz(sorok);
        } }, 'Kész')));
  };
  rajzol();
  document.body.append(ablak);
  const t = horgony.getBoundingClientRect();
  ablak.style.top = Math.min(t.bottom + 4, innerHeight - ablak.offsetHeight - 8) + 'px';
  ablak.style.left = Math.min(t.left, innerWidth - ablak.offsetWidth - 8) + 'px';
  ablak.querySelector('input')?.focus();
  ablak.addEventListener('keydown', e => { if (e.key === 'Escape') ablak.remove(); if (e.key === 'Enter') ablak.querySelector('.fo').click(); });
}

// ---------- Tömeges szerkesztés: több sor kijelölése, közös szerkesztés, másolás/beillesztés ----------
// Kijelölni a sor számára, ikonjára vagy üres részére kattintva lehet (Ctrl: egyenként, Shift: tartomány).
// Egyszerre csak egyfajta sor (szakasz vagy állomás) lehet kijelölve.
let SEL = { vszam: '', fajta: '', anchor: '', set: new Set() };
let CLIP = null;   // másolt tulajdonságok: { fajta, honnan, ertekek: [{ f, ertek }] }
const TOMEG_KIZART = new Set(['koord', 'altnev', 'ellenorizte']);   // ezek soronként egyediek

function tomegMezok(fajta) {
  const ki = [];
  for (const [k, d] of Object.entries(OSZLOP_DEF)) {
    if (TOMEG_KIZART.has(k)) continue;
    if (fajta === 'szak' && d.szak) ki.push({ k, cim: d.szak[0], tabla: 'szakaszok', mezo: d.szak[1] });
    if (fajta === 'all' && d.all) ki.push({ k, cim: d.all[0], tabla: d.all[1], mezo: d.all[2], lista: d.all[2] === 'tipus' ? TIPUSOK : null });
  }
  return ki;
}
// A kijelölt sorok DOM-sorrendben: [{ kulcs, sz } vagy { kulcs, a, va }]
function kijeloltSorok() {
  const lista = [];
  for (const e of document.querySelectorAll('#reszlet .vt-sor[data-kulcs]')) {
    if (e.dataset.fajta !== SEL.fajta || !SEL.set.has(e.dataset.kulcs)) continue;
    if (SEL.fajta === 'szak') { const sz = IDX.szakasz.get(e.dataset.kulcs); if (sz) lista.push({ kulcs: e.dataset.kulcs, sz }); }
    else {
      const va = (IDX.vonalAllomasai.get(SEL.vszam) || []).find(x => x.allomas_id === e.dataset.kulcs), a = IDX.allomas.get(e.dataset.kulcs);
      if (va && a) lista.push({ kulcs: e.dataset.kulcs, a, va });
    }
  }
  return lista;
}
// Hol van az állomás bezárása? Ha az állomásnak van saját bezárása, vagy csak egy vonalon szerepel: az állomásnál.
// Ha több vonalon szerepel és csak ezen a vonalon szűnt meg: a vonal–állomás sornál (a többi vonalon működik tovább).
function bezarasHely(a, va) {
  const tobbVonal = new Set((IDX.allomasVonalai.get(a.allomas_id) || []).map(x => x.vonal_szam)).size > 1;
  // ha az állomás saját bezárására van választható változat, az maradjon elérhető akkor is, ha épp üres
  const sajatValtozat = valtozatok('allomasok', a, 'bezarasok').length && !va.bezaras_intervallum;
  return (a.bezarasok || !tobbVonal || sajatValtozat) ? { tabla: 'allomasok', sor: a, mezo: 'bezarasok' } : { tabla: 'vonal_allomasok', sor: va, mezo: 'bezaras_intervallum' };
}
function tomegHely(s, f) {
  if (f.k === 'bezaras' && s.a) return bezarasHely(s.a, s.va);
  return { tabla: f.tabla, sor: s.sz || (f.tabla === 'allomasok' ? s.a : s.va), mezo: f.mezo };
}
function tomegCel(s, f) { return tomegHely(s, f).sor; }
function tomegErtek(s, f) { const h = tomegHely(s, f); return h.sor[h.mezo] || ''; }
function tomegSorNev(s) { return s.sz ? s.sz.honnan + ' – ' + s.sz.hova : s.a.nev; }

function sorKattint(e, tabla) {
  const sor = e.target.closest('.vt-sor[data-kulcs]');
  if (!sor || e.target.closest('input,select,button,textarea,a')) return;
  const fajta = sor.dataset.fajta, kulcs = sor.dataset.kulcs;
  const sorok = [...tabla.querySelectorAll('.vt-sor[data-kulcs]')].filter(x => x.dataset.fajta === fajta).map(x => x.dataset.kulcs);
  const ctrl = e.ctrlKey || e.metaKey;
  if (SEL.fajta !== fajta) SEL.set.clear();
  SEL.fajta = fajta;
  if (e.shiftKey && sorok.includes(SEL.anchor)) {
    const i = sorok.indexOf(SEL.anchor), j = sorok.indexOf(kulcs);
    if (!ctrl) SEL.set.clear();
    sorok.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(k => SEL.set.add(k));
  } else if (ctrl) {
    SEL.set.has(kulcs) ? SEL.set.delete(kulcs) : SEL.set.add(kulcs); SEL.anchor = kulcs;
  } else {
    const csakEz = SEL.set.size === 1 && SEL.set.has(kulcs);
    SEL.set.clear(); if (!csakEz) SEL.set.add(kulcs); SEL.anchor = kulcs;
  }
  tomegRajzol();
}

function tomegAlkalmaz(f, sorok, ertekek) {
  if (!SZERKESZTO) nevBeker();
  let db = 0;
  sorok.forEach((s, i) => { const h = tomegHely(s, f); if ((h.sor[h.mezo] || '') !== ertekek[i]) { beallit(h.tabla, h.sor, h.mezo, ertekek[i]); db++; } });
  return db;
}

function tomegMasol() {
  const sorok = kijeloltSorok();
  if (sorok.length !== 1) { uzen('Másoláshoz pontosan egy sort jelölj ki.'); return; }
  CLIP = { fajta: SEL.fajta, honnan: tomegSorNev(sorok[0]), ertekek: tomegMezok(SEL.fajta).map(f => ({ f, ertek: tomegErtek(sorok[0], f) })) };
  uzen('Másolva: ' + CLIP.honnan + '. Jelölj ki más sorokat, és illeszd be (Ctrl+V).');
  tomegRajzol();
}

function beillesztAblak() {
  const sorok = kijeloltSorok();
  if (!CLIP) { uzen('Előbb másolj egy sort.'); return; }
  if (CLIP.fajta !== SEL.fajta) { uzen('Szakaszról szakaszra és állomásról állomásra lehet másolni.'); return; }
  if (!sorok.length) { uzen('Előbb jelöld ki, melyik sorokra illesszem.'); return; }
  const pipak = CLIP.ertekek.map(({ f, ertek }) => ({ f, ertek, be: el('input', { type: 'checkbox', checked: !!ertek }) }));
  const d = el('dialog', { class: 'beillesztes' },
    el('h3', {}, 'Tulajdonságok beillesztése'),
    el('p', {}, 'Forrás: ', el('b', {}, CLIP.honnan), '. Cél: ', el('b', {}, sorok.length + (SEL.fajta === 'szak' ? ' szakasz' : ' állomás')), '. Pipáld be, mi menjen át (az üres érték törli a célban lévőt):'),
    el('div', { class: 'pipalista' }, ...pipak.map(p => el('label', {}, p.be, el('span', { class: 'pc' }, p.f.cim), el('span', { class: 'pe' }, p.ertek || '(üres)')))),
    el('div', { class: 'sor', style: 'justify-content:flex-end;margin-top:14px' },
      el('button', { class: 'kicsi', onclick: () => pipak.forEach(p => p.be.checked = !!p.ertek) }, 'Csak a kitöltöttek'),
      el('button', { class: 'kicsi', onclick: () => d.close() }, 'Mégse'),
      el('button', { class: 'fo', onclick: () => {
        const valasztott = pipak.filter(p => p.be.checked);
        for (const p of valasztott) { const h = mezoHiba(p.f.tabla, p.f.mezo, p.ertek, null); if (h) { uzen(p.f.cim + ': ' + h); return; } }
        let db = 0; for (const p of valasztott) db += tomegAlkalmaz(p.f, sorok, sorok.map(() => p.ertek));
        d.close(); uzen(db ? db + ' érték módosítva ' + sorok.length + ' soron.' : 'Nem változott semmi.'); ujrarajzol();
      } }, 'Beillesztés')));
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
}

function tomegRajzol() {
  const hely = $('#tomegpanel'); if (!hely) return;
  hely.replaceChildren();
  document.querySelectorAll('#reszlet .vt-sor[data-kulcs]').forEach(e => e.classList.toggle('kijel', e.dataset.fajta === SEL.fajta && SEL.set.has(e.dataset.kulcs)));
  const sorok = kijeloltSorok();
  hely.className = sorok.length ? 'tomegpanel' : 'tomegpanel ures';
  if (!sorok.length) {
    hely.append('Több sor együtt szerkesztése: kattints egy sor számára vagy ikonjára (Ctrl: egyenként, Shift: tartomány).' + (CLIP ? ' Másolva: ' + CLIP.honnan + '.' : ''));
    return;
  }
  const szak = SEL.fajta === 'szak';
  hely.append(el('h4', {}, sorok.length + (szak ? ' szakasz' : ' állomás') + ' kijelölve ',
    el('button', { class: 'link', onclick: () => { SEL.set.clear(); tomegRajzol(); } }, 'megszüntet')));
  hely.append(el('div', { class: 'sor tomegmuv' },
    el('button', { class: 'kicsi', disabled: sorok.length !== 1, title: 'A sor tulajdonságainak másolása (Ctrl+C)', onclick: tomegMasol }, 'Másolás'),
    el('button', { class: 'kicsi', disabled: !CLIP || CLIP.fajta !== SEL.fajta, title: CLIP ? 'Beillesztés innen: ' + CLIP.honnan + ' (Ctrl+V)' : 'Előbb másolj egy sort', onclick: beillesztAblak }, 'Beillesztés…')));
  if (CLIP && CLIP.fajta === SEL.fajta) hely.append(el('div', { class: 'tomegforras' }, 'Másolva: ' + CLIP.honnan));
  for (const f of tomegMezok(SEL.fajta)) {
    const ertekek = sorok.map(s => tomegErtek(s, f));
    const vegyes = ertekek.some(x => x !== ertekek[0]);
    if (IDOSZAK_CELLAK.has(f.mezo)) {
      // időszak-mező: ugyanaz a „tól – ig” ablak, mint egy soronál; a beállított időszak minden kijelölt sorra kerül
      const lista = vegyes ? [] : idoszakBont(ertekek[0]);
      const gomb = el('button', { class: 'idoszak' + (vegyes ? ' vegyes' : ''), type: 'button', 'data-id': 'tomeg|' + f.k,
        title: vegyes ? 'A kijelölt sorokon most különböző időszakok vannak. Ha itt megadsz egyet, mindegyikre ez kerül.' : 'Kattints az időszakok szerkesztéséhez' },
        vegyes ? el('span', { class: 'chip' }, 'vegyes') : null,
        ...(vegyes ? [] : lista.map(x => el('span', { class: 'chip' }, (x.tol || '?') + ' – ' + (x.ig || 'máig')))),
        !vegyes && !lista.length ? el('span', { class: 'ures-chip' }, '+') : null);
      gomb.onclick = () => idoszakAblak(gomb, f.cim + ' – ' + sorok.length + (SEL.fajta === 'szak' ? ' szakasz' : ' állomás'), lista, uj => {
        const db = tomegAlkalmaz(f, sorok, sorok.map(() => idoszakIr(uj)));
        uzen(db + ' sor módosítva.'); ujrarajzol();
      });
      hely.append(el('div', { class: 'tomegmezo' }, el('label', {}, f.cim, vegyes ? el('i', {}, ' · vegyes') : null),
        el('div', { class: 'sor', style: 'gap:4px;flex-wrap:nowrap' }, gomb,
          ertekek.some(x => x) ? el('button', { class: 'kicsi', title: 'Kiürítés minden kijelölt soron', onclick: () => { uzen(tomegAlkalmaz(f, sorok, sorok.map(() => '')) + ' sor kiürítve.'); ujrarajzol(); } }, '×') : null)));
      continue;
    }
    const inp = f.lista ? el('select') : el('input', { placeholder: vegyes ? 'vegyes' : (f.mezo === 'epites_kezdete' || f.mezo === 'nyitas') && sorok[0].sz ? vonalErtek(sorok[0].sz, f.mezo) : '' });
    if (f.lista) { [...new Set(['', ...f.lista, ...ertekek])].forEach(o => inp.append(el('option', { value: o }, o || '—'))); if (vegyes) inp.append(el('option', { value: '\u0000', disabled: true }, '— vegyes —')); }
    inp.value = vegyes ? (f.lista ? '\u0000' : '') : ertekek[0];
    inp.dataset.id = 'tomeg|' + f.k;
    if (vegyes) inp.classList.add('vegyes');
    inp.addEventListener('change', () => {
      const ert = inp.value.trim(), h = mezoHiba(f.tabla, f.mezo, ert, null);
      if (h) { uzen(f.cim + ': ' + h); tomegRajzol(); return; }
      const db = tomegAlkalmaz(f, sorok, sorok.map(() => ert));
      uzen(db + ' sor módosítva.'); ujrarajzol();
    });
    hely.append(el('div', { class: 'tomegmezo' }, el('label', {}, f.cim, vegyes ? el('i', {}, ' · vegyes') : null),
      el('div', { class: 'sor', style: 'gap:4px;flex-wrap:nowrap' }, inp,
        ertekek.some(x => x) ? el('button', { class: 'kicsi', title: 'Kiürítés minden kijelölt soron', onclick: () => { uzen(tomegAlkalmaz(f, sorok, sorok.map(() => '')) + ' sor kiürítve.'); ujrarajzol(); } }, '×') : null)));
  }
}

// Ctrl+C / Ctrl+V cellák és sorok között
document.addEventListener('copy', e => {
  const t = e.target;
  if (!t.dataset?.id || !/^(INPUT|SELECT)$/.test(t.tagName) || (t.tagName === 'INPUT' && t.selectionStart !== t.selectionEnd)) return;
  e.clipboardData.setData('text/plain', t.value); e.preventDefault(); uzen('Cella másolva.');
});
document.addEventListener('paste', e => {
  const t = e.target, sor = t.closest?.('.vt-sor[data-kulcs]');
  if (t.tagName !== 'INPUT' || !t.dataset.id || t.readOnly || !sor || sor.dataset.fajta !== SEL.fajta || !SEL.set.has(sor.dataset.kulcs) || SEL.set.size < 2) return;
  const [tabla, ...r] = t.dataset.id.split('|'), mezo = r[r.length - 1];
  const f = tomegMezok(SEL.fajta).find(x => x.tabla === tabla && x.mezo === mezo);
  if (!f) return;
  e.preventDefault();
  const sorok = kijeloltSorok();
  const sz = (e.clipboardData.getData('text') || '').replace(/\r/g, '').replace(/\n$/, '').split('\n').map(x => x.trim());
  const ertekek = sz.length === sorok.length ? sz : sorok.map(() => sz[0]);   // egy oszlop sorai sorban, vagy egy érték mindenhova
  for (const ert of ertekek) { const h = mezoHiba(f.tabla, f.mezo, ert, null); if (h) { uzen(f.cim + ': ' + h); return; } }
  uzen(tomegAlkalmaz(f, sorok, ertekek) + ' sor módosítva (beillesztés a kijelölt sorokba).'); ujrarajzol();
});
document.addEventListener('keydown', e => {
  if (!SEL.set.size || !$('#tomegpanel') || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === 'Escape') { SEL.set.clear(); tomegRajzol(); }
  else if (ctrl && k === 'c' && !String(getSelection())) { e.preventDefault(); tomegMasol(); }
  else if (ctrl && k === 'v' && CLIP) { e.preventDefault(); beillesztAblak(); }
});

function hibaSav() {
  const sav = el('aside', { class: 'hibasav' });
  sav.append(el('h4', {}, HIBAK.length ? 'Teendők ezen a vonalon (' + HIBAK.length + ')' : 'Nincs teendő ezen a vonalon ✓'));
  const lista = el('div', { class: 'hibalista' });
  for (const h of HIBAK) {
    h.elem = el('div', { class: 'hiba',
      onmouseenter: () => h.mind.forEach(e => e.classList.add('villan')), onmouseleave: () => h.mind.forEach(e => e.classList.remove('villan')),
      onclick: e => { if (e.target.tagName === 'BUTTON') return; h.cel?.scrollIntoView({ block: 'center', behavior: 'smooth' }); (h.cel?.matches('input,select') ? h.cel : h.cel?.querySelector('input'))?.focus({ preventScroll: true }); } },
      el('div', { class: 'hol' }, h.hol), el('div', {}, h.szoveg),
      h.gombok.length ? el('div', { class: 'sor' }, ...h.gombok.map(([c, f]) => el('button', { class: 'kicsi', onclick: f }, c))) : null);
    lista.append(h.elem);
  }
  sav.append(lista);
  return sav;
}
function allomasDatum(id) { return IDX.allomas.get(id)?.allomas_nyitas || '?'; }

// ---------- Szerkezeti módosítások ----------
function vonalSzakaszaiUjraszamoz(vszam) {
  const lista = IDX.vonalAllomasai.get(vszam) || [];
  const sorrend = new Map();
  lista.forEach((va, i) => { va.sorrend = String(i + 1); if (i) sorrend.set(lista[i - 1].allomas_id + '|' + va.allomas_id, i); });
  for (const s of T.szakaszok) if (s.vonal_szam === vszam && sorrend.has(s.honnan_id + '|' + s.hova_id)) s.sorrend = String(sorrend.get(s.honnan_id + '|' + s.hova_id));
}
function szakaszLetrehoz(vszam, honnan, hova, minta = {}) {
  const s = {};
  E.szakaszok.oszlopok.forEach(o => s[o] = '');
  Object.assign(s, minta, { vonal_szam: vszam, honnan_id: honnan, hova_id: hova, honnan: allomasNev(honnan), hova: allomasNev(hova), ellenorzes_allapot: 'ellenorzendo', ellenorizte: '', modositva: new Date().toISOString().slice(0, 10).replace(/-/g, '.') + '.' });
  T.szakaszok.push(s);
  NAPLO.push({ t: Date.now(), ki: SZERKESZTO, tabla: 'szakaszok', kulcs: KULCS.szakaszok(s), mezo: '(új sor)', regi: '', uj: '' });
  indexel(); vonalSzakaszaiUjraszamoz(vszam); valtozott();
  return s;
}

function allomasBeszur(vszam, hely) {
  if (!SZERKESZTO) nevBeker();
  const lista = IDX.vonalAllomasai.get(vszam) || [];
  valaszto('Állomás beszúrása a(z) ' + vszam + '. vonalra' + (hely > 0 && hely < lista.length ? ', ' + allomasNev(lista[hely - 1].allomas_id) + ' és ' + allomasNev(lista[hely].allomas_id) + ' közé' : ''), id => {
    if (lista.some(r => r.allomas_id === id)) { uzen('Ez az állomás már szerepel ezen a vonalon.'); return; }
    const elozo = lista[hely - 1], kov = lista[hely];
    const va = { vonal_szam: vszam, sorrend: '', allomas_id: id, allomas_nev: allomasNev(id) };
    E.vonal_allomasok.oszlopok.forEach(o => { if (va[o] == null) va[o] = ''; });
    T.vonal_allomasok.push(va);
    NAPLO.push({ t: Date.now(), ki: SZERKESZTO, tabla: 'vonal_allomasok', kulcs: KULCS.vonal_allomasok(va), mezo: '(beszúrva)', regi: '', uj: String(hely + 1) });
    // a régi szakaszt kettévágjuk, az adatait mindkét fél megkapja
    let regiSz = null;
    if (elozo && kov) {
      regiSz = IDX.szakasz.get(vszam + '|' + elozo.allomas_id + '|' + kov.allomas_id);
      if (regiSz) { T.szakaszok.splice(T.szakaszok.indexOf(regiSz), 1); NAPLO.push({ t: Date.now(), ki: SZERKESZTO, tabla: 'szakaszok', kulcs: KULCS.szakaszok(regiSz), mezo: '(kettévágva)', regi: '', uj: allomasNev(id) }); }
    }
    // sorrend: az új elem a megfelelő helyre
    lista.splice(hely, 0, va);
    lista.forEach((r, i) => r.sorrend = String(i + 1));
    const minta = regiSz ? { ...regiSz, megjegyzes: '' } : {};
    if (elozo) szakaszLetrehoz(vszam, elozo.allomas_id, id, minta);
    if (kov) szakaszLetrehoz(vszam, id, kov.allomas_id, minta);
    indexel(); vonalSzakaszaiUjraszamoz(vszam); valtozott();
    uzen(allomasNev(id) + ' beszúrva.');
    utvonal();
  });
}

async function allomasLevesz(vszam, va) {
  const lista = IDX.vonalAllomasai.get(vszam);
  const i = lista.indexOf(va);
  if (!await megerosit('Levéted az állomást a vonalról?', va.allomas_nev + ' levétele a(z) ' + vszam + '. vonalról: a két szomszédos szakasz egy szakasszá vonódik össze (az első adataival). A Visszavonás gomb visszahozza.', 'Levétel')) return;
  if (!SZERKESZTO) nevBeker();
  const elozo = lista[i - 1], kov = lista[i + 1];
  const sz1 = elozo && IDX.szakasz.get(vszam + '|' + elozo.allomas_id + '|' + va.allomas_id);
  const sz2 = kov && IDX.szakasz.get(vszam + '|' + va.allomas_id + '|' + kov.allomas_id);
  for (const s of [sz1, sz2]) if (s) T.szakaszok.splice(T.szakaszok.indexOf(s), 1);
  T.vonal_allomasok.splice(T.vonal_allomasok.indexOf(va), 1);
  NAPLO.push({ t: Date.now(), ki: SZERKESZTO, tabla: 'vonal_allomasok', kulcs: KULCS.vonal_allomasok(va), mezo: '(levéve)', regi: va.sorrend, uj: '' });
  indexel();
  if (elozo && kov) szakaszLetrehoz(vszam, elozo.allomas_id, kov.allomas_id, sz1 || sz2 || {});
  indexel(); vonalSzakaszaiUjraszamoz(vszam); valtozott();
  utvonal();
}

function allomasNezet(id) {
  const r = $('#reszlet');
  const a = IDX.allomas.get(id);
  const vonalai = IDX.allomasVonalai.get(id) || [];
  r.append(el('h2', {}, a.nev), el('div', { class: 'alcim' }, 'Azonosító: ' + a.allomas_id + (vonalai.length ? ' · ' : ''),
    ...vonalai.flatMap((v, i) => [i ? ', ' : '', el('button', { class: 'link', onclick: () => { location.hash = '#vonal/' + encodeURIComponent(v.vonal_szam); } }, v.vonal_szam + '. vonal')])));
  const terkep = el('div', { class: 'mezo szeles' });
  const terkepFrissit = () => {
    terkep.replaceChildren();
    if (a.szelesseg && a.hosszusag) terkep.append(el('a', { href: 'https://www.openstreetmap.org/?mlat=' + a.szelesseg + '&mlon=' + a.hosszusag + '#map=15/' + a.szelesseg + '/' + a.hosszusag, target: '_blank', rel: 'noopener' }, 'Megnézem a koordinátát az OpenStreetMapen ↗'));
  };
  terkepFrissit();
  r.append(el('div', { class: 'urlap' },
    mezo('allomasok', a, 'nev', { szeles: true }),
    mezo('allomasok', a, 'tipus', { lista: TIPUSOK }),
    mezo('allomasok', a, 'uzemelteto', { placeholder: 'pl. MÁV, GySEV' }),
    mezo('allomasok', a, 'bezarasok', { placeholder: 'pl. 1979.05.27. -' }),
    mezo('allomasok', a, 'alternativ_nevek', { szeles: true, placeholder: 'Vesszővel elválasztva' }),
    mezo('allomasok', a, 'allomas_epites'),
    mezo('allomasok', a, 'allomas_nyitas'),
    mezo('allomasok', a, 'szelesseg', { placeholder: 'pl. 47.4979', utana: terkepFrissit }),
    mezo('allomasok', a, 'hosszusag', { placeholder: 'pl. 19.0402', utana: terkepFrissit }),
    terkep,
    mezo('allomasok', a, 'megjegyzes', { textarea: true, szeles: true }),
    mezo('allomasok', a, 'forras_link', { szeles: true }),
    mezo('allomasok', a, 'wikipedia_cikk', { szeles: true })));
  if (a.forras_link) r.append(el('p', {}, el('a', { href: a.forras_link, target: '_blank', rel: 'noopener' }, 'Forrás megnyitása ↗')));
}

// ---------- Párbeszédablakok ----------
// Megerősítő kérdés a program saját ablakában (a böngésző beépített kérdése néha el sem jelenik).
// Visszatér: true (igen) / false (nem vagy mellékattintás).
function megerosit(cim, szoveg, igen = 'Igen', nem = 'Mégse') {
  return new Promise(kesz => {
    const d = $('#megerositAblak');
    d.querySelector('h3').textContent = cim;
    d.querySelector('p').textContent = szoveg;
    const gi = d.querySelector('.igen'), gn = d.querySelector('.nem');
    gi.textContent = igen; gn.textContent = nem;
    let valasz = false;
    gi.onclick = () => { valasz = true; d.close(); };
    gn.onclick = () => d.close();
    d.addEventListener('close', () => kesz(valasz), { once: true });
    d.showModal(); gn.focus();
  });
}

// Mellékattintásra záródjanak a felugró ablakok (a párbeszédablakok háttere és az időszak-ablak).
document.addEventListener('mousedown', e => {
  const d = e.target;
  if (d.tagName === 'DIALOG' && d.open) {
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  }
  const ab = document.querySelector('.idoszakablak');
  if (ab && !ab.contains(e.target) && !e.target.closest('.idoszak,.valtozatgomb')) ab.remove();
});
function valaszto(cim, kesz) {
  const d = $('#valasztoAblak');
  d.querySelector('h3').textContent = cim;
  const inp = d.querySelector('input'); inp.value = '';
  const ul = d.querySelector('ul');
  const rajzol = () => {
    const q = norm(inp.value); ul.replaceChildren();
    if (q.length < 2) { ul.append(el('li', { class: 'al' }, 'Írj be legalább két betűt.')); return; }
    T.allomasok.filter(a => norm(a.nev + ' ' + a.alternativ_nevek + ' ' + a.allomas_id).includes(q)).slice(0, 30).forEach(a =>
      ul.append(el('li', { onclick: () => { d.close(); kesz(a.allomas_id); } }, a.nev, el('span', { class: 'al' }, ' · ' + (a.tipus || '') + ' · ' + a.allomas_id))));
    ul.append(el('li', { class: 'al', onclick: () => { d.close(); ujAllomas(inp.value, kesz); } }, '+ Új állomás létrehozása: „' + inp.value + '”'));
  };
  inp.oninput = rajzol; rajzol();
  d.showModal(); inp.focus();
}

function ujAllomas(nev, kesz) {
  nev = (nev || prompt('Az új állomás neve:') || '').trim();
  if (!nev) return;
  let alap = 'uj_' + norm(nev).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  let id = alap, n = 2;
  while (IDX.allomas.has(id)) id = alap + '_' + n++;
  const a = {}; E.allomasok.oszlopok.forEach(o => a[o] = '');
  Object.assign(a, { allomas_id: id, nev });
  T.allomasok.push(a);
  NAPLO.push({ t: Date.now(), ki: SZERKESZTO, tabla: 'allomasok', kulcs: id, mezo: '(új sor)', regi: '', uj: nev });
  valtozott();
  uzen('Új állomás: ' + nev + '. Ne felejtsd el kitölteni a koordinátáit!');
  if (kesz) kesz(id); else location.hash = '#allomas/' + encodeURIComponent(id);
}

function nevBeker() {
  const n = (prompt('Kérlek, add meg a neved. A módosítási naplóban ez fog szerepelni.', SZERKESZTO) || '').trim();
  if (n) { SZERKESZTO = n; localStorage.setItem('vtt-szerkeszto-nev', n); fejlecFrissit(); }
}

function letoltes(fajlnev, szoveg) {
  const a = el('a', { href: URL.createObjectURL(new Blob([szoveg], { type: 'text/csv;charset=utf-8' })), download: fajlnev });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function letoltoAblak() {
  const d = $('#letoltoAblak'); const v = valtozasok();
  const lista = d.querySelector('.lista'); lista.replaceChildren();
  const valtozottak = TABLAK.filter(t => v[t].db);
  const rendezett = t => {
    const s = [...T[t]];
    if (t === 'vonal_allomasok' || t === 'szakaszok') s.sort((a, b) => vonalSzamRendez(a.vonal_szam, b.vonal_szam) || a.sorrend - b.sorrend);
    return s;
  };
  for (const t of valtozottak) {
    lista.append(el('div', { class: 'sor', style: 'justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)' },
      el('span', {}, el('b', {}, t + '.csv'), ' · ' + [v[t].modositott.length && v[t].modositott.length + ' módosított', v[t].uj.length && v[t].uj.length + ' új', v[t].torolt.length && v[t].torolt.length + ' törölt'].filter(Boolean).join(', ') + ' sor'),
      el('button', { class: 'kicsi', onclick: () => letoltes(t + '.csv', csvIr(E[t].oszlopok, rendezett(t))) }, 'Letöltés')));
  }
  d.querySelector('.mind').onclick = () => {
    valtozottak.forEach((t, i) => setTimeout(() => letoltes(t + '.csv', csvIr(E[t].oszlopok, rendezett(t))), i * 400));
    setTimeout(() => letoltes('modositasi_naplo.csv', naploCsv()), valtozottak.length * 400);
  };
  d.querySelector('.naplobtn').onclick = () => letoltes('modositasi_naplo.csv', naploCsv());
  d.showModal();
}
function naploCsv() {
  return csvIr(['ido', 'ki', 'tabla', 'kulcs', 'mezo', 'regi', 'uj'], NAPLO.map(n => ({ ...n, ido: new Date(n.t).toLocaleString('hu-HU') })));
}

// ---------- Indítás ----------
async function indit() {
  let adat;
  try { adat = await Tarolo.betolt(); }
  catch (e) { $('#reszlet').replaceChildren(el('div', { class: 'ures' }, 'Az adatok nem tölthetők be: ' + e.message)); return; }
  E = adat.eredeti;
  for (const t of TABLAK) EIDX[t] = new Map(E[t].sorok.map(r => [KULCS[t](r), r]));
  Tarolo.alap = tablakUjjlenyomata();
  if (adat.piszkozat && adat.piszkozat.alap !== Tarolo.alap) {
    Tarolo.felretesz(adat.piszkozat);
    adat.piszkozat = null;
    setTimeout(() => uzen('Egy régebbi piszkozat más adatokra épült, ezért nem töltöttem be (félretettem), hogy ne írja felül az újabb adatokat.'), 400);
  }
  if (adat.piszkozat?.tablak) {
    T = adat.piszkozat.tablak; NAPLO = adat.piszkozat.naplo || [];
    for (const t of TABLAK) T[t].forEach(s => E[t].oszlopok.forEach(o => { if (s[o] == null) s[o] = ''; }));
  } else {
    T = {}; for (const t of TABLAK) T[t] = E[t].sorok.map(r => ({ ...r }));
  }
  indexel();
  TORTENET.nulla(); TORTENET.gombok();
  $('#terkepGomb').onclick = () => terkepValt(!TERKEP.nyitva);
  $('#terkepBezar').onclick = () => terkepValt(false);
  $('#terkepRakozelit').onclick = terkepRakozelit;
  // átméretezés: a térkép bal szélét húzva
  const szeles = +localStorage.getItem('vtt-terkep-szelesseg') || 420;
  document.documentElement.style.setProperty('--terkepw', szeles + 'px');
  $('#terkepFogo').addEventListener('pointerdown', e => {
    e.preventDefault(); const fogo = e.currentTarget; fogo.setPointerCapture(e.pointerId);
    const mozog = ev => {
      const w = Math.max(240, Math.min(Math.round(innerWidth * 0.75), innerWidth - ev.clientX));
      document.documentElement.style.setProperty('--terkepw', w + 'px');
      TERKEP.map?.invalidateSize();
    };
    const vege = () => { fogo.removeEventListener('pointermove', mozog); localStorage.setItem('vtt-terkep-szelesseg', parseInt(getComputedStyle(document.documentElement).getPropertyValue('--terkepw'))); TERKEP.map?.invalidateSize(); };
    fogo.addEventListener('pointermove', mozog); fogo.addEventListener('pointerup', vege, { once: true });
  });
  window.addEventListener('resize', () => TERKEP.map?.invalidateSize());
  let terkepKeret = 0;
  const terkepSzinFrissit = () => { cancelAnimationFrame(terkepKeret); terkepKeret = requestAnimationFrame(terkepFrissit); };
  $('#terkepEv').addEventListener('input', terkepSzinFrissit);
  $('#terkepSzin').checked = localStorage.getItem('vtt-terkep-szin') !== '0';
  $('#terkepSzin').addEventListener('change', e => { localStorage.setItem('vtt-terkep-szin', e.target.checked ? '1' : '0'); terkepSzinFrissit(); });
  if (TERKEP.nyitva) terkepValt(true);
  $('#visszavon').onclick = () => TORTENET.vissza();
  $('#ujraGomb').onclick = () => TORTENET.ujra();
  if (valtozasok().osszes) uzen('Folytatod a korábbi munkádat: ' + valtozasok().osszes + ' módosított sor.');
  fejlecFrissit(); navFrissit(); utvonal();

  $('#kereses').addEventListener('input', e => { nezet.kereses = e.target.value; listaRajzol(); });
    $('#letoltes').onclick = letoltoAblak;
  $('#githubMentes').onclick = mentesGithubra;
  $('#githubGomb').onclick = githubAblak;
  $('#ujAllomasGomb').onclick = () => ujAllomas();
  $('#nevGomb').onclick = nevBeker;
  $('#elvet').onclick = async () => {
    if (!await megerosit('Elveted az összes módosítást?', 'Minden, még nem mentett módosításod elvész. A Visszavonás gomb ilyenkor még visszahozza, de csak amíg be nem zárod az oldalt.', 'Elvetés')) return;
    Tarolo.torol(); NAPLO = [];
    for (const t of TABLAK) T[t] = E[t].sorok.map(r => ({ ...r }));
    valtozott(); utvonal();
  };
  $('#szuro').addEventListener('toggle', e => { e.target.dataset.nyitva = e.target.open ? '1' : '0'; });
  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y: ha éppen gépelsz egy mezőbe, a mező saját visszavonása működik
  let gepel = false;
  document.addEventListener('input', () => { gepel = true; });
  document.addEventListener('change', () => { gepel = false; });
  document.addEventListener('focusin', () => { gepel = false; });
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    if (gepel && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
    e.preventDefault();
    if (k === 'y' || e.shiftKey) TORTENET.ujra(); else TORTENET.vissza();
  });
  window.addEventListener('hashchange', utvonal);
  window.addEventListener('beforeunload', () => Tarolo.ment({ tablak: T, naplo: NAPLO, ido: Date.now() }));
}
// Az egyszerű szerkesztő és a jóváhagyó oldal csak a fenti adatkezelést használja, a saját felületével.
if (!document.body.dataset.sajatFelulet) indit();
