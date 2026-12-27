/* VTT – a négy adattábla (adatok/*.csv) betöltése a térképbe.
   allomasok, vonalak, vonal_allomasok, szakaszok → a térkép régi, soronkénti formátuma,
   a szakaszok saját dátumai (építés, nyitás, villamosítás, bezárások, elbontás) pedig
   közvetlenül a pályadarabokra kerülnek. Ha a táblák nem tölthetők be, az adatok.js marad. */
(function () {
    'use strict';
    const TABLAK = ['allomasok', 'vonalak', 'vonal_allomasok', 'szakaszok'];
    const szakaszByKey = new Map();   // vonal_szam|honnan_id|hova_id → szakasz sor
    const ures = (v) => v == null || String(v).trim() === '';

    function parse(text) {
        return Papa.parse(text.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true }).data;
    }

    /* Magyarország mai határa (adatok/magyarorszag_hatar.json): a „Csak Magyarország” szűrőhöz */
    let huGyuru = null;
    window.VTT_huBenne = function (lat, lng) {
        if (!huGyuru) return true;   // amíg a határ nem töltődött be, semmit nem szűrünk ki
        let be = false;
        for (let i = 0, j = huGyuru.length - 1; i < huGyuru.length; j = i++) {
            const xi = huGyuru[i][0], yi = huGyuru[i][1], xj = huGyuru[j][0], yj = huGyuru[j][1];
            if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) be = !be;
        }
        return be;
    };

    async function betolt() {
        try {
            const hj = await fetch('adatok/magyarorszag_hatar.json', { cache: 'no-cache' }).then(r => r.json());
            huGyuru = hj.gyuru;
        } catch (e) { console.warn('Magyarország határa nem töltődött be:', e); }
        const szovegek = await Promise.all(TABLAK.map(t =>
            fetch('adatok/' + t + '.csv', { cache: 'no-cache' }).then(r => {
                if (!r.ok) throw new Error(t + '.csv: ' + r.status);
                return r.text();
            })));
        const [allomasok, vonalak, va, szakaszok] = szovegek.map(parse);
        // Kiváltott (régi) nyomvonalak: adatok/kivaltott.csv (nem kötelező); állomások és vonalak, amelyeket új nyomvonal váltott ki
        let kivaltott = [];
        try {
            const r = await fetch('adatok/kivaltott.csv', { cache: 'no-cache' });
            if (r.ok) kivaltott = parse(await r.text());
        } catch (e) { console.warn('kivaltott.csv nem töltődött be:', e); }
        const allomas = new Map(allomasok.map(a => [a.allomas_id, a]));
        const vonalSorrend = new Map(vonalak.map((v, i) => [v.vonal_szam, i]));
        const vonal = new Map(vonalak.map(v => [v.vonal_szam, v]));

        // Az üres építés / nyitás a vonal alapértékét követi (adatok/MODSZERTAN.md 3.2)
        szakaszok.forEach(s => ['epites_kezdete', 'nyitas'].forEach(m => {
            if (ures(s[m]) && vonal.get(s.vonal_szam) && !ures(vonal.get(s.vonal_szam)[m])) {
                s[m] = vonal.get(s.vonal_szam)[m];
                (s.vonalbol = s.vonalbol || {})[m] = true;   // a forrásjelzéshez: nem a szakasz saját adata
            }
        }));

        szakaszByKey.clear();
        const szakaszokVonalon = new Map();
        szakaszok.forEach(s => {
            szakaszByKey.set(s.vonal_szam + '|' + s.honnan_id + '|' + s.hova_id, s);
            szakaszByKey.set(s.vonal_szam + '|' + s.hova_id + '|' + s.honnan_id, s);
            if (!szakaszokVonalon.has(s.vonal_szam)) szakaszokVonalon.set(s.vonal_szam, []);
            szakaszokVonalon.get(s.vonal_szam).push(s);
        });
        // A forrásjelzéshez (vtt-forras.js)
        window.VTT_SOROK = { allomas, vonalon: szakaszokVonalon, vonalAllomas: new Map(va.map(r => [r.vonal_szam + '|' + r.allomas_id, r])) };

        // Kiváltott állomások (név szerint) és szakaszok (a jelölt vonal minden szakasza)
        window.VTT_kivaltottAllomasok = new Set(kivaltott.filter(k => k.tabla === 'allomas' && allomas.get(k.kulcs)).map(k => allomas.get(k.kulcs).nev));
        window.VTT_epulesNelkulAllomasok = new Set(kivaltott.filter(k => k.tabla === 'epules_nelkul_allomas' && allomas.get(k.kulcs)).map(k => allomas.get(k.kulcs).nev));
        // Átugrás (kivaltott.csv, atugras = igen): a régi állomás a váltás után, az új állomás a váltás előtt kimarad a vonal összekötéséből.
        // Váltás ideje: a régi állomás első bezárása, ennek hiányában az új állomás nyitása.
        const elsoDatum = (t) => { const m = String(t || '').match(/^\s*(\d{4}(?:\.\d{1,2}(?:\.\d{1,2})?)?)/); return m ? getAbsoluteMonths(parseCustomDateExt(m[1] + '.')) : Infinity; };
        window.VTT_atugrasok = kivaltott.filter(k => k.tabla === 'allomas' && /^igen$/i.test(k.atugras || '') && allomas.get(k.kulcs)).map(k => {
            const x = allomas.get(k.kulcs), y = ures(k.helyettesito) ? null : allomas.get(k.helyettesito);
            let T = elsoDatum(x.bezarasok);
            if (T === Infinity && y) T = elsoDatum(y.allomas_nyitas);
            return { x: x.allomas_id, y: y ? y.allomas_id : null, T };
        }).filter(p => p.T !== Infinity);

        // Építési jelzés nélküli új szakasz: kulcs = vonalszám|sorrend (a nyitás előtt nem villog „épülőként”)
        kivaltott.filter(k => k.tabla === 'epules_nelkul').forEach(k => {
            const [v, so] = String(k.kulcs).split('|');
            (szakaszokVonalon.get(v) || []).filter(sz => String(sz.sorrend) === so).forEach(sz => { sz.epules_nelkul = 'igen'; });
        });
        kivaltott.filter(k => k.tabla === 'vonal').forEach(k => (szakaszokVonalon.get(k.kulcs) || []).forEach(sz => { sz.kivaltva = 'igen'; }));

        /* Gumivasút (kivaltott.csv, `gumivasut`): meg nem épült vonal, amelyen vasúti díjszabással busz járt. Kulcs → a vonal története.
           `epites_leallt` kulcsa: vonalszám|szakasz sorrendje|az építkezés leállításának dátuma. */
        window.VTT_gumivasut = new Map(kivaltott.filter(k => k.tabla === 'gumivasut').map(k => [k.kulcs, k.megjegyzes]));
        kivaltott.filter(k => k.tabla === 'epites_leallt').forEach(k => {
            const [v, so, mikor] = String(k.kulcs).split('|');
            (szakaszokVonalon.get(v) || []).filter(sz => String(sz.sorrend) === so).forEach(sz => { sz.epites_leallt = mikor; });
        });

        // Dátum nélküli vonal: egyetlen szakaszának sincs nyitási dátuma (alapból rejtett, a „Dátum nélküli vonalak” pipával lila)
        window.VTT_datumNelkuliVonalak = new Set([...vonal.keys()].filter(k =>
            !(szakaszokVonalon.get(k) || []).some(s => !ures(s.nyitas))));

        /* Vonal állapota az állomásaiból (MODSZERTAN: „Vonal állapota az állomásokból”).
           Csak olyan vonalra, amelynek egyetlen szakaszán sincs bezárás/elbontás (a kézzel megadott állapot erősebb).
           szellem = valószínűleg megszűnt: minden (vagy ≥80%) saját állomása megszűnt, vagy a végpont megszűnt és legalább fele;
           resz = részben megszűnt (csak tájékoztatás). */
        window.VTT_vonalAllapot = new Map();
        window.VTT_tablakBetoltve = true;
        // Bizonytalan forrású állomások (AI-val keresett hely): a „Bizonytalan forrású adatok” pipa jelöli ki
        window.VTT_bizonytalanAllomasok = new Set(allomasok.filter(a => /AI által keresett|bizonytalan forrású/.test(a.megjegyzes || '')).map(a => a.nev));
        // Keskeny nyomtávú kisvasút (becsült): a vonalnak van nyomtáv-jelölése (nem normál), és 3xx/4xx számú
        window.VTT_keskenyVonalak = new Set(vonalak.filter(v => !ures(v.nyomtav) && !/^normál/.test(v.nyomtav) && /^[34]/.test(v.vonal_szam)).map(v => v.vonal_szam));
        const vaVonalon = new Map();
        va.slice().sort((x, y) => parseFloat(x.sorrend) - parseFloat(y.sorrend)).forEach(r => {
            if (!vaVonalon.has(r.vonal_szam)) vaVonalon.set(r.vonal_szam, []);
            vaVonalon.get(r.vonal_szam).push(r);
        });
        const vonalakSzama = new Map();
        va.forEach(r => vonalakSzama.set(r.allomas_id, (vonalakSzama.get(r.allomas_id) || 0) + 1));
        const allomasZart = (r) => {
            const a = allomas.get(r.allomas_id) || {};
            return !ures(a.bezarasok) || !ures(r.bezaras_intervallum) || /^megszűnt/.test(a.tipus || '');
        };
        const zarasEv = (r) => {
            const a = allomas.get(r.allomas_id) || {};
            const m = String(a.bezarasok || '').split(';').map(x => (x.match(/(\d{4})/) || [])[1]).filter(Boolean).map(Number);
            return m.length ? Math.max(...m) : null;
        };
        vaVonalon.forEach((sor, vk) => {
            const szs = szakaszokVonalon.get(vk) || [];
            if (!szs.length || szs.some(s => !ures(s.bezarasok) || !ures(s.elbontas))) return;
            const sajat = sor.filter(r => vonalakSzama.get(r.allomas_id) === 1);
            const vizsgalt = sajat.length ? sajat : sor;
            const zartak = vizsgalt.filter(allomasZart);
            if (!zartak.length) return;
            const arany = zartak.length / vizsgalt.length;
            const vegZart = allomasZart(sor[0]) || allomasZart(sor[sor.length - 1]);
            const evek = sor.map(zarasEv).filter(Boolean);
            const ev = evek.length ? Math.max(...evek) : null;
            const szam = zartak.length + ' / ' + vizsgalt.length;
            if (arany >= 0.8 || (vegZart && arany >= 0.5)) {
                window.VTT_vonalAllapot.set(vk, { allapot: 'szellem', ev, ok: szam + ' állomás megszűnt' + (vegZart ? ', köztük a végpont' : '') });
            } else {
                window.VTT_vonalAllapot.set(vk, { allapot: 'resz', ev, ok: szam + ' állomás megszűnt' });
            }
        });

        const rendezett = va.slice().sort((a, b) =>
            ((vonalSorrend.get(a.vonal_szam) ?? 1e9) - (vonalSorrend.get(b.vonal_szam) ?? 1e9))
            || (parseFloat(a.sorrend) - parseFloat(b.sorrend)));

        // Az állomássor a hozzá csatlakozó szakaszok közül a legkorábbi dátumot kapja
        function legkorabbi(vszam, id, mezo) {
            let best = '', bestM = Infinity;
            (szakaszokVonalon.get(vszam) || []).forEach(s => {
                if (s.honnan_id !== id && s.hova_id !== id) return;
                const d = parseCustomDateExt(s[mezo]);
                const m = getAbsoluteMonths(d);
                if (m < bestM) { bestM = m; best = s[mezo]; }
            });
            return best;
        }

        return rendezett.map(r => {
            const a = allomas.get(r.allomas_id) || {};
            const v = vonal.get(r.vonal_szam) || {};
            const bez = [r.bezaras_intervallum, a.bezarasok].filter(x => !ures(x)).join(' | ');
            return {
                vonal_szam: r.vonal_szam,
                vonal_nev: v.vonal_nev || r.vonal_szam,
                vonal_epites: legkorabbi(r.vonal_szam, r.allomas_id, 'epites_kezdete'),
                vonal_nyitas: legkorabbi(r.vonal_szam, r.allomas_id, 'nyitas'),
                vonal_bezaras_intervallum: bez,
                allomas_id: r.allomas_id,
                allomas_nev: a.nev || r.allomas_nev,
                allomas_epites: a.allomas_epites || '',
                allomas_nyitas: r.allomas_nyitas_ezen_a_vonalon || a.allomas_nyitas || '',
                allomas_villamositas: r.villamositas || '',
                alternativ_nyomvonalon: (r.nyomvonal || r.alternativ_nyomvonalon) ? 'igen' : '',
                nyomvonal: String(r.nyomvonal || '').trim(),
                vonal_zar: r.vonal_zar || '',
                allomas_koodrinata_szelesseg: a.szelesseg || '',
                allomas_koodrinata_hosszusag: a.hosszusag || '',
                allomas_koordinata_becsult: a.koordinata_becsult || '',
                allomas_megjegyzes: a.megjegyzes || '',
                allomas_alternativ_nevek: a.alternativ_nevek || '',
                allomas_tipus: a.tipus || '',
                forras_link: a.forras_link || '',
                wikipedia_vonal_szam: v.wikipedia_vonal_szam || '',
                wikipedia_vonal_nev: v.wikipedia_vonal_nev || '',
                wikipedia_allomas_cikk: a.wikipedia_cikk || '',
                wikipedia_vonalok: a.wikipedia_vonalok || '',
                wikipedia_vonal_szamok: a.wikipedia_vonal_szamok || ''
            };
        });
    }

    /* ---------- Nyomvonalak (MODSZERTAN 3.5) ----------
       A fő vonal csak az üres nyomvonalú állomásokon fut végig, egymás után. Minden alternatív
       nyomvonal (pl. „régi”) az üres és a saját nevét viselő állomásokon. Pályadarab csak ott van,
       ahol a szakaszok tábla az állomáspárt ismeri: amit még nem vittek fel, az nem rajzolódik ki. */
    const eredetiParok = getLineSegmentPairs;

    /* Átugrás: a vonal állomássorából időszakonként (korszakonként) kimarad a váltás előtti új, illetve a váltás utáni régi állomás.
       Minden korszak szomszédos aktív állomáspárjából pályadarab lesz; a pár csak a saját korszakaiban látszik (meta.erak).
       Ahol a szakaszok tábla nem ismeri a párt (két kimaradt állomás közti áthidalás), a láncban köztük lévő szakaszokból készül. */
    function atugrasParok(line) {
        const ps = window.VTT_atugrasok;
        if (!ps || !ps.length) return null;
        const st = line.stations;
        const idx = new Map();
        st.forEach((s, i) => { if (s.allomasId) idx.set(s.allomasId, i); });
        const tilt = st.map(() => null);
        const hatarok = new Set();
        ps.forEach(p => {
            if (!idx.has(p.x) || (p.y && !idx.has(p.y))) return;
            tilt[idx.get(p.x)] = [p.T, Infinity];
            if (p.y) tilt[idx.get(p.y)] = [-Infinity, p.T];
            hatarok.add(p.T);
        });
        if (!hatarok.size) return null;
        const hat = [...hatarok].sort((a, b) => a - b);
        const erak = [[-Infinity, hat[0]]].concat(hat.map((h, i) => [h, i + 1 < hat.length ? hat[i + 1] : Infinity]));
        const parok = new Map();   // "i|j" → [korszak, …]
        erak.forEach(([e0, e1]) => {
            const t = e0 === -Infinity ? e1 - 1 : e0;
            let elozo = -1;
            st.forEach((s, i) => {
                if (tilt[i] && t >= tilt[i][0] && t < tilt[i][1]) return;
                if (elozo >= 0) {
                    const k = elozo + '|' + i;
                    if (!parok.has(k)) parok.set(k, []);
                    parok.get(k).push([e0, e1]);
                }
                elozo = i;
            });
        });
        const lista = [];
        const erakKulcs = new Map();
        parok.forEach((ervek, k) => {
            const [i, j] = k.split('|').map(Number);
            const a = st[i], b = st[j];
            if (!a.allomasId || !b.allomasId) return;
            let kulcs = line.key + '|' + a.allomasId + '|' + b.allomasId;
            if (!szakaszByKey.has(kulcs)) {
                // áthidalás: a lánc köztes szakaszaiból (nyitás: a legkésőbbi, a többi az első szakaszé)
                const sorok = [];
                for (let m = i; m < j; m++) {
                    const r = szakaszByKey.get(line.key + '|' + st[m].allomasId + '|' + st[m + 1].allomasId);
                    if (r) sorok.push(r);
                }
                if (!sorok.length) return;
                let nyit = sorok[0];
                sorok.forEach(r => { if (getAbsoluteMonths(parseCustomDateExt(r.nyitas)) > getAbsoluteMonths(parseCustomDateExt(nyit.nyitas))) nyit = r; });
                const uj = Object.assign({}, sorok[0], {
                    honnan_id: a.allomasId, hova_id: b.allomasId, honnan: a.name, hova: b.name,
                    nyitas: nyit.nyitas, bezarasok: '', elbontas: '', teher: '', turisztikai: '', kivaltva: '',
                    megjegyzes: 'áthidalt szakasz (kimaradt állomás: ' + st.slice(i + 1, j).map(x => x.name).join(', ') + ')'
                });
                szakaszByKey.set(kulcs, uj);
                szakaszByKey.set(line.key + '|' + b.allomasId + '|' + a.allomasId, uj);
            }
            // minden korszakban jelen van: nincs időkorlát
            const mind = ervek.length === erak.length;
            erakKulcs.set(a.allomasId + '|' + b.allomasId, mind ? null : ervek);
            lista.push([i, j]);
        });
        line._parEra = erakKulcs;
        return lista;
    }

    window.getLineSegmentPairs = function (line) {
        if (!szakaszByKey.size) return eredetiParok(line);
        const atugras = atugrasParok(line);
        if (atugras) return atugras;
        const st = line.stations;
        const parok = [];
        const latott = new Set();
        const utvonal = (nev) => {
            let elozo = -1;
            st.forEach((s, i) => {
                if (s.nyomvonal && s.nyomvonal !== nev) return;
                if (elozo >= 0) {
                    const a = st[elozo], b = st[i];
                    const kulcs = [a.allomasId || a.name, b.allomasId || b.name].sort().join('|');
                    if (!latott.has(kulcs) && (!a.allomasId || !b.allomasId
                        || szakaszByKey.has(line.key + '|' + a.allomasId + '|' + b.allomasId))) {
                        latott.add(kulcs);
                        parok.push([elozo, i]);
                    }
                }
                elozo = i;
            });
        };
        utvonal('');
        new Set(st.map(s => s.nyomvonal).filter(Boolean)).forEach(utvonal);
        return parok;
    };

    /* ---------- Szakaszszintű adatok a pályadarabokon ---------- */
    const eredetiMeta = buildSegmentMeta;
    window.buildSegmentMeta = function (line, segIndex, s1, s2, extra) {
        const meta = eredetiMeta(line, segIndex, s1, s2, extra);
        if (meta.isBridge || !s1.allomasId || !s2.allomasId) return meta;
        const sz = szakaszByKey.get(line.key + '|' + s1.allomasId + '|' + s2.allomasId);
        if (!sz) return meta;
        meta.szakasz = sz;
        meta.erak = (line._parEra && line._parEra.get(s1.allomasId + '|' + s2.allomasId)) || (line._parEra && line._parEra.get(s2.allomasId + '|' + s1.allomasId)) || null;
        const nyitas = getAbsoluteMonths(parseCustomDateExt(sz.nyitas));
        const epites = getAbsoluteMonths(parseCustomDateExt(sz.epites_kezdete));
        // A szakasztábla a mérvadó: nyitási dátum nélkül a szakasz nem jelenik meg
        meta.maxOpen = nyitas;
        meta.maxBuild = epites !== Infinity ? epites : (nyitas !== Infinity && !sz.epules_nelkul ? nyitas - 12 : Infinity);
        const vill = String(sz.villamositas || '').trim();
        if (/^nem$/i.test(vill)) meta.maxEl = Infinity;
        else if (vill) {
            const el = getAbsoluteMonths(parseCustomDateExt(vill));
            if (el !== Infinity) meta.maxEl = el;
        }
        meta.szakaszBezarasok = parseClosureIntervals(String(sz.bezarasok || ''));
        meta.szakaszElbontas = getAbsoluteMonths(parseCustomDateExt(sz.elbontas));
        // Teher- és turisztikai forgalom: a személyforgalom szempontjából bezárt szakaszon belül érvényes időszakok
        meta.szakaszTeher = parseClosureIntervals(String(sz.teher || ''));
        meta.szakaszTurisztikai = parseClosureIntervals(String(sz.turisztikai || ''));
        return meta;
    };

    // Építési jelzés nélküli új állomás (kivaltott.csv, `epules_nelkul_allomas`): a nyitás előtt nem „épülő”, hanem nem látszik
    const eredetiAllomasStatus = getStationStatus;
    window.getStationStatus = function (station, t) {
        const r = eredetiAllomasStatus(station, t);
        if (r && r.status === 'building' && window.VTT_epulesNelkulAllomasok && window.VTT_epulesNelkulAllomasok.has(station.name)) return Object.assign({}, r, { status: 'none' });
        return r;
    };

    // Gumivasút: csak a buszjárat idején látszik; kijelölve bármikor, szürke előnézetként
    const gumi = (meta) => !!(window.VTT_gumivasut && window.VTT_gumivasut.has(meta.line.key));
    const eredetiRajz = getSegmentRenderStatus;
    window.getSegmentRenderStatus = function (meta, t) {
        const s = eredetiRajz(meta, t);
        return s === 'none' && gumi(meta) && !isAnyPoliticalFilterActive() && isLineHighlighted(meta.line.name) ? 'future' : s;
    };

    const eredetiStatus = getSegmentStatus;
    window.getSegmentStatus = function (meta, t) {
        // A szakasztábla a mérvadó (MODSZERTAN 5.3): a pálya állapota csak a szakasz saját dátumaiból jön,
        // az állomás bezárása nem zárja le a pályát, ezért a bezárt állomást áthidaló vonalra sincs szükség.
        if (meta.isBridge && szakaszByKey.size) return 'none';
        if (!meta.szakasz) return eredetiStatus(meta, t);
        if (meta.erak && !meta.erak.some(([e0, e1]) => t >= e0 && t < e1)) {
            // Átugrott állomás körüli pár: csak a saját korszakában látszik. Kivétel: két szomszédos régi (kiváltott) állomás között a régi pálya barnán megmarad.
            const kv = window.VTT_kivaltottAllomasok;
            if (kv && kv.has(meta.s1.name) && kv.has(meta.s2.name) && t >= meta.maxOpen) return 'replaced';
            return 'none';
        }
        if (gumi(meta)) {
            if (t >= meta.maxOpen) return meta.szakaszBezarasok.some(c => isClosedInClosureInterval(c, t)) ? 'none' : 'busz';
            return meta.maxBuild !== Infinity && t >= meta.maxBuild && t < getAbsoluteMonths(parseCustomDateExt(meta.szakasz.epites_leallt)) ? 'building' : 'none';
        }
        // Nyitási dátum nélküli szakasz: alapból nem látszik; a pipával lila, az időtől függetlenül
        if (meta.maxOpen === Infinity) return (window.mapDisplayFilters || mapDisplayFilters).unknownDate.show ? 'unknown' : 'none';
        if (t < meta.maxOpen) {
            if (meta.maxBuild !== Infinity && t >= meta.maxBuild) return 'building';
            return 'none';
        }
        // Sorrend: felszedett pálya > turisztikai > teher > bezárt (nincs forgalom) > nyitott (személyforgalom)
        if (meta.szakaszElbontas !== Infinity && t >= meta.szakaszElbontas) return 'removed';
        if (meta.szakaszBezarasok.some(c => isClosedInClosureInterval(c, t))) {
            if (meta.szakaszTurisztikai.some(c => isClosedInClosureInterval(c, t))) return 'tourist';
            if (meta.szakaszTeher.some(c => isClosedInClosureInterval(c, t))) return 'freight';
            // Régi nyomvonal: nem szűnt meg, új nyomvonal váltotta ki (barna)
            return meta.szakasz.kivaltva ? 'replaced' : 'closed';
        }
        // Állomásokból következtetett állapot: a vonal valószínűleg megszűnt (halvány). A nyitástól fix 50% átlátszósággal látszik.
        const va = window.VTT_vonalAllapot && window.VTT_vonalAllapot.get(meta.line.key);
        if (va && va.allapot === 'szellem') {
            // A jelenben (az idei évtől) már biztosan nem működik: piros; korábban 50%-os halvány zöld
            window.VTT_jelenHonap = window.VTT_jelenHonap || getAbsoluteMonths(parseCustomDateExt(new Date().getFullYear() + '.01.01.'));
            return t >= window.VTT_jelenHonap ? 'closed' : 'ghost';
        }
        return 'open';
    };

    window.VTT_tablakBetoltese = betolt;
})();
