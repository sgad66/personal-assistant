"""Two linked controls for the free arm. A timed hand arc meets a moving
point on the page or a tracked hairline landmark. Sleeve rings end under the palm.
"""
from geometry import *
from score import curve,beat
from left_cels import POSES,LANDMARKS,sleeve
from writing import cast
import paper

WR=np.float32([row[0] for row in LANDMARKS])
TIP=np.float32([row[1] for row in LANDMARKS])
D=TIP-WR
LEN=np.linalg.norm(D,axis=1)
ANG=np.arctan2(D[:,1],D[:,0])
WIDE=np.array([r[2] for r in LANDMARKS])
def xy(angle,dist):
    return np.float32([np.cos(angle)*dist,np.sin(angle)*dist])
def interpolate(t,k):
    for (a,i),(b,j) in zip(k,k[1:]):
        if t<=b:return i,j,float(saturate((t-a)/(b-a)))
    return k[-1][1],k[-1][1],0.
def handplane(u,v,wrist,angle,length,width):
    axis=xy(angle,length)
    cross=xy(angle+np.pi/2,width)
    return wrist+u[:,None]*axis+v[:,None]*cross
def unit(x):return x/np.maximum(np.linalg.norm(x),.0001)
class Left:
    def __init__(self):
        self.u,self.v,self.tri=unitgrid(25,49)
        self.ring=np.asarray([sleeve(i,self.u,self.v) for i in range(6)])
        self.ringUV=np.asarray([uv(*p.T,CW,CH) for p in self.ring])
        self.hu,self.hv,self.htri=grid((-.48,-181,2.16,348),48,41)
        self.bend=saturate(np.sin(np.pi*saturate(self.hu)))**1.3
        # Palm and middle phalanx are distinct joints. These are the metacarpal
        # displacements from the wrist-index axis, measured on each cel.
        self.deflect=np.float32([-40.,-18.,26.,16.,62.,51.,0.])
        self.handUV=np.asarray([uv(*handplane(self.hu,self.hv+self.bend*self.deflect[i]/WIDE[i],WR[i],ANG[i],LEN[i],WIDE[i]).T,CW,CH) for i in range(len(POSES))])
    def controls(self,s,ear):
        f=s.f
        idle=np.float32([s.breath*1.8+s.seat*9.,-4.-.56*s.breath])
        if 140<=f<=217:
            i,j,a=interpolate(f,[(140,0),(151,4),(163,5),(169,5),(181,4),(191,4),(208,0)])
            # The visible arc follows the paper until the finger pads open.
            angle=np.deg2rad(curve(f,(140,22.),(146,42),(153,94),(159,131),(167,146),(173,149),(181,132),
                                   (189,99),(195,59),(202,26),(209,22)))
            reach=curve(f,(140,155),(149,145),(153,158),(159,179),(165,189),(172,185),(181,176),
                        (189,148),(197,145),(209,155))
            free=np.array([curve(f,(140,1334),(147,1304),(153,1189),(162,1016),(166,1003),
                                  (187,1340),(193,1391),(200,1384),(214,1334)),
                           curve(f,(140,1008),(148,966),(154,922),(159,931),(166,962),
                                  (187,794),(191,796),(199,940),(205,986),(214,1008))])
            target=mix(free,paper.finger(s),beat(f,159,165,186,192))
            end=beat(f,140,148,204,215)
            tip=mix(TIP[0]+idle,target,end)
            wrist=tip-xy(angle,reach)
            q=beat(f,141,153,199,213)
            elbow=np.array([-15.*q,-22.*q])
            width=mix(WIDE[i],WIDE[j],a)
            return i,j,a,wrist,angle,reach,width,elbow
        i,j,a=interpolate(s.hair,[(0,0),(.357,1),(.693,2),(1,3)])
        # Apply different timing to the elbow and wrist; fingers follow the wrist on the way back.
        wrist=mix(WR[i],WR[j],a)
        angle=mix(ANG[i],ANG[j],a)
        reach=mix(LEN[i],LEN[j],a)
        width=mix(WIDE[i],WIDE[j],a)
        # Damp the wrist at the apex; sweep forward of the ear first, then behind it.
        contact=beat(f,350,359,376,387)
        target=ear+np.float32([curve(f,(350,-61),(359,-48),(367,-6),(373,21),(379,35)),
                               curve(f,(350,114),(359,66),(367,-5),(373,0),(379,31))])
        angle+=np.deg2rad(curve(f,(342,0),(352,9),(360,4),(369,-2),(384,-7),(396,0)))
        wrist=mix(wrist+idle*(1-s.hair),target-xy(angle,reach),contact)
        elbow=np.array([s.dx*.28,0])
        return i,j,a,wrist,angle,reach,width,elbow
    def sample(self,s,ear):
        i,j,a,w,angle,length,width,elbow=self.controls(s,ear)
        # Position the proximal part in the shoulder/elbow frame; project the
        # distal rings in the wrist frame. The intervening fabric keeps its volume.
        nv=self.v[:,None]
        w0=mix(WR[i],WR[j],a)
        stretch=w-w0
        R=mix(self.ring[i],self.ring[j],a)
        # Keep the proximal end fixed as the forearm swings toward the viewer.
        wdist=nv*.77+ramp(.14,1.,nv)*.23
        R=R+stretch*wdist+elbow*(1.-wdist)
        # Gravity pulls down on the span, less so close to the ribbed cuff.
        R[:,1]+=np.sin(nv[:,0]*np.pi)*np.clip(.09*(w0[1]-w[1]),-12.,15.)
        ringZ=115.+np.sin(self.u*np.pi)*69.+26*np.sin(self.v*np.pi)
        cloth=Mesh('Left · sleeve','cloth_'+POSES[i],actor(*R.T,ringZ),self.ringUV[i],self.tri,
                   'cloth_'+POSES[j],self.ringUV[j],smooth(a),group='Sumi')
        # Skinned palm plane. Finger foreshortening follows the keyed angle.
        if 140<=s.f<=217:
            i,j,a=interpolate(s.f,[(141,0),(148,0),(157,5),(183,5),(194,0),(201,0)])
            width=1.
            offset=mix(self.deflect[0],self.deflect[5],ramp(.91,2.18,angle))
            if i==0 and a<.5 or j==0 and a>.5: offset=min(offset,-22)
            else: offset=max(21.,offset)
        else:
            offset=mix(self.deflect[i],self.deflect[j],a)
        palm=handplane(self.hu,self.hv+self.bend*offset/width,w,angle,length,width)
        pz=181+37*np.exp(-((self.hu-.35)*2)**2-(self.hv/91)**2)
        hand=Mesh('Left · fingers','hand_'+POSES[i],actor(*palm.T,pz),self.handUV[i],self.htri,
                  'hand_'+POSES[j],self.handUV[j],ramp(.45,.55,a),group='Sumi')
        handpt=w+xy(angle,length)
        p=world(handpt)
        hx,hy=world(w)
        ex=world(R[12])[0]
        ca=ramp(782,982,handpt[1])
        shadows=[cast('Left · contact',ex+28,617,63,4.5,.39),
                 cast('Left · wrist shadow',hx+6,616,43,5,.31*ca),
                 cast('Left · finger shadow',p[0],max(608,p[1]+1),25,4,.34*ca)]
        return shadows,cloth,hand
