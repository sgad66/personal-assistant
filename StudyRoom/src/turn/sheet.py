"""Bound leaf. The gripping hand supplies position and tangent. No turn keys on the leaf.

A camera-compensated thin shell has a fixed spine and three flexural modes:
roll across the spine, torsion into the free corner, and local pad curvature.
After separation the roll integrates the departing velocity under gravity, drag
and dissipative contact with the page block.
"""
from dataclasses import dataclass
from .anatomy import *
from scipy.spatial import cKDTree

def grid(n,m):
    a,b=np.mgrid[:n-1,:m-1].reshape(2,-1)
    i=a*m+b
    return np.vstack([np.stack((i,i+1,i+1+m),1),np.stack((i,i+1+m,i+m),1)]).astype('i4')

# Shorter steps under the top corner and along the seam.
us=np.r_[np.linspace(0,PICK_U,61),np.linspace(PICK_U,1,5)[1:]]
vs=np.r_[np.linspace(0,.09,11),np.linspace(.09,1,59)[1:]]
U,V=np.meshgrid(us,vs)
PI,PJ=np.argmin(abs(vs-PICK_V)),np.argmin(abs(us-PICK_U))
TRIS=grid(*U.shape)
ORIGIN=binding(V)
def width(v,right):
    return 92.+6.7*v if right else 133.2-6.4*v

@lru_cache(None)
def profile(right):
    # Traced heights of the two stacks in the desk painting.
    u=np.r_[0,.075,.15,.25,.35,.5,.68,.75,.85,1.]
    yy=np.r_[610,605.4,601.7,598.6,596.7,595.5,595.8,596.6,597.6,600.] if right else np.r_[610,605.8,602.3,599.4,597.8,597.8,599.8,600.6,602.9,606.]
    y=(607+S*(98+(-1. if right else 1)*width(0,right)*u*LONG[0])-yy)/C-SPINE[1]
    y[0]=0
    return PchipInterpolator(u,y,extrapolate=True)
def height(u,v,right):
    return profile(right)(u)+u*v*(3.3 if right else 1.5)
def stack(u,v,right):
    return binding(v)+(u*width(v,right))[...,None]*(EDGE if right else -EDGE)+height(u,v,right)[...,None]*Y
def underside(p):
    d=(p-SPINE)@EDGE
    v=((p-SPINE)@LONG)/DEPTH
    u=np.abs(d)/np.where(d>0,width(v,True),width(v,False))
    y=np.where(d>0,height(clip(u),clip(v),True),height(clip(u),clip(v),False))
    return np.where((u<1)&(v>=0)&(v<=1),SPINE[1]+y,0.)
def length_at(right):return np.hypot(height(PICK_U,PICK_V,right),width(PICK_V,right)*PICK_U)
def zero_angle(right):
    a=np.arctan2(height(PICK_U,PICK_V,right),width(PICK_V,right)*PICK_U)
    return pi-a if right else a
BEGIN,END=zero_angle(False),zero_angle(True)
LEFT,RIGHT=[stack(U,V,r) for r in (False,True)]
# The paper is slightly raised at the far edge so a fingernail can enter.
LIP=ease(.40,.79,U)*np.exp(-(V/.145)**2)
REST=LEFT+Y*(5.8*LIP)[...,None]
def basis(p):
    delta=p-BIND
    x=-delta@EDGE
    y=delta[1]
    return np.arctan2(y,x),np.hypot(x,y),delta@LONG
def joint(p):
    a=p[PI,PJ+1]-p[PI,PJ-1]
    b=p[PI+1,PJ]-p[PI-1,PJ]
    return unit(np.cross(a,b))

@dataclass
class Leaf:
    f:int
    vertices:np.ndarray
    phi:float
    speed:float
    state:str
    @property
    def pinch(self):return self.vertices[PI,PJ]
    @property
    def normal(self):return joint(self.vertices)

def constrain(p,k):
    # C1 tangent patch in material coordinates. The gripped grid point and its
    # immediate neighbours lie on the common contact plane between the pads.
    d=p-k.grip
    x=(U-PICK_U)*124.
    y=(V-PICK_V)*DEPTH
    r=np.hypot(x/45,y/33)
    g=(1.-ease(.08,1.,r))
    return p-(g*(d@k.normal))[...,None]*k.normal

def curled(phi,radius,skew,lag):
    progress=clip((phi-BEGIN)/(END-BEGIN))
    bias=ease(.49,1.,progress)
    v=V-PICK_V
    # Bending propagates from the pulled corner to the unsupported lower one.
    delay=lag*(1.-np.exp(-v*2.38))
    a=phi-delay
    a=np.maximum(a,BEGIN+.001)
    d=U/PICK_U
    r=d*(radius+v*PICK_U*mix(-6.4,6.7,bias))
    direction=-EDGE*np.cos(a)[...,None]+Y*np.sin(a)[...,None]
    n=EDGE*np.sin(a)[...,None]+Y*np.cos(a)[...,None]
    # Neutral-axis arc with zero displacement at both the spine and grip.
    e=np.sin(pi*U)-d*np.sin(pi*PICK_U)
    bulge=9.4*np.cos((phi-BEGIN)/(END-BEGIN)*pi)+8.8*sin(phi)*np.cos(.1+V*2.45)
    bow=bulge*e
    p=ORIGIN+direction*r[...,None]+n*bow[...,None]
    p+=LONG*(d*skew*np.exp(-v*2.15))[...,None]
    return p

