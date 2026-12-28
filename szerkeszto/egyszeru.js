/* Egyszerű szerkesztő szakembereknek: egyszerre egy kérdés, térképpel.
 * A megjelenés a nyilvános térkép fehér párja: bal oldalt a térkép, jobbra négy fül.
 * Az adatkezelést (CSV, dátumváltozatok, közös pálya) a szerkeszto.js adja, itt csak a felület van.
 * A javítások a böngészőben gyűlnek (J), a Beküldés a postaládába teszi őket (postalada.js),
 * egymás javításait a szakemberek ellenőrzik, az elfogadottak a mentes.html oldalról kerülnek a térképre. */
'use strict';
{
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
const HONAP = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
const ROMAI = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const MEZOK = ['nyitas', 'villamositas', 'bezarasok', 'elbontas'];
const MEZONEV = { nyitas: 'Megnyitás', villamositas: 'Villamosítás', bezarasok: 'Bezárás, szünet', elbontas: 'Pálya elbontása', allomas_nyitas: 'Megnyitás', nev: 'Név', tipus: 'Fajta', hely: 'Hely' };
const KERDES = { nyitas: 'Mikor nyílt meg?', villamositas: 'Mikor villamosították?', bezarasok: 'Mikor volt zárva?', elbontas: 'Mikor bontották el a pályát?', allomas_nyitas: 'Mikor nyílt meg az állomás?', nev: 'Mi a helyes név?', tipus: 'Milyen állomás ez?' };
const VALASZTHATO = ['állomás', 'megállóhely', 'feltételes megállóhely', 'megálló-rakodóhely', 'szolgálati hely', 'teherpályaudvar'];
const TAR = 'vtt-egyszeru-javitasok-v1', KULDOTT = 'vtt-egyszeru-elkuldott-v1';
const olvas = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; } };
const ir = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { uzen('A böngésző nem tudta megjegyezni a javítást. Küldd be, mielőtt bezárod az oldalt.'); } };

let J = olvas(TAR);                 // javítások: { id, t: szakaszok|allomasok|uzenet, k: [kulcsok], m: mező, e: új, r: régi, f: forrás }
let elkuldott = new Set(olvas(KULDOTT));   // már beküldött kérdések („mező|kulcs”), hogy ne kérdezzük újra
let S = [], A = new Map(), VON = [], TAR_V = new Map(), KERD = [], sorszam = new Map();
let POSTA = null, postaHiba = '', hu = () => true;   // beküldött javítások a kollégáktól; benne van-e a mai Magyarországban
let nez = { v: 'lista' }, utolsoForras = '', hely = null;
const kapcsolo = (t, v) => { try { localStorage.setItem(t, v); } catch (e) { /* nem baj */ } };

// ---------- Dátumok: bármilyen megszokott írásmód jó, és visszaírjuk, hogyan értettük ----------
function ertelmez(sz) {
  const m = /^(\d{4})\.?(?:\s*[.\-\/ ]\s*([a-záéíóöőúüű]+|\d{1,2})\.?(?:\s*[.\-\/ ]\s*(\d{1,2})(?:\.|-?(?:[aeáé]n?|jén|i))?)?)?$/i.exec(sz.trim());
  if (!m || +m[1] < 1820 || +m[1] > 2100) return null;
  let h = 0;
  if (m[2]) {
    const t = norm(m[2]);
    h = /^\d/.test(t) ? +t : ROMAI.indexOf(t) + 1 || HONAP.findIndex(x => t.length > 2 && norm(x).startsWith(t)) + 1;
    if (h < 1 || h > 12) return null;
  }
  const n = m[3] ? +m[3] : 0;
  if (m[3] && (n < 1 || n > new Date(+m[1], h, 0).getDate())) return null;
  return m[1] + '.' + (h ? String(h).padStart(2, 0) + '.' : '') + (n ? String(n).padStart(2, 0) + '.' : '');
}
function szepDatum(d) {
  if (d === 'nem') return 'nincs villamosítva';
  const m = DATUM_RE.exec((d || '').trim());
  if (!m) return d;
  return m[1] + (+m[2] ? '. ' + HONAP[m[2] - 1] + (+m[3] ? '\u00a0' + +m[3] + '.' : '') : '') + (m[4] ? ' (nem biztos)' : '');
}
const idoszakok = v => v.split('|').map(x => x.trim()).filter(Boolean).map(x => { const [a, b] = x.split(/\s+-\s*/); return { a: a.trim(), b: (b || '').trim() }; });
const szepIdo = v => idoszakok(v).map(({ a, b }) => b ? szepDatum(a).replace(' (nem biztos)', '') + ' – ' + szepDatum(b) : szepDatum(a) + ' óta zárva').join('; ');
function szep(mezo, v) { return !v ? '' : mezo === 'bezarasok' ? szepIdo(v) : /nyitas|villamositas|elbontas/.test(mezo) ? szepDatum(v) : v; }

// ---------- Adat + javítások ----------
function szamol() {
  S = SZ.map(s => ({ ...s, nyitas: efektiv(s, 'nyitas') }));
  A = new Map(T.allomasok.map(a => [a.allomas_id, { ...a }]));
  for (const j of J) for (const k of j.k || []) {
    if (j.t === 'szakaszok') { const s = IDX.szakasz.get(k); if (s) for (const x of [s, ...kozosTarsai(s)]) S[sorszam.get(x)][j.m] = j.e; }
    else if (A.has(k)) { const a = A.get(k); if (j.m === 'hely') { [a.szelesseg, a.hosszusag] = j.e.split(', '); a.koordinata_becsult = ''; } else a[j.m] = j.e; }
  }
}
let SZ = [];
function elokeszit() {
  VON = [...T.vonalak].sort((a, b) => vonalSzamRendez(a.vonal_szam, b.vonal_szam));
  const hely = new Map(VON.map((v, i) => [v.vonal_szam, i]));
  SZ = T.szakaszok.filter(s => hely.has(s.vonal_szam)).sort((a, b) => hely.get(a.vonal_szam) - hely.get(b.vonal_szam) || a.sorrend - b.sorrend);
  SZ.forEach((s, i) => { sorszam.set(s, i); const t = TAR_V.get(s.vonal_szam); if (t) t[1] = i; else TAR_V.set(s.vonal_szam, [i, i]); });
  for (const m of MEZOK) {
    let u = null;
    SZ.forEach((s, i) => {
      if (elkuldott.has(m + '|' + KULCS.szakaszok(s)) || szakembertol(s, m) || s.ellenorzes_allapot === 'ellenorzott' || !aiMastTalalt('szakaszok', s, m)) { u = null; return; }
      const o = valtozatok('szakaszok', s, m), most = efektiv(s, m);
      const jel = s.vonal_szam + most + JSON.stringify(o.map(x => [x.ertek, x.eredet, x.indoklas, x.forrasok]));
      if (u && u.jel === jel && u.b === i - 1) u.b = i; else KERD.push(u = { id: m + '|' + KULCS.szakaszok(s), jel, m, a: i, b: i, o, most });
    });
  }
  KERD.sort((x, y) => (y.b - y.a) - (x.b - x.a));   // elöl, ami a legtöbb szakaszt érinti
}
// Ezt az adatot szakemberek már ellenőrizték (lásd mentes.js, forrasBeir)
const szakembertol = (s, m) => (s.forras || '').split(' | ').some(x => x.startsWith(m + ': ') && x.includes('ellenőrizte: '));
const kulcsai = (a, b) => SZ.slice(a, b + 1).map(KULCS.szakaszok);
const vonal = i => IDX.vonal.get(SZ[i].vonal_szam);
const vonalNev = v => v.vonal_nev.startsWith(v.vonal_szam + ' ') ? v.vonal_nev.slice(v.vonal_szam.length + 1) : v.vonal_nev;
const vonalTeljes = v => v.vonal_szam + '. számú vonal, ' + vonalNev(v);
const nevE = id => A.get(id)?.nev || id;
const resz = (a, b) => nevE(S[a].honnan_id) + ' – ' + nevE(S[b].hova_id);
/* Vonal, szakasz, állomás: mindenhol ugyanaz a jel és szó */
const JEL = {
  vonal: ['Vonal', '<path d="M3 12h34" /><circle cx="6" cy="12" r="3.5"/><circle cx="20" cy="12" r="3.5"/><circle cx="34" cy="12" r="3.5"/>'],
  szakasz: ['Szakasz', '<path d="M8 12h24" class="v"/><circle cx="6" cy="12" r="4"/><circle cx="34" cy="12" r="4"/>'],
  allomas: ['Állomás', '<circle cx="20" cy="12" r="8" class="a"/>'],
};
const jelkep = f => `<svg class="jk ${f}" viewBox="0 0 40 24" aria-hidden="true">${JEL[f][1]}</svg>`;
const fajta = (f, plusz) => `<p class="fajta">${jelkep(f)}${JEL[f][0]}${plusz ? ' <span>' + plusz + '</span>' : ''}</p>`;
const zarva = s => !!s.elbontas || !!s.bezarasok && !idoszakok(s.bezarasok).at(-1)?.b;
const nyitottKerdesek = () => KERD.filter(q => !J.some(j => j.m === q.m && j.k?.includes(KULCS.szakaszok(SZ[q.a]))));
// Egy vonal részei: az egymás melletti, egyforma adatú szakaszok egyben
function reszek(vsz) {
  const ki = [], [a, b] = TAR_V.get(vsz) || [0, -1];
  for (let i = a; i <= b; i++) {
    const u = ki.at(-1), jel = MEZOK.map(m => S[i][m]).join('|');
    if (u && u.jel === jel && S[i - 1].hova_id === S[i].honnan_id) u.b = i; else ki.push({ a: i, b: i, jel });
  }
  return ki;
}
const hianyzok = () => VON.flatMap(v => reszek(v.vonal_szam)).filter(g => !S[g.a].nyitas);
function masVonalak(a, b) { return [...new Set(SZ.slice(a, b + 1).flatMap(s => kozosTarsai(s).map(x => x.vonal_szam)))].filter(v => v !== SZ[a].vonal_szam).sort(vonalSzamRendez); }

