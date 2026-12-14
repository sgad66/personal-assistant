"""Four hand registered projections of one volumetric head and torso.

The neutral sculpt and UV registrations are built once. The rig rotates an
orthographic head in 3D. Bone-space offsets correct cel perspective, the ears,
hairline and the draw-over at the jaw. Face measurements are in cel space.
"""
from geometry import *
from eyes import EYES,build_eyes
from scipy.interpolate import RBFInterpolator
from scipy.spatial.transform import Rotation

VIEWS=['ink','blink','read','thought']
# down left, middle / eyes shut, down right, up toward window
CTRL=[
# crown, hairline, part
 (680,22,721,15,758,11,727,14),(602,146,682,139,755,139,633,92),(600,209,684,228,771,213,635,129),
 (539,130,563,126,603,111,547,112),(896,108,903,102,904,102,921,109),
# barrette and ear
 (826,197,872,198,911,183,844,182),(864,243,906,247,940,234,873,237),
 (892,198,934,196,967,187,910,201),
 (853,267,899,272,934,264,857,279),(874,300,916,303,943,297,866,313),
 (828,354,875,357,903,343,806,358),(841,314,892,314,930,303,841,326),
# eyebrows, canthi, pupil centers
 (558,299,612,332,663,324,571,209),(600,306,684,335,765,326,609,215),
 (637,297,734,327,824,314,650,212),(723,289,808,312,894,296,715,223),
 (585,326,639,364,692,352,581,238),(607,337,662,370,733,357,599,253),
 (626,340,698,366,760,352,617,254),(674,329,760,359,827,344,672,251),
 (704,333,786,360,860,341,691,263),(743,321,824,344,891,322,738,270),
# nose, mouth, jaw and chin
 (640,372,719,394,794,391,608,288),(636,389,715,413,797,408,602,298),
 (653,400,729,424,803,417,611,316),
 (663,417,725,442,780,437,614,350),(684,422,746,442,801,436,633,355),
 (707,419,770,440,823,431,654,359),(686,430,746,451,803,444,632,365),
 (600,355,647,389,684,391,582,300),(625,401,680,436,724,438,592,357),
 (665,437,724,463,770,467,612,392),(706,467,757,482,805,480,637,416),
 (763,435,813,446,862,434,734,398),(803,398,851,409,886,402,776,382),
# hair masses
 (432,297,442,303,445,319,454,293),(512,305,540,308,555,323,525,296),
 (476,391,490,397,517,416,507,389),(1020,350,1014,347,1023,345,1019,341),
 (960,247,965,247,978,241,966,236),(558,429,581,444,583,447,568,432),
 (877,428,897,429,927,421,854,427),(458,477,458,477,458,477,458,477),
 (695,507,696,505,705,503,695,501),(917,501,916,501,915,501,910,500)
]
def prepare():
    body=open_cel('body')
    y,x=np.mgrid[:CH,:CW].astype('f')
    # Fixed clean torso behind the articulated arm. Join at an uninterrupted row of knit.
    for key in VIEWS:
        head=open_cel(key)
        m=ramp(440,540,y)
        pix=unpm(u8(mix(pm(head).astype('f'),pm(body),m[:,:,None])))
        asset('pose_'+key,pix)
        build_eyes(key,pix)
    # Dense grid on face, sparse grid on the garment. Share vertices between views.
    gx=np.r_[np.arange(150,491,17),np.arange(492,965,6),np.arange(966,1399,16)].astype('f')
    gy=np.r_[np.arange(-15,137,13),np.arange(143,493,6),np.arange(505,1024,15),1023].astype('f')
    X,Y=np.meshgrid(gx,gy)
    points=np.column_stack((X.ravel(),Y.ravel())).astype('f')
    ctrl=np.array(CTRL).reshape(-1,4,2)
    fixed=[(i,j) for i in range(190,1390,100) for j in (-20,539,650)]
    fixed.extend((i,j) for i in (280,365,1100,1235) for j in (84,207,341,435))
    ctrl=np.concatenate([ctrl,np.tile(np.float32(fixed)[:,None,:],(1,4,1))])
    uvw=np.empty((4,len(points),2),'f')
    for i in range(4):
        reg=RBFInterpolator(ctrl[:,1],ctrl[:,i]-ctrl[:,1],kernel='thin_plate_spline',smoothing=5.)
        uvw[i]=points+reg(points)*ramp(541,490,points[:,1:2])
    x,y=points.T
    # Ellipsoid with cheek, brow, bridge and nose volumes in front of the skull.
    z=158*np.sqrt(saturate(1-((x-741)/227)**2-((y-274)/246)**2))
    z+=26*oval(x,y,721,406,22,44)+14*oval(x,y,730,354,42,94)
    z+=13*oval(x,y,660,381,66,51)+13*oval(x,y,815,374,70,53)
    z+=18*oval(x,y,748,457,79,37)
    z-=22*oval(x,y,896,309,31,48)
    z+=44*oval(x,y,923,216,52,47)
    z+=90*oval(x,y,779,758,340,324)
    z-=39*oval(x,y,468,411,154,192)+46*oval(x,y,1017,422,169,245)
    np.savez_compressed(ASSETS/'sumi_head.npz',projection=uvw,neutral=cols(x,y,z),faces=topology(len(gy),len(gx)))
