"""Numerical rushes. Sample all bones, swept phalange pads and constraints in camera space."""
import itertools
from .anatomy import *

RADII=np.array([[5.4,4.8,4.5,I_RAD],[5.5,4.9,4.65,4.4],[5.,4.5,4.3,4.1],
                [4.4,4.,3.7,3.6],[9.,7.4,5.9,T_RAD]])
FIVE=(*DIGITS,'thumb')
def capsules(k,res=20):
    # Sample a tapered, rounded pulp along each phalanx.
    q=np.linspace(0,3,res*3+1)
    radii=np.array([np.interp(q,np.arange(4),r) for r in RADII])
    joints=np.array([[k[f'{n}.{i}'] for i in range(4)] for n in FIVE])
    m=np.minimum(q.astype(int),2)
    return mix(joints[:,m],joints[:,m+1],(q-m)[None,:,None]),radii

def finger_clearance(k):
    p,r=capsules(k)
    return min(np.min(length(p[i,:,None]-p[j,None,:])-r[i,:,None]-r[j,None,:])
               for i,j in itertools.combinations(range(5),2))
def bone_check(k):
    rec={**k.angles}
    segs=[('shoulder.L','elbow.L',UPPER),('elbow.L','wrist.L',FORE),('clavicle.L','shoulder.L',91.)]
    for n,lens in zip(FIVE,[*LENGTHS,THUMB_LEN]):
        segs.extend((n+'.'+str(i),n+'.'+str(i+1),l) for i,l in enumerate(lens))
    rec['bone_error']=max(abs(length(k[a]-k[b])-l) for a,b,l in segs)
    assert rec['bone_error']<1.e-6
    rec['finger_clearance']=finger_clearance(k)
    assert rec['finger_clearance']>=PAPER-.00001, (k.f,rec['finger_clearance'])
    for name,(lo,hi) in LIMITS.items():assert lo<=rec[name]<=hi,(k.f,name)
    # Signed distance to the shoulder-wrist line along the projected elbow pole.
    axis=unit(k['wrist.L']-k['shoulder.L'])
    pole=unit(-Y+axis[1]*axis)
    rec['elbow_side']=(k['elbow.L']-k['shoulder.L'])@pole
    assert rec['elbow_side']>0.
    rec['pad_error']=length(k.index_pad-k.thumb_pad-PAPER*k.normal) if k.held else 0.
    assert rec['pad_error']<1.e-6
    return rec

def near_surface(q,vertices,tris):
    """Closest distance, including triangle interiors, across nearby faces."""
    from scipy.spatial import cKDTree
    idx=tris
    faces=vertices.reshape(-1,3)[idx]
    tree=cKDTree(faces.mean(axis=1))
    _,at=tree.query(q,16)
    a,b,c=np.moveaxis(faces[at],-2,0)
    d=q[...,None,:]
    n=unit(np.cross(b-a,c-a))
    dot=lambda x,y:(x*y).sum(-1)
    inside=np.ones(a.shape[:-1],bool)
    closest=np.full(a.shape[:-1],np.inf)
    for x,y in ((a,b),(b,c),(c,a)):
        e=y-x
        inside&=(dot(n,np.cross(e,d-x))>=-1.e-8)
        t=clip(dot(e,d-x)/np.maximum(1.e-9,dot(e,e)))
        closest=np.minimum(closest,length(d-x-t[...,None]*e))
    return np.min(np.where(inside,abs(dot(d-a,n)),closest),axis=-1)

def page_check(k,page):
    from .sheet import TRIS,ORIGIN,underside
    samples,r=capsules(k)
    p=page.vertices
    d=near_surface(samples,p,TRIS)-r
    rec={'leaf_angle':degrees(page.phi),'sheet_clearance':d.min(),
         'book_clearance':np.min(samples[...,1]-underside(samples)-r),
         'spine_error':length(p[:,0]-ORIGIN[:,0]).max(),
         'contact_error':length(page.pinch-k.grip) if k.held else 0.,
         'normal_error':angle(page.normal,k.normal) if k.held else 0.}
    assert rec['sheet_clearance']>=PAPER*.5-.01 and rec['book_clearance']>0, (k.f,rec)
    assert rec['spine_error']<1e-6 and rec['contact_error']<1e-6 and rec['normal_error']<.0001
    return rec

def report(rows):
    for name in rows[0].keys():
        a=np.array([r[name] for r in rows])
        print(f'{name:20s} {a.min():10.6f} ({a.argmin():3}) .. {a.max():10.6f} ({a.argmax():3})')
if __name__=='__main__':
    from .sheet import Sheet
    K=[pose(f) for f in range(N)]
    P=Sheet(K)
    report([{**bone_check(k),**page_check(k,p)} for k,p in zip(K,P.frames)])
