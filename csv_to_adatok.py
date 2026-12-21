"""Frissítés: python csv_to_adatok.py vasut_adatok_javitott.csv  ->  újraírja az adatok.js fájlt."""
import json, sys
src = sys.argv[1] if len(sys.argv) > 1 else 'vasut_adatok_javitott.csv'
text = open(src, encoding='utf-8-sig').read()
with open('adatok.js', 'w', encoding='utf-8') as f:
    f.write('/* Magyar Vasúttörténeti Térkép – adatbázis (CSV). Frissítés: python csv_to_adatok.py <fájl.csv> */\n')
    f.write('window.VASUT_CSV = ' + json.dumps(text, ensure_ascii=False) + ';\n')
print('adatok.js frissítve:', src)
