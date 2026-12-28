# A „ki vezette az országot?” idővonal adatai. Forrás: a magyar miniszterelnökök és államfők Wikipedia-listái.
# Dátum: ÉÉÉÉ-HH-NN; a 5. mező 1 = bizonytalan. Futtatás: python3 uralkodok_adat.py <meta.json> <people.json>
# Kimenet: ../uralkodok.js (a képek a kepek/uralkodok/ mappában, szerző és licenc a személyek mellett).
import json, sys, os
ALLAMFO = [
 ('1800-01-01','1848-12-02','ferdinand','király'),
 ('1848-12-02','1849-04-14','ferencjozsef','császár és király'),
 ('1849-04-14','1849-08-11','kossuth','kormányzó-elnök'),
 ('1849-08-11','1916-11-21','ferencjozsef','császár és király'),
 ('1916-11-21','1918-11-16','karoly4','király'),
 ('1918-11-16','1919-03-21','karolyi_m','köztársasági elnök'),
 ('1919-03-21','1919-08-01','garbai_sandor','a Kormányzótanács elnöke'),
 ('1919-08-01','1919-08-07','peidl_gyula','ideiglenes vezető',1),
 ('1919-08-07','1919-08-23','habsburg_j','kormányzó'),
 ('1919-08-23','1919-11-24','friedrich_istvan','ideiglenes vezető',1),
 ('1919-11-24','1920-03-01','huszar_karoly','ideiglenes vezető',1),
 ('1920-03-01','1944-10-16','horthy','kormányzó'),
 ('1944-10-16','1945-04-04','szalasi','nemzetvezető'),
 ('1945-04-04','1946-02-01',None,'Nemzeti Főtanács (testület)',1),
 ('1946-02-01','1948-08-03','tildy','köztársasági elnök'),
 ('1948-08-03','1950-04-26','szakasits','köztársasági elnök, majd az Elnöki Tanács elnöke'),
 ('1950-04-26','1952-08-14','ronai','az Elnöki Tanács elnöke'),
 ('1952-08-14','1967-04-14','dobi','az Elnöki Tanács elnöke'),
 ('1967-04-14','1987-06-25','losonczi','az Elnöki Tanács elnöke'),
 ('1987-06-25','1988-06-29','nemethk','az Elnöki Tanács elnöke'),
 ('1988-06-29','1989-10-23','straub','az Elnöki Tanács elnöke'),
 ('1989-10-23','1990-05-02','szuros','ideiglenes köztársasági elnök'),
 ('1990-05-02','2000-08-04','goncz','köztársasági elnök'),
 ('2000-08-04','2005-08-05','madl','köztársasági elnök'),
 ('2005-08-05','2010-08-06','solyom','köztársasági elnök'),
 ('2010-08-06','2012-04-02','schmitt','köztársasági elnök'),
 ('2012-04-02','2012-05-10','kover','megbízott elnök'),
 ('2012-05-10','2022-05-10','ader','köztársasági elnök'),
 ('2022-05-10','2024-02-26','novak','köztársasági elnök'),
 ('2024-02-26','2024-03-05','kover','megbízott elnök'),
 ('2024-03-05','2026-07-19','sulyok','köztársasági elnök'),
 ('2026-07-19','2026-08-19','forsthoffer','megbízott elnök'),
 ('2026-08-19','2100-01-01','baka','köztársasági elnök'),
]
KORMANYFO = [
 ('1800-01-01','1847-01-13','jozsef_nador','nádor (a király helytartója)'),
 ('1847-11-14','1848-03-17','istvan_nador','nádor (a király helytartója)'),
 ('1848-03-17','1848-10-02','batthyany','miniszterelnök'),
 ('1848-10-02','1849-05-02','kossuth','a Honvédelmi Bizottmány elnöke'),
 ('1849-05-02','1849-08-11','szemere','miniszterelnök'),
 ('1867-02-17','1871-11-14','andrassy_gyula','miniszterelnök'),
 ('1871-11-14','1872-12-04','lonyay_menyhert','miniszterelnök'),
 ('1872-12-04','1874-03-21','szlavy_jozsef','miniszterelnök'),
 ('1874-03-21','1875-03-02','bitto_istvan','miniszterelnök'),
 ('1875-03-02','1875-10-20','wenckheim_bela','miniszterelnök'),
 ('1875-10-20','1890-03-13','tisza_kalman','miniszterelnök'),
 ('1890-03-13','1892-11-17','szapary_gyula','miniszterelnök'),
 ('1892-11-17','1895-01-14','wekerle_sandor','miniszterelnök'),
 ('1895-01-14','1899-02-26','banffy_dezso','miniszterelnök'),
 ('1899-02-26','1903-06-27','szell_kalman','miniszterelnök'),
 ('1903-06-27','1903-11-03','khuen-hedervary_karoly','miniszterelnök'),
 ('1903-11-03','1905-06-18','tisza_istvan','miniszterelnök'),
 ('1905-06-18','1906-04-08','fejervary_geza','miniszterelnök'),
 ('1906-04-08','1910-01-17','wekerle_sandor','miniszterelnök'),
 ('1910-01-17','1912-04-22','khuen-hedervary_karoly','miniszterelnök'),
 ('1912-04-22','1913-06-10','lukacs_laszlo','miniszterelnök'),
 ('1913-06-10','1917-06-15','tisza_istvan','miniszterelnök'),
 ('1917-06-15','1917-08-20','esterhazy_moric','miniszterelnök'),
 ('1917-08-20','1918-10-31','wekerle_sandor','miniszterelnök'),
 ('1918-10-31','1919-01-11','karolyi_m','miniszterelnök'),
 ('1919-01-11','1919-03-21','berinkey_denes','miniszterelnök'),
 ('1919-03-21','1919-08-01','garbai_sandor','a Kormányzótanács elnöke'),
 ('1919-08-01','1919-08-07','peidl_gyula','miniszterelnök'),
 ('1919-08-07','1919-11-24','friedrich_istvan','miniszterelnök'),
 ('1919-11-24','1920-03-15','huszar_karoly','miniszterelnök'),
 ('1920-03-15','1920-07-19','simonyi-semadam_sandor','miniszterelnök'),
 ('1920-07-19','1921-04-14','teleki_pal','miniszterelnök'),
 ('1921-04-14','1931-08-24','bethlen_istvan','miniszterelnök'),
 ('1931-08-24','1932-10-01','karolyi_gyula','miniszterelnök'),
 ('1932-10-01','1936-10-06','gombos_gyula','miniszterelnök'),
 ('1936-10-06','1938-05-14','daranyi_kalman','miniszterelnök'),
 ('1938-05-14','1939-02-16','imredy_bela','miniszterelnök'),
 ('1939-02-16','1941-04-03','teleki_pal','miniszterelnök'),
 ('1941-04-03','1942-03-09','bardossy_laszlo','miniszterelnök'),
 ('1942-03-09','1944-03-22','kallay_miklos','miniszterelnök'),
 ('1944-03-22','1944-08-29','sztojay_dome','miniszterelnök'),
 ('1944-08-29','1944-10-16','lakatos_geza','miniszterelnök'),
 ('1944-10-16','1944-12-22','szalasi','miniszterelnök'),
 ('1944-12-22','1945-11-15','miklos_bela','miniszterelnök'),
 ('1945-11-15','1946-02-04','tildy','miniszterelnök'),
 ('1946-02-04','1947-05-31','nagy_ferenc','miniszterelnök'),
 ('1947-05-31','1948-12-10','dinnyes_lajos','miniszterelnök'),
 ('1948-12-10','1952-08-14','dobi','miniszterelnök'),
 ('1952-08-14','1953-07-04','rakosi','miniszterelnök'),
 ('1953-07-04','1955-04-18','nagy_imre','miniszterelnök'),
 ('1955-04-18','1956-10-24','hegedus_andras','miniszterelnök'),
 ('1956-10-24','1956-11-04','nagy_imre','miniszterelnök'),
 ('1956-11-04','1958-01-28','kadar','miniszterelnök'),
 ('1958-01-28','1961-09-13','munnich_ferenc','miniszterelnök'),
 ('1961-09-13','1965-06-30','kadar','miniszterelnök'),
 ('1965-06-30','1967-04-14','kallai_gyula','miniszterelnök'),
 ('1967-04-14','1975-05-15','fock_jeno','miniszterelnök'),
 ('1975-05-15','1987-06-25','lazar_gyorgy','miniszterelnök'),
 ('1987-06-25','1988-11-24','grosz','miniszterelnök'),
 ('1988-11-24','1990-05-23','nemeth_miklos','miniszterelnök'),
 ('1990-05-23','1993-12-12','antall_jozsef','miniszterelnök'),
 ('1993-12-12','1994-07-15','boross_peter','miniszterelnök'),
 ('1994-07-15','1998-07-06','horn_gyula','miniszterelnök'),
 ('1998-07-06','2002-05-27','orban_viktor','miniszterelnök'),
 ('2002-05-27','2004-09-29','medgyessy_peter','miniszterelnök'),
 ('2004-09-29','2009-04-14','gyurcsany_ferenc','miniszterelnök'),
 ('2009-04-14','2010-05-29','bajnai_gordon','miniszterelnök'),
 ('2010-05-29','2026-05-09','orban_viktor','miniszterelnök'),
 ('2026-05-09','2100-01-01','magyar_p','miniszterelnök'),
]
# A tényleges vezető ott, ahol nem az államfő vagy a miniszterelnök volt (pártvezetők)
VEZETO = [
 ('1919-03-21','1919-08-01','kun','külügyi népbiztos, a tényleges vezető',1),
 ('1945-04-04','1956-07-18','rakosi','a kommunista párt főtitkára, első titkára',1),
 ('1956-07-18','1956-10-25','gero','a párt első titkára'),
 ('1956-10-25','1988-05-22','kadar','a párt első titkára, majd főtitkára'),
 ('1988-05-22','1989-06-23','grosz','a párt főtitkára'),
 ('1989-06-23','1989-10-07','nyers','a párt elnöke'),
]
def main(meta, people):
    P = json.load(open(people)); M = json.load(open(meta))
    sz = {}
    for sav in (ALLAMFO, KORMANYFO, VEZETO):
        for r in sav:
            if r[2]: sz[r[2]] = None
    hiany = [k for k in sz if k not in P]
    if hiany: raise SystemExit('Nincs a névsorban: ' + ', '.join(hiany))
    for k in sz:
        nev, fajl = P[k]; m = M.get(fajl, {})
        kep = k + '.webp' if os.path.exists(f'../kepek/uralkodok/{k}.webp') else None
        sz[k] = {'n': nev, 'k': kep, 'f': fajl, 'sz': m.get('Artist', '')[:120], 'l': m.get('LicenseShortName', '')}
    d = {'szemelyek': sz, 'allamfo': [list(r) for r in ALLAMFO], 'kormanyfo': [list(r) for r in KORMANYFO], 'vezeto': [list(r) for r in VEZETO]}
    open('../uralkodok.js', 'w', encoding='utf-8').write('/* Ezt az eszkozok/uralkodok_adat.py írja, ne kézzel szerkeszd. */\nwindow.VTT_URALKODOK = ' + json.dumps(d, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(len(sz), 'személy,', sum(1 for v in sz.values() if v['k']), 'képpel')
if __name__ == '__main__': main(*sys.argv[1:3])
