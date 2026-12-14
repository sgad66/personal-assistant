"""Composite the original, approved study and cel portrait with the new arm pass."""
from .render import *
from studio import CW,CH,UNIT,alpha,blur,mask,world,load
from draw import Renderer
from geometry import flat
from eyes import Eyes
from portrait import Portrait
from writing import Writing
from score import Score
from types import SimpleNamespace

def underarm():
    # Restore the hair behind the *old* hanging left sleeve. Preserve the
    # exact head, neck and torso, cutting on the shaded cable-knit side seam.
    src=get('pose_read')
    yy,xx=np.mgrid[:CH,:CW].astype('f')
    def stroke(points):return PchipInterpolator(*zip(*points))(yy.clip(points[0][0],points[-1][0]))
    armpit=stroke([(500,1051),(548,1080),(567,1086),(634,1075),(716,1028),(776,1018),
                    (827,1008),(890,1006),(967,1002),(1024,1010)])
    pic=stroke([(500,1068),(555,1088),(619,1107),(711,1122),(810,1119),(910,1120),(988,1106)])
    t=clip((xx-armpit)/(1252-armpit))
    sx=pic+(1252-pic)*t
    sx=mix(sx,xx,ease(1188,1252,xx))
    sy=yy+4.*np.sin(.066*xx+yy*.035)*ease(1185,1011,xx)
    hair=unpm(cv2.remap(pm(src),sx.astype('f'),sy.astype('f'),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE))
    hair[:,:,:3]=u8(hair[:,:,:3]*(1.-.21*ease(1162,1025,xx))[...,None])
    hair[:,:,3]=u8(hair[:,:,3]*ease(984,887,yy))
    amt=ease(-.8,1.2,xx-armpit)*ease(538.,574.,yy)
    img=unpm(u8(mix(pm(src).astype('f'),pm(hair),amt[...,None])))
    shadow=gauss1((xx-armpit+3.)/14.)*ease(588,715,yy)
    img[948:,970:1025]=img[947:948,970:1025]
    img[:,:,:3]=u8(img[:,:,:3]*(1.-.28*shadow[...,None]))
    return img
def gauss1(v):return np.exp(-v*v)

def pose_score(k):
    f=k.f
    s=Score(152)
    s.tau=(f+11)*2*pi/600.
    s.breath=sin(f*2*pi/120.-.42)
    s.read=1.;s.up=0.;s.hair=0.
    s.dx=(k['thorax'][0]-934.)/UNIT
    s.dy=(screen(k['thorax'])[1]-415.5)/UNIT
    s.lean=s.dx*.008
    s.chin=channel(f,(0,.15),(27,.33),(35,.27),(56,-.21),(70,-.26),(86,.11),(110,.16))
    s.scan=channel(f,(0,1.4),(12,-1.7),(36,-2.1),(60,.7),(75,3.4),(101,1.92),(119,1.65))
    s.lift_eye=channel(f,(0,.08),(33,.3),(66,-2.6),(81,1.45),(113,.31))
    s.tilt=.58+.35*s.breath+.019*s.dx
    s.blink=channel(f,(0,0),(8,0),(11,1),(12,1),(16,0),(85,0),(88,1),(89,1),(94,0))
    s.wind=.055+.22*sin(.061*f-.83)
    s.separate_sleeve=True
    return s

class Plates:
    def __init__(self,r):
        self.portrait=Portrait()
        self.pen=Writing()
        self.eyes=Eyes()
        self.r=r
        self.base=[flat(n) for n in ('loft','gauze_west','gauze_east','ficus','windsor')]
        self.desk=[flat('desk'),flat('skirt')]
        self.r.paint('pose_read',underarm())
    def scene(self,k):
        s=pose_score(k)
        self.eyes.update(self.r,s)
        p=Score(152)
        p.nib=(574.,1018.,0.,0.)
        p.tau=0.;p.lean=0.;p.dx=s.dx*.59;p.dy=s.dy*.64;p.breath=s.breath
        shirt=self.portrait.sample(s)
        x,y,z=self.portrait.rest.T
        reach=screen(k['elbow.L'])[0]-screen(k['shoulder.L'])[0]
        spread=ease(940,1068,x)*ease(520,632,y)*ease(818,690,y)*ease(1210,1080,x)
        shirt.pos[:,0]+=spread*reach*.22
        return [*self.base,shirt,*self.desk,self.pen.marks(p),
                *self.pen.shadows(p),self.pen.sample(p),self.pen.barrel(p)]

POS="""#version 330
uniform vec4 target;
uniform vec4 region;
out vec2 uv;
void main(){
    uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(2.*(region.xy+region.zw*uv-target.xy)/target.zw-1.,0.,1.);
}"""
OVER="""#version 330
in vec2 uv;
uniform sampler2D layer;
out vec4 pixel;
void main(){pixel=texture(layer,uv);}
"""
class Inlay:
    def __init__(self,r,view,box):
        self.r=r
        self.prog=r.ctx.program(vertex_shader=POS,fragment_shader=OVER)
        self.prog['layer'].value=0
        self.prog['target'].value=view
        self.prog['region'].value=box
        self.plane=r.ctx.vertex_array(self.prog,[])
        self.visible=True
    def finish(self,fb,frame):
        r=self.r
        if self.visible:
            self.texture.use(0)
            self.plane.render(vertices=3)
        img=np.frombuffer(fb.read(components=3,alignment=1),np.uint8).reshape(r.height*r.ss,r.width*r.ss,3)
        if r.ss>1:img=cv2.resize(img,(r.width,r.height),interpolation=cv2.INTER_AREA)
        return img

class Stage:
    def __init__(self,width=1920,view=FRAME,ss=2,px=5,shot=None):
        self.view=view
        self.shot=shot or Shot()
        r=self.r=Renderer(width,ss,view)
        self.plates=Plates(r)
        self.cel=Cel(r.ctx,px=px)
        self.inlay=r.fx=Inlay(r,view,self.cel.box)
    def render(self,f,show=True,shapes=None):
        self.inlay.visible=show
        if show:
            if shapes is None:shapes=self.shot.shapes(f)
            self.inlay.texture=self.cel.render(shapes,self.shot.background)
        return self.r.render(self.plates.scene(self.shot.keys[f]),f)
    def close(self):
        self.inlay.plane.release()
        self.inlay.prog.release()
        self.cel.close()
        self.r.close()

FOCUS=(838.,316.,480.,337.)
def tests(frames,view=FOCUS,width=960,prefix='test',ss=2,px=4):
    s=Stage(width,view,ss,px)
    print('Stage',s.r.info)
    for f in frames:
        save(CACHE/(prefix+f'{f:03}.png'),s.render(f))
    s.close()
if __name__=='__main__':tests([0,23,34,48,56,68,74,83,102,119])
