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
  const m = /^(\d{4})\.?(?:\s*[.\-\/ ]\s*([a-záéíóöőúüű]+|\d{1,2})\.?(?:\s*[.\-\/ ]\s*(\d{1,2})(?:\.|-?(?:[aeáé]n?|jén|i))?)?)?$/i.exec(sz.trim().replace(/\s+/g, ' '));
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
  SZ.forEach((s, i) => { for (const id of [s.honnan_id, s.hova_id]) ALLSZ.set(id, [...ALLSZ.get(id) || [], i]); });
  for (const m of MEZOK) {
    let u = null;
    SZ.forEach((s, i) => {
      if (szakembertol(s, m) || s.ellenorzes_allapot === 'ellenorzott' || !aiMastTalalt('szakaszok', s, m)) { u = null; return; }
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
/* A vonal száma mindig ugyanabban a keretben áll, bárhol említjük */
const vszam = sz => `<u class="vsz">${esc(sz)}</u>`;
const vonalJel = v => `<span class="vj">${vszam(v.vonal_szam)}<span>${esc(vonalNev(v))}</span></span>`;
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
const nyitottKerdesek = () => KERD.filter(q => !elkuldott.has(q.id) && !J.some(j => j.m === q.m && j.k?.includes(KULCS.szakaszok(SZ[q.a]))));
// Egy vonal részei: az egymás melletti, egyforma adatú szakaszok egyben
function reszek(vsz) {
  const ki = [], [a, b] = TAR_V.get(vsz) || [0, -1];
  for (let i = a; i <= b; i++) {
    const u = ki.at(-1), jel = MEZOK.map(m => S[i][m]).join('|');
    if (u && u.jel === jel && S[i - 1].hova_id === S[i].honnan_id) u.b = i; else ki.push({ a: i, b: i, jel });
  }
  return ki;
}
const hianyzok = () => VON.flatMap(v => reszek(v.vonal_szam)).filter(g => !S[g.a].nyitas && !elkuldott.has('nyitas|' + KULCS.szakaszok(SZ[g.a])));
function masVonalak(a, b) { return [...new Set(SZ.slice(a, b + 1).flatMap(s => kozosTarsai(s).map(x => x.vonal_szam)))].filter(v => v !== SZ[a].vonal_szam).sort(vonalSzamRendez); }

/* Visszavonás: minden szerkesztő lépés ide kerül, és a lépések újratöltés után is megmaradnak.
 * be: javítás született, ki: javítást elvetettél, szav: véleményt mondtál, kuld: beküldted a javításokat */
let LEPES = olvas('vtt-egyszeru-lepesek-v1'), UJRA = [], fordul = false;
function lepes(l) { LEPES.push(l); LEPES = LEPES.slice(-60); UJRA = []; ir('vtt-egyszeru-lepesek-v1', LEPES); }
const javCim = j => targya(j) + (j.t === 'uzenet' ? '' : ', ' + ADAT[adatE(j)].nev.toLowerCase());
function javit(j, uzenet = 'Megjegyeztük a javítást.') {
  j = { id: crypto.randomUUID(), ...j };
  J.push(j); lepes({ t: 'be', id: j.id, cim: javCim(j) }); mentes(); uzen(uzenet);
}
/* Több javítás egyetlen lépésként: egyszerre vonható vissza */
function javitTobb(l, cim, uzenet) {
  l = l.map(j => ({ id: crypto.randomUUID(), ...j }));
  J.push(...l); lepes({ t: 'beT', ids: l.map(j => j.id), cim }); mentes(); uzen(uzenet);
}
/* Megfordít egy lépést, és visszaadja az ellentettjét (ezzel lehet mégis megcsinálni) */
async function megfordit(l) {
  if (l.t === 'be') { const i = J.findIndex(x => x.id === l.id); if (i < 0) throw new Error('A javítás már nincs a listádon.'); const [j] = J.splice(i, 1); return { t: 'ki', j, i, cim: l.cim }; }
  if (l.t === 'ki') { J.splice(l.i, 0, l.j); return { t: 'be', id: l.j.id, cim: l.cim }; }
  if (l.t === 'beT') { const jav = J.filter(x => l.ids.includes(x.id)); if (!jav.length) throw new Error('A javítás már nincs a listádon.'); J = J.filter(x => !l.ids.includes(x.id)); return { t: 'kiT', jav, cim: l.cim }; }
  if (l.t === 'kiT') { J.push(...l.jav); return { t: 'beT', ids: l.jav.map(x => x.id), cim: l.cim }; }
  if (l.t === 'hbe') { const h = POSTA?.find(b => b.id === l.id)?.hozza?.find(h => h.id === l.hid); if (!h || !await hozza(l.id, 'hozzatorol', { hid: l.hid })) throw new Error('A hozzászólás már nincs meg.'); return { t: 'hki', id: l.id, h: { szoveg: h.szoveg, valasz: h.valasz }, cim: l.cim }; }
  if (l.t === 'hki') { const v = await hozza(l.id, 'hozzaszol', l.h); if (!v) throw new Error('Nem sikerült visszatenni.'); return { t: 'hbe', id: l.id, hid: v.hid, cim: l.cim }; }
  if (l.t === 'szav') {
    const e = velemenyem(POSTA?.find(b => b.id === l.id) || { szavazatok: [] });
    POSTA = (await Postalada.kuld({ muvelet: 'szavaz', id: l.id, igen: l.elozo ? l.elozo.igen : null, miert: l.elozo?.miert })).lista.filter(ismert);
    return { ...l, elozo: e ? { igen: e.igen, miert: e.miert } : l.mostani || null, mostani: l.elozo };
  }
  await Postalada.kuld({ muvelet: 'visszavon', idk: l.jav.map(j => j.id) });
  for (const j of l.jav) if (j.t !== 'uzenet') for (const k of j.k) elkuldott.delete(j.m + '|' + k);
  ir(KULDOTT, [...elkuldott]); J = [...l.jav, ...J]; postaTolt();
  return null;
}
async function visszavon(megis) {
  if (nez.v === 'szabo' && szVissza(nez, megis)) return;
  const honnan = megis ? UJRA : LEPES, l = honnan.at(-1); if (!l || fordul) return;
  fordul = true;
  try {
    const f = await megfordit(l); honnan.pop();
    if (f) (megis ? LEPES : UJRA).push(f); else if (!megis) UJRA = [];
    ir('vtt-egyszeru-lepesek-v1', LEPES); mentes(); uzen((megis ? 'Mégis megcsináltuk: ' : 'Visszavontuk: ') + l.cim);
    if (nez.v === 'kerdes') { const j = f?.j, id = j?.t === 'szakaszok' && j.m + '|' + j.k[0]; if (KERD.some(q => q.id === id)) nez.kid = id; }
    if (!['szerk', 'uzenet'].includes(nez.v)) mutat(nez.v === 'kesz' ? { v: 'javitasaim' } : nez, true);
  } catch (h) { console.error(h); honnan.pop();
    if (l.t === 'kuld') LEPES = LEPES.filter(x => !l.jav.some(j => j.id === (x.id || x.j?.id) || x.ids?.includes(j.id) || x.t === 'kiT' && x.jav.some(y => y.id === j.id)));      // ami már másnál van, annak a korábbi lépései sem fordíthatók vissza
    ir('vtt-egyszeru-lepesek-v1', LEPES); uzen('Ezt már nem lehet visszavonni. ' + h.message); }
  fordul = false; fejlec();
}
function mentes() { ir(TAR, J); szamol(); allapotok(); szinez(); fejlec(); }
/* A fülek számai, a beküldés sávja és a nagy szám a térképen */
function fejlec() {
  const v = varoRam() || 0, vsz = nyitottVonal(), o = vsz ? VALL.get(vsz) : OSSZ, n = o.baj + o.var + o.jo || 1, p = 100 * o.jo / n;
  $('#edb').hidden = !v; $('#edb').textContent = v; $('#jdb').hidden = !J.length; $('#jdb').textContent = J.length;
  const l = nez.v === 'szabo' && nez.mult?.length ? { cim: nez.mult.at(-1).cim } : LEPES.at(-1);      // a visszavonás mindig itt van, a beküldés csak ha van mit
  $('#vissza').disabled = !l; $('#vissza small').textContent = l ? l.cim : 'még nincs mit'; $('#vissza').title = l ? 'Visszavonás: ' + l.cim + ' (Ctrl+Z)' : 'Még nincs mit visszavonni';
  $('#megis').hidden = !(nez.v === 'szabo' && nez.ujra?.length || UJRA.length); $('#megis').title = nez.v === 'szabo' && nez.ujra?.length ? 'Mégis: ' + nez.ujra.at(-1).cim : UJRA.length ? 'Mégis: ' + UJRA.at(-1).cim : '';
  $('#kuldgomb').hidden = !J.length || ['javitasaim', 'szerk', 'uzenet', 'szabo'].includes(nez.v); $('#kuldgomb span').textContent = J.length;
  for (const b of document.querySelectorAll('#fulek button')) { if (b.dataset.ful === (nez.ful || 'lista')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  const sz = o.jo === n ? '100' : p && p < 10 ? Math.max(.1, Math.floor(p * 10) / 10).toString().replace('.', ',') : String(Math.floor(p));
  $('#szam').innerHTML = `<span class="nagy">${sz}<small>%</small></span>${sav(o, false, `<span class="mi">${vsz ? vszam(vsz) + ' ' : ''}ellenőrizve</span>`)}`;
}
const nyitottVonal = () => nez.v === 'vonal' || nez.v === 'szabo' ? nez.id : nez.a !== undefined ? SZ[nez.a].vonal_szam : nez.vsz || null;

// ---------- Mi ismeretlen, mit kell ellenőrizni, mit ellenőrzött már ember? ----------
/* Minden adatfajtának egy színe és egy jele van; mindenhol ugyanaz: listában, szűrőn, kártyán, térképen (a szín a CSS-ben .a-… is) */
const ADAT = {
  nyitas: { nev: 'Megnyitás', szin: '#1f66d1', jel: '<path d="M6 21V4h12l-3 4 3 4H6"/>' },
  villamositas: { nev: 'Villamosítás', szin: '#b87a00', jel: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>' },
  bezarasok: { nev: 'Bezárás', szin: '#8a45cf', jel: '<circle cx="12" cy="12" r="9"/><path d="M7 12h10"/>' },
  elbontas: { nev: 'Elbontás', szin: '#9a5234', jel: '<path d="M3 12h5M16 12h5M10 8l4 8M14 8l-4 8"/>' },
  hely: { nev: 'Hely', szin: '#008491', jel: '<path d="M12 21.5s7-6.8 7-12a7 7 0 0 0-14 0c0 5.2 7 12 7 12z"/><circle cx="12" cy="9.5" r="2.3"/>' },
  nev: { nev: 'Név', szin: '#b83280', jel: '<path d="M4 5h16M12 5v15"/>' },
  tipus: { nev: 'Állomás fajtája', szin: '#b83280', jel: '<path d="M4 20V9l8-5 8 5v11zM10 20v-6h4v6"/>' },
  uzenet: { nev: 'Üzenet', szin: '#56616a', jel: '<path d="M4 5h16v11H10l-5 4v-4H4z"/>' },
};
const adatE = j => j.t === 'uzenet' ? 'uzenet' : j.m === 'allomas_nyitas' ? 'nyitas' : j.m;
const adatIkon = m => `<svg class="ai a-${m}" viewBox="0 0 24 24" aria-hidden="true">${ADAT[m].jel}</svg>`;
const adatJel = (m, plusz = '') => `<span class="aj a-${m}">${adatIkon(m)}${ADAT[m].nev}${plusz && ` <b>${plusz}</b>`}</span>`;
const JO = '<svg class="ik jo" viewBox="0 0 24 24" role="img" aria-label="rendben"><path d="M4 12.5l5.5 5.5L20 7"/></svg>';
const FIGY = '<svg class="ik" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5L22 20.5H2zM12 10v4.5M12 17.5v.1"/></svg>';
let IDOGOND = [], VALL = new Map(), OSSZ = null;      // szakaszonként az időpontgond; vonalanként az összesítés; az egész térképé
const sajatKulcs = new Set();
const eredete = (i, m) => VTT_EREDET.szakasz(m === 'nyitas' && !SZ[i].nyitas ? { ...SZ[i], vonalbol: { nyitas: true } } : SZ[i], m, efektiv(SZ[i], m));
const allEredet = (id, m) => VTT_EREDET.allomas(IDX.allomas.get(id), m);
/* Honnan van egy adat: színes jelvény az adat neve mellett. Az ember jele: emberrel jött létre; a fogaskerék: gép írta be. */
const EMBERI = { ember: 1, gyujtes: 1, sajat: 1, kuldve: 1 }, ERSZIN = { sajat: '#137a45', kuldve: '#137a45' };
const ERNEV = { sajat: 'Te jelölted', kuldve: 'Beküldve, ellenőrzésre vár', auto: 'Automatikus' };
const KI = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c0-4 3.300-6.500 7.500-6.500s7.500 2.500 7.500 6.500"/></svg>';
const GEP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8.500h12v10H6zM12 8.500V4.500M9.500 13v1M14.500 13v1M3 12v3.500M21 12v3.500"/></svg>';
function erJel(e) {
  if (!e) return '';
  const f = e.split('/')[0], ember = EMBERI[f], nev = ERNEV[f] || VTT_EREDET.FAJTAK[f].nev;
  return `<span class="er" style="--e:${ERSZIN[f] || SZIN[f === 'auto' ? 'becsult' : f]}" title="${f === 'nincs' ? 'Nincs ilyen adatunk' : ember ? 'Ezt ember írta be vagy ellenőrizte' : 'Ezt gép írta be, ember még nem ellenőrizte'}">${f === 'nincs' ? '' : ember ? KI : GEP}${esc(nev)}</span>`;
}
const torolG = (d, m) => `<button class="torol" data-t="szerk" ${d} data-m="${m}" data-torol="1" title="Törlöm" aria-label="${MEZONEV[m]} törlése">${KUKA}</button>`;
const erAl = e => { const [f, al] = (e || '').split('/'); return al ? VTT_EREDET.FAJTAK[f].al[al] : ''; };
const sajatE = (m, k) => sajatKulcs.has(m + '|' + k) ? 'sajat' : elkuldott.has(m + '|' + k) ? 'kuldve' : '';
/* Üres adat, amelyet szakember ellenőrzött: biztosan nem történt ilyen */
const NEMV = { villamositas: 'nem villamosították', bezarasok: 'nem zárták be', elbontas: 'nem bontották el' };
/* Mikor nyílt és zárt be a vonal az állomásnál: ezt követi az állomás, ha nincs saját dátuma */
let ALLSZ = new Map();
function vonallal(id) {
  const l = (ALLSZ.get(id) || []).map(i => S[i]), elso = d => d.filter(Boolean).sort((x, y) => datumSzam(x) - datumSzam(y)), z = l.length > 0 && l.every(zarva);
  const ny = elso(l.map(x => x.nyitas))[0] || '';
  return { ny, vonal: vonalai(id).length > 1 && ny ? l.find(x => x.nyitas === ny).vonal_szam : '', zart: z, z: z ? elso(l.map(x => x.bezarasok && !idoszakok(x.bezarasok).at(-1).b ? idoszakok(x.bezarasok).at(-1).a : x.elbontas)).at(-1) || '' : '' };
}
/* Melyik vonala jelölődjön ki egy állomásnak: amelyik épp ki van jelölve, különben amelyiknek nem a végén van (mint a nyilvános térképen) */
function foVonal(id, elozo) {
  const l = vonalai(id).map(v => v.vonal_szam).filter(v => TAR_V.has(v));
  return l.includes(elozo) ? elozo : l.find(v => { const [a, b] = TAR_V.get(v); return S[a].honnan_id !== id && S[b].hova_id !== id; }) || l[0];
}
const helyEredet = id => VTT_EREDET.hely(IDX.allomas.get(id));
const helyGond = id => { const a = A.get(id); return !sajatKulcs.has('hely|' + id) && !elkuldott.has('hely|' + id) && (!helye(id) || a.koordinata_becsult === 'igen' && helyEredet(id) !== 'ember'); };
const GONDOK = ['nyitas', 'villamositas', 'bezarasok', 'elbontas', 'hely'];
/* Egy vonal időpontgondjai egyenként: hiányzó megnyitás (nincs id), vagy kérdés, ahol a források mást mondanak */
let KERDV = new Map();
const vonalGond = vsz => [...reszek(vsz).filter(g => !S[g.a].nyitas && !elkuldott.has('nyitas|' + KULCS.szakaszok(SZ[g.a]))).map(g => ({ m: 'nyitas', a: g.a, b: g.b })), ...KERDV.get(vsz) || []];
function allapotok() {
  sajatKulcs.clear();
  for (const j of J) for (const k of j.k || []) sajatKulcs.add(j.m + '|' + k);
  IDOGOND = S.map((s, i) => s.nyitas || elkuldott.has('nyitas|' + KULCS.szakaszok(SZ[i])) ? '' : 'nyitas');      // melyik adattal van gond
  KERDV = new Map();
  for (const q of nyitottKerdesek()) { const v = SZ[q.a].vonal_szam; KERDV.set(v, [...KERDV.get(v) || [], q]); for (let i = q.a; i <= q.b; i++) IDOGOND[i] += ' ' + q.m; }
  const uj = () => ({ baj: 0, var: 0, jo: 0, ido: 0, hely: 0, nyitas: 0, villamositas: 0, bezarasok: 0, elbontas: 0, er: new Set() }), kesz = new Map();
  const allomasE = id => { if (!kesz.has(id)) kesz.set(id, helyGond(id) ? 'baj' : helyEredet(id) === 'ember' ? 'jo' : 'var'); return kesz.get(id); };
  OSSZ = uj();
  for (const v of VON) {
    const o = uj(), [a, b] = TAR_V.get(v.vonal_szam) || [0, -1];
    for (let i = a; i <= b; i++) for (const m of ['nyitas', 'villamositas', 'bezarasok']) if (m === 'nyitas' || S[i][m] || IDOGOND[i].includes(m)) { const e = eredete(i, m); o[IDOGOND[i].includes(m) ? 'baj' : e === 'ember' ? 'jo' : 'var']++; o.er.add(e.split('/')[0]); }
    for (const g of vonalGond(v.vonal_szam)) { o[g.m]++; o.ido++; OSSZ[g.m]++; }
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
const gondJel = o => GONDOK.filter(m => o[m]).map(m => adatJel(m, o[m])).join('');
const szurok = (t, l, most) => `<div class="szurok" role="group" aria-label="Szűrés">${l.map(([k, cim, db]) => `<button data-t="${t}" data-k="${k}" aria-pressed="${k === most}">${ADAT[k] ? adatIkon(k) : ''}${cim}${db === undefined ? '' : ` <span>${db}</span>`}</button>`).join('')}</div>`;

// ---------- Szűrők ----------
/* A két lista szűrői; a térkép ugyanazt mutatja, amit a lista */
const ALAPSZ = { q: '', all: 'mind', hol: '', fajta: '', uzem: '', er: '', lat: false }, SZU = { ...ALAPSZ, rend: 'szam', nyitva: false };
const ALAPT = { q: '', baj: '', hu: false, lat: false }, TSZ = { ...ALAPT, mit: 'nyitas', db: 60 };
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
  return [...nyitottKerdesek().filter(q => q.m === mit && TSZ.baj !== 'hiany'), ...mit === 'nyitas' && TSZ.baj !== 'ket' ? hianyzok() : []].filter(g => (jo([vonal(g.a).vonal_nev, resz(g.a, g.b)]) || SZ.slice(g.a, g.b + 1).some(s => jo([nevE(s.hova_id)])))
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
      : nezetMod === 'gond' ? '<p>Kérdéses vagy hiányzik:</p>' + sor([...GONDOK.filter(m => m !== 'hely' && OSSZ[m]).map(m => [ADAT[m].szin, ADAT[m].nev]), ['po', 'Állomás helye'], ['#b4bdc3', 'Nincs ismert gond'], ['#22a863', 'Ember ellenőrizte']])
        : `<select aria-label="Melyik adat eredetét mutassa?">${Object.entries(NEZMEZO).map(([k, t]) => `<option value="${k}" ${k === nezetMezo ? 'selected' : ''}>${k === 'hely' ? t : t + ' dátuma'}</option>`).join('')}</select>` + Object.entries(VTT_EREDET.FAJTAK).filter(([k]) => k !== 'nincs' || nezetMezo === 'nyitas').map(([k, f]) => `<button class="fj" data-f="${k}" aria-pressed="${!nezetKi.has(k)}" title="Mutat vagy elhalványít"><i style="border-color:${SZIN[k]}"></i>${f.nev}</button>`).join(''));
}
$('.jel').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.nez) { nezetMod = b.dataset.nez; kapcsolo('vtt-szerk-nezet', nezetMod); } else if (!nezetKi.delete(b.dataset.f)) nezetKi.add(b.dataset.f);
  jelRajz(); szinez(); feliratRajz();
});
$('.jel').addEventListener('change', ev => { nezetMezo = ev.target.value; jelRajz(); szinez(); });
let map, fogok, kiemelt, feny, fenyVaszon, legi, alap, pontMeret;
const vonalRajz = new Map(), pontRajz = new Map();
const helye = id => { const a = A.get(id); return a && +a.szelesseg && +a.hosszusag ? [+a.szelesseg, +a.hosszusag] : null; };
/* Az első kattintás a vonalat jelöli ki, a már kijelölt vonalon a második a szakaszát. Közös pályán a kijelölt vonal az első. */
const kijeloltVonal = () => nez.v !== 'lista' && fokusz?.size === 1 ? [...fokusz][0] : null;
const ezen = o => o.ik.find(i => SZ[i].vonal_szam === kijeloltVonal()) ?? o.i;
function terkepIndit() {
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  map = L.map('terkep', { zoomControl: false, preferCanvas: true, renderer: L.canvas({ tolerance: 9 }) }).fitBounds(ORSZAG);
  alap = L.tileLayer(ESRI + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 19, attribution: '© Esri, OpenStreetMap' }).addTo(map);
  legi = L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 18, maxZoom: 19, attribution: 'Légi fotó © Esri, Maxar' });
  map.createPane('pontok').style.zIndex = 450; map.createPane('felirat').style.zIndex = 620;
  $('.leaflet-felirat-pane').addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b || hely) return; ev.stopPropagation(); if (nez.v === 'szabo' && !b.dataset.x) return b.dataset.id ? vagasKerdes(b.dataset.id) : szValaszt(nez, +b.dataset.i); if (b.dataset.x) map.setView(map.containerPointToLatLng([+b.dataset.x, +b.dataset.y]), map.getZoom() + 1); else if (b.dataset.id) mutat({ v: 'allomas', id: b.dataset.id }); else mutat({ v: 'resz', a: +b.dataset.i, b: +b.dataset.b, m: felirat.m }); });
  $('.leaflet-felirat-pane').addEventListener('mouseover', ev => { const b = ev.target.closest('[data-i]'); fenyBe(b ? [[+b.dataset.i, +b.dataset.b]] : null); });
  map.createPane('feny').style.cssText = 'z-index:390;pointer-events:none';      // a fény a vonalak alatt világít, a színük látszik
  fenyVaszon = L.canvas({ pane: 'feny' });
  const pontVaszon = L.canvas({ pane: 'pontok', tolerance: 7 }), pontok = L.layerGroup();
  SZ.forEach((s, i) => {
    const k = palyaKulcs(s), a = helye(s.honnan_id), b = helye(s.hova_id);
    if (vonalRajz.has(k)) { const o = vonalRajz.get(k); o.vk.push(s.vonal_szam); return void o.ik.push(i); }
    if (!a || !b) return;
    const o = { i, itthon: hu(...a) && hu(...b), vk: [s.vonal_szam], ik: [i] };
    o.pl = L.polyline([a, b]).addTo(map).bindTooltip(() => buborek(ezen(o)), { sticky: true, className: 'bub' }).on('click', () => { if (hely) return; if (nez.v === 'szabo') { const i = o.ik.find(i => SZ[i].vonal_szam === nez.id); return void (i !== undefined && szValaszt(nez, i)); } const x = ezen(o), v = SZ[x].vonal_szam; if (kijeloltVonal() === v) szakaszra(x); else mutat({ v: 'vonal', id: v }); })
      .on('mouseover', () => { const x = ezen(o); if (kijeloltVonal() !== SZ[x].vonal_szam) return fenyBe([TAR_V.get(SZ[x].vonal_szam)]); const g = resze(x); fenyBe([[g.a, g.b]]); }).on('mouseout', () => fenyBe());
    vonalRajz.set(k, o);
  });
  for (const a of A.values()) {
    const h = helye(a.allomas_id);
    if (h) pontRajz.set(a.allomas_id, L.circleMarker(h, { pane: 'pontok', renderer: pontVaszon, weight: 1.5, color: '#14181b', fillColor: '#fff' }).addTo(pontok)
      .bindTooltip(() => `<i>${jelkep('allomas')}Állomás</i><b>${esc(nevE(a.allomas_id))}</b><span>Helye: <strong>${helyGond(a.allomas_id) ? 'csak becsült' : 'megvan'}</strong>${erJel(helyEredet(a.allomas_id))}</span><u>Kattints rá, ha javítanál rajta</u>`, { className: 'bub' }).on('click', () => { if (hely) return; if (nez.v === 'szabo') vagasKerdes(a.allomas_id); else mutat({ v: 'allomas', id: a.allomas_id }); }));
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
  feny = L.layerGroup().addTo(map); kiemelt = L.layerGroup().addTo(map); fogok = L.layerGroup().addTo(map);
  let ora;
  map.on('zoomstart', () => { map.getPane('felirat').innerHTML = ''; }); map.on('moveend resize', feliratRajz); document.fonts?.ready.then(() => { meret.clear(); feliratRajz(); });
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
      if (nezetMod === 'gond') { const m = GONDOK.find(m => IDOGOND[i].includes(m)); c = m ? ADAT[m].szin : eredete(i, 'nyitas') === 'ember' ? '#22a863' : '#b4bdc3'; vastag = m ? 4 : c === '#b4bdc3' ? 1.8 : 3; }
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
    p.setStyle({ fillColor: f ? nezetKi.has(f) ? '#c3cace' : SZIN[f] : nezetMod === 'gond' && helyGond(id) ? ADAT.hely.szin : '#fff' });
  }
  pontMeret?.();
}
const resze = i => reszek(SZ[i].vonal_szam).find(g => i >= g.a && i <= g.b);
function buborek(i) {
  const g = resze(i), s = S[i];
  return `<i>${jelkep('szakasz')}Szakasz</i><b>${esc(resz(g.a, g.b))}</b>${vonalJel(vonal(i))}${MEZOK.filter(m => S[i][m] || m === 'nyitas' || IDOGOND[i].includes(m)).map(m => `<span class="asor">${adatIkon(m)}<span>${MEZONEV[m]}: <strong>${esc(szep(m, s[m]) || 'hiányzik')}</strong>${s[m] && IDOGOND[i].includes(m) ? '<em>a források mást mondanak</em>' : ''}${s[m] ? erJel(eredete(i, m)) : ''}</span></span>`).join('')}<u>${kijeloltVonal() === SZ[i].vonal_szam ? 'Kattints rá, ha javítanál rajta' : 'Kattints rá, és kijelöljük a vonalat'}</u>`;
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
/* Kijelöl egy részt a vonalon. o.m: melyik adatról van szó; o.egesz: az egész vonal; o.uj: az épp beírt új érték */
function kiemel(a, b, helyben, o = {}) {
  if (!map) return;
  tisztit();
  const v = S.slice(a, b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1]);
  if (!v.length) return;
  // a vonal minden darabja a dátuma színével világít, a váltásoknál karika: így látszik, mi mettől meddig tart
  const csik = (g, x) => { const p = S.slice(g.a, g.b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1]); if (p.length) L.polyline(p, { ...FENY, ...x, renderer: fenyVaszon }).addTo(kiemelt); };
  const db = o.m && o.m !== 'hely' ? adatReszek(SZ[a].vonal_szam, o.m) : [];
  for (const g of db) csik(g, o.egesz ? { color: g.szin, opacity: .95 } : { color: g.szin === SAV[0] ? '#e3d9a6' : g.szin, weight: 10, opacity: .75 });
  if (!o.egesz || !db.length) csik({ a, b });
  for (const g of db.slice(1)) { const h = helye(S[g.a].honnan_id); if (h) L.circleMarker(h, { radius: 5.5, color: '#14181b', weight: 2.5, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(kiemelt); }
  if (S[a].honnan_id !== S[b].hova_id) for (const id of [S[a].honnan_id, S[b].hova_id]) { const h = helye(id); if (h) L.circleMarker(h, { radius: 7, color: '#14181b', weight: 2.5, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(kiemelt); }
  // egy szakasznál a szomszédos részekből is látsszon valamennyi, hogy legyen mihez viszonyítani
  const [x, y] = TAR_V.get(SZ[a].vonal_szam), kor = o.egesz ? v.flat() : S.slice(Math.max(x, a - 4), Math.min(y, b + 4) + 1).flatMap(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(Boolean);
  felirat = { vsz: SZ[a].vonal_szam, m: o.m, uj: o.uj, all: o.all, hatar: new Set(db.slice(1).map(g => S[g.a].honnan_id)), ...(o.egesz ? {} : { a, b }) };
  if (!helyben) oda(kor);
  feliratRajz();
}
function tisztit() { kiemelt?.clearLayers(); fogok?.clearLayers(); felirat = null; feliratRajz(); }
/* A kijelölt vonal összes állomásának neve, és szakaszonként az az adat, amelyikről épp szó van (felirat.m),
 * hogy a javítandó dátum a többihez viszonyítva látsszon. Az ütköző nevek kis vonallal arrébb kerülnek. */
let felirat = null;
const meroVaszon = document.createElement('canvas').getContext('2d'), meret = new Map();
function szeles(t, betu) { const k = betu + t; if (!meret.has(k)) { meroVaszon.font = betu; meret.set(k, Math.ceil(meroVaszon.measureText(t).width)); } return meret.get(k); }
const rovid = d => (d || '').replace(/ (január|február|március|április|május|június|július|augusztus|szeptember|október|november|december)/g, (x, h) => ' ' + ({ március: 'márc.', május: 'máj.', szeptember: 'szept.' }[h] || h.slice(0, 3) + '.')).replace(' (nem biztos)', '?');
const SAV = ['#ffdd33', '#7fd8c4', '#f7a3c6', '#a3c3ff', '#ffb27d', '#c9b1f6'], NINCSSAV = '#c3cacf';
const IGE = { nyitas: 'Megnyílt', villamositas: 'Villamosították', bezarasok: 'Zárva', elbontas: 'Elbontották' };
/* A vonal egyforma adatú darabjai egyetlen adatfajta szerint */
function adatReszek(vsz, m) {
  const ki = [], [a, b] = TAR_V.get(vsz) || [0, -1];
  for (let i = a; i <= b; i++) { const u = ki.at(-1); if (u && u.e === (S[i][m] || '') && S[i - 1].hova_id === S[i].honnan_id) u.b = i; else ki.push({ a: i, b: i, e: S[i][m] || '' }); }
  // ugyanaz a dátum ugyanaz a szín, a szomszédos darabok színe viszont mindig eltér
  const szine = new Map(); let elozo = -1;
  for (const g of ki) { if (!g.e) { g.szin = NINCSSAV; elozo = -1; continue; } if (!szine.has(g.e)) szine.set(g.e, szine.size % SAV.length); let k = szine.get(g.e); if (k === elozo) k = (k + 1) % SAV.length; g.szin = SAV[elozo = k]; }
  return ki;
}
const APRO = '600 11px Montserrat, sans-serif';
function feliratRajz() {
  const hova = map?.getPane('felirat'); if (!hova) return;
  hova.innerHTML = ''; if (!felirat || hely) return;
  const { vsz, m, a, b, uj, all, hatar } = felirat, [va, vb] = TAR_V.get(vsz) || [0, -1], mt = map.getSize(), pont = id => { const h = helye(id); return h && map.latLngToContainerPoint(h); };
  const bent = p => p && p.x > 4 && p.y > 4 && p.x < mt.x - 4 && p.y < mt.y - 4, ter = $('#terkep').getBoundingClientRect();
  // ami már foglalt: a térképen álló dobozok, a vonal és az állomások pontjai
  const foglalt = [...document.querySelectorAll('.jel, .zm, #fej')].filter(x => x.offsetParent).map(x => { const r = x.getBoundingClientRect(); return [r.left - ter.left - 4, r.top - ter.top - 4, r.right - ter.left + 4, r.bottom - ter.top + 4]; });
  foglalt.push([mt.x - 200, 0, mt.x, 54]);      // itt áll a „Még … név” gomb
  if (all && pont(all)) { const p = pont(all); foglalt.push([p.x - 15, p.y - 15, p.x + 15, p.y + 15]); }
  const nyom = [], allomasok = new Map();
  for (let i = va; i <= vb; i++) {
    const p = pont(S[i].honnan_id), q = pont(S[i].hova_id);
    for (const [id, x] of [[S[i].honnan_id, p], [S[i].hova_id, q]]) if (bent(x) && !allomasok.has(id)) allomasok.set(id, x);
    if (p && q) { const n = Math.max(1, Math.ceil(p.distanceTo(q) / 9)); for (let k = 0; k <= n; k++) { const x = p.x + (q.x - p.x) * k / n, y = p.y + (q.y - p.y) * k / n; if (x > -20 && y > -20 && x < mt.x + 20 && y < mt.y + 20) nyom.push([x, y]); } }
  }
  const l = [], benne = i => a !== undefined && i >= a && i <= b;
  // 1. dátumok a szakaszok látható részének közepére
  if (m && m !== 'hely') {
    const r = felirat.reszek || adatReszek(vsz, m), darab = r.flatMap(g => a === undefined || g.b < a || g.a > b ? [g] : [{ ...g, b: a - 1 }, { ...g, a: Math.max(g.a, a), b: Math.min(g.b, b), most: true }, { ...g, a: b + 1 }].filter(x => x.a <= x.b));
    const reszletes = mt.x > 600 && darab.filter(g => g.e || m === 'nyitas').length <= 6;
    for (const g of darab) {
      if (g.most && l.some(x => x.most)) continue;
      const ut = []; for (let i = g.most ? a : g.a; i <= (g.most ? b : g.b); i++) for (const id of [S[i].honnan_id, S[i].hova_id]) { const p = pont(id); if (bent(p)) ut.push(p); }
      const q = !felirat.reszek && nyitottKerdesek().find(q => q.m === m && q.a <= g.b && q.b >= g.a), t0 = g.most && uj ? uj : q ? valaszok(q).map(rovid).join(' vagy ') + '?' : g.e ? rovid(szep(m, g.e)) : m === 'nyitas' ? 'nem tudjuk, mikor' : '';
      if (ut.length && t0) { const t = IGE[m] + ': ' + t0, t2 = reszletes ? resz(g.a, g.b) : ''; const k = ut[Math.floor((ut.length - 1) / 2)], n = ut[Math.floor((ut.length - 1) / 2) + 1] || k; l.push({ t, t2, szin: g.most ? '' : g.szin, p: { x: (k.x + n.x) / 2, y: (k.y + n.y) / 2 }, betu: '700 12.5px Montserrat, sans-serif', w: 32, h: t2 ? 38 : 24, o: 'fd a-' + m + (g.most ? ' most' : '') + (g.kijelolt ? ' kij' : '') + (q || !g.e ? ' gond' : ''), ikon: adatIkon(m), most: g.most, r: g }); }
    }
    l.sort((x, y) => !!y.most - !!x.most);
  }
  // 2. állomásnevek: elöl a kijelölt rész vége és a gondos állomások, aztán a többi
  const veg = new Set(a === undefined ? [S[va]?.honnan_id, S[vb]?.hova_id] : [S[a].honnan_id, S[b].hova_id]), sor = new Map();
  for (let i = va; i <= vb; i++) for (const id of [S[i].honnan_id, S[i].hova_id]) sor.set(id, Math.min(sor.get(id) ?? 9, id === all ? -1 : veg.has(id) ? 0 : hatar?.has(id) ? .5 : (m === 'hely' || !m) && helyGond(id) ? 1 : benne(i) ? 2 : 3));
  for (const [id, p] of [...allomasok].sort((x, y) => sor.get(x[0]) - sor.get(y[0]))) { const nagy = veg.has(id) || id === all; l.push({ t: nevE(id), p, id, betu: (id === all ? '800 15px' : nagy ? '700 13px' : hatar?.has(id) ? '800 12.5px' : '600 12px') + ' Montserrat, sans-serif', w: nagy ? 16 : 4, h: id === all ? 27 : nagy ? 23 : 16, o: 'fn' + (nagy ? ' veg' : '') + (id === all ? ' ez' : '') + ((m === 'hely' || !m) && helyGond(id) ? ' gond' : '') }); }
  if (all) l.sort((x, y) => (y.id === all) - (x.id === all));
  const balra = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), metsz = (a, b, c, d) => balra(a, b, c) * balra(a, b, d) < 0 && balra(c, d, a) * balra(c, d, b) < 0, szarak = [], utk = (x, y) => x[0] < y[2] && x[2] > y[0] && x[1] < y[3] && x[3] > y[1], vonalak = [], kesz = [], kimaradt = [];
  for (const c of l) {
    const sajat = c.id === undefined ? 0 : c.id === all ? 17 : veg.has(c.id) ? 11 : 6, w = Math.max(szeles(c.t, c.betu) + c.w, c.t2 ? szeles(c.t2, APRO) + 16 : 0), h = c.h; let jobb = null;
    for (const d of mt.x < 600 ? [Math.max(10, sajat + 3), 24, 40] : [Math.max(10, sajat + 3), 24, 42, 60, 80, 100, 125, 150]) {
      if (jobb && jobb.ar < d * .12) break;
      for (let k = 0; k < 32; k++) {
        const sz = k * Math.PI / 16, x = c.p.x + Math.cos(sz) * d, y = c.p.y + Math.sin(sz) * d, bal = x - w / 2 + Math.cos(sz) * w / 2, fel = y - h / 2 + Math.sin(sz) * h / 2, r = [bal, fel, bal + w, fel + h];
        if (r[0] < 4 || r[1] < 4 || r[2] > mt.x - 4 || r[3] > mt.y - 16 || foglalt.some(f => utk(r, f)) || sajat && utk(r, [c.p.x - sajat, c.p.y - sajat, c.p.x + sajat, c.p.y + sajat])) continue;
        let ar = d * .12 + (k % 16 ? k % 8 ? .5 : .3 : 0);
        for (const [nx, ny] of nyom) if (nx > r[0] - 3 && nx < r[2] + 3 && ny > r[1] - 3 && ny < r[3] + 3) ar += 1.2;
        for (const p of allomasok.values()) if (p !== c.p && p.x > r[0] - 6 && p.x < r[2] + 6 && p.y > r[1] - 6 && p.y < r[3] + 6) ar += 3;
        if (d > 24) for (const f of foglalt) { for (const u of [.35, .6, .8]) { const zx = c.p.x + (x - c.p.x) * u, zy = c.p.y + (y - c.p.y) * u; if (zx > f[0] && zx < f[2] && zy > f[1] && zy < f[3]) ar += 6; } }
        // a mutatóvonalak ne keresztezzék egymást, és név se kerüljön rájuk
        for (const [u, v] of szarak) { if (d > 10 && metsz(u, v, [c.p.x, c.p.y], [x, y])) ar += 5; if (metsz(u, v, [r[0], r[1]], [r[2], r[3]]) || metsz(u, v, [r[0], r[3]], [r[2], r[1]])) ar += 6; }
        if (!jobb || ar < jobb.ar) jobb = { ar, r, x, y, d };
      }
    }
    if (!jobb || jobb.ar > 34) { if (c.id) kimaradt.push(c.p); continue; }
    foglalt.push([jobb.r[0] - 1, jobb.r[1] - 1, jobb.r[2] + 1, jobb.r[3] + 1]);
    if (jobb.d > Math.max(10, sajat + 3)) szarak.push([[c.p.x, c.p.y], [jobb.x, jobb.y]]), vonalak.push(`<path d="M${c.p.x.toFixed(1)} ${c.p.y.toFixed(1)}L${jobb.x.toFixed(1)} ${jobb.y.toFixed(1)}"/>`);
    kesz.push(`<button tabindex="-1" class="${c.o}" ${c.id ? `data-id="${esc(c.id)}"` : `data-i="${c.r.a}" data-b="${c.r.b}"`} style="left:${Math.round(jobb.r[0])}px;top:${Math.round(jobb.r[1])}px;width:${w}px;height:${h}px;${c.szin ? `background:${c.szin};` : ''}font:${c.betu.replace(/, sans-serif/, '')},sans-serif">${c.t2 ? `<span>${c.ikon}${esc(c.t)}</span><small>${esc(c.t2)}</small>` : (c.ikon || '') + esc(c.t)}</button>`);
  }
  L.DomUtil.setPosition(hova, map.containerPointToLayerPoint([0, 0]));
  hova.innerHTML = `<svg width="${mt.x}" height="${mt.y}">${vonalak.join('')}</svg>${kesz.join('')}`;
  hova.dataset.kimaradt = kimaradt.length;
  // ami nem fért ki, arról szólunk, és egy kattintás odavisz
  if (kimaradt.length) {
    const atl = n => kimaradt.reduce((o, p) => o + p[n], 0) / kimaradt.length, g = document.createElement('button');
    g.className = 'tobbnev'; g.textContent = `Még ${kimaradt.length} név: közelítek`; g.dataset.x = atl('x'); g.dataset.y = atl('y'); hova.append(g); g.style.left = mt.x - g.offsetWidth - 12 + 'px';
  }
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
  if (n.v === 'szabo') return '#atadasok=' + encodeURIComponent(n.id);
  if (n.v === 'allomas') return '#allomas=' + encodeURIComponent(n.id);
  if (n.v === 'resz' || n.v === 'szerk' && n.a !== undefined) return '#szakasz=' + encodeURIComponent(KULCS.szakaszok(SZ[n.a]));
  if (n.v === 'szerk') return '#allomas=' + encodeURIComponent(n.id);
  return { teendok: '#teendok=' + TSZ.mit, kerdes: '#teendok=' + TSZ.mit, ellenor: '#ellenorzes', javitasaim: '#javitasaim' }[n.v] || location.pathname + location.search;
}
function cimbol() {
  const [k, e = ''] = location.hash.slice(1).split('='); let id; try { id = decodeURIComponent(e); } catch (h) { id = ''; }
  if (k === 'vonal' && IDX.vonal.has(id)) return { v: 'vonal', id, ful: 'lista' };
  if (k === 'atadasok' && TAR_V.has(id)) return { v: 'szabo', id, m: 'nyitas', ful: 'lista' };
  if (k === 'allomas' && A.has(id)) return { v: 'allomas', id, ful: 'lista' };
  if (k === 'szakasz' && IDX.szakasz.has(id)) { const g = resze(sorszam.get(IDX.szakasz.get(id))); return { v: 'resz', a: g.a, b: g.b, ful: 'lista' }; }
  if (k === 'teendok') { if (GONDOK.includes(id)) TSZ.mit = id; return { v: 'teendok' }; }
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
function elhagy() { nez.g = lap.scrollTop; if (FULEK.includes(nez.v) && map && !hely) nezetek[nez.v] = { c: map.getCenter(), z: map.getZoom() }; helyVege(); fenyBe(); filmVege(); map?.closePopup(); }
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
const HOVA = { lista: 'Vonalak', teendok: 'Teendők', ellenor: 'Ellenőrzés', javitasaim: 'Javításaim', kerdes: 'kérdés', szabo: 'átadások' };
const hova = n => { const h = !n ? '' : HOVA[n.v] || (n.v === 'vonal' ? vszam(n.id) + ' vonal' : n.v === 'allomas' ? esc(nevE(n.id)) : n.v === 'resz' ? esc(resz(n.a, n.b)) : ''); return h ? `<span><small>Vissza ide:</small> ${h}</span>` : 'Vissza'; };
function rajzol(n, helyben) {
  kijeloltVonalE = kijeloltVonal(); nez = n; if (FULEK.includes(n.v)) n.ful = n.v;
  if (n.v === 'kerdes') { const q = kerdesE(n); n.a = q?.a; n.b = q?.b; }
  if (n.v === 'resz' && !n.m) { const g = resze(n.a); n.a = g.a; n.b = g.b; }
  const f = fokuszE(n), regi = fokusz; fokusz = f; if (f || regi) szinez();
  lap.innerHTML = (FULEK.includes(n.v) ? '' : `<button class="vi-gomb" data-t="vissza">${hova(hol && ut[hol - 1] || !hol && { v: n.ful })}</button>`) + LAPOK[n.v](n);
  fejlec();
  const m = nezetek[n.v];      // a füleknek saját térképállásuk van: visszatérve minden ott van, ahol hagytad
  if (map && !helyben && FULEK.includes(n.v)) { if (m) map.setView(m.c, m.z, { animate: false }); else map.fitBounds(ORSZAG, { animate: false }); }
  UTANA[n.v]?.(n, helyben);
  lap.scrollTop = n.g || 0;
}
let kijeloltVonalE = null;
const fokuszE = n => n.v === 'lista' ? szurve() ? new Set(listaMost().map(v => v.vonal_szam)) : null : n.v === 'vonal' || n.v === 'szabo' ? new Set([n.id]) : n.a !== undefined ? new Set([SZ[n.a].vonal_szam]) : n.id != null && (n.vsz ||= foVonal(n.id, kijeloltVonalE)) ? new Set([n.vsz]) : null;
const listaMost = () => listaAlap().filter(v => gondAll(v, SZU.all));
function szakaszra(i) { const g = resze(i); mutat({ v: 'resz', a: g.a, b: g.b }); }
const forrasSor = () => `<div><label><span>Honnan tudod?</span><input id="forr" autocomplete="off" maxlength="400" placeholder="könyv és oldalszám, vagy egy link"></label>${utolsoForras ? `<button type="button" class="kis" data-t="forras">Ugyanaz, mint az előbb: ${esc(utolsoForras)}</button>` : ''}</div>`;
const lezaro = '<p class="ert rossz" id="baj" role="alert"></p><div class="sorb"><button class="fo">Kész</button><button type="button" data-t="vissza">Mégsem</button></div>';
const datumMezo = (cim, v) => `<div><label><span>${cim}</span><input id="d1" autocomplete="off" value="${esc(v)}" placeholder="például 1884. július 15."></label><p class="ert" id="e1" aria-live="polite"></p><p class="halk szoros">Elég az év is, ha csak azt tudod.</p></div>`;
const uzenetGomb = '<button class="kis" data-t="uzenet">Mást szeretnék jelezni</button>';
const adatSor = (cim, ertek, nincs, gomb, er, m, baj, megj) => `<div class="${baj ? 'gond' : ''}"><dt>${adatIkon(m)}${cim}${erJel(er)}</dt><dd class="${ertek ? '' : 'nincs'}">${esc(ertek || nincs)}${[megj, erAl(er)].filter(Boolean).map(x => `<small>${esc(x)}</small>`).join('')}${baj ? `<span class="gsz">${FIGY}${baj}</span>` : ''}</dd><span class="gk">${gomb}</span></div>`;
/* Egy vonal összes dátuma egy adatfajtából: melyik darabja mikor. A csík színe ugyanaz, mint a térképen. */
function vonalAdatok(n, vsz) {
  const van = MEZOK, m = n.am || 'nyitas', l = adatReszek(vsz, m);
  return `${szurok('vadat', van.map(x => [x, ADAT[x].nev, adatReszek(vsz, x).filter(g => g.e).length]), m)}
    <ol class="vad">${l.map(g => {
      const fajtak = new Map(); for (let i = g.a; i <= g.b; i++) { const e = sajatE(m, KULCS.szakaszok(SZ[i])) || eredete(i, m); if (e) fajtak.set(e.split('/')[0], e); }
      let kerdes = false; for (let i = g.a; i <= g.b; i++) if (g.e && IDOGOND[i].includes(m)) kerdes = true;
      return `<li><button data-t="resz" data-m="${m}" data-a="${g.a}" data-b="${g.b}"><i style="background:${g.szin}"></i><span><b>${esc(szep(m, g.e) || (m === 'nyitas' ? 'hiányzik, mikor nyílt meg' : fajtak.has('ember') ? NEMV[m] : 'nincs ilyen adat'))}</b><span>${esc(resz(g.a, g.b))}</span>${kerdes ? `<span class="gsz">${FIGY}A források mást mondanak</span>` : ''}${g.e ? [...fajtak.values()].map(erJel).join(' ') : ''}</span></button></li>`;
    }).join('')}</ol>${`<button class="atrajz" data-t="szabo" data-id="${esc(vsz)}" data-m="${m}">${OLLO}<span>${l.some(g => g.e) ? 'Szerkesztem' : 'Beírom'}<small>dátum, húzás, vágás, törlés a térképen</small></span></button>`}`;
}
/* „Ez jó”: a szakember egy kattintással megerősíti a mostani adatot, javítás nélkül */
/* A vonal ugyanilyen adatai a javított rész előtt és után, hogy látszódjon, mihez képest javítasz */
function korulotte(a, b, m) {
  const l = adatReszek(SZ[a].vonal_szam, m), k = l.findIndex(g => g.b >= a), v = l.findLastIndex(g => g.a <= b), masik = MEZOK.filter(x => x !== m && S[a][x]);
  const sor = (g, o) => `<li class="${o}"><span>${esc(resz(g.a, g.b))}</span><b>${esc(o === 'most' ? '?' : szep(m, g.e) || 'nincs adat')}</b></li>`;
  return `<details class="korul a-${m}" open><summary>${adatIkon(m)}Hogyan illik a vonalba?</summary><ol>${l.slice(Math.max(0, k - 2), k).map(g => sor(g, '')).join('')}${sor({ a, b }, 'most')}${l.slice(v + 1, v + 3).map(g => sor(g, '')).join('')}</ol>${masik.length ? `<p>Ugyanezen a szakaszon: ${masik.map(x => `<span class="asor">${adatIkon(x)}${MEZONEV[x]}: <strong>${esc(szep(x, S[a][x]))}</strong></span>`).join('')}</p>` : ''}</details>`;
}
const joGomb = (m, kulcs, van, d, fajta) => sajatE(m, kulcs) || fajta === 'ember' ? '' : van ? `<button data-t="jo" data-m="${m}" ${d}>Ez jó</button>` : '';

/* „Mikor nyílt meg a Szabadbattyán – Tapolca szakasz?” és „1909. július 1. vagy 1909. július 9.” */
const mireKerdez = q => KERDES[q.m].replace('?', '') + (/^[aeiouáéíóöőúüű]/i.test(resz(q.a, q.b)) ? ' az ' : ' a ') + resz(q.a, q.b) + ' szakasz?';
const valaszok = q => [...new Set(q.o.map(o => szep(q.m, o.ertek).replace(' (nem biztos)', '') || (q.m === 'bezarasok' ? 'nem volt zárva' : 'nincs dátum')))];
/* A két adatból a másodikat írja ki, kiemelve benne, ami eltér az elsőtől: 1909. július [9.] */
function elteres(regi, uj) {
  const r = String(regi || '').split(/\s+/), u = String(uj || '').split(/\s+/);
  return !regi || !r.some((x, i) => x === u[i]) ? `<mark>${esc(uj)}</mark>` : u.map((x, i) => x === r[i] ? esc(x) : `<mark>${esc(x)}</mark>`).join(' ');
}
const vagy = q => valaszok(q).map((x, i, l) => `<b class="ert2">${i ? elteres(l[0], x) : elteres(l[1], x)}</b>`).join(' vagy ');

// ---------- Egymás ellenőrzése ----------
const velemenyem = b => b.szavazatok.find(x => x.en);
const ramVar = b => !b.sajat && !velemenyem(b) && (b.allapot === 'uj' || b.allapot === 'vitas');
const varoRam = () => postaHiba ? 0 : POSTA && POSTA.filter(ramVar).length;
const helyeJ = j => j.t === 'szakaszok' ? [sorszam.get(IDX.szakasz.get(j.k[0])), sorszam.get(IDX.szakasz.get(j.k.at(-1)))] : null;
const ismert = b => b.javitas.t === 'uzenet' || (b.javitas.k || []).length > 0 && b.javitas.k.every(k => (b.javitas.t === 'szakaszok' ? IDX.szakasz : IDX.allomas).has(k));
/* Régi és új adat egymás mellett; ami eltér, ki van emelve */
const tavolsag = (a, b) => { const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r, m = 6371000 * Math.hypot(x, y); return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km'; };
const pontja = x => { const p = String(x || '').split(', ').map(Number); return p.length === 2 && p[0] && p[1] ? p : null; };
/* Mit jelent, ha nincs dátum: a javaslatban biztos állítás, a mostani adatban csak hiány */
const uresE = (j, v) => j.m === 'allomas_nyitas' || j.m === 'bezarasok' && j.t === 'allomasok' ? 'a vonallal együtt' : v === j.e && NEMV[j.m] || 'nincs adat';
function osszevet(j) {
  if (j.t === 'uzenet') return `<p class="uzszov">${esc(j.e)}</p>`;
  const ertek = v => j.m === 'hely' ? pontja(v) ? 'a mostani helyén' : 'nincs a térképen' : szep(j.m, v) || uresE(j, v);
  if (j.e === j.r) return `<div class="osszev egy"><div class="uj"><small>A mostani adat jó</small><b>${JO} ${esc(ertek(j.e))}</b></div></div>`;
  const a = pontja(j.r), b = pontja(j.e), uj = j.m === 'hely' ? `<mark>${a && b ? tavolsag(a, b) + '-rel arrébb' : 'megjelölve a térképen'}</mark>` : elteres(j.r ? ertek(j.r) : '', ertek(j.e));
  return `<div class="osszev"><div><small>Most a térképen</small><b>${esc(ertek(j.r))}</b></div><i aria-hidden="true"></i><div class="uj"><small>A javaslat</small><b>${uj}</b></div></div>`;
}
function forrasa(f) {
  const l = String(f || '').split(/;\s*/).filter(Boolean).map(x => { const m = /^(.*?)\s*(https?:\/\/\S+)$/.exec(x); return m ? `<a href="${esc(m[2])}" target="_blank" rel="noopener">${esc(m[1] || m[2])}</a>` : esc(x); });
  return !l.length ? '' : l.length < 2 ? `<p class="forr">Forrás: ${l[0]}</p>` : `<details class="forr"><summary>${l.length} forrás</summary><ul>${l.map(x => `<li>${x}</li>`).join('')}</ul></details>`;
}
const helyJel = j => j.t === 'uzenet' ? '' : `<p class="holv">${jelkep(j.t === 'szakaszok' ? 'szakasz' : 'allomas')}${(j.t === 'szakaszok' ? [IDX.vonal.get(j.k[0].split('|')[0])].filter(Boolean) : vonalai(j.k[0]).slice(0, 2)).map(vonalJel).join('')}</p>`;
const mikor = i => { const p = (Date.now() - new Date(i)) / 6e4; return !i || isNaN(p) ? '' : p < 2 ? 'most' : p < 60 ? Math.round(p) + ' perce' : p < 1440 ? Math.round(p / 60) + ' órája' : p < 43200 ? Math.round(p / 1440) + ' napja' : new Date(i).toLocaleDateString('hu-HU'); };
const monogram = n => n.split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
/* Beszélgetés egy javításról: a vélemények és a hozzászólások időrendben, a válaszok egy szinttel beljebb.
 * Mélyebbre szándékosan nem megy: a válaszra adott válasz is ugyanabba a szálba kerül. */
const csukott = new Set(), nyitottSzal = new Set();
let valaszra = null;       // melyik hozzászólásra írunk épp választ: { b, h }
function szal(b) {
  const nyitott = b.allapot === 'uj' || b.allapot === 'vitas', l = [...b.szavazatok.map((x, i) => ({ ...x, id: x.id || 'sz' + i, szav: true })), ...(b.hozza || [])].sort((x, y) => String(x.ido || '').localeCompare(String(y.ido || ''))), db = l.length, fo = l.filter(x => !x.valasz || !l.some(y => y.id === x.valasz));
  const iro = (h, cim) => `<form class="iro" data-h="${esc(h || '')}"><textarea rows="${h ? 2 : 1}" maxlength="600" aria-label="${cim}" placeholder="${cim}"></textarea><button class="fo">Küldés</button><p class="ert rossz" role="alert"></p></form>`;
  const egy = x => {
    const v = l.filter(y => y.valasz === x.id), k = b.id + '|' + x.id, cs = csukott.has(k), en = x.en;
    return `<li class="${cs ? 'csukva' : ''}"><div class="hsz"><span class="av ${x.szav ? x.igen ? 'jo' : 'rossz' : ''}" aria-hidden="true">${x.szav ? x.igen ? '✓' : '✕' : esc(monogram(x.nev))}</span><div><p class="ki"><b>${esc(x.nev)}</b>${x.szav ? `<span class="allp ${x.igen ? 'jo' : 'rossz'}">${x.igen ? 'jónak látja' : 'szerinte nem jó'}</span>` : x.nev === b.nev ? '<span class="allp">beküldő</span>' : ''}<small>${mikor(x.ido)}</small>${v.length ? `<button class="kis csuk" data-t="csuk" data-k="${esc(k)}" aria-expanded="${!cs}">${cs ? `+ ${v.length} válasz` : '−'}</button>` : ''}</p>
      ${x.miert || x.szoveg ? `<p class="szov">${esc(x.szav ? x.miert : x.szoveg)}</p>` : ''}${nyitott && !cs ? `<p class="muv"><button class="kis" data-t="valaszol" data-h="${esc(x.valasz || x.id)}" data-nev="${esc(x.nev)}">Válasz</button>${en && !x.szav ? `<button class="kis" data-t="hozzatorol" data-h="${esc(x.id)}">Törlöm</button>` : en ? '<button class="kis" data-t="szavaz" data-v="vissza">Meggondoltam magam</button>' : ''}</p>` : ''}</div></div>
      ${cs ? '' : `${v.length || valaszra?.b === b.id && valaszra.h === x.id ? `<ul>${v.map(egy).join('')}${valaszra?.b === b.id && valaszra.h === x.id ? `<li>${iro(x.id, 'Válasz neki: ' + valaszra.nev)}</li>` : ''}</ul>` : ''}`}</li>`;
  };
  return `<details class="szal" ${b.allapot === 'vitas' || nyitottSzal.has(b.id) ? 'open' : ''}><summary>Beszélgetés${db ? ` <b>${db}</b>` : ''}</summary>${db ? `<ul class="fa">${fo.map(egy).join('')}</ul>` : ''}${nyitott ? iro('', db ? 'Szólj hozzá…' : 'Kérdezz vagy szólj hozzá elsőként…') : ''}</details>`;
}
/* Hol tart: két „jó” kell, vagy vitánál kettővel több */
function allas(b) {
  const jo = (b.szakerto ? 1 : 0) + b.szavazatok.filter(x => x.igen).length, nem = b.szavazatok.filter(x => !x.igen).length, kell = Math.max(0, 2 - (jo - nem));
  return `<p class="allas"><span class="allp jo">${jo} jó</span><span class="allp ${nem ? 'rossz' : ''}">${nem} nem jó</span><span>${b.allapot === 'elfogadva' ? 'Elfogadva, kikerül a térképre' : b.allapot === 'elutasitva' ? 'Elvetve, marad a régi adat' : `Még ${kell} jóváhagyás kell`}</span></p>`;
}
function kartya(b) {
  const j = b.javitas, m = adatE(j), en = velemenyem(b), nyitott = b.allapot === 'uj' || b.allapot === 'vitas', sz = helyeJ(j);
  return `<article class="val ell a-${m}" data-id="${esc(b.id)}" ${sz ? `data-a="${sz[0]}" data-b="${sz[1]}"` : j.t === 'allomasok' ? `data-all="${esc(j.k[0])}"` : ''}>
    <div class="efej">${adatJel(m)}${b.pelda ? '<span class="halk">példa</span>' : ''}${sz || j.t === 'allomasok' && (helye(j.k[0]) || j.m === 'hely') ? '<button class="kis" data-t="odavisz">Térképen</button>' : ''}</div>
    <h3>${esc(targya(j))}</h3>${helyJel(j)}${osszevet(j)}
    <p class="bek">Beküldte: <b>${esc(b.nev)}</b>${b.szakerto ? '' : ' (nincs meghívója)'} <small>${mikor(b.ido)}</small></p>${forrasa(j.f)}${j.t === 'uzenet' ? '' : allas(b)}
    ${!nyitott ? '' : b.sajat ? '<p class="halk">Ezt te küldted be, másnak kell megnéznie.</p>' : en ? ''
      : j.t === 'uzenet' ? '<p>Ha tudod, javítsd ki a szerkesztőben, aztán jelöld késznek.</p><div class="sorb"><button class="fo" data-t="szavaz" data-v="igen">Elintéztem</button></div>'
      : `<div class="sorb"><button class="fo" data-t="szavaz" data-v="igen">✓ ${j.e === j.r ? 'Igen, ez jó' : 'A javaslat jó'}</button><button data-t="nemjo">✕ Nem jó</button></div><form class="nemf" hidden><label><span>Miért? Mi a jó adat, és honnan tudod?</span><textarea rows="3" maxlength="600"></textarea></label><p class="ert rossz" role="alert"></p><div class="sorb"><button class="fo">Elküldöm</button></div></form>`}${szal(b)}</article>`;
}
const javSor = (j, jobb) => { const sz = helyeJ(j); return `<li class="a-${adatE(j)}" ${sz ? `data-a="${sz[0]}" data-b="${sz[1]}"` : j.t === 'allomasok' ? `data-all="${esc(j.k[0])}"` : ''}><div class="efej">${adatJel(adatE(j))}${jobb}</div><h3>${esc(targya(j))}</h3>${helyJel(j)}${osszevet(j)}${forrasa(j.f)}</li>`; };
async function hozza(id, muvelet, adat, cim) {
  try {
    const v = await Postalada.kuld({ muvelet, id, ...adat }); POSTA = v.lista.filter(ismert); nyitottSzal.add(id); valaszra = null;
    return v;
  } catch (h) { console.error(h); uzen('Nem sikerült elküldeni: ' + h.message); }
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
  try {
    const b = POSTA.find(b => b.id === id), e = velemenyem(b);
    POSTA = (await Postalada.kuld({ muvelet: 'szavaz', id, igen, miert })).lista.filter(ismert);
    lepes({ t: 'szav', id, elozo: e ? { igen: e.igen, miert: e.miert } : null, cim: 'véleményed, ' + javCim(b.javitas) });
    postaRajz(); const all = POSTA.find(b => b.id === id)?.allapot;
    uzen(igen === null ? 'Visszavontuk a véleményedet.' : all === 'elfogadva' ? 'Köszönjük, ezzel elfogadtátok!' : 'Köszönjük, rögzítettük.');
  } catch (h) { console.error(h); uzen('Nem sikerült elküldeni: ' + h.message); }
}
/* Előnézet: négy példa a valódi nyitott kérdésekből, kitalált nevekkel */
function peldakat() {
  if (!Postalada.proba) return;
  const q = KERD.filter(q => q.m === 'nyitas' && q.o.some(o => o.ertek && !azonosDatum(o.ertek, q.most))).slice(0, 3), a = T.allomasok.find(a => a.nev === 'Kőérberek') || T.allomasok[0];
  const szak = (q, x) => { const o = q.o.find(o => o.ertek && !azonosDatum(o.ertek, q.most)); return { ...x, javitas: { t: 'szakaszok', k: kulcsai(q.a, q.b), m: q.m, e: o.ertek, r: q.most, f: o.forrasok.map(f => f.nev).join('; ') || 'saját gyűjtés' } }; };
  const P = 'Példa Péter', M = 'Minta Mária', l = [];
  if (q[0]) l.push(szak(q[0], { nev: P, szakerto: true, szavazatok: [] }));
  l.push({ nev: 'Kiss Olvasó', szakerto: false, szavazatok: [{ nev: M, igen: true }], javitas: { t: 'allomasok', k: [a.allomas_id], m: 'tipus', e: 'megállóhely', r: a.tipus, f: 'helyszíni bejárás' } });
  const ora = n => new Date(Date.now() - n * 36e5).toISOString(), K = 'Kitalált Kálmán';
  if (q[1]) l.push(szak(q[1], { nev: P, szakerto: true, ido: ora(50), szavazatok: [{ id: 'p1', ido: ora(47), nev: M, igen: false, miert: 'Az én könyvemben a korábbi dátum van.' }],
    hozza: [{ id: 'p2', ido: ora(30), nev: P, valasz: 'p1', szoveg: 'Melyik könyv ez? Lehet, hogy az csak a próbaüzem napja.' }, { id: 'p3', ido: ora(26), nev: M, valasz: 'p1', szoveg: 'Egy régi menetrend. Megnézem benne, próbaüzemről ír-e.' }, { id: 'p4', ido: ora(5), nev: K, valasz: null, szoveg: 'Nálam is a későbbi dátum szerepel, a forgalom megnyitásaként.' }] }));
  if (q[2]) l.push(szak(q[2], { nev: M, szakerto: true, szavazatok: [{ nev: P, igen: true }] }));
  Postalada.peldak(l.map((x, i) => ({ id: 'pelda-' + (i + 1), pelda: true, ido: ora(20 + i), hozza: [], allapot: javitasAllapota(x.szakerto, x.szavazatok), ...x })));
}

/* ---------- Átadások átrajzolása ----------
 * Mint egy videóvágóban: a vonal egy színes sáv, a darabok határa húzható (a térképen és a sávon is), egy darab kettévágható.
 * n.r: a készülő felosztás [{ a, b, e }], n.k: a kijelölt darab, n.mult: a visszavonható állapotok. Mentésig semmi sem változik. */
const KUKA = '<svg class="ollo" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.500h16M9 6.500V4h6v2.500M6.500 6.500L7.500 20.500h9L17.500 6.500M10.500 10.500v6M13.500 10.500v6"/></svg>';
/* Egy érték kezdő dátuma (a bezárás időszak, a többi egyetlen dátum) */
const kezdete = (m, e) => m === 'bezarasok' && e ? idoszakok(e)[0].a : e;
const OLLO = '<svg class="ollo" viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6.5" r="3"/><circle cx="6" cy="17.500" r="3"/><path d="M8.500 8.200L20 17M8.500 15.800L20 7"/></svg>';
const szin = k => SAV[k % SAV.length];
const evE = e => (e || '').slice(0, 4) || '?';
const szAllapot = n => JSON.stringify([n.r, n.k]);
const vazlat = new Map();      // a félbehagyott átrajzolás megmarad, amíg nyitva az oldal
function szKezd(n) {
  if (n.r) return; n.m ||= 'nyitas';
  const v = vazlat.get(n.id + '|' + n.m); if (v?.mult?.length && v.r) { for (const k of ['r', 'k', 'mult', 'ujra', 'f']) n[k] = v[k]; vazlat.set(n.id + '|' + n.m, n); return; }
  vazlat.set(n.id + '|' + n.m, n); n.r = adatReszek(n.id, n.m).map(({ a, b, e }) => ({ a, b, e })); n.rossz = false; n.k = Math.max(0, n.r.findIndex(g => g.e)); n.mult = []; n.ujra = []; n.f = '';
}
function szJegyez(n, cim) { n.mult.push({ cim, a: szAllapot(n) }); n.ujra = []; }
function szVissza(n, megis) {
  const honnan = megis ? n.ujra : n.mult, x = honnan?.pop(); if (!x) return false;
  (megis ? n.mult : n.ujra).push({ cim: x.cim, a: szAllapot(n) }); [n.r, n.k] = JSON.parse(x.a); n.irt = null;
  mutat(n, true); return true;
}
/* A k. darab eleje az uj sorszámú szakaszhoz kerül; egy darabból legalább egy szakasz mindig megmarad */
function szHatar(n, k, uj) { const x = n.r[k - 1], y = n.r[k]; uj = Math.max(x.a + 1, Math.min(y.b, uj)); const valt = uj !== y.a; x.b = uj - 1; y.a = uj; return valt; }
function szValaszt(n, i) { n.k = n.r.findIndex(g => i >= g.a && i <= g.b); n.irt = null; mutat(n, true); }
function szVag(n, i) {
  const k = n.r.findIndex(g => i > g.a && i <= g.b); if (k < 0) return;
  szJegyez(n, 'vágás, ' + nevE(S[i].honnan_id)); map?.closePopup();
  const g = n.r[k]; n.r.splice(k + 1, 0, { a: i, b: g.b, e: g.e }); g.b = i - 1; n.k = k + 1; n.irt = null;
  mutat(n, true); $('#szd')?.focus(); $('#szd')?.select();
}
/* Állomásra kattintva: olló az állomásnál */
function vagasKerdes(id) {
  const [a, b] = TAR_V.get(nez.id), n = nez; let i = -1;
  for (let x = a + 1; x <= b; x++) if (S[x].honnan_id === id) { i = x; break; }
  const k = n.r.findIndex(g => i > g.a && i <= g.b), h = helye(id); if (k < 0 || !h) return;
  const g = document.createElement('button'); g.className = 'fo vagg'; g.innerHTML = OLLO + 'Kettévágom itt'; g.onclick = () => szVag(n, i);
  L.popup({ className: 'vagas', closeButton: false, offset: [0, -6], autoPan: false }).setLatLng(h).setContent(g).openOn(map);
}
/* A sáv: minden szakasz egyforma széles, így a legrövidebb darab is megfogható */
function szSav(n) {
  const [a, b] = TAR_V.get(n.id), db = b - a + 1, x = i => 100 * (i - a) / db;
  $('#szsav').innerHTML = n.r.map((g, k) => { const sz = x(g.b + 1) - x(g.a); return `<button class="szd${k === n.k ? ' kij' : ''}" data-t="szvalaszt" data-i="${g.a}" style="left:${x(g.a)}%;width:${sz}%;background:${g.e ? szin(k) : NINCSSAV}" aria-label="${esc(resz(g.a, g.b) + ', ' + (szep(n.m, g.e) || 'nincs dátum'))}" title="${esc(szep(n.m, g.e) || 'nincs adat')}" aria-pressed="${k === n.k}">${sz > 9 ? g.e ? evE(g.e) : sz > 20 ? 'nincs adat' : '–' : ''}</button>`; }).join('')
    + n.r.slice(1).map((g, k) => `<span class="fog" data-k="${k + 1}" style="left:${x(g.a)}%" title="Húzd arrébb: ${esc(nevE(S[g.a].honnan_id))}"></span>`).join('');
  $('#szvegek').innerHTML = `<span>${esc(nevE(S[a].honnan_id))}</span><span>${esc(nevE(S[b].hova_id))}</span>`;
}
/* A kijelölt darab kártyája: két vége lépkedő nyilakkal, közte a dátum */
function szKartya(n) {
  const g = n.r[n.k], u = n.r.length - 1, zar = n.m === 'bezarasok', elozok = zar ? idoszakBont(g.e).slice(0, -1) : [], u1 = zar ? idoszakok(g.e).at(-1) || { a: '', b: '' } : { a: g.e, b: '' }, veg = (t, i, id, elso) => `<div class="szveg">${elso ? '<span class="halk">innen</span>' : '<span class="halk">eddig</span>'}<b>${esc(nevE(id))}</b>${t ? `<div><button data-t="szlep" data-k="${i}" data-d="-1" aria-label="Egy állomással előbb" ${n.r[i].a - 1 <= n.r[i - 1].a ? 'disabled' : ''}>◀</button><button data-t="szlep" data-k="${i}" data-d="1" aria-label="Egy állomással később" ${n.r[i].a >= n.r[i].b ? 'disabled' : ''}>▶</button></div>` : '<div class="halk">a vonal vége</div>'}</div>`;
  $('#szkartya').style.setProperty('--d', g.e ? szin(n.k) : NINCSSAV);
  $('#szkartya').innerHTML = `<div class="szvegek2">${veg(n.k > 0, n.k, S[g.a].honnan_id, true)}<i aria-hidden="true"></i>${veg(n.k < u, n.k + 1, S[g.b].hova_id, false)}</div>
    ${!g.e ? `<p class="halk szoros szures">${n.m === 'nyitas' ? 'Nem tudjuk, mikor nyílt meg.' : 'Itt nincs ilyen adat: ' + NEMV[n.m] + ', vagy nem tudunk róla.'}</p>` : ''}<div class="szdat">${adatIkon(n.m)}<input id="szd" autocomplete="off" aria-label="${zar ? 'Mikortól zárva' : IGE[n.m]}" value="${esc(szepDatum(u1.a).replace(' (nem biztos)', ''))}" placeholder="${zar ? 'mikor zárták be?' : 'például 1884. július 15.'}"><label class="pipa"><input type="checkbox" id="szbiz" ${/\?/.test(u1.a) ? 'checked' : ''}>nem biztos</label></div>${zar ? `<div class="szdat"><span class="szujra">Újra megnyílt:</span><input id="szd2" autocomplete="off" aria-label="Mikor nyílt meg újra" value="${esc(szepDatum(u1.b).replace(' (nem biztos)', ''))}" placeholder="nem, azóta is zárva"></div>${elozok.length ? `<p class="halk szoros">Korábban is zárva volt: ${esc(szepIdo(idoszakIr(elozok)))}</p>` : ''}` : ''}<p class="ert" id="sze" aria-live="polite"></p>
    <div class="sorb"><button data-t="szfel" ${g.a === g.b ? 'disabled' : ''}>${OLLO}Kettévágom</button>${n.k ? '<button data-t="szossz">Egybe az előzővel</button>' : ''}${n.m === 'nyitas' ? `<button class="torol" data-t="jelez" data-targy="${esc(resz(g.a, g.b))}" data-szoveg="Ez a szakasz sosem épült meg.">${KUKA}Sosem épült meg</button>` : g.e ? `<button class="torol" data-t="sztorol">${KUKA}Törlöm</button>` : ''}</div>`;
  const ir = () => {
    const v = $('#szd').value.trim(), d = ertelmez(v), v2 = zar ? $('#szd2').value.trim() : '', d2 = v2 && ertelmez(v2), rossz2 = v2 && (!v || !d2 || d && datumSzam(d2) < datumSzam(d)), rossz = v ? !d || !!rossz2 : n.m === 'nyitas' && !!g.e || !!rossz2;
    $('#sze').textContent = rossz2 && d && d2 ? 'Az újranyitás nem lehet a bezárás előtt.' : rossz2 && !v ? 'Írd be azt is, mikor zárták be.' : v && !d || rossz2 ? 'Ezt nem értjük dátumnak. Írd például így: 1884. július 15.' : rossz ? 'Írj ide egy dátumot.' : d ? 'Így értjük: ' + (zar ? szepIdo(d + ' -' + (d2 ? ' ' + d2 : '')) : szepDatum(d)) : ''; $('#sze').classList.toggle('rossz', rossz); n.rossz = rossz;
    if (rossz) return;
    const kezd = d ? d + ($('#szbiz').checked ? '?' : '') : '', e = !zar ? kezd : [...elozok.length ? [idoszakIr(elozok)] : [], ...kezd ? [kezd + ' -' + (d2 ? ' ' + d2 : '')] : []].join(' | '); if (e === g.e) return;
    if (n.irt !== n.k) { szJegyez(n, 'dátum, ' + resz(g.a, g.b)); n.irt = n.k; }
    g.e = e; szRajz(n);
  };
  n.rossz = false; $('#szd').oninput = ir; if (zar) $('#szd2').oninput = ir; $('#szbiz').onchange = ir;
}
/* A térképen: színes darabok, a határokon húzható karikák (fogok nélkül: épp húzzuk az egyiket) */
function szTerkep(n, fogokIs) {
  if (!map) return;
  kiemelt.clearLayers(); if (fogokIs) fogok.clearLayers();
  const reszek = n.r.map((g, k) => ({ ...g, szin: g.e ? szin(k) : NINCSSAV, kijelolt: k === n.k }));
  for (const g of reszek) { const p = S.slice(g.a, g.b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1]); if (!p.length) continue; if (g.kijelolt) L.polyline(p, { ...FENY, color: '#14181b', weight: 25, opacity: 1, renderer: fenyVaszon }).addTo(kiemelt); }
  for (const g of reszek) { const p = S.slice(g.a, g.b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1]); if (p.length) L.polyline(p, { ...FENY, color: g.szin, weight: 19, opacity: 1, renderer: fenyVaszon }).addTo(kiemelt); }
  felirat = { vsz: n.id, m: n.m, reszek, hatar: new Set(n.r.slice(1).map(g => S[g.a].honnan_id)) }; feliratRajz();
  if (!fogokIs) return;
  n.r.slice(1).forEach((g, x) => {
    const k = x + 1, h = helye(S[g.a].honnan_id); if (!h) return;
    const f = L.marker(h, { draggable: true, keyboard: false, zIndexOffset: 1000, icon: L.divIcon({ className: 'fogo2', html: '<b></b>', iconSize: [34, 34] }) }).addTo(fogok).bindTooltip('Húzd a vonal mentén', { direction: 'top', offset: [0, -16] });
    f.on('dragstart', () => { szJegyez(n, 'határ arrébb húzva'); f.closeTooltip(); map.closePopup(); });
    f.on('drag', () => {
      const p = map.latLngToContainerPoint(f.getLatLng()); let jo = n.r[k].a, min = Infinity;
      for (let i = n.r[k - 1].a + 1; i <= n.r[k].b; i++) { const q = helye(S[i].honnan_id); if (!q) continue; const d = map.latLngToContainerPoint(q).distanceTo(p); if (d < min) { min = d; jo = i; } }
      if (szHatar(n, k, jo)) szRajz(n);
      f.setLatLng(helye(S[n.r[k].a].honnan_id) || h);
    });
    f.on('dragend', () => { if (n.mult.at(-1).a === szAllapot(n)) n.mult.pop(); mutat(n, true); });
  });
}
const szRajz = n => { szSav(n); szTerkep(n); szValtozas(n); fejlec(); };
/* Mi más, mint a térképen: összefüggő darabonként egy javítás */
const vazlatai = n => MEZOK.map(m => vazlat.get(n.id + '|' + m)).filter(v => v?.r);
const szMind = n => vazlatai(n).flatMap(v => szElteres(v).map(g => ({ ...g, m: v.m })));
function szElteres(n) {
  const l = [];
  for (const g of n.r) for (let i = g.a; i <= g.b; i++) { const r = S[i][n.m] || '', u = l.at(-1); if (r === g.e) continue; if (u && u.b === i - 1 && u.e === g.e && u.r === r) u.b = i; else l.push({ a: i, b: i, e: g.e, r }); }
  return l;
}
function szValtozas(n) { const l = szMind(n); $('#szmentes').hidden = !l.length; $('#szvalt').innerHTML = l.map(g => `<li class="a-${g.m}">${adatJel(g.m)} <b>${esc(resz(g.a, g.b))}</b><span><s>${esc(rovid(szep(g.m, g.r)) || 'nincs adat')}</s> → <mark>${esc(rovid(szep(g.m, g.e)) || NEMV[g.m] || 'nincs')}</mark></span></li>`).join(''); }
/* Lejátszás: a vonal a dátumok sorrendjében épül ki, így szemre kiderül, ha valami nem stimmel */
let filmOra = 0;
function filmVege() { if (!filmOra) return; clearTimeout(filmOra); filmOra = 0; $('#evszam').hidden = true; document.body.classList.remove('film'); }
function film(n) {
  if (filmOra) { filmVege(); return mutat(n, true); }
  const l = n.r.map((g, k) => ({ ...g, k })).filter(g => g.e).sort((x, y) => datumSzam(kezdete(n.m, x.e)) - datumSzam(kezdete(n.m, y.e))); if (!map) return; if (!l.length) return uzen('Itt még nincs dátum, amit lejátszhatnánk.');
  tisztit(); map.closePopup(); document.body.classList.add('film'); $('#evszam').hidden = false; $('#evszam').textContent = '';
  const kesz = [], lep = () => {
    if (!l.length) { filmOra = setTimeout(() => { filmVege(); if (nez === n) mutat(n, true); }, 1800); return; }
    const e = l[0].e; while (l.length && l[0].e === e) { const g = l.shift(), p = S.slice(g.a, g.b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1]); if (p.length) kesz.push(L.polyline(p, { ...FENY, color: szin(g.k), weight: 19, opacity: 1, renderer: fenyVaszon }).addTo(kiemelt)); }
    $('#evszam').innerHTML = `${evE(e)}<small>${esc(rovid(szepDatum(kezdete(n.m, e))).replace(/^\d{4}\.? ?/, ''))}</small>`; filmOra = setTimeout(lep, 1300);
  };
  filmOra = setTimeout(lep, 400);
}
/* A sávon is húzható a határ */
document.addEventListener('pointerdown', ev => {
  const f = ev.target.closest?.('.fog'); if (!f || nez.v !== 'szabo') return;
  ev.preventDefault();
  const n = nez, k = +f.dataset.k, [a, b] = TAR_V.get(n.id), t = $('#szsav').getBoundingClientRect(); szJegyez(n, 'határ arrébb húzva');
  const huz = e => { if (szHatar(n, k, a + Math.round((e.clientX - t.left) / t.width * (b - a + 1)))) szRajz(n); $('#szbub').hidden = false; $('#szbub').style.left = 100 * (n.r[k].a - a) / (b - a + 1) + '%'; $('#szbub').textContent = nevE(S[n.r[k].a].honnan_id); };
  const vege = () => { document.removeEventListener('pointermove', huz); document.removeEventListener('pointerup', vege); document.removeEventListener('pointercancel', vege); if (n.mult.at(-1)?.a === szAllapot(n)) n.mult.pop(); if (nez === n) mutat(n, true); };
  document.addEventListener('pointermove', huz); document.addEventListener('pointerup', vege); document.addEventListener('pointercancel', vege); huz(ev);
});

const LAPOK = {
  szabo: n => {
    szKezd(n); const v = IDX.vonal.get(n.id);
    return `<h2 class="vcim kicsi">${vszam(v.vonal_szam)}<span>${esc(vonalNev(v))}</span></h2>${szurok('szmezo', MEZOK.map(m => [m, ADAT[m].nev]), n.m)}
      <ul class="szsugo"><li><i class="s1"></i>húzd a határt</li><li>${OLLO}kattints egy állomásra</li><li>${adatIkon(n.m)}írd át a dátumot</li></ul>
      <div class="szdoboz"><div id="szbub" hidden></div><div id="szsav"></div><div id="szvegek"></div></div>
      <button class="lejatsz" data-t="film">▶ Lejátszom időrendben</button>
      <div id="szkartya"></div>
      <form id="szmentes" novalidate hidden><h3>Ez változik</h3><ul id="szvalt"></ul>${forrasSor()}${lezaro}</form>`;
  },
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
    <div class="talalat"><span id="tdb" aria-live="polite"></span><button class="kis" data-t="torolsz" id="torolsz">Szűrők törlése</button></div><div id="vl" class="vlista"></div>
    <p style="margin-top:20px">${uzenetGomb}</p>`,
  teendok: () => {
    const db = m => m === 'hely' ? OSSZ.hely : OSSZ[m], ket = nyitottKerdesek().filter(q => q.m === 'nyitas').length;
    const mi = { nyitas: 'Nem tudjuk biztosan, mikor nyíltak meg ezek a szakaszok.', villamositas: 'A források mást mondanak arról, mikor villamosították ezeket a szakaszokat.', bezarasok: 'A források mást mondanak arról, mikor zárták be ezeket a szakaszokat.', elbontas: 'A források mást mondanak arról, mikor bontották el itt a pályát.', hely: 'Ezeknek az állomásoknak a helyét csak becsültük. Ha tudod, hol voltak, mutasd meg a térképen.' };
    return `<h2>Melyik adathoz értesz?</h2><div class="adatv" role="group" aria-label="Milyen adat">${GONDOK.filter(m => db(m) || m === TSZ.mit).map(m => `<button class="a-${m}" data-t="mit" data-k="${m}" aria-pressed="${m === TSZ.mit}">${adatIkon(m)}<b>${db(m)}</b>${ADAT[m].nev}</button>`).join('')}</div>
      <p style="margin-top:14px">${mi[TSZ.mit]}</p>
      ${TSZ.mit === 'nyitas' ? valto('tbaj', 'baj', [['', 'Mind'], ['ket', `Két dátum (${ket})`], ['hiany', `Hiányzik (${hianyzok().length})`]], TSZ.baj, 'Mi a baj vele') : ''}
      <div class="szf">${keresoMezo('tq', TSZ.q, 'Szűkítés vonalra vagy állomásra')}<div class="szurok">
        <button data-t="tkapcs" data-k="hu" aria-pressed="${TSZ.hu}">Magyarország</button><button data-t="tkapcs" data-k="lat" aria-pressed="${TSZ.lat}">Ami a térképen látszik</button></div></div>
      <div class="talalat"><span id="tdb" aria-live="polite"></span><button class="kis" data-t="ttorol" id="torolsz">Szűrők törlése</button></div><ul id="tl" class="tlista"></ul>`;
  },
  ellenor: () => {
    const fej = `<h2>Szerinted is jó?</h2><p>Ezeket a javításokat más szakemberek küldték be. Ha ketten jónak látjátok, bekerül a térképbe.</p>`;
    if (postaHiba) return fej + `<p class="info">${esc(postaHiba)}</p>`;
    if (!POSTA) return fej + '<p>Betöltés…</p>';
    const cs = { ram: ['Rád vár', POSTA.filter(ramVar)], vita: ['Vita', POSTA.filter(b => b.allapot === 'vitas')], mas: ['Másra vár', POSTA.filter(b => b.allapot === 'uj' && !ramVar(b))], kesz: ['Eldőlt', POSTA.filter(b => /elfogadva|elutasitva/.test(b.allapot))] };
    if (!cs[ellSz]) ellSz = 'ram';
    return fej + (Postalada.proba ? '<p class="info"><b>Ez próba.</b> A nevek és a vélemények kitaláltak. Nyugodtan nyomkodd, a térkép nem változik tőle.</p>' : '')
      + ellenorSzurok(cs) + (ellLista(cs).map(kartya).join('') || `<p class="ures">${ellSz === 'ram' ? 'Most semmi sem vár rád.' : 'Ilyen most nincs.'}</p>`);
  },
  vonal: n => {
    const v = IDX.vonal.get(n.id), o = VALL.get(n.id), l = reszek(n.id), gondos = o.ido + o.hely;
    if (!gondos) n.sz = 'mind'; else if (o[n.sz] === 0) n.sz = 'gond';      // elfogyott, amire szűrt
    const sz = n.sz ||= 'gond', mind = sz === 'mind', kellH = mind || sz === 'gond' || sz === 'hely', gondja = vonalGond(n.id).filter(g => mind || sz === 'gond' || g.m === sz);
    const sajat = g => J.some(j => j.t === 'szakaszok' && j.k.some(k => { const i = sorszam.get(IDX.szakasz.get(k)); return i >= g.a && i <= g.b; }));
    let ki = '', kihagyott = 0;
    const rendben = () => { if (kihagyott) ki += `<li class="koz">közben ${kihagyott} állomás, itt nincs teendő</li>`; kihagyott = 0; };
    const pont = id => {
      const g = kellH && helyGond(id);
      if (!mind && !g) return void kihagyott++;
      rendben();
      ki += `<li class="al${g ? ' gond' : ''}"><button class="kis nevg" data-t="allomas" data-id="${esc(id)}">${esc(nevE(id))}</button>${g ? `<div class="gondk a-hely">${adatJel('hely')}<span class="gsz">${FIGY}${helye(id) ? 'Csak becsült' : 'Nincs a térképen'}</span><button class="kicsi" data-t="hely" data-id="${esc(id)}">Megmutatom, hol van</button></div>` : ''}</li>`;
    };
    l.forEach((g, k) => {
      const s = S[g.a], z = zarva(s), gi = gondja.filter(x => x.a >= g.a && x.a <= g.b);      // a több részen átnyúló kérdés az elsőnél látszik
      if (!k || S[l[k - 1].b].hova_id !== s.honnan_id) pont(s.honnan_id);
      if (mind || gi.length) {
        rendben();
        const sor = (m, cim, x) => x ? `<span class="asor">${adatIkon(m)}${cim}: <strong>${esc(x)}</strong></span>` : '';
        ki += `<li class="${!s.nyitas ? 'hi' : s.elbontas ? 'el' : z ? 'za' : s.villamositas && s.villamositas !== 'nem' ? 'vi' : ''}">${gi.map(x => `<button class="gondk a-${x.m}" ${x.id ? `data-t="kerdes" data-kid="${esc(x.id)}"` : 'data-t="szerk" data-m="nyitas"'} data-a="${x.a}" data-b="${x.b}">${adatJel(x.m)}<strong>${esc(resz(x.a, x.b))}</strong><span class="gsz">${FIGY}${x.id ? 'A források mást mondanak' : 'Hiányzik, mikor nyílt meg'}</span>${x.id ? `<span>${vagy(x)}?</span>` : ''}<em>${x.id ? 'Eldöntöm' : 'Beírom'} ›</em></button>`).join('')}
          ${mind ? `<button data-t="resz" data-a="${g.a}" data-b="${g.b}">${sor('nyitas', 'Megnyílt', gi.some(x => x.m === 'nyitas') ? '' : szepDatum(s.nyitas))}${sor('villamositas', 'Villamosítva', s.villamositas === 'nem' ? '' : szepDatum(s.villamositas))}${sor('bezarasok', zarva({ bezarasok: s.bezarasok }) ? 'Bezárás' : 'Szünetelt', szepIdo(s.bezarasok))}${sor('elbontas', 'Elbontva', szepDatum(s.elbontas))}${sajat(g) ? `<em>${JO} javítottad vagy megerősítetted</em>` : gi.some(x => x.m === 'nyitas') ? '<span class="halk">A szakasz minden adata</span>' : ''}</button>` : ''}</li>`;
      }
      for (let i = g.a; i <= g.b; i++) pont(S[i].hova_id);
    });
    rendben();
    const db = (IDX.vonalAllomasai.get(n.id) || []).length;
    return `<h2 class="vcim">${vszam(v.vonal_szam)}<span>${esc(vonalNev(v))}</span></h2>${sav(o)}
      <h3>A vonal dátumai</h3><p class="halk szoros">Egy szín egy dátum. A térképen a széles sáv ugyanilyen színű.</p>${vonalAdatok(n, n.id)}<h3>Állomások és szakaszok</h3>
      ${gondos ? szurok('vonalsz', [...(gondos ? [['gond', 'Ahol gond van', gondos]] : []), ...GONDOK.filter(m => o[m]).map(m => [m, ADAT[m].nev, o[m]]), ['mind', 'Minden állomás', db]], sz) : ''}
      ${gondos ? '' : `<p class="info" style="margin-top:18px">${JO} Ezen a vonalon nem tudunk hibáról. Ha látod, hogy egy dátum jó, kattints a szakaszra, és erősítsd meg.</p>`}<ol class="sin${mind ? '' : ' szurt'}">${ki}</ol><p class="sorb"><button data-t="jelez" data-targy="${esc(v.vonal_nev)}" data-szoveg="Hiányzik erről a vonalról egy állomás. A neve: ">＋ Hiányzó állomás</button><button class="torol" data-t="jelez" data-targy="${esc(v.vonal_nev)}" data-szoveg="Ez a vonal nem létezett, vagy kétszer szerepel. Törlendő.">${KUKA}Törlendő vonal</button></p>`;
  },
  resz: n => { const v = vonal(n.a); return `${fajta('szakasz')}<h2>${esc(resz(n.a, n.b))}</h2><button class="kis" data-t="vonal" data-id="${esc(v.vonal_szam)}">${vonalJel(v)}</button>
    <dl>${MEZOK.map(m => {
      // egy dátum szakaszán belül a többi adat részenként más lehet: azt ott lehet javítani
      if (S.slice(n.a, n.b + 1).some(s => (s[m] || '') !== (S[n.a][m] || ''))) return adatSor(MEZONEV[m], '', 'részenként más', `<button data-t="vonal" data-id="${esc(v.vonal_szam)}" data-sz="mind" data-am="${m}">Megnézem</button>`, '', m);
      const x = szep(m, S[n.a][m]), k = KULCS.szakaszok(SZ[n.a]), e = sajatE(m, k) || (x ? eredete(n.a, m) : szakembertol(SZ[n.a], m) ? 'ember' : m === 'nyitas' ? 'nincs' : ''), q = nyitottKerdesek().find(q => q.m === m && q.a <= n.b && q.b >= n.a);
      return adatSor(MEZONEV[m], x, m === 'nyitas' ? 'nem tudjuk' : e ? NEMV[m] : 'nincs adat', q ? `<button class="fo" data-t="kerdes" data-kid="${esc(q.id)}">Eldöntöm</button>` : joGomb(m, k, x, `data-a="${n.a}" data-b="${n.b}"`, e) + `<button data-t="szerk" data-a="${n.a}" data-b="${n.b}" data-m="${m}" aria-label="${MEZONEV[m]} javítása">${x ? 'Javítom' : 'Beírom'}</button>` + (x && !q && m !== 'nyitas' ? torolG(`data-a="${n.a}" data-b="${n.b}"`, m) : ''), e, m, q ? 'A források mást mondanak' : m === 'nyitas' && !x ? 'Ezt nem tudjuk' : '');
    }).join('')}</dl><p>${uzenetGomb}</p>`; },
  szerk: n => {
    const allomas = n.id != null, r = allomas ? A.get(n.id)[n.m] || '' : S[n.a][n.m] || '';
    const cim = allomas ? esc(nevE(n.id)) : vonalJel(vonal(n.a)), u = n.m === 'bezarasok' && r ? idoszakok(r).at(-1) : { a: r === 'nem' ? '' : r, b: '' };
    const kerdo = x => x.replace('?', ''), ossz = [];
    if (!allomas) { const [x, y] = TAR_V.get(SZ[n.a].vonal_szam); for (let i = x; i <= y; i++) ossz.push(i); }
    const vl = allomas && vonallal(n.id), kesz = n.m === 'allomas_nyitas' ? ['A vonallal együtt nyílt', szepDatum(vl.ny) + (vl.vonal ? `, ${vl.vonal}. számú vonal` : '')]
      : n.m === 'bezarasok' && r.includes('|') ? ['Az utolsó időszak téves, vegyük ki', ''] : n.m === 'bezarasok' && allomas ? vl.zart ? ['A vonallal együtt zárt be', szepDatum(vl.z)] : ['Nem zárták be', 'a vonallal együtt ma is nyitva van']
      : { villamositas: ['Nem villamosították', ''], bezarasok: ['Nem zárták be', ''], elbontas: ['Nem bontották el', ''] }[n.m];
    const szoveges = n.m === 'nev', tipus = n.m === 'tipus';
    return `${adatJel(adatE({ m: n.m }))}<h2>${KERDES[n.m]}</h2><p>${allomas ? cim : `<b>${esc(resz(n.a, n.b))}</b><br>${cim}`}<br>Most ez szerepel: <b>${esc(szep(n.m, r) || (n.m === 'allomas_nyitas' ? 'a vonallal együtt nyílt' : allomas && n.m === 'bezarasok' ? 'a vonallal együtt' : 'nincs adat'))}</b></p>${allomas ? '' : korulotte(n.a, n.b, n.m)}<form id="urlap" novalidate>
      ${tipus ? `<label><span>Fajtája</span><select id="d1">${[...new Set([r, ...VALASZTHATO])].filter(Boolean).map(t => `<option>${esc(t)}</option>`).join('')}</select></label>`
        : szoveges ? `<label><span>A helyes név</span><input id="d1" autocomplete="off" maxlength="120" value="${esc(r)}"></label>`
        : `${kesz ? `<fieldset class="valasz"><legend class="cim">Mi a helyes?</legend><label><input type="radio" name="mod" id="teves" ${n.torol || allomas && !r ? 'checked' : ''}><span>${kesz[0]}${kesz[1] ? `<small>${esc(kesz[1])}</small>` : ''}</span></label><label><input type="radio" name="mod" id="masnap" ${n.torol || allomas && !r ? '' : 'checked'}><span>${n.m === 'bezarasok' ? allomas ? 'Külön zárták be, beírom' : 'Bezárták, beírom, mikor' : allomas ? 'Más napon, beírom' : 'Megtörtént, beírom, mikor'}</span></label></fieldset>` : ''}<div id="datumok" class="racs">${datumMezo(n.m === 'bezarasok' ? 'Mikortól volt zárva?' : 'A helyes dátum', kerdo(u.a))}
          ${n.m === 'bezarasok' ? `<div><span class="cim">Megnyílt újra?</span><label class="pipa"><input type="radio" name="ujra" value="n" ${u.b ? '' : 'checked'}>Nem, azóta is zárva van</label><label class="pipa"><input type="radio" name="ujra" value="i" ${u.b ? 'checked' : ''}>Igen, ekkor:</label><input id="d2" aria-label="Újranyitás dátuma" autocomplete="off" value="${esc(kerdo(u.b))}"><p class="ert" id="e2" aria-live="polite"></p>${r.includes('|') ? '<p class="halk">Ez az utolsó időszak. A korábbiak megmaradnak.</p>' : ''}</div>` : ''}
          <label class="pipa"><input type="checkbox" id="biz" ${/\?/.test(u.a) ? 'checked' : ''}>Nem vagyok benne biztos</label></div>`}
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
      ${adatJel(q.m)}<h2>${KERDES[q.m]}</h2><p><b>${esc(resz(q.a, q.b))}</b><br>${vonalJel(vonal(q.a))}</p>${jegyzet ? `<p class="info">${esc(jegyzet)}</p>` : ''}${korulotte(q.a, q.b, q.m)}
      ${q.o.map((o, k) => `<div class="val"><span class="halk">${azonosDatum(o.ertek, q.most) ? 'Most ez van a térképen' : o.eredet === 'ai_kereses' ? 'Az interneten talált adat' : o.eredet === 'irodalom' ? 'Könyvben talált adat' : 'Másik korábbi adatunk'}</span><b>${elteres(szep(q.m, q.o.find(x => x !== o && x.ertek !== o.ertek)?.ertek), szep(q.m, o.ertek) || (q.m === 'bezarasok' ? 'nem volt zárva' : 'nincs dátum'))}</b>${/jobban alátámasztott\.$/.test(o.indoklas) && !o.indoklas.replace(TOLTELEK, '').trim() ? '<p class="jobb">Ezt több forrás támasztja alá</p>' : ''}<p>${o.forrasok.length ? 'Forrás: ' + o.forrasok.map(f => /^https?:/.test(f.link) ? `<a href="${esc(f.link)}" target="_blank" rel="noopener">${esc(f.nev)}</a>` : esc(f.nev)).join(', ') : 'Nincs hozzá forrásunk.'}</p><button class="fo" data-t="valaszt" data-k="${k}">Ez a helyes</button></div>`).join('')}
      <div class="sorb"><button data-t="szerk" data-a="${q.a}" data-b="${q.b}" data-m="${q.m}" data-q="1">Egyik sem, beírom</button><button data-t="kihagy">Nem tudom, következő</button></div>`;
  },
  allomas: n => {
    const a = A.get(n.id), v = vonalai(n.id), vl = vonallal(n.id), id = `data-id="${esc(n.id)}"`, megsz = /^megszűnt/.test(a.tipus) && !a.bezarasok;
    const g = (m, sz = 'Javítom') => `<button data-t="${m === 'hely' ? 'hely' : 'szerk'}" data-m="${m}" ${id} aria-label="${MEZONEV[m]} javítása">${sz}</button>`;
    const er = m => sajatE(m, n.id) || (m === 'hely' ? helyEredet(n.id) : allEredet(n.id, m)), tip = a.tipus === '&nbsp' || a.tipus === 'ismeretlen' ? '' : a.tipus;
    // egy sor; auto: a vonalból számolt érték, amikor az állomásnak nincs saját dátuma
    const sor = (m, cim, ertek, nincs, van, baj, megj, auto) => { const e = er(m) || (auto ? 'auto' : 'nincs'); return adatSor(cim, ertek, nincs, joGomb(m, n.id, van, id, e) + g(m, ertek ? 'Javítom' : 'Beírom') + (/nyitas|bezar/.test(m) && a[m] ? torolG(id, m) : ''), e, m === 'allomas_nyitas' ? 'nyitas' : m, baj, megj); };
    return `${fajta('allomas')}<h2>${esc(a.nev)}</h2>${v.length > 1 ? `<p class="cim" style="margin-bottom:0">Melyik vonalát mutassuk?</p><div class="szurok">${v.map(x => `<button data-t="avonal" data-id="${esc(x.vonal_szam)}" aria-pressed="${x.vonal_szam === n.vsz}">${vonalJel(x)}</button>`).join('')}</div>` : ''}<dl>
      ${sor('nev', 'Neve', a.nev, '', true)}${sor('tipus', 'Fajtája', tip, 'nem tudjuk', !!tip)}
      ${sor('allomas_nyitas', 'Megnyitás', szep('nyitas', a.allomas_nyitas || vl.ny), 'nem tudjuk', !!(a.allomas_nyitas || vl.ny), '', a.allomas_nyitas ? '' : vl.ny ? `a ${vl.vonal && 'legrégebbi, ' + vl.vonal + '. számú '}vonalával együtt nyílt` : '', !!vl.ny)}
      ${sor('bezarasok', 'Bezárás', a.bezarasok ? szep('bezarasok', a.bezarasok) : megsz ? '' : vl.zart ? (szepDatum(vl.z) + ' óta zárva') : 'ma is nyitva', 'megszűnt, de nem tudjuk, mikor', !megsz, '', a.bezarasok || megsz ? '' : vl.zart ? 'a vonallal együtt zárt be' : 'a vonal is nyitva van itt', !megsz)}
      ${adatSor('Helye', !helye(n.id) ? '' : helyGond(n.id) ? 'becsült hely' : 'megvan a térképen', 'nincs a térképen', map ? joGomb('hely', n.id, helye(n.id), id, er('hely')) + g('hely', helye(n.id) ? 'Máshol van' : 'Megmutatom') : '', er('hely'), 'hely', helyGond(n.id) ? 'Nem tudjuk biztosan, hol van' : '')}</dl><p class="sorb"><button class="torol" data-t="jelez" data-targy="${esc(a.nev)}" data-szoveg="Ez az állomás sosem létezett, vagy kétszer szerepel. Törlendő.">${KUKA}Törlendő állomás</button><button data-t="jelez" data-targy="${esc(a.nev)}" data-szoveg="Hiányzik mellőle egy állomás. A neve: ">＋ Hiányzik mellőle egy</button></p><p>${uzenetGomb}</p>
      ${n.vsz ? `<h3>A vonala</h3><button class="vonalra" data-t="vonal" data-id="${esc(n.vsz)}">${vonalJel(IDX.vonal.get(n.vsz))}</button>${vonalAdatok(n, n.vsz)}` : ''}`;
  },
  uzenet: n => `<h2>Mit szeretnél jelezni?</h2><p>${n.targy ? 'Erről: <b>' + esc(n.targy) + '</b>. ' : ''}Írd le a saját szavaiddal, például ha hiányzik egy állomás vagy egy egész vonal.</p><form id="urlap" novalidate><label><span>Üzenet</span><textarea id="d1" rows="6" maxlength="3000">${esc(n.szoveg || '')}</textarea></label>${forrasSor()}${lezaro}</form>`,
  javitasaim: () => {
    const be = (POSTA || []).filter(b => b.sajat);
    return (!J.length ? `<h2>Nincs beküldendő javítás</h2><p>Amit javítasz vagy jónak jelölsz, itt gyűlik össze, és egyszerre küldheted be.</p>` : `<h2>Ezeket javítottad</h2><p>Nézd át, aztán küldd be. Egy másik szakember is megnézi, és ha ő is jónak látja, kikerül a térképre.</p><ul class="jav">${J.map((j, k) => javSor(j, `<button class="kis" data-t="torol" data-k="${k}">Elvetem</button>`)).join('')}</ul>
    <form id="urlap" novalidate><label><span>A neved</span><input id="nev" autocomplete="name" maxlength="80" value="${esc(localStorage.getItem('vtt-szerkeszto-nev') || '')}"></label><p class="halk szoros">Ha a javítás bekerül, a neved a forrás mellé kerül, és nyilvánosan is olvasható lesz.</p><p class="ert rossz" id="baj" role="alert"></p><button class="fo" id="kuldes">Beküldöm (${J.length} javítás)</button></form>`)
      + (be.length ? `<h3>Amit már beküldtél</h3>${be.map(kartya).join('')}` : '');
  },
  kesz: n => `<h2>Köszönjük, ${esc(n.nev)}!</h2><p>${n.db} javításod megérkezett. Ha egy másik szakember is jónak látja, megjelenik a térképen.</p>${Postalada.proba ? '<p class="info">Ez az előnézet: a javítás csak ebben a böngészőben látszik.</p>' : ''}<div class="sorb"><button class="fo" data-t="ellenor">Megnézem mások javításait</button><button data-t="lista">Tovább a vonalakhoz</button></div>`,
};
const targya = j => j.t === 'uzenet' ? j.targy || 'Üzenet' : j.t === 'allomasok' ? allomasNev(j.k[0]) : (([, a], [, , b]) => allomasNev(a) + ' – ' + allomasNev(b))(j.k[0].split('|'), j.k.at(-1).split('|'));
const vonala = j => j.t === 'szakaszok' ? IDX.vonal.get(j.k[0].split('|')[0])?.vonal_nev || '' : '';
const leiras = j => [targya(j), vonala(j), j.t === 'uzenet' ? j.e : MEZONEV[j.m] + ': ' + (j.e === j.r ? '' : (szep(j.m, j.r) || 'nincs adat') + ' helyett ') + (szep(j.m, j.e) || uresE(j, j.e))].filter(Boolean).join(' · ');

function datumFigyel(be, ki) {
  const f = () => { const v = $(be).value.trim(), x = ertelmez(v); $(ki).textContent = !v ? '' : x ? 'Így értjük: ' + szepDatum(x) : 'Ezt nem értjük dátumnak. Írd például így: 1884. július 15.'; $(ki).classList.toggle('rossz', !!v && !x); };
  $(be).addEventListener('input', f); f();
}
/* A megnyitott kérdés; ha már eldőlt, a szűrésben utána következő */
let ellSz = 'ram', ellM = '';
const ellLista = cs => cs[ellSz][1].filter(b => !ellM || adatE(b.javitas) === ellM);
/* Fent: kire vár; alatta: melyik adatról szól */
function ellenorSzurok(cs) {
  const l = cs[ellSz][1], fajtak = Object.keys(ADAT).filter(m => l.some(b => adatE(b.javitas) === m));
  if (!fajtak.includes(ellM)) ellM = '';
  return `<div class="valto" role="group" aria-label="Mire vár">${Object.entries(cs).map(([k, [t, l]]) => `<button data-t="ellsz" data-k="${k}" aria-pressed="${k === ellSz}">${t} <span>${l.length}</span></button>`).join('')}</div>`
    + (fajtak.length > 1 ? szurok('ellm', [['', 'Minden adat', l.length], ...fajtak.map(m => [m, ADAT[m].nev, l.filter(b => adatE(b.javitas) === m).length])], ellM) : '');
}
function kerdesE(n, kovetkezo) {
  const l = nyitottKerdesek(), q = !kovetkezo && l.find(q => q.id === n.kid); if (q) return q;
  const i = KERD.findIndex(q => q.id === n.kid), t = teendok(l.find(q => q.id === n.kid)?.m || KERD[i]?.m).filter(q => q.o), uj = t.find(q => KERD.indexOf(q) > i) || t.find(q => q.id !== n.kid);
  if (uj) n.kid = uj.id; return uj;
}
const baj = t => { $('#baj').textContent = t; $('#baj').scrollIntoView({ block: 'nearest' }); };
const UTANA = {
  szabo(n, helyben) {
    szSav(n); szKartya(n); szValtozas(n);
    if (map) { tisztit(); szTerkep(n, true); if (!helyben) { const [a, b] = TAR_V.get(n.id), p = S.slice(a, b + 1).flatMap(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(Boolean); if (p.length) oda(p); } }
    $('#forr').value = n.f; $('#forr').oninput = () => { n.f = $('#forr').value; };
    $('#szmentes').onsubmit = ev => {
      ev.preventDefault();
      const l = szMind(n), f = $('#forr').value.trim();
      if (vazlatai(n).some(v => v.rossz)) return baj('Az egyik dátumot nem értjük, nézd meg fent.');
      for (const g of l) {
        const h = g.m === 'nyitas' && !g.e ? 'Itt nincs dátum.' : S.slice(g.a, g.b + 1).map((s, x) => { const uj = { ...s }; for (const v of vazlatai(n)) uj[v.m] = v.r.find(y => g.a + x >= y.a && g.a + x <= y.b).e; return mezoHiba('szakaszok', g.m, g.e, uj); }).find(Boolean);
        if (h) return baj(resz(g.a, g.b) + ': ' + h);
      }
      if (!f) return baj('Írd be, honnan tudod. Enélkül nem tudjuk elfogadni.');
      utolsoForras = f;
      javitTobb(l.map(g => ({ t: 'szakaszok', k: kulcsai(g.a, g.b), m: g.m, e: g.e, r: g.r, f })), 'átrajzolt szakaszok, ' + n.id + '. vonal', 'Megjegyeztük az új felosztást.');
      for (const m of MEZOK) vazlat.delete(n.id + '|' + m); n.r = null; vissza(1, ut[hol - 1] ? null : { v: 'vonal', id: n.id, am: n.m });
    };
  },
  lista(n, helyben) {
    tisztit();
    const rajz = () => {
      const alap = listaAlap(), l = listaRend(alap.filter(v => gondAll(v, SZU.all))), q = norm(SZU.q.trim()), al = SZU.all === 'mind' && !szuroDb() ? allomasKeres(q, 5) : [];
      $('#allsz').innerHTML = szurok('listasz', [['mind', 'Mind'], ...GONDOK.map(k => [k, ADAT[k].nev]), ['jo', 'Nincs gond']].map(([k, t]) => [k, t, alap.filter(v => gondAll(v, k)).length]).filter(([k, , db]) => db || k === SZU.all || k === 'mind'), SZU.all);
      const db = szuroDb(); $('#szdb').hidden = !db; $('#szdb').textContent = db; $('#torolsz').hidden = !szurve();
      $('#tdb').textContent = szurve() ? l.length + ' vonal (összesen ' + VON.length + ')' : VON.length + ' vonal';
      $('#vl').innerHTML = al.map(a => `<button class="all" data-t="allomas" data-id="${esc(a.allomas_id)}">${jelkep('allomas')}<strong>${esc(a.nev)}</strong><span class="halk">állomás</span></button>`).join('')
        + l.map(v => { const o = VALL.get(v.vonal_szam); return `<button data-t="vonal" data-id="${esc(v.vonal_szam)}" ${GONDOK.includes(SZU.all) ? `data-sz="${SZU.all}"` : ''}>${vszam(v.vonal_szam)}<span><strong>${esc(vonalNev(v))}</strong>${sav(o, true)}${gondJel(o) ? `<span class="gjk">${gondJel(o)}</span>` : ''}</span>${gondJel(o) ? '' : JO}</button>`; }).join('')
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
      const l = teendok(), hiv = TSZ.mit === 'hely', van = TSZ.q.trim() || TSZ.hu || TSZ.lat || TSZ.mit === 'nyitas' && TSZ.baj;
      $('#tdb').textContent = l.length + (hiv ? ' állomás' : ' szakasz'); $('#torolsz').hidden = !van;
      $('#tl').innerHTML = l.slice(0, TSZ.db).map(g => hiv ? `<li data-all="${esc(g)}"><div><strong><button class="kis nevg" data-t="allomas" data-id="${esc(g)}">${esc(nevE(g))}</button></strong>${vonalai(g).slice(0, 2).map(vonalJel).join('')}</div><button data-t="hely" data-id="${esc(g)}">Megmutatom</button></li>`
        : `<li data-a="${g.a}" data-b="${g.b}"><div><strong>${esc(resz(g.a, g.b))}</strong>${vonalJel(vonal(g.a))}<p class="mibaj">${FIGY}<span>${g.o ? vagy(g) + '?' : 'Hiányzik, mikor nyílt meg'}</span></p></div>${g.o ? `<button data-t="kerdes" data-kid="${esc(g.id)}">Eldöntöm</button>` : `<button data-t="szerk" data-a="${g.a}" data-b="${g.b}" data-m="nyitas">Beírom</button>`}</li>`).join('')
        + (l.length > TSZ.db ? `<li><button class="meg" data-t="meg">Még ${Math.min(60, l.length - TSZ.db)} mutatása</button></li>` : '') || `<li>${van ? 'Ezekkel a szűrőkkel nincs találat.' : 'Itt már nincs teendő, köszönjük!'}</li>`;
      if (!map) return;
      tisztit();
      if (hiv) for (const id of l) { const h = helye(id); if (h) L.circleMarker(h, { radius: 4, color: '#fff', weight: 1, fillColor: ADAT.hely.szin, fillOpacity: 1, interactive: false }).addTo(kiemelt); }
      else { const p = l.map(g => S.slice(g.a, g.b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1])).filter(x => x.length); if (p.length) L.polyline(p.flat(), { ...FENY, color: ADAT[TSZ.mit].szin, opacity: .45, weight: 12, renderer: fenyVaszon }).addTo(kiemelt); }
    };
    let ora; $('#tq').oninput = () => { TSZ.q = $('#tq').value; TSZ.db = 60; clearTimeout(ora); ora = setTimeout(() => nez === n && rajz(), 120); };
    rajz();
  },
  ellenor() {       // a kártyák a térképen is ott vannak, az adatfajta színével
    if (!map) return; tisztit();
    const l = !POSTA || postaHiba ? [] : { ram: POSTA.filter(ramVar), vita: POSTA.filter(b => b.allapot === 'vitas'), mas: POSTA.filter(b => b.allapot === 'uj' && !ramVar(b)), kesz: POSTA.filter(b => /elfogadva|elutasitva/.test(b.allapot)) }[ellSz].filter(b => !ellM || adatE(b.javitas) === ellM);
    for (const { javitas: j } of l) {
      const sz = helyeJ(j), szin = ADAT[adatE(j)].szin;
      if (sz) { const p = S.slice(sz[0], sz[1] + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1]); if (p.length) L.polyline(p, { pane: 'feny', renderer: fenyVaszon, color: szin, weight: 15, opacity: .5, interactive: false }).addTo(kiemelt); }
      else if (j.t === 'allomasok' && helye(j.k[0])) L.circleMarker(helye(j.k[0]), { radius: 8, color: '#fff', weight: 2, fillColor: szin, fillOpacity: 1, interactive: false }).addTo(kiemelt);
    }
  },
  vonal(n, helyben) {
    const t = TAR_V.get(n.id); if (!t) return;
    kiemel(...t, helyben, { egesz: true, m: n.am || 'nyitas' });
    if (map && ['hely', 'gond', 'mind'].includes(n.sz)) for (const x of IDX.vonalAllomasai.get(n.id) || []) if (A.has(x.allomas_id) && helyGond(x.allomas_id)) { const h = helye(x.allomas_id); if (h) L.circleMarker(h, { radius: 5, color: '#fff', weight: 1.5, fillColor: ADAT.hely.szin, fillOpacity: 1, interactive: false }).addTo(kiemelt); }
  },
  resz: (n, helyben) => kiemel(n.a, n.b, helyben, { m: n.m || 'nyitas' }),
  kerdes: n => { const q = kerdesE(n); if (q) kiemel(q.a, q.b, false, { m: q.m }); else tisztit(); },
  /* Az állomással együtt a vonala is kijelölődik, mint a nyilvános térképen; ha már az volt kijelölve, a térkép nem mozdul */
  allomas(n, helyben) {
    if (!map) return;
    const h = helye(n.id), volt = felirat?.vsz, t = TAR_V.get(n.vsz);
    tisztit();
    if (t) kiemel(...t, helyben || volt === n.vsz && h && map.getBounds().contains(h), { egesz: true, m: n.am || 'nyitas', all: n.id });
    if (!h) return;
    L.marker(h, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'ezpont', iconSize: [22, 22] }) }).addTo(kiemelt);
    if (!helyben && !felirat) map.setView(h, Math.max(11, map.getZoom()), { animate: false });
  },
  szerk(n) {
    const allomas = n.id != null, datumos = !['nev', 'tipus'].includes(n.m);
    if (datumos) datumFigyel('#d1', '#e1');
    if ($('#d2')) { datumFigyel('#d2', '#e2'); $('#d2').addEventListener('input', () => { $('[name=ujra][value=i]').checked = true; }); }
    if ($('#teves')) { const f = () => { $('#datumok').hidden = $('#teves').checked; }; $('#teves').onchange = f; $('#masnap').onchange = () => { f(); $('#d1').focus(); }; f(); }
    /* amit beírsz, azonnal ott van a térképen is, a többi dátum között */
    const elonezet = () => { if (!felirat || !datumos) return; const d = ertelmez($('#d1').value); felirat.uj = d && rovid(szepDatum(d)); feliratRajz(); };
    if (datumos && !allomas) $('#d1').addEventListener('input', elonezet);
    const tart = () => { const a = +$('#tol').value, b = +$('#ig').value; return a <= b ? [a, b] : null; };
    if (!allomas) {
      const f = () => { const t = tart(); if (!t) return baj('Az „Eddig” állomás a vonalon előbb van, mint az „Innen”.'); baj(''); kiemel(...t, false, { m: n.m }); elonezet(); const v = masVonalak(...t); $('#kozos').hidden = !v.length; $('#kozos').textContent = 'Ezt a pályát más vonal is használja (' + v.join(', ') + '). Ott is kijavítjuk, neked nincs vele dolgod.'; };
      $('#tol').onchange = $('#ig').onchange = f; f();
    }
    $('#urlap').onsubmit = ev => {
      ev.preventDefault();
      let f = $('#forr').value.trim(); const regi = allomas ? A.get(n.id)[n.m] || '' : S[n.a][n.m] || '', t = allomas ? null : tart();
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
      if (!f && e === regi && $('#teves')?.checked) f = MEGER;
      if (!f) return baj('Írd be, honnan tudod. Enélkül nem tudjuk elfogadni.');
      if (e === regi && (allomas || (t[0] === n.a && t[1] === n.b)) && !n.q && !datumos) return baj('Ez ugyanaz, mint ami most szerepel.');
      if (f !== MEGER) utolsoForras = f;
      javit({ t: allomas ? 'allomasok' : 'szakaszok', k: allomas ? [n.id] : kulcsai(...t), m: n.m, e, r: regi, f });
      const e1 = ut[hol - 1], e2 = ut[hol - 2];      // ugyanaz a szűrés, ugyanott a listában
      if (!allomas && !n.q && e1?.v === 'resz' && e2?.v === 'vonal') vissza(2); else if (n.q && ['vonal', 'resz'].includes(e2?.v)) vissza(2); else vissza(1, e1 ? null : allomas ? { v: 'allomas', id: n.id } : { v: 'vonal', id: SZ[n.a].vonal_szam });
    };
  },
  uzenet(n) {
    $('#urlap').onsubmit = ev => { ev.preventDefault(); const e = $('#d1').value.trim(); if (!e) return baj('Írj ide valamit.'); javit({ t: 'uzenet', targy: n.targy || '', e, f: $('#forr').value.trim() }, 'Hozzáadtuk a beküldendőkhöz.'); vissza(); };
  },
  javitasaim() {
    tisztit();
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
      J = J.filter(j => !csomag.some(c => c.id === j.id));
      lepes({ t: 'kuld', jav: csomag.map(({ leiras, ...j }) => j), cim: 'beküldés, ' + csomag.length + ' javítás' }); mentes();
      mutat({ v: 'kesz', nev, db: csomag.length }, true); postaTolt();
    };
  },
};
const MEGER = 'saját ismeret alapján megerősítve';
const TETT = {
  szabo: d => mutat({ v: 'szabo', id: d.id, m: d.m }), szmezo: d => { mutat({ v: 'szabo', id: nez.id, m: d.k }, true); $(`[data-t=szmezo][data-k=${d.k}]`).focus(); },
  sztorol: () => { const n = nez, g = n.r[n.k]; szJegyez(n, 'törlés, ' + resz(g.a, g.b)); g.e = n.m === 'bezarasok' ? idoszakIr(idoszakBont(g.e).slice(0, -1)) : ''; n.irt = null; mutat(n, true); },
  jelez: d => mutat({ v: 'uzenet', targy: d.targy, szoveg: d.szoveg }), szvalaszt: d => szValaszt(nez, +d.i), film: () => film(nez),
  szlep: d => { const n = nez, k = +d.k; szJegyez(n, 'határ arrébb léptetve'); if (!szHatar(n, k, n.r[k].a + +d.d)) n.mult.pop(); mutat(n, true); lap.querySelector(`[data-t=szlep][data-k="${d.k}"][data-d="${d.d}"]`)?.focus(); },
  szfel: () => { const g = nez.r[nez.k]; szVag(nez, Math.ceil((g.a + g.b + 1) / 2)); },
  szossz: () => { const n = nez; szJegyez(n, 'összevonás'); n.r[n.k - 1].b = n.r[n.k].b; n.r.splice(n.k, 1); n.k--; n.irt = null; mutat(n, true); },
  vissza: () => vissza(), lista: () => mutat({ v: 'lista' }),
  ertem: () => { kapcsolo('vtt-szerk-bevezeto', '1'); lap.querySelector('.bev').remove(); },
  nyit: (d, b) => { SZU.nyitva = !SZU.nyitva; $('#reszl').hidden = !SZU.nyitva; b.setAttribute('aria-expanded', SZU.nyitva); },
  listasz: d => { SZU.all = d.k; nez.frissit(); $(`#allsz [data-k=${d.k}]`).focus(); },
  szu: (d, b) => { SZU[d.m] = d.k; for (const x of b.parentNode.children) x.setAttribute('aria-pressed', x === b); nez.frissit(); },
  torolsz: () => { Object.assign(SZU, ALAPSZ); mutat(nez, true); },
  mit: d => { Object.assign(TSZ, { mit: d.k, db: 60 }); mutat(nez, true); $(`[data-t=mit][data-k=${d.k}]`).focus(); },
  tbaj: d => { TSZ.baj = d.k; TSZ.db = 60; mutat(nez, true); }, tkapcs: d => { TSZ[d.k] = !TSZ[d.k]; TSZ.db = 60; mutat(nez, true); },
  ttorol: () => { Object.assign(TSZ, ALAPT); mutat(nez, true); }, meg: () => { TSZ.db += 60; mutat(nez, true); },
  ellsz: d => { ellSz = d.k; ellM = ''; map?.fitBounds(ORSZAG, { animate: false }); mutat(nez, true); }, ellm: d => { ellM = d.k; mutat(nez, true); },
  vadat: d => { nez.am = d.k; mutat(nez, true); $(`[data-t=vadat][data-k=${d.k}]`)?.focus(); }, avonal: d => { nez.vsz = d.id; mutat(nez, true, true); },
  vonalsz: d => { nez.sz = d.k; if (MEZOK.includes(d.k)) nez.am = d.k; mutat(nez, true); },
  jo(d) {
    const f = MEGER, dm = d.m || 'hely';
    if (d.id != null) { const a = A.get(d.id), h = dm === 'hely' ? a.szelesseg + ', ' + a.hosszusag : a[dm] || ''; javit({ t: 'allomasok', k: [d.id], m: dm, e: h, r: h, f }, 'Megjegyeztük, hogy ez jó.'); }
    else { const e = S[d.a][d.m]; javit({ t: 'szakaszok', k: kulcsai(+d.a, +d.b), m: d.m, e, r: e, f }, 'Megjegyeztük, hogy ez jó.'); }
    mutat(nez, true);
  },
  ellenor: () => { mutat({ v: 'ellenor' }); postaTolt(); },
  kerdes: d => mutat({ v: 'kerdes', kid: d.kid }),
  szavaz: (d, b) => szavaz(b.closest('.ell').dataset.id, d.v === 'vissza' ? null : true),
  nemjo: (d, b) => { const f = b.closest('.ell').querySelector('form'); b.parentNode.hidden = true; f.hidden = false; f.querySelector('textarea').focus(); },
  csuk: d => { if (!csukott.delete(d.k)) csukott.add(d.k); mutat(nez, true); },
  valaszol: (d, b) => { const id = b.closest('.ell').dataset.id; valaszra = { b: id, h: d.h, nev: d.nev }; nyitottSzal.add(id); mutat(nez, true); lap.querySelector('.iro[data-h]:not([data-h=""]) textarea')?.focus(); },
  async hozzatorol(d, b) {
    const id = b.closest('.ell').dataset.id, x = POSTA.find(p => p.id === id), h = x.hozza.find(h => h.id === d.h);
    if (await hozza(id, 'hozzatorol', { hid: d.h })) { lepes({ t: 'hki', id, h: { szoveg: h.szoveg, valasz: h.valasz }, cim: 'törölt hozzászólás, ' + javCim(x.javitas) }); mutat(nez, true); uzen('Töröltük a hozzászólásodat.'); }
  },
  odavisz: (d, b) => { const x = b.closest('.ell, li').dataset; const j = POSTA?.find(p => p.id === x.id)?.javitas;
    if (x.a) { fokusz = new Set([SZ[+x.a].vonal_szam]); szinez(); }
    if (x.a) return kiemel(+x.a, +x.b, false, { m: j && ADAT[j.m] ? j.m : 'nyitas', uj: j && j.e !== j.r && j.t === 'szakaszok' ? (rovid(szep(j.m, j.r)) || 'nincs adat') + ' → ' + (rovid(szep(j.m, j.e)) || 'nincs') : '' });
    const vsz = foVonal(x.all); fokusz = vsz ? new Set([vsz]) : null; szinez();
    UTANA.allomas({ id: x.all, vsz }); if (j?.m !== 'hely' || !map) return;
    const r = pontja(j.r), u = pontja(j.e), p = (h, szin, nev) => L.circleMarker(h, { radius: 9, color: '#fff', weight: 2.5, fillColor: szin, fillOpacity: 1, interactive: false }).bindTooltip(nev, { permanent: true, className: 'nev', direction: 'top', offset: [0, -8] }).addTo(kiemelt);
    tisztit(); if (r && u) L.polyline([r, u], { color: '#14181b', weight: 2, dashArray: '4 6', interactive: false }).addTo(kiemelt);
    if (r) p(r, '#8a949b', 'most itt van'); if (u) p(u, ADAT.hely.szin, 'a javaslat'); map.fitBounds(L.latLngBounds([r || u, u || r]).pad(.6), { maxZoom: 15, animate: false });
  },
  vonal: d => mutat({ v: 'vonal', id: d.id, sz: d.sz, am: d.am || (MEZOK.includes(d.sz) ? d.sz : undefined) }), allomas: d => mutat({ v: 'allomas', id: d.id }), resz: d => mutat({ v: 'resz', a: +d.a, b: +d.b, m: d.m }),
  szerk: d => mutat(d.id != null ? { v: 'szerk', id: d.id, m: d.m, torol: d.torol } : { v: 'szerk', a: +d.a, b: +d.b, m: d.m, q: d.q, torol: d.torol }),
  uzenet: () => mutat({ v: 'uzenet', targy: nez.v === 'resz' ? resz(nez.a, nez.b) : nez.v === 'allomas' ? nevE(nez.id) : '' }),
  forras: () => { $('#forr').value = utolsoForras; }, hely: d => helyKezd(d.id),
  kihagy: () => { const q = kerdesE(nez, true); mutat({ v: 'kerdes', kid: q ? q.id : nez.kid }, true); },
  torol: d => { const [j] = J.splice(+d.k, 1); lepes({ t: 'ki', j, i: +d.k, cim: 'elvetés: ' + javCim(j) }); mentes(); mutat(nez, true); uzen('Elvetettük a javítást.'); },
  valaszt(d) {
    const q = kerdesE(nez), o = q.o[d.k];
    javit({ t: 'szakaszok', k: kulcsai(q.a, q.b), m: q.m, e: o.ertek, r: q.most, f: o.forrasok.map(f => (f.nev + ' ' + f.link).trim()).join('; ') || 'a korábbi adatot helyesnek találta' }, 'Megjegyeztük a döntésed.');
    if (['vonal', 'resz'].includes(ut[hol - 1]?.v)) vissza(); else mutat({ v: 'kerdes', kid: q.id }, true);
  },
};
lap.addEventListener('click', ev => { const b = ev.target.closest('[data-t]'); if (b) TETT[b.dataset.t](b.dataset, b); });
lap.addEventListener('toggle', ev => { const k = ev.target.classList.contains('szal') && ev.target.closest('.ell')?.dataset.id; if (k) { if (ev.target.open) nyitottSzal.add(k); else nyitottSzal.delete(k); } }, true);
lap.addEventListener('submit', async ev => {
  const k = ev.target.closest('.ell'); if (!k) return;
  ev.preventDefault();
  if (ev.target.classList.contains('iro')) {
    const id = k.dataset.id, szoveg = ev.target.querySelector('textarea').value.trim(), valasz = ev.target.dataset.h || null;
    if (!szoveg) return void (ev.target.querySelector('.ert').textContent = 'Írj ide valamit.');
    ev.target.querySelector('button').disabled = true;
    const v = await hozza(id, 'hozzaszol', { szoveg, valasz });
    if (!v) return void (ev.target.querySelector('button').disabled = false);
    lepes({ t: 'hbe', id, hid: v.hid, cim: 'hozzászólás, ' + javCim(POSTA.find(b => b.id === id).javitas) }); mutat(nez, true); return uzen('Elküldtük a hozzászólásodat.');
  }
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
$('#vissza').onclick = () => visszavon(); $('#megis').onclick = () => visszavon(true);
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && hely) helyVege();
  if ((ev.ctrlKey || ev.metaKey) && /^[zy]$/i.test(ev.key) && !ev.target.closest('input:not([type=checkbox], [type=radio]), textarea')) { ev.preventDefault(); visszavon(ev.key.toLowerCase() === 'y' || ev.shiftKey); }
  if (ev.key === '/' && !ev.target.closest('input, textarea, select, dialog') && SZ.length) { ev.preventDefault(); if (nez.v !== 'lista') mutat({ v: 'lista' }); $('#ker').focus(); $('#ker').select(); }
});
$('#sugoablak .mik').innerHTML = `<li>${jelkep('szakasz')}<span><b>Szakasz</b>A vonal egy darabja két állomás között. Ennek van megnyitása, villamosítása, bezárása.</span></li><li>${jelkep('allomas')}<span><b>Állomás</b>Ennek neve, fajtája és helye van.</span></li><li>${jelkep('vonal')}<span><b>Vonal</b>Egy egész vasútvonal, sok szakaszból és állomásból.</span></li>`;
$('#sugoablak .erl').innerHTML = [['ember', 'Szakember megnézte, és jónak találta.'], ['gyujtes', 'Ember írta be, de szakember még nem ellenőrizte.'], ['konyv', 'Gép olvasta ki egy könyvből.'], ['ai', 'Mesterséges intelligencia kereste az interneten.'], ['becsult', 'Gép számolta ki a szomszédos adatokból.'], ['auto', 'Az állomásnak nincs saját dátuma, ezért a vonaláét vettük át.']].map(([k, t]) => `<li>${erJel(k)} ${t}</li>`).join('');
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
