/* A térkép által ténylegesen rajzolt szakaszok listája (a kiváltott állomásokat átugrókkal együtt) a nyomvonal_kereso.py-nak.
   Kell hozzá: Playwright, és az oldal egy helyi kiszolgálón.  node terkep_szakaszai.js http://localhost:8123/index.html KIMENET.json
   A NODE_CSOMAGOK változóban megadott mappából veszi a Leaflet és a PapaParse fájljait, ha a hálózat nem éri el őket. */
const { chromium } = require('playwright'), fs = require('fs');
(async () => {
    const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1440, height: 850 } }), N = process.env.NODE_CSOMAGOK;
    if (N) await p.route(/unpkg\.com|cdnjs|jsdelivr|arcgisonline|googleapis|gstatic/, r => {
        const u = r.request().url(), f = /leaflet\.js/.test(u) ? 'leaflet/dist/leaflet.js' : /papaparse/.test(u) ? 'papaparse/papaparse.min.js' : /chart/.test(u) ? 'chart.js/dist/chart.umd.js' : null;
        return f ? r.fulfill({ path: `${N}/${f}` }) : r.abort();
    });
    await p.goto(process.argv[2]);
    await p.waitForFunction(() => typeof segmentLayers !== 'undefined' && segmentLayers.length > 6000, null, { timeout: 50000 });
    await p.waitForTimeout(2000);
    const l = await p.evaluate(() => segmentLayers.map(x => x.meta).filter(m => !m.isBridge && m.szakasz && m.s1.allomasId && m.s2.allomasId).map(m => ({
        vonal: m.line.key, sorrend: m.segIndex, a: m.s1.allomasId, b: m.s2.allomasId, na: m.s1.name, nb: m.s2.name,
        bezarasok: m.szakasz.bezarasok || '', elbontas: m.szakasz.elbontas || '', ma: !m.erak || m.erak.some(e => e[1] === Infinity) })));
    fs.writeFileSync(process.argv[3], JSON.stringify(l)); console.log(l.length, 'szakasz');
    await b.close();
})();
