/* Egyszerű szerkesztő szakembereknek: egyszerre egy kérdés, térképpel.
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
let nez = { v: 'kezdo' }, elozo = [], utolsoForras = '', kihagyva = 0, hely = null;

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
      if (u && u.jel === jel && u.b === i - 1) u.b = i; else KERD.push(u = { jel, m, a: i, b: i, o, most });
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

function javit(j) { J.push({ id: crypto.randomUUID(), ...j }); mentes(); }
function mentes() { ir(TAR, J); szamol(); allapotok(); szinez(); fejlec(); }
function fejlec() {
  $('#vissza').disabled = !J.length; $('#kuld').disabled = !J.length;
  $('#kuld').textContent = J.length ? 'Beküldés (' + J.length + ' javítás)' : 'Beküldés';
}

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
  const uj = () => ({ baj: 0, var: 0, jo: 0, ido: 0, hely: 0 }), kesz = new Map();
  const allomasE = id => { if (!kesz.has(id)) kesz.set(id, helyGond(id) ? 'baj' : helyEredet(id) === 'ember' ? 'jo' : 'var'); return kesz.get(id); };
  OSSZ = uj();
  for (const v of VON) {
    const o = uj(), [a, b] = TAR_V.get(v.vonal_szam) || [0, -1];
    for (let i = a; i <= b; i++) for (const m of ['nyitas', 'villamositas', 'bezarasok']) if (m === 'nyitas' || S[i][m]) o[m === 'nyitas' && IDOGOND[i] ? 'baj' : eredete(i, m) === 'ember' ? 'jo' : 'var']++;
    o.ido = reszek(v.vonal_szam).filter(g => IDOGOND.slice(g.a, g.b + 1).some(Boolean)).length;
    for (const k of ['baj', 'var', 'jo']) OSSZ[k] += o[k];
    for (const x of IDX.vonalAllomasai.get(v.vonal_szam) || []) if (A.has(x.allomas_id)) { const e = allomasE(x.allomas_id); o[e]++; if (e === 'baj') o.hely++; }
    VALL.set(v.vonal_szam, o);
  }
  for (const e of kesz.values()) { OSSZ[e]++; if (e === 'baj') OSSZ.hely++; }
}
const ALLNEV = { baj: 'ismeretlen vagy kérdéses', var: 'ellenőrizendő', jo: 'ember ellenőrizte' };
function sav(o, rovid) {
  const n = o.baj + o.var + o.jo || 1, sz = k => o[k] ? Math.min(o[k] === n ? 100 : 99, Math.max(1, Math.round(100 * o[k] / n))) : 0, p = { baj: sz('baj'), jo: sz('jo') };
  p.var = 100 - p.baj - p.jo;
  return `<span class="sav" aria-hidden="true">${Object.keys(ALLNEV).map(k => o[k] ? `<i class="${k}" style="flex:${o[k]}"></i>` : '').join('')}</span><span class="savsz">${Object.entries(ALLNEV).map(([k, t]) => `<span class="${k}"><b>${p[k]}%</b> ${rovid && k === 'baj' ? 'ismeretlen' : t}</span>`).join('')}</span>`;
}
const gondJel = o => (o.ido ? `<span class="gj" title="${o.ido} szakasz időpontja hiányzik vagy kérdéses">${IKON.ido}${o.ido}</span>` : '') + (o.hely ? `<span class="gj" title="${o.hely} állomás helye csak becsült">${IKON.hely}${o.hely}</span>` : '') || IKON.jo;
const szurok = (t, l, most) => `<div class="szurok" role="group" aria-label="Szűrés">${l.map(([k, cim, db]) => `<button data-t="${t}" data-k="${k}" aria-pressed="${k === most}">${IKON[k] || ''}${cim}${db === undefined ? '' : ` <span>${db}</span>`}</button>`).join('')}</div>`;
let listaSz = 'mind', listaQ = '';

// ---------- Térkép ----------
let nezetMod = localStorage.getItem('vtt-szerk-nezet') || 'eredet', nezetMezo = 'nyitas';   // „eredet”: honnan van az adat; „sima”: a nyilvános térkép színei
const nezetKi = new Set();
const NEZMEZO = { nyitas: 'Megnyitás', villamositas: 'Villamosítás', bezarasok: 'Bezárás', hely: 'Állomások helye' };
function jelRajz() {
  const sima = [['#38d982', 'Járható'], ['vi', 'Villamosított'], ['#ff5461', 'Bezárt'], ['sz', 'Felszedett'], ['#ffd60a', 'Csak teher'], ['#8d969d', 'Határon túl'], ['#b978ff', 'Nem tudjuk, mikor nyílt meg']];
  $('.jel').innerHTML = `<div class="valto" role="group" aria-label="A térkép színei"><button data-nez="eredet" aria-pressed="${nezetMod === 'eredet'}">Adatok eredete</button><button data-nez="sima" aria-pressed="${nezetMod === 'sima'}">Sima térkép</button></div>`
    + (nezetMod === 'sima' ? sima.map(([sz, t]) => `<span><i ${sz === 'vi' ? 'class="vi"' : sz === 'sz' ? 'style="border-top-style:dashed;border-color:#ff5461"' : `style="border-color:${sz}"`}></i>${t}</span>`).join('')
      : `<label>Mit nézzünk? <select>${Object.entries(NEZMEZO).map(([k, t]) => `<option value="${k}" ${k === nezetMezo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` + Object.entries(VTT_EREDET.FAJTAK).filter(([k]) => k !== 'nincs' || nezetMezo === 'nyitas').map(([k, f]) => `<button class="fj" data-f="${k}" aria-pressed="${!nezetKi.has(k)}" title="Mutat vagy elhalványít"><i style="border-color:${f.szin}"></i>${f.nev}</button>`).join(''));
}
$('.jel').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.nez) { nezetMod = b.dataset.nez; try { localStorage.setItem('vtt-szerk-nezet', nezetMod); } catch (h) { /* nem baj */ } } else if (!nezetKi.delete(b.dataset.f)) nezetKi.add(b.dataset.f);
  jelRajz(); szinez();
});
$('.jel').addEventListener('change', ev => { nezetMezo = ev.target.value; jelRajz(); szinez(); });
let map, kiemelt, feny, fenyVaszon, legi, alap, pontMeret;
const vonalRajz = new Map(), pontRajz = new Map();
const helye = id => { const a = A.get(id); return a && +a.szelesseg && +a.hosszusag ? [+a.szelesseg, +a.hosszusag] : null; };
function terkepIndit() {
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  map = L.map('terkep', { preferCanvas: true, renderer: L.canvas({ tolerance: 9 }) }).fitBounds([[45.8, 16.2], [48.5, 22.9]]);
  alap = L.tileLayer(ESRI + 'Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 19, attribution: '© Esri, OpenStreetMap' }).addTo(map);
  legi = L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 18, maxZoom: 19, attribution: 'Légi fotó © Esri, Maxar' });
  map.createPane('pontok').style.zIndex = 450;
  map.createPane('feny').style.cssText = 'z-index:390;pointer-events:none';      // a fény a vonalak alatt világít, a színük látszik
  fenyVaszon = L.canvas({ pane: 'feny' });
  const pontVaszon = L.canvas({ pane: 'pontok', tolerance: 7 }), pontok = L.layerGroup();
  SZ.forEach((s, i) => {
    const k = palyaKulcs(s), a = helye(s.honnan_id), b = helye(s.hova_id);
    if (vonalRajz.has(k) || !a || !b) return;
    const o = { i, itthon: hu(...a) && hu(...b) };
    o.pl = L.polyline([a, b]).addTo(map).bindTooltip(() => buborek(i), { sticky: true, className: 'bub' }).on('click', () => { if (!hely) szakaszra(i); })
      .on('mouseover', () => { const g = resze(i); fenyBe([[g.a, g.b]]); }).on('mouseout', () => fenyBe());
    vonalRajz.set(k, o);
  });
  for (const a of A.values()) {
    const h = helye(a.allomas_id);
    if (h) pontRajz.set(a.allomas_id, L.circleMarker(h, { pane: 'pontok', renderer: pontVaszon, weight: 1.5, color: '#101416', fillColor: '#fff' }).addTo(pontok)
      .bindTooltip(() => `<i>${jelkep('allomas')}Állomás</i><b>${esc(nevE(a.allomas_id))}</b><span>Helye: <strong>${helyGond(a.allomas_id) ? 'csak becsült' : 'megvan'}</strong><small>${esc(VTT_EREDET.nev(helyEredet(a.allomas_id)))}</small></span><u>Kattints rá, ha javítanál rajta</u>`, { className: 'bub' }).on('click', () => { if (!hely) mutat({ v: 'allomas', id: a.allomas_id }); }));
  }
  const nagyitas = () => { const z = map.getZoom(); if (z < 9 && !(nezetMod === 'eredet' && nezetMezo === 'hely')) return void pontok.remove(); pontok.addTo(map); for (const p of pontRajz.values()) p.setStyle({ radius: z >= 11 ? 7 : z >= 9 ? 4 : 2.5, weight: z >= 9 ? 1.5 : 0, fillOpacity: 1 }); };
  pontMeret = nagyitas;
  map.on('zoomend', nagyitas); nagyitas();
  map.on('click', e => {
    if (!hely) return;
    const id = hely, a = A.get(id), regi = a.szelesseg ? a.szelesseg + ', ' + a.hosszusag : '';
    const cel = nez.v === 'vonal' ? nez : elozo.at(-1)?.v === 'vonal' && IDX.allomasVonalai.get(id)?.some(x => x.vonal_szam === elozo.at(-1).id) ? elozo.pop() : { v: 'allomas', id };
    helyVege();
    javit({ t: 'allomasok', k: [id], m: 'hely', e: e.latlng.lat.toFixed(6) + ', ' + e.latlng.lng.toFixed(6), r: regi, f: 'térképen megjelölve' });
    mutat(cel, true); uzen('Megjelöltük: ' + nevE(id));
  });
  feny = L.layerGroup().addTo(map); kiemelt = L.layerGroup().addTo(map);
  jelRajz(); szinez();
}
function szinez() {
  if (!map) return;
  for (const o of vonalRajz.values()) {
    const { i, pl } = o, s = S[i], z = zarva(s), a = helye(s.honnan_id), b = helye(s.hova_id);
    if (a && b) pl.setLatLngs([a, b]);
    const nyitva = x => !!x && !idoszakok(x).at(-1)?.b, vill = !z && s.nyitas && s.villamositas && s.villamositas !== 'nem';
    // ugyanazok a színek, mint a nyilvános térképen (vtt-felulet.js, MODOK.alap)
    const szin = !s.nyitas ? '#b978ff' : !o.itthon ? '#8d969d' : s.elbontas ? '#ff5461' : z ? nyitva(s.turisztikai) ? '#4d9dff' : nyitva(s.teher) ? '#ffd60a' : '#ff5461' : '#38d982';
    if (nezetMod === 'eredet') {
      const f = nezetMezo === 'hely' ? '' : eredete(i, nezetMezo).split('/')[0];
      pl.setStyle(f && !nezetKi.has(f) ? { color: VTT_EREDET.FAJTAK[f].szin, weight: 3, dashArray: null, opacity: 1 } : { color: '#59646c', weight: 1.3, dashArray: null, opacity: .8 });
      if (o.csik) { o.csik.remove(); o.csik = null; }
      continue;
    }
    pl.setStyle({ color: szin, weight: o.itthon || !s.nyitas ? 3 : 1.8, dashArray: s.elbontas ? '9 7' : null, opacity: 1 });
    if (vill && o.itthon && a && b) { o.csik ??= L.polyline([a, b], { color: '#111', weight: 1.6, dashArray: '5 6', interactive: false }).addTo(map); o.csik.setLatLngs([a, b]); }
    else if (o.csik) { o.csik.remove(); o.csik = null; }
  }
  for (const [id, p] of pontRajz) {
    const h = helye(id), f = nezetMod === 'eredet' && nezetMezo === 'hely' ? helyEredet(id).split('/')[0] : ''; if (h) p.setLatLng(h);
    p.setStyle({ fillColor: f ? nezetKi.has(f) ? '#59646c' : VTT_EREDET.FAJTAK[f].szin : '#fff' });
  }
  pontMeret?.();
}
const resze = i => reszek(SZ[i].vonal_szam).find(g => i >= g.a && i <= g.b);
function buborek(i) {
  const g = resze(i), s = S[i];
  return `<i>${jelkep('szakasz')}Szakasz</i><b>${esc(resz(g.a, g.b))}</b><span>${esc(vonalTeljes(vonal(i)))}</span>${MEZOK.filter(m => S[i][m] || m === 'nyitas').map(m => `<span>${MEZONEV[m]}: <strong>${esc(szep(m, s[m]) || 'hiányzik')}</strong>${s[m] ? `<small>${esc(VTT_EREDET.nev(eredete(i, m) || 'nincs'))}</small>` : ''}</span>`).join('')}<u>Kattints rá, ha javítanál rajta</u>`;
}
const FENY = { pane: 'feny', color: '#fff', weight: 16, opacity: .6, interactive: false };
/* Rámutatásra felvillanó fehér fény a térképen: [[a, b], …] szakaszok vagy egy állomás azonosítója */
function fenyBe(l) {
  if (!map) return;
  feny.clearLayers();
  if (l && l.pontok) { for (const id of l.pontok) { const h = helye(id); if (h) L.circleMarker(h, { pane: 'feny', renderer: fenyVaszon, radius: 5, stroke: false, fillColor: '#fff', fillOpacity: .8, interactive: false }).addTo(feny); } return; }
  if (typeof l === 'string') { const h = helye(l); if (h) L.circleMarker(h, { radius: 14, color: '#fff', weight: 5, fill: false, interactive: false }).addTo(feny); return; }
  const v = (l || []).map(([a, b]) => S.slice(a, b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1])).filter(x => x.length);
  if (v.length) L.polyline(v.flat(), { ...FENY, renderer: fenyVaszon }).addTo(feny);
}
function kiemel(a, b) {
  if (!map) return;
  kiemelt.clearLayers();
  const p = S.slice(a, b + 1).map(s => [helye(s.honnan_id), helye(s.hova_id)]).filter(x => x[0] && x[1]);
  if (!p.length) return;
  L.polyline(p, { ...FENY, renderer: fenyVaszon }).addTo(kiemelt);
  if (S[a].honnan_id !== S[b].hova_id) for (const id of [S[a].honnan_id, S[b].hova_id]) { const h = helye(id); if (h) L.circleMarker(h, { radius: 7, color: '#101416', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).bindTooltip(esc(nevE(id)), { permanent: true, className: 'nev', direction: 'top', offset: [0, -6] }).addTo(kiemelt); }
  map.fitBounds(L.latLngBounds(p.flat()).pad(.25), { maxZoom: 12, animate: false });
}
function legiFoto(be) { if (!map) return; if (be) { legi.addTo(map); map.removeLayer(alap); } else { alap.addTo(map); map.removeLayer(legi); } $('#legi').textContent = be ? 'Sima térkép' : 'Légi fotó'; }
function helyKezd(id) {
  hely = id; $('#helyuz').hidden = false; $('#terkep').style.cursor = 'crosshair'; legiFoto(true);
  const h = helye(id); if (h) map.setView(h, 15, { animate: false });
  if (innerWidth < 901) $('.fogo').scrollIntoView();
}
function helyVege() { if (!hely) return; hely = null; $('#helyuz').hidden = true; $('#terkep').style.cursor = ''; legiFoto(false); }

// ---------- Lapok ----------
const lap = $('#lap');
function mutat(n, visszafele) {
  nez.g = lap.scrollTop;
  if (!visszafele) elozo.push(nez);
  nez = n; helyVege(); fenyBe();
  lap.innerHTML = (n.v === 'kezdo' ? '' : '<button class="lk" data-t="vissza">← Vissza</button>') + LAPOK[n.v](n);
  document.body.classList.toggle('kezdo', n.v === 'kezdo');
  lap.scrollTop = visszafele && n.g || 0; UTANA[n.v]?.(n);
  if (innerWidth < 901 && n.v !== 'kezdo') $('.fogo').scrollIntoView();
}
function szakaszra(i) { const g = resze(i); mutat({ v: 'resz', a: g.a, b: g.b }); }
const forrasSor = () => `<div><label><span>Honnan tudod?</span><input id="forr" autocomplete="off" maxlength="400" placeholder="könyv és oldalszám, vagy egy link"></label>${utolsoForras ? `<button type="button" class="lk" data-t="forras">Ugyanaz, mint az előbb: ${esc(utolsoForras)}</button>` : ''}</div>`;
const lezaro = '<p class="ert rossz" id="baj" role="alert"></p><div class="sorb"><button class="fo">Kész</button><button type="button" data-t="vissza">Mégsem</button></div>';
const datumMezo = (cim, v) => `<div><label><span>${cim}</span><input id="d1" autocomplete="off" value="${esc(v)}" placeholder="például 1884. július 15."></label><p class="ert" id="e1" aria-live="polite"></p><p class="halk szoros">Elég az év is, ha csak azt tudod.</p></div>`;
const uzenetGomb = '<button class="lk" data-t="uzenet">Mást szeretnék jelezni</button>';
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
function postaRajz() { if (nez.v === 'ellenor' || nez.v === 'kezdo') { const g = lap.scrollTop; if (nez.v === 'kezdo' && $('#ksz')?.value) return; lap.innerHTML = (nez.v === 'kezdo' ? '' : '<button class="lk" data-t="vissza">← Vissza</button>') + LAPOK[nez.v](nez); lap.scrollTop = g; if (nez.v === 'kezdo') kereso($('#ksz'), $('#ktal')); } }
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
  kezdo: () => {
    const k = nyitottKerdesek().length, h = hianyzok().length, v = varoRam();
    const sor = (t, d, ikon, db, cim, al) => db ? `<button data-t="${t}" ${d}>${ikon}<b>${db}</b><span><strong>${cim}</strong><span>${al}</span></span></button>` : '';
    return `<section class="elso"><h2>Melyik vonalhoz értesz?</h2><p>Keress rá, és megmutatjuk, mi hiányzik róla.</p>
      <div class="kkeres"><input id="ksz" type="search" autocomplete="off" aria-label="Vonal vagy állomás keresése" placeholder="Például: 29, Győr vagy Tapolca"><div id="ktal"></div></div>
      <button class="fo teljes" data-t="lista" data-k="mind">Teljes lista, mind a ${VON.length} vonal</button></section>
    <section><h3>Így áll az egész térkép</h3>${sav(OSSZ)}</section>
    <section><h3>Vagy segíts ott, ahol baj van</h3><div class="gondok">
      ${sor('kerdesek', '', IKON.ido, k, 'szakasznál két dátum közül kell választani', 'A források mást mondanak.')}
      ${sor('hiany', '', IKON.ido, h, 'szakasznál hiányzik, mikor nyílt meg', 'Ha tudod, írd be.')}
      ${sor('lista', 'data-k="hely"', IKON.hely, OSSZ.hely, 'állomásnak csak becsült a helye', 'Ha tudod, hol volt, mutasd meg a térképen.')}</div></section>
    <section><h3>Nézd meg mások javításait</h3><button class="masok" data-t="ellenor"><b>${v === null ? '…' : v}</b> javítás vár a véleményedre</button></section>
    <details class="mi-ez"><summary>Mi a vonal, a szakasz és az állomás?</summary><ul class="mik"><li>${jelkep('vonal')}<span><b>Vonal</b> Egy egész vasútvonal, sok szakaszból.</span></li><li>${jelkep('szakasz')}<span><b>Szakasz</b> A vonal egy darabja két állomás között. Ennek van megnyitása, villamosítása, bezárása.</span></li><li>${jelkep('allomas')}<span><b>Állomás</b> Ennek neve, fajtája és helye van.</span></li></ul></details>
    <p>${uzenetGomb}</p><p class="halk">A javításaid megmaradnak ezen a gépen, amíg be nem küldöd őket. Akkor kerülnek ki a térképre, ha egy másik szakember is jónak látja. <a href="reszletes.html">Részletes, táblázatos nézet</a></p>`;
  },
  lista: () => `<h2>Teljes lista</h2><p>Kattints egy vonalra, és látod a szakaszait, állomásait.</p><label><span>Szűkítés névre, számra vagy állomásra</span><input id="vsz" type="search" autocomplete="off" value="${esc(listaQ)}"></label>
    ${szurok('listasz', [['mind', 'Mind', VON.length], ['ido', 'Időpont kérdéses', VON.filter(v => VALL.get(v.vonal_szam).ido).length], ['hely', 'Hely kérdéses', VON.filter(v => VALL.get(v.vonal_szam).hely).length], ['jo', 'Nincs gond', VON.filter(v => !VALL.get(v.vonal_szam).ido && !VALL.get(v.vonal_szam).hely).length]], listaSz)}
    <div id="vl" class="vlista"></div>`,
  kerdesek: () => { const l = nyitottKerdesek(); return `<h2>Melyik dátum a jó?</h2>${l.length ? '<p>Ezeknél a szakaszoknál több forrás mást mond. Válassz egyet, amelyikhez értesz.</p>' : '<p>Mindet eldöntöttétek, köszönjük!</p>'}<div class="ut egyszeru">${l.map((q, i) => `<button data-t="kerdes" data-i="${i}" data-a="${q.a}" data-b="${q.b}"><strong>${esc(resz(q.a, q.b))}</strong><span>${esc(KERDES[q.m])} <em>${esc(valaszok(q))}?</em></span><span>${esc(vonal(q.a).vonal_nev)}</span></button>`).join('')}</div>`; },
  ellenor: () => {
    const fej = `<h2>Szerinted is jó?</h2><p>Ezeket a javításokat más szakemberek küldték be. Ha ketten jónak látjátok, bekerül a térképbe.</p>`;
    if (postaHiba) return fej + `<p class="info">${esc(postaHiba)}</p>`;
    if (!POSTA) return fej + '<p>Betöltés…</p>';
    const cs = (cim, l) => l.length ? `<h3>${cim}</h3>${l.map(kartya).join('')}` : '';
    const ram = POSTA.filter(ramVar), kesz = POSTA.filter(b => !ram.includes(b));
    return fej + (Postalada.proba ? '<p class="info"><b>Ez próba.</b> A nevek és a vélemények kitaláltak. Nyugodtan nyomkodd, a térkép nem változik tőle.</p>' : '')
      + (ram.length ? cs('Rád vár', ram) : '<p>Most semmi sem vár rád.</p>') + cs('Vita van róla', kesz.filter(b => b.allapot === 'vitas')) + cs('Másra vár', kesz.filter(b => b.allapot === 'uj')) + cs('Eldőlt', kesz.filter(b => /elfogadva|elutasitva/.test(b.allapot)));
  },
  hiany: () => { const l = hianyzok(); return `<h2>Hiányzik a megnyitás éve</h2>${l.length ? '<p>Kattints arra, amelyikről tudsz valamit.</p>' : '<p>Már sehol sem hiányzik.</p>'}<div class="ut egyszeru">${l.map(g => `<button data-t="szerk" data-a="${g.a}" data-b="${g.b}" data-m="nyitas"><strong>${esc(resz(g.a, g.b))}</strong><span>${esc(vonal(g.a).vonal_nev)}</span></button>`).join('')}</div>`; },
  vonal: n => {
    const v = IDX.vonal.get(n.id), o = VALL.get(n.id), l = reszek(n.id), gondos = o.ido + o.hely;
    const sz = n.sz ||= gondos ? 'gond' : 'mind', kellI = sz !== 'hely', kellH = sz !== 'ido', mind = sz === 'mind';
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
        ki += `<li class="${!s.nyitas ? 'hi' : s.elbontas ? 'el' : z ? 'za' : s.villamositas && s.villamositas !== 'nem' ? 'vi' : ''}"><button class="${gi ? 'gond' : ''}" ${q ? `data-t="kerdes" data-i="${nyitottKerdesek().indexOf(q)}" data-a="${q.a}" data-b="${q.b}"` : `data-t="resz" data-a="${g.a}" data-b="${g.b}"`}>${mind ? '' : `<b>${esc(q ? resz(q.a, q.b) : resz(g.a, g.b))}</b>`}
          ${gi ? `<span class="gsz">${IKON.ido}${q ? 'Két dátum közül kell választani' : 'Hiányzik, mikor nyílt meg'}</span>` : ''}${s.nyitas ? `<strong>Megnyílt: ${esc(szepDatum(s.nyitas))}</strong>` : ''}${s.villamositas && s.villamositas !== 'nem' ? `<span>Villamosítva: ${esc(szepDatum(s.villamositas))}</span>` : ''}${s.bezarasok ? `<span>${zarva({ bezarasok: s.bezarasok }) ? 'Bezárás' : 'Szünetelt'}: ${esc(szepIdo(s.bezarasok))}</span>` : ''}${s.elbontas ? `<span>Elbontva: ${esc(szepDatum(s.elbontas))}</span>` : ''}${sajat(g) ? '<em>javítottad vagy megerősítetted</em>' : ''}</button></li>`;
      }
      for (let i = g.a; i <= g.b; i++) pont(S[i].hova_id);
    });
    rendben();
    const db = (IDX.vonalAllomasai.get(n.id) || []).length;
    return `${fajta('vonal', esc(v.vonal_szam) + '. számú')}<h2>${esc(vonalNev(v))}</h2>${sav(o)}
      ${szurok('vonalsz', [...(gondos ? [['gond', 'Csak ahol gond van', gondos]] : []), ...(o.ido ? [['ido', 'Időpont', o.ido]] : []), ...(o.hely ? [['hely', 'Hely', o.hely]] : []), ['mind', 'Minden állomás', db]], sz)}
      ${gondos ? '' : `<p class="info">${IKON.jo} Ezen a vonalon semmi nem hiányzik. Ha látod, hogy egy dátum jó, kattints a szakaszra, és erősítsd meg.</p>`}<ol class="sin${mind ? '' : ' szurt'}">${ki}</ol>`;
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
  kerdes: () => {
    const l = nyitottKerdesek();
    if (!l.length) return '<h2>Minden kérdést eldöntöttél</h2><p>Köszönjük! A Beküldés gombbal tudod elküldeni a válaszaidat.</p>';
    const q = l[kihagyva % l.length], kesz = KERD.length - l.length;
    const TOLTELEK = /A szakasz másik végállomásának dátuma\.|Másik lehetséges dátum, jobban alátámasztott\./g;
    const jegyzet = [...new Set(q.o.map(o => o.indoklas.replace(TOLTELEK, '').trim()).filter(Boolean))].join(' ').replace(/\.\.$/, '.');
    return `<p class="halk szoros">Eldöntve: ${kesz} a ${KERD.length} kérdésből</p><div class="mer"><i style="width:${100 * kesz / KERD.length}%"></i></div>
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
  kuld: () => !J.length ? '<h2>Nincs beküldendő javítás</h2>' : `<h2>Ezeket javítottad</h2><p>Nézd át, aztán küldd be. Egy másik szakember is megnézi, és ha ő is jónak látja, kikerül a térképre.</p><ul class="jav">${J.map((j, k) => `<li><div>${leirasHtml(j)}</div><button class="lk" data-t="torol" data-k="${k}">Mégsem</button></li>`).join('')}</ul>
    <form id="urlap" novalidate><label><span>A neved</span><input id="nev" autocomplete="name" maxlength="80" value="${esc(localStorage.getItem('vtt-szerkeszto-nev') || '')}"></label><p class="halk szoros">Ha a javítás bekerül, a neved a forrás mellé kerül, és nyilvánosan is olvasható lesz.</p><p class="ert rossz" id="baj" role="alert"></p><button class="fo" id="kuldes">Beküldöm</button></form>`,
  kesz: n => `<h2>Köszönjük, ${esc(n.nev)}!</h2><p>${n.db} javításod megérkezett. Ha egy másik szakember is jónak látja, megjelenik a térképen.</p>${Postalada.proba ? '<p class="info">Ez az előnézet: a javítás csak ebben a böngészőben látszik.</p>' : ''}<div class="sorb"><button class="fo" data-t="ellenor">Megnézem mások javításait</button><button data-t="kezdo">Vissza az elejére</button></div>`,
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
const baj = t => { $('#baj').textContent = t; $('#baj').scrollIntoView({ block: 'nearest' }); };
const UTANA = {
  kezdo() { kiemelt?.clearLayers(); kereso($('#ksz'), $('#ktal')); },
  lista() {
    kiemelt?.clearLayers();
    const f = () => {
      const q = norm(listaQ.trim()), al = q.length > 2 ? new Set([...A.values()].filter(a => norm(a.nev).includes(q)).flatMap(a => (IDX.allomasVonalai.get(a.allomas_id) || []).map(x => x.vonal_szam))) : new Set();
      const l = VON.filter(v => { const o = VALL.get(v.vonal_szam); return (norm(v.vonal_nev).includes(q) || al.has(v.vonal_szam)) && (listaSz === 'mind' || (listaSz === 'jo' ? !o.ido && !o.hely : o[listaSz])); });
      if (listaSz === 'ido' || listaSz === 'hely') l.sort((a, b) => VALL.get(b.vonal_szam)[listaSz] - VALL.get(a.vonal_szam)[listaSz]);
      $('#vl').innerHTML = l.map(v => { const o = VALL.get(v.vonal_szam); return `<button data-t="vonal" data-id="${esc(v.vonal_szam)}" ${listaSz === 'ido' || listaSz === 'hely' ? `data-sz="${listaSz}"` : ''}><b>${esc(v.vonal_szam)}</b><span><strong>${esc(vonalNev(v))}</strong>${sav(o, true)}</span><span class="gjk">${gondJel(o)}</span></button>`; }).join('') || '<p>Nincs ilyen vonal.</p>';
    };
    $('#vsz').oninput = () => { listaQ = $('#vsz').value; f(); }; f();
    lap.scrollTop = nez.g || 0;
  },
  vonal: n => {
    const t = TAR_V.get(n.id); if (!t) return;
    kiemel(...t);
    if (map && n.sz !== 'ido') for (const x of IDX.vonalAllomasai.get(n.id) || []) if (A.has(x.allomas_id) && helyGond(x.allomas_id)) { const h = helye(x.allomas_id); if (h) L.circleMarker(h, { radius: 5, color: '#fff', weight: 1.5, fillColor: '#e8404e', fillOpacity: 1, interactive: false }).addTo(kiemelt); }
  },
  resz: n => kiemel(n.a, n.b),
  kerdes: () => { const l = nyitottKerdesek(), q = l[kihagyva % l.length]; if (q) kiemel(q.a, q.b); },
  allomas(n) { if (!map) return; const h = helye(n.id); kiemelt.clearLayers(); if (h) { L.circleMarker(h, { radius: 15, color: '#fff', weight: 5, fill: false, interactive: false }).addTo(kiemelt); map.setView(h, Math.max(11, map.getZoom()), { animate: false }); } },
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
      elozo.pop();
      const vissza = !allomas && !n.q && elozo.at(-1)?.v === 'vonal' && elozo.pop();      // ugyanaz a szűrés, ugyanott a listában
      mutat(n.q ? { v: 'kerdes' } : allomas ? { v: 'allomas', id: n.id } : vissza || { v: 'vonal', id: SZ[n.a].vonal_szam }, true);
    };
  },
  uzenet(n) {
    $('#urlap').onsubmit = ev => { ev.preventDefault(); const e = $('#d1').value.trim(); if (!e) return baj('Írj ide valamit.'); javit({ t: 'uzenet', targy: n.targy || '', e, f: $('#forr').value.trim() }); mutat(elozo.pop() || { v: 'kezdo' }, true); uzen('Hozzáadtuk a beküldendőkhöz.'); };
  },
  kuld() {
    const u = $('#urlap'); if (!u) return;
    if (!Postalada.el) { $('#kuldes').disabled = true; baj('A beküldés még nincs bekapcsolva. A javításaid megmaradnak ezen a gépen.'); }
    u.onsubmit = async ev => {
      ev.preventDefault();
      const nev = $('#nev').value.trim(), g = $('#kuldes');
      if (!nev) return baj('Írd be a neved, hogy tudjuk, kitől jött.');
      localStorage.setItem('vtt-szerkeszto-nev', nev);
      const csomag = J.map(j => ({ ...j, leiras: leiras(j) }));
      g.disabled = true; g.textContent = 'Küldés…';
      try {
        for (let i = 0; i < csomag.length; i += 50) await Postalada.kuld({ muvelet: 'bekuld', nev, javitasok: csomag.slice(i, i + 50) });
      } catch (h) { console.error(h); g.disabled = false; g.textContent = 'Beküldöm'; return baj('Most nem sikerült elküldeni, de a javításaid megmaradtak. Próbáld újra kicsit később. (' + h.message + ')'); }
      for (const j of csomag) if (j.t !== 'uzenet') for (const k of j.k) elkuldott.add(j.m + '|' + k);
      ir(KULDOTT, [...elkuldott]);
      KERD = KERD.filter(q => !elkuldott.has(q.m + '|' + KULCS.szakaszok(SZ[q.a])));
      J = J.filter(j => !csomag.some(c => c.id === j.id)); elozo = []; mentes();
      mutat({ v: 'kesz', nev, db: csomag.length }, true); postaTolt();
    };
  },
};
const TETT = {
  vissza: () => mutat(elozo.pop() || { v: 'kezdo' }, true), kezdo: () => mutat({ v: 'kezdo' }), lista: d => { listaSz = d.k; mutat({ v: 'lista' }); }, listasz: d => { listaSz = d.k; nez.g = 0; mutat({ v: 'lista' }, true); },
  vonalsz: d => { nez.sz = d.k; mutat(nez, true); },
  jo(d) {
    const f = 'saját ismeret alapján megerősítve';
    if (d.id != null) { const a = A.get(d.id), h = a.szelesseg + ', ' + a.hosszusag; javit({ t: 'allomasok', k: [d.id], m: 'hely', e: h, r: h, f }); }
    else { const e = S[d.a][d.m]; javit({ t: 'szakaszok', k: kulcsai(+d.a, +d.b), m: d.m, e, r: e, f }); }
    mutat(nez, true); uzen('Köszönjük. A Beküldés gombbal küldheted el.');
  },
  hiany: () => mutat({ v: 'hiany' }), kerdesek: () => mutat({ v: 'kerdesek' }), ellenor: () => { mutat({ v: 'ellenor' }); postaTolt(); },
  kerdes: d => { kihagyva = +d.i || 0; mutat({ v: 'kerdes' }); },
  szavaz: (d, b) => szavaz(b.closest('.ell').dataset.id, d.v === 'vissza' ? null : true),
  nemjo: (d, b) => { const f = b.closest('.ell').querySelector('form'); b.parentNode.hidden = true; f.hidden = false; f.querySelector('textarea').focus(); },
  odavisz: (d, b) => { const x = b.closest('.ell').dataset; if (x.a) kiemel(+x.a, +x.b); else UTANA.allomas({ id: x.all }); if (innerWidth < 901) $('.fogo').scrollIntoView(); },
  vonal: d => mutat({ v: 'vonal', id: d.id, sz: d.sz }), allomas: d => mutat({ v: 'allomas', id: d.id }), resz: d => mutat({ v: 'resz', a: +d.a, b: +d.b }),
  szerk: d => mutat(d.id != null ? { v: 'szerk', id: d.id, m: d.m } : { v: 'szerk', a: +d.a, b: +d.b, m: d.m, q: d.q }),
  uzenet: () => mutat({ v: 'uzenet', targy: nez.v === 'resz' ? resz(nez.a, nez.b) : nez.v === 'allomas' ? nevE(nez.id) : '' }),
  forras: () => { $('#forr').value = utolsoForras; }, hely: d => helyKezd(d.id),
  kihagy: () => { kihagyva++; mutat({ v: 'kerdes' }, true); }, torol: d => { J.splice(+d.k, 1); mentes(); mutat({ v: 'kuld' }, true); },
  valaszt(d) {
    const l = nyitottKerdesek(), q = l[kihagyva % l.length], o = q.o[d.k];
    javit({ t: 'szakaszok', k: kulcsai(q.a, q.b), m: q.m, e: o.ertek, r: q.most, f: o.forrasok.map(f => (f.nev + ' ' + f.link).trim()).join('; ') || 'a korábbi adatot helyesnek találta' });
    mutat({ v: 'kerdes' }, true);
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
/* Rámutatás (vagy billentyűvel ráállás) a listákban: a térképen felvillan, miről van szó */
const fenyMibol = b => { const d = b.dataset, l = x => x.map(g => [g.a, g.b]); return d.t === 'kerdesek' ? l(nyitottKerdesek()) : d.t === 'hiany' ? l(hianyzok()) : d.t === 'ellenor' ? (POSTA || []).filter(ramVar).map(x => helyeJ(x.javitas)).filter(Boolean) : d.all || (d.t === 'allomas' ? d.id : d.t === 'lista' && d.k === 'hely' ? { pontok: [...pontRajz.keys()].filter(helyGond) } : d.t === 'vonal' ? [TAR_V.get(d.id)].filter(Boolean) : d.a ? [[+d.a, +d.b]] : null); };
let fenyElem = null;
const ramutat = ev => { const b = ev.target.closest('[data-t], .ell'), c = b && !b.dataset.a && !b.dataset.id && b.closest('.ell') || b; if (c === fenyElem) return; fenyElem = c; fenyBe(c ? fenyMibol(c) : null); };
lap.addEventListener('mouseover', ramutat); lap.addEventListener('focusin', ramutat);
lap.addEventListener('mouseleave', () => { fenyElem = null; fenyBe(); });
$('#vissza').onclick = () => { J.pop(); mentes(); mutat(['szerk', 'uzenet'].includes(nez.v) ? elozo.pop() || { v: 'kezdo' } : nez, true); };
$('#kuld').onclick = () => mutat({ v: 'kuld' });
$('#legi').onclick = () => map && legiFoto(!map.hasLayer(legi));
$('#helymegse').onclick = helyVege;

// ---------- Kereső ----------
function kereso(ker, tal) {
  ker.oninput = () => {
    const q = norm(ker.value.trim());
    if (!SZ.length || !q) return void (tal.innerHTML = '');
    const pontos = v => norm(v.vonal_szam) === q;
    const v = VON.filter(v => pontos(v) || q.length > 1 && norm(v.vonal_nev).includes(q)).sort((a, b) => pontos(b) - pontos(a)).slice(0, 5);
    const a = q.length < 2 ? [] : [...A.values()].filter(a => norm(a.nev + ' ' + a.alternativ_nevek).includes(q) && IDX.allomasVonalai.has(a.allomas_id)).sort((a, b) => norm(b.nev).startsWith(q) - norm(a.nev).startsWith(q) || a.nev.length - b.nev.length).slice(0, 7);
    const vl = v.map(v => `<button data-v="${esc(v.vonal_szam)}">${jelkep('vonal')}${esc(v.vonal_nev)} <span class="halk">vonal</span></button>`).join(''), al = a.map(a => `<button data-a="${esc(a.allomas_id)}">${jelkep('allomas')}${esc(a.nev)} <span class="halk">állomás</span></button>`).join('');
    tal.innerHTML = vl + al || '<p>Nincs találat. Próbáld rövidebben.</p>';
  };
  tal.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; tal.innerHTML = ''; ker.value = ''; mutat(b.dataset.a != null ? { v: 'allomas', id: b.dataset.a } : { v: 'vonal', id: b.dataset.v }); };
  ker.onkeydown = ev => { if (ev.key === 'Enter') tal.querySelector('button')?.click(); if (ev.key === 'Escape') tal.innerHTML = ''; };
}
kereso($('#ker'), $('#tal'));
document.addEventListener('click', ev => { if (!ev.target.closest('.ker')) $('#tal').innerHTML = ''; });

// ---------- Indítás ----------
(async () => {
  try {
    const { eredeti } = await Tarolo.betolt();
    E = eredeti;
    for (const t of TABLAK) { EIDX[t] = new Map(E[t].sorok.map(r => [KULCS[t](r), r])); T[t] = E[t].sorok; }
    VTT_EREDET.valtozatok(...await Promise.all([Valtozatok.tabla('datum_valtozatok'), Valtozatok.tabla('valtozat_forrasok')]));
    indexel(); elokeszit(); szamol(); allapotok(); fejlec();
    const u = new URL(location.href), ell = u.hash === '#ellenorzes';
    if (u.searchParams.get('kod')) Postalada.kod = u.searchParams.get('kod');
    if (u.search || u.hash) history.replaceState(null, '', u.pathname);      // a személyes kód ne maradjon a címsorban
    mutat({ v: ell ? 'ellenor' : 'kezdo' }, true); postaTolt();
    try {   // a mai országhatár: azon túl szürkék a vonalak, mint a nyilvános térképen
      const gy = (await fetch('../adatok/magyarorszag_hatar.json').then(r => r.json())).gyuru;
      hu = (y, x) => { let be = false; for (let i = 0, j = gy.length - 1; i < gy.length; j = i++) if ((gy[i][1] > y) !== (gy[j][1] > y) && x < (gy[j][0] - gy[i][0]) * (y - gy[i][1]) / (gy[j][1] - gy[i][1]) + gy[i][0]) be = !be; return be; };
    } catch (h) { console.warn('Az országhatár nem töltődött be', h); }
  } catch (h) { console.error(h); lap.innerHTML = '<p>Az adatok nem töltődtek be. Frissítsd az oldalt, vagy próbáld később.</p>'; return; }
  try { await leafletBetolt(); terkepIndit(); if (nez.v !== 'kezdo') UTANA[nez.v]?.(nez); }
  catch (h) { console.error(h); $('#terkep').textContent = 'A térkép most nem tölthető be. A keresővel és a listákkal így is tudsz javítani.'; }
})();
}
