#!/usr/bin/env python3
"""A korabeli országhatárok (adatok/hatarok.js) előállítása.
Forrás: Natural Earth (közkincs) mai közigazgatási egységei (megyék, kerületek, községek), amelyekből a kor államait összerakjuk.
A régi határ tehát közelítés: a mai megye-, kerület- vagy községhatárok mentén fut.
Használat:  python3 hatarok_epites.py <ne_10m_admin_1_states_provinces.geojson> <ne_10m_admin_0_countries.geojson> <kimenet: adatok/hatarok.js>
Szükséges: pip install shapely"""
import json, sys
from shapely.geometry import shape, box, Polygon, mapping
from shapely.ops import unary_union

a1 = json.load(open(sys.argv[1]))['features']
a0 = json.load(open(sys.argv[2]))['features']
def U(gs):
    gs = [g.buffer(0.004) for g in gs]
    return unary_union(gs).buffer(-0.004)
def adm1(c, f=lambda p: True):
    return [shape(x['geometry']) for x in a1 if x['properties']['adm0_a3'] == c and f(x['properties'])]
def nev(*n): return lambda p: p['name'] in n
def orszag(c): return [shape(x['geometry']) for x in a0 if x['properties']['ADM0_A3'] == c]

HU = U(adm1('HUN'))
SK = U(adm1('SVK'))
AT_B = U(adm1('AUT', nev('Burgenland'))); AT = U(adm1('AUT')); AT_R = AT.difference(AT_B)
PREKMURJE = ['Moravske Toplice','Šalovci','Hodoš','Gornji Petrovci','Kuzma','Lendava','Dobrovnik','Kobilje','Rogašovci','Cankova','Črenšovci','Puconci','Grad','Murska Sobota','Turnišče','Velika Polana','Beltinci','Odranci']
SI = U(adm1('SVN')); SI_P = U(adm1('SVN', nev(*PREKMURJE))); SI_R = SI.difference(SI_P)
HR = U(adm1('HRV'))
HR_X = U(adm1('HRV', nev('Istarska','Zadarska','Šibensko-Kninska','Splitsko-Dalmatinska','Dubrovacko-Neretvanska')))
HR_K = HR.difference(HR_X)
HR_MED = U(adm1('HRV', nev('Medimurska')))
HR_BAR = U(adm1('HRV', nev('Osjecko-Baranjska'))).intersection(box(18.3, 45.62, 19.2, 46.2))
RS = U(adm1('SRB'))
BAC = ['Severno-Backi', 'Zapadno-Backi', 'Južno-Backi']
RS_BAC = U(adm1('SRB', nev(*BAC)))
RS_VOJ = U(adm1('SRB', nev(*BAC, 'Severno-Banatski', 'Srednje-Banatski', 'Južno-Banatski', 'Sremski')))
RS_R = RS.difference(RS_VOJ)
RO = U(adm1('ROU'))
RO_HU = U(adm1('ROU', nev('Satu Mare','Maramures','Salaj','Cluj','Bistrita-Nasaud','Mures','Harghita','Covasna','Bihor','Arad','Timis','Caras-Severin','Hunedoara','Alba','Sibiu','Brasov')))
RO_NT = U(adm1('ROU', nev('Satu Mare','Maramures','Salaj','Cluj','Bistrita-Nasaud','Mures','Harghita','Covasna'))).union(
        U(adm1('ROU', nev('Bihor'))).intersection(box(21.0, 46.0, 22.25, 47.6)))
RO_R = RO.difference(RO_HU)
UA_Z = U(adm1('UKR', nev('Transcarpathia')))
UA_R = U(adm1('UKR', nev("L'viv", "Ivano-Frankivs'k", 'Chernivtsi', "Ternopil'", 'Volyn', 'Rivne', "Khmel'nyts'kyy", 'Vinnytsya')))
CZ = U(adm1('CZE'))
PL = U(adm1('POL', nev('Silesian','Lesser Poland','Subcarpathian','Lower Silesian','Opole','Lublin','Świętokrzyskie','Łódź')))
BA = U(adm1('BIH'))
BG = U(orszag('BGR'))
# az 1938. novemberi első bécsi döntés: a Felvidék déli sávja (durva közelítés a döntés vonalából)
BECSI = Polygon([(17.55,46.9),(17.55,48.10),(18.1,48.20),(18.45,48.30),(18.7,48.33),(19.3,48.40),(19.75,48.42),(20.3,48.50),(20.55,48.78),(21.0,48.78),(21.35,48.85),(21.7,48.75),(22.0,48.7),(22.15,48.62),(22.7,48.5),(22.7,46.9)])
SK_S = SK.intersection(BECSI); SK_N = SK.difference(BECSI)
HR_ALL = HR

def egyes(*gs): return unary_union(gs)

