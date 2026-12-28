/* A beküldött javítások postaládája: egy Google-táblázathoz tartozó kis program (eszkozok/postalada/Kod.gs).
 * Beállítás: eszkozok/postalada/README.md. Amíg a CIM üres, az előnézetben egy próba-postaláda működik,
 * amely csak ebben a böngészőben él; az élő oldalon a beküldés ki van kapcsolva. */
'use strict';
const POSTALADA_CIM = '';

const ELONEZET = /\/elonezet\//.test(location.pathname) || ['localhost', '127.0.0.1'].includes(location.hostname);
/* Egy szabadszavas üzenethez elég, ha egy szakember elintézte. Egy javítás sorsa: a beküldő (ha meghívott szakember) és az ellenőrzők szavazata egyet ér.
 * Két „jó” kell, vagy vita esetén kettővel több, mint a „nem jó”. Ugyanez a szabály van a Kod.gs-ben. */
function javitasAllapota(szakertoKuldte, szavazatok) {
  const igen = (szakertoKuldte ? 1 : 0) + szavazatok.filter(x => x.igen).length, nem = szavazatok.filter(x => !x.igen).length;
  return igen - nem >= 2 ? 'elfogadva' : nem - igen >= 2 ? 'elutasitva' : nem ? 'vitas' : 'uj';
}
const Postalada = {
  proba: !POSTALADA_CIM && ELONEZET,
  el: !!POSTALADA_CIM || ELONEZET,
  get kulcs() { return localStorage.getItem('vtt-postalada-kulcs') || ''; },
  set kulcs(k) { localStorage.setItem('vtt-postalada-kulcs', k.trim()); },
  /* A szakember személyes meghívója (?kod=… a linkben); az előnézetben bárki kipróbálhatja */
  get kod() { return localStorage.getItem('vtt-szakerto-kod') || (this.proba ? 'proba' : ''); },
  set kod(k) { localStorage.setItem('vtt-szakerto-kod', k.trim()); },
  async kuld(keres) {
    if (this.proba) return this.probaValasz(keres);
    if (!this.el) throw new Error('A beküldés még nincs bekapcsolva.');
    // szöveges törzs: így a böngésző külön engedélykérés nélkül elküldi
    const r = await fetch(POSTALADA_CIM, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ kod: this.kod, ...keres }) });
    if (!r.ok) throw new Error('A postaláda nem érhető el (' + r.status + ').');
    const v = await r.json();
    if (!v.ok) throw new Error(v.hiba || 'A postaláda hibát jelzett.');
    return v;
  },
  HELY: 'vtt-proba-postalada-3',
  /* Előnézet: néhány kitalált nevű példa, hogy legyen mit kipróbálni */
  peldak(l) { if (this.proba && !localStorage.getItem(this.HELY)) localStorage.setItem(this.HELY, JSON.stringify([...l, ...JSON.parse(localStorage.getItem('vtt-proba-postalada-2') || '[]').filter(x => !x.pelda)])); },
  probaValasz(k) {
    let l = JSON.parse(localStorage.getItem(this.HELY) || '[]');
    if (k.muvelet === 'bekuld') for (const j of k.javitasok) if (!l.some(x => x.id === j.id)) l.push({ id: j.id, ido: new Date().toISOString(), nev: k.nev, szakerto: true, sajat: true, allapot: 'uj', szavazatok: [], javitas: j });
    if (k.muvelet === 'szavaz') {
      const x = l.find(x => x.id === k.id);
      x.szavazatok = x.szavazatok.filter(s => !s.en);
      if (k.igen !== null) x.szavazatok.push({ id: crypto.randomUUID(), ido: new Date().toISOString(), nev: 'Te', en: true, igen: k.igen, miert: k.miert || '' });
      x.allapot = x.javitas.t === 'uzenet' && k.igen ? 'kesz' : javitasAllapota(x.szakerto, x.szavazatok);
    }
    let hid;
    if (k.muvelet === 'hozzaszol') { const x = l.find(x => x.id === k.id); (x.hozza ??= []).push({ id: hid = crypto.randomUUID(), ido: new Date().toISOString(), nev: 'Te', en: true, szoveg: k.szoveg, valasz: k.valasz || null }); }
    if (k.muvelet === 'hozzatorol') { const x = l.find(x => x.id === k.id); x.hozza = (x.hozza || []).filter(h => !(h.id === k.hid && h.en)); }
    if (k.muvelet === 'visszavon') {
      if (l.some(x => k.idk.includes(x.id) && x.allapot !== 'uj')) throw new Error('Már más is véleményt mondott róla.');
      l = l.filter(x => !(k.idk.includes(x.id) && x.sajat));
    }
    if (k.muvelet === 'jelol') for (const x of l) if (k.idk.includes(x.id)) x.allapot = k.allapot;
    localStorage.setItem(this.HELY, JSON.stringify(l));
    return { ok: true, en: '', hid, lista: l.filter(x => k.muvelet === 'lista' ? x.allapot === 'elfogadva' : x.allapot !== 'kesz') };
  },
};
