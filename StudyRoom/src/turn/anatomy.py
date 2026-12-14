"""Hierarchical skeleton for the page-turning arm. All angles use local bone frames.
The wrist controller solves to the pad of the index. The thumb is a three-link chain.
"""
from dataclasses import dataclass
from .space import *
from scipy.optimize import brentq

DIGITS=('index','middle','ring','little')
BASE=np.array([[-15.,.9,48],[-4.,1.9,51],[7.,.6,48],[16.5,-1.1,42.5]])
LENGTHS=np.array([[21.,13.,9.],[23.5,14.2,9.4],[22.5,13.7,9.1],[17.7,10.,8.]])
THENAR=np.array([-13.6,-8.,21.])
THUMB_LEN=np.array([28.,19.,14.])
I_RAD=4.36
T_RAD=5.12
# Width of the tiny clearance between the pads equals one sheet, including the contact ink.
PAPER=.31
JOINTS={
  'pelvis':None,'lumbar':'pelvis','thorax':'lumbar','neck':'thorax','head':'neck',
  'clavicle.L':'thorax','shoulder.L':'clavicle.L','elbow.L':'shoulder.L','wrist.L':'elbow.L','palm.L':'wrist.L',
  'clavicle.R':'thorax','shoulder.R':'clavicle.R','elbow.R':'shoulder.R','wrist.R':'elbow.R','palm.R':'wrist.R'
}
for d in (*DIGITS,'thumb'):
    JOINTS[d+'.0']='palm.L'
    for i in range(1,4): JOINTS[f'{d}.{i}']=f'{d}.{i-1}'

@dataclass
class Pose:
    f:float
    joints:dict
    basis:np.ndarray
    flex:np.ndarray
    gap:float
    index_pad:np.ndarray
    thumb_pad:np.ndarray
    normal:np.ndarray
    angles:dict
    def __getitem__(self,k):return self.joints[k]
    @property
    def grip(self):return .5*(self.index_pad+self.thumb_pad)
    @property
    def held(self):return LOCK<=self.f<=RELEASE

def digits(f):
    # MCP flex, PIP flex, DIP flex, lateral spread. Independent timing per fingertip.
    relax=np.array([[10,15,5,-5],[12,13,5,0],[14,17,6,4],[16,21,6,9]],float)
    reaching=np.array([[9,19,6,-4],[16,26,11,1],[22,35,17,5],[25,42,22,10]],float)
    grasp=np.array([[31,56,17,1],[9,74,42,1],[17,79,43,3],[24,84,46,6]],float)
    letting_go=np.array([[18,30,10,-4],[13,50,28,1],[17,57,31,4],[23,64,32,8]],float)
    values=[]
    for i in range(4):
        t=f-.84*i
        a=mix(relax[i],reaching[i],ease(3,19,t))
        a=mix(a,grasp[i],ease(18,33,t))
        a=mix(a,letting_go[i],ease(68,79,t))
        a=mix(a,relax[i],ease(84,109,t))
        values.append(a)
    flex=np.array(values)
    c=np.radians(np.cumsum(flex[:,:3],axis=1))
    spread=np.radians(flex[:,3:])
    delta=np.stack((np.sin(spread)*np.cos(c),-np.sin(c),np.cos(spread)*np.cos(c)),axis=2)
    fingers=BASE[:,None,:]+np.cumsum(delta*LENGTHS[:,:,None],axis=1)
    return flex,np.concatenate([BASE[:,None],fingers],axis=1)

def thumb(goal,pole):
    # A weighted circular bend, with the distal joint rotating less than the MCP.
    axis=unit(goal-THENAR)
    side=unit(pole-(pole@axis)*axis)
    distance=length(goal-THENAR)
    a,b,c=THUMB_LEN
    def solve(k):
        return a*a+b*b+c*c+2*a*b*cos(k)+2*b*c*cos(.71*k)+2*a*c*cos(1.71*k)-distance*distance
    if distance>sum(THUMB_LEN)+1e-6 or distance<30:raise ValueError(('thumb reach',distance))
    k=brentq(solve,0.,1.94)
    start=np.arctan2(b*sin(k)+c*sin(1.71*k),a+b*cos(k)+c*cos(1.71*k))
    a=start-np.array([0,k,1.71*k])
    dirs=np.cos(a[:,None])*axis+np.sin(a[:,None])*side
    result=np.vstack([THENAR,THENAR+np.cumsum(THUMB_LEN[:,None]*dirs,axis=0)])
    return result,degrees(k)