def bind(k,velocity):
    phi,r,z=basis(k.grip)
    # Relative displacement and torque, not shot time, drive the bend.
    amp=ease(radians(11.1),radians(41),phi)
    lag=.106*(1-amp)+velocity*(3.7+2.35*sin(phi))
    p=curled(phi,r,z,lag)
    g=np.sin(.5*pi*U)/np.sin(.5*pi*PICK_U)
    contact=REST+(k.grip-REST[PI,PJ])*(
        g*(1.-ease(.02,.81,V)))[...,None]
    p=mix(contact,p,amp)
    p=constrain(p,k)
    return p,phi

class Sheet:
    def __init__(self,keys):
        self.keys=keys
        self.frames=[]
        first=keys[LOCK]
        start,a0=bind(first,0.)
        last=a0
        for f,k in enumerate(keys[:RELEASE+1]):
            if f<LOCK:
                # Compression of the lip begins on grazing contact by the thumb.
                s=(k['thumb.3']-SPINE)@LONG
                gap=(k['thumb.3'][1]-first['thumb.3'][1])
                push=ease(-7.9,-.2,s)*(1-ease(2.1,7.5,gap))*ease(27,14,k.gap)
                p=mix(REST,start,push)
                # The nail slips in from the unbound edge before the pulps close.
                # Project the contacted corner onto the leading thumb pad.
                d=p-k['thumb.3']
                target=T_RAD+.5*PAPER
                drag=clip((target+1.8-length(d))/1.8)
                d=target-(d@k.normal)
                p+=k.normal*(drag*np.maximum(0.,d)*push)[...,None]
                self.frames.append(Leaf(f,p,basis(p[PI,PJ])[0],0.,'scoop' if push>0 else 'rest'))
            else:
                a=basis(k.grip)[0]
                speed=a-last
                # First causal low-pass of the angular velocity from the index.
                speed=(speed*.63+self.frames[-1].speed*.37)
                p,phi=bind(k,speed)
                self.frames.append(Leaf(f,p,phi,speed,'pinch'))
                last=a
        self.drop()
        for q in self.frames:
            p=q.vertices
            p[...,1]=np.maximum(p[...,1],underside(p))
            p[:,0]=ORIGIN[:,0]

    def drop(self):
        state=self.frames[-1]
        a0,r0,z0=basis(state.pinch)
        a,w=a0,state.speed
        lag0=w*(3.7+2.35*sin(a))
        departing=curled(a,r0,z0,lag0)
        diff=state.vertices-departing
        age=0;impact=None
        for f in range(RELEASE+1,len(self.keys)):
            age+=1
            # Semi-implicit solve with a compliant stop at the page stack.
            for step in range(8):
                w+=(-.0165*cos(a)-.104*w)/8.
                a+=w/8.
                if a>END:
                    if impact is None:impact=age
                    a=END-(a-END)*.203
                    w=-.203*max(0.,w)
                    if abs(w)<.003:w=0.
            t=clip((a-a0)/(END-a0))
            r=mix(r0,length_at(True),ease(.03,1.,t))
            z=z0*np.exp(-.12*age)
            lag=lag0*np.exp(-.106*age)+.173*sin(t*pi)
            p=curled(a,r,z,lag)
            p+=diff*np.exp(-age*.27)
            # The free edge finishes after the spine. A small damped rebound
            # propagates to the lower page corner, never below the book surface.
            blend=ease(.52+.18*V,1.025+.1*V,t)
            if impact is not None:
                dt=age-impact
                blend=np.maximum(blend,ease(-1.,4.+2.*V,dt))
                wave=(np.sin((.64*dt-.98*V)+.4)**2+.45)*np.exp(-dt*.32)
                rebound=(END-a)*64*U+3.4*U*wave
                p=mix(p,RIGHT+Y*rebound[...,None],blend[...,None])
            else:p=mix(p,RIGHT,blend[...,None])
            if impact is not None and age-impact>=22:p=RIGHT.copy()
            self.frames.append(Leaf(f,p,a,w,'free' if impact is None else 'settle'))
    def __getitem__(self,f):return self.frames[f]

def closest(k,p):
    from .check import capsules,FIVE
    fingers,r=capsules(k,9)
    # Radius-adjusted distance to triangle interiors is refined by the QA pass.
    d,i=cKDTree(p.reshape(-1,3)).query(fingers)
    j,l=np.unravel_index((d-r).argmin(),r.shape)
    return d[j,l]-r[j,l],FIVE[j],l/9,np.unravel_index(i[j,l],U.shape)
if __name__=='__main__':
    keys=[pose(f) for f in range(N)]
    pages=Sheet(keys)
    for f,k in enumerate(keys):
        p=pages[f];err,name,i,(v,u)=closest(k,p.vertices)
        if (f%5==0 or err<-.03 or 27<=f<35 or 67<f<=75):
            print(f,p.state,round(degrees(p.phi),1),round(err,2),name,round(i,1),v,u,'normal',round(angle(p.normal,k.normal),1))
