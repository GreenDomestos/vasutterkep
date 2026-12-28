/* VTT – kapcsoló a légvonalas és a valódi nyomvonalú rajz között (PRÓBA, az egész hálózatra).
   Az adattáblákhoz és a légvonalas rajzhoz nem nyúl: bekapcsolva a szakasz pontjait cseréli a nyomvonalak.js
   pontjaira, kikapcsolva az eredeti pontokat teszi vissza. A km-ek és az ábrák mindkét állásban a légvonalból számolnak.
   Csak a PR-előnézetben vagy az oldal címéhez írt #nyomvonal végződéssel látszik, az élő oldalon nem.
   Ellenőrző nézet: csak a megtalált (fehér) és a meg nem talált (piros pöttyös) szakaszok, évtől függetlenül. */
(function () {
    'use strict';
    if (!/\/elonezet\//.test(location.pathname) && !/nyomvonal/.test(location.hash)) return;
    let gombok = document.getElementById('f-zm');
    if (!gombok) {                                  // telefonos felület: saját hely a vezérlő alatt
        gombok = document.createElement('div'); gombok.className = 'ny-tel'; document.body.appendChild(gombok);
    }

    let be = false, adat = null, vonalak = null;
    map.createPane('potlas').style.zIndex = 450;
    map.getPane('potlas').style.pointerEvents = 'none';
    const potlas = L.layerGroup().addTo(map);      // pontozott jel ott, ahol nincs nyomvonaladat

    function kibont(s) {
        const ki = []; let i = 0, a = 0, b = 0;
        const szam = () => { let c, n = 0, k = 0; do { c = s.charCodeAt(i++) - 63; n |= (c & 31) << k; k += 5; } while (c >= 32); return n & 1 ? ~(n >> 1) : n >> 1; };
        while (i < s.length) { a += szam(); b += szam(); ki.push([a / 1e5, b / 1e5]); }
        return ki;
    }
    /* A szakasz darabjai a rajzolás irányában: [{ fajta, pontok }], null: ez a vonal nincs a próbában */
    function darabok(m) {
        if (m.isBridge || !m.s1.allomasId || !m.s2.allomasId) return null;
        const oda = adat[`${m.line.key}|${m.s1.allomasId}|${m.s2.allomasId}`], vissza = oda ? null : adat[`${m.line.key}|${m.s2.allomasId}|${m.s1.allomasId}`], d = oda || vissza;
        if (!d && !vonalak.has(m.line.key)) return null;
        if (!d || !Array.isArray(d[0])) return [{ fajta: '', gyanus: !!(d && d[0]), pontok: m.legvonal || m.coords }];
        const l = d.map(([fajta, k]) => ({ fajta, pontok: kibont(k) }));
        return oda ? l : l.reverse().map(x => ({ fajta: x.fajta, pontok: x.pontok.reverse() }));
    }
    function atrajzol(layer) {
        const m = layer.meta, d = be ? darabok(m) : null;
        if (!d) {
            if (m.legvonal) { m.coords = m.legvonal; delete m.legvonal; layer.baseLine.setLatLngs(m.coords); }
            return;
        }
        m.legvonal = m.legvonal || m.coords;
        m.coords = d.flatMap((x, i) => (i ? x.pontok.slice(1) : x.pontok));
        layer.baseLine.setLatLngs(m.coords);
        d.filter(x => !x.fajta).forEach(x => {
            const p = L.polyline(x.pontok, { color: x.gyanus ? '#ff9a1f' : '#fff', weight: x.gyanus ? 4 : 2, opacity: .95, dashArray: x.gyanus ? '1 8' : '1 7', lineCap: 'round', interactive: false, pane: 'potlas' });
            const mutat = () => { if (be) potlas.addLayer(p); }, rejt = () => potlas.removeLayer(p);
            layer.baseLine.on('add', mutat).on('remove', rejt);
            if (map.hasLayer(layer.baseLine)) mutat();
        });
    }
    function mindet() {
        potlas.clearLayers();
        segmentLayers.forEach(atrajzol);
        elecRunLayers.forEach(p => lineLayerGroup.removeLayer(p)); elecRunLayers.clear();
        updateElectrifiedRuns();
        if (window.VTT_3D && VTT_3D.ujVonalak) VTT_3D.ujVonalak();
    }
    /* Adatfrissítéskor a térkép újraépíti a szakaszokat: az új rétegek is a bekapcsolt rajzot kapják */
    const eredeti = window.pushSegmentLayerFromMeta;
    window.pushSegmentLayerFromMeta = (meta) => { eredeti(meta); if (be) atrajzol(segmentLayers[segmentLayers.length - 1]); };

    const betolt = () => adat ? Promise.resolve() : new Promise((jo, rossz) => {
        const s = document.createElement('script');
        s.src = 'nyomvonalak.js'; s.onload = () => { adat = window.VTT_NYOMVONALAK; vonalak = new Set(Object.keys(adat).map(k => k.split('|')[0])); jo(); }; s.onerror = rossz;
        document.head.appendChild(s);
    });

    /* ---------- Ellenőrző nézet ---------- */
    const OK = { visszafordul: 'oda-vissza jár', messze_tavolodik: 'messze eltávolodik az egyenestől', hosszu_kerulo: 'túl nagy kerülő', ugras: 'hosszú egyenes ugrás van benne', messze_a_sin: 'messze van a sín az állomástól' };
    let ell = false, ellReteg = null, ellPontok = null, szam = [0, 0];
    function ellEpit() {
        map.createPane('talalat').style.zIndex = 460;
        const rajz = L.canvas({ pane: 'talalat', tolerance: 6 }), ellent = new Set(window.VTT_NYOMVONAL_ELLENTMONDAS || []), hianyok = [];
        ellReteg = L.layerGroup(); ellPontok = L.layerGroup();
        segmentLayers.forEach(({ meta: m }) => {
            const d = darabok(m);
            if (!d) return;
            const hossz = (q) => q.reduce((o, c, i) => (i ? o + map.distance(q[i - 1], c) : 0), 0);
            if (d.length > 1) d.forEach(x => { if (!x.fajta && hossz(x.pontok) < 200) x.fajta = 'k'; });      // apró illesztés két pályadarab között: nem hiány
            const a = `${m.line.key}|${m.s1.allomasId}|`, kulcs = a + m.s2.allomasId, vissza = `${m.line.key}|${m.s2.allomasId}|${m.s1.allomasId}`, nyers = adat[kulcs] || adat[vissza];
            const hiany = d.some(x => !x.fajta), jo = d.some(x => x.fajta);
            szam[hiany ? 1 : 0]++;
            const ok = !hiany ? (ellent.has(kulcs) || ellent.has(vissza) ? 'Megvan, de nálunk bezárt, az OpenStreetMap szerint viszont ma is élő pálya. Lehet, hogy a mai vonalat látod a régi helyett.' : 'Megtalált nyomvonal')
                : d[0].gyanus ? `Gyanús, nem fogadtam el: ${OK[nyers[0]] || 'ellenőrizendő'}` : jo ? 'Csak részben találtam meg, a pöttyös rész hiányzik' : 'Itt nem találtam pályát';
            const szoveg = `<b>${escapeHtml(m.line.name)}</b><br>${escapeHtml(m.s1.name)} – ${escapeHtml(m.s2.name)}<br>${ok}`;
            d.forEach(x => {
                const v = L.polyline(x.pontok, x.fajta ? { renderer: rajz, color: '#fff', weight: 2.2, opacity: .95 } : { renderer: rajz, color: '#ff4757', weight: 3.5, opacity: 1, dashArray: '1 7', lineCap: 'round' });
                v.bindTooltip(szoveg, { sticky: true, className: 'ny-sugo' });
                if (x.fajta) ellReteg.addLayer(v); else hianyok.push(v);
            });
        });
        hianyok.forEach(v => ellReteg.addLayer(v));      // a piros a fehér fölé kerül
        stationsMap.forEach(s => { if (hasValidCoords(s.coords)) ellPontok.addLayer(L.circleMarker(s.coords, { renderer: rajz, radius: 3.5, color: '#0b0d0f', weight: 1, fillColor: '#98a1a8', fillOpacity: 1 }).bindTooltip(escapeHtml(s.name), { className: 'ny-sugo' })); });
    }
    const pontokBe = () => { if (ell && map.getZoom() >= 11) ellPontok.addTo(map); else if (ellPontok) ellPontok.remove(); };
    map.on('zoomend', pontokBe);
    function ellenorzo(uj) {
        if (uj && !ellReteg) ellEpit();
        ell = uj;
        document.documentElement.classList.toggle('ny-ell', ell);
        if (ellReteg) { if (ell) ellReteg.addTo(map); else ellReteg.remove(); }
        pontokBe();
    }

    const gomb = document.createElement('button');
    gomb.type = 'button'; gomb.id = 'f-nyv'; gomb.setAttribute('aria-pressed', 'false');
    const kartya = document.createElement('section');
    kartya.id = 'f-nyk'; kartya.hidden = true; kartya.setAttribute('aria-label', 'Valódi nyomvonal, próba');
    kartya.innerHTML = `<div></div><button type="button" id="f-nye" role="switch" aria-checked="false">Ellenőrző nézet<i></i></button>
        <small>Nyomvonal: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap közreműködők</a>, ODbL</small>`;
    const ellGomb = kartya.querySelector('#f-nye');
    const jelek = () => {
        ellGomb.setAttribute('aria-checked', ell);
        kartya.firstElementChild.innerHTML = ell
            ? `<p class="jo"><i></i>Megtalált nyomvonal (${szam[0].toLocaleString('hu-HU')} szakasz)</p><p class="rossz"><i></i>Nem találtam jót (${szam[1].toLocaleString('hu-HU')} szakasz)</p><p>Minden vonal látszik, évtől függetlenül.</p>`
            : '<p><i></i>Nincs pályaadat, egyenes</p><p class="gy"><i></i>Gyanús, átnézésig egyenes</p>';
    };
    ellGomb.addEventListener('click', () => { ellenorzo(!ell); jelek(); });
    const felirat = () => { gomb.textContent = be ? 'Nyomvonal: valódi' : 'Nyomvonal: légvonal'; gomb.title = be ? 'Vissza a mostani, légvonalas rajzra' : 'Átváltás a valódi nyomvonalra (próba)'; gomb.setAttribute('aria-pressed', be); kartya.hidden = !be; jelek(); };
    gomb.addEventListener('click', async () => {
        gomb.disabled = true;
        try { await betolt(); be = !be; if (!be) ellenorzo(false); mindet(); felirat(); }
        catch (h) { console.warn(h); gomb.textContent = 'A nyomvonal nem töltődött be'; }
        gomb.disabled = false;
    });
    felirat();
    gombok.appendChild(gomb); if (gombok.className === 'ny-tel') gombok.appendChild(kartya); else gombok.before(kartya);
    const st = document.createElement('style');
    st.textContent = `#f-nyv { white-space: nowrap; } #f-nyv[aria-pressed=true] { background: #fff; color: #0b0d0f; }
        #f-nyk { position: absolute; right: 16px; bottom: 78px; padding: 10px 14px; border-radius: 12px; background: #1d2226; color: #e8ecee; font-size: 13px; line-height: 1.4; }
        #f-nyk[hidden] { display: none; } #f-nyk p { margin: 3px 0; } #f-nyk small { display: block; margin-top: 6px; color: #98a1a8; } #f-nyk a { color: inherit; }
        #f-nyk p i { display: inline-block; width: 26px; margin-right: 6px; border-top: 2px dotted #fff; vertical-align: middle; }
        #f-nyk .gy i { border-top: 4px dotted #ff9a1f; } #f-nyk .jo i { border-top: 3px solid #fff; } #f-nyk .rossz i { border-top: 4px dotted #ff4757; }
        #f-nyv, #f-nye { touch-action: manipulation; } #f-nyk { z-index: 3; } #f-nye { display: flex; align-items: center; justify-content: space-between; gap: 14px; width: 100%; min-height: 40px; margin-top: 6px; padding: 0; border: 0; background: none; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
        #f-nye i { position: relative; width: 34px; height: 18px; border-radius: 9px; background: #5a646b; } #f-nye i::after { content: ""; position: absolute; left: 3px; top: 3px; width: 12px; height: 12px; border-radius: 50%; background: #fff; }
        #f-nye[aria-checked=true] i { background: #ff4757; } #f-nye[aria-checked=true] i::after { left: 19px; }
        .ny-ell :is(.leaflet-overlay-pane, .leaflet-marker-pane, .leaflet-shadow-pane, .leaflet-potlas-pane, .leaflet-feny-pane, .leaflet-evszak-pane, #f-leg, #f-eb, #vtt-ur) { display: none !important; }
        .leaflet-tooltip.ny-sugo { max-width: 260px; white-space: normal; width: max-content; padding: 8px 12px; border: 0; border-radius: 8px; background: #fff; color: #14191c; font-size: 13px; line-height: 1.4; }
        .ny-tel { position: fixed; left: 8px; top: 146px; z-index: 900; } .ny-tel > button { min-height: 44px; padding: 0 14px; border: 0; border-radius: 10px; background: #1d2226; color: #fff; font: 600 14px sans-serif; }
        .ny-tel #f-nyk { position: static; margin-top: 6px; max-width: 270px; }`;
    document.head.appendChild(st);
})();
