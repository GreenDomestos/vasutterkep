import json,hashlib,os,sys
from PIL import Image, ImageFilter, ImageChops
from rembg import new_session, remove
P=json.load(open('people.json'))
S=new_session('u2net_human_seg')
OUT='/home/user/vasutterkep/kepek/uralkodok'; os.makedirs(OUT,exist_ok=True)
def key(f): return hashlib.md5(f.replace(' ','_').encode()).hexdigest()[:10]
def find(f):
    for e in ('.jpg','.jpeg','.png','.tif'):
        p=f'orig/{key(f)}{e}'
        if os.path.exists(p): return p
only=set(sys.argv[1:])
for pid,(nev,f) in P.items():
    if only and pid not in only: continue
    src=find(f)
    if not src: print('NINCS',pid); continue
    im=Image.open(src).convert('RGB'); im.thumbnail((700,700))
    cut=remove(im,session=S,alpha_matting=False)
    a=cut.getchannel('A').point(lambda v:255 if v>128 else 0)
    bb=a.getbbox()
    if not bb: print('ÜRES',pid); continue
    cut=cut.crop(bb); a=a.crop(bb)
    w,h=cut.size
    if h>1.25*w:                       # csak a felsőtest: fej és váll
        cut=cut.crop((0,0,w,int(1.25*w))); a=a.crop((0,0,w,int(1.25*w)))
    # magasság 300 px
    k=300/cut.size[1]; cut=cut.resize((max(1,int(cut.size[0]*k)),300),Image.LANCZOS)
    # fehér papírszegély
    r=7; pad=r+3
    can=Image.new('RGBA',(cut.size[0]+2*pad,cut.size[1]+2*pad),(0,0,0,0)); can.paste(cut,(pad,pad),cut)
    al=can.getchannel('A').point(lambda v:255 if v>100 else 0)
    big=al.filter(ImageFilter.MaxFilter(2*r+1)).filter(ImageFilter.GaussianBlur(1.2))
    white=Image.new('RGBA',can.size,(250,248,242,255)); white.putalpha(big)
    white.alpha_composite(can)
    white.save(f'{OUT}/{pid}.webp',quality=84,method=6)
    print('ok',pid,white.size,flush=True)
