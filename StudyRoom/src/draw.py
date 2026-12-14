"""GPU rasterizer. The same time-sampled meshes can be exported to Blender."""
from geometry import *
import moderngl as gl
from collections import OrderedDict

VERT="""#version 330
uniform vec4 view;
in vec3 P;
in vec2 UV;
in vec2 UVb;
in vec2 tint;
out vec2 uv;
out vec2 uvb;
out vec2 modulate;
void main(){
    gl_Position=vec4(((P.xy-view.xy)/view.zw)*2.0-1.0,-P.z*.001,1.);
    uv=UV; uvb=UVb; modulate=tint;
}
"""
FRAG="""#version 330
uniform sampler2D tex;
uniform sampler2D texB;
uniform int flags;
uniform float weight;
in vec2 uv;
in vec2 uvb;
in vec2 modulate;
out vec4 pixel;
void main(){
    vec4 c=texture(tex,uv);
    if(flags==2) {
        if(!gl_FrontFacing)c=texture(texB,uvb);
    } else if(weight>0.) c=mix(c,texture(texB,uvb),weight);
    if(c.a<.0008)discard;
    pixel=vec4(c.rgb*modulate.x,c.a)*modulate.y;
}
"""
class Renderer:
    def __init__(self,width=1920,ss=2,view=FRAME):
        self.width=width
        self.height=round(width*view[3]/view[2])
        self.ss=ss
        size=(self.width*ss,self.height*ss)
        ctx=self.ctx=gl.create_standalone_context(require=330)
        self.info=ctx.info['GL_RENDERER']
        self.tex=OrderedDict()
        self.fbo=ctx.simple_framebuffer(size,components=4)
        self.prog=ctx.program(vertex_shader=VERT,fragment_shader=FRAG)
        self.prog['view'].value=tuple(view)
        self.prog['tex'].value=0
        self.prog['texB'].value=1
        self.bufs={}
        ctx.enable(gl.BLEND)
        ctx.blend_func=gl.ONE,gl.ONE_MINUS_SRC_ALPHA
        self.fx=None
    def paint(self,name,im=None):
        if name not in self.tex:
            if im is None: im=get(name)
            im=pm(im)
            t=self.ctx.texture((im.shape[1],im.shape[0]),4,im.tobytes())
            t.repeat_x=t.repeat_y=False
            t.build_mipmaps(max_level=4)
            t.filter=(gl.LINEAR_MIPMAP_LINEAR,gl.LINEAR)
            self.tex[name]=t
        return self.tex[name]
    def upload(self,name,im,rect):
        self.paint(name).write(pm(im).tobytes(),viewport=rect)
        self.tex[name].build_mipmaps(max_level=4)
    def render(self,scene,frame=0):
        self.fbo.use()
        self.fbo.clear(0.,0.,0.,0.,depth=1.)
        for mesh in scene:
            if mesh is None: continue
            key=mesh.name,mesh.faces.shape,len(mesh.pos)
            data=mesh.vertices()
            if key not in self.bufs:
                v=self.ctx.buffer(reserve=data.nbytes,dynamic=True)
                f=self.ctx.buffer(np.ascontiguousarray(mesh.faces,dtype='i4').tobytes())
                va=self.ctx.vertex_array(self.prog,[(v,'3f 2f 2f 2f','P','UV','UVb','tint')],f)
                self.bufs[key]=(v,f,va)
            v,f,va=self.bufs[key]
            v.write(data)
            a=self.paint(mesh.texture)
            b=self.paint(mesh.tex2) if mesh.tex2 else a
            a.use(0); b.use(1)
            self.prog['weight'].value=float(mesh.blend)
            self.prog['flags'].value=(2 if mesh.mode=='sheet' else 0)
            if mesh.mode=='sheet': self.ctx.enable(gl.DEPTH_TEST)
            va.render(gl.TRIANGLES)
            if mesh.mode=='sheet': self.ctx.disable(gl.DEPTH_TEST)
        if self.fx is not None: return self.fx.finish(self.fbo,frame)
        a=np.frombuffer(self.fbo.read(components=3,alignment=1),np.uint8).reshape((self.height*self.ss,self.width*self.ss,3))
        if self.ss>1: a=cv2.resize(a,(self.width,self.height),interpolation=cv2.INTER_AREA)
        return a
    def close(self):
        for b in self.bufs.values():
            for x in b: x.release()
        for x in self.tex.values(): x.release()
        self.fbo.release()
        self.ctx.release()
