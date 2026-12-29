/* VTT – Vasúttörténeti Térkép: alsó sáv, kereső, állomás- és vonalpanel.
   A fő szkript (index.html) globális függvényeire és állapotára épül. */
(function () {
    'use strict';

    const ICON_PIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>';
    const ICON_ROUTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="5" cy="5" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M7.5 5H15a3.5 3.5 0 0 1 0 7H9a3.5 3.5 0 0 0 0 7h7.5"/></svg>';
    const ICON_X = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9 9l6 6M15 9l-6 6"/></svg>';
    const ICON_IMG = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/></svg>';

    const esc = (s) => escapeHtml(s == null ? '' : String(s));
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const $ = (id) => document.getElementById(id);

    function fmt(d) { return d ? formatTooltipDate(d) : ''; }

    /* ---------- Közös segédek (az asztali felület is ezeket használja) ---------- */
    const photoCache = new Map();
    function loadPhoto(title, holder) {
        if (!title) return;
        const done = (data) => {
            if (!holder.isConnected || holder.dataset.title !== title || !data || !data.src) return;
            holder.innerHTML = '';
            const img = new Image();
            img.alt = title;
            img.loading = 'lazy';
            img.src = data.src;
            img.onerror = () => { holder.innerHTML = ICON_IMG; };
            const cap = document.createElement('figcaption');
            const a = document.createElement('a');
            a.href = data.page; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Fotó: Wikipédia';
            cap.appendChild(a);
            holder.append(img, cap);
        };
        if (photoCache.has(title)) { done(photoCache.get(title)); return; }
        fetch('https://hu.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')))
            .then(r => r.ok ? r.json() : null)
            .then(j => {
                const data = j && j.thumbnail ? {
                    src: (j.originalimage && j.originalimage.width <= 1200 ? j.originalimage.source : j.thumbnail.source),
                    page: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || ('https://hu.wikipedia.org/wiki/' + encodeURIComponent(title))
                } : null;
                photoCache.set(title, data);
                done(data);
            })
            .catch(() => photoCache.set(title, null));
    }

    function stationFields(st) {
        let altNames = String(st.altNames || '').trim();
        let tipus = String(st.tipus || '').trim();
        let notes = [];
        String(st.megjegyzes || '').split(/\||\n/).map(s => s.trim()).filter(Boolean).forEach(line => {
            const alt = line.match(/^Alternat[ií]v nevek:\s*(.+)$/i);
            const tip = line.match(/^T[ií]pus:\s*(.+)$/i);
            if (alt) { if (!altNames) altNames = alt[1].trim(); }
            else if (tip) { if (!tipus) tipus = tip[1].trim(); }
            else if (!notes.includes(line)) notes.push(line);
        });
        return { altNames, tipus, notes };
    }

    /* Az állomás dátumai egy adott vonalon: [jel, felirat, dátum] */
    function stationDates(entry) {
        const tl = [];
        if (entry.lineBuild) tl.push(['c-build', 'Építés kezdete', fmt(entry.lineBuild), entry.lineBuild]);
        const open = entry.stationOpen || entry.lineOpen;
        if (open) tl.push(['c-open', 'Megnyitás', fmt(open), open]);
        if (entry.electrifyDate) tl.push(['c-elec', 'Villamosítás', fmt(entry.electrifyDate)]);
        (entry.closures || []).forEach(c => {
            tl.push(['c-close', 'Bezárás', fmt(c.start), c.start]);
            if (c.reopen) tl.push(['c-open', 'Újranyitás', fmt(c.reopen), c.reopen]);
            else if (c.permanent) tl.push(['c-close', 'Végleg megszűnt', '']);
        });
        return tl;
    }

    window.VTT_UI = { stationFields, stationDates, loadPhoto };
    if (window.VTT_ASZTALI) return;   // asztali gépen a vtt-felulet.js rajzolja a paneleket

    const panels = document.createElement('div');
    panels.id = 'vttPanels';
    panels.innerHTML = `
        <section id="vttLine" class="vtt-panel vtt-panel--line" aria-label="Vasútvonal adatai">
            <header class="vtt-panel-head">${ICON_ROUTE}<h2>Vasútvonal</h2>
                <button class="vtt-x" type="button" id="vttLineClose" aria-label="Vonalpanel bezárása">${ICON_X}</button></header>
            <div class="vtt-panel-body" id="vttLineBody"></div>
        </section>
        <section id="vttStation" class="vtt-panel vtt-panel--station" aria-label="Állomás adatai">
            <header class="vtt-panel-head">${ICON_PIN}<h2 id="vttStationTitle"></h2>
                <button class="vtt-x" type="button" id="vttStationClose" aria-label="Állomáspanel bezárása">${ICON_X}</button></header>
            <div class="vtt-panel-body" id="vttStationBody"></div>
        </section>`;
    document.body.appendChild(panels);
    L.DomEvent.disableClickPropagation(panels);
    L.DomEvent.disableScrollPropagation(panels);

    /* ---------- Állapot ---------- */
    const ui = { lineKey: null, lastStation: undefined, lastLine: undefined, lastMonths: null, stationHtmlKey: '', lineHtmlKey: '' };
    let selRing = null;

    function currentMonths() {
        return getAbsoluteMonths(getMonthYearFromSliderValue(parseInt(slider.value, 10)));
    }
    function lineKeyOf(name) {
        const l = linesData.find(x => x.name === name);
        return l ? l.key : null;
    }
    function sortKeys(keys) {
        return keys.sort((a, b) => String(a).localeCompare(String(b), 'hu', { numeric: true }));
    }
    function lineLabel(line) {
        const nums = parseLineNumbers(line.key, line.name);
        return nums.length ? nums.join('/') : String(line.key);
    }

    /* ---------- Kijelölés ---------- */
    function selectStation(name, fly) {
        const st = stationsMap.get(name);
        if (!st) return;
        selectedStationName = st.name;
        selectedStationLines = new Set(st.lineNames);
        selectedLineName = null;
        sidebarScrollToTop = true;
        if (fly && hasValidCoords(st.coords)) requestAnimationFrame(() => requestAnimationFrame(() => flyToFree(st.coords, Math.max(map.getZoom(), 11))));
        scheduleUpdateMap(true);
    }
    function selectLine(key, fit) {
        const line = linesByKey.get(key);
        if (!line) return;
        selectedStationName = null;
        selectedStationLines = null;
        selectedLineName = line.name;
        ui.lineKey = key;
        if (fit && line.summary.bounds.isValid()) requestAnimationFrame(() => requestAnimationFrame(() => fitFree(line.summary.bounds)));
        scheduleUpdateMap(true);
    }

    $('vttStationClose').addEventListener('click', () => {
        clearMapSelection();
        ui.lineKey = null;
        scheduleUpdateMap(true);
    });
    $('vttLineClose').addEventListener('click', () => {
        if (selectedLineName) selectedLineName = null;
        if (selectedStationName && window.innerWidth <= 768 && ui.mobileLine) {
            ui.mobileLine = false;
            render(true);
            return;
        }
        if (selectedStationName) {
            // állomás marad, csak a vonalpanel csukódik
            ui.lineKey = null; ui.lineClosedFor = selectedStationName;
        } else {
            ui.lineKey = null;
        }
        scheduleUpdateMap(true);
    });

    /* ---------- Állomáspanel ---------- */
    function renderStation() {
        const st = selectedStationName ? stationsMap.get(selectedStationName) : null;
        const panel = $('vttStation');
        if (!st) { panel.classList.remove('open'); ui.stationHtmlKey = ''; return; }
        const keys = sortKeys(Array.from(st.perLine.keys()));
        if (!ui.lineKey || !st.perLine.has(ui.lineKey)) {
            if (ui.lineClosedFor !== st.name) ui.lineKey = keys[0] || null;
        }
        const viewKey = ui.lineKey && st.perLine.has(ui.lineKey) ? ui.lineKey : keys[0];
        const htmlKey = st.name + '|' + viewKey;
        panel.classList.add('open');
        if (ui.stationHtmlKey === htmlKey) return;
        ui.stationHtmlKey = htmlKey;

        const f = stationFields(st);
        const entry = st.perLine.get(viewKey) || {};
        const tl = stationDates(entry);
        const coord = hasValidCoords(st.coords)
            ? (st.eredetiHely || st.coords).map(c => c.toFixed(4) + '°').join(', ')
            : '';
        const tipus = f.tipus ? f.tipus.charAt(0).toUpperCase() + f.tipus.slice(1) : '';
        const wiki = st.wikiCikk ? 'https://hu.wikipedia.org/wiki/' + encodeURIComponent(st.wikiCikk.replace(/ /g, '_')) : '';
        const src = /^https?:\/\//.test(st.forrasLink || '') ? st.forrasLink : '';

        $('vttStationTitle').textContent = st.name;
        $('vttStationBody').innerHTML = `
            <div class="vtt-sec"><p class="vtt-sec-title">Állomási vonalhálózat</p>
                <div class="vtt-chips">${keys.map(k => {
                    const ln = linesByKey.get(k);
                    const label = ln ? lineLabel(ln) : k;
                    const title = ln ? ln.name : k;
                    return `<button type="button" class="vtt-chip${k === viewKey ? ' active' : ''}" data-line="${esc(k)}" title="${esc(title)}" aria-pressed="${k === viewKey}">${esc(label)}</button>`;
                }).join('')}</div></div>
            <div class="vtt-sec"><figure class="vtt-photo" id="vttPhoto" data-title="${esc(st.wikiCikk || '')}" style="margin:0">${ICON_IMG}</figure></div>
            <div class="vtt-sec"><dl class="vtt-kv" style="margin:0">
                <dt>Név</dt><dd>${esc(st.name)}</dd>
                ${f.altNames ? `<dt>Régi neve(i)</dt><dd>${esc(f.altNames)}</dd>` : ''}
            </dl></div>
            <div class="vtt-sec"><dl class="vtt-kv" style="margin:0">
                ${tipus ? `<dt>Típus</dt><dd>${esc(tipus)}</dd>` : ''}
                ${coord ? `<dt>Koordináta</dt><dd${st.coordsInterpolated ? ' class="muted" title="Becsült: a két szomszédos állomás közé helyezve"' : ''}>${esc(coord)}${st.coordsInterpolated ? ' (becsült)' : ''}</dd>` : ''}
            </dl></div>
            ${tl.length ? `<div class="vtt-sec"><ul class="vtt-tl">${tl.map(t => `<li class="${t[0]}"><span>${esc(t[1])}</span><span>${esc(t[2])}</span></li>`).join('')}</ul></div>` : ''}
            ${f.notes.length ? `<div class="vtt-sec"><p class="vtt-sec-title">Megjegyzés</p><div style="font-size:12px;color:#ccc;line-height:1.5">${f.notes.map(esc).join('<br>')}</div></div>` : ''}
            ${(src || wiki) ? `<div class="vtt-sec vtt-links">${src ? `<a href="${esc(src)}" target="_blank" rel="noopener">Forrás: vasutallomasok.hu</a>` : ''}${wiki ? `<a href="${esc(wiki)}" target="_blank" rel="noopener">Wikipédia</a>` : ''}</div>` : ''}`;
        $('vttStationBody').querySelectorAll('.vtt-chip').forEach(b => b.addEventListener('click', () => {
            ui.lineKey = b.dataset.line;
            ui.lineClosedFor = null;
            ui.mobileLine = true;
            render(true);
        }));
        loadPhoto(st.wikiCikk, $('vttPhoto'));
    }

    /* ---------- Vonalpanel ---------- */
    function renderLine(months) {
        const panel = $('vttLine');
        const line = ui.lineKey ? linesByKey.get(ui.lineKey) : null;
        if (!line) { panel.classList.remove('open'); ui.lineHtmlKey = ''; return; }
        panel.classList.add('open');
        const statuses = line.stations.map(s => {
            const rec = stationsMap.get(s.name);
            return rec ? getStationStatus(rec, months).status : 'none';
        });
        const htmlKey = line.key + '|' + (selectedStationName || '') + '|' + statuses.join(',');
        if (ui.lineHtmlKey === htmlKey) return;
        const firstRender = !ui.lineHtmlKey.startsWith(line.key + '|');
        ui.lineHtmlKey = htmlKey;
        const route = stripLeadingLineNumbers(line.name) || line.name;
        const wikiName = line.wikiName && norm(line.wikiName) !== norm(route) ? line.wikiName : '';
        const body = $('vttLineBody');
        const scroll = body.scrollTop;
        body.innerHTML = `
            <div class="vtt-sec"><div class="vtt-chips" style="flex-wrap:nowrap">
                <span class="vtt-chip active" style="display:inline-flex;align-items:center;justify-content:center;cursor:default">${esc(lineLabel(line))}</span>
                <span class="vtt-chip vtt-chip--name" style="display:inline-flex;align-items:center;justify-content:center;text-align:center;line-height:1.2;height:auto;min-height:34px;padding:6px 10px">${esc(route)}</span>
            </div></div>
            <div class="vtt-sec"><dl class="vtt-kv" style="margin:0">
                ${wikiName ? `<dt>Mai neve</dt><dd>${esc(wikiName)}</dd>` : ''}
                ${line.summary.bObj ? `<dt>Építés kezdete</dt><dd>${esc(fmt(line.summary.bObj))}</dd>` : ''}
                ${line.summary.oObj ? `<dt>Megnyitás</dt><dd>${esc(fmt(line.summary.oObj))}</dd>` : ''}
                <dt>Állomások</dt><dd>${line.stations.length}</dd>
            </dl></div>
            <div class="vtt-sec"><ul class="vtt-stops">${line.stations.map((s, i) => {
                const open = s.stationOpen || s.openDate;
                const active = s.name === selectedStationName;
                const curYear = Math.floor(months / 12);
                const st = statuses[i] === 'building' && open && open.year > curYear + 3 ? 'none' : statuses[i];
                return `<li><button type="button" class="vtt-stop s-${st}${active ? ' active' : ''}" data-st="${esc(s.name)}"${active ? ' aria-current="true"' : ''}><i></i><span>${esc(s.name)}</span>${open ? `<em>${esc(String(open.year))}</em>` : ''}</button></li>`;
            }).join('')}</ul></div>`;
        body.querySelectorAll('.vtt-stop').forEach(b => b.addEventListener('click', () => {
            const keep = ui.lineKey;
            selectStation(b.dataset.st, true);
            ui.lineKey = keep;
            ui.lineClosedFor = null;
        }));
        if (firstRender) {
            const act = body.querySelector('.vtt-stop.active');
            if (act) body.scrollTop = Math.max(0, act.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - body.clientHeight / 2 + act.offsetHeight / 2);
        } else {
            body.scrollTop = scroll;
        }
    }

    /* ---------- Kijelölt állomás gyűrűje ---------- */
    function renderRing() {
        const st = selectedStationName ? stationsMap.get(selectedStationName) : null;
        if (!st || !hasValidCoords(st.coords)) {
            if (selRing) { map.removeLayer(selRing); selRing = null; }
            return;
        }
        if (!selRing) {
            selRing = L.marker(st.coords, {
                icon: L.divIcon({ className: 'vtt-ring', html: '<span></span>', iconSize: [34, 34], iconAnchor: [17, 17] }),
                interactive: false, keyboard: false, zIndexOffset: -1000
            }).addTo(map);
        } else {
            selRing.setLatLng(st.coords);
        }
    }

    /* A panelek és az alsó sáv által szabadon hagyott területre igazít */
    function freeArea() {
        const size = map.getSize();
        const mobile = window.innerWidth <= 768;
        const open = panels.classList.contains('has-open');
        const ctrl = document.getElementById('controls');
        let left = 0, top = ctrl ? ctrl.getBoundingClientRect().bottom : 0;
        if (!mobile) left = open ? panels.getBoundingClientRect().right : 0;
        else if (open) top = Math.max(top, panels.getBoundingClientRect().bottom);
        return { left, top, bottom: 0, size };
    }
    function flyToFree(latlng, zoom) {
        const a = freeArea();
        const dx = (a.left + a.size.x) / 2 - a.size.x / 2;
        const dy = (a.top + a.size.y - a.bottom) / 2 - a.size.y / 2;
        const c = map.unproject(map.project(latlng, zoom).subtract([dx, dy]), zoom);
        map.flyTo(c, zoom, { duration: 0.8 });
    }
    function fitFree(bounds) {
        const a = freeArea();
        map.fitBounds(bounds, { paddingTopLeft: [a.left + 30, a.top + 30], paddingBottomRight: [60, a.bottom + 30], maxZoom: 11 });
    }

    function render(force) {
        const months = currentMonths();
        if (force) { ui.stationHtmlKey = ''; ui.lineHtmlKey = ''; }
        if (selectedStationName !== ui.lastStation) {
            ui.lastStation = selectedStationName;
            ui.mobileLine = false;
            if (!selectedStationName && !selectedLineName) ui.lineKey = null;
        }
        if (selectedLineName !== ui.lastLine) {
            ui.lastLine = selectedLineName;
            if (selectedLineName) ui.lineKey = lineKeyOf(selectedLineName);
            else if (!selectedStationName) ui.lineKey = null;
        }
        renderStation();
        renderLine(months);
        renderRing();
        const anyOpen = $('vttStation').classList.contains('open') || $('vttLine').classList.contains('open');
        panels.classList.toggle('has-open', anyOpen);
        if (anyOpen) {
            const ctrl = document.getElementById('controls');
            const top = Math.round((ctrl ? ctrl.getBoundingClientRect().bottom : 0) + 12);
            panels.style.top = top + 'px';
            panels.style.setProperty('--vtt-top', top + 'px');
        }
        panels.classList.toggle('m-line', !!ui.mobileLine || !$('vttStation').classList.contains('open'));
        const compact = window.matchMedia('(max-width: 768px)').matches;
        const sbR = $('sidebar'), sbL = $('sidebarLeft'), tR = $('sidebarToggle');
        if (anyOpen && !ui.panelsWereOpen) {
            // a részletek a jobb oldali sávot használják: a vonallista addig bezárul
            ui.listWasOpen = sbR.classList.contains('open');
            sbR.classList.remove('open');
            if (compact) sbL.classList.remove('open');
            if (tR && !compact) tR.innerText = '<';
        } else if (!anyOpen && ui.panelsWereOpen && !compact && ui.listWasOpen) {
            sbR.classList.add('open');
            if (tR) tR.innerText = '>';
            ui.listWasOpen = false;
        }
        ui.panelsWereOpen = anyOpen;
    }

    // A vonallista megnyitása becsukja a részletes ablakokat (ne takarják egymást)
    const listToggle = $('sidebarToggle');
    if (listToggle) listToggle.addEventListener('click', () => {
        if ($('sidebar').classList.contains('open')) return;   // bezáráskor nincs teendő
        ui.listWasOpen = false;
        ['vttLineClose', 'vttStationClose'].forEach(id => { const b = $(id); if (b && b.offsetParent) b.click(); });
    }, true);

    // A fő frissítő függvény kiegészítése
    const origUpdateMap = updateMap;
    window.updateMap = function (fullUpdate) {
        origUpdateMap(fullUpdate);
        render(false);
    };

    window.addEventListener('scroll', () => {
        if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    });

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (selectedStationName || selectedLineName || ui.lineKey) {
            clearMapSelection(); ui.lineKey = null; scheduleUpdateMap(true);
        }
    });
})();
