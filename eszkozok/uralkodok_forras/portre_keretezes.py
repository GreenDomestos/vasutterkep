import json,hashlib,os,sys,cv2,numpy as np
from PIL import Image
P=json.load(open('people_all.json'))
OUT='/home/user/vasutterkep/kepek/uralkodok'
W,H=240,300
cas=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
def key(f): return hashlib.md5(f.replace(' ','_').encode()).hexdigest()[:10]
def find(f):
    for e in ('.jpg','.jpeg','.png','.tif'):
        p=f'orig/{key(f)}{e}'
        if os.path.exists(p): return p
for pid,(nev,f) in P.items():
    if not f: continue
    src=find(f)
    if not src: print('NINCS',pid); continue
    im=Image.open(src).convert('RGB'); w,h=im.size
    g=cv2.cvtColor(np.array(im),cv2.COLOR_RGB2GRAY)
    fs=cas.detectMultiScale(g,1.1,5,minSize=(max(30,w//12),max(30,w//12)))
    if pid in ('kallai_gyula','solyom','nemeth_miklos'): fs=[]
    if len(fs):
        x,y,fw,fh=max(fs,key=lambda r:r[2]*r[3]); cx,cy=x+fw/2,y+fh/2; ph=min(h,fh*3.4)
    else:
        cx,cy=w/2,h*0.28; ph=min(h,w*H/W*(1.0 if pid!='solyom' else 1.0))
    pw=ph*W/H
    if pw>w: pw=w; ph=pw*H/W
    x0=min(max(cx-pw/2,0),w-pw); y0=min(max(cy-ph*0.40,0),h-ph)
    c=im.crop((int(x0),int(y0),int(x0+pw),int(y0+ph))).resize((W,H),Image.LANCZOS)
    c.save(f'{OUT}/{pid}.jpg',quality=82,optimize=True)
    print('ok',pid,'arc' if len(fs) else 'kozep')
