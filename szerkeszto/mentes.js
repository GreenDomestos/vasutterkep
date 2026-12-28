/* Mentő oldal a térkép gazdájának: a szakemberek által már elfogadott javítások kiírása a térképre.
 * Itt nincs mit eldönteni, a döntés a szerkesztő „Szerinted is jó?” lapján születik (egyszeru.js).
 * A javítás a szerkeszto.js szabályai szerint kerül a táblákba (közös pálya, napló, összefésülés),
 * és ugyanazzal a mentéssel megy a GitHubra, mint a részletes szerkesztőből. */
'use strict';
// A szerkeszto.js részletes felülete itt nincs jelen, és a másik lapon lévő piszkozathoz sem nyúlunk.
fejlecFrissit = navFrissit = utvonal = () => {};
Tarolo.ment = () => true; Tarolo.torol = () => {};

const ENGEDETT = { szakaszok: ['nyitas', 'villamositas', 'bezarasok', 'elbontas'], allomasok: ['nev', 'tipus', 'allomas_nyitas', 'bezarasok', 'hely'] };
const JCIM = { nyitas: 'Megnyitás', villamositas: 'Villamosítás', bezarasok: 'Bezárás, szünet', elbontas: 'Pálya elbontása', allomas_nyitas: 'Megnyitás', nev: 'Név', tipus: 'Fajta', hely: 'Hely' };
let POSTA = [], mentesFolyik = false;

const sorai = j => (j.k || []).map(k => j.t === 'szakaszok' ? IDX.szakasz.get(k) : IDX.allomas.get(k));
const mostani = (j, s) => j.m === 'hely' ? (s.szelesseg ? s.szelesseg + ', ' + s.hosszusag : '') : ervenyesErtek(j.t, s, j.m);
// Miért nem lehet elfogadni? ('' = elfogadható)
function akadaly(j) {
  if (j.t === 'uzenet') return '';
  if (!ENGEDETT[j.t]?.includes(j.m) || !Array.isArray(j.k) || !j.k.length || typeof j.e !== 'string') return 'Hibás beküldés.';
  const s = sorai(j);
  if (s.some(x => !x)) return 'Ez a szakasz vagy állomás már nincs az adatok között.';
  if (j.m === 'hely') { const [a, b] = j.e.split(', '); return !a || !b ? 'Hibás hely.' : mezoHiba(j.t, 'szelesseg', a, s[0]) || mezoHiba(j.t, 'hosszusag', b, s[0]); }
  if ((j.m === 'nev' || j.m === 'nyitas') && !j.e) return 'Üres adat.';
  return s.map(x => mezoHiba(j.t, j.m, j.e, { ...x, [j.m]: j.e })).find(Boolean) || '';
}
function forrasBeir(tabla, sor, mezo, forras) {
  const masMezo = /; (nyitas|villamositas|bezarasok|elbontas|epites_kezdete|teher|turisztikai|hely|allomas_nyitas): /;
  const maradt = (sor.forras || '').split(' | ').filter(x => x && (!x.startsWith(mezo + ': ') || masMezo.test(x)));
  beallit(tabla, sor, 'forras', [...maradt, mezo + ': ' + forras].join(' | '));
}
function alkalmaz(b) {
  const j = b.javitas, tiszta = x => String(x || '').replace(/[|\r\n]+/g, ' ').trim(), nev = x => tiszta(x).replace(/[;()]/g, ' ');
  const forras = tiszta(j.f) + ' (beküldte: ' + nev(b.nev) + ', ellenőrizte: ' + b.szavazatok.filter(x => x.igen).map(x => nev(x.nev)).join(', ') + ')';
  for (const s of sorai(j)) {
    if (j.m === 'hely') { const [a, c] = j.e.split(', '); beallit(j.t, s, 'szelesseg', a); beallit(j.t, s, 'hosszusag', c); if (s.koordinata_becsult === 'igen') beallit(j.t, s, 'koordinata_becsult', ''); }
    else {
      if (j.m === 'nev' && j.e !== s.nev) {
        const regi = s.nev;
        beallit(j.t, s, 'nev', j.e);
        // a név másolatai a többi táblában (MODSZERTAN 7.5)
        for (const va of T.vonal_allomasok) if (va.allomas_id === s.allomas_id) beallit('vonal_allomasok', va, 'allomas_nev', j.e);
        for (const x of T.szakaszok) { if (x.honnan_id === s.allomas_id) x.honnan = j.e; if (x.hova_id === s.allomas_id) x.hova = j.e; }
        if (!(s.alternativ_nevek || '').split(/,\s*/).includes(regi)) beallit(j.t, s, 'alternativ_nevek', [s.alternativ_nevek, regi].filter(Boolean).join(', '));
      } else if (mostani(j, s) !== j.e) beallit(j.t, s, j.m, j.e);
    }
    forrasBeir(j.t, s, j.m, forras);
  }
}
function visszaallit() { for (const t of TABLAK) T[t] = E[t].sorok.map(r => ({ ...r })); NAPLO = []; indexel(); }