function javit(j, uzenet = 'Megjegyeztük a javítást.') {
  const id = crypto.randomUUID();
  J.push({ id, ...j }); mentes();
  szol(uzenet, () => { J = J.filter(x => x.id !== id); mentes(); mutat(nez, true); });
}
/* Rövid visszajelzés alul, visszavonással */
function szol(szoveg, vissza) {
  uzen(szoveg); if (!vissza) return;
  const b = document.createElement('button'); b.textContent = 'Visszavonás';
  b.onclick = () => { $('#toast').classList.remove('lat'); vissza(); };
  $('#toast').append(b); clearTimeout(uzen.t); uzen.t = setTimeout(() => $('#toast').classList.remove('lat'), 7000);
}
function mentes() { ir(TAR, J); szamol(); allapotok(); szinez(); fejlec(); }
/* A fülek számai, a beküldés sávja és a nagy szám a térképen */
function fejlec() {
  const v = varoRam() || 0, vsz = nyitottVonal(), o = vsz ? VALL.get(vsz) : OSSZ, n = o.baj + o.var + o.jo || 1, p = 100 * o.jo / n;
  $('#edb').hidden = !v; $('#edb').textContent = v; $('#jdb').hidden = !J.length; $('#jdb').textContent = J.length;
  $('#kuldsav').hidden = !J.length || ['javitasaim', 'szerk', 'uzenet'].includes(nez.v); $('#kuldsav span').textContent = J.length + ' javítás vár beküldésre';
  for (const b of document.querySelectorAll('#fulek button')) { if (b.dataset.ful === (nez.ful || 'lista')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  const sz = o.jo === n ? '100' : p && p < 10 ? Math.max(.1, Math.floor(p * 10) / 10).toString().replace('.', ',') : String(Math.floor(p));
  $('#szam').innerHTML = `<span class="nagy">${sz}<small>%</small></span>${sav(o, false, `<span class="mi">${vsz ? esc(vsz) + '. vonal ellenőrizve' : 'ellenőrizve'}</span>`)}`;
}
const nyitottVonal = () => nez.v === 'vonal' ? nez.id : nez.a !== undefined ? SZ[nez.a].vonal_szam : null;

// ---------- Mi ismeretlen, mit kell ellenőrizni, mit ellenőrzött már ember? ----------
const IKON = {
  ido: '<svg class="ik" viewBox="0 0 24 24" role="img" aria-label="időpont"><circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l4 2.5"/></svg>',
  hely: '<svg class="ik" viewBox="0 0 24 24" role="img" aria-label="hely"><path d="M12 22s7.5-7.2 7.5-12.5a7.5 7.5 0 0 0-15 0C4.5 14.8 12 22 12 22z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  jo: '<svg class="ik jo" viewBox="0 0 24 24" role="img" aria-label="rendben"><path d="M4 12.5l5.5 5.5L20 7"/></svg>',
};
let IDOGOND = [], VALL = new Map(), OSSZ = null;      // szakaszonként az időpontgond; vonalanként az összesítés; az egész térképé
const sajatKulcs = new Set();
const eredete = (i, m) => VTT_EREDET.szakasz(m === 'nyitas' && !SZ[i].nyitas ? { ...SZ[i], vonalbol: { nyitas: true } } : SZ[i], m, efektiv(SZ[i], m));
const helyEredet = id => VTT_EREDET.hely(IDX.allomas.get(id));
const helyGond = id => { const a = A.get(id); return !sajatKulcs.has('hely|' + id) && !elkuldott.has('hely|' + id) && (!helye(id) || a.koordinata_becsult === 'igen' && helyEredet(id) !== 'ember'); };
const kerdese = (a, b) => nyitottKerdesek().find(q => q.a <= b && q.b >= a);
function allapotok() {
  sajatKulcs.clear();
  for (const j of J) for (const k of j.k || []) sajatKulcs.add(j.m + '|' + k);
  IDOGOND = S.map((s, i) => s.nyitas || elkuldott.has('nyitas|' + KULCS.szakaszok(SZ[i])) ? '' : 'hianyzik');
  for (const q of nyitottKerdesek()) for (let i = q.a; i <= q.b; i++) IDOGOND[i] ||= 'kerdeses';
  const uj = () => ({ baj: 0, var: 0, jo: 0, ido: 0, hely: 0, er: new Set() }), kesz = new Map();
  const allomasE = id => { if (!kesz.has(id)) kesz.set(id, helyGond(id) ? 'baj' : helyEredet(id) === 'ember' ? 'jo' : 'var'); return kesz.get(id); };
  OSSZ = uj();
  for (const v of VON) {
    const o = uj(), [a, b] = TAR_V.get(v.vonal_szam) || [0, -1];
    for (let i = a; i <= b; i++) for (const m of ['nyitas', 'villamositas', 'bezarasok']) if (m === 'nyitas' || S[i][m]) { const e = eredete(i, m); o[m === 'nyitas' && IDOGOND[i] ? 'baj' : e === 'ember' ? 'jo' : 'var']++; o.er.add(e.split('/')[0]); }
    o.ido = reszek(v.vonal_szam).filter(g => IDOGOND.slice(g.a, g.b + 1).some(Boolean)).length;
    for (const k of ['baj', 'var', 'jo']) OSSZ[k] += o[k];
    for (const x of IDX.vonalAllomasai.get(v.vonal_szam) || []) if (A.has(x.allomas_id)) { const e = allomasE(x.allomas_id); o[e]++; o.er.add(helyEredet(x.allomas_id).split('/')[0]); if (e === 'baj') o.hely++; }
    o.jarhato = false; for (let i = a; i <= b; i++) if (!zarva(S[i])) o.jarhato = true;
    VALL.set(v.vonal_szam, o);
  }
  for (const e of kesz.values()) { OSSZ[e]++; if (e === 'baj') OSSZ.hely++; }
}
const ALLNEV = { baj: 'ismeretlen vagy kérdéses', var: 'ellenőrizendő', jo: 'ember ellenőrizte' };
function sav(o, rovid, koze = '') {
  const n = o.baj + o.var + o.jo || 1, sz = k => o[k] ? Math.min(o[k] === n ? 100 : 99, Math.max(1, Math.round(100 * o[k] / n))) : 0, p = { baj: sz('baj'), jo: sz('jo') };
  p.var = 100 - p.baj - p.jo;
  return `<span class="sav" aria-hidden="true">${Object.keys(ALLNEV).map(k => o[k] ? `<i class="${k}" style="flex:${o[k]}"></i>` : '').join('')}</span>${koze}<span class="savsz">${Object.entries(ALLNEV).filter(([k]) => !rovid || o[k]).map(([k, t]) => `<span class="${k}"><b>${p[k]}%</b> ${rovid && k === 'baj' ? 'ismeretlen' : t}</span>`).join('')}</span>`;
}
const gondJel = o => (o.ido ? `<span class="gj" title="${o.ido} szakasz időpontja hiányzik vagy kérdéses">${IKON.ido}${o.ido}</span>` : '') + (o.hely ? `<span class="gj" title="${o.hely} állomás helye csak becsült">${IKON.hely}${o.hely}</span>` : '') || IKON.jo;
const szurok = (t, l, most) => `<div class="szurok" role="group" aria-label="Szűrés">${l.map(([k, cim, db]) => `<button data-t="${t}" data-k="${k}" aria-pressed="${k === most}">${k === 'jo' ? '' : IKON[k] || ''}${cim}${db === undefined ? '' : ` <span>${db}</span>`}</button>`).join('')}</div>`;

// ---------- Szűrők ----------
/* A két lista szűrői; a térkép ugyanazt mutatja, amit a lista */
const ALAPSZ = { q: '', all: 'mind', hol: '', fajta: '', uzem: '', er: '', lat: false }, SZU = { ...ALAPSZ, rend: 'szam', nyitva: false };
const ALAPT = { q: '', m: '', hu: false, lat: false }, TSZ = { ...ALAPT, mit: 'ket', db: 60 };
const NAGYITO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';
const CSUSZKA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/></svg>';
const keresoMezo = (id, v, cim) => `<div class="kmezo">${NAGYITO}<input id="${id}" type="search" autocomplete="off" value="${esc(v)}" aria-label="${cim}" placeholder="${cim}"></div>`;
const valto = (t, m, l, most, cimke) => `<div class="valto" role="group" aria-label="${cimke}">${l.map(([k, c]) => `<button data-t="${t}" data-m="${m}" data-k="${k}" aria-pressed="${k === most}">${c}</button>`).join('')}</div>`;
/* Kisvasút: van nyomtáv-jelölése (nem normál), és 3xx vagy 4xx számú; ugyanúgy, mint a nyilvános térképen */
const kisvasut = v => !!v.nyomtav && !/^normál/.test(v.nyomtav) && /^[34]/.test(v.vonal_szam);
const ideHaza = new Map();
function hazai(vsz) {       // van-e szakasza a mai Magyarországon
  if (!ideHaza.has(vsz)) { const [a, b] = TAR_V.get(vsz) || [0, -1]; let i = a; while (i <= b && ![SZ[i].honnan_id, SZ[i].hova_id].some(x => helye(x) && hu(...helye(x)))) i++; ideHaza.set(vsz, a > b || i <= b); }
  return ideHaza.get(vsz);
}
const latszik = id => { const h = helye(id); return !!h && (!map || map.getBounds().contains(h)); };
const latszikSz = (a, b) => { for (let i = a; i <= b; i++) if (latszik(SZ[i].honnan_id) || latszik(SZ[i].hova_id)) return true; return false; };
const gondAll = (v, k) => { const o = VALL.get(v.vonal_szam); return k === 'mind' || (k === 'jo' ? !o.ido && !o.hely : !!o[k]); };
const szuroDb = () => ['hol', 'fajta', 'uzem', 'er', 'lat'].filter(k => SZU[k]).length;
const szurve = () => !!SZU.q.trim() || SZU.all !== 'mind' || szuroDb() > 0;
const allomasKeres = (q, db) => q.length < 2 ? [] : [...A.values()].filter(a => norm(a.nev + ' ' + a.alternativ_nevek).includes(q) && IDX.allomasVonalai.has(a.allomas_id)).sort((a, b) => norm(b.nev).startsWith(q) - norm(a.nev).startsWith(q) || a.nev.length - b.nev.length).slice(0, db);
/* A szűrésnek megfelelő vonalak, az állapotgombok (Időpont, Hely…) nélkül: azok számát ebből írjuk ki */
function listaAlap() {
  const q = norm(SZU.q.trim()), al = q.length > 2 ? new Set([...A.values()].filter(a => norm(a.nev).includes(q)).flatMap(a => (IDX.allomasVonalai.get(a.allomas_id) || []).map(x => x.vonal_szam))) : new Set();
  return VON.filter(v => {
    const o = VALL.get(v.vonal_szam), t = TAR_V.get(v.vonal_szam);
    return (!q || (/^\d+\w?$/.test(q) ? norm(v.vonal_szam).startsWith(q) : norm(v.vonal_nev).includes(q)) || al.has(v.vonal_szam))
      && (!SZU.hol || hazai(v.vonal_szam) === (SZU.hol === 'itthon')) && (!SZU.fajta || kisvasut(v) === (SZU.fajta === 'kis')) && (!SZU.uzem || o.jarhato === (SZU.uzem === 'jarhato'))
      && (!SZU.er || o.er.has(SZU.er)) && (!SZU.lat || !!t && latszikSz(...t));
  });
}
function listaRend(l) {
  const o = v => VALL.get(v.vonal_szam), n = v => o(v).baj + o(v).var + o(v).jo || 1, q = norm(SZU.q.trim());
  if (SZU.rend === 'gond') l.sort((a, b) => o(b).ido + o(b).hely - o(a).ido - o(a).hely);
  else if (SZU.rend === 'kesz') l.sort((a, b) => o(b).jo / n(b) - o(a).jo / n(a));
  else if (q) l.sort((a, b) => (norm(b.vonal_szam) === q) - (norm(a.vonal_szam) === q));
  return l;
}
/* A teendők listája ugyanezzel a gondolattal: q kérdés, g hiányzó megnyitás, id állomás */
function teendok(mit = TSZ.mit) {
  const q = norm(TSZ.q.trim()), jo = nevek => !q || nevek.some(x => norm(x).includes(q));
  if (mit === 'hely') return [...A.keys()].filter(id => helyGond(id) && IDX.allomasVonalai.has(id) && jo([nevE(id), ...vonalai(id).map(v => v.vonal_nev)]) && (!TSZ.hu || !helye(id) || hu(...helye(id))) && (!TSZ.lat || latszik(id)));
  return (mit === 'ket' ? nyitottKerdesek() : hianyzok()).filter(g => (mit !== 'ket' || !TSZ.m || g.m === TSZ.m) && (jo([vonal(g.a).vonal_nev, resz(g.a, g.b)]) || SZ.slice(g.a, g.b + 1).some(s => jo([nevE(s.hova_id)])))
    && (!TSZ.hu || SZ.slice(g.a, g.b + 1).some(s => [s.honnan_id, s.hova_id].some(x => helye(x) && hu(...helye(x))))) && (!TSZ.lat || latszikSz(g.a, g.b)));
}
const vonalai = id => [...new Set((IDX.allomasVonalai.get(id) || []).map(x => x.vonal_szam))].map(x => IDX.vonal.get(x)).filter(Boolean);

// ---------- Térkép ----------
/* „eredet”: honnan van az adat; „gond”: hol van teendő; „sima”: a nyilvános térkép színei. Fehér alapon mindegyik árnyalat sötétebb. */
let nezetMod = localStorage.getItem('vtt-szerk-nezet') || 'eredet', nezetMezo = 'nyitas', fokusz = null;      // fokusz: csak ezek a vonalak látszanak élénken
const SZIN = { ember: '#137a45', gyujtes: '#2f7de1', konyv: '#d9a300', ai: '#d6409f', becsult: '#ee7411', nincs: '#8a949b' };
const NEZET = { eredet: 'Eredet', gond: 'Teendők', sima: 'Sima' };
const nezetKi = new Set();
const NEZMEZO = { nyitas: 'Megnyitás', villamositas: 'Villamosítás', bezarasok: 'Bezárás', hely: 'Állomások helye' };
function jelRajz() {
  const sor = l => l.map(([sz, t]) => `<span><i ${sz === 'vi' || sz === 'po' ? `class="${sz}"` : sz === 'sz' ? 'style="border-top-style:dashed;border-color:#e0313c"' : `style="border-color:${sz}"`}></i>${t}</span>`).join('');
  $('.jel').innerHTML = `<div class="valto" role="group" aria-label="A térkép színei">${Object.entries(NEZET).map(([k, t]) => `<button data-nez="${k}" aria-pressed="${nezetMod === k}">${t}</button>`).join('')}</div>`
    + (nezetMod === 'sima' ? sor([['#1fa45c', 'Járható'], ['vi', 'Villamosított'], ['#e0313c', 'Bezárt'], ['sz', 'Felszedett'], ['#d9a300', 'Csak teher'], ['#8a949b', 'Határon túl'], ['#9b51e0', 'Nem tudjuk, mikor nyílt meg']])
      : nezetMod === 'gond' ? sor([['#d3303d', 'Az időpont hiányzik vagy kérdéses'], ['po', 'Az állomás helye csak becsült'], ['#9aa5ac', 'Ellenőrizendő'], ['#22a863', 'Ember ellenőrizte']])
        : `<select aria-label="Melyik adat eredetét mutassa?">${Object.entries(NEZMEZO).map(([k, t]) => `<option value="${k}" ${k === nezetMezo ? 'selected' : ''}>${k === 'hely' ? t : t + ' dátuma'}</option>`).join('')}</select>` + Object.entries(VTT_EREDET.FAJTAK).filter(([k]) => k !== 'nincs' || nezetMezo === 'nyitas').map(([k, f]) => `<button class="fj" data-f="${k}" aria-pressed="${!nezetKi.has(k)}" title="Mutat vagy elhalványít"><i style="border-color:${SZIN[k]}"></i>${f.nev}</button>`).join(''));
}
$('.jel').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.nez) { nezetMod = b.dataset.nez; kapcsolo('vtt-szerk-nezet', nezetMod); } else if (!nezetKi.delete(b.dataset.f)) nezetKi.add(b.dataset.f);
  jelRajz(); szinez();
});
$('.jel').addEventListener('change', ev => { nezetMezo = ev.target.value; jelRajz(); szinez(); });
let map, kiemelt, feny, fenyVaszon, legi, alap, pontMeret;
const vonalRajz = new Map(), pontRajz = new Map();
const helye = id => { const a = A.get(id); return a && +a.szelesseg && +a.hosszusag ? [+a.szelesseg, +a.hosszusag] : null; };
function terkepIndit() {
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  map = L.map('terkep', { zoomControl: false, preferCanvas: true, renderer: L.canvas({ tolerance: 9 }) }).fitBounds(ORSZAG);
  alap = L.tileLayer(ESRI + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 19, attribution: '© Esri, OpenStreetMap' }).addTo(map);
  legi = L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 18, maxZoom: 19, attribution: 'Légi fotó © Esri, Maxar' });
  map.createPane('pontok').style.zIndex = 450;
  map.createPane('feny').style.cssText = 'z-index:390;pointer-events:none';      // a fény a vonalak alatt világít, a színük látszik
  fenyVaszon = L.canvas({ pane: 'feny' });
  const pontVaszon = L.canvas({ pane: 'pontok', tolerance: 7 }), pontok = L.layerGroup();
  SZ.forEach((s, i) => {
    const k = palyaKulcs(s), a = helye(s.honnan_id), b = helye(s.hova_id);
    if (vonalRajz.has(k)) return void vonalRajz.get(k).vk.push(s.vonal_szam);
    if (!a || !b) return;
    const o = { i, itthon: hu(...a) && hu(...b), vk: [s.vonal_szam] };
    o.pl = L.polyline([a, b]).addTo(map).bindTooltip(() => buborek(i), { sticky: true, className: 'bub' }).on('click', () => { if (!hely) szakaszra(i); })
      .on('mouseover', () => { const g = resze(i); fenyBe([[g.a, g.b]]); }).on('mouseout', () => fenyBe());
    vonalRajz.set(k, o);
  });
  for (const a of A.values()) {
    const h = helye(a.allomas_id);
    if (h) pontRajz.set(a.allomas_id, L.circleMarker(h, { pane: 'pontok', renderer: pontVaszon, weight: 1.5, color: '#14181b', fillColor: '#fff' }).addTo(pontok)
      .bindTooltip(() => `<i>${jelkep('allomas')}Állomás</i><b>${esc(nevE(a.allomas_id))}</b><span>Helye: <strong>${helyGond(a.allomas_id) ? 'csak becsült' : 'megvan'}</strong><small>${esc(VTT_EREDET.nev(helyEredet(a.allomas_id)))}</small></span><u>Kattints rá, ha javítanál rajta</u>`, { className: 'bub' }).on('click', () => { if (!hely) mutat({ v: 'allomas', id: a.allomas_id }); }));
  }
  const nagyitas = () => { const z = map.getZoom(); const sok = nezetMod === 'gond' || nezetMod === 'eredet' && nezetMezo === 'hely'; if (z < 9 && !sok) return void pontok.remove(); pontok.addTo(map); for (const [id, p] of pontRajz) { const ki = z < 9 && nezetMod === 'gond' && !helyGond(id), hatter = fokusz && !IDX.allomasVonalai.get(id)?.some(x => fokusz.has(x.vonal_szam)); p.setStyle({ opacity: hatter ? .2 : 1, radius: ki ? 0 : z >= 11 ? 6.5 : z >= 9 ? 4 : 2.5, weight: z >= 9 ? 1.5 : 0, fillOpacity: ki ? 0 : hatter ? .4 : 1 }); } };
  pontMeret = nagyitas;
  map.on('zoomend', nagyitas); nagyitas();
  map.on('click', e => {
    if (!hely) return;
    const id = hely, a = A.get(id), regi = a.szelesseg ? a.szelesseg + ', ' + a.hosszusag : '';
    helyVege();
    javit({ t: 'allomasok', k: [id], m: 'hely', e: e.latlng.lat.toFixed(6) + ', ' + e.latlng.lng.toFixed(6), r: regi, f: 'térképen megjelölve' }, 'Megjelöltük: ' + nevE(id));
    mutat(nez, true, true);
  });
  feny = L.layerGroup().addTo(map); kiemelt = L.layerGroup().addTo(map);
  let ora;
  map.on('moveend', () => { clearTimeout(ora); ora = setTimeout(() => { if (nez.v === 'lista' && SZU.lat || nez.v === 'teendok' && TSZ.lat) UTANA[nez.v](nez); }, 150); });
  jelRajz(); szinez();
}
function szinez() {
  if (!map) return;
  for (const o of vonalRajz.values()) {
    const { i, pl } = o, el = fokusz && !o.vk.some(v => fokusz.has(v)) ? .16 : 1, s = S[i], z = zarva(s), a = helye(s.honnan_id), b = helye(s.hova_id);
    if (a && b) pl.setLatLngs([a, b]);
    const nyitva = x => !!x && !idoszakok(x).at(-1)?.b, vill = !z && s.nyitas && s.villamositas && s.villamositas !== 'nem';
    // ugyanazok a színek, mint a nyilvános térképen (vtt-felulet.js, MODOK.alap)
    const szin = !s.nyitas ? '#9b51e0' : !o.itthon ? '#8a949b' : s.elbontas ? '#e0313c' : z ? nyitva(s.turisztikai) ? '#2f7de1' : nyitva(s.teher) ? '#d9a300' : '#e0313c' : '#1fa45c';
    if (nezetMod !== 'sima') {
      let c, vastag = 3;
      if (nezetMod === 'gond') { c = IDOGOND[i] ? '#d3303d' : eredete(i, 'nyitas') === 'ember' ? '#22a863' : '#9aa5ac'; vastag = IDOGOND[i] ? 4 : c === '#9aa5ac' ? 1.8 : 3; }
      else { const f = nezetMezo === 'hely' ? '' : eredete(i, nezetMezo).split('/')[0]; c = f && !nezetKi.has(f) ? SZIN[f] : ''; }
      pl.setStyle({ color: c || '#aeb7bd', weight: c ? vastag : 1.3, dashArray: null, opacity: el });
      if (o.csik) { o.csik.remove(); o.csik = null; }
      continue;
    }
    pl.setStyle({ color: szin, weight: o.itthon || !s.nyitas ? 3 : 1.8, dashArray: s.elbontas ? '9 7' : null, opacity: el });
    if (vill && o.itthon && a && b && el === 1) { o.csik ??= L.polyline([a, b], { color: '#14181b', weight: 1.6, dashArray: '5 6', interactive: false }).addTo(map); o.csik.setLatLngs([a, b]); }
    else if (o.csik) { o.csik.remove(); o.csik = null; }
  }
  for (const [id, p] of pontRajz) {
    const h = helye(id), f = nezetMod === 'eredet' && nezetMezo === 'hely' ? helyEredet(id).split('/')[0] : ''; if (h) p.setLatLng(h);
    p.setStyle({ fillColor: f ? nezetKi.has(f) ? '#c3cace' : SZIN[f] : nezetMod === 'gond' && helyGond(id) ? '#d3303d' : '#fff' });
  }
  pontMeret?.();
}
const resze = i => reszek(SZ[i].vonal_szam).find(g => i >= g.a && i <= g.b);
function buborek(i) {
  const g = resze(i), s = S[i];
  return `<i>${jelkep('szakasz')}Szakasz</i><b>${esc(resz(g.a, g.b))}</b><span>${esc(vonalTeljes(vonal(i)))}</span>${MEZOK.filter(m => S[i][m] || m === 'nyitas').map(m => `<span>${MEZONEV[m]}: <strong>${esc(szep(m, s[m]) || 'hiányzik')}</strong>${s[m] ? `<small>${esc(VTT_EREDET.nev(eredete(i, m) || 'nincs'))}</small>` : ''}</span>`).join('')}<u>Kattints rá, ha javítanál rajta</u>`;
}
/* Szövegkiemelő: sárga csík a vonal alatt, hogy a vonal saját színe is látsszon */
const FENY = { pane: 'feny', color: '#ffdd33', weight: 17, opacity: .85, interactive: false };
/* Rámutatásra felvillanó kiemelés a térképen: [[a, b], …] szakaszok vagy egy állomás azonosítója */
function fenyBe(l) {
  if (!map) return;
  feny.clearLayers();
  if (l && l.pontok) { for (const id of l.pontok) { const h = helye(id); if (h) L.circleMarker(h, { pane: 'feny', renderer: fenyVaszon, radius: 7, stroke: false, fillColor: '#ffdd33', fillOpacity: .9, interactive: false }).addTo(feny); } return; }
  if (typeof l === 'string') { const h = helye(l); if (h) L.circleMarker(h, { pane: 'feny', renderer: fenyVaszon, radius: 17, stroke: false, fillColor: '#ffdd33', fillOpacity: .95, interactive: false }).addTo(feny); return; }
  const v = (l || []).map(([a, b]) => S.slice(a, b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1])).filter(x => x.length);
  if (v.length) L.polyline(v.flat(), { ...FENY, renderer: fenyVaszon }).addTo(feny);
}
const oda = p => { const m = innerWidth > 900; map.fitBounds(L.latLngBounds(p), { maxZoom: 12, animate: false, paddingTopLeft: [m ? 310 : 24, m ? 70 : 40], paddingBottomRight: [m ? 60 : 24, m ? 70 : 24] }); };
function kiemel(a, b, helyben) {
  if (!map) return;
  kiemelt.clearLayers();
  const p = S.slice(a, b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1]);
  if (!p.length) return;
  L.polyline(p, { ...FENY, renderer: fenyVaszon }).addTo(kiemelt);
  if (S[a].honnan_id !== S[b].hova_id) for (const id of [S[a].honnan_id, S[b].hova_id]) { const h = helye(id); if (h) L.circleMarker(h, { radius: 7, color: '#14181b', weight: 2.5, fillColor: '#fff', fillOpacity: 1, interactive: false }).bindTooltip(esc(nevE(id)), { permanent: true, className: 'nev', direction: 'top', offset: [0, -6] }).addTo(kiemelt); }
  if (!helyben) oda(p.flat());
}
function legiFoto(be) { if (!map) return; if (be) { legi.addTo(map); map.removeLayer(alap); } else { alap.addTo(map); map.removeLayer(legi); } $('#legi').textContent = be ? 'Sima térkép' : 'Légi fotó'; }
let helyElott = null;
function helyKezd(id) {
  if (!map) return;
  helyElott ??= { c: map.getCenter(), z: map.getZoom() };
  hely = id; $('#helynev').textContent = nevE(id); $('#helyuz').hidden = false; $('#terkep').style.cursor = 'crosshair'; legiFoto(true);
  document.body.classList.add('helyez'); map.invalidateSize({ animate: false });
  const sz = helye(id) || (IDX.allomasVonalai.get(id) || []).flatMap(x => (IDX.vonalAllomasai.get(x.vonal_szam) || []).map(y => helye(y.allomas_id))).find(Boolean);
  if (sz) map.setView(sz, helye(id) ? 15 : 11, { animate: false });
}
function helyVege() {
  if (!hely) return;
  hely = null; $('#helyuz').hidden = true; $('#terkep').style.cursor = ''; legiFoto(false);
  document.body.classList.remove('helyez'); map.invalidateSize({ animate: false });
  if (helyElott) map.setView(helyElott.c, helyElott.z, { animate: false }); helyElott = null;
}

