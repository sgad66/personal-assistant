"""Acting score, in frames. All continuous channels have period 600.
A controller reads this data, so gestures do not depend on rendering order.
"""
from studio import *
from math import sin, cos, pi
from functools import lru_cache
from scipy.interpolate import PchipInterpolator

MARKERS = [(0,'Pause at a line'),(11,'Notes'),(106,'Look at the book'),
           (143,'Reach for a page'),(166,'Pinch'),(191,'Release'),(220,'Read'),
           (253,'Shift in chair'),(273,'Write again'),(337,'Lift wrist'),(361,'Tuck'),
           (400,'Settle'),(423,'Think'),(476,'Look back down'),(505,'Last line'),(584,'Pen up')]

@lru_cache(maxsize=None)
def spline(keys):
    x,y=zip(*keys)
    return PchipInterpolator(x,y,extrapolate=False)
def curve(t,*key):
    if t<=key[0][0]:return float(key[0][1])
    if t>=key[-1][0]:return float(key[-1][1])
    return float(spline(key)(t))
def beat(t,a,b,c,d):
    if t<a or t>d: return 0.
    if b<=t<=c: return 1.
    return float(ease5((t-a)/(b-a)) if t<b else ease5((d-t)/(d-c)))
def oscillate(f,n,p=0.): return sin(f*TAU*n/FRAMES+p)
def eye_action(f):
    # Faster closing than opening. The head turn also carries a full blink.
    beats=[(62,64.6,65.5,69.1),(111,114,116,120.5),(201,204,204.7,209.4),
           (254.4,257.3,258.8,263),(319,321.6,322.1,326.6),(361.8,365.2,366.7,372.5),
           (423.3,426.6,427.7,431.2),(480.5,483.1,484.6,489.3),(567.1,569.6,570.5,575.0)]
    return max(beat(f,*b) for b in beats)
# Nib moves in character units. Each phrase is split into pen-down groups.
# (start, end, first x, last x, baseline, word). Viewed upside down from across the table.
LINES=[(10,32,670,627,1042,'soft'),(34,52,621,583,1042,'sun'),(54,72,577,537,1042,'light'),
       (82,102,663,620,1030,'cool'),(274,292,612,573,1030,'sea'),(295,316,565,529,1030,'air'),
       (508,529,666,621,1018,'one'),(533,554,615,572,1018,'page'),(556,577,566,523,1018,'more')]

# Single-line gestures. The order in the polyline is the order of the strokes.
LETTER={
 'a':[(0,0),(4,4),(6,5),(3,5),(1,2),(2,0),(5,1),(6,5),(5,0),(7,.3)],
 'c':[(0,0),(4,5),(6,4),(4,4.8),(1,2),(2,0),(5,.3),(7,2)],
 'e':[(0,0),(4,2.5),(4.5,4),(3,5),(1,3),(1,1),(2,0),(4,0),(6,2)],
 'f':[(0,0),(4,8),(6,9),(5,6),(3,3),(1,-3),(2,-4),(4,-2),(3,1),(6,2)],
 'g':[(0,0),(4,4.5),(6,5),(3,5),(1,2),(2,0),(5,1),(6,5),(4,-3),(1,-4),(1,-2),(7,2)],
 'h':[(0,0),(5,8),(4,9),(2,5),(1,0),(4,5),(6,5),(5,1),(7,0),(8,1)],
 'i':[(0,0),(2,4),(2.5,5),(1.5,.5),(2,.2),(4,1)],
 'l':[(0,0),(4,7),(4,9),(2,8),(1,2),(2,0),(5,1)],
 'm':[(0,0),(2,5),(1,0),(4,5),(5,3),(4,0),(7,5),(9,4),(8,1),(11,.5)],
 'n':[(0,0),(2,5),(1,0),(4,4),(6,5),(5,.5),(6,0),(8,1)],
 'o':[(0,0),(3,5),(2,5),(1,2),(2,0),(4,0),(5,3),(4,5),(3,4),(5,3),(7,3)],
 'p':[(0,0),(2,5),(0,-4),(3,4),(6,4.5),(6,2),(4,0),(3,0),(7,1)],
 'r':[(0,0),(3,5),(2,3),(5,4),(4,1),(6,0)],
 's':[(0,0),(3,4),(4,5),(3,3),(4,1),(2,-.3),(1,.4),(6,1)],
 't':[(0,0),(3,8),(1,.5),(3,0),(5,1)],
 'u':[(0,0),(2,5),(1,1),(2,0),(4,1),(6,5),(5,1),(6,0),(8,1)]
}
@lru_cache(None)
def word_curve(i):
    _,_,x0,x1,y0,word=LINES[i]
    pts=[]
    x=0
    for j,ch in enumerate(word):
        for u,v in LETTER[ch]:
            pts.append((x+u+v*.08,v*(.82+.09*sin(j*3+i))+.27*sin(x*.38)))
        x+=LETTER[ch][-1][0]
    pts=np.asarray(pts)
    pts[:,0]=x0+(x1-x0)*pts[:,0]/x
    pts[:,1]=y0+pts[:,1]-.045*(pts[:,0]-573.)
    ticks=np.r_[0,np.cumsum(np.maximum(.15,np.linalg.norm(np.diff(pts,axis=0),axis=1))**.73)]
    return PchipInterpolator(ticks/ticks[-1],pts)

