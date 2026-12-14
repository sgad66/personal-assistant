"""Common non-split topology, attributes, and surface normals for the cel renderer."""
from dataclasses import dataclass
from .space import *

@dataclass
class Patch:
    name:str
    p:np.ndarray
    n:np.ndarray
    tri:np.ndarray
    tex:np.ndarray
    paint:np.ndarray
    weights:np.ndarray=None
    bones:tuple=()
    layout:tuple=()
    def packed(self):
        return np.ascontiguousarray(np.column_stack((self.p,self.n,self.tex,self.paint)),dtype='f')
    def check(self):
        assert np.isfinite(self.p).all() and np.isfinite(self.n).all()
        if self.weights is not None:
            assert self.weights.min()>=-1e-7
            assert abs(self.weights.sum(axis=-1)-1).max()<1e-5

@lru_cache(None)
def loops(n,m):
    a,b=np.mgrid[:n-1,:m].reshape(2,-1)
    i=a*m+b
    j=a*m+(b+1)%m
    return np.vstack([np.stack((i,j,m+i),1),np.stack((m+i,j,m+j),1)]).astype('i4')

def normals(p,tri):
    p=p.reshape(-1,3)
    a,b,c=p[tri].transpose(1,0,2)
    n=np.cross(b-a,c-a)
    ii=tri.T.ravel()
    return unit(np.array([np.bincount(ii,weights=np.tile(v,3),minlength=len(p)) for v in n.T]).T)
def loop_normals(p):
    return unit(np.cross(np.roll(p,-1,1)-np.roll(p,1,1),np.gradient(p,axis=0)))
def gauss(a):return np.exp(-a*a)
def shaped(q,*keys):
    return _profile(tuple(keys))(q)
@lru_cache(None)
def _profile(keys):
    t,v=zip(*keys)
    return PchipInterpolator(t,v)
def to_rows(*values):
    return np.ascontiguousarray(np.column_stack([a.ravel() for a in np.broadcast_arrays(*values)]),dtype='f')
def eased_ramp(x,a=.14):
    t=clip(x)
    return np.where(t<a,t*t/(2*a),np.where(t>1.-a,1.-a-(1.-t)**2/(2*a),t-a*.5))/(1-a)
