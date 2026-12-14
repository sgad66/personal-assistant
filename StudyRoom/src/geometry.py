"""Shared packet format for the live OpenGL renderer and Blender scene builder.
X is right, Y is down in plate units. Z is toward camera within a drawing layer.
"""
from dataclasses import dataclass
from functools import lru_cache
from studio import *

@lru_cache(None)
def topology(m,n):
    a=np.arange(m*n,dtype='i4').reshape(m,n)[:-1,:-1]
    return np.ascontiguousarray(np.stack((a,a+n,a+1,a+n,a+n+1,a+1),axis=-1).reshape(-1,3))
def unitgrid(n,m):
    u,v=np.meshgrid(np.linspace(0,1,n,dtype='f'),np.linspace(0,1,m,dtype='f'))
    return u.ravel(),v.ravel(),topology(m,n)
def grid(rect,n=2,m=2):
    x,y,w,h=rect
    u,v,tri=unitgrid(n,m)
    return x+w*u,y+h*v,tri
def uv(x,y,w=W,h=H): return np.column_stack((x/w,y/h)).astype('f')
def cols(x,y,z=0):
    return np.column_stack((x,y,np.broadcast_to(z,x.shape))).astype('f',copy=False)
def actor(x,y,z=0):
    return cols(ORIGIN[0]+UNIT*x,ORIGIN[1]+UNIT*y,z*UNIT)
def rotate(x,y,cx,cy,angle):
    a=np.deg2rad(angle)
    c,s=np.cos(a),np.sin(a)
    return cx+c*(x-cx)-s*(y-cy),cy+s*(x-cx)+c*(y-cy)
@dataclass
class Mesh:
    name:str
    texture:str
    pos:np.ndarray
    uv:np.ndarray
    faces:np.ndarray
    # Second paint projection for multi-angle color plates
    tex2:str=None
    uv2:np.ndarray=None
    blend:float=0.
    shade:object=1.
    opacity:object=1.
    group:str='Room'
    # Optional stencil for handling e.g. the two sides of a sheet of paper
    mode:str='over'
    def vertices(self):
        a=np.empty((len(self.pos),9),np.float32)
        a[:,:3]=self.pos
        a[:,3:5]=self.uv
        a[:,5:7]=self.uv2 if self.uv2 is not None else self.uv
        a[:,7]=self.shade
        a[:,8]=self.opacity
        return a
@lru_cache(None)
def flat(name,texture=None,rect=(0.,0.,W,H),group='Room'):
    x,y,f=grid(rect)
    return Mesh(name,texture or name,cols(x,y),uv(x,y),f,group=group)
def board(name,texture,rect,group='Light',opacity=1.):
    x,y,f=grid(rect)
    return Mesh(name,texture,cols(x,y),np.float32([[0,0],[1,0],[0,1],[1,1]]),f,opacity=opacity,group=group)
