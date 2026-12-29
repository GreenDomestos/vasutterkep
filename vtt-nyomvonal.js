/* VTT – valódi nyomvonal (alap) és légvonalas rajz (biztonsági változat), kapcsolóval a szűrők között.
   Az adattáblákhoz és a légvonalas rajzhoz nem nyúl: a szakasz pontjait cseréli a nyomvonalak.js pontjaira, légvonalra
   váltva az eredeti pontokat teszi vissza. A km-ek és az ábrák mindkét állásban a légvonalból számolnak.
   Ha a nyomvonalak.js nem töltődik be, a térkép a légvonalas rajzzal működik tovább.
   A becsült helyű állomásokat a megtalált sínre tolja; légvonalra váltva ezek is visszakerülnek.
   Nyomvonal-ellenőrző: a megtalált (fehér), a meg nem talált (piros pöttyös) és a megszűnt, pálya nélküli (sárga pöttyös) szakaszok, évtől függetlenül. */
(function () {
    'use strict';
    let be = false, allomasok = {}, adat = null, vonalak = null;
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
        if (!d || !Array.isArray(d[0])) {
            const ok = d ? d[0] : '', iv = d && d[1] ? kibont(d[1]) : null, q = iv ? (oda ? iv : iv.reverse()) : (m.legvonal || m.coords).slice(), a = allomasok[m.s1.allomasId], b = allomasok[m.s2.allomasId];
            if (a && !iv) q[0] = [a[0], a[1]];
            if (b && !iv) q[q.length - 1] = [b[0], b[1]];
            return [{ fajta: '', ok, regi: ok === 'regi', gyanus: !!OK[ok], pontok: q }];
        }
        const l = d.map(([fajta, k]) => ({ fajta: fajta === 'r' ? '' : fajta, regi: fajta === 'r', pontok: kibont(k) }));
        return oda ? l : l.reverse().map(x => ({ ...x, pontok: x.pontok.reverse() }));
    }
    /* Időfüggő nyomvonal: amíg a közbülső, azóta bezárt állomás működött, a régi út (egyenes) látszik, utána a mai pálya.
       A mai pályát a futam első szakasza viszi, a többi ilyenkor nem látszik. */
    let utana = [], utanaKulcs = new Map(), most = 0;
    const ho = (s) => { if (!s) return 0; const [e, h] = s.split('.'); return e * 12 + (+h || 1); };
    const utanaJa = (m) => utanaKulcs.get(`${m.line.key}|${m.s1.allomasId}|${m.s2.allomasId}`);
    const mai = (u) => u.palya = u.palya || u.darabok.map(([fajta, k]) => ({ fajta, pontok: kibont(k) }));
    const rejtett = (p) => [{ fajta: 'n', pontok: [p, p] }];
    const eredetiFrissites = window.updateMapVisuals;
    window.updateMapVisuals = (h) => {
        most = h;
        if (be) {
            const valtott = new Set(utana.filter(u => u.all !== (h >= u.ho)));
            if (valtott.size) segmentLayers.forEach(l => { if (valtott.has(utanaJa(l.meta))) atrajzol(l); });
            valtott.forEach(u => { u.all = h >= u.ho; });
        }
        eredetiFrissites(h);
    };
    function atrajzol(layer) {
        const m = layer.meta; let d = be ? darabok(m) : null;
        if (layer.nyLe) { layer.nyLe(); delete layer.nyLe; }
        const u = d && utanaJa(m);
        if (u && most >= u.ho) d = u.kulcsok[0] === `${m.line.key}|${m.s1.allomasId}|${m.s2.allomasId}` ? mai(u) : rejtett(d[d.length - 1].pontok[0]);
        if (d && d[0].ok === 'kihagy') d = null;                                   // gumivasút: marad a mostani rajz
        if (d && d[0].ok === 'nincs') d = rejtett(d[0].pontok[1]);     // nincs köztük pálya: nem látszik
        if (!d) {
            if (m.legvonal) { m.coords = m.legvonal; delete m.legvonal; layer.baseLine.setLatLngs(m.coords); }
            return;
        }
        m.legvonal = m.legvonal || m.coords;
        m.coords = d.flatMap((x, i) => (i ? x.pontok.slice(1) : x.pontok));
        layer.baseLine.setLatLngs(m.coords);
        d.filter(x => !x.fajta).forEach(x => {
            const p = L.polyline(x.pontok, { color: '#fff', weight: 2, opacity: .95, dashArray: '1 7', lineCap: 'round', interactive: false, pane: 'potlas' });
            const elozo = layer.nyLe, mutat = () => { if (be) potlas.addLayer(p); }, rejt = () => potlas.removeLayer(p);
            layer.baseLine.on('add', mutat).on('remove', rejt);
            layer.nyLe = () => { if (elozo) elozo(); rejt(); layer.baseLine.off('add', mutat).off('remove', rejt); };
            if (map.hasLayer(layer.baseLine)) mutat();
        });
    }
    /* Becsült helyű állomások: bekapcsolva a sínen ülnek, kikapcsolva az eredeti helyükön */
    function allomasHelyek() {
        const nevek = new Map();
        segmentLayers.forEach(({ meta: m }) => [m.s1, m.s2].forEach(s => { if (allomasok[s.allomasId]) nevek.set(s.name, allomasok[s.allomasId]); }));
        stationsMap.forEach(s => {
            const uj = be && nevek.get(s.name);
            if (uj) { isStationInHungary(s); s.eredetiHely = s.eredetiHely || s.coords; s.coords = [uj[0], uj[1]]; s.igazitas = uj; }
            else if (s.eredetiHely) { s.coords = s.eredetiHely; delete s.eredetiHely; delete s.igazitas; }
        });
        stationLayers.forEach(l => { if (hasValidCoords(l.station.coords)) l.marker.setLatLng(l.station.coords); });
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

    const epites = window.buildMapLayers;
    window.buildMapLayers = (kesz) => epites(() => {
        if (be) { segmentLayers.forEach(l => { if (!l.meta.legvonal) atrajzol(l); }); allomasHelyek(); }   // ami a nyomvonaladat megérkezése előtt épült
        if (ellReteg) { ellReteg.remove(); ellPontok.remove(); ellReteg = ellPontok = null; if (ell) ellenorzo(true); }
        if (kesz) kesz();
    });

    const betolt = () => adat ? Promise.resolve() : new Promise((jo, rossz) => {
        const s = document.createElement('script');
        s.src = 'nyomvonalak.js'; s.onload = () => { adat = window.VTT_NYOMVONALAK; allomasok = window.VTT_NYOMVONAL_ALLOMASOK || {};
            utana = (window.VTT_NYOMVONAL_UTANA || []).map(([datum, nev, kulcsok, d]) => ({ datum, nev, kulcsok, darabok: d, ho: ho(datum) }));
            utana.forEach(u => u.kulcsok.forEach(k => utanaKulcs.set(k, u))); vonalak = new Set(Object.keys(adat).map(k => k.split('|')[0])); jo(); }; s.onerror = rossz;
        document.head.appendChild(s);
    });

    /* ---------- Ellenőrző nézet ---------- */
    const OK = { visszafordul: 'oda-vissza jár', hosszu_kerulo: 'túl nagy kerülő', messze_a_sin: 'messze van a sín az állomástól' };
    let ell = false, ellReteg = null, ellPontok = null, szam = [0, 0, 0, 0];
    function ellEpit() {
        if (!map.getPane('talalat')) map.createPane('talalat').style.zIndex = 460;
        szam = [0, 0, 0, 0];
        const rajz = L.canvas({ pane: 'talalat', tolerance: 6 }), ellent = new Set(window.VTT_NYOMVONAL_ELLENTMONDAS || []), hianyok = [];
        ellReteg = L.layerGroup(); ellPontok = L.layerGroup();
        segmentLayers.forEach(({ meta: m }) => {
            const d = darabok(m);
            if (!d || d[0].ok === 'nincs' || d[0].ok === 'kihagy') return;
            const hossz = (q) => q.reduce((o, c, i) => (i ? o + map.distance(q[i - 1], c) : 0), 0);
            if (d.length > 1) d.forEach(x => { if (!x.fajta && hossz(x.pontok) < (x.regi ? 400 : 200)) x.fajta = 'k'; });      // apró illesztés két pályadarab között: nem hiány
            const a = `${m.line.key}|${m.s1.allomasId}|`, kulcs = a + m.s2.allomasId, vissza = `${m.line.key}|${m.s2.allomasId}|${m.s1.allomasId}`, nyers = adat[kulcs] || adat[vissza];
            const hiany = d.some(x => !x.fajta), jo = d.some(x => x.fajta);
            const u = utanaJa(m);
            if (u && !u.datum) return;               // csak papíron létező út
            if (u) d.forEach(x => { if (!x.fajta) { x.regi = true; x.gyanus = false; } });
            const regi = hiany && d.every(x => x.fajta || x.regi);
            szam[regi ? 2 : hiany ? 1 : 0]++;
            const ok = !hiany ? (ellent.has(kulcs) || ellent.has(vissza) ? 'Megvan, de nálunk bezárt, az OpenStreetMap szerint viszont ma is élő pálya. Lehet, hogy a mai vonalat látod a régi helyett.' : 'Megtalált nyomvonal')
                : regi ? (u ? `Régi útvonal ${u.datum.slice(0, 4)}-ig, pályának nincs nyoma. Azóta a fehér, mai pálya látszik.` : jo ? 'Megszűnt vonal: egy részének megvan a helye, a sárga részén már nincs nyoma a pályának' : 'Megszűnt vonal, a pályának már nincs nyoma. Itt becsült ív látszik.') : d[0].gyanus ? `Gyanús, nem fogadtam el: ${OK[nyers[0]] || 'ellenőrizendő'}` : jo ? 'Csak részben találtam meg, a pöttyös rész hiányzik' : 'Itt nem találtam pályát, pedig nálunk ma is nyitott. Lehet, hogy hiányzik a bezárás dátuma.';
            const szoveg = `<b>${escapeHtml(m.line.name)}</b><br>${escapeHtml(m.s1.name)} – ${escapeHtml(m.s2.name)}<br>${ok}`;
            d.forEach(x => {
                const v = L.polyline(x.pontok, x.fajta ? { renderer: rajz, color: '#fff', weight: 2.2, opacity: .95 } : x.regi ? { renderer: rajz, color: '#ffd23f', weight: 3, opacity: 1, dashArray: '1 7', lineCap: 'round' } : { renderer: rajz, color: '#ff4757', weight: 3.5, opacity: 1, dashArray: '1 7', lineCap: 'round' });
                v.bindTooltip(szoveg, { sticky: true, className: 'ny-sugo' });
                if (x.fajta || x.regi) ellReteg.addLayer(v); else hianyok.push(v);
            });
        });
        utana.forEach(u => mai(u).forEach(x => ellReteg.addLayer(L.polyline(x.pontok, { renderer: rajz, color: '#fff', weight: 2.2, opacity: .95 })
            .bindTooltip(`<b>${escapeHtml(u.nev)}</b><br>Megtalált nyomvonal${u.datum ? `, ${u.datum.slice(0, 4)} óta ez látszik` : '. A közbülső állomás ezen a vonalon csak papíron szerepel.'}`, { sticky: true, className: 'ny-sugo' }))));
        hianyok.forEach(v => ellReteg.addLayer(v));      // a piros a fehér fölé kerül
        stationsMap.forEach(s => {
            if (!hasValidCoords(s.coords)) return;
            const g = s.igazitas;
            if (g) {
                szam[3]++;
                if (g[2] > 60) ellPontok.addLayer(L.polyline([s.eredetiHely, s.coords], { renderer: rajz, color: '#3ddc97', weight: 1.5, opacity: .7, interactive: false }));
            }
            ellPontok.addLayer(L.circleMarker(s.coords, { renderer: rajz, radius: g ? 5 : 3.5, color: '#0b0d0f', weight: 1, fillColor: g ? '#3ddc97' : '#98a1a8', fillOpacity: 1 })
                .bindTooltip(escapeHtml(s.name) + (g ? `<br>${g[3] ? 'Forrás alapján' : 'Becsült helyről'} a sínre igazítva, ${g[2].toLocaleString('hu-HU')} méterrel` : ''), { className: 'ny-sugo' }));
        });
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

    /* ---------- Kapcsolók a szűrők között (asztali fiók, telefonos Szűrők lap) és az ellenőrző jelmagyarázata a térképen ---------- */
    const OSM = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap közreműködők</a>';
    const FORRAS = `Nyomvonal: © ${OSM} (ODbL)`;
    const M_RAJZ = 'Valódi: a vonalak a sínek valódi helyén futnak, az OpenStreetMap alapján. Ahol a pályának nincs nyoma, ott becsült ív látszik, pöttyözve. Légvonal: az állomásokat egyenes köti össze. A km-ek mindkét rajznál a légvonalból számolnak.';
    const M_ELL = 'Megmutatja, melyik szakasznak van meg a valódi pályája, és hol hiányzik. Minden vonal látszik, évtől függetlenül.';
    const radiok = '<label><input type="radio" name="f-nyv" value="valodi"><span>Valódi</span></label><label><input type="radio" name="f-nyv" value="legvonal"><span>Légvonal</span></label>';
    const kapcsolo = '<input type="checkbox" id="f-nye" role="switch" aria-label="Nyomvonal-ellenőrző">';
    const tabla = document.querySelector('#f-ft .szt');
    if (tabla) {
        const sugo = (t) => `<button type="button" class="fj" data-s="${t}" aria-label="Magyarázat"><i>i</i></button>`;
        tabla.insertAdjacentHTML('beforeend', `<div class="szk"><span>Vonalak rajza${sugo(M_RAJZ)}</span><div role="radiogroup" aria-label="Vonalak rajza">${radiok}</div></div>
            <div class="szr"><span>Nyomvonal-ellenőrző${sugo(M_ELL)}</span><span>${kapcsolo}</span><span></span></div>`);
    } else {
        document.getElementById('politicalPanel').insertAdjacentHTML('beforebegin', `<div class="map-filter-group"><div class="map-filter-title">Vonalak rajza</div><p class="map-filter-desc">${M_RAJZ}</p>
            ${radiok.replace(/<label>/g, '<label class="map-filter-option">')}</div>
            <div class="map-filter-group"><div class="map-filter-title">Nyomvonal-ellenőrző</div><p class="map-filter-desc">${M_ELL}</p>
            <label class="map-filter-option">${kapcsolo.replace(' role="switch"', '')}<span>Megjelenítés</span></label></div>`);
    }
    const elsoJel = document.querySelector('#legendPanelBody .legend-section');
    if (elsoJel) elsoJel.insertAdjacentHTML('beforeend', '<div class="legend-item"><span class="ny-jel"></span><span>Becsült ív, nincs pályaadat</span></div>');
    const kartya = document.createElement('section');
    kartya.id = 'f-nyk'; kartya.hidden = true; kartya.setAttribute('aria-label', 'Nyomvonal-ellenőrző');
    (document.getElementById('f-mp') || document.body).appendChild(kartya);
    const valaszto = [...document.querySelectorAll('input[name=f-nyv]')], ellGomb = document.getElementById('f-nye');
    let forrasKint = false;
    const felirat = () => {
        valaszto.forEach(v => { v.checked = (v.value === 'valodi') === be; });
        ellGomb.checked = ell; kartya.hidden = !ell;
        if (forrasKint !== be) map.attributionControl[(forrasKint = be) ? 'addAttribution' : 'removeAttribution'](FORRAS);
        if (!ell) return;
        const sor = (o, t, n) => `<p class="${o}"><i></i><span>${t}</span><b>${n.toLocaleString('hu-HU')}</b></p>`;
        kartya.innerHTML = `<header><h3>Nyomvonal-ellenőrző</h3><button type="button" aria-label="Kilépés az ellenőrzőből">×</button></header>
            ${sor('jo', 'Megtalált pálya', szam[0])}${sor('rossz', 'Nem találtam jót', szam[1])}${sor('regi', 'Megszűnt, nincs nyoma', szam[2])}${sor('igaz', 'Sínre igazított állomás', szam[3])}<small>Az állomások közelről látszanak.</small>`;
    };
    let menet = 0;
    async function rajz(valodi) {
        const en = ++menet;
        if (valodi) await betolt();
        if (en !== menet || be === valodi) return;
        be = valodi;
        if (!be) ellenorzo(false);
        if (!mapLayersBuilt) return;                 // most épül a térkép: az építés vége teszi rendbe
        allomasHelyek(); utana.forEach(u => { u.all = most >= u.ho; }); mindet(); updateMap(false);
    }
    const hiba = (h) => { console.warn('A nyomvonal nem töltődött be, marad a légvonalas rajz.', h); felirat(); };
    const jegyez = (v) => { try { localStorage.setItem('vtt-nyomvonal', v); } catch (_) { /* nem baj */ } };
    valaszto.forEach(v => v.addEventListener('change', () => { jegyez(v.value); rajz(v.value === 'valodi').then(felirat, hiba); }));
    const D3 = () => window.VTT_3D && VTT_3D.be();
    const ellAllit = async (uj) => {
        try {
            if (uj) { await rajz(true); if (D3()) VTT_3D.valt(); }
            if (!mapLayersBuilt) uj = false;
            ellenorzo(uj); felirat();
            if (uj && !tabla) { const o = document.getElementById('sidebarLeft'); if (o.classList.contains('open')) document.getElementById('sidebarLeftToggle').click(); }   // telefonon a lap eltakarná a térképet
        } catch (h) { hiba(h); }
    };
    ellGomb.addEventListener('change', () => ellAllit(ellGomb.checked));
    kartya.addEventListener('click', (e) => { if (e.target.closest('button')) ellAllit(false); });
    const g3 = document.getElementById('f-3g');
    if (g3) g3.addEventListener('click', () => { if (ell) ellAllit(false); }, true);
    let kezdet = 'valodi';
    try { kezdet = localStorage.getItem('vtt-nyomvonal') || kezdet; } catch (_) { /* az alap jön */ }
    if (kezdet === 'legvonal') felirat(); else rajz(true).then(felirat, hiba);

    const st = document.createElement('style');
    st.textContent = `#f-nyk { position: absolute; right: 16px; bottom: 84px; z-index: 3; width: 268px; box-sizing: border-box; padding: 8px 14px 12px; border-radius: 12px; background: #14191c; color: #e8ecee; font-size: 13px; line-height: 1.4; }
        #f-nyk[hidden] { display: none; } #f-nyk header { display: flex; align-items: center; justify-content: space-between; } #f-nyk h3 { margin: 0; font-size: 14px; font-weight: 700; }
        #f-nyk button { width: 44px; height: 44px; margin-right: -12px; border: 0; background: none; color: #fff; font-size: 24px; cursor: pointer; }
        #f-nyk p { display: flex; align-items: center; margin: 4px 0; } #f-nyk p b { margin-left: auto; font-variant-numeric: tabular-nums; } #f-nyk small { display: block; margin-top: 6px; color: #98a1a8; font-size: 12px; }
        #f-nyk p i { width: 26px; margin-right: 10px; border-top: 3px solid #fff; } #f-nyk .rossz i { border-top: 4px dotted #ff4757; } #f-nyk .regi i { border-top: 4px dotted #ffd23f; } #f-nyk .igaz i { width: 10px; height: 10px; margin: 0 18px 0 8px; border: 0; border-radius: 50%; background: #3ddc97; }
        .ny-jel { display: inline-block; width: 28px; border-top: 2px dotted #fff; }
        .ny-ell :is(.leaflet-overlay-pane, .leaflet-marker-pane, .leaflet-shadow-pane, .leaflet-potlas-pane, .leaflet-feny-pane, .leaflet-evszak-pane, #f-leg, #f-eb, #vtt-ur) { display: none !important; }
        .leaflet-tooltip.ny-sugo { max-width: 260px; white-space: normal; width: max-content; padding: 8px 12px; border: 0; border-radius: 8px; background: #fff; color: #14191c; font-size: 13px; line-height: 1.4; }
        body > #f-nyk { position: fixed; left: 8px; right: auto; bottom: auto; top: 146px; z-index: 900; }`;
    document.head.appendChild(st);
})();
