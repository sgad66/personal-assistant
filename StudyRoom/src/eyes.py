"""Eyelids are drawn over the eyeball. Do not vertically scale the iris on blinks."""
from studio import *
# x at either canthus, y at ends and halfway point of upper/lower arcs.
EYES={
 'ink': [(586,627, (326,328,339), (329,348,344), (607,339)),
         (674,743, (329,321,321), (330,342,323), (704,332))],
 'read':[(692,760, (352,351,352), (354,368,355), (734,358)),
         (827,891, (344,332,322), (348,349,325), (860,341))],
 'thought':[(581,617,(238,239,254),(242,266,261),(599,253)),
            (672,738,(251,253,270),(256,277,272),(691,263))]
}
def arc(a,b,c,t):
    return a+(c-a)*t+4*(b-.5*(a+c))*t*(1-t)
def eyelid(image,name,amount):
    out=image.copy()
    for j,(l,r,top,btm,iris) in enumerate(EYES[name]):
        xl,xr=l-14,r+13
        k=max(0,min(top)-15)
        stop=max(btm)+14
        roi=out[k:stop,xl:xr]
        yy,xx=np.mgrid[k:stop,xl:xr].astype('f')
        u=(xx-l)/(r-l)
        v=saturate(u)
        y0=arc(*top,v)
        y1=arc(*btm,v)
        s=np.sin(np.pi*v)
        # Eyelid crease comes down over the iris. The eye corners travel very little.
        yend=y1-1.55*s+2.2
        if name=='thought':
            if j==1:
                yend+=6.2*np.exp(-((u-.16)/.21)**2)
                y0-=4.6*np.sin(np.pi*v)
            else:
                yend+=4.5*np.exp(-((u-.27)/.19)**2)
        lid=y0+amount*(yend-y0)
        side=ramp(-.045,.052,u)*ramp(1.062,.959,u)
        erase=(side>0)&(yy<yend+4.4)&(yy>y0-8.8)
        clean=cv2.inpaint(roi[:,:,:3].copy(),erase.astype('uint8'),5,cv2.INPAINT_TELEA).astype('f')
        clean=blur(clean,1.1)
        skin=np.float32([255,203,175]) if name!='thought' else np.float32([255,213,186])
        clean=mix(clean,skin,(.93-.08*abs(2*v-1))[...,None])
        clean-=np.float32([1,12,8])*np.exp(-((yy-y0)/9)**2)[...,None]
        dim=np.exp(-((yy-lid+3)/5)**2)*np.float32(.062)
        clean*=1.-dim[...,None]
        X=roi[:,:,:3].astype('f')
        cover=(ramp(y0-10,y0-6,yy)*ramp(lid+4.5,lid+1,yy)*side*min(1.,amount*4.))[...,None]
        X=mix(X,clean,cover)
        # Sweep the tapered lash and stroke the upper crease.
        width=(1.35+3.35*np.maximum(s,0)**.6)*(1-.08*amount)
        wing=1.-v if j==0 else v
        ll=lid+.85*wing
        color=np.float32([58,28,24])
        lash=ramp(width*.5+1,width*.5-.7,np.abs(yy-ll))*side
        crease=np.exp(-((yy-ll+6.2)**2)/1.6)*.195*side
        flicks=0
        for loc in (.61,.735,.852,.927):
            z=(1.-loc) if j==0 else loc
            t=(yy-ll)/7
            flicks=flicks+np.exp(-((u-z-(-1 if j==0 else 1)*.07*t)/.018)**2)*ramp(.91,.0,t)*ramp(-.03,.15,t)
        layer=saturate(lash+.96*flicks+crease)*min(1.,amount*5)
        X=mix(X,color,layer[...,None])
        roi[:,:,:3]=u8(X)
    return out

def build_eyes(name,image):
    if name not in EYES:return
    for level in range(1,9):
        # Small registration patches, stored separately for editing.
        rect=patch_rect(name)
        x,y,w,h=rect
        eye=eyelid(image,name,level/8.)
        asset(name+'_lid_'+str(level),eye[y:y+h,x:x+w])
def patch_rect(name):
    return dict(ink=(552,288,225,85),thought=(551,204,220,101),read=(648,300,284,94))[name]
class Eyes:
    def __init__(self):
        self.patches={}
        self.level={}
        for name in EYES:
            self.level[name]=0
            x,y,w,h=patch_rect(name)
            self.patches[name]=[get('pose_'+name)[y:y+h,x:x+w].copy()]+[get(name+'_lid_'+str(j)) for j in range(1,9)]
    def update(self,renderer,score):
        step=int(round(score.blink*8))
        for name in EYES:
            if self.level[name]!=step:
                renderer.upload('pose_'+name,self.patches[name][step],patch_rect(name))
                self.level[name]=step
