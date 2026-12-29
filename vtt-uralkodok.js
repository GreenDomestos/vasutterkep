/* VTT – ki vezette éppen az országot? Papírkivágás-portré az idővonal mellett (demó).
   Adatok: uralkodok.js (VTT_URALKODOK: személyek + három sáv: államfő, kormányfő, tényleges vezető).
   Az időt a #f-r (asztali) vagy a #vttDateText (telefon) mutatja; félig-kész hónapnál a hónap 15-ei napja dönt. */
(function () {
    'use strict';
    const D = window.VTT_URALKODOK;
    if (!D) return;
    const HONAP = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
    const ts = (s) => { const [y, m, d] = s.split('-').map(Number); return y * 372 + ((m || 1) - 1) * 31 + (d || 1); };   // összehasonlításra elég
    for (const s of ['allamfo', 'kormanyfo', 'vezeto', 'miniszter']) D[s].forEach(r => { r.a = ts(r[0]); r.z = ts(r[1]); });
    const mikor = (y, m) => y * 372 + m * 31 + 15;
    const kozben = (sav, t) => D[sav].find(r => r.a <= t && t < r.z);
    const FO_VEGE = ts('1989-10-07');                  // a rendszerváltás: onnantól a miniszterelnök a fő

    function ido() {
        const r = document.getElementById('f-r');
        if (r) { const q = Number(r.value); return [Math.floor(q / 12), q % 12]; }
        const t = (document.getElementById('vttDateText') || {}).textContent || '';
        const m = /(\d{4})\.\s*([a-záéíóöőúüű]+)/i.exec(t);
        return m ? [Number(m[1]), Math.max(0, HONAP.indexOf(m[2].toLowerCase()))] : null;
    }

    function szereplok(y, m) {
        const t = mikor(y, m);
        const al = kozben('allamfo', t), ko = kozben('kormanyfo', t), ve = kozben('vezeto', t), mi = kozben('miniszter', t);
        const fo = t >= FO_VEGE ? ko : (ve || al);
        const lista = [];
        const tesz = (r, cim) => {
            if (!r || !r[2]) return;
            const mar = lista.find(x => x.id === r[2]);
            if (mar) return;
            lista.push({ id: r[2], cim: r[3], biz: !!r[4] });
        };
        tesz(fo); [al, ve, ko].forEach(r => { if (r !== fo) tesz(r); });
        if (mi) { const n = lista.length; if (mi[2]) tesz(mi); else lista.push({ id: '', cim: mi[3], biz: false, nev: mi[3] }); if (lista.length > n) lista[n].min = true; }
        let megj = '';
        if (!ko && t >= ts('1849-08-11') && t < ts('1867-02-17')) megj = 'Önálló magyar kormány nélkül';
        return { lista, megj };
    }

    const tarolo = document.createElement('div');
    tarolo.id = 'vtt-ur';
    const kapcs = document.createElement('button');
    kapcs.type = 'button'; kapcs.id = 'vtt-ur-kapcs'; kapcs.setAttribute('role', 'switch');
    kapcs.title = 'Politikai mód: kik vezették az országot az adott évben';
    const sorban = !!document.getElementById('f-ll');      // asztali: a kapcsoló az idővonal sorainak neve között él
    kapcs.innerHTML = sorban ? 'Politikai mód' : '<i></i>Politikai mód';
    if (sorban) kapcs.classList.add('sorban');
    const doboz = document.createElement('aside');
    doboz.id = 'vtt-ur-lap';
    doboz.setAttribute('aria-label', 'Ki vezette az országot?');
    doboz.hidden = true;
    tarolo.append(doboz);
    (document.getElementById('f-mp') || document.body).append(tarolo);
    (sorban ? document.getElementById('f-ll') : document.getElementById('f-mp') || document.body).append(kapcs);
    let be = false;
    try { be = localStorage.getItem('vtt-politikai-mod') === '1'; } catch (e) { }
    const allas = () => { kapcs.setAttribute('aria-checked', be); tarolo.classList.toggle('be', be); utolso = null; rajz(); window.dispatchEvent(new Event('vtt-polit')); };
    kapcs.addEventListener('click', () => { be = !be; try { localStorage.setItem('vtt-politikai-mod', be ? '1' : '0'); } catch (e) { } allas(); });

    /* ---- Az idővonal politikai sávja: az uralkodók (a fő vezető) időszakai színes sávon, rajtuk pöttyként a közlekedésért felelős miniszterek ---- */
    const SZINEK = ['#c8553d', '#3d7fc8', '#c89b3d', '#6b9a4f', '#9a5fb0', '#3da3a3', '#b0607a', '#7b8794'];
    const sav = [];      // { a, z, id, cim }
    (function () {
        const hatar = [];
        ['allamfo', 'vezeto', 'kormanyfo'].forEach(s => D[s].forEach(r => { hatar.push(r.a, r.z); }));
        const pontok = [...new Set(hatar)].sort((x, y) => x - y);
        let szin = 0, elozo = null;
        for (let i = 0; i + 1 < pontok.length; i++) {
            const t = pontok[i];
            const ko = kozben('kormanyfo', t), ve = kozben('vezeto', t), al = kozben('allamfo', t);
            const fo = t >= FO_VEGE ? ko : (ve || al);
            if (!fo || !fo[2]) continue;
            const k = elozo && elozo.id === fo[2] && elozo.z === pontok[i] ? elozo : null;
            if (k) { k.z = pontok[i + 1]; continue; }
            if (!sav.some(x => x.id === fo[2])) szin = (szin + 1) % SZINEK.length;
            const mar = sav.find(x => x.id === fo[2]);
            elozo = { id: fo[2], cim: fo[3], a: pontok[i], z: pontok[i + 1], szin: mar ? mar.szin : SZINEK[szin] };
            sav.push(elozo);
        }
        sav.forEach(r => { r.ya = Math.floor(r.a / 372) + (r.a % 372) / 372; r.yz = Math.floor(r.z / 372) + (r.z % 372) / 372; });
    })();
    const miniszterek = D.miniszter.filter(r => r[2]).map(r => ({ id: r[2], cim: r[3], y: Math.floor(r.a / 372) + (r.a % 372) / 372 }));
    const nev = (id) => (D.szemelyek[id] || { n: id }).n;
    window.VTT_POLIT = {
        be: () => be,
        /* x: vászon, w: szélesség, X: év → képpont, sorY: a sáv közepe */
        rajz(x, w, X, sorY, YA, YZ) {
            if (!be) return;
            const h = 16, y0 = sorY - h / 2;
            sav.forEach(r => {
                if (r.yz < YA || r.ya > YZ) return;
                const a = Math.max(8, X(r.ya)), z = Math.min(w - 8, X(r.yz));
                if (z - a < .5) return;
                x.fillStyle = r.szin; x.fillRect(a, y0, Math.max(1, z - a - 1), h);
                x.font = '700 10px Montserrat, sans-serif'; x.textAlign = 'left'; x.fillStyle = '#fff';
                const t = nev(r.id).split(' ').slice(-1)[0], tw = x.measureText(t).width;
                if (z - a > tw + 10) { x.fillStyle = '#0b0d0f'; x.fillText(t, a + 5, sorY + 3.5); }
            });
            miniszterek.forEach(m => {
                if (m.y < YA || m.y > YZ) return;
                const a = X(m.y);
                x.beginPath(); x.arc(a, sorY, 3.6, 0, 7); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 1.4; x.strokeStyle = '#14191c'; x.stroke();
            });
        },
        /* az egér alatt álló sáv vagy pötty szövege */
        talal(px, X) {
            if (!be) return null;
            const m = miniszterek.map(m => [Math.abs(X(m.y) - px), m]).filter(q => q[0] < 7).sort((p, q) => p[0] - q[0])[0];
            if (m) return { x: X(m[1].y), html: `<b>${nev(m[1].id)}</b> ${m[1].cim}` };
            const r = sav.find(r => px >= X(r.ya) && px < X(r.yz));
            return r ? { x: px, html: `<b>${nev(r.id)}</b> ${r.cim}` } : null;
        }
    };

    let utolso = '';
    function rajz() {
        if (!be) { doboz.hidden = true; return; }
        const t = ido();
        if (!t) return;
        const [y, m] = t, { lista, megj } = szereplok(y, m);
        const kulcs = lista.map(x => x.id + x.cim).join('|') + megj;
        if (kulcs === utolso) return;
        utolso = kulcs;
        doboz.hidden = !lista.length && !megj;
        doboz.innerHTML = '<div class="ur-cim">Az ország vezetői</div><div class="ur-sor">' + lista.map((x, i) => {
            const p = x.id ? (D.szemelyek[x.id] || { n: x.id }) : { n: x.nev, k: null };
            const kep = p.k ? `<img src="kepek/uralkodok/${p.k}" alt="${p.n}" loading="lazy" decoding="async">` : '<div class="ur-nincs" aria-hidden="true"></div>';
            return `<figure class="ur-szemely${x.min ? ' min kicsi' : i ? ' kicsi' : ' fo'}${p.k ? '' : ' kepnelkul'}" title="${p.n} (${x.cim})${x.biz ? ', az évszám bizonytalan' : ''}">${kep}<figcaption><b>${p.n}</b><small>${x.cim}${x.biz ? ' *' : ''}</small></figcaption></figure>`;
        }).join('') + '</div>' + (megj ? `<div class="ur-megj">${megj}</div>` : '');
    }
    setInterval(rajz, 250); allas();
})();
