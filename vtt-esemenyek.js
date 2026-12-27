/* VTT – „Történelem” fül a jobb oldali sávban.
   Az idővonallal haladva a tények (adatok: esemenyek.js <- adatok/esemenyek.json) fentről lefelé gyűlnek: az újak mindig felül. */
(function () {
    'use strict';
    const events = (window.VTT_ESEMENYEK || []).slice();
    const sidebar = document.getElementById('sidebar');
    const slider = document.getElementById('timeSlider') || document.querySelector('input[type=range]');
    if (!sidebar || !slider || !events.length) return;

    const TIPUSOK = { mozdony: 'Mozdony', vonal: 'Vonal', gyartas: 'Gyártás', villamositas: 'Villamosítás', jarmu: 'Járművek', sebesseg: 'Sebesség', jegyar: 'Jegyár', statisztika: 'Statisztika', baleset: 'Baleset', erdekesseg: 'Érdekesség' };
    const HONAPOK = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    events.forEach(e => { e._abs = e.ev * 12 + (e.honap || 1); });
    events.sort((a, b) => a._abs - b._abs);

    /* Fülek a sáv fejlécében */
    const head = sidebar.querySelector('.sidebar-header');
    const title = head.querySelector('.sidebar-title');
    const tabs = document.createElement('div');
    tabs.className = 'vtt-sidetabs';
    tabs.innerHTML = '<button type="button" class="active" data-tab="lines">Aktív vonalak</button><button type="button" data-tab="history">Történelem</button>';
    head.insertBefore(tabs, title);
    title.style.display = 'none';
    const sort = head.querySelector('.sort-controls');
    const lineList = document.getElementById('lineList');
    const hist = document.createElement('div');
    hist.id = 'historyList';
    hist.hidden = true;
    sidebar.appendChild(hist);
    if (window.L && L.DomEvent) { L.DomEvent.disableScrollPropagation(hist); }

    let tab = 'lines';
    function setTab(t) {
        tab = t;
        tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
        lineList.style.display = t === 'lines' ? '' : 'none';
        sort.style.display = t === 'lines' ? '' : 'none';
        hist.hidden = t !== 'history';
        if (t === 'history') render(true);
    }
    tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });

    function cardHtml(e) {
        const when = e.honap ? `${e.ev}. ${HONAPOK[e.honap - 1]}` : `${e.ev}`;
        let img = '';
        if (e.kep && e.kep.fajl) {
            const url = 'https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(e.kep.fajl) + '?width=480';
            img = `<figure><img loading="lazy" alt="${esc(e.cim)}" src="${url}">` +
                `<figcaption>${e.kep.felirat ? esc(e.kep.felirat) + ' · ' : ''}Kép: ${esc(e.kep.szerzo || 'ismeretlen')}, <a href="${esc(e.kep.link)}" target="_blank" rel="noopener">${esc(e.kep.licenc)}</a></figcaption></figure>`;
        }
        const src = (e.forras || []).map(f => `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nev)}</a>`).join(' · ');
        return `<article class="vtt-ev vtt-ev--${esc(e.tipus)}" data-id="${esc(e.id)}">
            <div class="vtt-ev-meta"><span class="vtt-ev-when">${when}</span><span class="vtt-ev-tag">${esc(TIPUSOK[e.tipus] || e.tipus)}</span></div>
            <h3>${esc(e.cim)}</h3>${img}<p>${esc(e.szoveg)}</p>
            ${src ? `<div class="vtt-ev-src">Forrás: ${src}</div>` : ''}</article>`;
    }

    let shownCount = -1;
    function render(force) {
        const cur = parseInt(slider.value, 10);
        const m = (typeof getMonthYearFromSliderValue === 'function') ? getMonthYearFromSliderValue(cur) : null;
        if (!m) return;
        const now = m.year * 12 + m.month;
        let n = 0;
        while (n < events.length && events[n]._abs <= now) n++;
        if (!force && n === shownCount) return;
        const grew = n - shownCount;
        const prevCount = shownCount;
        shownCount = n;
        if (tab !== 'history') return;
        if (!n) { hist.innerHTML = '<p class="vtt-ev-empty">Mozgasd az idővonalat: az első esemény 1846 körül jelenik meg.</p>'; return; }
        const list = events.slice(0, n).reverse();
        hist.innerHTML = list.map(cardHtml).join('');
        if (prevCount >= 0 && grew > 0 && grew <= 3) {
            hist.querySelectorAll('.vtt-ev').forEach((el, i) => { if (i < grew) el.classList.add('vtt-ev--new'); });
            hist.scrollTop = 0;
        }
    }

    /* Az idővonal bármilyen módon mozdul (húzás, lejátszás, gombok), ezt észrevesszük */
    let last = null;
    function tick() { if (slider.value !== last) { last = slider.value; render(false); } }
    slider.addEventListener('input', tick);
    setInterval(tick, 250);
    tick();
    window.VTT_esemenyekFrissit = () => render(true);
})();
