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
    kapcs.innerHTML = '<i></i>Politikai mód';
    const doboz = document.createElement('aside');
    doboz.id = 'vtt-ur-lap';
    doboz.setAttribute('aria-label', 'Ki vezette az országot?');
    doboz.hidden = true;
    tarolo.append(kapcs, doboz);
    (document.getElementById('f-mp') || document.body).appendChild(tarolo);
    let be = false;
    try { be = localStorage.getItem('vtt-politikai-mod') === '1'; } catch (e) { }
    const allas = () => { kapcs.setAttribute('aria-checked', be); tarolo.classList.toggle('be', be); utolso = null; rajz(); };
    kapcs.addEventListener('click', () => { be = !be; try { localStorage.setItem('vtt-politikai-mod', be ? '1' : '0'); } catch (e) { } allas(); });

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
