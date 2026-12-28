/* VTT – kapcsoló a légvonalas és a valódi nyomvonalú rajz között (PRÓBA: 25-ös és 922-es vonal).
   Az adattáblákhoz és a légvonalas rajzhoz nem nyúl: bekapcsolva a szakasz pontjait cseréli a nyomvonalak.js
   pontjaira, kikapcsolva az eredeti pontokat teszi vissza. A km-ek és az ábrák mindkét állásban a légvonalból számolnak.
   Csak a PR-előnézetben vagy az oldal címéhez írt #nyomvonal végződéssel látszik, az élő oldalon nem. */
(function () {
    'use strict';
    if (!/\/elonezet\//.test(location.pathname) && !/nyomvonal/.test(location.hash)) return;
    const gombok = document.getElementById('f-zm');
    if (!gombok) return;

    let be = false, adat = null, vonalak = null;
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
        if (!d || !Array.isArray(d[0])) return [{ fajta: '', pontok: m.legvonal || m.coords }];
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
            const p = L.polyline(x.pontok, { color: '#fff', weight: 2, opacity: .95, dashArray: '1 7', lineCap: 'round', interactive: false });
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

    const gomb = document.createElement('button');
    gomb.type = 'button'; gomb.id = 'f-nyv'; gomb.setAttribute('aria-pressed', 'false');
    const kartya = document.createElement('section');
    kartya.id = 'f-nyk'; kartya.hidden = true; kartya.setAttribute('aria-label', 'Valódi nyomvonal, próba');
    kartya.innerHTML = `<b>Próba: valódi nyomvonal</b><p>Csak a 25-ös és a régi 922-es vonal (Őrség) van átrajzolva.</p>
        <p><i></i>Fehér pontok: itt nincs használható nyomvonal, egyenes a rajz.</p>
        <button type="button">Ugrás az Őrségbe</button>
        <small>Nyomvonal: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap közreműködők</a>, ODbL</small>`;
    const felirat = () => { gomb.textContent = be ? 'Nyomvonal: valódi' : 'Nyomvonal: légvonal'; gomb.title = be ? 'Vissza a mostani, légvonalas rajzra' : 'Átváltás a valódi nyomvonalra (próba)'; gomb.setAttribute('aria-pressed', be); kartya.hidden = !be; };
    const ugras = () => map.fitBounds([[46.79, 16.33], [46.87, 16.60]], { animate: false });
    kartya.querySelector('button').addEventListener('click', ugras);
    gomb.addEventListener('click', async () => {
        gomb.disabled = true;
        try { await betolt(); be = !be; mindet(); felirat(); }
        catch (h) { console.warn(h); gomb.textContent = 'A nyomvonal nem töltődött be'; }
        gomb.disabled = false;
    });
    felirat();
    gombok.appendChild(gomb); gombok.before(kartya);
    const st = document.createElement('style');
    st.textContent = `#f-nyv { white-space: nowrap; } #f-nyv[aria-pressed=true] { background: #fff; color: #0b0d0f; }
        #f-nyk { position: absolute; right: 16px; bottom: 78px; width: 270px; padding: 14px 16px; border-radius: 12px; background: #1d2226; color: #e8ecee; font-size: 13px; line-height: 1.4; }
        #f-nyk[hidden] { display: none; } #f-nyk p { margin: 6px 0; } #f-nyk small { display: block; margin-top: 8px; color: #98a1a8; } #f-nyk a { color: inherit; }
        #f-nyk p i { display: inline-block; width: 26px; margin-right: 6px; border-top: 2px dotted #fff; vertical-align: middle; }
        #f-nyk button { margin-top: 4px; min-height: 36px; padding: 0 12px; border: 0; border-radius: 8px; background: #fff; color: #0b0d0f; font-weight: 600; }`;
    st.textContent += '@media (max-width: 900px) { #f-nyk { right: 8px; width: min(270px, calc(100vw - 16px)); } }';
    document.head.appendChild(st);
})();
