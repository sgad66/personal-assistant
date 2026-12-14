"""Page block and a thin, two-sided sheet. The free edge twists a little
as the corner leads, while the hinge on the spine stays fixed.
"""
from geometry import *
from score import beat
from writing import cast

def prepare():
    # Two independent page paintings, upside down for someone across the table.
    rng=np.random.default_rng(2083)
    width,height=600,740
    yy,xx=np.mgrid[:height,:width].astype('f')
    for side in (0,1):
        paper=np.zeros((height,width,3),dtype='f')+(253,237,218)
        ink=np.zeros((height,width),dtype='f')
        # Light, tightly spaced text with an initial, a running head and paragraph indents.
        for row,y in enumerate(range(69,688,21)):
            start=51+(30 if row in (4,13,21,25) else 0)
            end=547-(rng.integers(80,202) if row in (3,12,20,24,29) else 0)
            at=start
            while at<end-19:
                n=int(rng.integers(3,11))
                for j in range(n):
                    if at>end-13: break
                    rise=int(rng.integers(4,10))
                    cv2.line(ink,(at,y),(at+1,y-rise),.95,1)
                    cv2.line(ink,(at+1,y-rise),(at+4,y-5),.8,1)
                    cv2.line(ink,(at+4,y-5),(at+5,y),.97,1)
                    if rng.random()>.5: cv2.line(ink,(at+1,y-3),(at+4,y-4),.8,1)
                    at+=int(rng.integers(5,9))
                at+=int(rng.integers(5,14))
        cv2.line(ink,(50,39),(545,39),.62,2)
        cv2.line(ink,(275,707),(323,707),.62,2)
        paper-=blur(ink,.66)[...,None]*np.float32([147,168,164])
        paper+=rng.normal(0,1.8,ink.shape)[...,None]
        paper-=np.exp(-xx/43.)[...,None]*np.float32([22,30,36])
        edge=np.minimum(np.minimum(width-1-xx,yy),height-1-yy)
        paper-=ramp(7,0,edge)[...,None]*np.float32([95,113,112])
        paper+=ramp(8,5,edge)[...,None]*4
        asset('folio_'+str(side),texture(u8(paper),np.ones_like(xx)))

def surface(u,v,s):
    # Local coordinates u from binding to fore edge and v from the reader toward the lens.
    t=s.page
    sx=1143.5+35.6*v
    sy=610.2+28.5*v
    flex=np.sin(np.pi*t)
    # The outer corner held between finger pads leads. Resist lift near the binding.
    theta=(t+.038*flex*(.53-v)+.256*flex*(1-u)-.047*np.sin(2*np.pi*t)*(1-u))*np.pi
    c,sn=np.cos(theta),np.sin(theta)
    width=mix(130.-7.4*v,78.5+17.*v,(1-c)*.5)
    rest=np.maximum(np.sin(np.pi*u),0.)**.80
    bow=np.sin(np.pi*u)*np.sin(np.pi*t)
    drift=.55*flex*np.sin(2*np.pi*t)
    x=sx-u*width*c+4.2*bow+4.5*flex*(v-.5)*u
    arch=(12.+3.2*v)*rest+u*(3.8-2.85*v)
    aright=(11.2+3*v)*rest+u*(7.4+6.*v)
    height=mix(arch,aright,(1.-c)*.5)*(1.-.62*flex)+110.*u*sn
    # Fore edge relaxes progressively after the thumb releases it.
    height+=.96*bow+u**2*beat(s.f,192,200,201,212)*3.1
    y=sy-height+drift
    z=127*v+29*u*sn-12*rest-4.*bow
    return x,y,z

def finger(s):
    x,y,_=surface(.79,.025,s)
    return local([x,y])

class Paper:
    def __init__(self):
        self.u,self.v,self.faces=unitgrid(47,37)
        self.uv=uv(self.u,self.v,1.,1.)
    def shadow(self,s):
        lift=np.sin(s.page*np.pi)
        posx=1144+20-50*np.cos(np.pi*s.page)
        return cast('Folio · moving penumbra',posx,620,62,15,.29*lift**.7)
    def sample(self,s):
        u,v=self.u,self.v
        x,y,z=surface(u,v,s)
        t=s.page
        shade=1.-.13*np.sin(np.pi*t)-.048*np.sin(2*np.pi*t)
        shade+=np.sin(np.pi*t)*(.13*u+.077*np.sin(2*np.pi*u+.72)-.096*(1-u))
        shade+=np.cos((v-.13)*6)*.012
        opacity=beat(s.f,158,171,201,216)
        return Mesh('Folio · leaf','folio_0',cols(x,y,z),self.uv,self.faces,'folio_1',self.uv,shade=shade,opacity=opacity,group='Paper',mode='sheet')
if __name__=='__main__':prepare()
