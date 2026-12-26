import json,re,csv,unicodedata,sys
D=json.load(open('/tmp/w3/x/vonalak_cikkek.json'))
site=list(csv.DictReader(open('/tmp/d/vonalak.csv',encoding='utf-8-sig')))
HON={'január':1,'február':2,'március':3,'április':4,'május':5,'június':6,'július':7,'augusztus':8,'szeptember':9,'október':10,'november':11,'december':12}
def norm(s):
    s=unicodedata.normalize('NFKD',s.lower()); s=''.join(c for c in s if not unicodedata.combining(c)); return re.sub(r'[^a-z0-9 ]+',' ',s).split()
def clean(t):
    for _ in range(4): t=re.sub(r'\{\{[^{}]*\}\}','',t)
    t=re.sub(r'<ref[^>]*/>|<ref[^>]*>.*?</ref>','',t,flags=re.S)
    t=re.sub(r'<!--.*?-->','',t,flags=re.S)
    t=re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]',r'\1',t)
    t=re.sub(r"'{2,}",'',t); t=re.sub(r'<[^>]+>','',t)
    return re.sub(r'\s+',' ',t)
DATE=re.compile(r'(1[5-9]\d\d|20[0-2]\d)\.?(?:\s*(január|február|március|április|május|június|július|augusztus|szeptember|október|november|december)(?:\s*(\d{1,2})\b)?)?')
OPEN=re.compile(r'megnyit|átad|adták át|adták a forgalom|adták meg|nyitották meg|nyitották|nyílt meg|forgalomnak|forgalomba|üzembe|megindult a forgalom|megindult|megnyílt|elkészült|forgalmát|forgalom(?:mal)? megnyit',re.I)
BUILD=re.compile(r'építés|megépít|kezdőd|alapkő|lefektet',re.I)
CLOSE=re.compile(r'bezár|megszűn|forgalmát (?:megszüntet|leállít)|megszüntet|szüneteltet|felszám|elbont|lebont',re.I)
def fmt(m):
    y,mo,d=m.group(1),m.group(2),m.group(3)
    if mo and d and 1<=int(d)<=31: return f'{y}.{HON[mo]:02d}.{int(d):02d}.'
    if mo: return f'{y}.{HON[mo]:02d}.'
    return y
def events(txt,rx):
    out=[]
    for k in rx.finditer(txt):
        a,b=max(0,k.start()-110),min(len(txt),k.end()+110)
        win=txt[a:b]
        ds=[(abs((a+m.start())-k.start()),m) for m in DATE.finditer(win)]
        if not ds: continue
        dist,m=min(ds,key=lambda x:x[0])
        out.append((fmt(m),win.strip(),dist))
    return out
def pick(line):
    parts=[p for p in re.split(r'\s*[-–]\s*',re.sub(r'\(.*?\)','',line['nev'])) if p.strip()]
    if len(parts)<2: return None
    A,B=set(norm(parts[0])),set(norm(parts[-1]))
    cands=D['kereses'].get(line['szam'],[]); best=None
    for t in cands:
        T=set(norm(t)); sc=0
        if A<=T: sc+=2
        if B<=T: sc+=2
        if re.search(r'vasútvonal|vasút$|HÉV|kisvasút',t,re.I): sc+=1
        if re.search(r'állomás|megálló|megye|járás',t,re.I) and 'vasútvonal' not in t: sc-=3
        if not D['cikkek'].get(t): sc-=5
        if not best or sc>best[0]: best=(sc,t)
    return best
rows=[]
for ln in site:
    b=pick(ln)
    if not b or b[0]<3:
        rows.append([ln['szam'],ln['nev'],b[1] if b else '',b[0] if b else '','','','','','','nincs megbízható cikk']); continue
    art=D['cikkek'][b[1]]
    txt=clean((art.get('bevezeto','')+' '+art.get('tortenet','')))
    op=events(txt,OPEN); bl=events(txt,CLOSE); bd=events(txt,BUILD)
    op.sort(key=lambda x:(x[2],x[0])); 
    ycands=sorted({e[0] for e in op})
    first=min(op,key=lambda x:x[0]) if op else None
    near=min(op,key=lambda x:x[2]) if op else None
    cl=min(bl,key=lambda x:x[2]) if bl else None
    bu=min(bd,key=lambda x:x[0]) if bd else None
    rows.append([ln['szam'],ln['nev'],b[1],b[0],first[0] if first else '',near[0] if near else '',bu[0] if bu else '',cl[0] if cl else '',(near[1] if near else '')[:230],'ok' if op else 'cikk van, nyitási dátum nem található'])
w=csv.writer(open(sys.argv[1],'w',newline='',encoding='utf-8-sig'))
w.writerow(['vonal','vonal_neve','wikipedia_cikk','egyezes_pontszam','legkorabbi_nyitas_jelolt','legkozelebbi_nyitas_jelolt','epites_kezdete_jelolt','bezaras_jelolt','mondat','megjegyzes'])
w.writerows(rows)
import collections
print(len(rows),collections.Counter(r[9] for r in rows))
print(sum(1 for r in rows if r[4] and r[4]==r[5]),'jelölt egyezik (legkorábbi=legközelebbi)')