// ---------- Lapok ----------
const lap = $('#lap');
const FULEK = ['lista', 'teendok', 'ellenor', 'javitasaim'];
/* A böngésző Vissza gombja is a szerkesztőn belül lép: minden nézetnek saját bejegyzése és címe van. */
let ut = [], hol = 0, nezetek = {};
const ORSZAG = [[45.8, 16.2], [48.5, 22.9]];
function cime(n) {
  if (n.v === 'vonal') return '#vonal=' + encodeURIComponent(n.id);
  if (n.v === 'allomas') return '#allomas=' + encodeURIComponent(n.id);
  if (n.v === 'resz' || n.v === 'szerk' && n.a !== undefined) return '#szakasz=' + encodeURIComponent(KULCS.szakaszok(SZ[n.a]));
  if (n.v === 'szerk') return '#allomas=' + encodeURIComponent(n.id);
  return { teendok: '#teendok=' + TSZ.mit, kerdes: '#teendok=ket', ellenor: '#ellenorzes', javitasaim: '#javitasaim' }[n.v] || location.pathname + location.search;
}
function cimbol() {
  const [k, e = ''] = location.hash.slice(1).split('='); let id; try { id = decodeURIComponent(e); } catch (h) { id = ''; }
  if (k === 'vonal' && IDX.vonal.has(id)) return { v: 'vonal', id, ful: 'lista' };
  if (k === 'allomas' && A.has(id)) return { v: 'allomas', id, ful: 'lista' };
  if (k === 'szakasz' && IDX.szakasz.has(id)) { const g = resze(sorszam.get(IDX.szakasz.get(id))); return { v: 'resz', a: g.a, b: g.b, ful: 'lista' }; }
  if (k === 'teendok') { if (TEENDO[id]) TSZ.mit = id; return { v: 'teendok' }; }
  return { v: { ellenorzes: 'ellenor', javitasaim: 'javitasaim' }[k] || 'lista' };
}
/* helyben: ugyanazt rajzoljuk újra (nem kerül be a böngésző előzményeibe); ujraoda: a térkép ilyenkor is álljon rá */
function mutat(n, helyben, ujraoda) {
  const ugyanaz = helyben && n === nez;
  elhagy();
  n.ful ||= nez.ful || 'lista';
  if (helyben) { ut[hol] = n; history.replaceState({ i: hol }, '', cime(n)); }
  else { $('#toast').classList.remove('lat'); ut.length = ++hol; ut[hol] = n; history.pushState({ i: hol }, '', cime(n)); }
  rajzol(n, ugyanaz && !ujraoda);
}
function elhagy() { nez.g = lap.scrollTop; if (FULEK.includes(nez.v) && map && !hely) nezetek[nez.v] = { c: map.getCenter(), z: map.getZoom() }; helyVege(); fenyBe(); }
/* Vissza k lépést; n: ha közben változott, ezt mutassa ott. Ha nincs hova visszalépni (közvetlen linkről jött), a fül elejére megy. */
function vissza(k = 1, n) {
  if (hol >= k && ut[hol - k]) { if (n) ut[hol - k] = n; history.go(-k); } else mutat(n || { v: nez.ful && nez.ful !== nez.v ? nez.ful : 'lista' }, true);
}
addEventListener('popstate', ev => {
  if (!SZ.length) return;
  elhagy();
  if (ev.state) hol = ev.state.i; else history.replaceState({ i: ++hol }, '');      // kézzel átírt cím
  rajzol(ev.state && ut[hol] || (ut[hol] = cimbol()));
});
const hova = n => !n ? 'Vissza' : n.v === 'lista' ? 'Vonalak' : n.v === 'teendok' ? 'Teendők' : n.v === 'vonal' ? n.id + '. vonal' : n.v === 'allomas' ? nevE(n.id) : 'Vissza';
function rajzol(n, helyben) {
  nez = n; if (FULEK.includes(n.v)) n.ful = n.v;
  if (n.v === 'kerdes') { const q = kerdesE(n); n.a = q?.a; n.b = q?.b; }
  if (n.v === 'resz') { const g = resze(n.a); n.a = g.a; n.b = g.b; }
  const f = fokuszE(n), regi = fokusz; fokusz = f; if (f || regi) szinez();
  lap.innerHTML = (FULEK.includes(n.v) ? '' : `<button class="vi-gomb" data-t="vissza">${esc(hova(hol && ut[hol - 1] || !hol && { v: n.ful }))}</button>`) + LAPOK[n.v](n);
  fejlec();
  const m = nezetek[n.v];      // a füleknek saját térképállásuk van: visszatérve minden ott van, ahol hagytad
  if (map && !helyben && FULEK.includes(n.v)) { if (m) map.setView(m.c, m.z, { animate: false }); else map.fitBounds(ORSZAG, { animate: false }); }
  UTANA[n.v]?.(n, helyben);
  lap.scrollTop = n.g || 0;
}
const fokuszE = n => n.v === 'lista' ? szurve() ? new Set(listaMost().map(v => v.vonal_szam)) : null : n.v === 'vonal' ? new Set([n.id]) : n.a !== undefined ? new Set([SZ[n.a].vonal_szam]) : null;
const listaMost = () => listaAlap().filter(v => gondAll(v, SZU.all));
function szakaszra(i) { const g = resze(i); mutat({ v: 'resz', a: g.a, b: g.b }); }
const forrasSor = () => `<div><label><span>Honnan tudod?</span><input id="forr" autocomplete="off" maxlength="400" placeholder="könyv és oldalszám, vagy egy link"></label>${utolsoForras ? `<button type="button" class="lk" data-t="forras">Ugyanaz, mint az előbb: ${esc(utolsoForras)}</button>` : ''}</div>`;
const lezaro = '<p class="ert rossz" id="baj" role="alert"></p><div class="sorb"><button class="fo">Kész</button><button type="button" data-t="vissza">Mégsem</button></div>';
const datumMezo = (cim, v) => `<div><label><span>${cim}</span><input id="d1" autocomplete="off" value="${esc(v)}" placeholder="például 1884. július 15."></label><p class="ert" id="e1" aria-live="polite"></p><p class="halk szoros">Elég az év is, ha csak azt tudod.</p></div>`;
const uzenetGomb = '<button class="lk" data-t="uzenet">Mást szeretnék jelezni</button>';
const TEENDO = { ket: 'Két dátum', hiany: 'Hiányzó megnyitás', hely: 'Becsült hely' };
const adatSor = (cim, ertek, nincs, gomb, forras) => `<div><dt>${cim}</dt><dd class="${ertek ? '' : 'nincs'}">${esc(ertek || nincs)}${forras ? `<small>${esc(forras)}</small>` : ''}</dd><span class="gk">${gomb}</span></div>`;
/* „Ez jó”: a szakember egy kattintással megerősíti a mostani adatot, javítás nélkül */
const joGomb = (m, kulcs, van, d, fajta) => sajatKulcs.has(m + '|' + kulcs) ? '<em class="kesz">✓ megjelölted</em>' : elkuldott.has(m + '|' + kulcs) ? '<em class="kesz">beküldve</em>' : fajta === 'ember' ? '<em class="kesz">✓ ellenőrizve</em>' : van ? `<button data-t="jo" data-m="${m}" ${d}>Ez jó</button>` : '';

