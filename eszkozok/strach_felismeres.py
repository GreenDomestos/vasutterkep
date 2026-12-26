import csv,re,unicodedata,collections,sys
csv.field_size_limit(10**9)
P='/mnt/project-files/vasutterkep/vasutallomasok_adatbazis_kesz/'
R=lambda p:list(csv.DictReader(open(p,encoding='utf-8-sig')))
def norm(s):
    s=unicodedata.normalize('NFKD',s.lower()); s=''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]','',s)
A={r['az']:r for r in R(P+'allomasok.csv')}
names=collections.defaultdict(set)
for az,r in A.items():
    names[az].add(norm(r['nev']))
    for n in re.split(r'[,;\n]',r['alt_nevek']): 
        if n.strip(): names[az].add(norm(n))
for r in R(P+'nevek.csv'): names[r['az']].add(norm(r['nev']))
va=collections.defaultdict(list)
for r in R(P+'vonal_allomasok.csv'): va[r['vonal']].append((int(r['sorrend']),r['az']))
for l in va: va[l].sort()
def find(line,name):
    n=norm(name); hits=[i for i,(s,az) in enumerate(va[line]) if n in names[az] or any(x.startswith(n) and len(n)>=4 for x in names[az] if x)]
    exact=[i for i,(s,az) in enumerate(va[line]) if n in names[az]]
    return exact or hits
ok=[];unc=[]
for r in csv.DictReader(open('/mnt/project-files/irodalom_kereses/strach_probakor.csv',encoding='utf-8-sig')):
    d=r['nyitas_datuma']; l=r['vonal_javaslat']; pts=re.split(r'[–]',r['szakasz_a_forrasban']); pts=[re.sub(r'\(.*\)','',p).strip() for p in pts]
    why=None
    if not re.fullmatch(r'\d{4}-\d\d-\d\d',d): why='nem napra pontos dátum'
    elif ' és ' in r['szakasz_a_forrasban'] or 'határ' in pts[0].lower(): why='összetett vagy határpont'
    elif l not in va: why='vonal nincs az adatbázisban'
    else:
        idx=[]
        for p in pts:
            h=find(l,p)
            if len(h)!=1: why=f'"{p}" állomás nem azonosítható egyértelműen a vonalon ({len(h)} találat)'; break
            idx.append(h[0])
        if not why and idx!=sorted(idx) and idx!=sorted(idx,reverse=True): why='sorrend nem egyezik'
    if why: unc.append((r,why)); continue
    a,b=min(idx),max(idx); r['_azs']=[az for s,az in va[l][a:b+1]]; ok.append(r)
print(len(ok),len(unc))
for r in ok: print('OK',r['vonal_javaslat'],r['szakasz_a_forrasban'],r['nyitas_datuma'],len(r['_azs'])-1,'szakasz')
for r,w in unc: print('BIZONYTALAN',r['vonal_javaslat'],r['szakasz_a_forrasban'],w)
import json
PG={('730','Tövis–Medgyes'):414,('680','Igló–Abos'):438,('520','Károlyváros–Fiume'):426}
out=collections.defaultdict(list)
for r in ok:
    pg=PG.get((r['vonal_javaslat'],r['szakasz_a_forrasban']))
    f='Strach (szerk.): Geschichte der Eisenbahnen der Österreichisch-Ungarischen Monarchie, III. kötet (%s), "%s" – %s' % (r['forras'].split(', ',1)[1].replace(' (OCR)','').replace('Gonda','Gonda fejezete').replace('Dobiecki','Dobiecki fejezete') if ', ' in r['forras'] else r['forras'], r['szakasz_a_forrasban'], ('PDF %d. oldal'%pg) if pg else 'oldalszám gépi olvasásból nem ismert, ellenőrizendő')
    out[r['vonal_javaslat']].append({'azs':r['_azs'],'datum':r['nyitas_datuma'].replace('-','.')+'.','forras':f})
json.dump(out,open('/home/user/work/strach.json','w'),ensure_ascii=False,indent=1)
w=csv.writer(open('/mnt/project-files/irodalom_kereses/strach_bizonytalan.csv','w',newline='',encoding='utf-8-sig'))
w.writerow(['vonal_javaslat','szakasz_a_forrasban','nyitas_datuma','miert_bizonytalan'])
for r,why in unc: w.writerow([r['vonal_javaslat'],r['szakasz_a_forrasban'],r['nyitas_datuma'],why])
