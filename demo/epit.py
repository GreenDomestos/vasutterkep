# A demo adatait (demo_szakaszok.json) JS-fájlba csomagolja, hogy a lap fájlként is megnyíljon.
# Használat: python epit.py demo_szakaszok.json
import sys, json
src = sys.argv[1] if len(sys.argv) > 1 else 'demo_szakaszok.json'
d = json.load(open(src, encoding='utf-8'))
open('demo_adatok.js', 'w', encoding='utf-8').write('window.DEMO_ADATOK=' + json.dumps(d, ensure_ascii=False, separators=(',', ':')) + ';\n')
print(len(d['p']), 'pont,', len(d['s']), 'szakasz')