/* „Mikor nyílt meg a Szabadbattyán – Tapolca szakasz?” és „1909. július 1. vagy 1909. július 9.” */
const mireKerdez = q => KERDES[q.m].replace('?', '') + (/^[aeiouáéíóöőúüű]/i.test(resz(q.a, q.b)) ? ' az ' : ' a ') + resz(q.a, q.b) + ' szakasz?';
const valaszok = q => [...new Set(q.o.map(o => szep(q.m, o.ertek).replace(' (nem biztos)', '') || (q.m === 'bezarasok' ? 'nem volt zárva' : 'nincs dátum')))].join(' vagy ');

// ---------- Egymás ellenőrzése ----------
const velemenyem = b => b.szavazatok.find(x => x.en);
const ramVar = b => !b.sajat && !velemenyem(b) && (b.allapot === 'uj' || b.allapot === 'vitas');
const varoRam = () => postaHiba ? 0 : POSTA && POSTA.filter(ramVar).length;
const helyeJ = j => j.t === 'szakaszok' ? [sorszam.get(IDX.szakasz.get(j.k[0])), sorszam.get(IDX.szakasz.get(j.k.at(-1)))] : null;
const ismert = b => b.javitas.t === 'uzenet' || (b.javitas.k || []).length > 0 && b.javitas.k.every(k => (b.javitas.t === 'szakaszok' ? IDX.szakasz : IDX.allomas).has(k));
function kartya(b) {
  const j = b.javitas, en = velemenyem(b), jo = [...(b.szakerto ? [b.nev] : []), ...b.szavazatok.filter(x => x.igen).map(x => x.nev)], nem = b.szavazatok.filter(x => !x.igen), nyitott = b.allapot === 'uj' || b.allapot === 'vitas';
  const f = j.t === 'szakaszok' ? 'szakasz' : j.t === 'allomasok' ? 'allomas' : '', sz = helyeJ(j);
  const sors = b.allapot === 'elfogadva' ? '<p class="sors jo">Elfogadva. Szakember által ellenőrzött adatként kerül a térképre.</p>' : b.allapot === 'elutasitva' ? '<p class="sors rossz">Elvetve. A térképen marad a régi adat.</p>' : '';
  return `<div class="val ell" data-id="${esc(b.id)}" ${sz ? `data-a="${sz[0]}" data-b="${sz[1]}"` : f ? `data-all="${esc(j.k[0])}"` : ''}>${f ? fajta(f, b.pelda ? 'példa' : '') : ''}<div class="mi">${leirasHtml(j)}</div>
    <p class="kik"><span>Beküldte: ${esc(b.nev)}${b.szakerto ? '' : ' (nincs meghívója)'}</span>${jo.length ? `<span class="jo">✓ Jónak látja: ${esc(jo.join(', '))}</span>` : ''}${nem.map(x => `<span class="rossz">✕ ${esc(x.nev)}: ${esc(x.miert)}</span>`).join('')}</p>${sors}
    ${!nyitott ? '' : b.sajat ? '<p class="halk">Ezt te küldted be, másnak kell megnéznie.</p>' : en ? '<p><button class="lk" data-t="szavaz" data-v="vissza">Meggondoltam magam</button></p>'
      : j.t === 'uzenet' ? '<p>Ha tudod, javítsd ki a szerkesztőben, aztán jelöld késznek.</p><div class="sorb"><button class="fo" data-t="szavaz" data-v="igen">Elintéztem</button></div>'
      : `<div class="sorb"><button class="fo" data-t="szavaz" data-v="igen">Igen, ez jó</button><button data-t="nemjo">Szerintem nem jó</button></div><form hidden><label><span>Miért? Mi a jó adat, és honnan tudod?</span><textarea rows="3" maxlength="600"></textarea></label><p class="ert rossz" role="alert"></p><div class="sorb"><button class="fo">Elküldöm</button></div></form>`}
    ${j.m === 'hely' ? `<a href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(j.e.split(', ')[0])}&mlon=${encodeURIComponent(j.e.split(', ')[1])}#map=16/${esc(j.e.replace(', ', '/'))}" target="_blank" rel="noopener">Az új hely megnyitása térképen</a>` : ''}${sz || f && helye(j.k[0]) ? '<button class="lk" data-t="odavisz">Megmutatom a térképen</button>' : ''}</div>`;
}
function postaRajz() { if (nez.v === 'ellenor') mutat(nez, true); else if (nez.v === 'javitasaim' && !J.length) mutat(nez, true); else fejlec(); }
async function postaTolt() {
  if (!Postalada.el) postaHiba = 'Az egymás ellenőrzése még nincs bekapcsolva.';
  else if (!Postalada.kod) postaHiba = 'Az ellenőrzéshez személyes meghívó link kell. Kérd a térkép gazdájától. Javítást enélkül is beküldhetsz.';
  else try {
    peldakat();
    const v = await Postalada.kuld({ muvelet: 'ellenorzes' });
    POSTA = v.lista.filter(ismert); if (v.en) ir_nev(v.en);
  } catch (h) { console.error(h); postaHiba = 'Most nem sikerült betölteni a javításokat. (' + h.message + ')'; }
  postaRajz();
}
const ir_nev = n => localStorage.setItem('vtt-szerkeszto-nev', n);
async function szavaz(id, igen, miert) {
  try { POSTA = (await Postalada.kuld({ muvelet: 'szavaz', id, igen, miert })).lista.filter(ismert); postaRajz(); const all = POSTA.find(b => b.id === id)?.allapot; uzen(igen === null ? 'Visszavontuk a véleményedet.' : all === 'elfogadva' ? 'Köszönjük, ezzel elfogadtátok!' : 'Köszönjük, rögzítettük.'); }
  catch (h) { console.error(h); uzen('Nem sikerült elküldeni: ' + h.message); }
}
/* Előnézet: négy példa a valódi nyitott kérdésekből, kitalált nevekkel */
function peldakat() {
  if (!Postalada.proba) return;
  const q = KERD.filter(q => q.m === 'nyitas' && q.o.some(o => o.ertek && !azonosDatum(o.ertek, q.most))).slice(0, 3), a = T.allomasok.find(a => a.nev === 'Kőérberek') || T.allomasok[0];
  const szak = (q, x) => { const o = q.o.find(o => o.ertek && !azonosDatum(o.ertek, q.most)); return { ...x, javitas: { t: 'szakaszok', k: kulcsai(q.a, q.b), m: q.m, e: o.ertek, r: q.most, f: o.forrasok.map(f => f.nev).join('; ') || 'saját gyűjtés' } }; };
  const P = 'Példa Péter', M = 'Minta Mária', l = [];
  if (q[0]) l.push(szak(q[0], { nev: P, szakerto: true, szavazatok: [] }));
  l.push({ nev: 'Kiss Olvasó', szakerto: false, szavazatok: [{ nev: M, igen: true }], javitas: { t: 'allomasok', k: [a.allomas_id], m: 'tipus', e: 'megállóhely', r: a.tipus, f: 'helyszíni bejárás' } });
  if (q[1]) l.push(szak(q[1], { nev: P, szakerto: true, szavazatok: [{ nev: M, igen: false, miert: 'Az én könyvemben a korábbi dátum van.' }] }));
  if (q[2]) l.push(szak(q[2], { nev: M, szakerto: true, szavazatok: [{ nev: P, igen: true }] }));
  Postalada.peldak(l.map((x, i) => ({ id: 'pelda-' + (i + 1), pelda: true, ido: new Date().toISOString(), allapot: javitasAllapota(x.szakerto, x.szavazatok), ...x })));
}