class Portrait:
    def __init__(self):
        data=np.load(ASSETS/'sumi_head.npz')
        self.proj=data['projection']
        self.rest=data['neutral']
        self.tri=data['faces']
        self.uv=[uv(p[:,0],p[:,1],CW,CH) for p in self.proj]
        self.gaze=[]
        for index,name in enumerate(VIEWS):
            x,y=self.proj[index].T
            shifts=0.*x
            for l,r,top,btm,(ix,iy) in EYES.get(name,()):
                # Control the irises inside fixed canthi; keep the lashes anchored.
                shifts+=ramp(l-1,l+10,x)*ramp(r+1,r-10,x)*ramp(min(top)-1,top[1]+5,y)*ramp(max(btm)+6,max(btm)-1,y)
            self.gaze.append(shifts)
        x,y,z=self.rest.T
        self.neck=ramp(548,450,y)*ramp(250,550,x)*ramp(1160,927,x)
        self.neck=np.maximum(self.neck,.93*ramp(494,342,y))
        self.hinge=np.float32([765,302,4])
        self.angles=np.float32([[.03,-.323,0],[0,0,0],[.016,.351,0],[-.403,-.455,0]])
        self.correct=[]
        for i,ang in enumerate(self.angles):
            pure=self.rigid(ang)
            self.correct.append(self.proj[i]-pure[:,:2])
        self.rest_uv=uv(x,y,CW,CH)
    def rigid(self,angles):
        rot=Rotation.from_euler('xyz',angles).as_matrix().astype('f')
        p=(self.rest-self.hinge)@rot.T+self.hinge
        return mix(self.rest,p,self.neck[:,None])
    def projected_uv(self,i,s):
        return self.uv[i]+self.gaze[i][:,None]*np.float32([-s.scan/CW,-s.lift_eye/CH])
    def sample(self,s):
        if s.up>0:
            i,j,t=0,3,s.up
            w=ramp(.365,.68,t)
        elif s.read>.515:
            i,j,t=1,2,(s.read-.515)/.485
            w=ramp(.17,.51,t)
        else:
            i,j,t=0,1,s.read/.515
            w=ramp(.49,.91,t)
        angle=mix(self.angles[i],self.angles[j],t).astype('f')
        angle[0]+=s.chin*.078+.006*s.breath
        angle[1]+=.007*s.scan+.01*s.breath
        p=self.rigid(angle)
        p[:,:2]+=mix(self.correct[i],self.correct[j],t)
        x,y,z=p.T
        u,v=self.rest[:,:2].T
        top=ramp(995,440,v)
        # Pelvis stays planted, thorax rises and expands, head follows the cervical joint.
        x+=s.dx*top+(.007*s.breath-.017*s.lean)*(u-759)*oval(u,v,748,795,327,146)
        # The upper arm follows the elbow into the book, keeping the shoulder planted.
        if not getattr(s,'separate_sleeve',False):
            x+=(42.+113.*s.turn-31*s.hair)*ramp(912,1100,u)*ramp(555,925,v)
        y+=s.dy*top+s.chin*18*self.neck-22*s.up*self.neck
        z+=s.breath*6*oval(u,v,760,741,328,173)
        a,b=rotate(x,y,773+s.dx,431+s.dy,s.tilt)
        x+=self.neck*(a-x)
        y+=self.neck*(b-y)
        # Loose hair has independent inertia. The broad crown is anchored to the skull.
        wind=s.wind+np.sin(s.tau*6.-v*.011)*.29
        left=ramp(605,466,u)*ramp(77,301,v)
        right=ramp(904,1075,u)*ramp(113,473,v)
        rear=(ramp(391,290,u)+ramp(1104,1220,u))*ramp(500,738,v)
        y+=wind*(2.7*left+3.2*right+5.*rear)
        x+=wind*(6*left+8*right+11*rear)
        x+=ramp(580,840,v)*oval(u,v,642,839,58,175)*(9*s.wind+2.3*np.sin(5*s.tau-.017*v))
        x+=s.hair*oval(u,v,858,350,50,124)*14
        x+=s.hair*oval(u,v,1045,461,113,204)*16
        return Mesh('Sumi · face, hair and knit','pose_'+VIEWS[i],actor(x,y,z),self.projected_uv(i,s),
                    self.tri,'pose_'+VIEWS[j],self.projected_uv(j,s),w,group='Sumi')
if __name__=='__main__':prepare()
