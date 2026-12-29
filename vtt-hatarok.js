/* VTT – korabeli országhatárok: az idővonallal együtt változnak (adatok/hatarok.js, eszkozok/hatarok_epites.py).
   Az akkori magyar állam vastag aranysárga vonallal és halvány kitöltéssel, a szomszédok szaggatott szürkéskékkel, nevükkel. A határok közelítések. */
(function () {
    'use strict';
    const D = window.VTT_HATAROK;
    if (!D || typeof map === 'undefined') return;
    const EN = window.VTT_NYELV === 'en';
    const kulcs = (s) => { const [y, m] = s.split('-').map(Number); return y * 12 + (m - 1); };
    D.forEach(k => { k.a = kulcs(k.tol); k.z = kulcs(k.ig) + 1; });
    const pane = map.createPane('hatarok');
    pane.style.zIndex = 300; pane.style.pointerEvents = 'none';
    const svg = L.svg({ pane: 'hatarok', padding: 0.5 });
    const stilus = document.createElement('style');
    stilus.textContent = '.vtt-hat-nev{background:none;border:0;box-shadow:none;color:#b9c6d6;font:600 11px/1.1 Montserrat,sans-serif;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;text-shadow:0 0 3px #111,0 0 6px #111;pointer-events:none}' +
        '.vtt-hat-nev span{display:block;transform:translate(-50%,-50%);width:max-content}.vtt-hat-nev.hun{color:#ffd166;font-size:13px}' +
        '#hatarok-be{animation:vtthatbe .6s}@keyframes vtthatbe{from{opacity:0}to{opacity:1}}';
    document.head.appendChild(stilus);
    const nevAt = (n, t) => { let r = ''; for (const x of n) if (kulcs(x[0]) <= t) r = EN ? x[2] : x[1]; return r; };
    let aktualis = null, reteg = null, be = true, utolso = -1;

    function epit(k, t) {
        const g = L.layerGroup();
        const rajz = (gyuruk, opt) => gyuruk.forEach(r => L.polygon(r, Object.assign({ renderer: svg, pane: 'hatarok', interactive: false, lineJoin: 'round' }, opt)).addTo(g));
        const felirat = (c, szoveg, osztaly) => { if (c && szoveg) L.marker(c, { icon: L.divIcon({ className: 'vtt-hat-nev ' + osztaly, html: '<span>' + szoveg + '</span>', iconSize: [0, 0] }), interactive: false, keyboard: false, pane: 'hatarok' }).addTo(g); };
        k.cs.forEach(c => { rajz(c.r, { color: '#9fb3c8', weight: 1.3, opacity: .7, fill: false, dashArray: '5 4' }); felirat(c.c, nevAt(c.n, t), ''); });
        rajz(k.hun.r, { color: '#ffd166', weight: 2.6, opacity: .95, fillColor: '#ffd166', fillOpacity: .06 });
        felirat(k.hun.c, nevAt(k.hun.n, t), 'hun');
        return g;
    }
    function frissit(t) {
        const k = D.find(e => e.a <= t && t < e.z) || null;
        const azon = k ? k.tol + '|' + k.cs.map(c => nevAt(c.n, t)).join('|') + nevAt(k.hun.n, t) : '';
        if (azon === aktualis) return;
        aktualis = azon;
        const regi = reteg; reteg = null;
        if (k && be) reteg = epit(k, t).addTo(map);
        if (regi) map.removeLayer(regi);
    }
    function ido() {
        const r = document.getElementById('f-r');
        if (r) return Number(r.value);
        const m = /(\d{4})\.\s*([a-záéíóöőúüű]+)/i.exec((document.getElementById('vttDateText') || {}).textContent || '');
        const H = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
        return m ? Number(m[1]) * 12 + Math.max(0, H.indexOf(m[2].toLowerCase())) : null;
    }
    function kor() { const t = ido(); if (t !== null && t !== utolso) { utolso = t; frissit(t); } }
    const c = document.getElementById('filterBorders');
    if (c) {
        be = c.checked;
        c.addEventListener('change', () => {
            be = c.checked; aktualis = null;
            if (!be && reteg) { map.removeLayer(reteg); reteg = null; } else frissit(utolso);
        });
    }
    if (map.attributionControl) map.attributionControl.addAttribution(EN ? 'Historical borders: approximate' : 'Korabeli határok: közelítés');
    setInterval(kor, 120);
    kor();
})();
