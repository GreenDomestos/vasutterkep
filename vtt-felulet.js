/* VTT – asztali felület: egyetlen képernyő, balra a térkép, jobbra a panel (Történelem, Adatbázis, Balesetek, Statisztika), alul az idővonal.
   A fő szkript (index.html) térképére, adataira és állapotára épül: az idő mindig a #timeSlider állása, a kijelölés a
   selectedLineName / selectedStationName. Minden változás az updateMap végén jut el ide (frissit).
   Adatok: esemenyek.js (<- adatok/esemenyek.json, adatok/balesetek.json, adatok/mutatok.json). */
(function () {
    'use strict';
    if (!window.VTT_ASZTALI) return;

    /* ========== Alapok ========== */
    const $ = (id) => document.getElementById('f-' + id);
    const esc = (s) => escapeHtml(s == null ? '' : String(s)).replace(/"/g, '&quot;');
    const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const nev = (s) => String(s).replace(/\s+-\s+|(?<=[a-záéíóöőúüű])\s?-\s?(?=[A-ZÁÉÍÓÖŐÚÜŰ])/g, '–');   // vonalnév nagykötőjellel
    const HONAP = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
    const HO = ['jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'];
    const BETU = 'Montserrat, sans-serif';
    /* Az adatok színei; a színtévesztő mód (lásd szinMod) kicseréli őket */
    let ZOLD, VILAGOS, PIROS, PIROS_TOMPA, ZOLD_JOVO, PIROS_JOVO, NYITVA;
    const SZOVEG = '#c3cacf', SOTET = '#0b0d0f', ROZSA = '#ff5fb0';
    const NYUGODT = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* Az időt itt végig egy szám jelöli: Q = év * 12 + hónap (0–11) */
    const A = startYear, B = endYear, QS = A * 12;
    const most = new Date();
    const MA = most.getFullYear() * 12 + most.getMonth();
    const TURA_ELEJE = 1844 * 12;   // a vasút előtti két évvel indulunk: addig az „előzmény” kártya fut
    const KORSZAK = [[A, 'Az első vonalak'], [1867, 'Osztrák–Magyar Monarchia'], [1918, 'Két háború közt'], [1945, 'Szocializmus'], [1989, '1989 óta']];
    const MAGYARORSZAG = L.latLngBounds([45.74, 16.11], [48.59, 22.9]);

    let Q = QS, tab = 'h', keres = '', csoport = '';
    let ek = null;                 // kiválasztott esemény vagy baleset
    let kezdo = !location.hash.startsWith('#t=');   // nyitókép: amíg a látogató nem nyúl semmihez
    let evszakKi = false;

    const ev = () => Math.floor(Q / 12);
    const honapok = () => Q + 1;   // a fő szkript abszolút hónapszáma (év * 12 + 1–12)
    const kerek = (v) => (v < 100 ? Math.round(v) : Math.round(v / 100) * 100).toLocaleString('hu-HU');

    /* „1865.09.15.” -> „1865. szeptember 15.” */
    const szepDatum = (s) => String(s || '').replace(/(\d{4})\.(\d{1,2})(?:\.(\d{1,2}))?\.?/g, (m, e, h, n) => (HONAP[h - 1] ? `${e}. ${HONAP[h - 1]}${n ? ` ${Number(n)}.` : ''}` : m));

    function vaszon(c, w, h) {
        const d = window.devicePixelRatio || 1;
        c.width = Math.round(w * d); c.height = Math.round(h * d);
        c.style.width = w + 'px'; c.style.height = h + 'px';
        const x = c.getContext('2d');
        x.setTransform(d, 0, 0, d, 0, 0);
        return x;
    }

    /* ========== Váz ========== */
    const TU = '<svg class="tu" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 21.5C8 16.5 5 13 5 9.5a7 7 0 0 1 14 0c0 3.5-3 7-7 12z"/><circle cx="12" cy="9.5" r="2.4"/></svg>';
    /* szürke kép fényképezőgéppel, ahol (még) nincs fotó */
    const NINCSKEP = '<div class="nk" role="img" aria-label="Nincs kép"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5h4l1.7-2.5h6.6L17 7.5h4v12H3z"/><circle cx="12" cy="13" r="3.6"/></svg></div>';
    const LEJATSZ = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3l15 9-15 9z"/></svg>';
    const NAGYITO = '<svg class="nagyito" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';
    const gyoker = document.createElement('div');
    gyoker.id = 'f-m';
    gyoker.innerHTML = `
        <main id="f-mp"><div id="f-3d" hidden></div>
            <div id="f-dt"><div class="f-cim"><h1>Magyar Vasúttörténeti Térkép</h1><span class="nyelv" role="group" aria-label="Nyelv / Language"><button type="button" data-nyelv="hu">HU</button><button type="button" data-nyelv="en">EN</button></span></div>
                <input id="f-y" type="number" min="${A}" max="${B}" aria-label="Év, átírható" title="Kattints rá, és írd át az évet">
                <div id="f-ms" role="group" aria-label="Hónapok">${HONAP.map((h, i) => `<button type="button" tabindex="-1" data-m="${i}" aria-label="${h}" title="${h}"><i></i></button>`).join('')}</div>
                <select id="f-mo" aria-label="Hónap" title="Kattints rá, és válassz hónapot">${HONAP.map((h, i) => `<option value="${i}">${h}</option>`).join('')}</select>
                <div id="f-km" hidden>Politikai korszak nézete<button type="button">Vissza az időhöz</button></div></div>
            <div id="f-tk" role="search">${NAGYITO}<input id="f-tq" type="search" placeholder="Állomás vagy vonal keresése" aria-label="Állomás vagy vonal keresése" autocomplete="off"><div id="f-tr" hidden></div></div>
            <button type="button" id="f-eb" aria-pressed="false" title="Honnan vannak az adatok?" aria-label="Források: honnan vannak az adatok?"><span>Források</span><small>&nbsp;</small><i class="esav"></i></button>
            <section id="f-leg" aria-label="Jelmagyarázat"><button type="button" id="f-lh" aria-expanded="true" aria-controls="f-lt">Mit látsz most?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button><div id="f-lt"><div id="f-sorok"></div>
                <label id="f-szv" title="Színtévesztők számára is jól elkülönülő színek és vonalminták"><input type="checkbox" role="switch"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3.2"/></svg>Színtévesztő mód<em class="kap"></em></label>
                <button type="button" id="f-tobb" aria-expanded="false" aria-controls="f-fiok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M10.1 5.0L10.2 1.8L13.8 1.8L13.9 5.0L15.6 5.8L18.0 3.5L20.5 6.0L18.2 8.4L19.0 10.1L22.2 10.2L22.2 13.8L19.0 13.9L18.2 15.6L20.5 18.0L18.0 20.5L15.6 18.2L13.9 19.0L13.8 22.2L10.2 22.2L10.1 19.0L8.4 18.2L6.0 20.5L3.5 18.0L5.8 15.6L5.0 13.9L1.8 13.8L1.8 10.2L5.0 10.1L5.8 8.4L3.5 6.0L6.0 3.5L8.4 5.8z"/><circle cx="12" cy="12" r="3"/></svg>Szűrők és minden jel</button></div></section>
            <div id="f-zm"><button type="button" id="f-zi" aria-label="Közelítés">+</button><button type="button" id="f-zo" aria-label="Távolítás">−</button><button type="button" id="f-3g" aria-pressed="false" title="Domborzat 3D-ben">3D</button><button type="button" id="f-zr" hidden>Egész ország</button><button type="button" id="f-su" aria-label="Bemutató" title="Hogyan működik?">?</button></div>
            <section id="f-ko" aria-label="Vonalbezárások kormányonként" hidden></section>
            <section id="f-er" aria-label="Honnan vannak az adatok" hidden></section>
            <aside id="f-fiok" aria-label="Szűrők és minden jel" hidden><header><h2>Szűrők és minden jel</h2><button type="button" id="f-fx" aria-label="Bezárás">×</button></header><div id="f-ft"></div></aside>
            <div id="f-3s" role="status" hidden></div>
            <div id="f-hov" role="status" hidden></div>
        </main>
        <div id="f-fk" role="tooltip" hidden></div>
        <section id="f-side" aria-label="Részletek">
            <div id="f-tabs" role="tablist"><button type="button" role="tab" data-t="h">Történelem</button><button type="button" role="tab" data-t="l">${NAGYITO}Adatbázis</button><button type="button" role="tab" data-t="d">Balesetek</button><button type="button" role="tab" data-t="s">Statisztika</button></div>
            <div id="f-pn" role="tabpanel"></div>
        </section>
        <section id="f-tl" aria-label="Idővonal">
            <div id="f-vz" role="group" aria-label="Lejátszás">
                <div id="f-pr"><button id="f-pl" type="button"></button><button id="f-el" type="button" title="Újrakezdés az elejéről"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/></svg><span>Előről</span></button></div>
                <button id="f-me" type="button" role="switch" aria-checked="true" class="megallo">Megáll az eseményeknél<i></i></button>
                <div id="f-lp" role="group" aria-label="Léptetés"><button type="button" data-d="-12" aria-label="Egy évvel vissza">‹</button><span>Év</span><button type="button" data-d="12" aria-label="Egy évvel előre">›</button><button type="button" data-d="-1" aria-label="Egy hónappal vissza">‹</button><span>Hónap</span><button type="button" data-d="1" aria-label="Egy hónappal előre">›</button></div>
                <div id="f-tm" role="group" aria-label="Tempó"><button type="button" data-m="0" aria-label="Lassú">0,5×</button><button type="button" data-m="1" aria-label="Közepes">1×</button><button type="button" data-m="2" aria-label="Gyors">3×</button></div>
            </div>
            <div id="f-ll"><button type="button" data-sz="e" aria-expanded="false" title="Melyik események látszódjanak?"></button><button type="button" data-sz="b" aria-expanded="false" title="Melyik balesetek látszódjanak?"></button><div id="f-sz" hidden></div><span class="zold">Épült</span><span class="kek">Villamosították</span><span class="piros">Bezárták</span></div>
            <div><div id="f-lb"><canvas id="f-lc"></canvas><div id="f-tp" hidden></div></div>
                <div id="f-bx"><canvas id="f-tc" aria-hidden="true"></canvas><input id="f-r" type="range" min="${QS}" max="${B * 12 + 11}" step="1" aria-label="Idő"></div></div>
        </section>
        <div id="f-bk" hidden></div>
        <div id="f-bm" role="dialog" aria-live="polite" aria-labelledby="f-bc" hidden></div>`;
    document.body.insertBefore(gyoker, document.getElementById('loadingOverlay'));
    $('mp').prepend(document.getElementById('map'));

    /* A meglévő szűrők és a teljes jelmagyarázat a fiókba költöznek, a működésük nem változik */
    ['leftPanelFilters', 'leftPanelLegend'].forEach(id => $('ft').appendChild(document.getElementById(id)));
    document.getElementById('leftPanelLegend').classList.add('open');
    /* A hosszú magyarázatok egy „i” jel mögé kerülnek (a buborékot a forrasBuborek rajzolja) */
    const sugo = (t) => `<button type="button" class="fj" data-s="${esc(t)}" aria-label="Magyarázat"><i>i</i></button>`;
    const rovid = (elem, szoveg) => {                       // „Épülő szakasz (narancssárga, villog)” → „Épülő szakasz” + i
        const m = /^(.*?)\s*\((.*)\)$/.exec(szoveg);
        elem.innerHTML = m ? esc(m[1]) + sugo(m[2][0].toUpperCase() + m[2].slice(1) + '.') : esc(szoveg);
    };
    (function szuroTakaritas() {
        const D = (id) => document.getElementById(id), be = (id, cim, ki) => `<span data-be="${id}"${ki ? ' class="rk"' : ''} title="${cim}"></span>`;
        const leirasa = (id) => { const g = D(id).closest('.map-filter-group').querySelector('.map-filter-desc'); return g ? g.textContent.trim() : ''; };
        const SOR = [['Megszűnt vonalak', 'filterDiscontinuedShow', 'filterDiscontinuedHighlight'], ['Állomások', 'filterStationsShow'], ['Sosem létezett megállók', 'filterNeverExistedShow', 'filterNeverExistedHighlight'],
            ['Dátum nélküli vonalak', 'filterUnknownDateShow'], ['Bizonytalan forrású adatok', '', 'filterUncertainHighlight'], ['Határon túli vonalak', 'f-tul']];
        const magyarazat = { 'f-tul': 'A mai országhatáron kívüli vonalak: 1920 júniusáig, a trianoni békéig színesek, utána szürkék. Az 1938 és 1945 közötti határváltozásokat a térkép még nem követi. A km-ek és az ábrák mindig csak a mai ország területét számolják.' };
        const tul = document.createElement('input');
        tul.type = 'checkbox'; tul.id = 'f-tul'; tul.checked = true; $('ft').appendChild(tul);
        const tabla = document.createElement('div');
        tabla.className = 'szt';
        tabla.innerHTML = '<div class="szf"><span></span><span>Látszik</span><span>Kiemelve</span></div>' + SOR.map(([nev, mutat, kiemel]) =>
            `<div class="szr"><span>${nev}${sugo(magyarazat[mutat] || leirasa(mutat || kiemel))}</span>${mutat ? be(mutat, 'Látszik a térképen') : '<span></span>'}${kiemel ? be(kiemel, 'Kiemelés rózsaszínnel', true) : '<span></span>'}</div>`).join('')
            + '<div class="szk"><span>Kisvasutak</span><div role="radiogroup" aria-label="Kisvasutak"></div></div>';
        tabla.querySelectorAll('[data-be]').forEach(h => { const i = D(h.dataset.be); i.setAttribute('role', 'switch'); i.setAttribute('aria-label', `${h.parentNode.firstElementChild.firstChild.textContent}: ${h.title}`); h.appendChild(i); });
        const KIS = { all: 'Mind', hide: 'Nélkülük', only: 'Csak ezek' };
        document.querySelectorAll('input[name=filterNarrow]').forEach(i => { const l = document.createElement('label'); l.append(i, KIS[i.value]); tabla.querySelector('.szk div').appendChild(l); });
        const fiokresz = (cim, tartalom) => { const d = document.createElement('details'); d.innerHTML = `<summary>${cim}</summary>`; d.appendChild(tartalom); return d; };
        const korszak = D('politicalPanelBody'), jelek = D('legendPanelBody');
        jelek.querySelectorAll('.legend-item > span:last-child').forEach(s => { const i = s.querySelector('.legend-info'), m = i ? `${s.firstChild.textContent.trim()} (${i.dataset.tip.replace(/\.$/, '')})` : s.textContent.trim(); s.dataset.alap = /^Keskeny/.test(m) ? 'Kisvasút (vékony vonal, a nyomtáv becsült)' : m; rovid(s, s.dataset.alap); });
        [['Kérdőjel', 'Nagy nagyításnál látszik: becsült vagy ismeretlen helyű állomás.'], ['Kisebb jel', 'Kisvasúti állomás.'], ['Határ jel', 'A vonal itt átlépi a mai országhatárt.']].forEach(([k, t]) => {
            const s = [...jelek.querySelectorAll('.legend-item > span:last-child')].find(x => x.textContent.startsWith(k)); if (s) s.innerHTML = k + sugo(t);
        });
        const gomb = document.createElement('button');
        gomb.type = 'button'; gomb.id = 'f-kb'; gomb.innerHTML = '<i class="ke"><u></u><u></u></i><span>MSZP és Fidesz: vonalbezárások<small>Összevetés a térképen</small></span>';
        D('leftPanelFilters').replaceChildren(gomb, tabla, fiokresz('Történelmi korszakok', korszak), fiokresz('Minden jel a térképen', jelek));
        D('leftPanelLegend').remove();
    })();
    $('ft').appendChild(document.getElementById('refreshDataBtn'));
    document.getElementById('refreshDataBtn').textContent = '↻ Adatok frissítése';
    /* A rejtett régi listákat és grafikonokat nem számoljuk tovább */
    window.updateSidebar = () => {};
    window.updateChartsForCurrentYear = () => {};

    /* ========== Térkép ========== */
    map.options.zoomSnap = 0.1;
    map.options.renderer = L.canvas({ tolerance: 6 });   // a vékony vonalakat sem kell pontosan eltalálni
    map.attributionControl.setPrefix(false);
    map.invalidateSize({ animate: false });
    const KERET = { paddingTopLeft: [230, 30], paddingBottomRight: [10, 20] };
    /* az „egész ország” 1920 júniusáig a történelmi, utána a mai Magyarország; a 3D nézet mindig a mait mutatja */
    const KARPAT = L.latLngBounds([44.7, 15.6], [49.5, 26.2]), TRIANON = 1920 * 12 + 6;      // a békeszerződés aláírása: 1920. június 4.
    const orszagTer = () => { const h = !window.VTT_3D.be() && window.VTT_hatarTer && window.VTT_hatarTer(Q); return h ? L.latLngBounds(h) : (Q + 1 < TRIANON && !window.VTT_3D.be() ? KARPAT : MAGYARORSZAG); };   // az akkori országhatárhoz igazodik
    let orszagraMegy = false;                               // éppen az egész ország felé tart a kamera
    const orszag = (anim, ter) => { map[anim === 'repul' && !NYUGODT ? 'flyToBounds' : 'fitBounds'](ter || orszagTer(), { animate: anim !== false && !NYUGODT, duration: .9, ...KERET }); orszagraMegy = true; };   // balra a jelmagyarázatnak marad hely
    const eztMutatja = (ter) => { const h = map._getBoundsCenterZoom(ter, KERET); return Math.abs(map.getZoom() - h.zoom) < .05 && map.project(h.center).distanceTo(map.project(map.getCenter())) < 12; };
    map.fitBounds(MAGYARORSZAG, { animate: false, ...KERET });
    map.on('moveend', () => { orszagraMegy = false; });
    const alapZoom = () => map.getBoundsZoom(orszagTer(), false, L.point(240, 50));
    new ResizeObserver(() => map.invalidateSize({ animate: false })).observe($('mp'));
    const repul = (c, z) => (NYUGODT ? map.setView(c, z, { animate: false }) : map.flyTo(c, z, { duration: 0.7 }));
    const kozelben = () => map.getZoom() > alapZoom() + 0.3;

    /* Egy vonaldarab több rétegben: sötét szegély, alapszín, világos mag (villamosított) */
    const alapRajz = L.Canvas.prototype._fillStroke;
    L.Canvas.include({
        _fillStroke(ctx, layer) {
            const o = layer.options;
            if (o.szegely == null) return alapRajz.call(this, ctx, layer);
            const huz = (szin, vastag, atl, dash) => {
                ctx.setLineDash(dash || []); ctx.globalAlpha = atl; ctx.lineWidth = vastag; ctx.strokeStyle = szin; ctx.stroke();
            };
            ctx.lineJoin = 'round'; ctx.lineCap = o._dashArray ? 'butt' : 'round';
            huz(o.color, o.weight, o.opacity, o._dashArray);
            if (o.mag) huz(VILAGOS, o.mag, o.opacity);
            if (o.masodik) { ctx.lineCap = 'butt'; huz(o.masodik, o.weight, o.opacity, [9, 9]); }
            /* a szegély minden eddigi vonal alá kerül, így a szakaszok találkozásánál nem vág bele a szomszédba */
            ctx.globalCompositeOperation = 'destination-over';
            if (o.szegely) huz(SOTET, o.weight + o.szegely, o.opacity * 0.6);
            ctx.globalCompositeOperation = 'source-over';
        },
        /* A több ezer szakasz nem egyenként rajzolódik: az egyforma megjelenésűek egyetlen útvonalként, így egy képkocka néhány rajzolásból áll.
           Alul a sötét szegélyek, fölöttük a vonalak (a halványabbak előbb), a végén a nem szegélyes rajzok (pl. a villamosítás szaggatása). */
        _draw() {
            const ter = this._redrawBounds, ctx = this._ctx, csoport = new Map(), szegely = new Map(), elo = [], uto = [];
            for (let s = this._drawFirst; s; s = s.next) {
                const l = s.layer, o = l.options;
                if (ter && !(l._pxBounds && l._pxBounds.intersects(ter))) continue;
                if (o.szegely == null) { (csoport.size ? uto : elo).push(l); continue; }
                const k = `${o.color}|${o.weight}|${o.opacity}|${o._dashArray || ''}|${o.mag || ''}|${o.masodik || ''}`;
                let cs = csoport.get(k); if (!cs) csoport.set(k, cs = { o, l: [] });
                cs.l.push(l);
                if (!o.szegely) continue;
                const sk = `${o.weight + o.szegely}|${o.opacity}`; let sz = szegely.get(sk); if (!sz) szegely.set(sk, sz = { v: o.weight + o.szegely, a: o.opacity * 0.6, l: [] });
                sz.l.push(l);
            }
            const ut = (lista) => { ctx.beginPath(); for (const l of lista) for (const r of l._parts) for (let j = 0; j < r.length; j++) ctx[j ? 'lineTo' : 'moveTo'](r[j].x, r[j].y); };
            const huz = (szin, vastag, atl, dash) => { ctx.setLineDash(dash || []); ctx.globalAlpha = atl; ctx.lineWidth = vastag; ctx.strokeStyle = szin; ctx.stroke(); };
            ctx.save();
            if (ter) { const m = ter.getSize(); ctx.beginPath(); ctx.rect(ter.min.x, ter.min.y, m.x, m.y); ctx.clip(); }
            this._drawing = true;
            elo.forEach(l => l._updatePath());
            ctx.lineJoin = 'round'; ctx.lineCap = 'round';
            [...szegely.values()].sort((a, b) => a.a - b.a).forEach(s => { ut(s.l); huz(SOTET, s.v, s.a); });
            [...csoport.values()].sort((a, b) => a.o.opacity - b.o.opacity).forEach(({ o, l }) => {
                ut(l); ctx.lineCap = o._dashArray ? 'butt' : 'round';
                huz(o.color, o.weight, o.opacity, o._dashArray);
                if (o.mag) huz(VILAGOS, o.mag, o.opacity);
                if (o.masodik) { ctx.lineCap = 'butt'; huz(o.masodik, o.weight, o.opacity, [9, 9]); }
            });
            ctx.setLineDash([]);
            uto.forEach(l => l._updatePath());
            this._drawing = false;
            ctx.restore();
        }
    });
    /* Két megjelenés: az alap a megszokott térképé (a villamosított vonalon fekete szaggatás, a bezárt folyamatos piros),
       a színtévesztő módban minden állapotnak saját mintája is van, és a kék–sárga–narancs színek minden színlátással elkülönülnek. */
    const politika = (nyit, zar) => ({ 'political-open': [nyit, 3], 'political-electrified': [nyit, 3.4], 'political-closed': [zar, 3], 'political-dim': ['#6b747b', 1.2, null, 0.45] });
    /* kormány-összevetés: telt = ma is zárva, szaggatott = azóta újranyílt, kétszínű = mindkettő alatt bezárt */
    const korm = (m, f) => ({ 'korm-m': [m, 4], 'korm-mv': [m, 4, '7, 6'], 'korm-f': [f, 4], 'korm-fv': [f, 4, '7, 6'], 'korm-mf': [m, 4, null, 1, f], 'korm-h': ['#8b979e', 1.3, null, 0.5] });
    const MODOK = {
        alap: {
            szin: ['#38d982', '#5aa7ff', '#ff5461', '#8a3a43', '#3d6b54', '#74404a', '#1fae62'],
            stilus: {
                open: ['#38d982', 3], ghost: ['#38d982', 3, null, 0.5], closed: ['#ff5461', 2.6], removed: ['#ff5461', 2.6, '9, 7'], replaced: ['#b07340', 2.6],
                freight: ['#ffd60a', 3], tourist: ['#4d9dff', 3], building: ['#ff9a1f', 3], unknown: ['#b978ff', 3], busz: ['#f4e3b8', 3.4, '2, 5'], kulfold: ['#8d969d', 1.5, null, 0.75], future: ['#98a1a8', 2, '8, 10', 0.7], ...politika('#38d982', '#ff5461'), ...korm('#ff5461', '#ffb02e')
            }
        },
        szintev: {
            szin: ['#4aa8ff', '#fff2a8', '#ff7a2e', '#a65a2c', '#38577a', '#7a4a30', '#0b6bc2'],
            stilus: {
                open: ['#4aa8ff', 2.6], ghost: ['#4aa8ff', 2.2, '2, 3', 0.6], closed: ['#ff7a2e', 2, '5, 5'], removed: ['#ff7a2e', 2, '1.5, 6'], replaced: ['#b9ada0', 2, '8, 3, 2, 3'],
                freight: ['#e79bd3', 2.8, '12, 3'], tourist: ['#19c9a3', 2.8, '3, 3'], building: ['#ffffff', 3.4], unknown: ['#b9a0ff', 2, '2, 8'], busz: ['#f4e3b8', 3.4, '2, 5'], kulfold: ['#8d969d', 1.5, null, 0.75], future: ['#98a1a8', 1.6, '8, 10', 0.7], ...politika('#4aa8ff', '#ff7a2e'), ...korm('#e79bd3', '#fff2a8')
            }
        }
    };
    /* adatok eredete: a főoldal és a szerkesztő közös besorolójának színei; színtévesztő módban az emberi ellenőrzés fehér */
    Object.entries(MODOK).forEach(([mod, { stilus }]) => Object.entries(VTT_EREDET.FAJTAK).forEach(([k, f]) => { stilus['er-' + k] = [mod === 'szintev' && k === 'ember' ? '#ffffff' : f.szin, 3.4]; }));
    let szintev = false, STILUS = MODOK.alap.stilus, kiemeltReteg = null;
    const reteg = (status, villamos) => (status === 'open' && villamos ? 'elec' : status);
    window.VTT_vonalStilus = (layer, status, villamos, kijelolt, talalat, vanKijeloles) => {
        const st = STILUS[status] || STILUS.open;
        const kisvasut = window.VTT_keskenyVonalak && window.VTT_keskenyVonalak.has(layer.meta.line.key);
        const m = Math.max(0.85, Math.min(1.5, 1 + (map.getZoom() - 8) * 0.12)) * (kisvasut ? 0.5 : 1);
        const vill = villamos || status === 'political-electrified', magos = vill && szintev && !talalat;
        const vastag = (magos ? 4.6 : vill ? 3.4 : st[1]) * m;
        layer.vastag = vastag;
        layer.halvany = (vanKijeloles && !kijelolt && !talalat ? 0.3 : 1) * (kiemeltReteg && kiemeltReteg !== (kulsoAkkor(layer.meta, Q) ? 'kulfold' : reteg(status, villamos)) ? 0.15 : 1);
        return {
            color: talalat ? ROZSA : st[0], weight: vastag, dashArray: st[2] || null, opacity: (st[3] || 1) * layer.halvany,
            szegely: evszakKi ? 0 : 2.4, mag: magos ? vastag * 0.6 : 0, masodik: st[4] || null
        };
    };
    /* A villamosított vonal fekete szaggatása a fő szkripté; itt csak a réteg-kapcsolót, a vastagságot és a halványítást követi */
    window.setElectrifiedDashOnMap = (layer, be) => { layer.elecFlag = be && !szintev && !rejtett.has('elec'); };
    const eredetiSzaggatas = updateElectrifiedRuns;
    window.updateElectrifiedRuns = function () {
        eredetiSzaggatas();
        elecRunLayers.forEach((poly, kulcs) => {
            const l = segmentLayers[parseInt(kulcs.replace('b', ''), 10)], v = Math.max(1, l.vastag * 0.5), o = 0.95 * l.halvany;
            if (poly.options.weight !== v || poly.options.opacity !== o) poly.setStyle({ weight: v, opacity: o });
        });
    };

    /* ========== Kormány-összevetés: melyik kormányok alatt zárt be egy szakasz, és újranyílt-e azóta ========== */
    const ho = (e, h) => e * 12 + h;
    const OLDAL = { m: { nev: 'MSZP-kormányok', ido: '1994–98 és 2002–10', kik: 'Horn, Medgyessy, Gyurcsány, Bajnai', t: [[ho(1994, 7), ho(1998, 6)], [ho(2002, 6), ho(2010, 5)]] },
        f: { nev: 'Fidesz-kormányok', ido: '1998–2002 és 2010–26', kik: 'Orbán', t: [[ho(1998, 7), ho(2002, 5)], [ho(2010, 6), ho(2026, 4)]] } };
    const oldala = (h) => Object.keys(OLDAL).find(k => OLDAL[k].t.some(([a, b]) => h >= a && h <= b)) || '';
    /* Átépítés miatti szünet, nem vonalbezárás (vonal|a szünet kezdőéve; a forrás a szakaszok.csv-ben) */
    const ATEPITES = new Set(['2|2012', '20|2024', '106|2025', '107|2025', '136|2015', '150|2022']);
    let osszevet = false, oldalSz = '', kormAdat = null;
    function kormanyok() {
        if (kormAdat) return kormAdat;
        const szak = new Map(), o = { szak, m: { km: 0, ujra: 0, ki: {} }, f: { km: 0, ujra: 0, ki: {} }, kozos: 0, epul: 0, bizonytalan: 0 }, volt = new Set();
        segmentLayers.forEach(({ meta: m }) => {
            if (!m.szakasz || !isStationInHungary(m.s1) || !isStationInHungary(m.s2)) return;
            const gyenge = /bezárás: [^[]*\[forrás: [^\]]*\]; bizonytalan forrású/.test(m.szakasz.megjegyzes || '');
            (m.szakaszBezarasok || []).forEach(c => {
                const h = getAbsoluteMonths(c.start), k = oldala(h), ujra = getAbsoluteMonths(c.reopen);
                if (h === Infinity || !k) return;
                const kihagy = ATEPITES.has(m.line.key + '|' + c.start.year) ? 'epul' : gyenge ? 'bizonytalan' : '';
                if (kihagy) { if (!volt.has(m.segId)) { volt.add(m.segId); o[kihagy] += m.dist; } return; }
                if (!szak.has(m.segId)) szak.set(m.segId, { km: m.dist });
                const s = szak.get(m.segId);
                if (!s[k] || h > s[k].h) s[k] = { h, ujra: ujra <= MA + 1 ? ujra : 0 };
            });
        });
        szak.forEach(s => {
            ['m', 'f'].forEach(k => {
                if (!s[k]) return;
                o[k].km += s.km;
                if (s[k].ujra) { o[k].ujra += s.km; const ki = oldala(s[k].ujra) || 'u'; o[k].ki[ki] = (o[k].ki[ki] || 0) + s.km; }
            });
            if (s.m && s.f) o.kozos += s.km;
        });
        return (kormAdat = o);
    }
    /* ========== Határon túl: Trianonig színesek, utána szürkék a mai határon kívüli vonalak ==========
       A km-ek és az ábrák továbbra is csak a mai ország területét számolják. */
    const rejtett = new Set();                              // a jelmagyarázatban kikapcsolt rétegek; a „kulfold” a határon túli vonalakat jelenti
    const kulsoSzakasz = (m) => { if (m.kulso === undefined) m.kulso = !(isStationInHungary(m.s1) && isStationInHungary(m.s2)); return m.kulso; };
    /* 1938–45-ben a visszakapott területek az akkori országhatáron belül vannak: ott a vonal nem szürke (az alap a mai határ) */
    const benneAkkor = (st, t) => isStationInHungary(st) || (t >= TRIANON && !!window.VTT_ben && window.VTT_ben(st.coords, t));
    const kulsoAkkor = (m, t) => kulsoSzakasz(m) && !(t >= TRIANON && benneAkkor(m.s1, t) && benneAkkor(m.s2, t));
    const tulLatszik = () => !rejtett.has('kulfold') && !osszevet && !eredetBe && !isAnyPoliticalFilterActive();
    const alapSzakaszRejt = isSegmentHiddenByBorder, alapAllomasRejt = isStationHiddenByBorder;
    window.isSegmentHiddenByBorder = (m) => (kulsoAkkor(m, Q) ? !tulLatszik() : alapSzakaszRejt(m));
    window.isStationHiddenByBorder = (st) => (benneAkkor(st, Q) ? alapAllomasRejt(st) : !tulLatszik());
    window.VTT_hatarVan = () => Q + 1 >= TRIANON;
    window.VTT_kulfoldiJel = (st, t) => t >= TRIANON && !benneAkkor(st, t);

    const eredetiRajzAllapot = getSegmentRenderStatus;
    window.getSegmentRenderStatus = function (meta, t) {
        if (eredetBe) {
            if (!meta.szakasz || !narrowFilterAllowsLine(meta.line)) return 'none';
            const e = eredetMezo === 'hely' || !eredetSzam ? '' : szakaszEredete(meta.szakasz, eredetMezo);      // a változatok betöltése előtt még nem tudjuk
            return e && !eredetKi.has(e) ? 'er-' + e.split('/')[0] : 'korm-h';
        }
        if (!osszevet) {
            const e = eredetiRajzAllapot(meta, t);
            if (t < TRIANON || e === 'none' || e === 'unknown' || !kulsoAkkor(meta, t) || isLineHighlighted(meta.line.name)) return e;
            return KOD[e] === 3 ? 'none' : 'kulfold';           // a határon túl később bezárt vonal egyszerűen eltűnik
        }
        const s = kormanyok().szak.get(meta.segId), m = s && s.m && oldalSz !== 'f', f = s && s.f && oldalSz !== 'm';
        if (!m && !f) return eredetiRajzAllapot(meta, t) === 'none' ? 'none' : 'korm-h';
        if (!narrowFilterAllowsLine(meta.line)) return 'none';
        return m && f ? 'korm-mf' : `korm-${m ? 'm' : 'f'}${s[m ? 'm' : 'f'].ujra ? 'v' : ''}`;
    };
    /* ========== Az adatok eredete: ki vagy mi mondta, és ellenőrizte-e szakember (vtt-eredet.js) ========== */
    const EREDET_MEZO = { nyitas: 'Megnyitás', villamositas: 'Villamosítás', bezarasok: 'Bezárás', hely: 'Állomás helye' };
    let eredetBe = false, eredetMezo = 'nyitas', eredetKesz = null, eredetSzam = null, eredetPontok = null;
    const eredetKi = new Set(), eredetNyitva = new Set(['ai']);
    const szakaszEredete = (s, mezo) => (s.eredet = s.eredet || {})[mezo] ?? (s.eredet[mezo] = VTT_EREDET.szakasz(s, mezo, s[mezo]));
    /* A dátumváltozatok csak akkor töltődnek le, amikor valaki kíváncsi rájuk */
    function eredetAdat() {
        eredetKesz = eredetKesz || Promise.all(['datum_valtozatok', 'valtozat_forrasok'].map(n => fetch(`adatok/${n}.csv`, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(n); return r.text(); })
            .then(t => Papa.parse(t.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true }).data)))
            .then(([v, f]) => {
                VTT_EREDET.valtozatok(v, f);
                eredetSzam = Object.fromEntries(Object.keys(EREDET_MEZO).map(m => [m, {}]));
                const ad = (m, k) => { if (k) eredetSzam[m][k] = (eredetSzam[m][k] || 0) + 1; };
                VTT_SOROK.vonalon.forEach(l => l.forEach(s => ['nyitas', 'villamositas', 'bezarasok'].forEach(m => ad(m, szakaszEredete(s, m)))));
                VTT_SOROK.allomas.forEach(a => ad('hely', VTT_EREDET.hely(a)));
            }).catch(e => { eredetKesz = null; throw e; });
        return eredetKesz;
    }
    const osszeg = (o, fo) => Object.entries(o).reduce((n, [k, v]) => n + (!fo || k.split('/')[0] === fo ? v : 0), 0);
    const szazalek = (a, b) => { const v = b ? a / b * 100 : 0; return `${(v && v < 10 ? Math.max(.1, Math.floor(v * 10) / 10) : Math.floor(v)).toLocaleString('hu-HU')}%`; };
    const erSzin = (k) => STILUS['er-' + k][0];
    const erSav = (o) => `<i class="esav">${Object.keys(VTT_EREDET.FAJTAK).map(k => [k, osszeg(o, k)]).filter(x => x[1]).map(([k, n]) => `<u style="flex:${n};background:${erSzin(k)}" title="${VTT_EREDET.FAJTAK[k].nev}: ${szazalek(n, osszeg(o))}"></u>`).join('')}</i>`;
    function eredetOssz() {
        const mind = {};
        Object.values(eredetSzam).forEach(o => Object.entries(o).forEach(([k, n]) => { mind[k] = (mind[k] || 0) + n; }));
        return { mind, n: osszeg(mind), jo: osszeg(mind, 'ember') };
    }
    function eredetAblak() {
        $('er').hidden = !eredetBe; $('leg').hidden = eredetBe || osszevet; $('eb').setAttribute('aria-pressed', eredetBe);
        if (!eredetBe) return;
        const fej = '<header><h2>Honnan vannak az adatok?</h2><button type="button" class="kx" aria-label="Az adatok eredetének bezárása">×</button></header>';
        if (!eredetSzam) { $('er').innerHTML = fej + '<p>Számolom…</p>'; return; }
        const { n, jo } = eredetOssz(), o = eredetSzam[eredetMezo], db = osszeg(o), gorget = $('er').querySelector('.elist')?.scrollTop || 0;
        const sor = (k, nev, m, al) => `<label class="${al ? 'al' : ''}"><input type="checkbox" value="${k}"${(al ? eredetKi.has(k) : alai(k).every(x => eredetKi.has(x))) ? '' : ' checked'}>${al ? '' : `<i style="background:${erSzin(k)}"></i>`}<span>${nev}</span><b>${szazalek(m, db)}</b><small>${m.toLocaleString('hu-HU')}</small></label>`;
        $('er').innerHTML = `${fej}<p class="enagy"><b>${szazalek(jo, n)}</b><span>ennyit ellenőrzött már szakember: ${jo.toLocaleString('hu-HU')} a ${n.toLocaleString('hu-HU')} adatból</span></p>
            <div class="emez" role="radiogroup" aria-label="Melyik adat">${Object.entries(EREDET_MEZO).map(([k, t]) => `<button type="button" role="radio" data-m="${k}" aria-checked="${k === eredetMezo}"><span>${t}</span>${erSav(eredetSzam[k])}</button>`).join('')}</div>
            <div class="elist">${Object.entries(VTT_EREDET.FAJTAK).map(([k, f]) => {
                const m = osszeg(o, k), al = Object.entries(f.al).filter(([a]) => o[k + '/' + a]).sort((a, b) => o[k + '/' + b[0]] - o[k + '/' + a[0]]);
                if (!m && k !== 'ember') return '';
                return `<div class="efo">${sor(k, f.nev, m)}${al.length > 1 || k === 'ai' && al.length ? `<button type="button" data-ny="${k}" aria-expanded="${eredetNyitva.has(k)}" aria-label="${f.nev}: részletek"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>` : ''}</div>${eredetNyitva.has(k) && (al.length > 1 || k === 'ai') ? al.map(([a, t]) => sor(k + '/' + a, t, o[k + '/' + a], true)).join('') : ''}`;
            }).join('')}</div>
            <p class="elab">Vedd ki a pipát, és az a fajta elhalványul a térképen.</p>`;
        $('er').querySelector('.elist').scrollTop = gorget;
    }
    const alai = (k) => { const a = Object.keys(VTT_EREDET.FAJTAK[k].al); return a.length ? a.map(x => k + '/' + x) : [k]; };
    /* Az állomások helyének eredete: minden állomás egy színes pont (saját rétegen, a szokásos jelek helyett) */
    function eredetPontjai() {
        if (eredetPontok) { eredetPontok.remove(); eredetPontok = null; }
        if (!eredetBe || !eredetSzam || eredetMezo !== 'hely') return;
        const rajz = L.canvas({ padding: .3 });
        eredetPontok = L.layerGroup([...VTT_SOROK.allomas.values()].map(a => [a, VTT_EREDET.hely(a)]).filter(([a, k]) => k !== 'nincs' && !eredetKi.has(k)).map(([a, k]) =>
            L.circleMarker([+a.szelesseg, +a.hosszusag], { renderer: rajz, radius: 4, stroke: false, fillColor: erSzin(k.split('/')[0]), fillOpacity: .95 }).bindTooltip(`<b>${esc(a.nev)}</b> állomás helye<br>${esc(VTT_EREDET.nev(k))}`, { sticky: true, className: 'station-tooltip' }))).addTo(map);
    }
    const eredetRajz = () => { eredetAblak(); eredetPontjai(); scheduleUpdateMap(true); };
    function eredetNezet(be) {
        if (be === eredetBe) return;
        if (be && osszevet) osszevetes(false);
        eredetBe = be;
        KERET.paddingTopLeft[0] = be ? 400 : 230;      // a panel szélesebb, mint a jelmagyarázat
        if (be) {
            if (isPoliticalTimeLocked()) korszakKi();
            megall(); clearMapSelection(); $('fiok').hidden = true; $('tobb').setAttribute('aria-expanded', false); ugras(MA);
            eredetAdat().then(eredetRajz, () => { if (eredetBe) $('er').querySelector('p').textContent = 'Nem sikerült betölteni. Frissítsd az oldalt, és próbáld újra.'; });
        }
        eredetRajz();
        orszag();
    }

    const tizes = (v) => (Math.round(v / 10) * 10).toLocaleString('hu-HU');
    const kormSzin = (k) => STILUS['korm-' + k][0];
    function kormanyAblak() {
        $('ko').hidden = !osszevet; $('leg').hidden = osszevet || eredetBe;
        $('kb').setAttribute('aria-pressed', osszevet);
        if (!osszevet) return;
        const o = kormanyok(), mx = Math.max(o.m.km, o.f.km) || 1, KI = { m: 'az MSZP-kormányok alatt', f: 'a Fidesz-kormányok alatt', u: 'a 2026-os kormányváltás után' };
        const oszlop = (k) => {
            const a = o[k], ki = Object.keys(a.ki);
            return `<button type="button" data-o="${k}" aria-pressed="${oldalSz === k}" title="${oldalSz === k ? 'Mutasd mindkettőt' : 'Csak ezt mutasd a térképen'}" style="--sz:${kormSzin(k)}"><span class="kn">${OLDAL[k].nev}<small>${OLDAL[k].ido}</small></span><b>${tizes(a.km)} km</b><span class="ks">bezárva</span>
                <i class="kc" style="width:${a.km / mx * 100}%"><u style="width:${(a.km - a.ujra) / a.km * 100}%"></u></i>
                <span class="kr"><b>${tizes(a.km - a.ujra)} km</b> azóta sem nyílt újra</span><span class="kr uj"><b>${tizes(a.ujra)} km</b> később újranyílt${ki.length === 1 ? `, ${KI[ki[0]]}` : ''}</span></button>`;
        };
        const sz = `A térkép adataiból számolva, a mai országhatáron belül, a személyforgalom megszűnését nézve. MSZP: ${OLDAL.m.kik}. Fidesz: ${OLDAL.f.kik}. Nincs benne az átépítés miatti szünet (${tizes(o.epul)} km, például a Budapest–Belgrád) és a bizonytalan forrású, főleg ipari vonalak bezárása (${tizes(o.bizonytalan)} km).`;
        $('ko').innerHTML = `<header><h2>Vonalbezárások kormányonként</h2>${sugo(sz)}<button type="button" class="kx" aria-label="Összevetés bezárása">×</button></header><div class="kk">${oszlop('m')}${oszlop('f')}</div>
            <p class="kj2"><span>${jel('korm-m')}${jel('korm-f')}ma is zárva</span><span>${jel('korm-mv')}${jel('korm-fv')}újranyílt</span></p>${o.kozos >= 1 ? `<p>${jel('korm-mf')}<span><b>${tizes(o.kozos)} km</b>-t mindkettő bezárt: 2009-ben, majd az újranyitás után 2023-ban ismét.</span></p>` : ''}`;
    }
    function osszevetes(be) {
        if (be === osszevet) return;
        if (be) eredetNezet(false);
        osszevet = be; oldalSz = '';
        if (be) { if (isPoliticalTimeLocked()) korszakKi(); megall(); clearMapSelection(); $('fiok').hidden = true; $('tobb').setAttribute('aria-expanded', false); orszag(); ugras(MA); }
        kormanyAblak(); scheduleUpdateMap(true);
    }

    /* ========== Jelmagyarázat: csak az látszik, ami éppen a térképen van ========== */
    const RETEG = [['open', 'Járható'], ['elec', 'Villamosított'], ['building', 'Épül'], ['freight', 'Csak teher'], ['tourist', 'Turista, múzeumi'], ['ghost', 'Talán megszűnt'], ['busz', 'Gumivasút (busz)'],
        ['replaced', 'Régi nyomvonal'], ['closed', 'Bezárt'], ['removed', 'Felszedett'], ['unknown', 'Dátum nélküli'], ['political-open', 'Megnyitva'], ['political-electrified', 'Villamosítva'], ['political-closed', 'Bezárva'], ['kulfold', 'Határon túl']];
    let kmNyers = {}, rajzSzam = 0, kmMost = {};
    const jel = (k) => {
        const s = STILUS[k === 'elec' ? 'open' : k], v = k === 'elec' || k === 'political-electrified', vonal = (szin, vastag, dash) => `<path d="M0 5h30" stroke="${szin}" stroke-width="${vastag}" stroke-dasharray="${dash || ''}" opacity="${s[3] || 1}"/>`;
        return `<svg width="30" height="10" aria-hidden="true">${v ? (szintev ? vonal(s[0], 6) + vonal(VILAGOS, 3.4) : vonal(s[0], 4) + vonal('#111', 2, '4 5')) : vonal(s[0], Math.max(2.4, s[1]), s[2]) + (s[4] ? vonal(s[4], s[1], '8 7') : '')}</svg>`;
    };
    $('sorok').innerHTML = RETEG.map(([k, t]) => `<label data-k="${k}" hidden><input type="checkbox" role="switch" checked><i class="minta">${jel(k)}</i>${t}<span></span><em class="kap"></em></label>`).join('')
        + '<label data-k="evszak"><input type="checkbox" role="switch" checked><i id="f-sw"></i>Évszakok<span id="f-sn"></span><em class="kap"></em></label>';
    /* A közös pályát (azonos két végpont) egy rajzoláson belül rétegenként csak egyszer számoljuk */
    const palyak = new Map();
    const kozosPalya = (id) => { let o = palyak.get(id); if (!o) palyak.set(id, o = {}); return o; };
    window.VTT_reteg = (layer, status, villamos) => {
        const k0 = reteg(status, villamos), k = kulsoAkkor(layer.meta, Q) ? 'kulfold' : k0, kozos = layer.meta.kozos || (layer.meta.kozos = kozosPalya(layer.meta.segId));
        if (kozos[k] !== rajzSzam) { kozos[k] = rajzSzam; kmNyers[k] = (kmNyers[k] || 0) + layer.meta.dist; }
        return !rejtett.has(k0) && !rejtett.has(k);
    };
    const eredetiLatvany = updateMapVisuals;
    window.updateMapVisuals = function (t) {
        kmNyers = {}; rajzSzam++;
        eredetiLatvany(t);
        kmMost = kmNyers;
    };
    const bezartSzuro = document.getElementById('filterDiscontinuedShow');
    function jelmagyarazat() {
        $('sorok').querySelectorAll('label').forEach(l => {
            const k = l.dataset.k;
            if (k === 'evszak') return;
            const km = kmMost[k] || 0, be = l.querySelector('input'), kikapcsolt = k === 'closed' ? !bezartSzuro.checked : rejtett.has(k);
            be.checked = !kikapcsolt;
            if (k === 'kulfold') { l.querySelector('.minta').innerHTML = jel(window.VTT_hatarVan() ? k : 'open'); $('tul').checked = !kikapcsolt; }
            l.hidden = !(km >= 1 || kikapcsolt);
            l.querySelector('span').textContent = km >= 1 ? kerek(km) + ' km' : '';
            l.title = k === 'kulfold' && !kikapcsolt ? 'A mai országhatáron kívüli vonalak. A többi sor km-ébe nem számítanak bele. Kattints az elrejtésükhöz.' : kikapcsolt ? 'Kattints, hogy újra látszódjon' : 'Kattints, hogy eltűnjön a térképről';
        });
    }
    $('sorok').addEventListener('change', (e) => {
        const k = e.target.closest('label').dataset.k, be = e.target.checked;
        if (k === 'evszak') { evszakKi = !be; evszak(); }
        else if (k === 'closed') { bezartSzuro.checked = be; bezartSzuro.dispatchEvent(new Event('change')); }   // ugyanaz, mint a fiókban lévő szűrő
        else if (k === 'kulfold') return hataronTul(be);
        else if (be) rejtett.delete(k); else rejtett.add(k);
        scheduleUpdateMap(true);
    });
    function hataronTul(be) {
        if (be) rejtett.delete('kulfold'); else rejtett.add('kulfold');
        keresoTar = null; panelKulcs = ''; marad = true; scheduleUpdateMap(true);
    }
    $('tul').addEventListener('change', (e) => hataronTul(e.target.checked));
    /* Rámutatásra az a réteg marad erős a térképen, a többi elhalványul: látszik, mit kapcsolnál ki */
    let retegIdo = 0;
    const kiemel = (k) => {
        clearTimeout(retegIdo);
        retegIdo = setTimeout(() => { if (k !== kiemeltReteg) { kiemeltReteg = k; scheduleUpdateMap(true); } }, k ? 80 : 40);
    };
    $('sorok').addEventListener('pointerover', (e) => { const l = e.target.closest('label'), k = l && l.dataset.k; kiemel(k && k !== 'evszak' && l.querySelector('input').checked ? k : null); });
    $('sorok').addEventListener('pointerleave', () => kiemel(null));

    /* Alap vagy színtévesztő megjelenés: vonalak, állomásjelek, idővonal és ábrák együtt váltanak */
    const NAGY_JELEK = { electrified: 'Villamosított vonal (vastag, világossárga közepű)', closed: 'Bezárt szakasz (narancs, szaggatott)', removed: 'Felszedett pálya (narancs, pontozott)', building: 'Épülő szakasz (fehér, villog)', ghost: 'Valószínűleg megszűnt (kék, sűrűn pontozott)' };
    function szinMod(be) {
        szintev = be;
        const m = be ? MODOK.szintev : MODOK.alap;
        STILUS = m.stilus;
        [ZOLD, VILAGOS, PIROS, PIROS_TOMPA, ZOLD_JOVO, PIROS_JOVO, NYITVA] = m.szin;
        const h = document.documentElement;
        h.classList.toggle('szintev', be);
        [['zold', ZOLD], ['vilagos', VILAGOS], ['piros', PIROS], ['nyitva', NYITVA]].forEach(([k, v]) => h.style.setProperty('--f-' + k, v));
        $('szv').querySelector('input').checked = be;
        $('sorok').querySelectorAll('.minta').forEach(i => { i.innerHTML = jel(i.parentNode.dataset.k); });
        Object.entries(NAGY_JELEK).forEach(([k, t]) => {
            const e = document.querySelector('.legend-swatch-line--' + k), f = e && e.nextElementSibling;
            if (f) { f.dataset.alap = f.dataset.alap || f.textContent; rovid(f, be ? t : f.dataset.alap); }
        });
    }
    let mentett = false;
    try { mentett = localStorage.getItem('vtt-szintev') === 'igen'; } catch (_) { /* tiltott tárolónál az alap jön */ }
    szinMod(mentett);
    kormanyAblak();
    $('szv').addEventListener('change', (e) => {
        szinMod(e.target.checked); kormanyAblak();
        try { localStorage.setItem('vtt-szintev', szintev ? 'igen' : 'nem'); } catch (_) { /* nem baj */ }
        panelKulcs = ''; marad = true; scheduleUpdateMap(true);
    });
    const fiok = (nyit) => {
        $('fiok').hidden = !nyit; $('tobb').setAttribute('aria-expanded', nyit);
        (nyit ? $('fx') : $('tobb')).focus({ preventScroll: true });
    };
    const lenyit = (be) => { $('lt').hidden = !be; $('lh').setAttribute('aria-expanded', be); };
    try { lenyit(localStorage.getItem('vtt-jelmagyarazat') !== 'csukva'); } catch (_) { /* nyitva marad */ }
    $('lh').addEventListener('click', () => {
        const be = $('lt').hidden;
        lenyit(be); updateStationLabels();
        try { localStorage.setItem('vtt-jelmagyarazat', be ? 'nyitva' : 'csukva'); } catch (_) { /* nem baj */ }
    });
    $('tobb').addEventListener('click', () => fiok(true));
    $('fx').addEventListener('click', () => fiok(false));
    $('kb').addEventListener('click', () => osszevetes(!osszevet));
    $('eb').addEventListener('click', () => eredetNezet(!eredetBe));
    /* A gombon mindig látszik az arány; az adatok a térkép felépülése után, a háttérben jönnek */
    (function gombSav() {
        if (!window.VTT_SOROK) return void setTimeout(gombSav, 1500);
        eredetAdat().then(() => { const { mind, n, jo } = eredetOssz(); $('eb').lastElementChild.outerHTML = erSav(mind); $('eb').children[1].textContent = `${szazalek(jo, n)} ellenőrizve`; }).catch(() => { /* a gomb arány nélkül is működik */ });
    })();
    $('er').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.classList.contains('kx')) { eredetNezet(false); $('eb').focus(); return; }
        if (b.dataset.m) { eredetMezo = b.dataset.m; eredetRajz(); $('er').querySelector(`[data-m="${eredetMezo}"]`).focus(); }
        if (b.dataset.ny) { const k = b.dataset.ny; if (!eredetNyitva.delete(k)) eredetNyitva.add(k); eredetAblak(); $('er').querySelector(`[data-ny="${k}"]`).focus(); }
    });
    $('er').addEventListener('change', (e) => {
        const k = e.target.value;
        (k.includes('/') ? [k] : alai(k)).forEach(x => (e.target.checked ? eredetKi.delete(x) : eredetKi.add(x)));
        eredetRajz(); $('er').querySelector(`[value="${k}"]`).focus();
    });
    $('ko').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (b && b.classList.contains('kx')) osszevetes(false);
        else if (b && b.dataset.o) { oldalSz = oldalSz === b.dataset.o ? '' : b.dataset.o; kormanyAblak(); scheduleUpdateMap(true); }
    });

    /* ========== Évszakok: lágyan úszó színek a vonalak alatt, a hó a hegyek és észak felől terjed ========== */
    const SULY = [[0, 0, 0, 1], [.1, 0, 0, .9], [.65, 0, 0, .35], [1, 0, 0, 0], [.75, .25, 0, 0], [.2, .8, 0, 0], [0, 1, 0, 0], [0, .9, .1, 0], [0, .4, .6, 0], [0, 0, 1, 0], [0, 0, .8, .2], [0, 0, .3, .7]];
    const EVSZAK_SZIN = [[62, 112, 40], [8, 74, 36], [128, 68, 22], [58, 76, 98]], EVSZAK_NEV = ['tavasz', 'nyár', 'ősz', 'tél'];
    const TER = { o0: 12, o1: 27, a0: 43.8, a1: 50.6, w: 360, h: 260 }, HO_LEPES = 12;
    const evVaszon = document.createElement('canvas');
    evVaszon.width = TER.w; evVaszon.height = TER.h;      // lágy színfoltok: a kis kép felnagyítva ugyanúgy néz ki, de negyedannyi munka
    map.createPane('evszak').style.zIndex = 250;                    // a háttértérkép fölött, a feliratok és a vonalak alatt
    map.getPane('evszak').style.pointerEvents = 'none';
    const feliratok = map.createPane('feliratok');
    feliratok.style.zIndex = 260; feliratok.style.pointerEvents = 'none';
    map.eachLayer(l => {
        if (l instanceof L.TileLayer && /Reference/.test(l._url)) { map.removeLayer(l); l.options.pane = 'feliratok'; l.addTo(map); }
    });
    /* A háttér világosítása csempénként egyszer készül el, nem minden képkockán újra (CSS-szűrőként lejátszás közben ez volt a leglassabb) */
    if ('filter' in CanvasRenderingContext2D.prototype) {
        map.eachLayer(l => {
            if (!(l instanceof L.TileLayer) || l.getPane() !== map.getPane('tilePane')) return;
            l.createTile = function (coords, kesz) {
                const c = document.createElement('canvas'), kep = new Image();
                kep.onload = () => {
                    c.width = kep.naturalWidth; c.height = kep.naturalHeight;
                    const x = c.getContext('2d'); x.filter = 'brightness(1.35) contrast(1.35)'; x.drawImage(kep, 0, 0);
                    c.complete = true; kesz(null, c);
                };
                kep.onerror = () => { c.complete = true; kesz(new Error('hiányzó csempe'), c); };
                kep.src = this.getTileUrl(coords);
                return c;
            };
            l.redraw();
        });
        map.getPane('tilePane').classList.add('kesz');
    }
    const evReteg = L.svgOverlay(evVaszon, [[TER.a0, TER.o0], [TER.a1, TER.o1]], { pane: 'evszak' }).addTo(map);
    const evAtlatszosag = () => { const z = map.getZoom(); evReteg.setOpacity(z >= 13.5 ? 0 : Math.max(0.12, Math.min(0.25, 0.25 - (z - 9) * 0.035)));   // csak színezi a háttértérképet, nem takarja
        evVaszon.style.display = z >= 13.5 ? 'none' : ''; };
    map.on('zoomend', evAtlatszosag); evAtlatszosag();
    let hoKepek = null, hegyArnyek = null, sulyok = null, evRaf = 0, evUtolso = 0;
    function mintak() {
        const { w, h } = TER, veletlen = [];
        for (let i = 0; i < 4096; i++) veletlen.push((Math.sin(i * 127.1 + 311.7) * 43758.5453 % 1 + 1) % 1);
        const zaj = (a, b) => {
            const i = Math.floor(a), j = Math.floor(b), u = a - i, t = b - j, f = u * u * (3 - 2 * u), g = t * t * (3 - 2 * t), q = (m, n) => veletlen[(m * 57 + n * 131) & 4095];
            return (q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - g) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * g;
        };
        /* hegységek nagyjából: hosszúság, szélesség, kiterjedés, erősség */
        const HEGY = [[20, 49.2, 2.2, .6, 1], [23.6, 48.6, 1.3, .6, 1], [24.6, 47, 1.3, 1.3, .9], [15, 47.4, 1.5, .9, 1], [20.2, 48, .8, .25, .6], [17.8, 47.15, .6, .25, .5], [18.3, 46.15, .35, .15, .45], [22.7, 46.4, .7, .6, .8], [18.9, 47.75, .4, .2, .4], [18.9, 48.7, 1, .5, .9]];
        const kuszob = new Float32Array(w * h), arnyek = new Float32Array(w * h);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
            const o = TER.o0 + (i + .5) / w * (TER.o1 - TER.o0), a = TER.a1 - (j + .5) / h * (TER.a1 - TER.a0);
            const n = zaj(o * 2.2, a * 3.1) * .55 + zaj(o * 5.5 + 9, a * 8 + 3) * .3 + zaj(o * 13, a * 19) * .15;
            let m = 0;
            for (const [x, y, p, r, k] of HEGY) m = Math.max(m, k * Math.exp(-(((o - x) / p) ** 2 + ((a - y) / r) ** 2)));
            arnyek[j * w + i] = m * .7 + n * .3;
            kuszob[j * w + i] = .62 - .42 * m - .05 * (a - 47.2) + .45 * (n - .5);
        }
        const kep = (f) => {
            const c = document.createElement('canvas'); c.width = w; c.height = h;
            const x = c.getContext('2d'), d = x.createImageData(w, h);
            for (let k = 0; k < w * h; k++) d.data.set(f(k), k * 4);
            x.putImageData(d, 0, 0);
            return c;
        };
        hegyArnyek = kep(k => [0, 0, 0, Math.round(110 * Math.min(1, arnyek[k] * 1.1))]);
        hoKepek = [];
        for (let l = 0; l <= HO_LEPES; l++) hoKepek.push(kep(k => {
            const t = Math.max(0, Math.min(1, (l / HO_LEPES * 1.25 - kuszob[k]) / .28));
            return [206, 220, 234, Math.round(t * t * (3 - 2 * t) * 106)];
        }));
    }
    function evszakRajz() {
        const x = evVaszon.getContext('2d'), w = evVaszon.width, h = evVaszon.height;
        x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.clearRect(0, 0, w, h);
        const s = sulyok.reduce((a, b) => a + b, 0);
        if (s < .01) return;
        if (!hoKepek) mintak();
        const szin = [0, 1, 2].map(i => Math.round(EVSZAK_SZIN.reduce((a, b, k) => a + b[i] * sulyok[k], 0) / s));
        const er = Math.min(1, s), rak = (kep, a) => { if (a > .003) { x.globalAlpha = a * er; x.drawImage(kep, 0, 0, w, h); } };
        x.globalAlpha = er; x.fillStyle = `rgb(${szin})`; x.fillRect(0, 0, w, h);
        rak(hegyArnyek, .4 - .25 * sulyok[3] / s);
        const l = Math.max(0, Math.min(HO_LEPES, sulyok[3] * HO_LEPES)), i = Math.floor(l);
        rak(hoKepek[i], 1 - (l - i)); if (i < HO_LEPES) rak(hoKepek[i + 1], l - i);
        /* a széle elhalványul, hogy ne legyen éles határa */
        x.globalCompositeOperation = 'destination-in'; x.globalAlpha = 1;
        [[w, 0], [0, h]].forEach(([a, b]) => {
            const g = x.createLinearGradient(0, 0, a, b);
            [[0, 0], [.1, 1], [.9, 1], [1, 0]].forEach(([p, o]) => g.addColorStop(p, `rgba(0,0,0,${o})`));
            x.fillStyle = g; x.fillRect(0, 0, w, h);
        });
    }
    function evszak() {
        const cel = () => (evszakKi ? [0, 0, 0, 0] : SULY[Q % 12]);
        const m = SULY[Q % 12];
        $('sn').textContent = EVSZAK_NEV[m.indexOf(Math.max(...m))];
        if (!sulyok || NYUGODT) { sulyok = cel().slice(); return evszakRajz(); }
        if (evRaf) return;
        evUtolso = performance.now();
        const lep = (n) => {
            if (n - evUtolso < (isPlaying ? 90 : 45)) { evRaf = requestAnimationFrame(lep); return; }
            const c = cel(), k = 1 - Math.exp(-Math.min(120, n - evUtolso) / 420);
            evUtolso = n;
            sulyok = sulyok.map((v, i) => v + (c[i] - v) * k);
            if (Math.max(...sulyok.map((v, i) => Math.abs(v - c[i]))) < .004) { sulyok = c.slice(); evRaf = 0; return evszakRajz(); }
            evszakRajz();
            evRaf = requestAnimationFrame(lep);
        };
        evRaf = requestAnimationFrame(lep);
    }

    /* ========== Események és balesetek közös listája ========== */
    const E = (window.VTT_ESEMENYEK || []).map(e => ({
        id: e.id, y: e.ev, h: e.honap, t: e.cim, x: e.szoveg, k: e.tipus, b: e.kiemelt || String(e.ev), kep: e.kep || null, src: e.forras || [],
        g: e.tipus === 'baleset' ? 'vonat' : '', n: e.hely && e.hely.nev, hely: e.hely, kmh: e.kmh
    }));
    (window.VTT_BALESETEK || []).forEach(b => {
        let o = b.esemeny && E.find(e => e.id === b.esemeny);
        if (!o) { o = { id: b.id, y: b.ev, t: b.cim || b.nev + (b.csoport === 'veszelyeztetes' ? ', veszélyeztetés' : ', baleset'), x: b.szoveg || '', k: 'baleset', src: [] }; E.push(o); }
        Object.assign(o, { g: b.csoport, n: b.nev, h: b.honap || o.h, nap: b.nap, halott: b.halott, serult: b.serult, allomas: b.allomas, hely: b.hely || o.hely, src: o.src.concat(b.forras || []) });
    });
    E.forEach((e, i) => { e.i = i; e.q = e.y * 12 + (e.h || 1) - 1; });
    /* Történet: események és a leírással rendelkező balesetek; idővonal: minden, ami nem puszta veszélyeztetés */
    const TORTENET = E.filter(e => !e.g || (e.g !== 'veszelyeztetes' && e.x)).sort((a, b) => a.q - b.q);
    const JELOLT = E.filter(e => e.g !== 'veszelyeztetes');
    /* Az idővonal melletti menüben kikapcsolt típus az idővonalról, a panelről és a megállók közül is kimarad */
    const TIPUS = {
        e: { vonal: 'Vonalak és vonatok', bezaras: 'Nagy vonalbezárások', jarmu: 'Mozdonyok és járművek', villamositas: 'Villamosítás', sebesseg: 'Sebesség és menetidő', jegyar: 'Jegyek és árak', szam: 'Számok és érdekességek' },
        b: { vonat: 'Vonatbaleset', busz: 'Busz vasúti átjáróban', merenylet: 'Merénylet', egyeb: 'Bánya, villamos' }
    };
    const TIPUSA = { mozdony: 'jarmu', gyartas: 'jarmu', statisztika: 'szam', erdekesseg: 'szam' };
    const sor = (e) => (e.g ? 'b' : 'e'), tipus = (e) => (e.g ? e.g : TIPUS.e[TIPUSA[e.k] || e.k] ? TIPUSA[e.k] || e.k : 'szam');
    const kiszurt = new Set();
    const latszo = (l) => (kiszurt.size ? l.filter(e => !kiszurt.has(sor(e) + tipus(e))) : l);
    let tortenelem = TORTENET;     // a TORTENET bekapcsolt típusú része
    const BALESET = E.filter(e => e.g).sort((a, b) => a.q - b.q);
    const allomasBaj = {};
    BALESET.forEach(e => { if (e.allomas) (allomasBaj[e.allomas] = allomasBaj[e.allomas] || []).push(e); });
    const friss = (e) => Q >= e.q && Q - e.q < 12;
    const datum = (e) => e.y + (e.h ? `. ${HONAP[e.h - 1]}${e.nap ? ` ${e.nap}.` : ''}` : '');
    const aktualis = () => ek || tortenelem.filter(e => e.q <= Q).reduce((a, b) => (!a || b.q > a.q || (b.q === a.q && (b.kep ? 1 : 0) >= (a.kep ? 1 : 0)) ? b : a), null) || tortenelem[0] || null;
    const listazott = () => BALESET.filter(e => (csoport ? e.g === csoport : e.g !== 'veszelyeztetes'));
    function hol(e) {
        const st = e.allomas && stationsMap.get(e.allomas);
        return st && hasValidCoords(st.coords) ? st.coords : e.hely ? [e.hely.lat, e.hely.lon] : null;
    }
    const sugar = (e) => 4.5 + Math.min(6, Math.sqrt(e.halott || 0) * .75);

    /* Balesetjelek a térképen: a Balesetek fülön mind, máshol csak az éppen olvasott */
    const bajReteg = L.layerGroup().addTo(map);
    let bajKulcs = '';
    function balesetJelek() {
        const a = tab === 'h' ? (kezdo ? null : aktualis()) : ek;
        const l = osszevet || eredetBe ? [] : tab === 'd' ? listazott() : a && a.g && friss(a) ? [a] : [];
        const kulcs = l.map(e => e.i + (e.q <= Q ? 'm' : 'j') + (e === a && friss(e) ? '!' : '')).join();
        if (kulcs === bajKulcs) return;
        bajKulcs = kulcs;
        bajReteg.clearLayers();
        l.forEach(e => {
            const c = hol(e);
            if (!c) return;
            const kiemelt = e === a && friss(e), r = Math.round(sugar(e) * 1.5) + (kiemelt ? 4 : 0);
            L.marker(c, {
                icon: L.divIcon({ className: 'f-baj' + (kiemelt ? ' on' : '') + (e.q > Q ? ' jovo' : ''), iconSize: [r, r], html: `<i></i>${kiemelt ? `<b>${e.y} ${esc(e.n)}</b>` : ''}` }),
                zIndexOffset: kiemelt ? 6000 : 4000, alt: e.t
            }).on('click', (o) => { L.DomEvent.stopPropagation(o); kartyaEl(true); megnyit(e); })
                .on('mouseover', () => kartya('b' + e.i, () => bajKartya(e), { pont: c, tav: r / 2 + 8 })).on('mouseout', () => kartyaEl()).addTo(bajReteg);
        });
    }

    /* ========== Hosszak évről évre ========== */
    /* Minden szakasz év végi állapota egyszer számolódik ki: 0 nincs, 1 járható, 2 villamosított, 3 bezárt, 4 talán megszűnt, 5 épül */
    const EVEK = B - A + 1;
    const KOD = { open: 1, closed: 3, removed: 3, replaced: 3, freight: 3, tourist: 3, ghost: 4, building: 5 };
    let adat = null;               // { layers, vonal: Map(vonal -> [{km, s}]), net, uj, zart, max }
    let osszesitesKulcs = '';
    function ujAdat() {
        const layers = segmentLayers;
        adat = { layers, vonal: new Map(), net: null };
        allomasTar.clear(); keresoTar = null; osszesitesKulcs = ''; kartyakRa();
        const lista = layers.filter(l => !l.meta.isBridge);
        let i = 0;
        const adag = () => {
            if (adat.layers !== layers) return;
            const veg = performance.now() + 12;
            for (; i < lista.length && performance.now() < veg; i++) {
                const m = lista[i].meta, s = new Uint8Array(EVEK);
                for (let y = 0; y < EVEK; y++) {
                    const t = Math.min((A + y) * 12 + 12, MA + 1);
                    const st = KOD[getSegmentStatus(m, t)] || 0;
                    s[y] = st === 1 && t >= m.maxEl ? 2 : st;
                }
                if (!adat.vonal.has(m.line)) adat.vonal.set(m.line, []);
                adat.vonal.get(m.line).push({ km: m.dist, s, meta: m });
            }
            if (i < lista.length) return setTimeout(adag, 0);
            adat.kesz = true; osszesit(); idovonal(); if (tab !== 'h') panel(true);
        };
        adag();
    }
    /* Az országos összeg követi a „Csak Magyarország” és a kisvasút-szűrőt; a több vonalhoz tartozó szakaszt egyszer számolja */
    function osszesit() {
        if (!adat || !adat.kesz) return;
        const h = mapDisplayFilters.onlyHungary, kulcs = `${h.show}|${h.clip}|${mapDisplayFilters.narrow.mode}`;
        if (kulcs === osszesitesKulcs) return;
        osszesitesKulcs = kulcs;
        const RANG = [0, 4, 5, 2, 3, 1], egyedi = new Map();
        adat.vonal.forEach((lista, line) => {
            if (!narrowFilterAllowsLine(line) || (h.show && !isLineInHungary(line))) return;
            lista.forEach(({ km, s, meta }) => {
                if (h.show && h.clip && !(isStationInHungary(meta.s1) && isStationInHungary(meta.s2))) return;
                const o = egyedi.get(meta.segId);
                if (!o) egyedi.set(meta.segId, { km, s: s.slice() });
                else for (let y = 0; y < EVEK; y++) if (RANG[s[y]] > RANG[o.s[y]]) o.s[y] = s[y];
            });
        });
        const ures = () => new Float64Array(EVEK);
        const net = [ures(), ures(), ures()], uj = ures(), zart = ures(), vill = ures();   // net: járható, villamosított, bezárt
        egyedi.forEach(({ km, s }) => {
            for (let y = 0; y < EVEK; y++) {
                const v = s[y], e = y ? s[y - 1] : 0;
                if (v === 1 || v === 4) net[0][y] += km; else if (v === 2) net[1][y] += km; else if (v === 3) net[2][y] += km;
                if (v && v !== 5 && (!e || e === 5)) uj[y] += km;
                if (v === 2 && e !== 2) vill[y] += km;
                if (v === 3 && (e === 1 || e === 2)) zart[y] += km;          // a „talán megszűnt” vonal bezárási éve ismeretlen, ezért kimarad
            }
        });
        Object.assign(adat, { net, uj, zart, vill, lepek: Math.min(52 / Math.max(...uj.map((v, y) => v + vill[y]), 1), 44 / Math.max(...zart, 1)) });   // lepek: képpont/km, fölfelé és lefelé azonos
        keresoTar = null;
    }
    /* levágott határnál a listák hossza és sávja is csak a belföldi részt számolja */
    const vagva = () => mapDisplayFilters.onlyHungary.show && mapDisplayFilters.onlyHungary.clip;
    const vonalLista = (line) => { const l = (adat && adat.vonal.get(line)) || []; const b = vagva() ? l.filter(a => !kulsoSzakasz(a.meta)) : l; return b.length || !tulLatszik() ? b : l; };   // a teljesen határon túli vonal a teljes hosszával szerepel
    const vonalKm = (line) => vonalLista(line).reduce((a, b) => a + b.km, 0);

    /* ========== Idővonal ========== */
    /* Nagyítható idővonal: a látott szakasz [n0, n1] év; görgővel nagyítunk a kurzornál, Shift+görgővel vagy a nagyított idővonal szélén lépünk */
    let n0 = A, n1 = B + 1, huz = false;
    /* T0–T1: a cél, n0–n1: az éppen rajzolt ablak; a kettő között lágyan (ease) mozgunk. szabad: a néző maga görgette az ablakot, a lejátszás nem rántja vissza */
    let T0 = A, T1 = B + 1, szabad = false, lepekAkt = null, idoElozo = 0, kerett = 0;
    const mozgat = () => { if (!kerett) kerett = requestAnimationFrame(() => { kerett = 0; idovonal(); }); };
    const X = (y, w) => 8 + (y - n0) / (n1 - n0) * (w - 16);
    const yX = (px, w) => n0 + (px - 8) / (w - 16) * (n1 - n0);
    const nagyitva = () => T1 - T0 < B + 1 - A - .01;
    function nezet_(a, b) {                       // az ablak az egész idővonalon belül marad
        const hossz = Math.min(B + 1 - A, Math.max(6, b - a));
        T0 = Math.max(A, Math.min(B + 1 - hossz, a)); T1 = T0 + hossz;
        mozgat();
    }
    $('tl').addEventListener('wheel', (e) => {
        if (!e.target.closest('#f-lb, #f-bx')) return;
        e.preventDefault();
        const w = $('bx').clientWidth, r = $('bx').getBoundingClientRect(), y = yX(e.clientX - r.left, w);
        if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { const d = (e.deltaX || e.deltaY) / (w - 16) * (n1 - n0); szabad = true; return nezet_(T0 + d, T1 + d); }
        const f = Math.exp(e.deltaY * .0015);       // lefelé görgetve kicsinyít
        szabad = true;
        nezet_(y - (y - T0) * f, y + (T1 - y) * f);
    }, { passive: false });
    $('tl').addEventListener('dblclick', (e) => { if (e.target.closest('#f-bx') && nagyitva()) nezet_(A, B + 1); });
    /* Az idő-jelző (playhead) húzása: az átlátszó csúszka helyett saját kezelés, hogy a nagyítással is működjön */
    const qEgerrol = (e) => { const r = $('bx').getBoundingClientRect(), w = $('bx').clientWidth; return Math.max(QS, Math.min(Number($('r').max), Math.round(yX(e.clientX - r.left, w) * 12))); };
    $('bx').addEventListener('pointerdown', (e) => { if (e.button) return; huz = true; $('bx').setPointerCapture(e.pointerId); $('bx').classList.add('fog'); kezzel(qEgerrol(e)); });
    $('bx').addEventListener('pointermove', (e) => {
        if (huz) return kezzel(qEgerrol(e));
        const r = $('bx').getBoundingClientRect(); $('bx').classList.toggle('kozel', Math.abs(e.clientX - r.left - X(Q / 12, $('bx').clientWidth)) < 12);
    });
    const huzVege = () => { huz = false; $('bx').classList.remove('fog'); };
    $('bx').addEventListener('pointerup', huzVege); $('bx').addEventListener('pointercancel', huzVege);
    $('bx').addEventListener('pointerleave', () => $('bx').classList.remove('kozel'));
    window.addEventListener('resize', () => idovonal());
    function idovonal() {
        const w = $('bx').clientWidth, H = 142, kozep = 76;
        if (!w) return;
        const most = performance.now(), dt = Math.min(60, idoElozo ? most - idoElozo : 16), al = 1 - Math.exp(-dt / 130); idoElozo = most;
        if (nagyitva() && !huz && isPlaying && !szabad) {           // lejátszás közben az ablak követi az idő-jelzőt (ha a néző nem görgette el)
            const q = Q / 12, h = T1 - T0;
            if (q > T1 - h * .08) { T0 = Math.min(B + 1 - h, q - h * .2); T1 = T0 + h; } else if (q < T0 + h * .02) { T0 = Math.max(A, q - h * .8); T1 = T0 + h; }
        }
        let aktiv = false;
        if (Math.abs(T0 - n0) + Math.abs(T1 - n1) > .002) { n0 += (T0 - n0) * al; n1 += (T1 - n1) * al; aktiv = true; } else { n0 = T0; n1 = T1; }
        const x = vaszon($('tc'), w, H), osz = Math.max(1.5, (w - 16) / EVEK * (B + 1 - A) / (n1 - n0) - 1);
        if (window.VTT_POLIT && window.VTT_POLIT.lagyit(dt)) aktiv = true;
        jelolok();
        if (aktiv) mozgat();
        x.font = '600 13px ' + BETU;
        KORSZAK.forEach(([y, t], i) => {
            const u = X(KORSZAK[i + 1] ? KORSZAK[i + 1][0] : B + 1, w) - X(y, w);
            const ez = ev() >= y && !(KORSZAK[i + 1] && ev() >= KORSZAK[i + 1][0]);      // az éppen látott korszak világosabb
            x.fillStyle = ez ? '#47535b' : i % 2 ? '#1a1f23' : '#1e2529'; x.fillRect(X(y, w), 0, u, H - 20);
            x.font = (ez ? '800' : '600') + ' 13px ' + BETU; x.fillStyle = ez ? '#fff' : '#98a1a8'; if (x.measureText(t).width < u - 10) x.fillText(t, X(y, w) + 6, 15);
        });
        /* a magasság a látott időszakhoz igazodik: a szakasz legnagyobb értéke tölti ki a sávot, így nagyítva is látszanak a különbségek */
        let lepek = adat && adat.lepek;
        if (adat && adat.uj) {
            const i0 = Math.max(0, Math.floor(n0 - A)), i1 = Math.min(EVEK - 1, Math.ceil(n1 - A));
            let fel = 1, le = 1;
            for (let i = i0; i <= i1; i++) { fel = Math.max(fel, adat.uj[i] + adat.vill[i]); le = Math.max(le, adat.zart[i]); }
            const cel = Math.min(52 / fel, 44 / le);
            if (lepekAkt === null || Math.abs(cel - lepekAkt) < cel * .002) lepekAkt = cel; else { lepekAkt += (cel - lepekAkt) * al; aktiv = true; }
            lepek = lepekAkt;
        }
        if (adat && adat.uj) for (let i = 0; i < EVEK; i++) {
            const a = adat.uj[i] * lepek, z = adat.zart[i] * lepek, volt = A + i <= ev(), bx = X(A + i + .5, w) - osz / 2;
            x.fillStyle = volt ? ZOLD : ZOLD_JOVO; x.fillRect(bx, kozep - a, osz, a);
            const v = adat.vill[i] * lepek;
            x.globalAlpha = volt ? 1 : .4; x.fillStyle = VILAGOS; x.fillRect(bx, kozep - a - v, osz, v); x.globalAlpha = 1;
            x.fillStyle = volt ? PIROS : PIROS_JOVO; x.fillRect(bx, kozep + 1, osz, z);
        }
        x.fillStyle = '#b4bcc2'; x.textAlign = 'center'; x.font = '600 13px ' + BETU;
        const lep = n1 - n0 > 90 ? 25 : n1 - n0 > 40 ? 10 : n1 - n0 > 18 ? 5 : n1 - n0 > 8 ? 2 : 1;
        for (let y = Math.ceil(n0 / lep) * lep; y <= n1; y += lep) { const px = X(y, w); if (px > 14 && px < w - 14) x.fillText(y, px, H - 4); }
        const u = X(Q / 12, w);
        if (u < -10 || u > w + 10) return;
        /* fogantyú: kis lekerekített „csúszka” két bemélyedéssel, hogy látsszon: megfogható */
        x.fillStyle = '#fff'; x.fillRect(u - 1, 0, 2, H - 20);
        x.beginPath(); x.roundRect(u - 7, kozep - 14, 14, 28, 6); x.fill();
        x.fillStyle = '#9aa4aa'; x.fillRect(u - 3, kozep - 6, 1.5, 12); x.fillRect(u + 1.5, kozep - 6, 1.5, 12);
    }
    /* kör = esemény (sárga: fotó is van), rombusz = baleset (mérete a halálos áldozatok száma, üres: nincs leírás) */
    let helyek = [], ramutat = null;
    const rombusz = (x, a, b, k) => { x.beginPath(); x.moveTo(a, b - k); x.lineTo(a + k, b); x.lineTo(a, b + k); x.lineTo(a - k, b); x.closePath(); };
    function jelolok() {
        const w = $('lb').clientWidth, x = vaszon($('lc'), w, 78), akt = (tab === 'h' && !kezdo) || ek ? aktualis() : null, csop = {};
        latszo(JELOLT).forEach(e => { const k = e.y + (e.g ? 'b' : 'e'); (csop[k] = csop[k] || []).push(e); });
        x.fillStyle = '#2a3035'; x.fillRect(8, 13, w - 16, 1); x.fillRect(8, 39, w - 16, 1); x.fillRect(8, 65, w - 16, 1);
        if (window.VTT_POLIT) window.VTT_POLIT.rajz(x, w, (y) => X(y, w), 65, n0, n1);
        x.fillStyle = '#fff'; x.fillRect(X(Q / 12, w) - 1, 0, 2, 78);
        helyek = [];
        for (const k in csop) csop[k].forEach((e, i, a) => helyek.push([e, X((e.q + .5) / 12, w), (e.g ? 39 : 13) + (i - (a.length - 1) / 2) * (a.length > 2 ? 7 : 10)]));
        /* Ami még nem történt meg, az halvány szürke; a pöttyök menet közben „gyúlnak ki” */
        const egy = ([e, a, b], kiemelt) => {
            const jovo = !kiemelt && (kezdo || e.q > Q);
            x.globalAlpha = jovo ? .3 : 1; x.lineWidth = 1.5;
            if (e.g) {
                rombusz(x, a, b, Math.min(jovo ? 5 : 9, sugar(e)) + (kiemelt ? 2 : 0));
                x.fillStyle = jovo ? '#4b555c' : e.x ? PIROS : '#15191c'; x.strokeStyle = kiemelt ? '#fff' : jovo ? '#4b555c' : e.x ? '#15191c' : PIROS;
            } else {
                x.beginPath(); x.arc(a, b, jovo ? 3.5 : (e.kep ? 6 : 4.5) + (kiemelt ? 2 : 0), 0, 7);
                x.fillStyle = kiemelt ? '#fff' : jovo ? '#6b757c' : e.kep ? '#ffd166' : '#cfd6da'; x.strokeStyle = '#15191c';
            }
            x.fill(); x.stroke(); x.globalAlpha = 1;
        };
        helyek.forEach(h => egy(h));
        helyek.filter(h => (h[0] === akt && friss(akt)) || h[0] === ramutat).forEach(h => egy(h, true));
    }
    /* ---------- Eseménytípusok menüje ---------- */
    const SORNEV = { e: 'Események', b: 'Balesetek' };
    let szNyitva = '';
    function szuroMenu() {
        $('ll').querySelectorAll('button[data-sz]').forEach(b => {
            const k = b.dataset.sz, n = Object.keys(TIPUS[k]).length, be = n - Object.keys(TIPUS[k]).filter(t => kiszurt.has(k + t)).length;
            b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>${SORNEV[k]}${be < n ? ` <u>${be}/${n}</u>` : ''}`;
            b.setAttribute('aria-expanded', szNyitva === k);
        });
        $('sz').hidden = !szNyitva;
        if (!szNyitva) return;
        const k = szNyitva, t = TIPUS[k], mind = Object.keys(t).every(a => !kiszurt.has(k + a));
        $('sz').innerHTML = `<b>${SORNEV[k]}</b><label><input type="checkbox" value=""${mind ? ' checked' : ''}><span>Mind</span></label>`
            + Object.entries(t).map(([a, c]) => `<label><input type="checkbox" value="${a}"${kiszurt.has(k + a) ? '' : ' checked'}><span>${c}</span><em>${JELOLT.filter(e => sor(e) === k && tipus(e) === a).length}</em></label>`).join('');
    }
    function szures() {
        tortenelem = latszo(TORTENET); ek = null; panelKulcs = '';
        szuroMenu(); scheduleUpdateMap(true);
    }
    $('ll').addEventListener('click', (e) => { const b = e.target.closest('button[data-sz]'); if (b) { szNyitva = szNyitva === b.dataset.sz ? '' : b.dataset.sz; szuroMenu(); } });
    $('sz').addEventListener('change', (e) => {
        const k = szNyitva, v = e.target.value;
        (v ? [v] : Object.keys(TIPUS[k])).forEach(a => (e.target.checked ? kiszurt.delete(k + a) : kiszurt.add(k + a)));
        kezdo = false; szures();
        const uj = $('sz').querySelector(`[value="${v}"]`); if (uj) uj.focus();
    });
    document.addEventListener('pointerdown', (e) => { if (szNyitva && !$('ll').contains(e.target)) { szNyitva = ''; szuroMenu(); } });
    szuroMenu();
    const jelAlatt = (e) => {
        const r = $('lc').getBoundingClientRect(), a = e.clientX - r.left, b = e.clientY - r.top;
        let d = 230, o = null;
        for (const h of helyek) { const u = (h[1] - a) ** 2 + (h[2] - b) ** 2; if (u < d) { d = u; o = h; } }
        return o;
    };
    window.addEventListener('vtt-polit', () => mozgat());
    $('lc').addEventListener('pointermove', (e) => {
        const rr = $('lc').getBoundingClientRect(), pt = window.VTT_POLIT && e.clientY - rr.top > 53 ? window.VTT_POLIT.talal(e.clientX - rr.left, (y) => X(y, $('lc').clientWidth)) : null;
        if (pt) { ramutat = null; jelolok(); $('lc').style.cursor = 'default'; $('tp').hidden = false; $('tp').innerHTML = pt.html; $('tp').style.left = Math.max(130, Math.min($('lc').clientWidth - 130, pt.x)) + 'px'; return; }
        const h = jelAlatt(e), n = h && h[0];
        $('lc').style.cursor = n ? 'pointer' : 'default';
        if (n === ramutat) return;
        ramutat = n; jelolok();
        $('tp').hidden = !n;
        if (n) { $('tp').innerHTML = `<b>${datum(n)}</b> ${esc(n.t)}`; $('tp').style.left = Math.max(130, Math.min($('lc').clientWidth - 130, h[1])) + 'px'; }
    });
    $('lc').addEventListener('pointerleave', () => { ramutat = null; $('tp').hidden = true; jelolok(); });
    $('lc').addEventListener('click', (e) => { const h = jelAlatt(e); if (h) megnyit(h[0]); });

    /* ========== Idő és vezetett túra ========== */
    /* szunet: a néző állította meg a lejátszást (böngészésre megszűnik); tart: a lejátszó egy eseménynél vár, amíg a néző tovább nem indítja */
    let szunet = false, tart = false;
    const megall = () => { tart = false; if (isPlaying) togglePlay(); szunet = false; gomb(); };
    function ugras(q) {
        slider.value = String(Math.max(0, Math.min(parseInt(slider.max, 10), Math.round(q) - QS)));
        slider.dispatchEvent(new Event('input'));
    }
    const kezzel = (q) => {
        megall(); ek = null; kezdo = false; ugras(q);
        const y = q / 12, h = T1 - T0; if (nagyitva() && (y < T0 || y > T1)) nezet_(y - h / 2, y + h / 2);      // az ugrás után az idő-jelző látszik
    };

    /* A lejátszó a fő szkripté; itt csak a tempó és az eseményeknél tartott szünet dől el (ms) */
    const HONAP_MS = [260, 130, 45];
    let tempo = 1, megallo = false;
    const megalloBe = (v) => { megallo = v; document.querySelectorAll('.megallo').forEach(b => b.setAttribute('aria-checked', v)); };
    megalloBe(megallo);
    $('me').addEventListener('click', () => megalloBe(!megallo));      // nem jegyezzük meg: minden megnyitáskor a megállás nélküli az alap
    speedSelect.innerHTML = HONAP_MS.map(v => `<option value="${v}">${v}</option>`).join('');
    const tempoBe = (i) => { tempo = i; speedSelect.selectedIndex = i; [...$('tm').children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); };
    tempoBe(1);
    window.VTT_tempo = {
        faktor: () => (tart || VTT_TRIANON.fut() ? 0 : 1),      // a Trianon-animáció alatt az idő is megáll
        nemUgrik(elobb, pos) {
            if (!megallo) return pos;
            const e = tortenelem.find(o => o.q - QS > Math.floor(elobb) && o.q - QS <= Math.floor(pos));
            return e ? e.q - QS : pos;
        },
        elertem(v) { if (megallo && tortenelem.some(e => e.q - QS === v)) { tart = true; gomb(); } }
    };
    const eredetiLejatszas = togglePlay;
    window.togglePlay = function () {
        if (isPlaying && tart) { tart = false; gomb(); return; }      // eseménynél a gomb és a szóköz továbbindít
        if (!isPlaying) {
            if (isPoliticalTimeLocked()) korszakKi();
            if (Q >= MA) slider.value = String(TURA_ELEJE - QS);
            clearMapSelection(); ek = null; kezdo = false; tab = 'h'; panelKulcs = '';
            if (kozelben()) orszag();
        }
        if (!isPlaying) szabad = false;
        eredetiLejatszas();
        szunet = !isPlaying && Number(slider.value) < Number(slider.max); tart = false;
        if (isPlaying) scheduleUpdateMap(true);
        gomb();
    };
    function gomb() {
        const megy = isPlaying && !tart, valt = $('m').classList.contains('tart') !== (isPlaying && tart);
        $('pl').classList.toggle('megy', megy); $('m').classList.toggle('tart', isPlaying && tart);
        $('pl').innerHTML = (megy ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 3h5v18H5zM14 3h5v18h-5z"/></svg>' : LEJATSZ)
            + `<span>${megy ? 'Szünet' : isPlaying || szunet ? 'Folytatás' : 'Lejátszás'}</span>`;
        if (valt && tab === 'h') elfer($('pn'));
        $('pl').title = isPlaying ? '' : Q >= MA ? 'A történet 1846-tól indul' : 'Innen folytatódik: ' + ev() + '. ' + HONAP[Q % 12];
    }
    $('pl').addEventListener('click', () => togglePlay());
    $('el').addEventListener('click', () => { if (isPlaying) togglePlay(); ek = null; kezdo = false; ugras(TURA_ELEJE); nezet_(A, B + 1); togglePlay(); });
    $('lp').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) kezzel(Q + Number(b.dataset.d)); });
    $('tm').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) tempoBe(Number(b.dataset.m)); });
    $('r').addEventListener('input', (e) => kezzel(Number(e.target.value)));
    $('y').addEventListener('input', (e) => { const v = Number(e.target.value); if (v >= A && v <= B) kezzel(v * 12 + Q % 12); });
    $('y').addEventListener('blur', () => { $('y').value = ev(); });
    $('ms').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) kezzel(ev() * 12 + Number(b.dataset.m)); });
    $('mo').addEventListener('change', (e) => { kezzel(ev() * 12 + Number(e.target.value)); e.target.blur(); });

    function korszakKi() {
        document.querySelectorAll('#politicalPanelBody input[type=checkbox]').forEach(c => { if (c.checked) c.click(); });
        scheduleUpdateMap(true);
    }
    function fejlec() {
        if (document.activeElement !== $('y')) $('y').value = ev();
        $('r').value = Q; $('r').setAttribute('aria-valuetext', `${ev()}. ${HONAP[Q % 12]}`);
        if (document.activeElement !== $('mo')) $('mo').value = Q % 12;
        [...$('ms').children].forEach((b, i) => { b.className = i === Q % 12 ? 'ez' : i < Q % 12 ? 'volt' : ''; });
        const zarolt = isPoliticalTimeLocked();
        $('m').classList.toggle('zarolt', zarolt);
        $('km').hidden = !zarolt;
    }
    $('km').addEventListener('click', (e) => { if (e.target.closest('button')) korszakKi(); });

    /* ========== Trianon: a fénycsík levágja a határon túli vonalakat (vtt-trianon.js) ========== */
    function trianon(tagul) {
        if (NYUGODT || !tulLatszik() || D3.be()) return false;
        const szakaszok = segmentLayers.filter(l => l.visible && kulsoSzakasz(l.meta) && getSegmentRenderStatus(l.meta, Q + 1) === 'kulfold').map(({ meta: m, vastag }) => ({
            coords: [m.coords[0], m.coords[m.coords.length - 1]], szin: (STILUS[getSegmentStatus(m, TRIANON - 1)] || STILUS.open)[0], vastag: Math.round(vastag * 2), atlepi: isStationInHungary(m.s1) !== isStationInHungary(m.s2)
        }));
        if (!szakaszok.length) return false;
        /* az egész országot mutató nézet a nagy Magyarországról indul, a végén a mai országra szűkül; közelítve a kamera marad */
        const utazik = tagul && !eztMutatja(KARPAT);
        let elvitte = false;
        const elviszi = () => { elvitte = true; };
        VTT_TRIANON.indit({
            doboz: $('mp'), terkep: map, szakaszok, varj: utazik ? 1300 : 400,
            vege() {
                $('mp').removeEventListener('pointerdown', elviszi); $('mp').removeEventListener('wheel', elviszi);
                if (tagul && !elvitte && !selectedLineName && !selectedStationName) orszag('repul');
            }
        });
        if (!tagul) return true;
        $('mp').addEventListener('pointerdown', elviszi); $('mp').addEventListener('wheel', elviszi, { passive: true });
        if (utazik) orszag('repul', KARPAT);
        return true;
    }

    /* ========== Kijelölés ========== */
    /* Állomásra kattintva a vonala is kijelölődik: a kettő együtt látszik */
    const vonalNevre = (n) => linesData.find(l => l.name === n);
    function foVonal(st) {
        const l = [...st.lineNames].map(vonalNevre).filter(Boolean);
        return l.find(v => { const i = v.stations.findIndex(s => s.name === st.name); return i > 0 && i < v.stations.length - 1; }) || l[0] || null;
    }
    /* a kamera a teljes vonalra áll, a dátum, a jelmagyarázat és a gombok mellé */
    function vonalra(l) {
        const hatar = L.latLngBounds(vonalLista(l).flatMap(a => a.meta.coords));
        if (hatar.isValid()) map.flyToBounds(hatar, { paddingTopLeft: [300, 80], paddingBottomRight: [50, 80], maxZoom: 12, duration: NYUGODT ? 0 : .9, animate: !NYUGODT });
    }
    function valasztAllomas(st, mozdul) {
        megall(); ek = null; kezdo = false;
        if (!(selectedLineName && st.lineNames.has(selectedLineName))) { const l = foVonal(st); selectedLineName = l ? l.name : null; }
        selectedStationName = st.name; selectedStationLines = null; tab = 'l';
        if (mozdul && hasValidCoords(st.coords)) repul(st.coords, Math.max(map.getZoom(), 11));
        scheduleUpdateMap(true); writeHash();
    }
    function valasztVonal(l, igazit) {
        megall(); ek = null; kezdo = false;
        const st = selectedStationName && stationsMap.get(selectedStationName);
        if (!(st && st.lineNames.has(l.name))) selectedStationName = null;
        selectedLineName = l.name; selectedStationLines = null; tab = 'l';
        if (igazit) vonalra(l);
        scheduleUpdateMap(true); writeHash();
    }
    /* térképi kattintásra a kamera a vonalra áll; ha már ez a vonal van kijelölve, a nézet marad */
    window.selectStationFromMap = (st, e) => {
        if (e) L.DomEvent.stopPropagation(e);
        const elobb = selectedLineName;
        valasztAllomas(st);
        const l = vonalNevre(selectedLineName);
        if (l && l.name !== elobb) vonalra(l);
    };
    window.selectLineFromMap = (l) => { const uj = l.name !== selectedLineName; selectedStationName = null; valasztVonal(l, uj); };
    function torol() {
        if (tab === 'd' && ek) { ek = null; }
        else if (selectedLineName || selectedStationName) { clearMapSelection(); keres = ''; }
        else return;
        panelKulcs = ''; scheduleUpdateMap(true); writeHash();
    }
    map.on('click', torol);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { if (szNyitva) { szNyitva = ''; szuroMenu(); } else if (lepes >= 0) bemutato(LEPES.length); else if (!$('fiok').hidden) fiok(false); else if (eredetBe && !selectedLineName && !selectedStationName) eredetNezet(false); else if (osszevet && !selectedLineName && !selectedStationName) osszevetes(false); else torol(); return; }
        if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === '[' || e.key === ']') {
            const l = e.key === ']' ? tortenelem.find(o => o.q > Q) : tortenelem.filter(o => o.q < Q).pop();
            if (l) { e.preventDefault(); megnyit(l); }
        }
    });
    /* Az idővonalról a Történet nyílik; a Balesetek fülön a baleset helyben nyílik ki */
    function megnyit(e) {
        const helyben = tab === 'd' && e.g && listazott().includes(e);
        if (helyben && ek === e) return torol();
        megall(); clearMapSelection(); kezdo = false; ek = e;
        if (!helyben) tab = 'h';
        panelKulcs = '';
        ugras(e.q); scheduleUpdateMap(true);
        const c = hol(e);
        if (e.g && c) repul(c, Math.max(9.25, Math.min(map.getZoom(), 12)));
        else if (kozelben()) orszag();
    }

    const D3 = window.VTT_3D;
    $('zi').addEventListener('click', () => (D3.be() ? D3.nagyit(1) : map.zoomIn(1)));
    $('zo').addEventListener('click', () => (D3.be() ? D3.nagyit(-1) : map.zoomOut(1)));
    $('zr').addEventListener('click', () => orszag());
    /* az „Egész ország” gomb bármilyen elmozdulásnál ott van, nemcsak közelítéskor */
    const nezet = () => { $('zr').hidden = D3.be() ? D3.orszagos() : eztMutatja(orszagTer()); };
    map.on('moveend zoomend resize', nezet);
    /* 2D / 3D váltás */
    D3.indit({ doboz: $('3d'), evszak: () => (evszakKi ? null : SULY[Q % 12]), valtozott: nezet, orszag: () => map._getBoundsCenterZoom(MAGYARORSZAG, KERET) });
    let uzenetIdo = 0;
    const uzenet = (t) => { clearTimeout(uzenetIdo); $('3s').textContent = t; $('3s').hidden = !t; if (t) uzenetIdo = setTimeout(() => { $('3s').hidden = true; }, 6000); };
    let sugottam = false;
    /* A 3D nézet egyelőre kikapcsolva (lassú, nincs optimalizálva): a gomb rejtve, a kód megmarad. Visszakapcsolás: töröld a következő sort. */
    $('3g').style.display = 'none';
    $('3g').addEventListener('click', async () => {
        const g = $('3g');
        kartyaEl(); g.disabled = true; g.textContent = D3.be() ? '2D' : '…';
        try { await D3.valt(); if (D3.be() && !sugottam) { sugottam = true; uzenet('Forgatás és döntés: jobb egérgombbal húzva'); } else uzenet(''); }
        catch (h) { console.warn(h); $('3d').hidden = true; uzenet('A 3D nézet ezen a gépen vagy hálózaton most nem elérhető.'); }
        g.disabled = false; g.textContent = D3.be() ? '2D' : '3D'; g.title = D3.be() ? 'Vissza a lapos térképre' : 'Domborzat 3D-ben'; g.setAttribute('aria-pressed', D3.be());
    });
    let nezetIdo = 0;
    map.on('moveend', () => { clearTimeout(nezetIdo); nezetIdo = setTimeout(() => { if (tab === 'l' && !selectedLineName) lista(); }, 120); });

    /* Nevek a térképen: a kijelölt vonal állomásai, közelebbről a fontosabbak, egészen közelről mind; egymást nem takarhatják */
    const nevReteg = L.layerGroup().addTo(map);
    let nevKulcs = '';
    /* a megyeszékhelyek főállomásai: távolabbról csak ezek neve látszik */
    const SZEKHELY = new Set(['Budapest-Keleti', 'Budapest-Nyugati', 'Budapest-Déli', 'Békéscsaba', 'Debrecen', 'Eger', 'Győr', 'Kaposvár', 'Kecskemét', 'Miskolc-Tiszai', 'Nyíregyháza', 'Pécs', 'Salgótarján', 'Szeged', 'Szekszárd', 'Székesfehérvár', 'Szolnok', 'Szombathely', 'Tatabánya', 'Veszprém', 'Zalaegerszeg']);
    window.updateStationLabels = function () {
        const z = map.getZoom(), meret = map.getSize(), jelek = [];
        if (mapLayersBuilt && mapDisplayFilters.stations.show) for (const sl of stationLayers) {
            if (!sl.visible) continue;
            const p = map.latLngToContainerPoint(sl.station.coords);
            if (p.x < 0 || p.y < 0 || p.x > meret.x || p.y > meret.y) continue;
            const kij = sl.station.name === selectedStationName, vonalon = selectedLineName && sl.station.lineNames.has(selectedLineName), fontos = isImportantStation(sl.station), szekhely = SZEKHELY.has(sl.station.name);
            const latszik = kij || (vonalon && z >= 8.25) || (!selectedLineName && ((szekhely && z >= 8.25) || (fontos && z >= 10.25) || z >= 11.5));
            jelek.push({ st: sl.station, p, latszik, rang: kij ? 0 : vonalon ? (szekhely ? 1 : fontos ? 2 : 3) : szekhely ? 4 : fontos ? 5 : 6 });
        }
        const kell = jelek.filter(j => j.latszik).sort((a, b) => a.rang - b.rang);
        const c = map.getCenter(), kulcs = [z, c.lat, c.lng, jelek.length, kell.map(j => j.st.name).join('|')].join();
        if (kulcs === nevKulcs) return;
        nevKulcs = kulcs;
        nevReteg.clearLayers();
        const foglalt = jelek.map(j => ({ x: j.p.x - 6, y: j.p.y - 6, w: 12, h: 12 }));
        [$('dt'), $('leg'), $('tk')].forEach(d => foglalt.push({ x: d.offsetLeft, y: d.offsetTop, w: d.offsetWidth, h: d.offsetHeight }));   // a dátum és a jelmagyarázat alá nem kerül név
        const utkozik = (r) => foglalt.some(q => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y);
        for (const j of kell) {
            const w = Math.ceil(j.st.name.length * 7.4) + 6, h = 16;
            for (const [dx, dy] of [[9, -8], [-9 - w, -8], [8, -8 - h], [8, 8], [-8 - w, -8 - h], [-8 - w, 8]]) {
                const r = { x: j.p.x + dx, y: j.p.y + dy, w, h };
                if (r.x < 0 || r.y < 0 || r.x + w > meret.x || r.y + h > meret.y || utkozik(r)) continue;
                foglalt.push(r);
                nevReteg.addLayer(L.marker(j.st.coords, {
                    icon: L.divIcon({ className: 'stn-label' + (dx < -8 ? ' bal' : ''), html: `<span>${esc(j.st.name)}</span>`, iconSize: [w, h], iconAnchor: [-dx, -dy] }),
                    interactive: false, keyboard: false, zIndexOffset: 3000
                }));
                break;
            }
        }
    };
    /* gyűrű a kijelölt állomás körül */
    let gyuru = null;
    function allomasGyuru() {
        const st = selectedStationName && stationsMap.get(selectedStationName);
        if (gyuru) { gyuru.remove(); gyuru = null; }
        if (st && hasValidCoords(st.coords)) gyuru = L.marker(st.coords, { icon: L.divIcon({ className: 'vtt-ring', html: '<span></span>', iconSize: [34, 34], iconAnchor: [17, 17] }), interactive: false, keyboard: false, zIndexOffset: -1000 }).addTo(map);
    }

    /* ========== Átadások: ahogy az idő előrelép, az új szakasz felfénylik, és mellette rövid ideig ott az átadás dátuma ========== */
    const atadReteg = L.layerGroup().addTo(map), atadva = new Set();
    let atadTar = null, atadLayers = null;
    function atadasok(tol, ig) {
        if (ig <= tol) { atadReteg.clearLayers(); atadva.clear(); return; }
        if (ig - tol > 12 || kiemeltReteg) return;
        if (atadLayers !== segmentLayers) {
            atadLayers = segmentLayers; atadTar = new Map();
            segmentLayers.forEach(l => { const q = getSegmentTrackOpenMonths(l.meta) - 1; if (!l.meta.isBridge && isFinite(q)) { if (!atadTar.has(q)) atadTar.set(q, []); atadTar.get(q).push(l); } });
        }
        const csop = new Map(), volt = new Set();
        for (let q = tol + 1; q <= ig; q++) for (const l of atadTar.get(q) || []) {
            if (!l.visible || volt.has(l.meta.segId)) continue;
            volt.add(l.meta.segId);
            const k = q + '|' + l.meta.line.key;
            if (!csop.has(k)) csop.set(k, { q, km: 0, l: [] });
            const c = csop.get(k); c.km += l.meta.dist; c.l.push(l);
        }
        const meret = map.getSize(), a = ek || aktualis(), bc = a && a.g && friss(a) && hol(a), bp = bc && map.latLngToContainerPoint(bc);
        [...csop.values()].filter(c => c.km >= 4 || kozelben()).sort((a, b) => b.km - a.km).slice(0, 5).forEach(c => {
            const pont = c.l[c.l.length >> 1].meta.coords, hely = pont[pont.length >> 1], p = map.latLngToContainerPoint(hely);
            if (p.x < 0 || p.y < 0 || p.x > meret.x || p.y > meret.y) return;
            const fel = L.polyline(c.l.map(l => l.meta.coords), { renderer: fenyRajz, pane: 'feny', color: '#fff', opacity: .75, weight: 11, interactive: false }).addTo(atadReteg);
            setTimeout(() => atadReteg.removeLayer(fel), 700);
            if (atadva.size >= 6 || (bp && Math.abs(bp.y - p.y) < 34 && Math.abs(bp.x + 60 - p.x) < 150) || [...atadva].some(o => Math.abs(o.x - p.x) < 86 && Math.abs(o.y - p.y) < 24)) return;
            atadva.add(p);
            const m = L.marker(hely, { icon: L.divIcon({ className: 'f-atad', html: `<span>${Math.floor(c.q / 12)}. ${HO[c.q % 12]}</span>`, iconSize: [84, 20], iconAnchor: [-8, 22] }), interactive: false, keyboard: false, zIndexOffset: 5000 }).addTo(atadReteg);
            setTimeout(() => { atadReteg.removeLayer(m); atadva.delete(p); }, 2200);
        });
    }
    map.on('zoomstart', () => { atadReteg.clearLayers(); atadva.clear(); });

    /* ========== Buborékok: egér alatt egyetlen közös kártya állomásnak, vonalnak, balesetnek ==========
       Csak a lényeg, az idővonal állása szerint; a teljes adatsor kattintásra a panelen nyílik ki. */
    let kartyaKulcs = '', kartyaIdo = 0, kattintott = false, azonos = new Map();
    const fenyPane = map.createPane('feny');
    fenyPane.style.zIndex = 390; fenyPane.style.pointerEvents = 'none';        // a vonalak alatt
    const fenyRajz = L.canvas({ pane: 'feny' });
    let feny = null;
    const fenyBe = (line) => {
        if (feny) { feny.remove(); feny = null; }
        if (line) feny = L.polyline(segmentLayers.filter(l => l.visible && l.meta.line === line).map(l => l.meta.coords), { renderer: fenyRajz, pane: 'feny', color: '#fff', opacity: .6, weight: 14, interactive: false }).addTo(map);
    };
    /* hely: { pont: [lat, lon], tav } az állomás fölé, vagy { eger: {x, y} } a kurzor mellé */
    function kartyaHely(hely) {
        const k = $('hov'), w = k.offsetWidth, h = k.offsetHeight, W = $('mp').clientWidth, H = $('mp').clientHeight, szel = 8;
        let x, y;
        if (hely.pont) {
            const p = map.latLngToContainerPoint(hely.pont);
            x = p.x - w / 2; y = p.y - h - hely.tav;
            if (y < szel) y = p.y + hely.tav;
        } else {
            x = hely.eger.x + 18; y = hely.eger.y + 18;
            if (x + w > W - szel) x = hely.eger.x - w - 14;
            if (y + h > H - szel) y = hely.eger.y - h - 14;
        }
        k.style.transform = `translate(${Math.round(Math.max(szel, Math.min(W - w - szel, x)))}px, ${Math.round(Math.max(szel, Math.min(H - h - szel, y)))}px)`;
    }
    function kartya(kulcs, tartalom, hely) {
        clearTimeout(kartyaIdo);
        const mutat = () => {
            if (kulcs !== kartyaKulcs) { $('hov').innerHTML = tartalom() + (kattintott ? '' : '<small>Kattints a részletekért</small>'); kartyaKulcs = kulcs; }
            $('hov').hidden = false;
            kartyaHely(hely);
        };
        if ($('hov').hidden) kartyaIdo = setTimeout(mutat, 90); else mutat();   // átsuhanásra nem villan fel
    }
    function kartyaEl(azonnal) {
        clearTimeout(kartyaIdo);
        const rejt = () => { $('hov').hidden = true; kartyaKulcs = ''; fenyBe(null); };
        if (azonnal) { kattintott = true; rejt(); } else kartyaIdo = setTimeout(rejt, 70);
    }
    map.on('dragstart zoomstart', () => { if (!$('hov').hidden) { clearTimeout(kartyaIdo); $('hov').hidden = true; kartyaKulcs = ''; fenyBe(null); } });

    const honapEv = (m) => Math.floor((m - 1) / 12);
    const allapotSor = (szin, szoveg, egyeb) => `<p class="all"><i style="background:${szin}"></i><b>${szoveg}</b>${egyeb ? ` ${egyeb}` : ''}</p>`;
    /* [szám, útvonal]; a „305a” típusú számok betűje is a számhoz tartozik */
    const vonalNev = (l) => {
        const ut = nev(stripLeadingLineNumbers(l.name) || l.name), b = /^([a-z])\s+(?=\S)/.exec(ut), sz = parseLineNumbers(l.key, l.name).join('/');
        return b ? [(sz || (/^\d+/.exec(l.name) || [''])[0]) + b[1], ut.slice(b[0].length)] : [sz, ut];
    };
    const vonalFej = (l) => {
        const [sz, ut] = vonalNev(l);
        return `${sz ? `<u>${esc(sz)}</u>` : ''}<span>${esc(ut)}</span>`;
    };
    /* Állomás: név, mostani állapot, a rajta futó vonalak, régi név */
    function allomasKartya(sl) {
        const st = sl.station, t = honapok(), elet = allomasElet(st).filter(a => a[0] <= Q), utolso = elet[elet.length - 1], c = getStationStatus(st, t).status, jelz = sl.lastInnerClass || '';
        const ota = utolso && utolso[0] > QS ? `${Math.floor(utolso[0] / 12)} óta` : '';
        const nyilik = allomasElet(st).find(a => a[0] > Q && a[1] === 'open');
        let all;
        if (/never-existed/.test(jelz)) all = allapotSor('#fff', 'Sosem épült meg');
        else if (c === 'building') all = allapotSor('#f08c1a', 'Épül', nyilik ? `megnyitás: ${Math.floor(nyilik[0] / 12)}` : '');
        else if (c === 'closed') all = allapotSor(/brown/.test(jelz) ? '#a0622d' : PIROS, /brown/.test(jelz) ? 'Régi nyomvonalon, bezárva' : 'Bezárva', ota);
        else if (c === 'unknown') all = allapotSor('#a855f7', 'Nyitásának éve ismeretlen');
        else if (/marker-red/.test(jelz)) all = allapotSor(PIROS, 'A vonala bezárt');
        else if (/brown/.test(jelz)) all = allapotSor('#a0622d', 'Régi nyomvonalon');
        else if (/megszunt/.test(jelz)) all = allapotSor('#14191c', 'Megszűnt', 'ismeretlen évben');
        else all = allapotSor(NYITVA, 'Nyitva', ota);
        const vonalak = new Map();
        (sl.segs || []).forEach(o => { const s = getSegmentStatus(o.meta, t); if (!vonalak.has(o.meta.line) || s === 'open') vonalak.set(o.meta.line, s); });
        const lista = [...st.lineNames].map(vonalNevre).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'hu', { numeric: true }));
        const el = (l) => { const s = vonalak.get(l); return s === 'open' || s === 'ghost' ? '' : ' class="nem"'; };
        const f = window.VTT_UI.stationFields(st), baj = (allomasBaj[st.name] || []).filter(e => e.q <= Q);
        return `<h2>${esc(st.name)}</h2>${all}${f.altNames ? `<p>Régi neve: ${esc(f.altNames)}</p>` : ''}
            ${lista.length ? `<ul>${lista.slice(0, 4).map(l => `<li${el(l)}>${vonalFej(l)}</li>`).join('')}${lista.length > 4 ? `<li class="tobb">és még ${lista.length - 4} vonal</li>` : ''}</ul>` : ''}
            ${baj.length ? `<p class="baj"><i></i>${baj.length === 1 ? `Baleset, ${baj[0].y}` : `${baj.length} baleset`}</p>` : ''}${st.coordsInterpolated ? '<p class="hal">A helye becsült.</p>' : ''}`;
    }
    /* Vonal: melyik vonal, melyik szakasza, mi az állapota */
    const VONAL_ALLAPOT = () => ({ closed: [PIROS, 'Bezárva'], removed: [PIROS, 'Felszedett pálya'], replaced: ['#a0622d', 'Régi nyomvonal'], freight: ['#e0b400', 'Csak teherforgalom'], tourist: ['#2f7fe0', 'Turista vagy múzeumi forgalom'], ghost: ['#8fcfab', 'Valószínűleg megszűnt'], unknown: ['#a855f7', 'Nyitásának éve ismeretlen'], busz: ['#f4e3b8', 'Gumivasút: vonat helyett busz'], kulfold: ['#8d969d', 'A mai határon túl'] });
    function vonalKartyaRovid(o) {
        const m = o.meta, l = m.line, t = honapok(), s = getSegmentRenderStatus(m, t), zar = (m.szakaszBezarasok || []).find(c => isClosedInClosureInterval(c, t));
        const ota = (a) => (a !== Infinity && a > 0 ? `${honapEv(a)} óta` : '');
        let all;
        const ks = /^korm-[mf]/.test(s) && kormanyok().szak.get(m.segId);
        if (eredetBe && eredetSzam && eredetMezo !== 'hely') {
            const er = m.szakasz && szakaszEredete(m.szakasz, eredetMezo), ert = m.szakasz && m.szakasz[eredetMezo];
            return `<h2 class="von">${vonalFej(l)}</h2><p>${esc(m.s1.name)} és ${esc(m.s2.name)} között</p>${allapotSor(er ? erSzin(er.split('/')[0]) : '#8b949a', `${EREDET_MEZO[eredetMezo]}: ${esc(ert || 'nincs adat')}`, '')}${er && er !== 'nincs' ? `<p class="hal">${esc(VTT_EREDET.nev(er))}</p>` : ''}`;
        }
        if (ks) all = ['m', 'f'].filter(k => ks[k]).map(k => allapotSor(kormSzin(k), `Bezárva: ${honapEv(ks[k].h)}`, `(${OLDAL[k].nev.replace('ok', '')})${ks[k].ujra ? `, újranyílt: ${honapEv(ks[k].ujra)}` : ''}`)).join('');
        else if (s === 'future' && window.VTT_gumivasut && window.VTT_gumivasut.has(l.key)) all = allapotSor('#8b949a', 'Vasútként sosem épült meg');
        else if (s === 'building' || s === 'future') all = allapotSor(s === 'future' ? '#8b949a' : '#f08c1a', s === 'future' ? 'Még nem épült meg' : 'Épül', m.maxOpen !== Infinity ? `megnyitás: ${honapEv(m.maxOpen)}` : '');
        else if (s === 'political-open') all = allapotSor(NYITVA, 'Megnyitva', String(honapEv(getSegmentTrackOpenMonths(m))));
        else if (s === 'political-electrified') all = allapotSor(NYITVA, 'Villamosítva', String(honapEv(getSegmentElectrifyMonths(m))));
        else if (s === 'political-closed') all = allapotSor(PIROS, 'Bezárva', String(honapEv(getSegmentCloseMonths(m))));
        else if (VONAL_ALLAPOT()[s]) all = allapotSor(...VONAL_ALLAPOT()[s], s === 'removed' ? ota(m.szakaszElbontas) : zar && zar.start ? ota(getAbsoluteMonths(zar.start)) : '');
        else {
            const ujra = (m.szakaszBezarasok || []).map(c => getAbsoluteMonths(c.reopen)).filter(a => a <= t);
            all = allapotSor(NYITVA, 'Járható', ota(Math.max(m.maxOpen, ...ujra))) + (t >= m.maxEl ? `<p class="all"><i class="vill"></i><b>Villamosított</b> ${ota(m.maxEl)}</p>` : '');
        }
        const mas = [...(azonos.get(m.segId) || [])].filter(v => v !== l && kesik(v)).map(v => parseLineNumbers(v.key, v.name).join('/') || nev(v.name));
        const f = forras() && m.szakasz && m.maxOpen !== Infinity ? forras().szakasz(m.szakasz, 'nyitas') : null;
        return `<h2 class="von">${vonalFej(l)}</h2>${all}<p>${esc(m.s1.name)} és ${esc(m.s2.name)} között</p>${mas.length ? `<p>Ugyanezen a pályán: ${esc(mas.join(', '))}</p>` : ''}${f ? `<p class="hal">${f.bizonytalan ? 'A nyitás dátuma becsült vagy bizonytalan.' : `A nyitás forrása: ${esc(f.lista.map(x => x.nev).slice(-1)[0] || 'nincs feljegyezve')}`}</p>` : ''}`;
    }
    const bajKartya = (e) => `<h2>${esc(e.t)}</h2><p>${datum(e)}${aldozat(e).length ? `, ${aldozat(e).map(a => a.join(' ')).join(', ').toLowerCase()}` : ''}</p>${e.x ? '' : '<p class="hal">Még nincs leírás róla.</p>'}`;
    /* A fő szkript hosszú buborékai helyett (telefonon azok maradnak) */
    window.updateSegmentTooltip = (o, status) => { o.lastStatus = status; };
    function kartyakRa() {
        azonos = new Map();
        segmentLayers.forEach(o => {
            const id = o.meta.segId; if (!azonos.has(id)) azonos.set(id, new Set()); azonos.get(id).add(o.meta.line);
            const mutat = (e) => {
                const kulcs = `v${o.meta.line.key}|${id}|${Q}`;
                if (kulcs !== kartyaKulcs) fenyBe(o.meta.line);
                kartya(kulcs, () => vonalKartyaRovid(o), { eger: e.containerPoint });
            };
            o.baseLine.unbindTooltip().on('mouseover mousemove', mutat).on('mouseout', () => kartyaEl()).on('click', () => kartyaEl(true));
        });
        stationLayers.forEach(sl => {
            sl.marker.unbindTooltip().off('mouseover mouseout tooltipopen')
                .on('mouseover', () => { fenyBe(null); kartya(`a${sl.station.name}|${Q}`, () => allomasKartya(sl), { pont: sl.station.coords, tav: 14 }); })
                .on('mouseout', () => kartyaEl()).on('click', () => kartyaEl(true));
        });
    }

    /* ========== Panel: Történet ========== */
    const tenyek = (l) => `<div class="tn">${l.map(([v, t]) => `<div><b>${v}</b>${t}</div>`).join('')}</div>`;
    const aldozat = (e) => [e.halott != null && [e.halott || 'Nincs', 'halálos áldozat'], e.serult && [e.serult, 'sérült']].filter(Boolean);
    const tomb = (e) => (e.g ? (aldozat(e).length ? `<div class="n baleset">${aldozat(e).map(([v, t]) => `<div><b>${v}</b>${t}</div>`).join('')}</div>` : NINCSKEP) : `<div class="n ${esc(e.k)}">${esc(e.b)}</div>`);
    /* a letöltött képek a kepek mappából jönnek, a többi közvetlenül a Wikimedia Commonsról */
    const kepCim = (k) => k.helyi || `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(k.fajl)}?width=960`;
    const foto = (e) => (e.kep ? `<figure class="ph" data-e="${e.i}"><img src="${esc(kepCim(e.kep))}" alt="${esc(e.kep.felirat || e.t)}"><figcaption>${e.kep.felirat ? esc(e.kep.felirat) + '. ' : ''}Kép: ${esc(e.kep.szerzo || 'ismeretlen')}, <a href="${esc(e.kep.link)}" target="_blank" rel="noopener">${/public domain/i.test(e.kep.licenc) ? 'közkincs' : esc(e.kep.licenc)}</a></figcaption></figure>` : tomb(e));
    /* Forrásjel: „i” minden dátumnál és helynél, „?” is, ha az adat becsült vagy ismeretlen eredetű. A buborékot a forrasBuborek rajzolja. */
    const forrasJel = (f) => (f ? `<button type="button" class="fj${f.bizonytalan ? ' biz' : ''}" data-f="${esc(JSON.stringify(f))}" aria-label="${f.bizonytalan ? 'Becsült vagy bizonytalan adat. ' : ''}Honnan származik?">${f.bizonytalan ? '<i>?</i>' : ''}<i>i</i></button>` : '');
    const forras = () => (window.VTT_SOROK ? window.VTT_FORRAS : null);   // az adattáblák a felület után töltődnek be
    const esemenyForras = (e) => ({ szoveg: e.src.length ? '' : 'Csak a balesetek listájában szerepel, külön forrás nincs feljegyezve hozzá.', lista: e.src.map(f => ({ nev: f.nev, url: f.url || '' })), bizonytalan: !e.src.length });
    const allomasHelye = (st, id) => forras() && forras().hely(id || (([...st.lineNames].map(vonalNevre).filter(Boolean).flatMap(l => l.stations).find(s => s.name === st.name)) || {}).allomasId, st.coordsInterpolated);
    const helyForras = (e) => { const st = e.allomas && stationsMap.get(e.allomas); return st && hasValidCoords(st.coords) ? allomasHelye(st) : { szoveg: 'Közelítő pont a térképen, a pontos helynek nincs feljegyzett forrása.', lista: [], bizonytalan: true }; };
    const forrasok = (e) => (e.src.length ? `<p class="src">Forrás: ${e.src.map(f => (f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nev)}</a>` : esc(f.nev))).join(' · ')}</p>` : '');
    /* a baleset helyére vivő gomb: az állomás (vagy ha az nincs a térképen, a helyszín) */
    const helyGomb = (e) => (e.allomas && stationsMap.has(e.allomas) ? `<button type="button" class="hely" data-s="${esc(e.allomas)}">${TU}<span>${esc(e.allomas)}<small>Az állomás és a vonala</small></span></button>`
        : e.g && hol(e) ? `<button type="button" class="hely" data-hol="${e.i}">${TU}<span>${esc(e.n || 'Helyszín')}<small>A helyszín a térképen</small></span></button>` : '');
    const leiras = (e, szammal) => `<p>${esc(e.x) || 'Erről még nincs leírás, csak annyit tudunk, hol és mikor történt.'}</p>${szammal && e.g && aldozat(e).length ? tenyek(aldozat(e)) : ''}${e.k === 'bezaras' ? '<div class="chs"><button type="button" data-act="osszevet">MSZP és Fidesz: bezárások összevetése</button></div>' : ''}${helyGomb(e) ? `<div class="hs2">${helyGomb(e)}${forrasJel(helyForras(e))}</div>` : ''}${forrasok(e)}`;
    /* ha egy kép nem töltődik be, a helyére az esemény kiemelt száma kerül */
    $('pn').addEventListener('error', (o) => { const f = o.target.closest && o.target.closest('.ph'); if (f) f.outerHTML = f.dataset.e ? tomb(E[f.dataset.e]) : ''; }, true);

    /* Nyitókép: egy mondat és egy nagy gomb, semmi más */
    function nyitokep(p) {
        const k = E.find(e => e.id === 'e02');
        p.innerHTML = `${k ? foto(k) : ''}<h3>180 év vasúttörténete egy térképen</h3><p>Nézd végig, hogyan épült ki, és mi tűnt el a magyar vasútból 1846-tól máig.</p>
            <button type="button" class="nagy" data-act="tura">${LEJATSZ}Lejátszás</button>`;
    }
    /* Amíg az első esemény meg nem történt, ez a kártya mesél: nincs üres panel */
    function elozmeny(p) {
        p.innerHTML = `<h3>Még nincs gőzvasút Magyarországon</h3><p>Nyugat-Európában már járnak a gőzmozdonyok, nálunk még lovak és szekerek viszik az árut és az utasokat.</p><p>1846 nyarán indul az első magyar gőzvasút, Pest és Vác között. Innentől nézheted, hogyan nőtt tovább a hálózat.</p>
            <div class="ft"><div class="nv"><button type="button" disabled>‹ Előző esemény</button><button type="button" data-e="${tortenelem[0].i}">Következő esemény ›</button></div></div>`;
    }
    function tortenet(p) {
        if (kezdo) return nyitokep(p);
        const e = aktualis(), T = tortenelem;
        if (e && !ek && T[0] === e && e.id === 'e01' && e.q > Q) return elozmeny(p);
        if (!e) { p.innerHTML = '<p>Minden eseménytípus ki van kapcsolva.</p><button type="button" class="nagy" data-act="mind">Mutasd mindet</button>'; return; }
        const i = T.indexOf(e), k = i >= 0 ? i : T.findIndex(a => a.q >= e.q);
        const elozo = T[(k < 0 ? T.length : k) - 1], kov = k < 0 ? null : T[i >= 0 ? k + 1 : k], evi = latszo(JELOLT).filter(a => a.y === e.y).sort((a, b) => a.q - b.q);   // az egész év, így léptetéskor semmi nem mozdul el
        const leptet = (o, t) => `<button type="button" ${o ? `data-e="${o.i}" title="${o.y}: ${esc(o.t)}"` : 'disabled'}>${t}</button>`;
        p.innerHTML = `${foto(e)}<div class="yr"><b>${friss(e) ? '' : e.q > Q ? 'Az első esemény: ' : 'Legutóbb: '}${datum(e)}${forrasJel(esemenyForras(e))}</b><span>${TIPUS[sor(e)][tipus(e)] || 'Veszélyeztetés'}</span></div><h3>${esc(e.t)}</h3>${leiras(e, !!e.kep)}${e.id === 'e23' && Q >= TRIANON - 1 && !NYUGODT && !D3.be() ? '<div class="chs" style="margin-bottom:14px"><button type="button" data-act="trianon">Nézd meg újra a vágást</button></div>' : ''}
            ${evi.length > 1 ? `<div class="evi"><h4>${e.y} eseményei</h4>${evi.map(a => `<button type="button" class="ev" data-e="${a.i}" title="${esc(a.t)}"${a === e ? ' aria-current="true"' : ''}><i class="${a.g ? 'di' : 'do'}"></i><span>${esc(a.t)}</span></button>`).join('')}</div>` : ''}
            <div class="ft"><div class="nv">${leptet(elozo, '‹ Előző esemény')}${leptet(kov, 'Következő esemény ›')}</div></div>`;
    }

    /* ========== Panel: Balesetek ========== */
    const CSOPORT = [['', 'Mind'], ['vonat', 'Vonat'], ['busz', 'Busz átjáróban'], ['merenylet', 'Merénylet'], ['egyeb', 'Bánya, villamos'], ['veszelyeztetes', 'Veszélyeztetés']];
    function balesetek(p) {
        const l = listazott(), mx = Math.max(...l.map(e => e.halott || 0), 1);
        p.innerHTML = `<div class="chs fl">${CSOPORT.map(([k, t]) => `<button type="button" data-g="${k}" aria-pressed="${csoport === k}">${t}</button>`).join('')}</div>
            <p>${l.length} eset a magyar Wikipédia listája és Frisnyák Zsuzsa krónikája alapján. A sáv a halálos áldozatok számát mutatja, a szürkékről még nincs leírás.</p>`
            + l.map(e => `<div class="ac${e === ek ? ' on' : ''}${e.x ? '' : ' no'}"><button type="button" data-e="${e.i}" aria-expanded="${e === ek}"><b>${e.y}</b><span>${esc(e.n)}</span><i><u style="width:${(e.halott || 0) / mx * 100}%"></u></i><em>${e.halott != null ? e.halott : ''}</em></button>${e === ek ? `<div class="in">${e.kep ? foto(e) : ''}<p class="hs">${datum(e)}${forrasJel(esemenyForras(e))}</p>${leiras(e, true)}</div>` : ''}</div>`).join('');
    }

    /* ========== Panel: Adatbázis ========== */
    const allSzin = (a) => ({ building: szintev ? '#fff' : '#ffa63d', open: ZOLD, closed: PIROS_TOMPA, unknown: '#b978ff' })[a];
    /* Egy állomás állapotváltásai hónapra pontosan: [[Q, állapot], …] */
    const allomasTar = new Map();
    function allomasElet(st) {
        let t = allomasTar.get(st.name);
        if (t) return t;
        t = [];
        const G = (q) => getStationStatus(st, q + 1).status;
        let elozoVeg = 'none', utolso = 'none';
        for (let y = A; y <= B; y++) {
            const veg = G(y * 12 + 11);
            if (veg !== elozoVeg) for (let q = y * 12; q < y * 12 + 12; q++) { const s = G(q); if (s !== utolso) { t.push([q, s]); utolso = s; } }
            elozoVeg = veg;
        }
        allomasTar.set(st.name, t);
        return t;
    }
    const tengely = (x, w, y) => { x.fillStyle = SZOVEG; x.font = '600 13px ' + BETU; [1850, 1900, 1950, 2000].forEach(v => x.fillText(v, (v - A) / EVEK * w, y)); };
    function allomasSav(st, c) {
        const w = c.clientWidth || 380, H = 14, x = vaszon(c, w, H + 20), u = (q) => (q / 12 - A) / EVEK * w, t = allomasElet(st);
        x.fillStyle = '#20272c'; x.fillRect(0, 0, w, H);
        t.forEach(([q, s], i) => { if (allSzin(s)) { x.fillStyle = allSzin(s); const v = t[i + 1] ? t[i + 1][0] : (B + 1) * 12; x.fillRect(u(q), 0, u(v) - u(q), H); } });
        x.fillStyle = '#fff'; x.fillRect(u(Q) - 1, 0, 2, H);
        tengely(x, w, H + 17);
    }
    /* Egy vonal élete: évente mennyi volt járható, villamosított, bezárt */
    function vonalSav(l, c, h, feliratos) {
        const w = c.clientWidth || 120, x = vaszon(c, w, h), H = h - (feliratos ? 20 : 0), s = vonalLista(l), km = vonalKm(l) || 1;
        x.fillStyle = '#20272c'; x.fillRect(0, 0, w, H);
        for (let i = 0; i < EVEK; i++) {
            const k = [0, 0, 0];
            for (const a of s) { const v = a.s[i]; if (v === 2) k[0] += a.km; else if (v === 1 || v === 4) k[1] += a.km; else if (v === 3) k[2] += a.km; }
            let u = H;
            [[k[0], VILAGOS], [k[1], ZOLD], [k[2], PIROS_TOMPA]].forEach(([v, szin]) => { const q = v / km * H; x.fillStyle = szin; x.fillRect(i / EVEK * w, u - q, w / EVEK + .6, q); u -= q; });
        }
        x.fillStyle = '#fff'; x.fillRect((Q / 12 - A) / EVEK * w - 1, 0, 2, H);
        if (feliratos) tengely(x, w, h - 3);
    }
    /* a vonal kora: az az év, amikorra a hossza nagyobb része megnyílt (egy közös kezdőszakasz így nem teszi régebbivé) */
    function vonalEv(l) {
        const km = vonalKm(l), nyit = vonalLista(l).map(a => [a.s.findIndex(v => v && v !== 5), a.km]).filter(a => a[0] >= 0).sort((a, b) => a[0] - b[0]);
        let ossz = 0;
        for (const [i, k] of nyit) if ((ossz += k) >= km / 2) return A + i;
        return null;
    }
    let keresoTar = null;
    const kereso = () => keresoTar || (keresoTar = {
        all: [...stationsMap.values()].filter(st => hasValidCoords(st.coords)).map(st => ({ st, n: fold(st.name), r: fold(window.VTT_UI.stationFields(st).altNames), f: isImportantStation(st) ? 1 : 0 })),
        von: linesData.map(l => ({ l, n: fold(nev(l.name) + ' ' + l.name + ' ' + (l.wikiName || '')), km: vonalKm(l), hazai: vonalLista(l).some(a => !kulsoSzakasz(a.meta)), abc: vonalNev(l)[1], ev: vonalEv(l) })).sort((a, b) => b.km - a.km)
    });
    const kesik = (l) => (!mapDisplayFilters.onlyHungary.show || isLineInHungary(l)) && narrowFilterAllowsLine(l);
    const allomasTalalat = (f) => kereso().all.filter(o => o.n.includes(f) || o.r.includes(f)).sort((x, y) => y.n.startsWith(f) - x.n.startsWith(f) || y.f - x.f).map(o => o.st);
    const vonalTalalat = (f) => kereso().von.filter(o => o.n.includes(f) && (!vagva() || o.km > 0));
    const REND = { hossz: ['Leghosszabb elöl', () => 0], ido: ['Időrend', (a, b) => (a.ev || 9999) - (b.ev || 9999)], abc: ['ABC', (a, b) => a.abc.localeCompare(b.abc, 'hu')] };
    const hossz = (l) => { const k = vonalKm(l); return (k < 1 ? k.toFixed(1).replace('.', ',') : Math.round(k)) + ' km'; };
    let talalatok = [], rend = 'hossz';
    function lista() {
        if (!$('ls') || !linesData.length) return;
        const f = fold(keres).trim(), kozel = kozelben() && !f, hat = map.getBounds(), K = kereso(), t = honapok();
        const a = f ? allomasTalalat(f) : (kozel ? K.all.filter(o => hat.contains(o.st.coords) && shouldShowStationOnMap(o.st, t)).sort((x, y) => y.f - x.f) : []).map(o => o.st);
        const lat = kozel ? new Set(segmentLayers.filter(s => s.visible && hat.intersects(s.baseLine.getBounds())).map(s => s.meta.line)) : null;
        const v = f ? vonalTalalat(f) : K.von.filter(o => (kozel ? lat.has(o.l) : kesik(o.l) && (!vagva() || o.hazai)));
        talalatok = v.slice().sort(REND[rend][1]).map(o => o.l);
        const evek2 = new Map(v.map(o => [o.l, o.ev]));
        const hol2 = kozel ? ' a térkép látható részén' : '';
        $('ls').innerHTML = (a.length ? `<h4>${a.length} állomás${hol2}</h4><div class="chs">${a.slice(0, 14).map(s => `<button type="button" data-s="${esc(s.name)}">${esc(s.name)}</button>`).join('')}</div>${a.length > 14 ? `<p class="s">Még ${a.length - 14}. ${f ? 'Írj be több betűt a szűkítéshez.' : 'Közelíts tovább a szűkítéshez.'}</p>` : ''}` : '')
            + (talalatok.length ? `<h4>${talalatok.length} vonal${hol2}</h4>${rend === 'ido' ? '<p class="s">Az évszám azt mutatja, mikorra nyílt meg a vonal nagyobb része.</p>' : ''}${talalatok.map((l, i) => `<button type="button" class="ln" data-l="${esc(l.key)}"><span class="vn">${vonalFej(l)}</span><canvas data-i="${i}"></canvas><span>${rend === 'ido' ? evek2.get(l) || '?' : hossz(l)}</span></button>`).join('')}` : '')
            || '<p>Nincs találat. Próbálj egy állomásnevet vagy vonalszámot.</p>';
        const cs = $('ls').querySelectorAll('.ln canvas');
        if (savFigyelo) savFigyelo.disconnect();
        savFigyelo = new IntersectionObserver((es) => es.forEach(o => { if (o.isIntersecting) { vonalSav(talalatok[o.target.dataset.i], o.target, 26); savFigyelo.unobserve(o.target); } }), { root: $('pn'), rootMargin: '200px' });
        cs.forEach(c => savFigyelo.observe(c));
    }
    let savFigyelo = null;
    function halozat(p) {
        p.innerHTML = '<input id="f-q" type="search" placeholder="Állomás vagy vonal keresése, régi néven is" aria-label="Állomás vagy vonal keresése" autocomplete="off">'
            + `<div class="rend" role="group" aria-label="Vonalak rendezése">${Object.entries(REND).map(([k, r]) => `<button type="button" data-r="${k}" aria-pressed="${k === rend}">${r[0]}</button>`).join('')}</div><div id="f-ls"></div>`;
        $('q').value = keres;
        $('q').addEventListener('input', (e) => { keres = e.target.value; lista(); });
        $('q').addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { keres = ''; e.target.value = ''; lista(); e.stopPropagation(); }
            else if (e.key === 'Enter') { const b = $('ls').querySelector('button'); if (b) b.click(); }
        });
        lista();
    }
    /* Kereső a térkép fölött: az Adatbázis keresőjének gyors változata; a teljes lista onnan egy kattintás */
    function terkepKereso() {
        const f = fold($('tq').value).trim(), a = f ? allomasTalalat(f) : [], v = f ? vonalTalalat(f) : [], tobb = a.length + v.length;
        $('tr').hidden = !f;
        if (!f) return;
        $('tr').innerHTML = tobb ? a.slice(0, 5).map(s => `<button type="button" data-s="${esc(s.name)}"><i></i><span>${esc(s.name)}</span></button>`).join('')
            + v.slice(0, 4).map(o => `<button type="button" data-l="${esc(o.l.key)}">${vonalFej(o.l)}</button>`).join('')
            + (tobb > Math.min(5, a.length) + Math.min(4, v.length) ? `<button type="button" class="mind" data-mind="1">Mind a ${tobb} találat az adatbázisban</button>` : '')
            : '<p>Nincs találat. Próbálj egy állomásnevet vagy vonalszámot.</p>';
    }
    $('tq').addEventListener('input', terkepKereso);
    $('tq').addEventListener('focus', terkepKereso);
    $('tk').addEventListener('focusout', (e) => { if (!$('tk').contains(e.relatedTarget)) $('tr').hidden = true; });
    $('tk').addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });      // a mező fókusza ne vesszen el kattintás előtt
    $('tk').addEventListener('keydown', (e) => {
        const b = [...$('tr').querySelectorAll('button')], i = b.indexOf(document.activeElement);
        if (e.key === 'Escape') { $('tq').value = ''; $('tr').hidden = true; $('tq').blur(); e.stopPropagation(); }
        else if (e.key === 'Enter' && e.target === $('tq')) { if (b[0]) b[0].click(); }
        else if (e.key === 'ArrowDown' && b.length) { e.preventDefault(); b[Math.min(b.length - 1, i + 1)].focus(); }
        else if (e.key === 'ArrowUp' && b.length) { e.preventDefault(); (i > 0 ? b[i - 1] : $('tq')).focus(); }
    });
    $('tr').addEventListener('click', (e) => {
        const b = e.target.closest('button'), d = b && b.dataset;
        if (!b) return;
        if (d.mind) { keres = $('tq').value; clearMapSelection(); $('tabs').querySelector('[data-t=l]').click(); }
        else if (d.s) valasztAllomas(stationsMap.get(d.s), true);
        else { selectedStationName = null; valasztVonal(linesByKey.get(d.l), true); }
        $('tq').value = ''; $('tr').hidden = true; $('tq').blur(); if (b === document.activeElement) b.blur();
    });
    /* A vonal kártyája; a kijelölt állomás helyben nyílik ki */
    const adatLista = (sorok) => `<dl>${sorok.map(([k, v, c, j]) => `<dt class="${c || ''}">${esc(k)}</dt><dd>${esc(v)}${j || ''}</dd>`).join('')}</dl>`;
    function allomasReszlet(st, l) {
        const f = window.VTT_UI.stationFields(st), d = window.VTT_UI.stationDates(st.perLine.get(l.key) || [...st.perLine.values()][0] || {});
        const mas = [...st.lineNames].filter(n => n !== l.name).map(vonalNevre).filter(Boolean);
        const wiki = st.wikiCikk ? 'https://hu.wikipedia.org/wiki/' + encodeURIComponent(st.wikiCikk.replace(/ /g, '_')) : '', src = /^https?:\/\//.test(st.forrasLink || '') ? st.forrasLink : '';
        /* sorrend: kép, adatok egy táblában, életút, megjegyzés, mi történt itt, hová lehet továbbmenni, forrás */
        const jegyzet = f.notes.map(n => n.split('; ').filter(x => !/^(hely[ :]|az egymásra eső)/.test(x)).join('; ')).filter(Boolean);   // a hely eredetét már a forrásjel mondja el
        const itt = l.stations.find(s => s.name === st.name) || {}, FAJTA = { 'c-build': 'epites', 'c-open': 'nyitas', 'c-close': 'bezaras' };
        const jel = (o) => (forras() && o[3] ? forrasJel(forras().allomasDatum(itt, l.key, o[1] === 'Újranyitás' ? 'bezaras' : FAJTA[o[0]], o[3])) : '');
        const adatok = [...d.map(o => [o[1], szepDatum(o[2]) || '–', o[0], jel(o)]), hasValidCoords(st.coords) && ['Helye', (st.eredetiHely || st.coords).map(c => c.toFixed(4) + '°').join(', '), '', forrasJel(allomasHelye(st, itt.allomasId))], f.tipus && ['Típusa', f.tipus], f.altNames && ['Régi nevei', f.altNames]].filter(Boolean);
        return `<div class="in"><figure class="foto"${st.wikiCikk ? ` id="f-foto" data-title="${esc(st.wikiCikk)}"` : ''}>${NINCSKEP}</figure>
            ${adatok.length ? adatLista(adatok) : ''}<canvas id="f-sf"></canvas>
            ${jegyzet.length ? `<p class="mj">${jegyzet.map(esc).join('<br>')}</p>` : ''}
            ${(allomasBaj[st.name] || []).length ? `<h5>Itt történt</h5>${allomasBaj[st.name].map(e => `<button type="button" class="ev" data-e="${e.i}"><i class="di"></i><span>${e.y}: ${esc(e.t)}</span></button>`).join('')}` : ''}
            ${mas.length ? `<h5>Más vonalak ugyanitt</h5>${mas.map(m => `<button type="button" class="vn" data-l="${esc(m.key)}">${vonalFej(m)}</button>`).join('')}` : ''}
            <p class="src">${src ? `<a href="${esc(src)}" target="_blank" rel="noopener">Képek és adatok: vasutallomasok.hu</a>` : ''}${wiki ? `<a href="${esc(wiki)}" target="_blank" rel="noopener">Wikipédia</a>` : ''}</p></div>`;
    }
    function vonalKartya(p) {
        const l = vonalNevre(selectedLineName), kulso = vonalLista(l).every(a => kulsoSzakasz(a.meta)), gumi = window.VTT_gumivasut && window.VTT_gumivasut.get(l.key), allk = l.stations.filter(s => !vagva() || kulso || isStationInHungary(s) || s.name === selectedStationName);
        const t = honapok(), k = { open: 0, elec: 0 }, km = vonalKm(l) || 1;
        vonalLista(l).forEach(a => { const s = getSegmentStatus(a.meta, t); if (s === 'open' || s === 'ghost') { k.open += a.km; if (t >= a.meta.maxEl) k.elec += a.km; } });
        const elso = l.stations.reduce((a, s) => getEarliestDate(a, s.openDate), null), utolso = l.summary.oObj, tobb = elso && utolso && getAbsoluteMonths(elso) < getAbsoluteMonths(utolso);
        const datumok = [[l.summary.bObj, 'Építés kezdete', 'c-build', 'epites_kezdete'], tobb && [elso, 'Első szakasz megnyitása', 'c-open', 'nyitas'], [utolso, gumi ? 'A buszjárat indulása' : tobb ? 'Utolsó szakasz megnyitása' : 'Megnyitás', 'c-open', 'nyitas']]
            .filter(o => o && o[0]).map(([d, k, c, mezo]) => [k, szepDatum(formatTooltipDate(d)), c, forras() ? forrasJel(forras().vonalDatum(l.key, mezo, d)) : '']);
        const zar = gumi && (segmentLayers.find(o => o.meta.line === l) || { meta: {} }).meta, vege = zar && (zar.szakaszBezarasok || [])[0];
        if (vege) datumok.push(['A MÁV-járat vége', szepDatum(formatTooltipDate(vege.start)), 'c-close', forras() ? forrasJel(forras().szakasz(zar.szakasz, 'bezarasok')) : '']);
        /* Minden további státuszváltás, ami az adatbázisban van: villamosítás, zárás és újranyitás, csak teher, turista, felszedés.
           A szakaszok adataiból gyűjtjük; ami nincs az adatban, azt nem írjuk ki. */
        const valtasok = [];
        if (!gumi) {
            const szak = vonalLista(l).filter(a => !a.meta.isBridge), ossz = szak.reduce((n, a) => n + a.km, 0) || 1;
            const dObj = (m) => (m === Infinity || m == null ? null : { year: Math.floor((m - 1) / 12), month: (m - 1) % 12 + 1 });
            const km = (x) => (x / ossz > .97 ? '' : ` (a vonal ${Math.round(x)} km-én)`);
            const ido = (d) => szepDatum(formatTooltipDate(d));
            const csopor = (kulcs, mind) => { const g = new Map(); szak.forEach(a => mind(a.meta).forEach(c => { const k = kulcs(c); const o = g.get(k) || { c, km: 0 }; o.km += a.km; g.set(k, o); })); return [...g.values()]; };
            const abs = (d) => getAbsoluteMonths(d);
            const el = szak.map(a => a.meta.maxEl).filter(m => m !== Infinity && m != null);
            if (el.length) { const a = dObj(Math.min(...el)), b = dObj(Math.max(...el)), x = szak.filter(q => q.meta.maxEl !== Infinity && q.meta.maxEl != null).reduce((n, q) => n + q.km, 0); valtasok.push([abs(a), 'Villamosítás', (abs(a) === abs(b) ? ido(a) : `${ido(a)} és ${ido(b)} között, szakaszonként`) + km(x), 'c-elec']); }
            csopor(c => `${abs(c.start)}|${c.reopen ? abs(c.reopen) : ''}|${c.permanent}`, m => m.szakaszBezarasok || []).forEach(({ c, km: x }) => valtasok.push(c.reopen
                ? [abs(c.start), 'Átmenetileg bezárt', `${ido(c.start)} – ${ido(c.reopen)}${km(x)}`, 'c-close']
                : [abs(c.start), 'Bezárták', ido(c.start) + km(x), 'c-close']));
            csopor(c => `${abs(c.start)}|${c.reopen ? abs(c.reopen) : ''}`, m => m.szakaszTeher || []).forEach(({ c, km: x }) => valtasok.push([abs(c.start), 'Csak teherforgalom', (c.reopen ? `${ido(c.start)} – ${ido(c.reopen)}` : `${ido(c.start)} óta`) + km(x), 'c-open']));
            csopor(c => `${abs(c.start)}|${c.reopen ? abs(c.reopen) : ''}`, m => m.szakaszTurisztikai || []).forEach(({ c, km: x }) => valtasok.push([abs(c.start), 'Turisztikai forgalom', (c.reopen ? `${ido(c.start)} – ${ido(c.reopen)}` : `${ido(c.start)} óta`) + km(x), 'c-open']));
            csopor(m => m, m => (m.szakaszElbontas !== Infinity && m.szakaszElbontas != null ? [dObj(m.szakaszElbontas)] : []).map(d => ({ start: d, k: abs(d) }))).forEach(({ c, km: x }) => valtasok.push([abs(c.start), 'Felszedték a pályát', ido(c.start) + km(x), 'c-close']));
            valtasok.sort((a, b) => a[0] - b[0]);
        }
        const wiki = !gumi && l.wikiName && !fold(nev(l.name)).includes(fold(nev(l.wikiName))) ? `<p>Mai neve: ${esc(l.wikiName)}</p>` : '';
        p.innerHTML = `<div class="lh"><button type="button" class="bk" data-act="vissza">‹ Adatbázis</button><h3>${esc(nev(l.name))}</h3></div>
            ${gumi ? tenyek([[Math.round(km) + ' km', 'légvonalban'], ['0 km', 'lefektetett sín']]) : tenyek([[Math.round(km) + ' km', 'hosszú'], [Math.round(k.open / km * 100) + '%', 'járható'], [Math.round(k.elec / km * 100) + '%', 'villamosított']])}${gumi ? `<p>${esc(gumi)}</p>` : ''}
            ${datumok.length ? adatLista(datumok) : ''}${valtasok.length ? `<h5>További változások időrendben</h5>${adatLista(valtasok.slice(0, 12).map(([, k, v, c]) => [k, v, c]))}${valtasok.length > 12 ? `<p class="s">és még ${valtasok.length - 12} eltérő szakasz-dátum</p>` : ''}` : ''}${wiki}${gumi ? '' : '<canvas id="f-lf"></canvas>'}
            <h4>${allk.length} állomás és megálló${allk.length < l.stations.length ? ` <small>(és ${l.stations.length - allk.length} a határon túl)</small>` : ''}</h4><ol class="mt">${allk.map(s => {
                const st = stationsMap.get(s.name);
                if (!st) return `<li class="none"><span>${esc(s.name)}</span></li>`;
                const c = getStationStatus(st, t).status, ny = s.stationOpen || s.openDate, bz = ny && forras() && (forras().allomasDatum(s, l.key, 'nyitas', ny) || {}).bizonytalan, on = s.name === selectedStationName;
                return `<li class="${c}${on ? ' on' : ''}"><button type="button" data-s="${esc(s.name)}" aria-expanded="${on}"><span>${esc(s.name)}</span>${allomasBaj[s.name] ? '<i class="di" title="Baleset történt itt"></i>' : ''}<em>${c === 'closed' ? 'bezárva' : ny ? ny.year + (bz ? '<i class="kj" title="Becsült vagy bizonytalan dátum">?</i>' : '') : ''}</em></button>${on ? allomasReszlet(st, l) : ''}</li>`;
            }).join('')}</ol>`;
        if ($('lf')) vonalSav(l, $('lf'), 70, true);
        const st = selectedStationName && stationsMap.get(selectedStationName);
        if (st && $('sf')) allomasSav(st, $('sf'));
        if (st && $('foto')) $('foto').addEventListener('error', () => setTimeout(() => { if ($('foto')) $('foto').innerHTML = NINCSKEP; }), true);      // elromlott képfájl
        if (st && $('foto')) window.VTT_UI.loadPhoto(st.wikiCikk, $('foto'));
    }

    /* ========== Forrásbuborék: rámutatásra, fókuszra vagy kattintásra; a benne lévő linkekre át lehet vinni az egeret ========== */
    let fkIdo = 0;
    function forrasBuborek(b) {
        clearTimeout(fkIdo);
        const f = b.dataset.f ? JSON.parse(b.dataset.f) : null, k = $('fk');
        k.innerHTML = !f ? `<p>${esc(b.dataset.s)}</p>` : `<b>${f.bizonytalan ? 'Bizonytalan adat' : 'Honnan tudjuk?'}</b>${f.szoveg ? `<p>${esc(f.szoveg)}</p>` : ''}${f.lista.length ? `<ul>${f.lista.map(x => `<li>${/^https?:/.test(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.nev)}</a>` : esc(x.nev)}</li>`).join('')}</ul>` : ''}`;
        k.hidden = false;
        const r = b.getBoundingClientRect(), w = k.offsetWidth, h = k.offsetHeight;
        k.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w + 10)) + 'px';
        k.style.top = (r.top - h - 6 < 8 ? r.bottom + 6 : r.top - h - 6) + 'px';
    }
    const buborekEl = (ido) => { clearTimeout(fkIdo); fkIdo = setTimeout(() => { $('fk').hidden = true; }, ido); };
    const jelnel = (fn) => (e) => { const b = e.target.closest && e.target.closest('.fj'); if (b) fn(b); };
    ['pn', 'ft', 'ko'].forEach(h => {
        ['mouseover', 'focusin', 'click'].forEach(n => $(h).addEventListener(n, jelnel(forrasBuborek)));
        ['mouseout', 'focusout'].forEach(n => $(h).addEventListener(n, jelnel(() => buborekEl(220))));
    });
    $('fk').addEventListener('mouseenter', () => clearTimeout(fkIdo));
    $('fk').addEventListener('mouseleave', () => buborekEl(120));
    ['pn', 'ft'].forEach(h => $(h).addEventListener('scroll', () => buborekEl(0)));
    new MutationObserver(() => buborekEl(0)).observe($('pn'), { childList: true });

    /* ========== Panel: Statisztika ========== */
    const P = (y, w) => (y - A) / (B - A) * w;
    const evek = (x, w, h) => { x.fillStyle = SZOVEG; x.font = '600 13px ' + BETU; x.textAlign = 'left'; [1850, 1900, 1950, 2000].forEach(y => x.fillText(y, P(y, w), h - 3)); };
    function hosszAbra(c) {
        const w = c.clientWidth, h = 230, x = vaszon(c, w, h), H = h - 20, [j, v, z] = adat.net, ossz = (i, n) => (n === 0 ? j[i] + v[i] + z[i] : n === 1 ? j[i] + v[i] : v[i]);
        let mx = 0; for (let i = 0; i < EVEK; i++) mx = Math.max(mx, ossz(i, 0));
        const Y = (e) => H - e / mx * (H - 20);
        [PIROS_TOMPA, ZOLD, VILAGOS].forEach((szin, n) => { x.fillStyle = szin; x.beginPath(); x.moveTo(0, H); for (let i = 0; i < EVEK; i++) x.lineTo(P(A + i, w), Y(ossz(i, n))); x.lineTo(w, H); x.fill(); });
        x.font = '700 14px ' + BETU; x.fillStyle = '#08150e'; x.fillText('Járható', P(1912, w), H - 50);
        x.textAlign = 'right'; x.fillText('Villamosított', w - 6, H - 12);
        const u = 2012 - A; x.fillStyle = '#fff'; x.fillText('Bezárt', P(2016, w), Y(j[u] + v[u] + z[u] / 2) + 5);
        x.fillRect(P(Q / 12, w) - 1, 0, 2, H); evek(x, w, h);
    }
    const evtizedek = () => {
        const D = [];
        for (let d = 1840; d <= B; d += 10) { let a = 0, b = 0; for (let y = d; y < d + 10 && y <= B; y++) { a += adat.uj[y - A] || 0; b += adat.zart[y - A] || 0; } D.push([d, a, b]); }
        return D;
    };
    function evtizedAbra(c) {
        const w = c.clientWidth, h = 230, x = vaszon(c, w, h), D = evtizedek(), ma = Math.max(...D.map(d => d[1])), mb = Math.max(...D.map(d => d[2])), u = w / D.length, k = (h - 60) / (ma + mb), m = 22 + ma * k;
        x.textAlign = 'center'; x.font = '600 13px ' + BETU;
        D.forEach(([d, a, b], i) => {
            x.fillStyle = ZOLD; x.fillRect(i * u + 2, m - a * k, u - 4, a * k); x.fillStyle = PIROS; x.fillRect(i * u + 2, m + 2, u - 4, b * k);
            x.fillStyle = '#fff'; if (a === ma) x.fillText(kerek(a), i * u + u / 2, m - a * k - 6); if (b === mb) x.fillText(kerek(b), i * u + u / 2, m + b * k + 18);
            x.fillStyle = SZOVEG; if (!(i % 3)) x.fillText(d + '-es', Math.max(26, i * u + u / 2), h - 3);
        });
    }
    function savAbra(c, sorok, szin) {
        const w = c.clientWidth, g = 44, x = vaszon(c, w, sorok.length * g), mx = Math.max(...sorok.map(a => a[1]));
        sorok.forEach(([t, v, cimke], i) => {
            x.fillStyle = SZOVEG; x.font = '600 13px ' + BETU; x.fillText(t, 0, i * g + 13);
            const u = v / mx * (w - 130); x.fillStyle = szin; x.fillRect(0, i * g + 19, u, 17);
            x.fillStyle = '#fff'; x.font = '700 14px ' + BETU; x.fillText(cimke, u + 8, i * g + 33);
        });
    }
    function vontatasAbra(c, l) {
        const w = c.clientWidth, x = vaszon(c, w, l.length * 36 + 24), SZIN = ['#b9c0c5', VILAGOS, '#ffb74a'];
        l.forEach((v, i) => {
            const a = P(v.ev, w), b = P(v.vege || B, w); x.fillStyle = SZIN[i % 3]; x.fillRect(a, i * 36, b - a, 30);
            x.fillStyle = SOTET; x.font = '700 14px ' + BETU; x.fillText(`${v.nev[0].toUpperCase() + v.nev.slice(1)}, ${v.ev}${v.vege ? '–' + v.vege : ' óta'}`, a + 10, i * 36 + 20);
        });
        x.fillStyle = '#fff'; x.fillRect(P(Q / 12, w) - 1, 0, 2, l.length * 36 - 6); evek(x, w, l.length * 36 + 24);
    }
    const M = window.VTT_MUTATOK || {};
    const ido = (p) => `${Math.floor(p / 60)} ó ${String(p % 60).padStart(2, '0')} p`;
    const MENETIDO = (M.menetido_budapest_becs || []).map(a => [a.ev + (a.megj ? ', ' + a.megj : ''), a.perc, ido(a.perc)]);
    const SEBESSEG = E.filter(e => e.kmh).map(e => [`${e.y}, ${e.t.replace(/:? ?\d+ km\/h ?/, '')}`, e.kmh, e.kmh + ' km/h']);
    const MOZDONY = (M.mozdonyallomany || []).map(a => [`${a.ev}, ${a.kinek.replace(/ \(.*/, '')} (${a.tipus})`, a.db, a.db.toLocaleString('hu-HU') + ' db']);
    const resz = (r) => (r > .45 ? 'közel a fele' : r > .37 ? 'több mint a harmada' : r > .29 ? 'közel a harmada' : r > .21 ? 'közel a negyede' : `${Math.round(r * 100)}%-a`);
    function szamAbrak() {
        if (!adat || !adat.net || !$('g1')) return;
        hosszAbra($('g1')); evtizedAbra($('g2')); vontatasAbra($('g5'), M.vontatas || []);
    }
    function szamokFul(p) {
        if (!adat || !adat.net) { p.innerHTML = '<p>Az ábrák mindjárt elkészülnek…</p>'; return; }
        const el = Array.from(adat.net[0], (v, i) => v + adat.net[1][i]), cs = el.indexOf(Math.max(...el)), fogy = 1 - el[EVEK - 1] / el[cs], ep = evtizedek().reduce((a, b) => (b[1] > a[1] ? b : a));
        const gy = MENETIDO.length > 1 ? MENETIDO[0][1] / MENETIDO[MENETIDO.length - 1][1] : 0;
        const abra = (cim, al, id) => `<div><h4>${cim}</h4><p>${al}</p><canvas id="f-${id}" role="img" aria-label="${cim}"></canvas></div>`;
        p.innerHTML = '<div class="eossz" id="f-eo"></div><div class="gr">' + abra(`${A + cs}-${rag(A + cs)} volt a leghosszabb, azóta ${resz(fogy)} bezárt`, 'A hálózat hossza a térkép eddigi adatai szerint', 'g1')
            + abra(`Az ${ep[0]}-es évek építettek a legtöbbet`, 'Átadott (fölfelé) és bezárt (lefelé) kilométerek évtizedenként', 'g2')
            + (gy ? abra(`Budapest–Bécs ${gy > 3.6 && gy < 4.6 ? 'negyedannyi' : 'töredék'} idő alatt`, 'Menetidő', 'g3') : '')
            + (SEBESSEG.length ? abra('Milyen gyorsan mentek a próbafutásokon?', 'A gyűjtött próbák legnagyobb mért sebessége', 'g4') : '')
            + abra('Mi húzta a vonatokat?', 'Gőz: a menetrend szerinti személyvonatok végéig, teherben 1987-ig', 'g5')
            + (MOZDONY.length ? abra('Hány mozdony volt?', `Csak a forrásból ismert évek${(M.kocsiallomany || []).map(k => `. ${k.ev}-${rag(k.ev)} ${k.ertek}`).join('')}.`, 'g6') : '') + '</div>';
        eredetAdat().then(() => {
            if (!$('eo')) return;
            const { mind, n, jo } = eredetOssz();
            $('eo').innerHTML = `<h4>Az adatok ${szazalek(jo, n)}-át ellenőrizte eddig szakember</h4><p>${jo.toLocaleString('hu-HU')} a ${n.toLocaleString('hu-HU')} adatból: megnyitás, villamosítás, bezárás, állomások helye</p>${erSav(mind)}<ul>${Object.entries(VTT_EREDET.FAJTAK).map(([k, f]) => `<li><i style="background:${erSzin(k)}"></i>${f.nev} <b>${szazalek(osszeg(mind, k), n)}</b></li>`).join('')}</ul><button type="button" data-act="eredet">Megnézem a térképen</button>`;
        }).catch(() => { /* az ábra nélkül is teljes a fül */ });
        szamAbrak();
        if ($('g3')) savAbra($('g3'), MENETIDO, '#ffb74a');
        if ($('g4')) savAbra($('g4'), SEBESSEG, '#ffb74a');
        if ($('g6')) savAbra($('g6'), MOZDONY, '#b9c0c5');
    }
    /* évszám ragja: 1957-ben, 1960-ban */
    function rag(y) {
        const v = y % 10, t = Math.floor(y / 10) % 10;
        if (v) return [3, 6, 8].includes(v) ? 'ban' : 'ben';
        if (t) return [2, 3, 6, 8].includes(t) ? 'ban' : 'ben';
        return y % 1000 ? 'ban' : 'ben';
    }

    /* ========== Panel vezérlése ========== */
    /* A Történet fülön minden egyszerre látszik: a kép magassága enged, és ha ez kevés, a szöveg is tömörebb lesz */
    function elfer(p) {
        p.classList.remove('tomor', 'suru', 'szuk');
        for (const o of ['tomor', 'suru', 'szuk']) if (p.scrollHeight > p.clientHeight + 1) p.classList.add(o);
    }
    function panel(marad) {
        const p = $('pn'), gorg = p.scrollTop;
        document.querySelectorAll('#f-tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === tab));
        p.className = tab;
        if (tab === 'h') { tortenet(p); elfer(p); if (!marad && !kezdo) { p.classList.add('uj'); } }
        else if (tab === 'd') balesetek(p);
        else if (tab === 's') szamokFul(p);
        else if (selectedLineName && vonalNevre(selectedLineName)) vonalKartya(p);
        else halozat(p);
        if (marad) { p.scrollTop = gorg; return; }
        p.scrollTop = 0;
        const o = p.querySelector('.mt .on, .ac.on');
        if (o) p.scrollTop = o.getBoundingClientRect().top - p.getBoundingClientRect().top - ((p.querySelector('.lh') || {}).offsetHeight || 0) - 60;
    }
    $('tabs').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        megall(); tab = b.dataset.t; kezdo = false; panelKulcs = '';
        if (tab !== 'l') clearMapSelection();
        if (tab === 'l' || tab === 's') ek = null;
        scheduleUpdateMap(true); writeHash();
    });
    $('pn').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b || b.classList.contains('fj')) return;
        const d = b.dataset;
        if (d.act === 'tura' || d.act === 'tovabb') togglePlay();
        else if (d.act === 'megallo') megalloBe(!megallo);
        else if (d.act === 'osszevet') osszevetes(true);
        else if (d.act === 'eredet') eredetNezet(true);
        else if (d.act === 'mind') { kiszurt.clear(); szures(); }
        else if (d.hol) repul(hol(E[d.hol]), 12);
        else if (d.act === 'kereso') { $('tabs').querySelector('[data-t=l]').click(); requestAnimationFrame(() => requestAnimationFrame(() => $('q') && $('q').focus())); }
        else if (d.act === 'trianon') trianon(!kozelben());
        else if (d.act === 'vissza') { clearMapSelection(); panelKulcs = ''; scheduleUpdateMap(true); writeHash(); }
        else if (d.r) { rend = d.r; b.parentNode.querySelectorAll('button').forEach(o => o.setAttribute('aria-pressed', o === b)); lista(); }
        else if (d.g != null) { csoport = d.g; ek = null; panelKulcs = ''; scheduleUpdateMap(true); }
        else if (d.s) {
            if (d.s === selectedStationName) { selectedStationName = null; marad = true; scheduleUpdateMap(true); writeHash(); }
            else if (stationsMap.has(d.s)) valasztAllomas(stationsMap.get(d.s), true);
        } else if (d.l) { const l = linesByKey.get(d.l); if (l) valasztVonal(l, !selectedStationName); }
        else if (d.e) megnyit(E[d.e]);
    });

    /* ========== Bemutató: három lépés az első megnyitáskor, később a „?” gombbal ========== */
    const LEPES = [
        ['mp', 'Görgess a térképen', 'Közelítve megjelennek az állomások. Kattints egy állomásra vagy vonalra, és jobb oldalt látod a történetét.'],
        ['pl', 'Játszd le a történetet', 'A gombbal végigmész az éveken és a vasút történelmi eseményein. Bármikor megállíthatod, és kézzel léptethetsz.'],
        ['me', 'Megálljon az eseményeknél?', 'Alapból megállás nélkül megy. Ha minden eseménynél várakoznál, amíg elolvasod, itt kapcsold be. Megállítva az Előző és Következő gombokkal léptethetsz.']
    ];
    let lepes = -1;
    function bemutato(i, fokusz) {
        lepes = i < LEPES.length ? i : -1;
        $('bk').hidden = $('bm').hidden = lepes < 0;
        if (lepes < 0) { try { localStorage.setItem('vtt-bemutato', 'latta'); } catch (_) { /* nem baj */ } return; }
        const [hol, cim, szoveg] = LEPES[lepes], r = $(hol).getBoundingClientRect(), b = $('bm'), terkep = hol === 'mp', k = terkep ? 0 : 6;
        b.innerHTML = `<h2 id="f-bc">${cim}</h2><p>${szoveg}</p><footer><span>${lepes + 1} / ${LEPES.length}</span>${lepes < LEPES.length - 1 ? '<button type="button" data-b="ki">Kihagyom</button><button type="button" data-b="tovabb" class="fo">Tovább</button>' : '<button type="button" data-b="ki" class="fo">Értem</button>'}</footer>`;
        Object.assign($('bk').style, { left: r.left - k + 'px', top: r.top - k + 'px', width: r.width + 2 * k + 'px', height: r.height + 2 * k + 'px', borderRadius: terkep ? 0 : '14px' });
        b.classList.toggle('nyil', !terkep);
        b.style.left = (terkep ? r.left + (r.width - b.offsetWidth) / 2 : r.left) + 'px';
        b.style.top = (terkep ? r.top + (r.height - b.offsetHeight) / 2 : r.top - b.offsetHeight - 20) + 'px';
        if (fokusz) b.querySelector('.fo').focus({ preventScroll: true });
    }
    $('bm').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) bemutato(b.dataset.b === 'ki' ? LEPES.length : lepes + 1, true); });
    $('su').addEventListener('click', () => bemutato(0, true));
    $('pl').addEventListener('click', () => { if (lepes >= 0) bemutato(lepes === 1 ? 2 : LEPES.length); });      // a kiemelt gomb közben is használható
    $('me').addEventListener('click', () => { if (lepes === 2) bemutato(LEPES.length); });
    window.addEventListener('resize', () => { if (lepes >= 0) bemutato(lepes); });
    let bemutatoVolt = !kezdo;
    try { bemutatoVolt = bemutatoVolt || !!localStorage.getItem('vtt-bemutato'); } catch (_) { /* akkor megmutatjuk */ }

    /* ========== Összehangolás a térképpel ========== */
    let panelKulcs = '', utolsoQ = null, utolsoKij = '', marad = false, keses = 0;
    function frissit() {
        if (!mapLayersBuilt || !linesData.length) return;
        if (!adat || adat.layers !== segmentLayers) ujAdat();
        osszesit();
        const egesz = !D3.be() && (orszagraMegy || eztMutatja(orszagTer()));
        Q = QS + parseInt(slider.value, 10);
        if (ek && ek.q !== Q) ek = null;
        const kij = `${selectedLineName}|${selectedStationName}`;
        if (kij !== utolsoKij) {
            /* kijelölés máshonnan is jöhet (megosztott link) */
            if (selectedLineName || selectedStationName) { tab = 'l'; kezdo = false; ek = null; }
            utolsoKij = kij; allomasGyuru();
        }
        if (!bemutatoVolt) { bemutatoVolt = true; setTimeout(() => { if (kezdo) bemutato(0); }, 600); }
        const ujIdo = Q !== utolsoQ;
        if (eredetBe && (Q !== MA || isPoliticalTimeLocked())) eredetNezet(false);
        if (osszevet && (Q !== MA || isPoliticalTimeLocked())) osszevetes(false);      // az összevetés a mai állapotot mutatja: más dátumnál bezárul
        fejlec(); jelmagyarazat(); balesetJelek(); idovonal(); gomb(); nezet();
        if (VTT_TRIANON.fut() && (Q < TRIANON - 1 || Q > TRIANON + 11 || !tulLatszik())) VTT_TRIANON.megall();
        else if (utolsoQ !== null && utolsoQ < TRIANON - 1 && Q >= TRIANON - 1 && (Q === TRIANON - 1 || Q - utolsoQ <= 12) && trianon(egesz)) { /* a kamerát a végén az animáció viszi a mai országra */ }
        else if (egesz && utolsoQ === null) orszag(false);      // megosztott linkről nyitva a link időpontjához illő országnézet
        else if (egesz && (utolsoQ < TRIANON - 1) !== (Q < TRIANON - 1)) orszag('repul');
        if (ujIdo) { evszak(); if (utolsoQ !== null) atadasok(utolsoQ, Q); }
        utolsoQ = Q;
        const a = tab === 'h' ? aktualis() : ek;
        const kulcs = [tab, tab === 'h' ? (kezdo ? 'nyito' : a ? a.i + '|' + friss(a) : 'ures') : tab === 'l' ? kij : tab === 'd' ? (ek ? ek.i : '') + csoport : ''].join('/');
        if (kulcs !== panelKulcs) { panelKulcs = kulcs; panel(marad); marad = false; }
        else if (ujIdo && tab !== 'h') {
            clearTimeout(keses);
            keses = setTimeout(() => { if (tab === 's') szamAbrak(); else if (tab === 'l' && !selectedLineName) lista(); else if (tab !== 'h') panel(true); }, 60);
        }
    }
    const eredetiUpdateMap = updateMap;
    window.updateMap = function (teljes) { eredetiUpdateMap(teljes); frissit(); D3.frissit(); };

    /* Nyitókép: a mai hálózat; megosztott linknél a link állása érvényes */
    if (kezdo) slider.value = String(Math.min(parseInt(slider.max, 10), MA - QS));
    Q = QS + parseInt(slider.value, 10);
    orszag(false);
    new ResizeObserver(() => { idovonal(); if (panelKulcs) panel(true); }).observe($('mp'));
    if (document.fonts) document.fonts.ready.then(idovonal);
    gomb();
})();
