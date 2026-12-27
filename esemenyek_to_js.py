"""Frissítés: python esemenyek_to_js.py  ->  az adatok/esemenyek.json fájlból újraírja az esemenyek.js fájlt (a „Történelem” fül adatai)."""
import json
data = json.load(open('adatok/esemenyek.json', encoding='utf-8'))
with open('esemenyek.js', 'w', encoding='utf-8') as f:
    f.write('/* Történelmi események – generált fájl. Szerkeszd az adatok/esemenyek.json-t, majd: python esemenyek_to_js.py */\n')
    f.write('window.VTT_ESEMENYEK = ' + json.dumps(data, ensure_ascii=False) + ';\n')
print(len(data), 'esemény -> esemenyek.js')
