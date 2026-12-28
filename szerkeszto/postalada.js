/* A beküldött javítások postaládája: egy Google-táblázathoz tartozó kis program (eszkozok/postalada/Kod.gs).
 * Beállítás: eszkozok/postalada/README.md. Amíg a CIM üres, az előnézetben egy próba-postaláda működik,
 * amely csak ebben a böngészőben él; az élő oldalon a beküldés ki van kapcsolva. */
'use strict';
const POSTALADA_CIM = '';

const ELONEZET = /\/elonezet\//.test(location.pathname) || ['localhost', '127.0.0.1'].includes(location.hostname);
const Postalada = {
  proba: !POSTALADA_CIM && ELONEZET,
  el: !!POSTALADA_CIM || ELONEZET,
  get kulcs() { return localStorage.getItem('vtt-postalada-kulcs') || ''; },
  set kulcs(k) { localStorage.setItem('vtt-postalada-kulcs', k.trim()); },
  async kuld(keres) {
    if (this.proba) return this.probaValasz(keres);
    if (!this.el) throw new Error('A beküldés még nincs bekapcsolva.');
    // szöveges törzs: így a böngésző külön engedélykérés nélkül elküldi
    const r = await fetch(POSTALADA_CIM, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(keres) });
    if (!r.ok) throw new Error('A postaláda nem érhető el (' + r.status + ').');
    const v = await r.json();
    if (!v.ok) throw new Error(v.hiba || 'A postaláda hibát jelzett.');
    return v;
  },
  probaValasz(k) {
    const HELY = 'vtt-proba-postalada', l = JSON.parse(localStorage.getItem(HELY) || '[]');
    if (k.muvelet === 'bekuld') for (const j of k.javitasok) if (!l.some(x => x.id === j.id)) l.push({ id: j.id, ido: new Date().toISOString(), nev: k.nev, allapot: 'uj', javitas: j });
    if (k.muvelet === 'jelol') for (const x of l) if (k.idk.includes(x.id)) x.allapot = k.allapot;
    localStorage.setItem(HELY, JSON.stringify(l));
    return { ok: true, lista: l.filter(x => x.allapot === 'uj') };
  },
};
