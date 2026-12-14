"""Writing hand. The nib is the end effector, so the pen never drifts off a live stroke."""
from geometry import *
from score import LINES, on_paper

def cut_arm():
    ink=open_cel('ink')
    boundary=[
        (147,1024),(136,800),(209,798),(234,790,254,747,294,725),
        (326,677,327,677,369,619),(406,548,440,508,480,499),
        (511,488,530,526,549,575),(562,726,577,780,533,882),
        (554,899,577,900,578,915),(575,940,566,962,564,966),(559,972,554,969),
        (583,1024),(558,1024),(549,999),(455,1024)]
    sleeve=mask(boundary,(CW,CH),.52)
    # Follow a knitted seam into the shoulder without a hard paint edge.
    y,x=np.mgrid[:CH,:CW].astype('f')
    sleeve*=ramp(502,594,y)
    sleeve*=1.-ramp(519,565,x)*ramp(842,789,y)
    shaft=mask([(415.7,778),(415,769,426,762,433,764),(437,765,445,776),
                (488,843),(493,848,495,856),(510,882),(503,891),(480,875),
                (464,853),(454,847,450,838),(418,795),(420,787)],(CW,CH),.42)
    asset('barrel',alpha(ink,shaft))
    erase=cv2.dilate((shaft>.19).astype(np.uint8),np.ones((5,5),np.uint8))
    erase[y>875]=0
    ink[:,:,:3]=cv2.inpaint(ink[:,:,:3].copy(),erase,4,cv2.INPAINT_TELEA)
    asset('writing',alpha(ink,sleeve))
    yy,xx=np.mgrid[-64:64,-128:128].astype('f')
    a=oval(xx,yy,0,0,55,24)
    asset('occlusion',texture((68,33,42),a))
    asset('graphite',texture((78,79,83),np.ones((8,8),'f')))

def cast(name,x,y,w,h,alpha):
    return board(name,'occlusion',(x-2*w,y-2.5*h,4*w,5*h),opacity=alpha)
class Writing:
    def __init__(self):
        self.x,self.y,self.faces=grid((122,480,490,544),57,69)
        self.uv=uv(self.x,self.y,CW,CH)
        # Animated stroke ribbons, with the index of contact stored on each vertex.
        lines=[]
        for i,(a,b,*_) in enumerate(LINES):
            arr=np.linspace(0,1,(b-a)*6+1,dtype='f')
            pts=world(np.float32([on_paper(i,t) for t in arr]))
            tangents=np.gradient(pts,axis=0)
            n=np.column_stack((-tangents[:,1],tangents[:,0]))
            n/=np.maximum(np.linalg.norm(n,axis=1)[:,None],1e-4)
            n*=.33+.08*np.sin(13.*arr[:,None])
            pts=np.stack([pts+n,pts-n],axis=1).reshape(-1,2)
            lines.append((cols(*pts.T),np.repeat(arr*(b-a)+a,2),topology(len(arr),2)))
        self.letters=np.vstack([a for a,_,_ in lines])
        self.times=np.hstack([b for _,b,_ in lines])
        start=np.cumsum([0]+[len(p) for p,_,_ in lines])
        self.ribbons=np.vstack([i+f.astype('i4') for i,(_,_,f) in zip(start,lines)]).astype('i4')
    @staticmethod
    def controls(s):
        tx,base,h,tilt=s.nib
        ty=base-h
        # A very small rotation around the planted nib. The cuff trails the grip.
        a=-.042*(tx-574)+tilt+.53*np.sin(5.*s.tau)-.40*s.lean
        cx,cy=rotate(391.,954.,574.,1018.,a)
        return tx,ty,cx+tx-574,cy+ty-1018,a
    def shadows(self,s):
        tx,ty,cx,cy,a=self.controls(s)
        height=s.nib[2]
        hx,hy=world([cx+80,cy+64+height])
        px,py=world([tx,s.nib[1]])
        return [cast('Torso · soft shadow',923+s.dx*.23,611,201,12,.17),
                cast('Pen sleeve · occlusion',758+(cx-391)*.20,619,65,4.8,.43),
                cast('Wrist · occlusion',hx+10,hy,41,5+height*.10,.36-.006*height),
                cast('Nib · occlusion',px+5,py,9+.21*height,1.8+.14*height,.41-.011*height)]
    def marks(self,s):
        # A new stroke dries back to the tone of the existing writing. Wrap age at 600.
        age=(s.f-self.times)%FRAMES
        amount=.116+.36*ramp(162,11,age)
        return Mesh('Journal · wet ink','graphite',self.letters,np.full_like(self.letters[:,:2],.5),self.ribbons,opacity=amount,group='Paper')
    def sample(self,s):
        x,y=self.x,self.y
        tx,ty,cx,cy,a=self.controls(s)
        rx,ry=rotate(x,y,574.,1018.,a)
        rx+=tx-574.
        ry+=ty-1018.
        hand=ramp(210,403,x)*ramp(604,860,y)
        fore=ramp(660,948,y)
        # Shoulder and elbow set the arc. The lateral reach is partly absorbed by the elbow.
        elx=(cx-391.)*.49+s.dx*.27
        ely=(cy-954.)*.12
        high=ramp(918,671,y)
        bx=x+mix(elx,s.dx,high)
        by=y+mix(ely,s.dy,high)
        # The pen is rigidly attached to the fingers, even above the fold of the sleeve.
        locked=hand
        ax=mix(bx,rx,locked)
        ay=mix(by,ry,locked)
        z=92*fore+54*locked+32*oval(x,y,292,916,94,107)
        dark=.992+.008*s.breath*high
        return Mesh('Right · arm, grip and fountain pen','writing',actor(ax,ay,z),self.uv,self.faces,shade=dark,group='Sumi')
    def barrel(self,s):
        tx,ty,_,_,a=self.controls(s)
        x,y,f=grid((402,747,123,160))
        X,Y=rotate(x,y,574.,1018.,a)
        return Mesh('Right · rigid barrel','barrel',actor(X+tx-574.,Y+ty-1018.,168),uv(x,y,CW,CH),f,group='Sumi')

if __name__=='__main__':cut_arm()
