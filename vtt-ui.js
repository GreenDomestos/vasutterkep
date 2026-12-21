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

    /* ---------- Alsó sáv felépítése ---------- */
    const bar = document.createElement('div');
    bar.id = 'vttBar';
    bar.innerHTML = `
        <div id="vttSliderRow"><span id="vttDateSmall" aria-live="off"></span></div>
        <div id="vttControlsRow">
            <img id="vttLogo" src="vtt-logo.png" alt="VTT – Vasúttörténeti Térkép" width="735" height="344">
            <div class="vtt-col vtt-col--search">
                <input id="vttSearch" class="vtt-field" type="search" placeholder="Kereső" autocomplete="off"
                    aria-label="Állomás vagy vonal keresése" aria-controls="vttResults" aria-expanded="false">
                <div id="vttResults" role="listbox"></div>
                <button id="vttFilter" class="vtt-btn" type="button" aria-pressed="false">Filter</button>
            </div>
            <div class="vtt-col vtt-col--play">
                <div style="display:flex;gap:10px">
                    <button id="vttPlay" class="vtt-btn" type="button" aria-pressed="false" style="flex:1">Auto Play</button>
                </div>
                <div class="vtt-year-row">
                    <button id="vttYearBack" class="vtt-btn" type="button" aria-label="Egy évvel vissza">&#9664;</button>
                    <div id="vttYear" aria-live="polite">1846</div>
                    <button id="vttYearFwd" class="vtt-btn" type="button" aria-label="Egy évvel előre">&#9654;</button>
                </div>
            </div>
            <div id="vttStats"></div>
        </div>`;
    document.body.appendChild(bar);

    // A meglévő idővonal-csúszka és sebességválasztó átköltözik az alsó sávba
    $('vttSliderRow').insertBefore(slider, $('vttDateSmall'));
    slider.setAttribute('aria-label', 'Idővonal');
    speedSelect.setAttribute('aria-label', 'Lejátszási sebesség');
    speedSelect.className = 'vtt-btn';
    speedSelect.style.cssText = 'width:76px;padding:0 8px;text-align:center';
    $('vttPlay').parentElement.appendChild(speedSelect);

    const panels = document.createElement('div');
    panels.id = 'vttPanels';
    panels.innerHTML = `
        <section id="vttStation" class="vtt-panel vtt-panel--station" aria-label="Állomás adatai">
            <header class="vtt-panel-head">${ICON_PIN}<h2 id="vttStationTitle"></h2>
                <button class="vtt-x" type="button" id="vttStationClose" aria-label="Állomáspanel bezárása">${ICON_X}</button></header>
            <div class="vtt-panel-body" id="vttStationBody"></div>
        </section>
        <section id="vttLine" class="vtt-panel vtt-panel--line" aria-label="Vasútvonal adatai">
            <header class="vtt-panel-head">${ICON_ROUTE}<h2>Vasútvonal</h2>
                <button class="vtt-x" type="button" id="vttLineClose" aria-label="Vonalpanel bezárása">${ICON_X}</button></header>
            <div class="vtt-panel-body" id="vttLineBody"></div>
        </section>`;
    document.body.appendChild(panels);
    L.DomEvent.disableClickPropagation(panels);
    L.DomEvent.disableScrollPropagation(panels);
    L.DomEvent.disableClickPropagation(bar);
    L.DomEvent.disableScrollPropagation(bar);

    // Oldalsávok alapból csukva: a térkép a főszereplő
    $('sidebarLeft').classList.remove('open');
    $('sidebar').classList.remove('open');
    if (typeof syncSidebarToggleButtons === 'function') syncSidebarToggleButtons();

    /* ---------- Állapot ---------- */
    const ui = { lineKey: null, lastStation: undefined, lastLine: undefined, lastMonths: null, stationHtmlKey: '', lineHtmlKey: '' };
    let selRing = null;

    function currentMonths() {
        return getAbsoluteMonths(getMonthYearFromSliderValue(parseInt(slider.value, 10)));
    }
    function fmt(d) { return d ? formatTooltipDate(d) : ''; }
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
        const tl = [];
        if (entry.lineBuild) tl.push(['c-build', 'Építés kezdete', fmt(entry.lineBuild)]);
        const open = entry.stationOpen || entry.lineOpen;
        if (open) tl.push(['c-open', 'Megnyitás', fmt(open)]);
        if (entry.electrifyDate) tl.push(['c-elec', 'Villamosítás', fmt(entry.electrifyDate)]);
        (entry.closures || []).forEach(c => {
            tl.push(['c-close', 'Bezárás', fmt(c.start)]);
            if (c.reopen) tl.push(['c-open', 'Újranyitás', fmt(c.reopen)]);
            else if (c.permanent) tl.push(['c-close', 'Végleg megszűnt', '']);
        });
        const coord = hasValidCoords(st.coords)
            ? `${st.coords[0].toFixed(4)}°, ${st.coords[1].toFixed(4)}°`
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
            if (act) act.scrollIntoView({ block: 'center' });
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
        let left = 0, top = 0;
        if (!mobile) left = open ? panels.getBoundingClientRect().right : 0;
        else if (open) top = panels.getBoundingClientRect().bottom;
        const bottom = bar.getBoundingClientRect().height;
        return { left, top, bottom, size };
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
        panels.classList.toggle('m-line', !!ui.mobileLine || !$('vttStation').classList.contains('open'));
        if (anyOpen && !ui.panelsWereOpen) $('sidebarLeft').classList.remove('open');
        ui.panelsWereOpen = anyOpen;
        syncFilterButton();
    }

    /* ---------- Alsó sáv frissítése ---------- */
    function syncBar() {
        const val = parseInt(slider.value, 10);
        const max = parseInt(slider.max, 10) || 1;
        slider.style.setProperty('--vtt-pct', (val / max * 100).toFixed(2) + '%');
        const d = getMonthYearFromSliderValue(val);
        $('vttYear').textContent = d.year;
        $('vttDateSmall').textContent = dateDisplay.textContent;
        const play = $('vttPlay');
        play.setAttribute('aria-pressed', String(!!isPlaying));
        play.textContent = isPlaying ? 'Szünet' : 'Auto Play';
        const total = $('totalKm') ? $('totalKm').textContent : '0';
        const elec = $('elecKm') ? $('elecKm').textContent : '0';
        const closedWrap = $('statClosedWrap');
        const closedShown = closedWrap && closedWrap.style.display !== 'none';
        $('vttStats').innerHTML =
            `${esc($('statOpenLabel') ? $('statOpenLabel').textContent : 'Összesen kb.')} <b class="vtt-stat-green">${esc(total)}</b> km<br>` +
            `${esc($('statElecLabel') ? $('statElecLabel').textContent : 'ebből villamosított')} <b>${esc(elec)}</b> km` +
            (closedShown ? `<br>${esc($('statClosedLabel').textContent)} <b class="vtt-stat-red">${esc($('closedKm').textContent)}</b> km` : '');
    }

    function syncFilterButton() {
        const open = $('sidebarLeft').classList.contains('open');
        $('vttFilter').setAttribute('aria-pressed', String(open));
    }

    // A fő frissítő függvény kiegészítése
    const origUpdateMap = updateMap;
    window.updateMap = function (fullUpdate) {
        origUpdateMap(fullUpdate);
        syncBar();
        render(false);
    };

    /* ---------- Vezérlők ---------- */
    $('vttPlay').addEventListener('click', () => { togglePlay(); syncBar(); });
    $('vttYearBack').addEventListener('click', () => stepTimeSlider(-12));
    $('vttYearFwd').addEventListener('click', () => stepTimeSlider(12));
    $('vttFilter').addEventListener('click', (e) => {
        e.stopPropagation();
        const sb = $('sidebarLeft');
        const willOpen = !sb.classList.contains('open');
        sb.classList.toggle('open', willOpen);
        if (willOpen) {
            switchLeftPanel('filters');
            $('vttStation').classList.remove('open');
            $('vttLine').classList.remove('open');
            clearMapSelection();
            ui.lineKey = null;
            scheduleUpdateMap(true);
        }
        if (typeof syncSidebarToggleButtons === 'function') syncSidebarToggleButtons();
        syncFilterButton();
        scheduleMapResize();
    });
    $('sidebarLeftToggle').addEventListener('click', () => setTimeout(syncFilterButton, 0));
    slider.addEventListener('input', syncBar);

    document.addEventListener('keydown', (e) => {
        const t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            stepTimeSlider((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 12 : 1));
        } else if (e.key === ' ' && !(t && t.tagName === 'BUTTON')) {
            e.preventDefault();
            togglePlay(); syncBar();
        } else if (e.key === 'Escape') {
            if (selectedStationName || selectedLineName || ui.lineKey) {
                clearMapSelection(); ui.lineKey = null; scheduleUpdateMap(true);
            }
        }
    });

    /* ---------- Kereső ---------- */
    const search = $('vttSearch');
    const results = $('vttResults');
    let index = null;
    let hits = [];
    let activeHit = -1;

    function buildIndex() {
        if (!linesData.length) return null;
        const items = [];
        stationsMap.forEach(st => {
            const f = stationFields(st);
            const sub = norm(f.altNames) === norm(st.name) ? '' : f.altNames;
            items.push({ kind: 'station', id: st.name, label: st.name, sub, hay: norm(st.name + ' ' + f.altNames) });
        });
        linesData.forEach(l => {
            const label = lineLabel(l);
            items.push({ kind: 'line', id: l.key, label: stripLeadingLineNumbers(l.name) || l.name, num: label, sub: l.wikiName || '', hay: norm(label + ' ' + l.name + ' ' + (l.wikiName || '')) });
        });
        return items;
    }

    function runSearch() {
        const q = norm(search.value.trim());
        if (!q) { closeResults(); return; }
        if (!index) index = buildIndex();
        if (!index) return;
        const isNum = /^\d+[a-z]?$/.test(q);
        hits = index.filter(it => it.hay.includes(q)).map(it => {
            let score = it.hay.startsWith(q) ? 0 : 1;
            if (isNum && it.kind === 'line' && norm(it.num).split('/').includes(q)) score = -1;
            if (norm(it.label) === q) score = -2;
            return { it, score };
        }).sort((a, b) => a.score - b.score || a.it.label.localeCompare(b.it.label, 'hu')).slice(0, 14).map(x => x.it);
        activeHit = hits.length ? 0 : -1;
        drawResults();
    }

    function drawResults() {
        results.innerHTML = hits.length ? hits.map((h, i) =>
            `<button type="button" role="option" class="vtt-result${i === activeHit ? ' active' : ''}" data-i="${i}" aria-selected="${i === activeHit}">` +
            (h.kind === 'line' ? `<span class="vtt-result-kind">${esc(h.num)}</span>` : `<span class="vtt-result-kind" style="border-color:var(--vtt-purple);color:#c9a8ff">Áll.</span>`) +
            `<span>${esc(h.label)}</span>${h.sub ? `<small>${esc(h.sub.length > 32 ? h.sub.slice(0, 31) + '…' : h.sub)}</small>` : ''}</button>`
        ).join('') : '<div class="vtt-result-empty">Nincs találat</div>';
        results.classList.add('open');
        search.setAttribute('aria-expanded', 'true');
        results.querySelectorAll('.vtt-result').forEach(b => b.addEventListener('click', () => pick(hits[+b.dataset.i])));
    }

    function closeResults() {
        results.classList.remove('open');
        search.setAttribute('aria-expanded', 'false');
    }

    function pick(h) {
        if (!h) return;
        closeResults();
        search.value = h.kind === 'line' ? `${h.num} ${h.label}` : h.label;
        search.blur();
        $('sidebarLeft').classList.remove('open');
        if (h.kind === 'station') selectStation(h.id, true);
        else selectLine(h.id, true);
    }

    search.addEventListener('input', runSearch);
    search.addEventListener('focus', () => { if (search.value.trim()) runSearch(); });
    search.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!hits.length) return;
            e.preventDefault();
            activeHit = (activeHit + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
            drawResults();
        } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(hits[activeHit]);
        } else if (e.key === 'Escape') {
            closeResults();
        }
    });
    document.addEventListener('click', (e) => {
        if (!e.target.closest || !e.target.closest('.vtt-col--search')) closeResults();
    });

    syncBar();
})();