const LAPOK = {
  lista: () => `${localStorage.getItem('vtt-szerk-bevezeto') ? '' : `<div class="bev"><h3>Így működik</h3><ol class="lepes"><li>Keresd meg a vonalat, amelyikhez értesz.</li><li>Javítsd, ami hibás, és jelöld meg, ami jó.</li><li>Küldd be. Ha egy másik szakember is jónak látja, kikerül a térképre.</li></ol><button data-t="ertem">Értem</button></div>`}
    <div class="szf">${keresoMezo('ker', SZU.q, 'Vonal száma, neve vagy állomás')}<div id="allsz"></div></div>
    <div class="tobb"><button data-t="nyit" aria-expanded="${SZU.nyitva}" aria-controls="reszl">${CSUSZKA}További szűrők<b id="szdb"></b></button>
      <label><span>Sorrend</span><select id="rend" aria-label="Sorrend">${[['szam', 'Vonalszám'], ['gond', 'Legtöbb gond'], ['kesz', 'Legtöbb ellenőrzött']].map(([k, t]) => `<option value="${k}" ${SZU.rend === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
    <div id="reszl" ${SZU.nyitva ? '' : 'hidden'}>
      ${valto('szu', 'hol', [['', 'Mindenhol'], ['itthon', 'Magyarország'], ['kint', 'Csak határon túl']], SZU.hol, 'Hol van')}
      ${valto('szu', 'fajta', [['', 'Minden vasút'], ['nagy', 'Nagyvasút'], ['kis', 'Kisvasút']], SZU.fajta, 'Milyen vasút')}
      ${valto('szu', 'uzem', [['', 'Mind'], ['jarhato', 'Ma is járható'], ['zart', 'Bezárt']], SZU.uzem, 'Jár-e még')}
      <label><span class="cim">Olyan adat is van róla, amit</span><select id="szer">${[['', 'bárki, bármiből vett'], ['ai', 'az AI keresett'], ['konyv', 'gép olvasott ki könyvből'], ['gyujtes', 'kézzel gyűjtöttek'], ['becsult', 'csak becsültünk'], ['ember', 'szakember ellenőrzött']].map(([k, t]) => `<option value="${k}" ${SZU.er === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="pipa"><input type="checkbox" id="szlat" ${SZU.lat ? 'checked' : ''}>Csak ami a térképen most látszik</label></div>
    <div class="talalat"><span id="tdb" aria-live="polite"></span><button class="lk" data-t="torolsz" id="torolsz">Szűrők törlése</button></div><div id="vl" class="vlista"></div>
    <p style="margin-top:20px">${uzenetGomb}</p>`,
  teendok: () => {
    const mi = { ket: 'Ezeknél a szakaszoknál a források két különböző dátumot mondanak. Válaszd ki a jót.', hiany: 'Ezeknél a szakaszoknál nem tudjuk, mikor nyíltak meg. Ha tudod, írd be.', hely: 'Ezeknek az állomásoknak a helyét csak becsültük. Ha tudod, hol voltak, mutasd meg a térképen.' };
    return `<h2>Itt kell segítség</h2><div class="szurok" role="group" aria-label="Milyen teendő">${Object.entries(TEENDO).map(([k, t]) => `<button data-t="mit" data-k="${k}" aria-pressed="${k === TSZ.mit}">${IKON[k === 'hely' ? 'hely' : 'ido']}${t} <span>${k === 'ket' ? nyitottKerdesek().length : k === 'hiany' ? hianyzok().length : OSSZ.hely}</span></button>`).join('')}</div>
      <p style="margin-top:14px">${mi[TSZ.mit]}</p>
      <div class="szf">${keresoMezo('tq', TSZ.q, 'Szűkítés vonalra vagy állomásra')}<div class="szurok">
        ${TSZ.mit === 'ket' ? [['nyitas', 'Megnyitás'], ['villamositas', 'Villamosítás'], ['bezarasok', 'Bezárás']].filter(([k]) => KERD.some(q => q.m === k)).map(([k, t]) => `<button data-t="tmezo" data-k="${k}" aria-pressed="${TSZ.m === k}">${t}</button>`).join('') : ''}
        <button data-t="tkapcs" data-k="hu" aria-pressed="${TSZ.hu}">Magyarország</button><button data-t="tkapcs" data-k="lat" aria-pressed="${TSZ.lat}">Ami a térképen látszik</button></div></div>
      <div class="talalat"><span id="tdb" aria-live="polite"></span><button class="lk" data-t="ttorol" id="torolsz">Szűrők törlése</button></div><ul id="tl" class="tlista"></ul>`;
  },
  ellenor: () => {
    const fej = `<h2>Szerinted is jó?</h2><p>Ezeket a javításokat más szakemberek küldték be. Ha ketten jónak látjátok, bekerül a térképbe.</p>`;
    if (postaHiba) return fej + `<p class="info">${esc(postaHiba)}</p>`;
    if (!POSTA) return fej + '<p>Betöltés…</p>';
    const cs = { ram: ['Rád vár', POSTA.filter(ramVar)], vita: ['Vita van róla', POSTA.filter(b => b.allapot === 'vitas')], mas: ['Másra vár', POSTA.filter(b => b.allapot === 'uj' && !ramVar(b))], kesz: ['Eldőlt', POSTA.filter(b => /elfogadva|elutasitva/.test(b.allapot))] };
    if (!cs[ellSz]) ellSz = 'ram';
    return fej + (Postalada.proba ? '<p class="info"><b>Ez próba.</b> A nevek és a vélemények kitaláltak. Nyugodtan nyomkodd, a térkép nem változik tőle.</p>' : '')
      + szurok('ellsz', Object.entries(cs).map(([k, [t, l]]) => [k, t, l.length]), ellSz) + (cs[ellSz][1].map(kartya).join('') || `<p class="ures">${ellSz === 'ram' ? 'Most semmi sem vár rád.' : 'Ilyen most nincs.'}</p>`);
  },
  vonal: n => {
    const v = IDX.vonal.get(n.id), o = VALL.get(n.id), l = reszek(n.id), gondos = o.ido + o.hely;
    if (!gondos) n.sz = 'mind'; else if (o[n.sz] === 0) n.sz = 'gond';      // elfogyott, amire szűrt
    const sz = n.sz ||= 'gond', kellI = sz !== 'hely', kellH = sz !== 'ido', mind = sz === 'mind';
    const sajat = g => J.some(j => j.t === 'szakaszok' && j.k.some(k => { const i = sorszam.get(IDX.szakasz.get(k)); return i >= g.a && i <= g.b; }));
    let ki = '', kihagyott = 0;
    const rendben = () => { if (kihagyott) ki += `<li class="koz">közben ${kihagyott} állomás, itt nincs teendő</li>`; kihagyott = 0; };
    const pont = id => {
      const g = kellH && helyGond(id);
      if (!mind && !g) return void kihagyott++;
      rendben();
      ki += `<li class="al${g ? ' gond' : ''}"><button class="lk" data-t="allomas" data-id="${esc(id)}">${esc(nevE(id))}</button>${g ? `<span class="gsz">${IKON.hely}${helye(id) ? 'csak becsült a helye' : 'nincs a térképen'}</span><button class="kicsi" data-t="hely" data-id="${esc(id)}">Megmutatom, hol van</button>` : ''}</li>`;
    };
    l.forEach((g, k) => {
      const s = S[g.a], gi = kellI && IDOGOND.slice(g.a, g.b + 1).find(Boolean), q = gi === 'kerdeses' && kerdese(g.a, g.b), z = zarva(s);
      if (!k || S[l[k - 1].b].hova_id !== s.honnan_id) pont(s.honnan_id);
      if (mind || gi) {
        rendben();
        ki += `<li class="${!s.nyitas ? 'hi' : s.elbontas ? 'el' : z ? 'za' : s.villamositas && s.villamositas !== 'nem' ? 'vi' : ''}"><button class="${gi ? 'gond' : ''}" ${q ? `data-t="kerdes" data-kid="${esc(q.id)}" data-a="${q.a}" data-b="${q.b}"` : `data-t="resz" data-a="${g.a}" data-b="${g.b}"`}>${mind ? '' : `<b>${esc(q ? resz(q.a, q.b) : resz(g.a, g.b))}</b>`}
          ${gi ? `<span class="gsz">${IKON.ido}${q ? 'Két dátum közül kell választani' : 'Hiányzik, mikor nyílt meg'}</span>` : ''}${s.nyitas ? `<strong>Megnyílt: ${esc(szepDatum(s.nyitas))}</strong>` : ''}${s.villamositas && s.villamositas !== 'nem' ? `<span>Villamosítva: ${esc(szepDatum(s.villamositas))}</span>` : ''}${s.bezarasok ? `<span>${zarva({ bezarasok: s.bezarasok }) ? 'Bezárás' : 'Szünetelt'}: ${esc(szepIdo(s.bezarasok))}</span>` : ''}${s.elbontas ? `<span>Elbontva: ${esc(szepDatum(s.elbontas))}</span>` : ''}${sajat(g) ? '<em>✓ javítottad vagy megerősítetted</em>' : ''}</button></li>`;
      }
      for (let i = g.a; i <= g.b; i++) pont(S[i].hova_id);
    });
    rendben();
    const db = (IDX.vonalAllomasai.get(n.id) || []).length;
    return `${fajta('vonal', esc(v.vonal_szam) + '. számú')}<h2>${esc(vonalNev(v))}</h2>${sav(o)}
      ${gondos ? szurok('vonalsz', [...(gondos ? [['gond', 'Ahol gond van', gondos]] : []), ...(o.ido ? [['ido', 'Időpont', o.ido]] : []), ...(o.hely ? [['hely', 'Hely', o.hely]] : []), ['mind', 'Minden állomás', db]], sz) : ''}
      ${gondos ? '' : `<p class="info" style="margin-top:18px">${IKON.jo} Ezen a vonalon nem tudunk hibáról. Ha látod, hogy egy dátum jó, kattints a szakaszra, és erősítsd meg.</p>`}<ol class="sin${mind ? '' : ' szurt'}">${ki}</ol>`;
  },
  resz: n => { const v = vonal(n.a); return `${fajta('szakasz')}<h2>${esc(resz(n.a, n.b))}</h2><button class="lk" data-t="vonal" data-id="${esc(v.vonal_szam)}">${esc(vonalTeljes(v))}</button>
    <dl>${MEZOK.map(m => { const x = szep(m, S[n.a][m]); const e = x && eredete(n.a, m), k = KULCS.szakaszok(SZ[n.a]), sj = sajatKulcs.has(m + '|' + k); return adatSor(MEZONEV[m], x, m === 'nyitas' ? 'hiányzik' : 'nincs adat', joGomb(m, k, x, `data-a="${n.a}" data-b="${n.b}"`, e) + `<button data-t="szerk" data-a="${n.a}" data-b="${n.b}" data-m="${m}" aria-label="${MEZONEV[m]} javítása">${x ? 'Javítom' : 'Beírom'}</button>`, e && !sj ? VTT_EREDET.nev(e) : ''); }).join('')}</dl><p>${uzenetGomb}</p>`; },
  szerk: n => {
    const allomas = n.id != null, r = allomas ? A.get(n.id)[n.m] || '' : S[n.a][n.m] || '';
    const cim = allomas ? esc(nevE(n.id)) : esc(vonal(n.a).vonal_nev), u = n.m === 'bezarasok' && r ? idoszakok(r).at(-1) : { a: r === 'nem' ? '' : r, b: '' };
    const kerdo = x => x.replace('?', ''), ossz = [];
    if (!allomas) { const [x, y] = TAR_V.get(SZ[n.a].vonal_szam); for (let i = x; i <= y; i++) ossz.push(i); }
    const szoveges = n.m === 'nev', tipus = n.m === 'tipus';
    return `${fajta(allomas ? 'allomas' : 'szakasz')}<h2>${KERDES[n.m]}</h2><p>${allomas ? cim : `<b>${esc(resz(n.a, n.b))}</b><br>${cim}`}<br>Most ez szerepel: <b>${esc(szep(n.m, r) || (n.m === 'allomas_nyitas' ? 'a vonallal együtt nyílt' : 'nincs adat'))}</b></p><form id="urlap" novalidate>
      ${tipus ? `<label><span>Fajtája</span><select id="d1">${[...new Set([r, ...VALASZTHATO])].filter(Boolean).map(t => `<option>${esc(t)}</option>`).join('')}</select></label>`
        : szoveges ? `<label><span>A helyes név</span><input id="d1" autocomplete="off" maxlength="120" value="${esc(r)}"></label>`
        : `<div id="datumok" class="racs">${datumMezo(n.m === 'bezarasok' ? 'Mikortól volt zárva?' : 'A helyes dátum', kerdo(u.a))}
          ${n.m === 'bezarasok' ? `<div><span class="cim">Megnyílt újra?</span><label class="pipa"><input type="radio" name="ujra" value="n" ${u.b ? '' : 'checked'}>Nem, azóta is zárva van</label><label class="pipa"><input type="radio" name="ujra" value="i" ${u.b ? 'checked' : ''}>Igen, ekkor:</label><input id="d2" aria-label="Újranyitás dátuma" autocomplete="off" value="${esc(kerdo(u.b))}"><p class="ert" id="e2" aria-live="polite"></p>${r.includes('|') ? '<p class="halk">Ez az utolsó időszak. A korábbiak megmaradnak.</p>' : ''}</div>` : ''}
          <label class="pipa"><input type="checkbox" id="biz" ${/\?/.test(u.a) ? 'checked' : ''}>Nem vagyok benne biztos</label></div>
          ${r && n.m !== 'nyitas' ? `<label class="pipa"><input type="checkbox" id="teves">${n.m === 'allomas_nyitas' ? 'Téves adat: a vonallal együtt nyílt' : 'Téves adat: ilyen nem történt'}</label>` : ''}`}
      ${allomas ? '' : `<div><span class="cim">Melyik szakaszra igaz?</span><div class="ket"><label>Innen<select id="tol">${ossz.map(i => `<option value="${i}" ${i === n.a ? 'selected' : ''}>${esc(nevE(S[i].honnan_id))}</option>`).join('')}</select></label><label>Eddig<select id="ig">${ossz.map(i => `<option value="${i}" ${i === n.b ? 'selected' : ''}>${esc(nevE(S[i].hova_id))}</option>`).join('')}</select></label></div></div><p class="info" id="kozos" hidden></p>`}
      ${forrasSor()}${lezaro}</form>`;
  },
  kerdes: n => {
    const q = kerdesE(n);
    if (!q) return `<h2>${nyitottKerdesek().length ? 'Ebben a szűrésben mindet eldöntötted' : 'Minden kérdést eldöntöttetek'}</h2><p>Köszönjük! A válaszaidat a Javításaim fülön tudod beküldeni.</p>`;
    const kesz = KERD.length - nyitottKerdesek().length;
    const TOLTELEK = /A szakasz másik végállomásának dátuma\.|Másik lehetséges dátum, jobban alátámasztott\./g;
    const jegyzet = [...new Set(q.o.map(o => o.indoklas.replace(TOLTELEK, '').trim()).filter(Boolean))].join(' ').replace(/\.\.$/, '.');
    return `<p class="halk szoros">${kesz} eldöntve, összesen ${KERD.length} kérdés</p><div class="mer"><i style="width:${100 * kesz / KERD.length}%"></i></div>
      ${fajta('szakasz')}<h2>${KERDES[q.m]}</h2><p><b>${esc(resz(q.a, q.b))}</b><br>${esc(vonal(q.a).vonal_nev)}</p>${jegyzet ? `<p class="info">${esc(jegyzet)}</p>` : ''}
      ${q.o.map((o, k) => `<div class="val"><span class="halk">${azonosDatum(o.ertek, q.most) ? 'Most ez van a térképen' : o.eredet === 'ai_kereses' ? 'Az interneten talált adat' : o.eredet === 'irodalom' ? 'Könyvben talált adat' : 'Másik korábbi adatunk'}</span><b>${esc(szep(q.m, o.ertek) || (q.m === 'bezarasok' ? 'nem volt zárva' : 'nincs dátum'))}</b>${/jobban alátámasztott\.$/.test(o.indoklas) && !o.indoklas.replace(TOLTELEK, '').trim() ? '<p class="jobb">Ezt több forrás támasztja alá</p>' : ''}<p>${o.forrasok.length ? 'Forrás: ' + o.forrasok.map(f => /^https?:/.test(f.link) ? `<a href="${esc(f.link)}" target="_blank" rel="noopener">${esc(f.nev)}</a>` : esc(f.nev)).join(', ') : 'Nincs hozzá forrásunk.'}</p><button class="fo" data-t="valaszt" data-k="${k}">Ez a helyes</button></div>`).join('')}
      <div class="sorb"><button data-t="szerk" data-a="${q.a}" data-b="${q.b}" data-m="${q.m}" data-q="1">Egyik sem, beírom</button><button data-t="kihagy">Nem tudom, következő</button></div>`;
  },
  allomas: n => {
    const a = A.get(n.id), v = [...new Set((IDX.allomasVonalai.get(n.id) || []).map(x => x.vonal_szam))].map(x => IDX.vonal.get(x)).filter(Boolean);
    const g = (m, sz = 'Javítom') => `<button data-t="${m === 'hely' ? 'hely' : 'szerk'}" data-m="${m}" data-id="${esc(n.id)}" aria-label="${MEZONEV[m]} javítása">${sz}</button>`;
    return `${fajta('allomas')}<h2>${esc(a.nev)}</h2><p>${v.map(x => `<button class="lk" data-t="vonal" data-id="${esc(x.vonal_szam)}">${esc(vonalTeljes(x))}</button>`).join('<br>')}</p><dl>
      ${adatSor('Neve', a.nev, '', g('nev'))}${adatSor('Fajtája', a.tipus === '&nbsp' ? '' : a.tipus, 'nincs adat', g('tipus'))}${adatSor('Megnyitás', szep('nyitas', a.allomas_nyitas), 'a vonallal együtt nyílt', g('allomas_nyitas'))}
      ${adatSor('Bezárás', szep('bezarasok', a.bezarasok), 'nincs adat', g('bezarasok', a.bezarasok ? 'Javítom' : 'Beírom'))}${adatSor('Helye', !helye(n.id) ? '' : helyGond(n.id) ? 'csak becsült' : 'megvan a térképen', 'nincs a térképen', map ? joGomb('hely', n.id, helye(n.id), `data-id="${esc(n.id)}"`, helyEredet(n.id)) + g('hely', helye(n.id) ? 'Máshol van' : 'Megmutatom') : '', sajatKulcs.has('hely|' + n.id) ? '' : VTT_EREDET.nev(helyEredet(n.id)))}</dl><p>${uzenetGomb}</p>`;
  },
  uzenet: n => `<h2>Mit szeretnél jelezni?</h2><p>${n.targy ? 'Erről: <b>' + esc(n.targy) + '</b>. ' : ''}Írd le a saját szavaiddal, például ha hiányzik egy állomás vagy egy egész vonal.</p><form id="urlap" novalidate><label><span>Üzenet</span><textarea id="d1" rows="6" maxlength="3000"></textarea></label>${forrasSor()}${lezaro}</form>`,
  javitasaim: () => {
    const be = (POSTA || []).filter(b => b.sajat);
    return (!J.length ? `<h2>Nincs beküldendő javítás</h2><p>Amit javítasz vagy jónak jelölsz, itt gyűlik össze, és egyszerre küldheted be.</p>` : `<h2>Ezeket javítottad</h2><p>Nézd át, aztán küldd be. Egy másik szakember is megnézi, és ha ő is jónak látja, kikerül a térképre.</p><ul class="jav">${J.map((j, k) => { const sz = helyeJ(j); return `<li ${sz ? `data-t="odavisz" data-a="${sz[0]}" data-b="${sz[1]}"` : j.t === 'allomasok' ? `data-t="odavisz" data-all="${esc(j.k[0])}"` : ''}><div>${leirasHtml(j)}</div><button class="lk" data-t="torol" data-k="${k}">Elvetem</button></li>`; }).join('')}</ul>
    <form id="urlap" novalidate><label><span>A neved</span><input id="nev" autocomplete="name" maxlength="80" value="${esc(localStorage.getItem('vtt-szerkeszto-nev') || '')}"></label><p class="halk szoros">Ha a javítás bekerül, a neved a forrás mellé kerül, és nyilvánosan is olvasható lesz.</p><p class="ert rossz" id="baj" role="alert"></p><button class="fo" id="kuldes">Beküldöm (${J.length} javítás)</button></form>`)
      + (be.length ? `<h3>Amit már beküldtél</h3><ul class="jav">${be.map(b => `<li><div>${leirasHtml(b.javitas)}</div>${{ elfogadva: '<span class="allp jo">Elfogadva</span>', elutasitva: '<span class="allp rossz">Elvetve</span>', vitas: '<span class="allp rossz">Vita van róla</span>' }[b.allapot] || '<span class="allp">Másra vár</span>'}</li>`).join('')}</ul>` : '');
  },
  kesz: n => `<h2>Köszönjük, ${esc(n.nev)}!</h2><p>${n.db} javításod megérkezett. Ha egy másik szakember is jónak látja, megjelenik a térképen.</p>${Postalada.proba ? '<p class="info">Ez az előnézet: a javítás csak ebben a böngészőben látszik.</p>' : ''}<div class="sorb"><button class="fo" data-t="ellenor">Megnézem mások javításait</button><button data-t="lista">Tovább a vonalakhoz</button></div>`,
};
const targya = j => j.t === 'uzenet' ? j.targy || 'Üzenet' : j.t === 'allomasok' ? allomasNev(j.k[0]) : (([, a], [, , b]) => allomasNev(a) + ' – ' + allomasNev(b))(j.k[0].split('|'), j.k.at(-1).split('|'));
const vonala = j => j.t === 'szakaszok' ? IDX.vonal.get(j.k[0].split('|')[0])?.vonal_nev || '' : '';
function leirasHtml(j) {
  if (j.t === 'uzenet') return `<b>${esc(targya(j))}</b><br>${esc(j.e)}${j.f ? `<br><span class="halk">Forrás: ${esc(j.f)}</span>` : ''}`;
  const uj = esc(szep(j.m, j.e) || 'nincs'), regi = esc(szep(j.m, j.r) || 'nincs adat');
  return `<b>${esc(targya(j))}</b>${vonala(j) ? `<br><span class="halk">${esc(vonala(j))}</span>` : ''}<br>${MEZONEV[j.m]}: ${j.m === 'hely' ? j.e === j.r ? '<b>a mostani helye jó</b>' : 'áthelyezve a térképen' : j.e === j.r ? `<b>${uj}</b>, megerősítve` : `<s>${regi}</s> helyett <b>${uj}</b>`}<br><span class="halk">Forrás: ${esc(j.f.replace(/(\S) https?:\/\/[^\s;]+/g, '$1'))}</span>`;
}
const leiras = j => [targya(j), vonala(j), j.t === 'uzenet' ? j.e : MEZONEV[j.m] + ': ' + (szep(j.m, j.r) || 'nincs adat') + ' helyett ' + (szep(j.m, j.e) || 'nincs')].filter(Boolean).join(' · ');

function datumFigyel(be, ki) {
  const f = () => { const v = $(be).value.trim(), x = ertelmez(v); $(ki).textContent = !v ? '' : x ? 'Így értjük: ' + szepDatum(x) : 'Ezt nem értjük dátumnak. Írd például így: 1884. július 15.'; $(ki).classList.toggle('rossz', !!v && !x); };
  $(be).addEventListener('input', f); f();
}
/* A megnyitott kérdés; ha már eldőlt, a szűrésben utána következő */
let ellSz = 'ram';
function kerdesE(n, kovetkezo) {
  const l = nyitottKerdesek(), q = !kovetkezo && l.find(q => q.id === n.kid); if (q) return q;
  const i = KERD.findIndex(q => q.id === n.kid), t = teendok('ket'), uj = t.find(q => KERD.indexOf(q) > i) || t.find(q => q.id !== n.kid);
  if (uj) n.kid = uj.id; return uj;
}
const baj = t => { $('#baj').textContent = t; $('#baj').scrollIntoView({ block: 'nearest' }); };
const UTANA = {
  lista(n, helyben) {
    kiemelt?.clearLayers();
    const rajz = () => {
      const alap = listaAlap(), l = listaRend(alap.filter(v => gondAll(v, SZU.all))), q = norm(SZU.q.trim()), al = SZU.all === 'mind' && !szuroDb() ? allomasKeres(q, 5) : [];
      $('#allsz').innerHTML = szurok('listasz', [['mind', 'Mind'], ['ido', 'Időpont'], ['hely', 'Hely'], ['jo', 'Nincs gond']].map(([k, t]) => [k, t, alap.filter(v => gondAll(v, k)).length]), SZU.all);
      const db = szuroDb(); $('#szdb').hidden = !db; $('#szdb').textContent = db; $('#torolsz').hidden = !szurve();
      $('#tdb').textContent = szurve() ? l.length + ' vonal (összesen ' + VON.length + ')' : VON.length + ' vonal';
      $('#vl').innerHTML = al.map(a => `<button class="all" data-t="allomas" data-id="${esc(a.allomas_id)}">${jelkep('allomas')}<strong>${esc(a.nev)}</strong><span class="halk">állomás</span></button>`).join('')
        + l.map(v => { const o = VALL.get(v.vonal_szam); return `<button data-t="vonal" data-id="${esc(v.vonal_szam)}" ${SZU.all === 'ido' || SZU.all === 'hely' ? `data-sz="${SZU.all}"` : ''}><u>${esc(v.vonal_szam)}</u><span><strong>${esc(vonalNev(v))}</strong>${sav(o, true)}</span><span class="gjk">${gondJel(o)}</span></button>`; }).join('')
        || '<p class="ures">Nincs ilyen vonal. Próbáld rövidebben, vagy törölj egy szűrőt.</p>';
    };
    n.frissit = () => { rajz(); const regi = fokusz; fokusz = fokuszE(n); if (fokusz || regi) szinez(); };
    let ora;
    $('#ker').oninput = () => { SZU.q = $('#ker').value; clearTimeout(ora); ora = setTimeout(() => nez === n && n.frissit(), 120); };
    $('#ker').onkeydown = ev => { if (ev.key !== 'Enter') return; clearTimeout(ora); rajz(); const p = norm(SZU.q.trim()); ([...$('#vl').children].find(b => norm(b.dataset.id || '') === p) || $('#vl button'))?.click(); };
    $('#rend').onchange = () => { SZU.rend = $('#rend').value; rajz(); };
    $('#szer').onchange = () => { SZU.er = $('#szer').value; n.frissit(); }; $('#szlat').onchange = () => { SZU.lat = $('#szlat').checked; n.frissit(); };
    rajz();
  },
  teendok(n) {
    const rajz = () => {
      const l = teendok(), hiv = TSZ.mit === 'hely', van = TSZ.q.trim() || TSZ.hu || TSZ.lat || TSZ.mit === 'ket' && TSZ.m;
      $('#tdb').textContent = l.length + (hiv ? ' állomás' : ' szakasz'); $('#torolsz').hidden = !van;
      $('#tl').innerHTML = l.slice(0, TSZ.db).map(g => hiv ? `<li data-all="${esc(g)}"><div><strong><button class="lk" data-t="allomas" data-id="${esc(g)}">${esc(nevE(g))}</button></strong><span>${esc(vonalai(g).map(vonalTeljes).slice(0, 2).join('; '))}</span></div><button data-t="hely" data-id="${esc(g)}">Megmutatom</button></li>`
        : `<li data-a="${g.a}" data-b="${g.b}"><div><strong>${esc(resz(g.a, g.b))}</strong><span>${g.o ? `${esc(KERDES[g.m])} <em>${esc(valaszok(g))}?</em>` : 'Mikor nyílt meg?'}</span><span>${esc(vonal(g.a).vonal_nev)}</span></div>${g.o ? `<button data-t="kerdes" data-kid="${esc(g.id)}">Eldöntöm</button>` : `<button data-t="szerk" data-a="${g.a}" data-b="${g.b}" data-m="nyitas">Beírom</button>`}</li>`).join('')
        + (l.length > TSZ.db ? `<li><button class="meg" data-t="meg">Még ${Math.min(60, l.length - TSZ.db)} mutatása</button></li>` : '') || `<li>${van ? 'Ezekkel a szűrőkkel nincs találat.' : 'Itt már nincs teendő, köszönjük!'}</li>`;
      if (!map) return;
      kiemelt.clearLayers();
      if (hiv) for (const id of l) { const h = helye(id); if (h) L.circleMarker(h, { radius: 4, color: '#fff', weight: 1, fillColor: '#d3303d', fillOpacity: 1, interactive: false }).addTo(kiemelt); }
      else { const p = l.map(g => S.slice(g.a, g.b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1])).filter(x => x.length); if (p.length) L.polyline(p.flat(), { ...FENY, weight: 12, renderer: fenyVaszon }).addTo(kiemelt); }
    };
    let ora; $('#tq').oninput = () => { TSZ.q = $('#tq').value; TSZ.db = 60; clearTimeout(ora); ora = setTimeout(() => nez === n && rajz(), 120); };
    rajz();
  },
  ellenor: () => kiemelt?.clearLayers(),
  vonal(n, helyben) {
    const t = TAR_V.get(n.id); if (!t) return;
    kiemel(...t, helyben);
    if (map && n.sz !== 'ido') for (const x of IDX.vonalAllomasai.get(n.id) || []) if (A.has(x.allomas_id) && helyGond(x.allomas_id)) { const h = helye(x.allomas_id); if (h) L.circleMarker(h, { radius: 5, color: '#fff', weight: 1.5, fillColor: '#d3303d', fillOpacity: 1, interactive: false }).addTo(kiemelt); }
  },
  resz: (n, helyben) => kiemel(n.a, n.b, helyben),
  kerdes: n => { const q = kerdesE(n); if (q) kiemel(q.a, q.b); else kiemelt?.clearLayers(); },
  allomas(n, helyben) { if (!map) return; const h = helye(n.id); kiemelt.clearLayers(); if (h) { L.circleMarker(h, { pane: 'feny', renderer: fenyVaszon, radius: 20, stroke: false, fillColor: '#ffdd33', fillOpacity: .95, interactive: false }).addTo(kiemelt); L.circleMarker(h, { radius: 8, color: '#14181b', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false }).bindTooltip(esc(nevE(n.id)), { permanent: true, className: 'nev', direction: 'top', offset: [0, -8] }).addTo(kiemelt); if (!helyben) map.setView(h, Math.max(11, map.getZoom()), { animate: false }); } },
  szerk(n) {
    const allomas = n.id != null, datumos = !['nev', 'tipus'].includes(n.m);
    if (datumos) datumFigyel('#d1', '#e1');
    if ($('#d2')) { datumFigyel('#d2', '#e2'); $('#d2').addEventListener('input', () => { $('[name=ujra][value=i]').checked = true; }); }
    if ($('#teves')) $('#teves').onchange = () => { $('#datumok').hidden = $('#teves').checked; };
    const tart = () => { const a = +$('#tol').value, b = +$('#ig').value; return a <= b ? [a, b] : null; };
    if (!allomas) {
      const f = () => { const t = tart(); if (!t) return baj('Az „Eddig” állomás a vonalon előbb van, mint az „Innen”.'); baj(''); kiemel(...t); const v = masVonalak(...t); $('#kozos').hidden = !v.length; $('#kozos').textContent = 'Ezt a pályát más vonal is használja (' + v.join(', ') + '). Ott is kijavítjuk, neked nincs vele dolgod.'; };
      $('#tol').onchange = $('#ig').onchange = f; f();
    }
    $('#urlap').onsubmit = ev => {
      ev.preventDefault();
      const f = $('#forr').value.trim(), regi = allomas ? A.get(n.id)[n.m] || '' : S[n.a][n.m] || '', t = allomas ? null : tart();
      let e;
      if (!allomas && !t) return baj('Az „Eddig” állomás a vonalon előbb van, mint az „Innen”.');
      if (!datumos) { e = $('#d1').value.trim(); if (!e) return baj('Írd be a nevet.'); }
      else if ($('#teves')?.checked) e = n.m === 'bezarasok' ? idoszakIr(idoszakBont(regi).slice(0, -1)) : '';
      else {
        const biz = $('#biz').checked ? '?' : '', d = ertelmez($('#d1').value);
        if (!d) return baj('Írj be egy dátumot.');
        e = d + biz;
        if (n.m === 'bezarasok') {
          let v = '';
          if ($('[name=ujra]:checked').value === 'i') { v = ertelmez($('#d2').value); if (!v) return baj('Írd be, mikor nyílt meg újra.'); if (datumSzam(v) < datumSzam(d)) return baj('Az újranyitás nem lehet a bezárás előtt.'); v += biz; }
          e = [...regi.split('|').slice(0, -1).map(x => x.trim()), e + ' -' + (v ? ' ' + v : '')].join(' | ');
        }
        const ny = allomas ? '' : S[t[0]].nyitas;
        if (n.m !== 'nyitas' && ny && +d.slice(0, 4) < +ny.slice(0, 4)) return baj('Ez korábbi, mint a megnyitás (' + szepDatum(ny) + ').');
      }
      if (!f) return baj('Írd be, honnan tudod. Enélkül nem tudjuk elfogadni.');
      if (e === regi && (allomas || (t[0] === n.a && t[1] === n.b)) && !n.q && !datumos) return baj('Ez ugyanaz, mint ami most szerepel.');
      utolsoForras = f;
      javit({ t: allomas ? 'allomasok' : 'szakaszok', k: allomas ? [n.id] : kulcsai(...t), m: n.m, e, r: regi, f });
      const e1 = ut[hol - 1], e2 = ut[hol - 2];      // ugyanaz a szűrés, ugyanott a listában
      if (!allomas && !n.q && e1?.v === 'resz' && e2?.v === 'vonal') vissza(2); else vissza(1, e1 ? null : allomas ? { v: 'allomas', id: n.id } : { v: 'vonal', id: SZ[n.a].vonal_szam });
    };
  },
  uzenet(n) {
    $('#urlap').onsubmit = ev => { ev.preventDefault(); const e = $('#d1').value.trim(); if (!e) return baj('Írj ide valamit.'); javit({ t: 'uzenet', targy: n.targy || '', e, f: $('#forr').value.trim() }, 'Hozzáadtuk a beküldendőkhöz.'); vissza(); };
  },
  javitasaim() {
    kiemelt?.clearLayers();
    const u = $('#urlap'); if (!u) return;
    if (!Postalada.el) { $('#kuldes').disabled = true; baj('A beküldés még nincs bekapcsolva. A javításaid megmaradnak ezen a gépen.'); }
    u.onsubmit = async ev => {
      ev.preventDefault();
      const nev = $('#nev').value.trim(), g = $('#kuldes');
      if (!nev) return baj('Írd be a neved, hogy tudjuk, kitől jött.');
      localStorage.setItem('vtt-szerkeszto-nev', nev);
      const csomag = J.map(j => ({ ...j, leiras: leiras(j) }));
      const felirat = g.textContent; g.disabled = true; g.textContent = 'Küldés…';
      try {
        for (let i = 0; i < csomag.length; i += 50) await Postalada.kuld({ muvelet: 'bekuld', nev, javitasok: csomag.slice(i, i + 50) });
      } catch (h) { console.error(h); g.disabled = false; g.textContent = felirat; return baj('Most nem sikerült elküldeni, de a javításaid megmaradtak. Próbáld újra kicsit később. (' + h.message + ')'); }
      for (const j of csomag) if (j.t !== 'uzenet') for (const k of j.k) elkuldott.add(j.m + '|' + k);
      ir(KULDOTT, [...elkuldott]);
      KERD = KERD.filter(q => !elkuldott.has(q.m + '|' + KULCS.szakaszok(SZ[q.a])));
      J = J.filter(j => !csomag.some(c => c.id === j.id)); mentes();
      mutat({ v: 'kesz', nev, db: csomag.length }, true); postaTolt();
    };
  },
};
const TETT = {
  vissza: () => vissza(), lista: () => mutat({ v: 'lista' }),
  ertem: () => { kapcsolo('vtt-szerk-bevezeto', '1'); lap.querySelector('.bev').remove(); },
  nyit: (d, b) => { SZU.nyitva = !SZU.nyitva; $('#reszl').hidden = !SZU.nyitva; b.setAttribute('aria-expanded', SZU.nyitva); },
  listasz: d => { SZU.all = d.k; nez.frissit(); $(`#allsz [data-k=${d.k}]`).focus(); },
  szu: (d, b) => { SZU[d.m] = d.k; for (const x of b.parentNode.children) x.setAttribute('aria-pressed', x === b); nez.frissit(); },
  torolsz: () => { Object.assign(SZU, ALAPSZ); mutat(nez, true); },
  mit: d => { Object.assign(TSZ, { mit: d.k, db: 60 }); mutat(nez, true); $(`[data-t=mit][data-k=${d.k}]`).focus(); },
  tmezo: d => { TSZ.m = TSZ.m === d.k ? '' : d.k; TSZ.db = 60; mutat(nez, true); }, tkapcs: d => { TSZ[d.k] = !TSZ[d.k]; TSZ.db = 60; mutat(nez, true); },
  ttorol: () => { Object.assign(TSZ, ALAPT); mutat(nez, true); }, meg: () => { TSZ.db += 60; mutat(nez, true); },
  ellsz: d => { ellSz = d.k; mutat(nez, true); },
  vonalsz: d => { nez.sz = d.k; mutat(nez, true); },
  jo(d) {
    const f = 'saját ismeret alapján megerősítve';
    if (d.id != null) { const a = A.get(d.id), h = a.szelesseg + ', ' + a.hosszusag; javit({ t: 'allomasok', k: [d.id], m: 'hely', e: h, r: h, f }, 'Megjegyeztük, hogy ez jó.'); }
    else { const e = S[d.a][d.m]; javit({ t: 'szakaszok', k: kulcsai(+d.a, +d.b), m: d.m, e, r: e, f }, 'Megjegyeztük, hogy ez jó.'); }
    mutat(nez, true);
  },
  ellenor: () => { mutat({ v: 'ellenor' }); postaTolt(); },
  kerdes: d => mutat({ v: 'kerdes', kid: d.kid }),
  szavaz: (d, b) => szavaz(b.closest('.ell').dataset.id, d.v === 'vissza' ? null : true),
  nemjo: (d, b) => { const f = b.closest('.ell').querySelector('form'); b.parentNode.hidden = true; f.hidden = false; f.querySelector('textarea').focus(); },
  odavisz: (d, b) => { const x = b.closest('.ell, li').dataset; if (x.a) kiemel(+x.a, +x.b); else UTANA.allomas({ id: x.all }); },
  vonal: d => mutat({ v: 'vonal', id: d.id, sz: d.sz }), allomas: d => mutat({ v: 'allomas', id: d.id }), resz: d => mutat({ v: 'resz', a: +d.a, b: +d.b }),
  szerk: d => mutat(d.id != null ? { v: 'szerk', id: d.id, m: d.m } : { v: 'szerk', a: +d.a, b: +d.b, m: d.m, q: d.q }),
  uzenet: () => mutat({ v: 'uzenet', targy: nez.v === 'resz' ? resz(nez.a, nez.b) : nez.v === 'allomas' ? nevE(nez.id) : '' }),
  forras: () => { $('#forr').value = utolsoForras; }, hely: d => helyKezd(d.id),
  kihagy: () => { const q = kerdesE(nez, true); mutat({ v: 'kerdes', kid: q ? q.id : nez.kid }, true); },
  torol: d => { const [j] = J.splice(+d.k, 1); mentes(); mutat(nez, true); szol('Elvetettük a javítást.', () => { J.push(j); mentes(); mutat(nez, true); }); },
  valaszt(d) {
    const q = kerdesE(nez), o = q.o[d.k];
    javit({ t: 'szakaszok', k: kulcsai(q.a, q.b), m: q.m, e: o.ertek, r: q.most, f: o.forrasok.map(f => (f.nev + ' ' + f.link).trim()).join('; ') || 'a korábbi adatot helyesnek találta' }, 'Megjegyeztük a döntésed.');
    if (ut[hol - 1]?.v === 'vonal') vissza(); else mutat({ v: 'kerdes', kid: q.id }, true);
  },
};
lap.addEventListener('click', ev => { const b = ev.target.closest('[data-t]'); if (b) TETT[b.dataset.t](b.dataset, b); });
lap.addEventListener('submit', ev => {
  const k = ev.target.closest('.ell'); if (!k) return;
  ev.preventDefault();
  const m = ev.target.querySelector('textarea').value.trim();
  if (!m) return void (ev.target.querySelector('.ert').textContent = 'Írd le röviden, hogy a többiek is megértsék.');
  szavaz(k.dataset.id, false, m);
});
/* Rámutatás (vagy billentyűvel ráállás) a listákban: a térképen kiemelve, miről van szó */
const fenyMibol = b => { const d = b.dataset; return d.all || (d.t === 'allomas' || d.t === 'hely' ? d.id : d.t === 'vonal' ? [TAR_V.get(d.id)].filter(Boolean) : d.a ? [[+d.a, +d.b]] : null); };
let fenyElem = null;
const ramutat = ev => { const b = ev.target.closest('[data-t], .ell, .tlista li'), c = b && !b.dataset.a && !b.dataset.id && b.closest('.ell, .tlista li, .jav li') || b; if (c === fenyElem) return; fenyElem = c; fenyBe(c ? fenyMibol(c) : null); };
lap.addEventListener('mouseover', ramutat); lap.addEventListener('focusin', ramutat);
lap.addEventListener('mouseleave', () => { fenyElem = null; fenyBe(); });
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-ful]'); if (!b || !SZ.length) return;
  if (b.dataset.ful === 'lista' && nez.v === 'lista') lap.scrollTop = 0; else mutat({ v: b.dataset.ful });
  if (b.dataset.ful === 'ellenor') postaTolt();
});
$('#legi').onclick = () => map && legiFoto(!map.hasLayer(legi));
$('#nagy').onclick = () => map?.zoomIn(); $('#kicsi').onclick = () => map?.zoomOut();
$('#sugo').onclick = () => $('#sugoablak').showModal();
$('#sugoablak').onclick = ev => { if (ev.target === ev.currentTarget) ev.target.close(); };
$('#helymegse').onclick = helyVege;
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && hely) helyVege();
  if (ev.key === '/' && !ev.target.closest('input, textarea, select, dialog') && SZ.length) { ev.preventDefault(); if (nez.v !== 'lista') mutat({ v: 'lista' }); $('#ker').focus(); $('#ker').select(); }
});
$('#sugoablak .mik').innerHTML = `<li>${jelkep('szakasz')}<span><b>Szakasz</b>A vonal egy darabja két állomás között. Ennek van megnyitása, villamosítása, bezárása.</span></li><li>${jelkep('allomas')}<span><b>Állomás</b>Ennek neve, fajtája és helye van.</span></li><li>${jelkep('vonal')}<span><b>Vonal</b>Egy egész vasútvonal, sok szakaszból és állomásból.</span></li>`;
document.body.classList.toggle('elonezet', location.pathname.includes('/elonezet/'));
lap.addEventListener('scroll', () => lap.querySelector('.szf')?.classList.toggle('gorg', lap.scrollTop > 20));