def hand_motion(f):
    # The director's hand path. Only this controller has keys for the lift.
    # The sheet has no animation clock while fingers are closed.
    t=channel(f,(0,0),(6,0),(17,.40),(28,.95),(34,1))
    rest=np.array([1152.,27.,147.])
    grab=BIND+124.4*rxn(radians(11.1))
    rise=channel(f,(0,0),(6,0),(17,19),(21,20),(28,5.1),(34,0))
    center=mix(rest,grab,t)+Y*rise-LONG*channel(f,(14,0),(23,8),(27,6),(33,0))
    # Sweep a slightly flattened arc, leading with a soft pull into the curve.
    phase=channel(f,(34,11.1),(39,16.),(48,39.),(57,71.),(65,99.),(68,111.))
    theta=radians(phase)
    if f>=LOCK:
        radius=channel(f,(34,124.4),(44,118.5),(55,114.),(62,115.),(68,116.))
        center=BIND+radius*rxn(theta)+LONG*channel(f,(34,0),(45,-4),(58,-6.),(65,-4.2),(68,-7.5))
    if f>RELEASE:
        # Continue with the departing leaf, then slip behind the open edge.
        coast=channel(f,(68,0),(70,18.8),(73,32),(76,33),(81,23),(85,9))
        withdraw=channel(f,(68,0),(70,6.),(72,14.),(75,21.),(78,22),(85,12))
        fall=channel(f,(68,0),(72,9.3),(76,19),(82,32),(85,39))
        center=center+EDGE*coast-LONG*withdraw-Y*fall
        ret=channel(f,(85,0),(91,.23),(105,.97),(114,1))
        center=mix(center,rest,ret)+Y*6.7*sin(pi*ret)
    gap=channel(f,(0,17),(18,18),(26,12),(31,2),(34,0),(68,0),(72,5),(80,15),(111,17))
    # An oriented grip frame controls the two pad centers.
    facing=normal(theta if f<=68 else radians(channel(f,(68,111),(76,91),(95,16),(106,6))))
    return center,facing,gap

def palm_rotation(f):
    # Local F points out of the wrist, Y points out of the back of the hand.
    yaw=channel(f,(0,42),(5,42),(14,16),(22,-12),(34,-26),(46,-25),(58,-15),(68,-4),
                (77,8),(89,25),(110,42))
    pitch=channel(f,(0,3),(19,1),(34,4),(42,5),(62,9),(72,8),(83,-1),(94,2.6),(111,3))
    roll=channel(f,(0,1.5),(23,-6),(34,-10),(43,-24),(54,-55),(68,-90),(78,-73),(92,-28),(110,1.5))
    return rY(radians(yaw))@rX(-radians(pitch))@rZ(radians(roll))

def upper_body(f):
    # Shoulder girdle: clavicle rotates and protracts above a breathing thorax.
    lean=channel(f,(0,0),(9,.027),(26,.74),(45,1.),(65,.61),(86,.18),(111,0))
    raise_shoulder=channel(f,(0,0),(23,.45),(34,.33),(61,1),(73,.85),(92,.27),(114,0))
    b=sin(2*pi*f/120.-.42)
    side=lean*13.+5.*raise_shoulder+1.15*b
    root=np.array([934.,-60.,-133.])
    low=root+np.array([side*.14,82.,lean*3.])
    chest=low+np.array([side*.86,152.+1.69*b-4*lean,19.+lean*17])
    j={'pelvis':root,'lumbar':low,'thorax':chest,'neck':chest+[0,25,9],'head':chest+[-2,115,21]}
    j['clavicle.L']=chest+[14.,0.,0.]
    elevation=radians(-7.+4.9*raise_shoulder)
    protract=radians(5.+12*lean)
    clavdir=np.array([cos(elevation)*cos(protract),sin(elevation),cos(elevation)*sin(protract)])
    j['shoulder.L']=j['clavicle.L']+91.*clavdir
    j['clavicle.R']=chest+[-14.,0.,0.]
    j['shoulder.R']=j['clavicle.R']-91.*unit(np.array([.99,.1,-.12]))
    # The other arm is supported by the desk, with its original pen grip intact.
    j['wrist.R']=np.array([786.,36.,79.])
    j['palm.R']=np.array([816.,27.,114.])
    return j

def elbows(shoulder,wrist,pole):
    v=wrist-shoulder
    dist=length(v)
    if not abs(UPPER-FORE)<dist<UPPER+FORE:
        raise ValueError(f'Out of reach {dist:g}')
    axis=v/dist
    height=(UPPER**2-FORE**2+dist**2)/(2.*dist)
    rad=np.sqrt(max(0.,UPPER**2-height**2))
    perp=unit(pole-axis*(pole@axis))
    return shoulder+axis*height+rad*perp

LIMITS={'elbow':(12.,142.),'wrist':(0.,42.),'flexion':(-28.,38.),'deviation':(-17.,17.),
        'shoulder':(4.,64.),'thumb_mcp':(0.,67.),'thumb_ip':(0.,62.)}
