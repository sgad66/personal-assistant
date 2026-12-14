"""Coordinate systems and premultiplied-alpha utilities for the study film."""
import sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
if (ROOT/'lib').exists():
    sys.path.insert(0, str(ROOT/'lib'))
import numpy as np
import cv2
cv2.setNumThreads(3)
ART = ROOT/'art'
ASSETS=ROOT/'assets'
WORK=ROOT/'work'
REVIEW=ROOT/'review'
RENDERS=ROOT/'renders'
for folder in [ASSETS, WORK, REVIEW, RENDERS]:
    folder.mkdir(exist_ok=True,parents=True)
W,H=1672,941
CW,CH=1536,1024
# Plate space in pixels at 1672 x 941. One stable crop, no animated camera.
FRAME=(96.,85.,1480.,832.5)
# Character space in pixels at 1536 x 1024. Pen nib at (574,1018).
ORIGIN=np.array([619.,194.],np.float32)
UNIT=.4215
FPS=30
FRAMES=600
TAU=np.pi*2
def world(p): return np.asarray(p)*UNIT+ORIGIN
def local(p): return (np.asarray(p)-ORIGIN)/UNIT
def saturate(x): return np.clip(x,0.,1.)
def smooth(t):
    t=saturate(t)
    return t*t*(3.-2.*t)
def ramp(lo,hi,x): return smooth((x-lo)/(hi-lo))
def mix(a,b,x): return a+(b-a)*x
def ease5(t):
    t=saturate(t)
    return t*t*t*(t*(t*6-15)+10)
def u8(a): return np.clip(a+.5,0.,255.).astype(np.uint8)
def load(p):
    a=cv2.imread(str(p),cv2.IMREAD_UNCHANGED)
    if a is None: raise FileNotFoundError(p)
    return cv2.cvtColor(a,cv2.COLOR_BGRA2RGBA)
def art(name): return load(ART/(name+'.png'))
def get(name): return load(ASSETS/(name+'.png'))
def save(p,im):
    a=im if im.dtype==np.uint8 else u8(im)
    if a.ndim==3: a=cv2.cvtColor(a,cv2.COLOR_RGBA2BGRA if a.shape[2]==4 else cv2.COLOR_RGB2BGR)
    if not cv2.imwrite(str(p),a): raise IOError(str(p))
def asset(name,im): save(ASSETS/(name+'.png'),im)
def pm(im):
    out=im.copy()
    out[:,:,:3]=u8(out[:,:,:3]*(out[:,:,3:4].astype(np.float32)/255))
    return out
def unpm(im):
    out=im.copy()
    out[:,:,:3]=u8(out[:,:,:3]*(255/np.maximum(out[:,:,3:4].astype(np.float32),1)))
    return out
def alpha(im,mask):
    out=im.copy()
    out[:,:,3]=u8(mask*im[:,:,3])
    return out
def tint(im,mask,c):
    out=im.copy()
    out[:,:,:3]=u8(mix(im[:,:,:3].astype(np.float32),np.float32(c),mask[...,None]))
    return out
def over(dst,src):
    """Straight-alpha source over opaque plate."""
    a=src[:,:,3:4].astype(np.float32)/255.
    dst[:,:,:3]=u8(mix(dst[:,:,:3].astype(np.float32),src[:,:,:3],a))
    return dst
def gradient(im,strength=.25,sigma=.92):
    im=im.copy()
    rgb=im[:,:,:3]
    im[:,:,:3]=cv2.addWeighted(rgb,1.+strength,cv2.GaussianBlur(rgb,(0,0),sigma),-strength,0)
    return im
def blur(a,r): return cv2.GaussianBlur(a,(0,0),r) if r>0 else a
def mask(path,wh=(W,H),feather=0):
    """Hand-registered curve or polygon. Coordinate pairs are lines; 4 / 6 numbers give quadratic / cubic handles."""
    import skia
    surface=skia.Surface(*wh)
    canvas=surface.getCanvas()
    canvas.clear(0)
    p=skia.Path()
    for i,point in enumerate(path):
        if i==0: p.moveTo(*point)
        elif len(point)==2:p.lineTo(*point)
        elif len(point)==4:p.quadTo(*point)
        else:p.cubicTo(*point)
    p.close()
    canvas.drawPath(p,skia.Paint(AntiAlias=True,Color=skia.ColorWHITE))
    a=np.asarray(surface.makeImageSnapshot())[:,:,3].astype(np.float32)/255
    return blur(a,feather)
def oval(x,y,cx,cy,rx,ry):
    return np.exp(-((x-cx)/rx)**2-((y-cy)/ry)**2)
def texture(rgb,a):
    out=np.empty((*a.shape,4),np.uint8)
    out[:,:,:3]=rgb
    out[:,:,3]=u8(255*saturate(a))
    return out
def combine(bottom,top):
    """Straight-alpha RGBA over transparent RGBA."""
    a=top[:,:,3:4].astype(np.float32)/255.
    b=(1.-a)*bottom[:,:,3:4]/255.
    return u8(np.dstack(((top[:,:,:3]*a+bottom[:,:,:3]*b)/np.maximum(a+b,1.e-8),255*(a+b))))
def open_cel(name):
    im=art(name)
    if im.shape[:2]!=(CH,CW): raise ValueError((name, im.shape))
    im[:,:,3]=u8(saturate((im[:,:,3].astype(np.float32)-4.)/244.)*255.)
    return im
def mat(pos,deg=0,scale=1.):
    c,s=np.cos(np.deg2rad(deg)),np.sin(np.deg2rad(deg))
    return np.array([[scale*c,-scale*s,pos[0]],[scale*s,scale*c,pos[1]]],np.float32)
def place(plate,cel,pos=ORIGIN,deg=0.,scale=UNIT):
    a=cv2.warpAffine(pm(cel),mat(pos,deg,scale),(W,H),flags=cv2.INTER_LANCZOS4)
    return over(plate,unpm(a))
def crop(im,width=1920):
    x,y,w,h=FRAME
    return cv2.warpAffine(im,np.float32([[1,0,-x],[0,1,-y]])*(width/w),(width,width*9//16),flags=cv2.INTER_LANCZOS4)
