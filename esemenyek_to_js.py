"""Frissítés: python esemenyek_to_js.py  ->  az adatok/esemenyek.json, adatok/balesetek.json és adatok/mutatok.json fájlból újraírja az esemenyek.js fájlt (a Történet, a Balesetek és a Számok fül adatai).
A balesetek.json csoportjai: vonat, busz, merenylet, egyeb, veszelyeztetes; az `esemeny` mező az esemenyek.json azonos esetére mutat."""
import json
data = json.load(open('adatok/esemenyek.json', encoding='utf-8'))
mut = json.load(open('adatok/mutatok.json', encoding='utf-8'))
bal = json.load(open('adatok/balesetek.json', encoding='utf-8'))
with open('esemenyek.js', 'w', encoding='utf-8') as f:
    f.write('/* Történelmi események és mutatók – generált fájl. Szerkeszd az adatok/esemenyek.json, balesetek.json és mutatok.json fájlt, majd: python esemenyek_to_js.py */\n')
    f.write('window.VTT_ESEMENYEK = ' + json.dumps(data, ensure_ascii=False) + ';\n')
    f.write('window.VTT_MUTATOK = ' + json.dumps(mut, ensure_ascii=False) + ';\n')
    f.write('window.VTT_BALESETEK = ' + json.dumps(bal, ensure_ascii=False) + ';\n')
print(len(data), 'esemény,', len(bal), 'baleset -> esemenyek.js')