// ---------- Indítás ----------
(async () => {
  try {
    const { eredeti } = await Tarolo.betolt();
    E = eredeti;
    for (const t of TABLAK) { EIDX[t] = new Map(E[t].sorok.map(r => [KULCS[t](r), r])); T[t] = E[t].sorok; }
    VTT_EREDET.valtozatok(...await Promise.all([Valtozatok.tabla('datum_valtozatok'), Valtozatok.tabla('valtozat_forrasok')]));
    indexel(); elokeszit(); szamol(); allapotok();
    const u = new URL(location.href);
    if (u.searchParams.get('kod')) Postalada.kod = u.searchParams.get('kod');
    if (u.searchParams.has('kod')) { u.searchParams.delete('kod'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); }      // a személyes kód ne maradjon a címsorban
    hol = history.state?.i || 0; nez = cimbol(); mutat(nez, true); postaTolt();
    try {   // a mai országhatár: azon túl szürkék a vonalak, mint a nyilvános térképen
      const gy = (await fetch('../adatok/magyarorszag_hatar.json').then(r => r.json())).gyuru;
      hu = (y, x) => { let be = false; for (let i = 0, j = gy.length - 1; i < gy.length; j = i++) if ((gy[i][1] > y) !== (gy[j][1] > y) && x < (gy[j][0] - gy[i][0]) * (y - gy[i][1]) / (gy[j][1] - gy[i][1]) + gy[i][0]) be = !be; return be; };
      ideHaza.clear();
    } catch (h) { console.warn('Az országhatár nem töltődött be', h); }
  } catch (h) { console.error(h); lap.innerHTML = '<p>Az adatok nem töltődtek be. Frissítsd az oldalt, vagy próbáld később.</p>'; return; }
  try { await leafletBetolt(); terkepIndit(); UTANA[nez.v]?.(nez); }
  catch (h) { console.error(h); $('#terkep').textContent = 'A térkép most nem tölthető be. A keresővel és a listákkal így is tudsz javítani.'; }
})();
}
