/* VTT – az akkori Magyarország határának körvonala: az idővonallal együtt változik (adatok/hatarok.js, eszkozok/hatarok_epites.py).
   Csak körvonal, belül színezés nélkül. Trianonnál a nagy határ halványan ott marad, közben kirajzolódik benne a kicsi, és felugrik egy infótábla. */
(function () {
    'use strict';
    const D = window.VTT_HATAROK;
    if (!D || typeof map === 'undefined') return;
    const EN = window.VTT_NYELV === 'en';
    const kulcs = (s) => { const [y, m] = s.split('-').map(Number); return y * 12 + (m - 1); };
    D.forEach(k => { k.a = kulcs(k.tol); k.z = kulcs(k.ig) + 1; });
    const TRI = D.findIndex(k => k.tol === '1920-06');              // az első korszak a Nagy-Magyarország, ez a mai-féle ország
    const RAJZ_MS = 3400, SZELLEM_MS = 9000;                         // a kis határ kirajzolása; ennyi ideig marad ott a nagy
    const pane = map.createPane('hatarok');
    pane.style.zIndex = 300; pane.style.pointerEvents = 'none';
    const svg = L.svg({ pane: 'hatarok', padding: 0.5 });
    const stilus = document.createElement('style');
    stilus.textContent = '.vtt-hat-nev{background:none;border:0;box-shadow:none;color:#ffd166;font:600 12px/1.1 Montserrat,sans-serif;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;text-shadow:0 0 3px #111,0 0 6px #111;pointer-events:none}' +
        '.vtt-hat-nev span{display:block;transform:translate(-50%,-50%);width:max-content}' +
        '.vtt-hat-szellem{transition:opacity 1.6s}.vtt-hat-szellem.el{opacity:0!important}' +
        '#vtt-trianon-tabla{position:absolute;z-index:1100;top:84px;right:14px;width:310px;max-width:calc(100% - 28px);box-sizing:border-box;padding:14px 16px 12px;border-radius:12px;background:rgba(18,20,24,.94);color:#e8ecf1;font:13px/1.4 Montserrat,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.45);border:1px solid rgba(255,209,102,.35);animation:vtttabla .5s}' +
        '@keyframes vtttabla{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}' +
        '#vtt-trianon-tabla h4{margin:0 24px 8px 0;font-size:14px;color:#ffd166}' +
        '#vtt-trianon-tabla table{width:100%;border-collapse:collapse}#vtt-trianon-tabla td{padding:3px 0;vertical-align:top}' +
        '#vtt-trianon-tabla td:last-child{text-align:right;white-space:nowrap}#vtt-trianon-tabla .m{color:#ff6b6b;font-weight:700}' +
        '#vtt-trianon-tabla .lj{margin:8px 0 0;font-size:11px;color:#9aa6b4}#vtt-trianon-tabla .lj a{color:#9fc2ff}' +
        '#vtt-trianon-tabla .x{position:absolute;top:6px;right:8px;width:26px;height:26px;border:0;border-radius:6px;background:none;color:#aab4c0;font-size:18px;cursor:pointer}' +
        '#vtt-trianon-tabla .x:hover{background:rgba(255,255,255,.1)}';
    document.head.appendChild(stilus);
    const nevAt = (n, t) => { let r = ''; for (const x of n) if (kulcs(x[0]) <= t) r = EN ? x[2] : x[1]; return r; };
    let aktualis = null, reteg = null, be = true, utolso = -1, szellem = null, tabla = null;

    const gyurukbol = (g, gyuruk, opt) => gyuruk.map(r => L.polygon(r, Object.assign({ renderer: svg, pane: 'hatarok', interactive: false, lineJoin: 'round', fill: false, color: '#ffd166', weight: 2.6, opacity: .95 }, opt)).addTo(g));
    const felirat = (g, c, szoveg) => { if (c && szoveg) L.marker(c, { icon: L.divIcon({ className: 'vtt-hat-nev', html: '<span>' + szoveg + '</span>', iconSize: [0, 0] }), interactive: false, keyboard: false, pane: 'hatarok' }).addTo(g); };
    function epit(k, t, rajzol) {
        const g = L.layerGroup();
        const utak = gyurukbol(g, k.hun.r, {});
        if (rajzol) utak.forEach(u => {                                     // a vonal „kirajzolódik”
            const p = u._path; if (!p || !p.getTotalLength) return;
            const h = p.getTotalLength();
            p.style.transition = 'none'; p.style.strokeDasharray = h + ' ' + h; p.style.strokeDashoffset = h;
            p.getBoundingClientRect();
            p.style.transition = 'stroke-dashoffset ' + RAJZ_MS + 'ms ease-in-out'; p.style.strokeDashoffset = 0;
            setTimeout(() => { p.style.strokeDasharray = ''; p.style.transition = ''; }, RAJZ_MS + 100);
        });
        return g;
    }
    function szellemEl() {
        if (!szellem) return;
        const s = szellem; szellem = null;
        s.eachLayer(l => { const p = l._path; if (p) { p.classList.add('vtt-hat-szellem'); p.getBoundingClientRect(); p.classList.add('el'); } });
        setTimeout(() => map.removeLayer(s), 1800);
    }
    function frissit(t, trianon) {
        const k = D.find(e => e.a <= t && t < e.z) || null;
        const azon = k ? k.tol + '|' + nevAt(k.hun.n, t) : '';
        if (azon === aktualis && !trianon) return;
        aktualis = azon;
        const regi = reteg; reteg = null;
        if (k && be) reteg = epit(k, t, trianon).addTo(map);
        if (regi) map.removeLayer(regi);
    }

    /* ---- Trianon-animáció: a nagy határ halványan marad, a kicsi kirajzolódik; infótábla ---- */
    const SZ = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    function tablaKi() { if (tabla) { tabla.remove(); tabla = null; } }
    function tablaBe() {
        tablaKi();
        const T = EN
            ? { cim: 'Trianon: what did the Hungarian railways lose?', h: 'Rail network', hs: 'share of the network lost', m: 'Locomotives', sz: 'Passenger cars', t: 'Freight wagons', kb: 'approx.', ig: 'to', l1: 'Sources: ', n: 'Network share: Frisnyák Zsuzsa. Rolling stock: the MÁV fleet, summer 1914 to April 1920; “lost” is the difference of the two figures (my calculation). Other sources give different figures (e.g. the event card on the right).' }
            : { cim: 'Trianon: mit vesztett a magyar vasút?', h: 'Vasúthálózat', hs: 'a hálózat elvesztett hányada', m: 'Mozdony', sz: 'Személykocsi', t: 'Teherkocsi', kb: 'kb.', ig: '→', l1: 'Források: ', n: 'A járműszámok a MÁV állományára vonatkoznak (1914 nyara → 1920 áprilisa); az „elveszett” a két szám különbsége, kivonással számoltam. Más források eltérő számot adnak (pl. a jobb oldali esemény).' };
        const sor = (nev, elo, utan, veszt, egys) => `<tr><td>${nev}<br><small style="color:#9aa6b4">${SZ(elo)}${egys ? ' ' + egys : ''} ${T.ig} ${utan}</small></td><td class="m">−${veszt}${egys ? ' ' + egys : ''}</td></tr>`;
        const d = document.createElement('div');
        d.id = 'vtt-trianon-tabla'; d.setAttribute('role', 'status');
        d.innerHTML = `<button class="x" type="button" aria-label="${EN ? 'Close' : 'Bezár'}">×</button><h4>${T.cim}</h4><table>` +
            `<tr><td>${T.h}<br><small style="color:#9aa6b4">${T.hs}</small></td><td class="m">−61,5%</td></tr>` +
            sor(T.m, 3935, T.kb + ' 1 600', T.kb + ' ' + SZ(2300)) +
            sor(T.sz, 8680, SZ(1715), SZ(6965)) +
            sor(T.t, 65000, SZ(18832), SZ(46168)) +
            `</table><p class="lj">${T.n}</p><p class="lj">${T.l1}Frisnyák Zsuzsa: A magyarországi közlekedés krónikája, 2001, 156. o.; <a href="https://mnl.gov.hu/sites/default/files/veml/rendezvenyek/2020/2020_06_04_trianon_11/szuts_ig_tanulmany.pdf" target="_blank" rel="noopener">Szűts István Gergely, MNL</a></p>`;
        d.querySelector('.x').addEventListener('click', tablaKi);
        map.getContainer().appendChild(d);
        L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
        tabla = d;
    }
    function trianon(t) {
        szellemEl();
        const g = L.layerGroup();
        gyurukbol(g, D[TRI - 1].hun.r, { opacity: .38, weight: 2, dashArray: '6 5' });
        szellem = g.addTo(map);
        frissit(t, true);
        setTimeout(tablaBe, 1800);
        setTimeout(() => { if (szellem === g) szellemEl(); }, SZELLEM_MS);
    }
    function nullaz() { szellemEl(); tablaKi(); }

    function ido() {
        const r = document.getElementById('f-r');
        if (r) return Number(r.value);
        const m = /(\d{4})\.\s*([a-záéíóöőúüű]+)/i.exec((document.getElementById('vttDateText') || {}).textContent || '');
        const H = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
        return m ? Number(m[1]) * 12 + Math.max(0, H.indexOf(m[2].toLowerCase())) : null;
    }
    function kor() {
        const t = ido(); if (t === null || t === utolso) return;
        const elo = utolso; utolso = t;
        const TA = D[TRI].a;
        if (be && elo >= 0 && elo < TA && t >= TA && t - elo <= 12) return trianon(t);       // folyamatos előrelépés: animáció
        if (t < TA - 1 || t > TA + 12) nullaz();
        frissit(t);
    }
    /* ---- a többi modul számára: egy pont az adott hónapban az országhatáron belül volt-e; milyen területre igazodjon az „egész ország” nézet ---- */
    const bent = (r, la, lo) => { let b = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], c2 = r[j]; if ((a[1] > lo) !== (c2[1] > lo) && la < (c2[0] - a[0]) * (lo - a[1]) / (c2[1] - a[1]) + a[0]) b = !b; } return b; };
    const pontCache = new WeakMap();
    window.VTT_ben = (c, t) => {
        if (!c) return true;
        const k = D.find(e => e.a <= t && t < e.z); if (!k) return false;
        let m = pontCache.get(c); if (!m) pontCache.set(c, m = {});
        if (!(k.tol in m)) m[k.tol] = k.hun.r.some(r => bent(r, c[0], c[1]));
        return m[k.tol];
    };
    window.VTT_hatarTer = (t) => {                                          // a nézethez: az akkori ország (a kiegyezés előtt a Magyar Királyság) befoglaló téglalapja
        let i = D.findIndex(e => e.a <= t && t < e.z); if (i < 0) return null;
        if (D[i].hun.bir) i = D.findIndex(e => !e.hun.bir);
        const pt = [].concat(...D[i].hun.r);
        return [[Math.min(...pt.map(p => p[0])), Math.min(...pt.map(p => p[1]))], [Math.max(...pt.map(p => p[0])), Math.max(...pt.map(p => p[1]))]];
    };
    const c = document.getElementById('filterBorders');
    if (c) {
        be = c.checked;
        c.addEventListener('change', () => {
            be = c.checked; aktualis = null;
            if (!be) { if (reteg) { map.removeLayer(reteg); reteg = null; } nullaz(); } else frissit(utolso);
        });
    }
    if (map.attributionControl) map.attributionControl.addAttribution(EN ? 'Historical borders: approximate' : 'Korabeli határok: közelítés');
    setInterval(kor, 120);
    kor();
})();
