/* VTT – 3D nézet kiemelt domborzattal (csak az asztali felületen, a „3D” gombra töltődik be).
   A meglévő (Leaflet) térkép marad a mérvadó: az számolja a vonalak színét, az állomásokat és a feliratokat,
   a 3D jelenet ezt rajzolja a domborzatra, a rámutatást és a kattintást pedig visszaadja neki.
   Domborzat: Terrain Tiles (AWS nyílt adat), vizek: Natural Earth (adatok/vizek.json), rajzoló: MapLibre GL. */
(function () {
    'use strict';
    if (!window.VTT_ASZTALI) return;
    const KONYVTAR = 'https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl';
    const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
    const DONTES = 58;                       // a kamera dőlésszöge fokban
    const SOTET = '#0b0f0d';
    /* Magassági színek évszakonként (méter: 80, 160, 300, 550, 900, 1800), a SULY szerint keverve */
    const MAGASSAG = [80, 160, 300, 550, 900, 1800];
    const SZINEK = [
        ['#2b4529', '#436537', '#6d8d49', '#98ab61', '#b9bd84', '#d8dabb'],     // tavasz
        ['#1b3827', '#2c5435', '#4d7a43', '#7c9653', '#a7a86c', '#cbc8a2'],     // nyár
        ['#352b20', '#4f3d29', '#755636', '#967249', '#b3946a', '#d3c3a4'],     // ősz
        ['#37414a', '#54616b', '#7f8d97', '#abb7bf', '#d2dade', '#f4f7f8']      // tél
    ];
    const ALAPSZIN = ['#1d2522', '#28332e', '#3a4841', '#56655c', '#7d8a80', '#b3bcb4'];
    const kod = (s) => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
    const NYUGODT = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let gl = null, be = false, kesz = false, doboz = null, evszakAdo = () => null, valtozott = () => {}, orszagAdo = null, orszagos = false;
    let sajatMozgas = false, allapot = [], fenyVonal = null, alatta = null, szinKulcs = '', kerRaf = 0;
    const jelek = new Map();                 // Leaflet-jel -> { m: 3D jel, kulcs }

    const betolt = () => (window.maplibregl ? Promise.resolve() : new Promise((jo, rossz) => {
        const css = document.createElement('link'), js = document.createElement('script');
        css.rel = 'stylesheet'; css.href = KONYVTAR + '.css'; document.head.appendChild(css);
        js.src = KONYVTAR + '.js'; js.onload = jo; js.onerror = () => { js.remove(); css.remove(); rossz(new Error('a 3D könyvtár nem töltődött be')); };
        document.head.appendChild(js);
    }));
    const json = (u) => fetch(u, { cache: 'no-cache' }).then(r => r.json());

    /* A magyar domborzat alacsony: távolról erősen, közelről egyre kevésbé nagyítjuk fel a magasságot */
    const tulzas = (z) => Math.max(1.6, Math.min(20, 20 * Math.pow(0.63, z - 6.4)));
    const tulzasBe = () => { if (gl.terrain) gl.terrain.exaggeration = tulzas(gl.getZoom()); };

    function relief(sulyok) {
        const s = sulyok ? sulyok.reduce((a, b) => a + b, 0) : 0;
        return ['interpolate', ['linear'], ['elevation'], ...MAGASSAG.flatMap((m, i) => {
            const c = [0, 1, 2].map(k => (s > .01 ? SZINEK.reduce((a, sor, e) => a + kod(sor[i])[k] * sulyok[e], 0) / s : kod(ALAPSZIN[i])[k]));
            return [m, `rgb(${c.map(Math.round)})`];
        })];
    }
    function evszak() {
        const s = evszakAdo(), k = s ? s.join() : '';
        if (k === szinKulcs || !kesz) return;
        szinKulcs = k;
        gl.setPaintProperty('relief', 'color-relief-color', relief(s));
    }

    const st = (n, alap) => ['coalesce', ['feature-state', n], alap];
    const vonalAdat = () => ({ type: 'FeatureCollection', features: segmentLayers.map((l, i) => ({ type: 'Feature', id: i, properties: {}, geometry: { type: 'LineString', coordinates: l.meta.coords.map(c => [c[1], c[0]]) } })) });
    function stilus(vizek, hatar) {
        const vonalak = vonalAdat();
        const gyuru = hatar.gyuru.concat([hatar.gyuru[0]]);
        const vonal = (id, szin, vastag, atl, paint) => ({ id, type: 'line', source: 'vonalak', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': szin, 'line-width': vastag, 'line-opacity': atl, ...paint } });
        const dem = { type: 'raster-dem', tiles: [DEM], encoding: 'terrarium', tileSize: 256, maxzoom: 12, bounds: [9, 42, 30, 52] };
        return {
            version: 8,
            sources: {
                dem: { ...dem, attribution: 'Domborzat: Terrain Tiles (SRTM, GMTED, EU-DEM) · Vizek és határ: Natural Earth · © OpenStreetMap közreműködők' }, dem2: dem,
                vizek: { type: 'geojson', data: vizek }, vonalak: { type: 'geojson', data: vonalak, tolerance: 0 },
                hatar: { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: gyuru } } },
                kulfold: { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-10, 35], [50, 35], [50, 60], [-10, 60], [-10, 35]], gyuru] } } }
            },
            layers: [
                { id: 'alap', type: 'background', paint: { 'background-color': '#1a211e' } },
                { id: 'relief', type: 'color-relief', source: 'dem2', paint: { 'color-relief-color': relief(evszakAdo()) } },
                { id: 'arnyek', type: 'hillshade', source: 'dem2', paint: { 'hillshade-exaggeration': .75, 'hillshade-shadow-color': '#050807', 'hillshade-highlight-color': 'rgba(255,255,240,.38)', 'hillshade-accent-color': '#0c1210', 'hillshade-illumination-direction': 315 } },
                { id: 'to', type: 'fill', source: 'vizek', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#3a6d8c' } },
                { id: 'folyo', type: 'line', source: 'vizek', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#3a6d8c', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, ['case', ['<=', ['get', 'r'], 2], 1.8, 1], 11, ['case', ['<=', ['get', 'r'], 2], 6, 3]] } },
                { id: 'kulfold', type: 'fill', source: 'kulfold', paint: { 'fill-color': '#080b0a', 'fill-opacity': .5 } },
                { id: 'hatar', type: 'line', source: 'hatar', paint: { 'line-color': '#fff', 'line-width': 1.4, 'line-opacity': .5 } },
                vonal('feny', '#fff', ['+', st('v', 0), 7], ['*', .55, st('h', 0)]),
                vonal('szegely', SOTET, ['+', st('v', 0), 2.4], ['*', .7, st('o', 0)]),
                vonal('vonal', ['to-color', st('c', '#000')], st('v', 0), ['*', st('o', 0), st('t', 1)]),
                { ...vonal('minta', ['to-color', st('dc', '#000')], st('dv', 0), st('d', 0), { 'line-dasharray': [2.2, 2.2] }), layout: { 'line-cap': 'butt', 'line-join': 'round' } }
            ],
            terrain: { source: 'dem', exaggeration: tulzas(7) },
            sky: { 'sky-color': '#0b0f12', 'horizon-color': '#27323a', 'fog-color': '#141a1d', 'fog-ground-blend': .75, 'horizon-fog-blend': .7, 'sky-horizon-blend': .8, 'atmosphere-blend': 0 }
        };
    }

    /* A vonalak mostani színe, vastagsága és mintája a 2D rajzból */
    function vonalAllapot() {
        for (let i = 0; i < segmentLayers.length; i++) {
            const l = segmentLayers[i], b = l.baseStyle, lat = l.visible && b;
            const k = lat ? `${b.color}|${b.weight.toFixed(2)}|${b.opacity.toFixed(2)}|${l.elecFlag ? 1 : 0}|${l.baseLine.options.dashArray || ''}|${l.baseLine.options.masodik || ''}` : '';
            if (allapot[i] === k) continue;
            allapot[i] = k;
            if (!lat) { gl.setFeatureState({ source: 'vonalak', id: i }, { o: 0, d: 0 }); continue; }
            const v = b.weight * 1.15, s = { c: b.color, v, o: b.opacity, t: 1, d: 0, dc: '#111', dv: v * .5 }, o = l.baseLine.options;
            if (o.masodik) Object.assign(s, { d: b.opacity, dc: o.masodik, dv: v });
            else if (o.dashArray) Object.assign(s, { t: 0, d: b.opacity, dc: b.color, dv: v });
            else if (l.elecFlag) s.d = b.opacity;
            gl.setFeatureState({ source: 'vonalak', id: i }, s);
        }
    }
    function feny(line) {
        if (line === fenyVonal) return;
        segmentLayers.forEach((l, i) => { if (l.meta.line === fenyVonal || l.meta.line === line) gl.setFeatureState({ source: 'vonalak', id: i }, { h: l.meta.line === line && l.visible ? 1 : 0 }); });
        fenyVonal = line;
    }

    /* Minden jel (állomás, felirat, baleset, gyűrű) a 2D térképről másolódik át, így ugyanúgy néz ki */
    function jelekSzinkron() {
        const kell = new Set();
        map.eachLayer(l => {
            if (!(l instanceof L.Marker) || !l._icon) return;
            kell.add(l);
            const ll = l.getLatLng(), kulcs = l._icon.className + l._icon.innerHTML + l._icon.style.width;
            let j = jelek.get(l);
            if (j && j.kulcs === kulcs) { const p = j.m.getLngLat(); if (p.lng !== ll.lng || p.lat !== ll.lat) j.m.setLngLat([ll.lng, ll.lat]); return; }
            if (j) j.m.remove();
            const e = document.createElement('div'), belso = l._icon.cloneNode(true);
            belso.style.transform = ''; belso.style.left = belso.style.top = '0'; belso.style.opacity = '';
            e.className = 'vtt-3j'; e.appendChild(belso);
            if (l.options.interactive !== false) {
                const kuld = (n) => (o) => { o.stopPropagation(); l.fire(n, { latlng: ll, originalEvent: o }); };
                belso.addEventListener('mouseenter', kuld('mouseover')); belso.addEventListener('mouseleave', kuld('mouseout')); belso.addEventListener('click', kuld('click'));
            } else e.style.pointerEvents = 'none';
            j = { kulcs, m: new maplibregl.Marker({ element: e, anchor: 'top-left', opacityWhenCovered: '0.15' }).setLngLat([ll.lng, ll.lat]).addTo(gl) };
            e.style.zIndex = l.options.zIndexOffset > 0 ? 3 : l.options.interactive === false ? 1 : 2;
            jelek.set(l, j);
        });
        jelek.forEach((j, l) => { if (!kell.has(l)) { j.m.remove(); jelek.delete(l); } });
    }
    const frissit = () => { if (be && kesz && !kerRaf) kerRaf = requestAnimationFrame(() => { kerRaf = 0; if (!be) return; vonalAllapot(); evszak(); jelekSzinkron(); gl.setLayoutProperty('kulfold', 'visibility', window.VTT_hatarVan() ? 'visible' : 'none'); gl.setLayoutProperty('hatar', 'visibility', window.VTT_hatarVan() ? 'visible' : 'none'); }); };

    /* A két térkép nézete együtt mozog (a MapLibre nagyítása eggyel kisebb szám ugyanannál a méretnél) */
    const lapos = () => { const c = map.getCenter(); return { center: [c.lng, c.lat], zoom: map.getZoom() - 1 }; };
    /* az egész ország képe 3D-ben közelebbről indul, mert a döntött nézetben kisebbnek látszik */
    function ide() {
        const h = orszagAdo(), n = lapos();
        orszagos = Math.abs(map.getZoom() - h.zoom) < .05 && map.project(h.center).distanceTo(map.project(map.getCenter())) < 12;
        return orszagos ? { center: [n.center[0] - .02, n.center[1] - .1], zoom: n.zoom + .24 } : n;
    }
    function visszaszinkron() {
        const c = gl.getCenter();
        sajatMozgas = true;
        map.setView([c.lat, c.lng], Math.max(map.getMinZoom() || 0, gl.getZoom() + 1), { animate: false });
        sajatMozgas = false;
        frissit(); valtozott();
    }
    /* 3D-ben a 2D térkép ugrik, a repülést a 3D kamera végzi; a képernyőhelyet is ő adja meg */
    const EREDETI = {};
    function atveszi() {
        ['flyTo', 'flyToBounds', 'fitBounds', 'setView'].forEach(n => {
            EREDETI[n] = map[n];
            map[n] = function (a, b, c) { return n === 'flyTo' ? EREDETI.setView.call(map, a, b, { animate: false }) : n === 'flyToBounds' ? EREDETI.fitBounds.call(map, a, { ...b, animate: false }) : n === 'fitBounds' ? EREDETI.fitBounds.call(map, a, { ...b, animate: false }) : EREDETI.setView.call(map, a, b, { ...c, animate: false }); };
        });
        EREDETI.latLngToContainerPoint = map.latLngToContainerPoint;
        map.latLngToContainerPoint = (c) => { const l = L.latLng(c), p = gl.project([l.lng, l.lat]); return L.point(p.x, p.y); };
    }
    const visszaadja = () => Object.keys(EREDETI).forEach(n => { delete map[n]; delete EREDETI[n]; });
    map.on('moveend', () => {
        if (!be || sajatMozgas || !kesz) return;
        gl.flyTo({ ...ide(), bearing: 0, pitch: DONTES, duration: NYUGODT ? 0 : 1100, essential: true });
    });
    map.on('layeradd layerremove', (e) => { if (be && e.layer instanceof L.Marker) frissit(); });

    function esemenyek() {
        const talal = (p) => {
            const r = 5, f = gl.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: ['vonal'] }).filter(a => segmentLayers[a.id] && segmentLayers[a.id].visible);
            return f.length ? segmentLayers[f[0].id] : null;
        };
        const adat = (e) => ({ latlng: L.latLng(e.lngLat.lat, e.lngLat.lng), containerPoint: L.point(e.point.x, e.point.y), originalEvent: e.originalEvent });
        gl.on('mousemove', (e) => {
            if (e.originalEvent.target !== gl.getCanvas() || gl.isMoving()) return;
            const l = talal(e.point);
            if (alatta && l !== alatta) alatta.baseLine.fire('mouseout', adat(e));
            alatta = l; gl.getCanvas().style.cursor = l ? 'pointer' : '';
            feny(l ? l.meta.line : null);
            if (l) l.baseLine.fire('mousemove', adat(e));
        });
        gl.on('mouseout', () => { if (alatta) alatta.baseLine.fire('mouseout', {}); alatta = null; feny(null); });
        gl.on('click', (e) => { const l = talal(e.point); if (l) l.baseLine.fire('click', adat(e)); else map.fire('click', adat(e)); });
        gl.on('zoom', tulzasBe);
        gl.on('movestart', (e) => { if (e.originalEvent) orszagos = false; map.fire('dragstart'); });
        gl.on('moveend', () => { if (be && kesz && !gl.isMoving()) visszaszinkron(); });
    }

    async function nyit() {
        await betolt();
        if (!gl) {
            const [vizek, hatar] = await Promise.all([json('adatok/vizek.json'), json('adatok/magyarorszag_hatar.json')]);
            doboz.hidden = false;
            gl = new maplibregl.Map({ container: doboz, style: stilus(vizek, hatar), ...lapos(), pitch: 0, bearing: 0, maxPitch: 78, minZoom: 5, maxZoom: 14, attributionControl: false, fadeDuration: 0, canvasContextAttributes: { antialias: true } });
            gl.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');
            await new Promise((jo, rossz) => { gl.once('load', jo); setTimeout(() => rossz(new Error('a 3D nézet nem indult el')), 20000); });
            kesz = true; tulzasBe(); esemenyek();
        } else { doboz.hidden = false; gl.resize(); gl.jumpTo({ ...lapos(), pitch: 0, bearing: 0 }); }
        const cel = ide();
        be = true; atveszi(); frissit();
        document.getElementById('map').style.visibility = 'hidden';
        gl.easeTo({ ...cel, pitch: DONTES, bearing: 0, duration: NYUGODT ? 0 : 1600, essential: true });
    }
    function zar() {
        const orsz = orszagos;
        be = false; visszaadja(); feny(null);
        if (orsz) { const h = orszagAdo(); map.setView(h.center, h.zoom, { animate: false }); }
        const vege = () => { document.getElementById('map').style.visibility = ''; doboz.hidden = true; jelek.forEach(j => j.m.remove()); jelek.clear(); valtozott(); };
        if (NYUGODT) return vege();
        gl.once('moveend', vege); gl.easeTo({ ...lapos(), pitch: 0, bearing: 0, duration: 700, essential: true });
    }

    window.VTT_3D = {
        /* o: { doboz, evszak(): a négy évszak súlya vagy null, valtozott(): a nézet elmozdult, orszag(): az egész ország lapos nézete } */
        indit(o) { doboz = o.doboz; evszakAdo = o.evszak; valtozott = o.valtozott; orszagAdo = o.orszag; },
        valt: () => (be ? Promise.resolve(zar()) : nyit()),
        be: () => be, frissit,
        ujVonalak: () => { if (gl && kesz) gl.getSource('vonalak').setData(vonalAdat()); },
        orszagos: () => orszagos,
        nagyit: (d) => { orszagos = false; gl.easeTo({ zoom: gl.getZoom() + d, duration: NYUGODT ? 0 : 300, essential: true }); }
    };
})();
