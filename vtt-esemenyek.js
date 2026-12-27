/* VTT – „Történelem” fül a jobb oldali sávban, okos tempó, baleseti felvillanás és élő mutatók.
   Adatok: esemenyek.js (<- adatok/esemenyek.json és adatok/mutatok.json). Az új események mindig felül jelennek meg. */
(function () {
    'use strict';
    if (window.VTT_ASZTALI) return;   // asztali gépen a vtt-felulet.js mutatja az eseményeket
    const events = (window.VTT_ESEMENYEK || []).slice();
    const mut = window.VTT_MUTATOK || {};
    const sidebar = document.getElementById('sidebar');
    const slider = document.getElementById('timeSlider');
    if (!sidebar || !slider || !events.length) return;

    const TIPUSOK = { mozdony: 'Mozdony', vonal: 'Vonal', gyartas: 'Gyártás', villamositas: 'Villamosítás', jarmu: 'Járművek', sebesseg: 'Sebesség', jegyar: 'Jegyár', statisztika: 'Statisztika', baleset: 'Baleset', erdekesseg: 'Érdekesség' };
    const HONAPOK = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const sy = () => (typeof startYear === 'number' ? startYear : 1840);

    events.forEach(e => { e._abs = e.ev * 12 + (e.honap || 1); });
    events.sort((a, b) => a._abs - b._abs);
    const aktiv = new Set(Object.keys(TIPUSOK));
    const vis = () => events.filter(e => aktiv.has(e.tipus));   // a típusszűrő szerint látható események
    const absOfValue = (v) => sy() * 12 + v + 1;           // csúszkaérték -> év*12+hónap
    const valueOfAbs = (a) => a - sy() * 12 - 1;

    /* ---------- Fülek ---------- */
    const head = sidebar.querySelector('.sidebar-header');
    const title = head.querySelector('.sidebar-title');
    const tabs = document.createElement('div');
    tabs.className = 'vtt-sidetabs';
    tabs.innerHTML = '<button type="button" data-tab="history">Történelem</button><button type="button" data-tab="lines">Aktív vonalak</button>';
    head.insertBefore(tabs, title);
    title.style.display = 'none';
    const sort = head.querySelector('.sort-controls');
    const lineList = document.getElementById('lineList');

    const tempoBar = document.createElement('div');
    tempoBar.className = 'vtt-tempo';
    tempoBar.innerHTML = '<label title="Az események körül lelassít, az üres időszakokban gyorsít"><input type="checkbox" id="vttSmart" checked> Okos tempó</label>' +
        '<label title="Lejátszás közben baleseteknél megáll a lejátszás; a ▶ gombbal folytatható"><input type="checkbox" id="vttStopBaleset"> Baleset után megáll</label>' +
        '<label>Olvasási idő <select id="vttRead"><option value="2500">gyors</option><option value="4500" selected>normál</option><option value="8000">lassú</option></select></label>';
    const lep = document.createElement('div');
    lep.className = 'vtt-lep';
    lep.innerHTML = '<button type="button" id="vttElozo" title="Előző esemény ( [ )">‹ Előző esemény</button><button type="button" id="vttKovetkezo" title="Következő esemény ( ] )">Következő esemény ›</button>';
    const chips = document.createElement('div');
    chips.className = 'vtt-chips';
    chips.innerHTML = Object.keys(TIPUSOK).map(k => `<button type="button" class="vtt-chip on" data-t="${k}">${TIPUSOK[k]}</button>`).join('');
    const hist = document.createElement('div');
    hist.id = 'historyList';
    sidebar.appendChild(tempoBar);
    sidebar.appendChild(lep);
    sidebar.appendChild(chips);
    sidebar.appendChild(hist);
    if (window.L && L.DomEvent) { L.DomEvent.disableScrollPropagation(hist); }

    let tab = 'history';
    function setTab(t) {
        tab = t;
        tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
        lineList.style.display = t === 'lines' ? '' : 'none';
        sort.style.display = t === 'lines' ? '' : 'none';
        hist.hidden = t !== 'history';
        tempoBar.hidden = t !== 'history';
        lep.hidden = t !== 'history';
        chips.hidden = t !== 'history';
        if (t === 'history') render(true);
    }
    tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });

    /* ---------- Kártyák ---------- */
    function cardHtml(e) {
        const when = e.honap ? `${e.ev}. ${HONAPOK[e.honap - 1]}` : `${e.ev}`;
        let img = '';
        if (e.kep && e.kep.fajl) {
            const url = 'https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(e.kep.fajl) + '?width=480';
            img = `<figure><img loading="lazy" alt="${esc(e.cim)}" src="${url}">` +
                `<figcaption>${e.kep.felirat ? esc(e.kep.felirat) + ' · ' : ''}Kép: ${esc(e.kep.szerzo || 'ismeretlen')}, <a href="${esc(e.kep.link)}" target="_blank" rel="noopener">${esc(e.kep.licenc)}</a></figcaption></figure>`;
        }
        const src = (e.forras || []).map(f => f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nev)}</a>` : esc(f.nev)).join(' · ');
        return `<article class="vtt-ev vtt-ev--${esc(e.tipus)}" data-id="${esc(e.id)}">
            <div class="vtt-ev-meta"><span class="vtt-ev-when">${when}</span><span class="vtt-ev-tag">${esc(TIPUSOK[e.tipus] || e.tipus)}</span></div>
            <h3>${esc(e.cim)}</h3>${img}<p>${esc(e.szoveg)}</p>
            ${src ? `<div class="vtt-ev-src">Forrás: ${src}</div>` : ''}</article>`;
    }

    /* ---------- Baleset felvillanása a térképen ---------- */
    const jelolok = new Set();
    /* A csúszka kézi húzásakor minden felvillanást törlünk, és a kamera azonnal visszatér */
    function effektTorles() {
        jelolok.forEach(m => map.removeLayer(m)); jelolok.clear();
        clearTimeout(vissza);
        if (eredeti) { const o = eredeti; eredeti = null; map.flyTo(o.c, o.z, { duration: 0.5 }); }
    }
    function flash(e) {
        if (!e.hely || typeof map === 'undefined' || !window.L) return;
        const ico = L.divIcon({ className: 'vtt-flash', iconSize: [0, 0],
            html: `<span class="r"></span><span class="r b"></span><span class="t">${esc(e.ev)} · ${esc(e.cim)}</span>` });
        const m = L.marker([e.hely.lat, e.hely.lon], { icon: ico, interactive: false, keyboard: false, zIndexOffset: 5000 }).addTo(map);
        jelolok.add(m);
        setTimeout(() => { jelolok.delete(m); map.removeLayer(m); }, 7500);
        kamera(e);
    }
    /* A kamera a helyszínre repül, ott marad, majd visszarepül a korábbi (nagy) nézetre; ha közben a felhasználó megfogja a térképet, nem rángatjuk vissza. */
    let eredeti = null, vissza = null, felhasznalo = false;
    function kamera(e) {
        if (!eredeti) eredeti = { c: map.getCenter(), z: map.getZoom() };
        felhasznalo = false;
        clearTimeout(vissza);
        map.flyTo([e.hely.lat, e.hely.lon], Math.max(map.getZoom(), 11), { duration: 1.4 });
        vissza = setTimeout(() => {
            const o = eredeti; eredeti = null;
            if (!felhasznalo && o) map.flyTo(o.c, o.z, { duration: 1.6 });
        }, 6500);
    }
    if (typeof map !== 'undefined') map.on('dragstart zoomstart', (ev) => { if (eredeti && ev.type === 'dragstart') felhasznalo = true; });

    /* ---------- Megjelenítés ---------- */
    let shownCount = -1;
    let huzasVege = 0;
    function render(force, fx) {
        const cur = parseInt(slider.value, 10);
        const now = absOfValue(cur);
        let n = 0;
        const V = vis();
        while (n < V.length && V[n]._abs <= now) n++;
        if (!force && n === shownCount) return;
        const prev = shownCount;
        shownCount = n;
        indicators(now);
        if (tab !== 'history') return;
        if (!n) { hist.innerHTML = '<p class="vtt-ev-empty">Mozgasd az idővonalat vagy nyomd meg a lejátszást: az első esemény 1846 körül jelenik meg.</p>'; return; }
        const list = V.slice(0, n).reverse();
        hist.innerHTML = list.map(cardHtml).join('');
        const grew = n - prev;
        const engedett = fx !== false && Date.now() > huzasVege;
        if (prev >= 0 && grew > 0 && grew <= 3) {
            hist.querySelectorAll('.vtt-ev').forEach((el, i) => { if (i < grew) el.classList.add('vtt-ev--new'); });
            hist.scrollTop = 0;
            if (engedett) V.slice(prev, n).forEach(flash);
        }
    }

    chips.addEventListener('click', (e) => {
        const b = e.target.closest('.vtt-chip'); if (!b) return;
        const t = b.dataset.t;
        if (aktiv.has(t)) { if (aktiv.size > 1) aktiv.delete(t); } else aktiv.add(t);
        chips.querySelectorAll('.vtt-chip').forEach(c => c.classList.toggle('on', aktiv.has(c.dataset.t)));
        frissEvValues(); effektTorles(); shownCount = -1; render(true, false);
    });

    /* Kártyára kattintva az idővonal az eseményhez ugrik (és a kamera a helyszínre, ha van) */
    hist.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        const card = e.target.closest('.vtt-ev'); if (!card) return;
        const ev = events.find(x => x.id === card.dataset.id); if (!ev) return;
        if (typeof isPlaying !== 'undefined' && isPlaying && typeof togglePlay === 'function') togglePlay();
        huzasVege = 0;
        slider.value = String(Math.max(0, Math.min(parseInt(slider.max, 10), valueOfAbs(ev._abs))));
        last = slider.value;
        if (typeof formatSliderDateDisplay === 'function' && dateEl) dateEl.innerText = formatSliderDateDisplay(getMonthYearFromSliderValue(parseInt(slider.value, 10)));
        if (typeof scheduleUpdateMap === 'function') scheduleUpdateMap(false);
        effektTorles(); render(false, false);
        if (ev.hely) flash(ev);
        hist.scrollTop = 0;
    });

    /* ---------- Léptetés eseményről eseményre ---------- */
    function esemenyreUgras(irany) {
        const cur = parseInt(slider.value, 10);
        const cel = irany > 0 ? evValuesSorted().find(v => v > cur) : [...evValuesSorted()].reverse().find(v => v < cur);
        if (cel == null) return;
        if (typeof isPlaying !== 'undefined' && isPlaying && typeof togglePlay === 'function') togglePlay();
        huzasVege = 0;
        slider.value = String(Math.max(0, Math.min(parseInt(slider.max, 10), cel)));
        last = slider.value;
        if (typeof formatSliderDateDisplay === 'function' && dateEl) dateEl.innerText = formatSliderDateDisplay(getMonthYearFromSliderValue(parseInt(slider.value, 10)));
        if (typeof scheduleUpdateMap === 'function') scheduleUpdateMap(false);
        effektTorles();
        render(false, true);
        hist.scrollTop = 0;
    }
    const evValuesSorted = () => evValues;
    document.getElementById('vttElozo').addEventListener('click', () => esemenyreUgras(-1));
    document.getElementById('vttKovetkezo').addEventListener('click', () => esemenyreUgras(1));
    document.addEventListener('keydown', (ev) => {
        const t = ev.target && ev.target.tagName;
        if (t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
        if (ev.key === ']') { esemenyreUgras(1); ev.preventDefault(); }
        else if (ev.key === '[') { esemenyreUgras(-1); ev.preventDefault(); }
    });

    /* ---------- Okos tempó ---------- */
    const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
    let evValues = [];
    const frissEvValues = () => { evValues = [...new Set(vis().map(e => valueOfAbs(e._abs)))].sort((a, b) => a - b); };
    frissEvValues();
    const countAt = (v) => vis().filter(e => valueOfAbs(e._abs) === v).length;
    let heldFor = -1, holdUntil = 0, easeFrom = 0;
    const smartOn = () => document.getElementById('vttSmart').checked && tab === 'history';
    window.VTT_tempo = {
        /* 0: olvasási szünet; 1: normál; >1: üres időszak, gyorsítunk. pos: tört hónapérték a csúszkán */
        elertem(v, nowMs) {
            if (!smartOn()) return;
            if (v < heldFor) heldFor = -1;
            if (v !== heldFor && evValues.includes(v)) {
                const read = parseInt(document.getElementById('vttRead').value, 10);
                heldFor = v;
                const balesetVan = vis().some(e => e.hely && valueOfAbs(e._abs) === v);   // a kamera odarepül és visszatér: ennyi idő kell neki
                holdUntil = nowMs + Math.max(balesetVan ? 8500 : 0, read * (1 + 0.4 * (countAt(v) - 1)));
                easeFrom = holdUntil;
                if (balesetVan && document.getElementById('vttStopBaleset').checked && typeof isPlaying !== 'undefined' && isPlaying && typeof togglePlay === 'function') togglePlay();
            }
        },
        nemUgrik(elobb, pos) {
            if (!smartOn()) return pos;
            const a = Math.floor(elobb), b = Math.floor(pos);
            if (b <= a) return pos;
            const v = evValues.find(x => x > a && x <= b);
            return v == null ? pos : v;
        },
        faktor(pos, nowMs) {
            if (!smartOn()) return 1;
            if (nowMs < holdUntil) return 0;
            // a következő eseményig: közelben normál tempó, távol egyre gyorsabb (easy-ease)
            let next = evValues.find(x => x > pos);
            const dn = next == null ? 120 : next - pos;
            const far = smooth((dn - 2) / 40);                  // 2 hónapon belül 0, 42 hónapnál 1
            const startRamp = smooth((nowMs - easeFrom) / 700); // szünet után szelíden indul
            return (0.35 + 0.65 * startRamp) * (1 + 11 * far);
        }
    };

    /* ---------- Élő mutatók ---------- */
    const left = document.getElementById('leftPanelStats');
    const box = document.createElement('div');
    box.id = 'vttMutatok';
    if (left) left.appendChild(box);
    const fmtMin = (m) => { m = Math.round(m); return `${Math.floor(m / 60)} ó ${String(m % 60).padStart(2, '0')} p`; };
    const absOf = (p) => p.ev * 12 + (p.honap || 1);
    const num = (id) => { const el = document.getElementById(id); return el ? parseFloat(String(el.textContent).replace(/[^\d.,]/g, '').replace(',', '.')) || 0 : 0; };
    function row(nev, ertek, megj) {
        return `<div class="vtt-mut"><span class="vtt-mut-nev">${esc(nev)}</span><span class="vtt-mut-ertek">${ertek}</span>${megj ? `<span class="vtt-mut-megj">${megj}</span>` : ''}</div>`;
    }
    function indicators(now) {
        if (!left) return;
        let h = '';
        // 1) villamosított arány (a térkép saját adataiból)
        const tot = num('totalKm'), el = num('elecKm');
        h += row('Villamosított vonalak aránya', tot ? (100 * el / tot).toFixed(1).replace('.', ',') + ' %' : '–', 'A térkép saját vonaladataiból számolva.');
        // 3) legnagyobb mért sebesség a gyűjtött adatokban
        const sp = events.filter(e => e.kmh && e._abs <= now).sort((a, b) => b.kmh - a.kmh)[0];
        h += row('Legnagyobb mért sebesség', sp ? sp.kmh + ' km/h' : '–', sp ? `${esc(sp.cim)} (${sp.ev}). Csak a gyűjtött próbafutások adatai.` : 'Még nincs gyűjtött próbafutás.');
        // 4) Budapest–Bécs gyorsvonati menetidő (két ismert pont között becsült)
        const mb = mut.menetido_budapest_becs || [];
        if (mb.length && now >= absOf(mb[0])) {
            let i = mb.findIndex(p => absOf(p) > now), val, jel;
            if (i === -1) { val = mb[mb.length - 1].perc; jel = `Legutóbbi ismert adat: ${mb[mb.length - 1].ev}.`; }
            else { const a = mb[i - 1], b = mb[i], t = (now - absOf(a)) / (absOf(b) - absOf(a)); val = a.perc + t * (b.perc - a.perc); jel = `<i>Becsült</i> érték: ${a.ev} és ${b.ev} közti ismert adatok között egyenesen átlagolva.`; }
            h += row('Budapest–Bécs menetidő', fmtMin(val), jel);
        } else {
            h += row('Budapest–Bécs menetidő', '–', 'Az első ismert adat 1852-ből van.');
        }
        // 5) mozdonyállomány (csak ismert pontok, nem becsülünk)
        const mz = (mut.mozdonyallomany || []).filter(p => absOf(p) <= now).pop();
        h += row('Mozdonyállomány', mz ? mz.db.toLocaleString('hu-HU') + ' db' : '–',
            mz ? `${esc(mz.tipus)}, ${esc(mz.kinek)}, ${mz.ev}. Ismert adatpont, nem becsült.` : 'Nincs elegendő forrásadat az időszakból.');
        const kc = (mut.kocsiallomany || []).filter(p => absOf(p) <= now).pop();
        h += row('Kocsiállomány', kc ? esc(kc.ertek) : '–', kc ? `${esc(kc.megj)} Ismert adatpont, nem becsült.` : 'Nincs elegendő forrásadat az időszakból.');
        box.innerHTML = h;
    }

    /* ---------- Dátum a kereső alatt ---------- */
    const dateEl = document.getElementById('dateDisplay'), dateTxt = document.getElementById('vttDateText');
    if (dateEl && dateTxt) {
        const sync = () => { dateTxt.textContent = dateEl.textContent; };
        new MutationObserver(sync).observe(dateEl, { childList: true, characterData: true, subtree: true });
        sync();
    }

    /* Az idővonal bármilyen módon mozdul (húzás, lejátszás, gombok), ezt észrevesszük */
    let last = null;
    function tick() { if (slider.value !== last) { last = slider.value; render(false); } }
    slider.addEventListener('input', (ev) => {
        if (ev.isTrusted) { huzasVege = Date.now() + 700; effektTorles(); }   // kézi húzás: nincs kamera és felvillanás
        tick();
    });
    setInterval(tick, 250);
    setInterval(() => indicators(absOfValue(parseInt(slider.value, 10))), 700);
    setTab('history');
    tick();
    window.VTT_esemenyekFrissit = () => render(true);
})();