function linkes(sz) { return String(sz || '').split(/(https?:\/\/[^\s;]+)/).map((x, i) => i % 2 ? el('a', { href: x, target: '_blank', rel: 'noopener' }, 'link') : x); }
function kartya(b) {
  const j = b.javitas, h = akadaly(j), s = h ? [] : sorai(j), most = [...new Set(s.map(x => mostani(j, x)))];
  const cim = j.t === 'allomasok' ? allomasNev(j.k?.[0]) : s.length ? s[0].honnan + ' – ' + s.at(-1).hova : 'Ismeretlen szakasz';
  return el('div', { class: 'val' + (h ? ' gond' : '') },
    el('b', {}, cim), j.t === 'szakaszok' && s.length ? el('p', { class: 'halk' }, IDX.vonal.get(s[0].vonal_szam)?.vonal_nev) : null,
    el('p', {}, JCIM[j.m] + ': ', j.e === j.r ? el('strong', {}, (j.e || 'nincs') + ', megerősítve') : [el('s', {}, j.r || 'nincs adat'), ' helyett ', el('strong', {}, j.e || 'nincs')]),
    el('p', { class: 'halk' }, 'Beküldte: ' + b.nev + '. Jónak látta: ' + b.szavazatok.filter(x => x.igen).map(x => x.nev).join(', ') + '.'), j.f ? el('p', { class: 'halk' }, 'Forrás: ', linkes(j.f)) : null,
    s.length && most.some(x => x !== (j.r || '')) ? el('p', { class: 'info' }, 'Közben megváltozott az adat. Most: ' + most.map(x => x || 'nincs adat').join('; ') + '.') : null,
    h ? el('p', { class: 'ert rossz' }, 'Ezt nem lehet menteni, kimarad: ' + h) : null);
}
function rajzol() {
  const jo = POSTA.filter(b => !akadaly(b.javitas)).length;
  $('#jlap').replaceChildren(
    Postalada.proba ? el('p', { class: 'info' }, 'Ez az előnézet próbája, kitalált nevekkel. Innen semmi nem megy ki az élő térképre.') : '',
    el('h2', {}, POSTA.length ? POSTA.length + ' elfogadott javítás vár mentésre' : 'Nincs mentésre váró javítás'),
    el('p', {}, POSTA.length ? 'Ezeket a szakemberek már jónak látták, neked nem kell ellenőrizned. Egy gombnyomás, és kikerülnek a térképre.' : 'Ha a szakemberek elfogadnak valamit, itt fogod látni.'),
    ...POSTA.map(kartya),
    el('p', { class: 'halk' }, el('button', { class: 'lk', onclick: githubAblak }, 'GitHub-kapcsolat'), ' · ', el('a', { href: './' }, 'Szerkesztő'), ' · ', el('a', { href: 'reszletes.html' }, 'Részletes nézet')));
  $('#githubMentes').disabled = !jo || mentesFolyik;
}
async function kiment() {
  if (Postalada.proba || ELONEZET) return uzen('Az előnézetből nem mentünk az élő térképre.');
  if (!GH.token) return githubAblak();
  const mentve = POSTA.filter(b => !akadaly(b.javitas));
  mentesFolyik = true;
  try {
    visszaallit();
    const en = GH.login || SZERKESZTO;
    for (const b of mentve) { SZERKESZTO = b.nev + ' (ellenőrizte: ' + b.szavazatok.filter(x => x.igen).map(x => x.nev).join(', ') + ')'; alkalmaz(b); }
    SZERKESZTO = en;
    if (valtozasok().osszes) await mentesGithubra();
    if (valtozasok().osszes) { visszaallit(); return; }      // a mentés nem sikerült, a hibát már kiírta
    if (mentve.length) await Postalada.kuld({ muvelet: 'jelol', kulcs: Postalada.kulcs, idk: mentve.map(b => b.id), allapot: 'kesz' });
    POSTA = POSTA.filter(b => !mentve.includes(b));
  } catch (e) { console.error(e); alert('A térképre mentés kész lehet, de a postaláda nem frissült. Töltsd újra az oldalt.\n\n' + e.message); }
  finally { mentesFolyik = false; rajzol(); }
}
function kulcsKeres(hiba) {
  const be = el('input', { type: 'password', autocomplete: 'off', id: 'kulcs' });
  $('#jlap').replaceChildren(el('h2', {}, 'A postaláda kulcsa'), el('p', {}, 'Másold ide a kulcsot a Google-táblázatod „Kulcs” lapjáról. Csak egyszer kell, ez a gép megjegyzi.'),
    el('form', { onsubmit: e => { e.preventDefault(); Postalada.kulcs = be.value; betolt(); } }, el('label', {}, el('span', {}, 'Kulcs'), be), el('p', { class: 'ert rossz' }, hiba || ''), el('button', { class: 'fo' }, 'Megnyitás')));
}
async function betolt() {
  if (!Postalada.el) { $('#jlap').replaceChildren(el('h2', {}, 'A postaláda még nincs beállítva'), el('p', {}, 'A lépések: eszkozok/postalada/README.md')); return; }
  if (!Postalada.proba && !Postalada.kulcs) return kulcsKeres();
  try {
    if (!E.szakaszok) {
      E = (await Tarolo.betolt()).eredeti;
      for (const t of TABLAK) EIDX[t] = new Map(E[t].sorok.map(r => [KULCS[t](r), r]));
      visszaallit(); TORTENET.nulla();
    }
    POSTA = (await Postalada.kuld({ muvelet: 'lista', kulcs: Postalada.kulcs })).lista;
    rajzol();
  } catch (e) { console.error(e); if (/kulcs/i.test(e.message)) kulcsKeres(e.message); else $('#jlap').replaceChildren(el('h2', {}, 'Nem sikerült betölteni'), el('p', {}, e.message)); }
}
$('#githubMentes').onclick = kiment;
betolt();