def ik(shoulder,wrist,base,f):
    # The elbow lies on a circle centered on the shoulder-wrist segment.
    # Choose the closest admissible point on the outward, downward side.
    sw=wrist-shoulder
    axis=unit(sw)
    d=length(sw)
    if d>=UPPER+FORE or d<=abs(UPPER-FORE):raise ValueError(('reach',f,d))
    a=(UPPER**2-FORE**2+d*d)/(2*d)
    center=shoulder+a*axis
    radius=np.sqrt(UPPER**2-a*a)
    down=unit(-Y+axis[1]*axis)
    out=np.cross(axis,down)
    desired=channel(f,(0,-8),(6,-8),(20,24),(35,44),(45,49),
                    (56,49),(67,47),(77,41),(82,33),(90,19),(106,-7),(112,-8))
    # Resolve a requested orientation first, including signed deviation and
    # forearm roll. Project infeasible requests to the closest legal arc.
    u=np.radians(np.r_[desired,np.linspace(-23,82,1681)])
    candidates=center+radius*(np.cos(u[:,None])*down+np.sin(u[:,None])*out)
    dirs=(wrist-candidates)/FORE
    loc=dirs@base
    values={'wrist':angle(dirs,base[:,2]),'deviation':np.degrees(np.arcsin(np.clip(loc[:,0],-1,1))),
            'flexion':np.degrees(np.arctan2(loc[:,1],loc[:,2])),
            'shoulder':angle(candidates-shoulder,-Y)}
    ok=np.ones(len(u),bool)
    for name,v in values.items():
        lo,hi=LIMITS[name];ok&=(lo<=v)&(v<=hi)
    if not ok.any():raise ValueError(('no legal arm solution',f))
    residual=np.where(ok,np.abs(u-radians(desired)),np.inf)
    return candidates[np.argmin(residual)]
def pose(f):
    j=upper_body(f)
    base=palm_rotation(f)
    flex,bones=digits(f)
    center,n,gap=hand_motion(f)
    distal=bones[0,-1]
    free=np.array([-29.,-8.,66.])
    closure=ease(15,33,f)*(1-ease(68,86,f))
    # Oppose the pulps on a tangent plane pitched towards the curled index.
    # This is also the sheet normal at the contact, independent of its hinge angle.
    a=base.T@n
    pinch=base@unit(np.array([.82*a[0],a[1],.17]))
    n=unit(mix(n,pinch,ease(18,30,f)*(1-ease(71,88,f))))
    # Approach around the outside of the index pulp on an arc. A chord here
    # would send the thumb through the index on the way into and out of a pinch.
    free_axis=unit(free-distal)
    grip_axis=-base.T@n
    # Use the side of the nail, rather than crossing the curled knuckle.
    follow=mix(free_axis,unit(np.array([-.42,-.20,-1.])),ease(0,.39,closure))
    axis=unit(mix(follow,grip_axis,closure)-Z*.27*sin(pi*closure))
    target_sep=mix(length(free-distal),I_RAD+T_RAD+PAPER+gap,closure)
    sep=max(I_RAD+T_RAD+PAPER+gap*.35,target_sep)
    thumb_eff=distal+axis*sep
    ext=length(thumb_eff-THENAR)
    if ext>58.2:
        thumb_eff=THENAR+unit(thumb_eff-THENAR)*(58.2+1.4*np.tanh((ext-58.2)/1.4))
    pole=mix(np.array([-1.,-.116,.04]),np.array([-.39,-1.,.07]),ease(6,26,f)*(1-ease(83,106,f)))
    th,mc=thumb(thumb_eff,pole)
    j['wrist.L']=center+n*(I_RAD+.5*PAPER+.5*gap)-base@bones[0,-1]
    j['palm.L']=j['wrist.L']+base@np.array([0.,0.,31.])
    for name,points in zip((*DIGITS,'thumb'),[*bones,th]):
        for i,p in enumerate(points):j[f'{name}.{i}']=j['wrist.L']+base@p
    ip=j['index.3']-I_RAD*n
    tp=j['thumb.3']+T_RAD*n
    j['elbow.R']=elbows(j['shoulder.R'],j['wrist.R'],np.array([-.96,-1.22,-.15]))
    S,W=j['shoulder.L'],j['wrist.L']
    E=j['elbow.L']=ik(S,W,base,f)
    U,F=unit(E-S),unit(W-E)
    local=base.T@F
    angles={'elbow':angle(U,F),'wrist':angle(F,base[:,2]),
            'deviation':degrees(np.arcsin(local[0])),
            'flexion':degrees(np.arctan2(local[1],local[2])),
            'shoulder':angle(U,-Y),'thumb_mcp':mc,'thumb_ip':mc*.71}
    for k,v in angles.items():
        lo,hi=LIMITS[k]
        if not lo<=v<=hi:raise ValueError((f,k,v))
    return Pose(f,j,base,flex,gap,ip,tp,n,angles)
if __name__=='__main__':
    for f in range(0,120,3):
        try:
            k=pose(f)
            print(f,'SEW',*(np.rint(k[n+'.L']).astype(int) for n in ('shoulder','elbow','wrist')),
                *(round(val,1) for val in k.angles.values()))
        except ValueError as ex:print(f,ex)
