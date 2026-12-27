/* VTT – Trianon: 1920 júniusában egy fénycsík körbefut a mai határ mentén, és levágja a határon túli vonalakat.
   A levágott szakasz fehéren felvillan, vörösre vált, majd szikrákra hullik; alatta ott marad a térkép szürke vonala.
   Saját rajzfelülete a térkép fölött van, és a map.latLngToContainerPoint vetítést használja, ezért a kamera mozgását is követi. A 3D nézetben nem fut. */
(function () {
    'use strict';
    const FUTAS = 4200, HULLAM = 0.24, UTOHANG = 1700;      // ms; km/ms: ilyen gyorsan terjed a rombolás a határtól kifelé; ms
    const LEG_TOBB_SZIKRA = 2600, KM_FOK = 111.2;
    let hatar = null, fut = null;

    /* A határ pontjai [szélesség, hosszúság, eddigi út km-ben], az északnyugati saroktól az óramutató járása szerint */
    async function hatarPontok() {
        if (hatar) return hatar;
        let g = (await fetch('adatok/magyarorszag_hatar.json').then(r => r.json())).gyuru.map(p => [p[1], p[0]]);
        if (g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1]) g.pop();
        const terulet = g.reduce((s, p, i) => { const q = g[(i + 1) % g.length]; return s + p[1] * q[0] - q[1] * p[0]; }, 0);
        if (terulet > 0) g.reverse();
        const tav = (p) => (p[0] - 48.01) ** 2 + ((p[1] - 17.16) * 0.67) ** 2, k = g.reduce((a, p, i) => (tav(p) < tav(g[a]) ? i : a), 0);
        g = g.slice(k).concat(g.slice(0, k + 1));
        let ut = 0;
        return (hatar = g.map((p, i) => { if (i) ut += km(g[i - 1], p); return [p[0], p[1], ut]; }));
    }
    const km = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.68) * KM_FOK;

    /* Mikor és honnan éri el a rombolás a szakaszt: a fénycsíktól kiinduló legkorábbi hullám */
    function utemez(szakaszok) {
        const teljes = hatar[hatar.length - 1][2];
        return szakaszok.map(s => {
            const kozep = [(s.coords[0][0] + s.coords[1][0]) / 2, (s.coords[0][1] + s.coords[1][1]) / 2];
            let t = Infinity, honnan = hatar[0];
            for (const p of hatar) {
                const ido = p[2] / teljes * FUTAS + km(p, kozep) / HULLAM;
                if (ido < t) { t = ido; honnan = p; }
            }
            return { ...s, t, honnan, kesz: false };
        });
    }

    function pottyKep(szin) {
        const c = document.createElement('canvas'); c.width = c.height = 64;
        const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, '#fff'); g.addColorStop(.18, szin); g.addColorStop(1, 'transparent');
        x.fillStyle = g; x.fillRect(0, 0, 64, 64);
        return c;
    }

    /* o: { doboz, terkep, szakaszok: [{ coords: [[szél, hossz], [szél, hossz]], szin, vastag, atlepi }], varj: ennyi ms múlva indul a fénycsík, vege() } */
    async function indit(o) {
        megall();
        const vaszon = document.createElement('canvas'), x = vaszon.getContext('2d');
        const en = fut = { vaszon, raf: 0, vege: o.vege };
        vaszon.className = 'vtt-trianon'; vaszon.setAttribute('aria-hidden', 'true');
        o.doboz.querySelector('#f-3d').after(vaszon);
        try { await hatarPontok(); } catch (_) { if (fut === en) megall(); return; }
        if (fut !== en) return;
        const lista = utemez(o.szakaszok), teljes = hatar[hatar.length - 1][2], szikrak = [], izzas = pottyKep('#ff8a5c'), feny = pottyKep('#ffe9d6');
        const utolso = Math.max(FUTAS, ...lista.map(s => s.t)) + UTOHANG, kezdet = performance.now() + o.varj;
        const vetit = (p) => { const q = o.terkep.latLngToContainerPoint(p); return [q.x, q.y]; };
        let kulcs = '', hatarXY = [], w = 0, h = 0, elozo = performance.now();

        /* A képernyőhelyeket csak akkor számoljuk újra, ha a kamera elmozdult */
        function helyek() {
            const a = vetit([48.5, 17]), b = vetit([46, 22.5]), W = o.doboz.clientWidth, H = o.doboz.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
            const uj = [...a, ...b, W, H].map(v => v.toFixed(1)).join();
            if (uj === kulcs) return;
            kulcs = uj;
            if (W !== w || H !== h) { w = W; h = H; vaszon.width = W * dpr; vaszon.height = H * dpr; x.setTransform(dpr, 0, 0, dpr, 0, 0); }
            hatarXY = hatar.map(vetit);
            lista.forEach(s => { s.a = vetit(s.coords[0]); s.b = vetit(s.coords[1]); });
        }
        function hol(ut) {                                   // a fénycsík feje a megtett út (km) alapján: [x, y, a következő határpont sorszáma]
            let i = hatar.findIndex(p => p[2] >= ut);
            if (i < 1) i = i < 0 ? hatar.length - 1 : 1;
            const p = hatar[i - 1], q = hatar[i], f = Math.min(1, (ut - p[2]) / ((q[2] - p[2]) || 1)), a = hatarXY[i - 1], b = hatarXY[i];
            return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, i];
        }
        const latszik = (p) => p[0] > -40 && p[1] > -40 && p[0] < w + 40 && p[1] < h + 40;
        function szikra(px, py, vx, vy, elet, meret) {
            if (szikrak.length < LEG_TOBB_SZIKRA) szikrak.push({ x: px, y: py, vx, vy, kor: 0, elet, meret });
        }
        function robban(s) {
            if (!latszik(s.a) && !latszik(s.b)) return;
            const h0 = vetit(s.honnan), mx = (s.a[0] + s.b[0]) / 2, my = (s.a[1] + s.b[1]) / 2, d = Math.hypot(mx - h0[0], my - h0[1]) || 1;
            const kx = (mx - h0[0]) / d, ky = (my - h0[1]) / d, hossz = Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1]);
            for (let i = 0, n = Math.min(14, 1 + Math.round(hossz / 4)); i < n; i++) {
                const f = Math.random(), v = 14 + Math.random() * 46, sz = (Math.random() - .5) * 60;
                szikra(s.a[0] + (s.b[0] - s.a[0]) * f, s.a[1] + (s.b[1] - s.a[1]) * f, kx * v - ky * sz, ky * v + kx * sz, 500 + Math.random() * 900, 1 + Math.random() * 1.6);
            }
            if (s.atlepi) for (let i = 0; i < 26; i++) {       // ahol a vonal átlépné a határt: erős szikraeső
                const sz = Math.random() * Math.PI * 2, v = 30 + Math.random() * 130;
                szikra(h0[0], h0[1], Math.cos(sz) * v + kx * 40, Math.sin(sz) * v + ky * 40, 350 + Math.random() * 700, 1.2 + Math.random() * 1.8);
            }
        }
        const ut = (sorok, szin, vastag, atl) => {
            if (!sorok.length || atl <= 0) return;
            x.globalAlpha = atl; x.strokeStyle = szin; x.lineWidth = vastag; x.beginPath();
            sorok.forEach(s => { x.moveTo(s.a[0], s.a[1]); x.lineTo(s.b[0], s.b[1]); });
            x.stroke();
        };
        function hatarVonal(i0, i1, veg, szin, vastag, atl) {
            if (atl <= 0) return;
            x.globalAlpha = atl; x.strokeStyle = szin; x.lineWidth = vastag; x.beginPath();
            for (let i = Math.max(0, i0); i < i1; i++) x[i === Math.max(0, i0) ? 'moveTo' : 'lineTo'](hatarXY[i][0], hatarXY[i][1]);
            x.lineTo(veg[0], veg[1]); x.stroke();
        }

        function kep(most) {
            if (fut !== en) return;
            const t = most - kezdet, dt = Math.min(50, most - elozo) / 1000; elozo = most;
            if (t > utolso) return megall();
            helyek();
            x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.clearRect(0, 0, w, h);
            const elsotet = Math.min(1, (t + o.varj) / 500) * Math.min(1, (utolso - t) / 900);
            x.fillStyle = `rgba(5,7,9,${(.3 * Math.max(0, elsotet)).toFixed(3)})`; x.fillRect(0, 0, w, h);
            x.lineCap = 'round'; x.lineJoin = 'round';

            /* vonalak: még ép (eredeti szín) → fehér villanás → vörös → elhalványul */
            const ep = new Map(), villan = [], vorosek = [[], [], [], [], [], []];
            lista.forEach(s => {
                const kor = t - s.t;
                if (kor < 0) { const k = s.szin + '|' + s.vastag; if (!ep.has(k)) ep.set(k, []); ep.get(k).push(s); return; }
                if (!s.kesz) { s.kesz = true; robban(s); }
                if (kor < 110) villan.push(s); else if (kor < 1010) vorosek[Math.floor((kor - 110) / 150)].push(s);
            });
            ep.forEach((l, k) => { const [szin, v] = k.split('|'); ut(l, '#0b0d0f', +v + 2, .6); ut(l, szin, +v, 1); });
            vorosek.forEach((l, i) => { ut(l, '#ff2b3a', 9 - i, .22 * (1 - i / 6)); ut(l, i ? '#ff3b47' : '#ff8d7a', 3.2 - i * .25, 1 - i / 6.5); });
            x.globalCompositeOperation = 'lighter';
            ut(villan, '#ff6a55', 11, .4); ut(villan, '#fff', 4, 1);

            /* a megtett határ izzik, a fej előtt még nincs semmi; a kör végén az egész határ felvillan, majd elhalványul */
            if (t > 0) {
                const korbe = t >= FUTAS, fej = hol(Math.min(1, t / FUTAS) * teljes), n = fej[2], ki = korbe ? Math.max(0, 1 - (t - FUTAS) / (utolso - FUTAS)) : 1, puffan = korbe ? Math.max(0, 1 - (t - FUTAS) / 500) : 0;
                hatarVonal(0, n, fej, '#ff5a3c', 7 + puffan * 9, (.2 + puffan * .35) * ki);
                hatarVonal(0, n, fej, '#ffd9c4', 1.6 + puffan * 2, .85 * ki);
                if (!korbe) {
                    [[34, .22, 9], [18, .4, 5], [8, .9, 3]].forEach(([d, a, v]) => hatarVonal(n - d, n, fej, '#fff1e6', v, a));
                    x.globalAlpha = 1; x.drawImage(izzas, fej[0] - 60, fej[1] - 60, 120, 120); x.drawImage(feny, fej[0] - 22, fej[1] - 22, 44, 44);
                    for (let i = 0; i < 3; i++) { const sz = Math.random() * 6.283, v = 20 + Math.random() * 90; szikra(fej[0], fej[1], Math.cos(sz) * v, Math.sin(sz) * v, 250 + Math.random() * 400, 1 + Math.random()); }
                }
            }

            /* szikrák: lassulva szállnak, közben fehérről vörösre hűlnek */
            for (let i = szikrak.length - 1; i >= 0; i--) {
                const p = szikrak[i]; p.kor += dt * 1000;
                if (p.kor >= p.elet) { szikrak[i] = szikrak[szikrak.length - 1]; szikrak.pop(); continue; }
                p.vx *= 1 - 1.6 * dt; p.vy = p.vy * (1 - 1.6 * dt) + 26 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
                const f = p.kor / p.elet;
                x.globalAlpha = 1 - f * f; x.fillStyle = f < .18 ? '#fff4e8' : f < .5 ? '#ff9a5a' : '#ff3b47';
                const m = p.meret * (1 - f * .5); x.fillRect(p.x - m / 2, p.y - m / 2, m, m);
            }
            en.raf = requestAnimationFrame(kep);
        }
        kep(performance.now());
    }
    function megall() {
        if (!fut) return;
        const f = fut; fut = null;
        cancelAnimationFrame(f.raf); f.vaszon.remove();
        if (f.vege) f.vege();
    }
    window.VTT_TRIANON = { indit, megall, fut: () => !!fut };
})();
