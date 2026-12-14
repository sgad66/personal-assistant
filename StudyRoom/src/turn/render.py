"""Supersampled orthographic cel render and depth-dependent ink edges."""
from pathlib import Path
import moderngl as gl
from .surface import *
from .anatomy import pose
from .sheet import Sheet,TRIS,U,V,RIGHT,LEFT
from .knit import sleeve
from .hand import hand
from studio import get,save,cv2,pm,unpm,u8

HERE=Path(__file__).resolve().parent
BOX=(946.,373.,394.,315.)
QUAD="""#version 330
out vec2 uv;
void main(){
    uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(2.*uv-1.,0.,1.);
}"""
def data(name):return (HERE/name).read_text(encoding='utf8')

def paper(p,name):
    n=unit(np.cross(np.gradient(p,axis=1),np.gradient(p,axis=0)))
    return Patch(name,p.reshape(-1,3),n.reshape(-1,3),TRIS,
            to_rows(U,V,0.),np.zeros((U.size,4),'f'),layout=U.shape)
def desk():
    p=np.array([[900.,0.,0.],[900.,0.,550.],[1360.,0.,550.],[1360.,0.,0.]])
    return Patch('Table',p,np.tile(Y,(4,1)),np.array([(0,1,2),(0,2,3)],'i4'),p,np.zeros((4,4)))
def make_yarn():
    # Original painted stitches from the uninterrupted panel on Sumi's torso.
    im=get('pose_read')[:,:,:3].copy()
    v=im[633:844,789:886,1].astype('f')
    v=(v-cv2.GaussianBlur(v,(0,0),6.9))*.97
    v=np.hstack([v,v[:,::-1]]);v=np.vstack([v,v[::-1]])
    weave=cv2.resize(np.tile(v,(1,3)),(1256,844),interpolation=cv2.INTER_CUBIC)
    rng=np.random.default_rng(4983)
    weave+=rng.normal(0.,4.,weave.shape)
    return u8(127+weave*3.05)

class Shot:
    def __init__(self):
        self.keys=[pose(f) for f in range(N)]
        self.pages=Sheet(self.keys)
        self.background=[desk(),paper(LEFT,'Left'),paper(RIGHT,'Right')]
    def shapes(self,f):
        k=self.keys[f]
        return [sleeve(k),hand(k),paper(self.pages[f].vertices,'Leaf')]
class Cel:
    def __init__(self,ctx=None,box=BOX,px=4):
        self.box=box;self.px=px
        size=self.size=(round(box[2]*px),round(box[3]*px))
        self.ctx=ctx=ctx or gl.create_standalone_context(require=330)
        self.program=ctx.program(vertex_shader=data('cel.vert'),fragment_shader=data('cel.frag'))
        self.program['view'].value=box
        self.sun=ctx.program(vertex_shader=data('light.vert'),fragment_shader='#version 330\nvoid main(){}')
        self.post=ctx.program(vertex_shader=QUAD,fragment_shader=data('contour.frag'))
        self.post['colors'].value=0;self.post['guide'].value=1
        self.post['pixels'].value=float(px)
        self.plane=ctx.vertex_array(self.post,[])
        self.sun_map=ctx.depth_texture((1792,1792))
        self.sun_map.compare_func=''
        self.sun_map.repeat_x=self.sun_map.repeat_y=False
        self.sun_map.filter=(gl.NEAREST,gl.NEAREST)
        self.light=ctx.framebuffer(depth_attachment=self.sun_map)
        self.aux=ctx.texture(size,4,dtype='f4')
        self.col=ctx.texture(size,4)
        self.z=ctx.depth_renderbuffer(size)
        self.buf=ctx.framebuffer([self.col,self.aux],self.z)
        self.layer=ctx.texture(size,4)
        self.ink=ctx.framebuffer(self.layer)
        self.textures=[self.sun_map]
        for im in (get('folio_0')[:,:,0],get('folio_1')[:,:,0],make_yarn()):
            t=ctx.texture(im.shape[::-1],1,im.tobytes())
            t.build_mipmaps()
            t.filter=(gl.LINEAR_MIPMAP_LINEAR,gl.LINEAR)
            self.textures.append(t)
        for i,s in enumerate(('lightmap','frontPage','backPage','yarn')):
            self.program[s].value=i
        self.parts={}
    def update(self,m):
        payload=m.packed()
        if m.name not in self.parts:
            ctx=self.ctx
            v=ctx.buffer(reserve=payload.nbytes,dynamic=True)
            t=ctx.buffer(np.ascontiguousarray(m.tri,'i4').tobytes())
            d=ctx.vertex_array(self.program,[(v,'3f 3f 3f 4f','P','N','T','C')],t)
            l=ctx.vertex_array(self.sun,[(v,'3f 40x','P')],t)
            self.parts[m.name]=(v,t,d,l)
        self.parts[m.name][0].write(payload)
    def render(self,shapes,background=()):
        if shapes[0].name=='Knit':
            arm=shapes[0].p.reshape(*shapes[0].layout,3)
            cap=screen(arm[19].mean(0))
            lateral=screen(arm[len(arm)//2].mean(0))[0]-cap[0]
            self.program['yoke'].value=(float(cap[0]-11),float(cap[1]-1),float(clip(lateral/110.)))
        for m in [*shapes,*background]:self.update(m)
        ctx=self.ctx
        ctx.disable(gl.BLEND)
        ctx.enable(gl.DEPTH_TEST)
        ctx.depth_func='<='
        self.light.use()
        self.light.clear(depth=1.)
        for m in shapes:self.parts[m.name][3].render()
        self.buf.use()
        self.buf.clear(depth=1.)
        for i,t in enumerate(self.textures):t.use(i)
        for m in [*background,*shapes]:
            self.program['material'].value={'Knit':1,'Hand':2,'Leaf':3}.get(m.name,4)
            self.parts[m.name][2].render()
        ctx.disable(gl.DEPTH_TEST)
        self.ink.use()
        self.col.use(0);self.aux.use(1)
        self.plane.render(vertices=3)
        ctx.enable(gl.BLEND)
        ctx.blend_func=gl.ONE,gl.ONE_MINUS_SRC_ALPHA
        return self.layer
    def read(self,scaled=1):
        px=np.frombuffer(self.layer.read(),np.uint8).reshape(self.size[1],self.size[0],4)
        if scaled!=1:px=cv2.resize(px,None,fx=scaled,fy=scaled,interpolation=cv2.INTER_AREA)
        return unpm(px)
    def composite(self,bg=(205,184,166),scaled=1):
        px=self.read(scaled).astype('f')
        return u8(mix(np.float32(bg),px[:,:,:3],px[:,:,3:]/255.))
    def close(self):
        for group in self.parts.values():
            for o in group:o.release()
        for a in (self.program,self.sun,self.post,self.plane,self.light,self.aux,self.col,self.z,self.buf,self.layer,self.ink,*self.textures):a.release()

def preview(frames,px=4):
    forms=Shot()
    c=Cel(px=px)
    print(c.ctx.info['GL_RENDERER'])
    for f in frames:
        shapes=forms.shapes(f)
        c.render(shapes,forms.background)
        save(CACHE/f'raw{f:03}.png',c.composite(scaled=.5))
    c.close()
if __name__=='__main__':preview([0,13,23,34,48,56,65,69,75,82,91,105,119])
