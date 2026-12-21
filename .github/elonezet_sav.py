"""Feltűnő „ELŐNÉZET” sávot tesz egy HTML oldal aljára (a PR-előnézetekhez).

Használat: python3 elonezet_sav.py <html fájl> <PR száma>
"""
import sys

ut, szam = sys.argv[1], sys.argv[2]
sav = (
    '<div style="position:fixed;left:0;right:0;bottom:0;z-index:99999;'
    'background:#f5a623;color:#111;font:600 13px/1.4 sans-serif;text-align:center;'
    'padding:4px 8px;pointer-events:none">'
    f'ELŐNÉZET – PR #{szam}, még nincs az élő oldalon. '
    'A szerkesztő „Mentés a térképre” gombja innen is az élő térképre írna!</div>\n'
)
with open(ut, encoding='utf-8') as f:
    s = f.read()
i = s.rfind('</body>')
s = s[:i] + sav + s[i:] if i >= 0 else s + sav
with open(ut, 'w', encoding='utf-8') as f:
    f.write(s)
