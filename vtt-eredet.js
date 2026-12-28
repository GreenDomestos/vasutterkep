/* VTT – honnan van egy adat, és ellenőrizte-e szakember? (adatok/MODSZERTAN.md 6. fejezet)
   A főoldal és a szerkesztő közös besorolója. Az adattáblák `forras` és `megjegyzes` mezőjéből és a
   datum_valtozatok.csv-ből (az érvényes érték AI-tól, könyvből vagy az eredeti gyűjtésből jön-e) dönt.
   Kulcs: fő fajta vagy „fő/al”. Ahol nem derül ki a forrás, azt mondja meg. */
(function () {
    'use strict';
    const FAJTAK = {
        ember: { nev: 'Szakember ellenőrizte', szin: '#38d982', al: {} },
        gyujtes: { nev: 'Kézi gyűjtés', szin: '#5aa7ff', al: { eredeti: 'Eredeti adatgyűjtés, vasutallomasok.hu', vonal: 'A vonal közös dátuma', megerositve: 'Eredeti adat, az AI forrást is talált hozzá', wikipedia: 'Wikipédia', egyeb: 'Más weboldal' } },
        konyv: { nev: 'Könyvből, géppel kiolvasva', szin: '#ffd60a', al: { frisnyak: 'Frisnyák Zsuzsa krónikája', strach: 'Strach: osztrák–magyar vasúttörténet' } },
        ai: { nev: 'AI kereste', szin: '#ff8be0', al: { wikipedia: 'Wikipédia', szak: 'Szakirodalom, folyóirat, levéltár', mav: 'MÁV-közlemény', hir: 'Hírportál', web: 'Vasúti vagy helyi weboldal', nincs: 'Nincs forrás, az AI becslése' } },
        becsult: { nev: 'Becsült, kikövetkeztetett', szin: '#ff9a1f', al: { vonal: 'A vonal nyitásából következtetve', hely: 'Szomszédokból vagy a településből becsült hely' } },
        nincs: { nev: 'Hiányzik', szin: '#8d969d', al: {} }
    };
    const JEGYZET = { nyitas: 'nyitás', bezarasok: 'bezárás', villamositas: 'villamosítás' };
    const EMBER = /ellenőrizte: /;
    const SZAK = /mtak\.hu|epa\.(oszk\.)?hu|bibl\.u-szeged|ojs\.|mnl\.gov|sinekvilaga|muzeum|korkep|kl-kl|ktk\.pte|Frisnyák|Strach|Kriston|Szemle/i;
    const HIR = /telex|index\.hu|iho\.hu|vg\.hu|privatbankar|portfolio|24\.hu|444|szegedma|kemma|bama|szoljon|siol|delmagyar|sonline|hvg|origo|magyarnemzet|villamosok/i;
    const azonos = (a, b) => (a || '').replace(/\?/g, '') === (b || '').replace(/\?/g, '');
    /* Az AI által talált forrás fajtája; több forrásnál a legerősebb számít */
    function aiFajta(szoveg) {
        if (SZAK.test(szoveg)) return 'ai/szak';
        if (/mavcsoport|MÁV/.test(szoveg)) return 'ai/mav';
        if (/wikipedia/i.test(szoveg)) return 'ai/wikipedia';
        if (HIR.test(szoveg)) return 'ai/hir';
        return /https?:|\w\.\w/.test(szoveg) ? 'ai/web' : 'ai/nincs';
    }
    let valt = new Map();
    /* A dátumváltozatok két táblája: [sorok], [források] */
    function valtozatok(sorok, forrasok) {
        const f = new Map(forrasok.map(x => [x.id, x.nev + ' ' + x.link]));
        valt = new Map();
        sorok.forEach(x => {
            const k = x.tabla + '|' + x.kulcs + '|' + x.mezo;
            if (!valt.has(k)) valt.set(k, []);
            valt.get(k).push({ ertek: x.ertek, eredet: x.eredet, forras: String(x.forrasok || '').split(';').map(i => f.get(i) || '').join(' ') });
        });
    }
    const resze = (forras, mezo) => String(forras || '').split(' | ').flatMap(p => p.split(/; (?=(?:nyitas|villamositas|bezarasok|elbontas|hely): )/)).filter(p => p.startsWith(mezo + ': ')).join(' ');

    /* Egy szakasz egy dátumának eredete; ertek: az érvényes (örökölt) érték */
    function szakasz(s, mezo, ertek) {
        if (!String(ertek || '').trim()) return mezo === 'nyitas' ? 'nincs' : '';
        const f = resze(s.forras, mezo), kulcs = 'szakaszok|' + s.vonal_szam + '|' + s.honnan_id + '|' + s.hova_id + '|' + mezo;
        if (EMBER.test(f) || s.ellenorzes_allapot === 'ellenorzott') return 'ember';
        const v = (valt.get(kulcs) || []).find(x => azonos(x.ertek, ertek));
        if (v && v.eredet === 'irodalom') return 'konyv/frisnyak';
        if (v && v.eredet === 'ai_kereses') return aiFajta(v.forras || f);
        if (/Frisnyák/.test(f)) return 'konyv/frisnyak';
        if (f) return 'gyujtes/megerositve';
        const nev = JEGYZET[mezo], j = String(s.megjegyzes || '');
        if (nev) {
            if (j.includes(nev + ' kikövetkeztetve')) return 'becsult/vonal';
            const m = j.match(new RegExp('(?:^|; )' + nev + ': [^\\[]*\\[forrás: ([^\\]]*)\\]'));
            if (m) return /Gemini/.test(m[1]) ? (/nincs elsődleges/.test(m[1]) ? 'ai/nincs' : aiFajta(m[1].replace(/^Gemini[^:]*:?/, ''))) : /Strach/.test(m[1]) ? 'konyv/strach' : /Frisnyák/.test(m[1]) ? 'konyv/frisnyak' : /wikipedia/.test(m[1]) ? 'gyujtes/wikipedia' : 'gyujtes/egyeb';
            if (new RegExp(nev + ': Strach').test(j)) return 'konyv/strach';
        }
        return s.vonalbol && s.vonalbol[mezo] ? 'gyujtes/vonal' : 'gyujtes/eredeti';
    }
    /* Az állomás nevének, fajtájának, saját megnyitásának vagy bezárásának eredete ('': nincs saját adat) */
    function allomas(a, mezo) {
        const f = resze(a.forras, mezo), ertek = String(a[mezo] || '').trim();
        if (EMBER.test(f)) return 'ember';
        if (!ertek) return '';
        const v = (valt.get('allomasok|' + a.allomas_id + '|' + mezo) || []).filter(x => azonos(x.ertek, ertek));
        if (v.length && v.every(x => x.eredet === 'ai_kereses')) return aiFajta(v[0].forras || f);
        return f ? 'gyujtes/megerositve' : 'gyujtes/eredeti';
    }
    /* Az állomás helyének eredete */
    function hely(a) {
        if (!+a.szelesseg || !+a.hosszusag) return 'nincs';
        const f = resze(a.forras, 'hely');
        if (EMBER.test(f)) return 'ember';
        if (a.koordinata_becsult === 'igen') return 'becsult/hely';
        if (/hely: AI által keresett/.test(a.megjegyzes || '')) return aiFajta(f);
        return 'gyujtes/eredeti';
    }
    window.VTT_EREDET = { FAJTAK, valtozatok, szakasz, hely, allomas, nev: k => { const [a, b] = k.split('/'); return b ? FAJTAK[a].nev + ': ' + FAJTAK[a].al[b] : FAJTAK[a].nev; } };
})();