# ---------- Korszakok. Minden csoport: kulcs, atomok, [[mikortól, magyar név, angol név], ...] ----------
def N(*t): return [list(x) for x in t]
KORSZAKOK = [
 dict(tol='1800-01', ig='1920-05', hun=egyes(HU, SK, AT_B, SI_P, HR_K, RS_VOJ, RO_HU, UA_Z), hunnev=N(('1800-01','Magyar Királyság','Kingdom of Hungary')), cs=[
   ('AUT', egyes(AT_R, SI_R, CZ, HR_X), N(('1846-01','Osztrák Császárság','Austrian Empire'), ('1867-03','Osztrák tartományok','Austrian lands'))),
   ('ROM', RO_R, N(('1846-01','Havasalföld és Moldva','Wallachia and Moldavia'), ('1862-01','Románia','Romania'))),
   ('SRB', RS_R, N(('1846-01','Szerbia','Serbia'))),
   ('BIH', BA, N(('1846-01','Oszmán Birodalom','Ottoman Empire'), ('1878-07','Bosznia-Hercegovina','Bosnia-Herzegovina'))),
   ('BUL', BG, N(('1846-01','Oszmán Birodalom','Ottoman Empire'), ('1878-03','Bulgária','Bulgaria'))),
   ('POL', PL, []), ('UKR', UA_R, [])]),
 dict(tol='1920-06', ig='1938-10', hun=HU, hunnev=N(('1920-06','Magyar Királyság','Kingdom of Hungary')), cs=[
   ('AUT', AT, N(('1920-06','Ausztria','Austria'))),
   ('CSK', egyes(CZ, SK, UA_Z), N(('1920-06','Csehszlovákia','Czechoslovakia'))),
   ('YUG', egyes(SI, HR, RS, BA), N(('1920-06','Szerb–Horvát–Szlovén Királyság','Kingdom of Serbs, Croats and Slovenes'), ('1929-10','Jugoszlávia','Yugoslavia'))),
   ('ROM', RO, N(('1920-06','Románia','Romania'))), ('BUL', BG, []), ('POL', PL, []), ('UKR', UA_R, [])]),
 dict(tol='1938-11', ig='1939-02', hun=egyes(HU, SK_S), hunnev=N(('1938-11','Magyar Királyság','Kingdom of Hungary')), cs=[
   ('AUT', AT, N(('1938-11','Német Birodalom (Ausztria)','German Reich (Austria)'))),
   ('CSK', egyes(CZ, SK_N, UA_Z), N(('1938-11','Csehszlovákia','Czecho-Slovakia'))),
   ('YUG', egyes(SI, HR, RS, BA), N(('1938-11','Jugoszlávia','Yugoslavia'))),
   ('ROM', RO, N(('1938-11','Románia','Romania'))), ('BUL', BG, []), ('POL', PL, []), ('UKR', UA_R, [])]),
 dict(tol='1939-03', ig='1940-08', hun=egyes(HU, SK_S, UA_Z), hunnev=N(('1939-03','Magyar Királyság','Kingdom of Hungary')), cs=[
   ('AUT', AT, N(('1939-03','Német Birodalom (Ausztria)','German Reich (Austria)'))),
   ('CZE', CZ, N(('1939-03','Cseh–Morva Protektorátus','Protectorate of Bohemia and Moravia'))),
   ('SVK', SK_N, N(('1939-03','Szlovák Állam','Slovak State'))),
   ('YUG', egyes(SI, HR, RS, BA), N(('1939-03','Jugoszlávia','Yugoslavia'))),
   ('ROM', RO, N(('1939-03','Románia','Romania'))), ('BUL', BG, []), ('POL', PL, []), ('UKR', UA_R, [])]),
 dict(tol='1940-09', ig='1941-03', hun=egyes(HU, SK_S, UA_Z, RO_NT), hunnev=N(('1940-09','Magyar Királyság','Kingdom of Hungary')), cs=[
   ('AUT', AT, N(('1940-09','Német Birodalom (Ausztria)','German Reich (Austria)'))),
   ('CZE', CZ, N(('1940-09','Cseh–Morva Protektorátus','Protectorate of Bohemia and Moravia'))),
   ('SVK', SK_N, N(('1940-09','Szlovák Állam','Slovak State'))),
   ('YUG', egyes(SI, HR, RS, BA), N(('1940-09','Jugoszlávia','Yugoslavia'))),
   ('ROM', RO.difference(RO_NT), N(('1940-09','Románia','Romania'))), ('BUL', BG, []), ('POL', PL, []), ('UKR', UA_R, [])]),
 dict(tol='1941-04', ig='1944-12', hun=egyes(HU, SK_S, UA_Z, RO_NT, RS_BAC, HR_MED, HR_BAR, SI_P), hunnev=N(('1941-04','Magyar Királyság','Kingdom of Hungary')), cs=[
   ('AUT', egyes(AT, SI_R), N(('1941-04','Német Birodalom','German Reich'))),
   ('CZE', CZ, N(('1941-04','Cseh–Morva Protektorátus','Protectorate of Bohemia and Moravia'))),
   ('SVK', SK_N, N(('1941-04','Szlovák Állam','Slovak State'))),
   ('NDH', egyes(HR.difference(egyes(HR_MED, HR_BAR)), BA), N(('1941-04','Független Horvát Állam','Independent State of Croatia'))),
   ('SRB', RS.difference(RS_BAC), N(('1941-04','Szerbia (megszállva)','Serbia (occupied)'))),
   ('ROM', RO.difference(RO_NT), N(('1941-04','Románia','Romania'))), ('BUL', BG, []), ('POL', PL, []), ('UKR', UA_R, [])]),
 dict(tol='1945-01', ig='1991-05', hun=HU, hunnev=N(('1945-01','Magyar Köztársaság','Republic of Hungary'), ('1949-08','Magyar Népköztársaság','People’s Republic of Hungary'), ('1989-10','Magyar Köztársaság','Republic of Hungary')), cs=[
   ('AUT', AT, N(('1945-01','Ausztria','Austria'))),
   ('CSK', egyes(CZ, SK), N(('1945-01','Csehszlovákia','Czechoslovakia'))),
   ('SZU', egyes(UA_Z, UA_R), N(('1945-01','Szovjetunió','Soviet Union'))),
   ('YUG', egyes(SI, HR, RS, BA), N(('1945-01','Jugoszlávia','Yugoslavia'))),
   ('ROM', RO, N(('1945-01','Románia','Romania'))), ('BUL', BG, []), ('POL', PL, [])]),
 dict(tol='1991-06', ig='1992-12', hun=HU, hunnev=N(('1991-06','Magyar Köztársaság','Republic of Hungary')), cs=[
   ('AUT', AT, N(('1991-06','Ausztria','Austria'))),
   ('CSK', egyes(CZ, SK), N(('1991-06','Csehszlovákia','Czechoslovakia'))),
   ('UKR', egyes(UA_Z, UA_R), N(('1991-06','Szovjetunió','Soviet Union'), ('1991-12','Ukrajna','Ukraine'))),
   ('SLO', SI, N(('1991-06','Szlovénia','Slovenia'))), ('HRV', HR, N(('1991-06','Horvátország','Croatia'))),
   ('SRB', egyes(RS, BA), N(('1991-06','Jugoszlávia','Yugoslavia'))),
   ('ROM', RO, N(('1991-06','Románia','Romania'))), ('BUL', BG, []), ('POL', PL, [])]),
 dict(tol='1993-01', ig='9999-12', hun=HU, hunnev=N(('1993-01','Magyarország','Hungary')), cs=[
   ('AUT', AT, N(('1993-01','Ausztria','Austria'))), ('CZE', CZ, N(('1993-01','Csehország','Czechia'))),
   ('SVK', SK, N(('1993-01','Szlovákia','Slovakia'))), ('UKR', egyes(UA_Z, UA_R), N(('1993-01','Ukrajna','Ukraine'))),
   ('SLO', SI, N(('1993-01','Szlovénia','Slovenia'))), ('HRV', HR, N(('1993-01','Horvátország','Croatia'))),
   ('SRB', RS, N(('1993-01','Szerbia','Serbia'))), ('BIH', BA, N(('1993-01','Bosznia-Hercegovina','Bosnia-Herzegovina'))),
   ('ROM', RO, N(('1993-01','Románia','Romania'))), ('BUL', BG, []), ('POL', PL, [])]),
]
KLIP = box(13.0, 43.4, 27.6, 50.8)
def gyurak(g):
    g = g.intersection(KLIP).simplify(0.012, preserve_topology=True)
    ps = [g] if g.geom_type == 'Polygon' else [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']
    ps = [p for p in ps if p.area > 0.02]
    return [[[round(y, 3), round(x, 3)] for x, y in p.exterior.coords] for p in ps]
def cimke(g):
    g = g.intersection(KLIP)
    ps = [g] if g.geom_type == 'Polygon' else [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']
    if not ps: return None
    p = max(ps, key=lambda q: q.area).representative_point()
    return [round(p.y, 2), round(p.x, 2)]
ki = []
for k in KORSZAKOK:
    cs = []   # a szomszédok határát nem rajzoljuk: csak Magyarország saját körvonala kell
    ki.append(dict(tol=k['tol'], ig=k['ig'], hun=dict(r=gyurak(k['hun']), c=cimke(k['hun']), n=k['hunnev']), cs=[c for c in cs if c['r']]))
s = json.dumps(ki, ensure_ascii=False, separators=(',', ':'))
open(sys.argv[3], 'w').write('/* A korabeli országhatárok – eszkozok/hatarok_epites.py készíti a Natural Earth mai egységeiből; közelítés, nem pontos történeti határ. */\nwindow.VTT_HATAROK=' + s + ';\n')
print(len(s) // 1024, 'KB')
