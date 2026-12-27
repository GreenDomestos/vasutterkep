/* VTT – honnan származik egy adat? Az adattáblák `forras`, `forras_link` és `megjegyzes` mezőjéből
   (adatok/MODSZERTAN.md 6. fejezet) minden dátumhoz és helyhez egy választ ad:
   { szoveg, lista: [{ nev, url }], bizonytalan }. Forrást soha nem talál ki: ahol nincs feljegyezve, azt mondja meg. */
(function () {
    'use strict';
    const MEZOK = 'allomas_nyitas|epites_kezdete|nyitas|villamositas|bezarasok|elbontas|teher|turisztikai|hely';
    const JEGYZET = { nyitas: 'nyitás', bezarasok: 'bezárás', villamositas: 'villamosítás', epites_kezdete: 'építés' };
    const sorok = () => window.VTT_SOROK || null;
    const NEM_ISMERT = 'Ehhez az adathoz nincs feljegyzett forrás.';
    const AI = 'Mesterséges intelligenciával keresett adat, szakember még nem ellenőrizte.';

    function tetel(t) {
        const url = (t.match(/https?:\/\/\S+/) || [])[0] || '';
        const n = t.replace(url, '').replace(/\s*\(Dömötör másolta be\)/g, '').replace(/[\s:;,]+$/, '').trim();
        let gep = '';
        try { gep = url && decodeURIComponent(url); } catch (e) { gep = url; }
        return { nev: n || gep.replace(/^https?:\/\/(www\.)?/, ''), url };
    }
    const egyedi = (l) => l.filter((f, i) => f.nev && l.findIndex(g => g.nev === f.nev && g.url === f.url) === i);
    /* „nyitas: A; B | villamositas: C; D” → Map(mező → [tétel]); előtag nélkül a '' kulcs alá kerül */
    function bont(forras) {
        const ki = new Map();
        String(forras || '').split(/\s*\|\s*/).forEach(resz => {
            let mezo = '';
            resz.split(/;\s+/).forEach(t => {
                const m = t.match(new RegExp('^\\s*(' + MEZOK + '):\\s*'));
                if (m) { mezo = m[1]; t = t.slice(m[0].length); } else if (/^\s*Gemini/.test(t)) mezo = '';
                if (!t.trim()) return;
                if (!ki.has(mezo)) ki.set(mezo, []);
                ki.get(mezo).push(tetel(t));
            });
        });
        return ki;
    }
    const valasz = (szoveg, lista, bizonytalan) => ({ szoveg, lista: egyedi(lista || []), bizonytalan: !!bizonytalan });

    /* Egy szakasz valamelyik dátuma */
    function szakasz(s, mezo) {
        if (!s) return valasz(NEM_ISMERT, [], true);
        const f = bont(s.forras), jegyzet = String(s.megjegyzes || ''), kerdoes = /\?/.test(s[mezo] || '');
        if (s.vonalbol && s.vonalbol[mezo]) return valasz('A vonal közös dátuma. Ehhez a szakaszhoz nincs külön feljegyezve, ezért eltérhet.', [], true);
        if (f.has(mezo)) {
            const kov = mezo === 'nyitas' && jegyzet.match(/nyitás kikövetkeztetve a vonal nyitásából/);
            return valasz(kov ? 'A vonal nyitásából következtetve, szakaszonként eltérhet.' : kerdoes ? 'Becsült vagy vitatott dátum.' : '', f.get(mezo), kerdoes || kov);
        }
        const nev = JEGYZET[mezo];
        if (nev) {
            const kov = jegyzet.match(new RegExp(nev + ' kikövetkeztetve a vonal nyitásából \\((.*?)\\); szakaszonként'));
            if (kov) return valasz('A vonal nyitásából következtetve, szakaszonként eltérhet.', [{ nev: kov[1], url: '' }], true);
            const sajat = jegyzet.match(new RegExp('(?:^|; )' + nev + ': [^\\[]*\\[forrás: ([^\\]]*)\\]'));
            if (sajat) {
                const t = sajat[1].split(/;\s+/), gemini = /Gemini/.test(sajat[1]);
                if (/Gemini-becslés/.test(sajat[1])) return valasz('Mesterséges intelligencia becslése, forrás nincs hozzá.', [], true);
                const lista = t.filter(x => !/^megbízhatóság/.test(x)).map(x => tetel(x.replace(/Gemini AI-keresés(\s*\([^)]*\))?:?\s*/, '').replace(/,?\s*nincs elsődleges forrás/, '')));
                return valasz(gemini ? AI + (/nincs elsődleges/.test(sajat[1]) ? ' Elsődleges forrás nincs.' : '') : kerdoes ? 'Becsült dátum.' : '', lista, gemini || kerdoes);
            }
            if (new RegExp(nev + ': a két végpont eltér').test(jegyzet)) return valasz('A szakasz két végállomásánál eltérő dátum szerepel, a térkép az egyiket használja.', [], true);
        }
        const kozos = (f.get('') || []).filter(x => !/^Gemini/.test(x.nev));
        if (mezo === 'nyitas' && kozos.length) return valasz(kerdoes ? 'Becsült dátum. A szakasz feljegyzett forrásai:' : 'A szakasz feljegyzett forrásai:', kozos, kerdoes);
        return valasz('Az eredeti adatgyűjtésből származik, külön forrás nincs feljegyezve hozzá.', [], true);
    }

    const allomasSor = (id) => sorok() && sorok().allomas.get(id);
    const link = (a) => (/^https?:\/\//.test(a.forras_link || '') ? [{ nev: 'vasutallomasok.hu', url: a.forras_link }] : []);
    /* A vonal adott hónapban kezdődő szakasza (id: csak az állomáshoz csatlakozók közül) */
    function szakaszHo(vonal, mezo, honap, id) {
        return ((sorok() && sorok().vonalon.get(vonal)) || []).find(s => (!id || s.honnan_id === id || s.hova_id === id) && getAbsoluteMonths(parseCustomDateExt(s[mezo])) === honap);
    }

    /* Az állomás egyik dátuma a vonalon. fajta: epites | nyitas | bezaras; d: a kiírt dátum */
    function allomasDatum(st, vonal, fajta, d) {
        const a = allomasSor(st.allomasId);
        if (!a) return null;
        const f = bont(a.forras), ho = getAbsoluteMonths(d), va = sorok().vonalAllomas.get(vonal + '|' + st.allomasId) || {};
        if (fajta === 'epites') return szakasz(szakaszHo(vonal, 'epites_kezdete', ho, st.allomasId), 'epites_kezdete');
        if (fajta === 'nyitas') {
            const sajat = va.allomas_nyitas_ezen_a_vonalon || a.allomas_nyitas;
            if (!sajat) {
                const s = szakasz(szakaszHo(vonal, 'nyitas', ho, st.allomasId), 'nyitas');
                return Object.assign(s, { szoveg: ('Az állomásnak nincs saját nyitási dátuma, ez a rajta átmenő pályáé. ' + s.szoveg).trim() });
            }
            const k = /\?/.test(sajat);
            const l = f.get('allomas_nyitas') || link(a);
            return valasz(k ? 'Becsült dátum.' : l.length ? '' : NEM_ISMERT, l, k || !l.length);
        }
        const kozos = getAbsoluteMonths(d), resz = [va.bezaras_intervallum, a.bezarasok].filter(Boolean).join(' | ').split(/\s*[|;]\s*/).filter(x => {
            return x.split(/\s+-\s*/).some(y => y && getAbsoluteMonths(parseCustomDateExt(y)) === kozos);
        }).join(' ');
        const k = /\?/.test(resz), l = f.get('bezarasok') || link(a);
        return valasz(k ? 'Becsült dátum: a pontos nap nem ismert.' : l.length ? '' : NEM_ISMERT, l, k || !l.length);
    }

    /* Az állomás helye a térképen */
    function hely(id, becsult) {
        const a = allomasSor(id);
        if (!a) return null;
        const f = bont(a.forras).get('hely') || [], m = String(a.megjegyzes || '');
        if (becsult || /^igen$/i.test(a.koordinata_becsult || '')) {
            const nev = (m.match(/hely a település nevéből becsült \((?:OpenStreetMap: )?([^)]*)\)/) || [])[1];
            const pont = (m.match(/„([^”]*)” helynév/) || [])[1];
            return valasz(nev ? `Becsült hely: a település (${nev}) helye alapján.` : pont ? `Becsült hely: a(z) „${pont}” helynévhez legközelebbi pont a vonalon.`
                : /szomszédos állomás|horgony/.test(m) ? 'Becsült hely: a vonal szomszédos állomásai közé számolva.' : 'Becsült hely, a pontos nem ismert.',
                f.length ? f : nev ? [{ nev: 'OpenStreetMap', url: 'https://www.openstreetmap.org/' }] : [], true);
        }
        if (/hely: AI által keresett/.test(m)) return valasz(AI, f, true);
        const l = f.length ? f : link(a);
        return valasz(l.length ? '' : NEM_ISMERT, l, !l.length);
    }

    /* A vonal legkorábbi építési és utolsó nyitási dátuma. Ahol nincs építési adat, a térkép egy évvel a nyitás elé becsül. */
    function vonalDatum(vonal, mezo, d) {
        const s = szakaszHo(vonal, mezo, getAbsoluteMonths(d));
        return !s && mezo === 'epites_kezdete' ? valasz('Nincs feljegyezve. A térkép egy évvel a megnyitás elé becsüli.', [], true) : szakasz(s, mezo);
    }

    window.VTT_FORRAS = { szakasz, allomasDatum, hely, vonalDatum, NEM_ISMERT };
})();
