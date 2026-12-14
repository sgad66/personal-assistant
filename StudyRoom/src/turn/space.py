"""Orthographic study plate. Coordinates are X right, Y up and Z towards camera.
One world unit corresponds to one painted plate pixel at the focus plane.
"""
from functools import lru_cache
from math import sin, cos, pi, radians, degrees
import numpy as np
from scipy.interpolate import PchipInterpolator
from studio import FRAME, ART, ROOT, WORK, REVIEW, ASSETS, RENDERS

CACHE=WORK/'turn'
TEX=ASSETS/'turn'
TEST=REVIEW/'turn'
for p in (CACHE,TEX,TEST):p.mkdir(exist_ok=True,parents=True)
FPS=30
N=120
LOCK=34
RELEASE=68
X=np.array([1.,0,0]); Y=np.array([0.,1,0]); Z=np.array([0.,0,1])
S=.185
C=np.sqrt(1-S*S)
VIEW=np.array([0.,S,C])
DOWN=np.array([0.,-C,S])
CAM=np.stack((X,DOWN,VIEW),axis=1)
Y0=607.
SPINE=np.array([1143.,15.3,98.])
EDGE=norm_edge=np.array([.97358,0.,-.22835])
EDGE=EDGE/np.linalg.norm(EDGE)
LONG=np.cross(EDGE,Y)
DEPTH=153.
# Coordinates of the gripped near edge in the unfolded pattern.
PICK_U=.938
PICK_V=.018
BIND=SPINE+PICK_V*DEPTH*LONG
UPPER=165.
FORE=143.

def unit(a):
    return a/np.maximum(1.e-10,np.linalg.norm(a,axis=-1,keepdims=True))
def length(a):return np.linalg.norm(a,axis=-1)
def angle(a,b):
    return np.degrees(np.arccos(np.clip(np.sum(unit(a)*unit(b),axis=-1),-1.,1.)))
def clip(a):return np.clip(a,0,1)
def ease(a,b,x):
    t=clip((x-a)/(b-a))
    return t*t*(3.-2.*t)
def mix(a,b,t):return (1.-t)*a+t*b
def project(a):
    return np.asarray(a)@CAM+[0.,Y0,0.]
def screen(a):return project(a)[...,:2]
def unproject(x,y,z):
    return np.array([x,(Y0+S*z-y)/C,z],float)
@lru_cache(None)
def _curve(keys):
    t,w=zip(*keys)
    return PchipInterpolator(t,w,extrapolate=False)
def channel(t,*keys):
    if t<=keys[0][0]:return keys[0][1]
    if t>=keys[-1][0]:return keys[-1][1]
    return float(_curve(keys)(t))
def rX(a):
    c,s=cos(a),sin(a)
    return np.array([[1.,0.,0.],[0.,c,-s],[0.,s,c]])
def rY(a):
    c,s=cos(a),sin(a)
    return np.array([[c,0.,s],[0.,1.,0.],[-s,0.,c]])
def rZ(a):
    c,s=cos(a),sin(a)
    return np.array([[c,-s,0.],[s,c,0.],[0.,0.,1.]])
def orient(forward,dorsal):
    z=unit(forward)
    x=unit(np.cross(dorsal,z))
    y=unit(np.cross(z,x))
    return np.stack((x,y,z),axis=-1)
def swing(v,a,b):
    """Shortest-arc rotation, no arbitrary change of the pole vector."""
    a,b=unit(a),unit(b)
    k=np.cross(a,b)
    return v+np.cross(k,v)+np.cross(k,np.cross(k,v))/max(.001,1.+a@b)
def rxn(ang):
    return -EDGE*np.cos(ang)+Y*np.sin(ang)
def normal(ang):
    return EDGE*np.sin(ang)+Y*np.cos(ang)
def binding(q):
    return SPINE+np.asarray(q)[...,None]*DEPTH*LONG