def on_paper(i,s):
    x,y=word_curve(i)(saturate(s))
    return float(x),float(y)
def pen(f):
    for i,(a,b,*_) in enumerate(LINES):
        if a<=f<=b:
            u=(f-a)/(b-a)
            x,y=on_paper(i,u)
            return (x,y,0.,.77*sin(u*TAU*len(_[3]))+.55*sin(u*TAU))
    # Travel between phrases; the heel of the hand stays lightly on the page.
    pts=[(0,636,1037,6),(6,665,1042,5),
         (112,610,1031,16),(138,608,1029,10),(171,601,1026,9),(226,603,1028,8),
         (250,613,1028,13),(264,611,1031,15),(332,540,1031,15),(351,550,1027,12),
         (378,562,1029,10),(403,565,1030,9),(419,574,1032,13),(442,593,1030,27),
         (465,604,1030,22),(488,644,1021,24),(501,667,1019,15),
         (584,550,1024,16),(594,619,1036,7),(600,636,1037,6)]
    for i,(a,b,*_) in enumerate(LINES):
        pts.extend([(a,*on_paper(i,0),0),(b,*on_paper(i,1),0)])
    pts.sort()
    a,b=next((a,b) for a,b in zip(pts,pts[1:]) if a[0]<=f<=b[0])
    t=(f-a[0])/(b[0]-a[0])
    k=float(smooth(t))
    arc=0.
    if a[3]==b[3]==0: arc=(6 if b[0]-a[0]<6 else 14)*sin(t*pi)
    x,y,height=[mix(a[j],b[j],k) for j in (1,2,3)]
    return x,y,height+arc,.055*height
class Score:
    def __init__(self,frame):
        f=self.f=float(frame)%FRAMES
        self.tau=f*TAU/FRAMES
        self.wind=.64*oscillate(f,3,-.84)+.30*oscillate(f,5,1.4)+.21*oscillate(f,8,1.1)
        self.breath=oscillate(f,5,.14)+.19*oscillate(f,10,1.3)+.26*oscillate(f,3,2.)
        self.blink=eye_action(f)
        self.read=curve(f,(100,0),(107,.045),(115,.53),(124,.982),(129,1),(249,1),(258,.501),(266,.025),(272,0))
        self.up=curve(f,(413,0),(420,.12),(434,.94),(441,1),(465,.977),(473,.93),(487,.19),(493,.015),(499,0))
        self.hair=curve(f,(330,0),(339,.086),(350,.64),(361,1),(370,.992),(376,.92),(390,.20),(401,0))
        self.page=curve(f,(166,0),(171,.046),(181,.353),(186,.571),(192,.812),(202,1))
        self.turn=beat(f,141,164,195,216)
        self.seat=curve(f,(0,0),(70,.08),(122,.21),(162,.55),(199,.39),(239,.35),(257,-.41),(270,-.30),
                        (312,-.12),(360,-.20),(388,-.05),(427,.1),(448,.36),(474,.3),(503,.03),(555,-.04),(600,0))
        self.lean=curve(f,(0,0),(42,.14),(86,.12),(125,.04),(169,.4),(206,.22),(235,.42),(253,-.63),(268,-.47),
                        (291,-.06),(334,.09),(369,-.14),(402,.014),(444,-.85),(468,-.8),(499,-.23),(527,.14),(600,0))
        self.nib=pen(f)
        self.dx=41*self.seat+2.9*oscillate(f,2,.1)+1.2*self.breath
        self.dy=16*self.lean-4.7*self.breath
        self.chin=curve(f,(0,0),(36,.22),(96,.09),(110,.22),(136,.01),(180,-.19),(204,.07),(227,.21),
                        (263,-.32),(294,.12),(331,.09),(356,.31),(377,.18),(399,-.02),(436,-.2),(491,.17),(557,.11),(600,0))
        self.tilt=curve(f,(0,0),(55,-.85),(108,-1.2),(129,.8),(177,1.3),(238,.5),(258,-.48),(285,-.3),(316,-1.1),
                        (340,.14),(367,3.8),(393,-.08),(423,.56),(452,1.68),(491,-1.1),(526,-.61),(600,0))+.33*self.breath
        self.scan=curve(f,(0,0),(63,3),(79,-2),(103,-1),(109,7),(116,1),(131,-4),(149,4),(157,-4),(174,-6),(192,5),
                        (215,-4),(227,3),(229,-4),(247,2),(253,-6),(266,-2),(314,3),(364,0),(410,-1),(418,-6),(430,-3),
                        (448,-1),(451,1),(475,2),(496,-1),(570,2.6),(600,0))
        self.lift_eye=curve(f,(0,0),(67,.6),(103,0),(140,1),(172,.1),(207,.9),(246,1),(294,0),(335,-.5),(398,0),
                            (410,-.4),(418,-4),(433,-2),(461,-2),(469,-.6),(477,5),(487,.2),(518,0),(600,0))
