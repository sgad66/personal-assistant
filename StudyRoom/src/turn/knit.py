"""Sumi's oversized left sleeve. One knit tube with weighted differential skinning.

In bind space S is distance along the straight humerus/forearm centreline. Each
material ring blends bone rotations with normalized quaternion weights about
the elbow pole. Integrating the blended gradients instead of the joint origins
avoids the collapsing inside of classic linear skinning. Joint-space correctives
conserve outer volume, gather on the concave side, and wrinkle the loose knit.
"""
from .surface import *
from .anatomy import pose
from scipy.integrate import cumulative_trapezoid

# More edge loops at deltoid, inner elbow, bunched forearm and ribbed hem.
SAMPLES=np.unique(np.r_[np.arange(-189.,-139.,1.25),np.arange(-139.,-115.,2.4),
     np.arange(-115.,-80.,1.5),np.arange(-80.,-43.,2.3),
     np.arange(-43.,49.,1.08),np.arange(49.,82.,1.8),
     np.arange(82.,123.,1.16),np.arange(123.,147.,1.65),
     np.arange(147.,153.01,.55),153.])
SIDES=112
MESH=(len(SAMPLES),SIDES)
S0,A=np.meshgrid(SAMPLES,np.arange(SIDES)*2*pi/SIDES,indexing='ij')
BEND=88.
def driver_weights(s):
    cap=.52*ease(-100,-179,s)
    elbow=eased_ramp(.5+s/(2.*BEND),.12)
    wrist=.42*ease(91,153,s)
    return np.stack([cap,1.-elbow-cap,elbow-wrist,wrist],-1)
WGT=driver_weights(SAMPLES)
NAMES=('clavicle.L','upper_arm.L','forearm.L','hand.L')
TRI=loops(*MESH)

def gradient_arc(s,E,u,v,theta):
    # The joint frame is the quaternion blend q=(1-w)qU+w*qF.  Arc length is
    # normalized symmetrically to meet the two unmodified bones at the ends.
    x=np.linspace(-BEND,BEND,601)
    w=driver_weights(x)[:,2]
    phase=2.*np.arctan2(w*sin(.5*theta),1.-w+w*cos(.5*theta))
    side=unit(np.cross(u,v))
    inner=unit(np.cross(side,u))
    tau=unit(np.cos(phase)[:,None]*u+np.sin(phase)[:,None]*inner)
    chord=cumulative_trapezoid(tau,x,axis=0,initial=0.)
    chord*=length(BEND*(u+v))/length(chord[-1])
    pos=E-BEND*u+np.column_stack([np.interp(s,x,c) for c in chord.T])
    pos+=np.minimum(0.,s+BEND)[:,None]*u+np.maximum(0.,s-BEND)[:,None]*v
    alpha=np.interp(s,x,phase)
    t=u*np.cos(alpha)[:,None]+inner*np.sin(alpha)[:,None]
    return pos,t,side

def sleeve(k):
    S,E,W=(k[n+'.L'] for n in ('shoulder','elbow','wrist'))
    U,F=unit(E-S),unit(W-E)
    turn=np.arccos(np.clip(U@F,-1.,1.))
    bend=turn/1.78
    s=SAMPLES
    c,t,axis=gradient_arc(s,E,U,F,turn)
    # A dropped shoulder follows the clavicle, and the narrow cuff takes part
    # of the hand angle. Both corrections are blended throughout their seam.
    clav=unit(S-k['clavicle.L'])
    cap,wrist=WGT[:,0:1],WGT[:,3:4]
    c+=cap*(clav*22.-Y*4.-Z*2.)
    c+=wrist*(s-FORE)[:,None]*(k.basis[:,2]-F)
    t=unit(mix(t,unit(-Y+.18*clav+.09*Z),cap))
    t=unit(mix(t,k.basis[:,2],wrist))
    # Parallel transport avoids spinning at the foreshortened frames.
    top=unit(Z-(Z@U)*U)
    arc=unit(np.cross(axis,t))
    d0=unit(np.cross(axis,U))
    d=unit((top@d0)*arc+(top@axis)*axis)
    tangent=unit(np.cross(t,d))
    d=np.cross(tangent,t)
    last=swing(top,U,F)
    dorsal=unit(k.basis[:,1]-(k.basis[:,1]@F)*F)
    twist=np.arctan2(np.cross(last,dorsal)@F,last@dorsal)
    spin=.56*twist*ease(-34.,150.,S0)
    phi=A+spin
    cs,sn=np.cos(phi),np.sin(phi)
    radial=cs[...,None]*d[:,None,:]+sn[...,None]*tangent[:,None,:]
    inside=(radial*arc[:,None,:]).sum(2)
    # Rotate the knit cords with the forearm. Concave side slides toward the
    # joint and wrinkles. The convex side stretches across the elbow cap.
    comp=gauss((S0-3.)/79.)*bend
    pressure=clip(inside*.83+.25)*comp
    outside=clip(-inside)*comp
    # Padded silhouette of the rolled cuff. The outer ring curves inside.
    b=shaped(S0,(-189.,2.),(-187.,10.),(-179.,21.8),(-164.,30.),
          (-139.,34.8),(-114.,36.3),(-89.,38.),(-61.,37.),(-35.,42.),
          (6.,48.5),(33.,47.),(61.,48.4),(88.,49.),(102.,47.),
          (111.,45.),(118.,34.),(121.,29.),(125.,28.),
          (138.,26.),(146.,25.5),(148.,25.2),(150.,23.8),(151.,21.),(153.,14.))
    b*=1.-.427*pressure+.405*outside
    # Fine radial tension from the shoulder seam and along the wool wale.
    loose=ease(-173.,-125.,S0)*(1.-ease(113.,122.,S0))
    a=A
    b+=loose*((1.75+.95*pressure)*np.sin(4*a-.023*S0)+1.04*np.sin(6*a+.035*S0+.3)+
          .56*np.sin(11*a+.022*S0)*np.sin(2.1+.05*S0))
    b+=loose*(1.9*gauss((np.sin(a-.015*S0)-.68)/.15)*gauss((S0+77)/69))
    seam=-88.-14.*np.sin(a+.3)-7.8*np.cos(2*a-.45)
    q=S0-seam
    b+=2.3*gauss((q+4.)/4.)-2.0*gauss((q-1.)/2.5)
    crease=.78*gauss((q-.3)/1.25)
    shade=.40*gauss((q-3.)/5.1)
    light=.27*gauss((q+3.4)/3.)
    # Each fold contains a broad ridge, an undercut and a narrow crease.
    # Active elbow folds shorten as the arm bends. Offset crests keep the
    # folded fabric from turning into a stack of parallel donuts.
    def fold(where,w,h,mask,tilt=1.):
        nonlocal b,shade,crease,light
        x=(S0-where)/w*tilt
        crest=gauss((x+.5)*1.13)
        valley=gauss((x-.74)*1.84)
        b+=mask*h*(crest-.82*valley)
        shade+=mask*(.68*valley+.2*gauss((x-.93)/1.33))
        crease+=mask*.62*gauss((x-.77)*5.)
        light+=mask*.38*gauss((x+.6)*1.95)
    pull=clip(pressure*1.65+.08)
    fold(-46+23*sn+6*np.sin(2*a),12,3.8,pull*gauss((cs-.54)/.89),-1.)
    fold(-13+14*sn-12*np.sin(2*a+.5),11.9,4.0,pull)
    fold(15-17*sn+5*np.cos(a),10.8,4.5,pull*.93,-1.)
    fold(39-22*sn+4*np.cos(2*a),10.2,3.8,clip(.36+.6*pressure+.35*cs))
    fold(67+12*np.cos(a+.45)-17*sn,13.2,5.,clip(.71+.35*np.cos(a+1.24)+.13*bend))
    fold(88-11*np.cos(2*a-.5)+8*np.sin(a-.5),11.9,4.9,clip(.77+.42*np.sin(a-.6)))
    fold(105-5*np.sin(2*a+1)+3*np.cos(a),9.3,4.5,clip(.85+.2*cs))
    # Slanted ribbing, elastic gathering above the cuff, and a turned hem.
    rib=ease(116.,122.,S0)
    b+=1.25*np.cos(23*a+.18*sn)*gauss((S0-113.)/11.)
    b+=.84*np.cos(26*a+.16*sn)*rib*ease(152.,147.,S0)
    b+=1.25*gauss((S0-124.)/2.7)
    b+=.85*gauss((S0-146.)/1.8)
    b-=1.*gauss((S0-121.)/1.65)
    crease+=.54*gauss((S0-121.)/1.35)+.4*gauss((S0-148.3)/.85)
    shade+=.52*gauss((S0-121.)/4.7)+.98*ease(148.,152.,S0)
    light+=.3*gauss((S0-124.)/2.)
    p=c[:,None]+b[...,None]*radial
    # Loose ribbing does not pull the soft sleeve below the desk. The knitted
    # surface flattens and spreads sideways progressively at contact.
    lift=2.3*np.logaddexp(0.,(1.25-p[...,1])/2.3)*ease(-51.,0.,p[...,2])
    p[...,1]+=lift
    p[...,0]+=lift*.105*radial[...,0]
    shade+=.27*clip(lift/14.)+.15*pressure
    n=loop_normals(p)
    info=to_rows(clip(shade),clip(crease),clip(light),q)
    tex=to_rows(np.cos(a),np.sin(a),S0)
    return Patch('Knit',p.reshape(-1,3),n.reshape(-1,3),TRI,tex,info,
              np.repeat(WGT,SIDES,axis=0),NAMES,MESH)
if __name__=='__main__':
    print('Vertex count',len(SAMPLES)*SIDES,'Tris',len(TRI))
    for i in (0,20,34,45,56,68,74,82,95,108):
        m=sleeve(pose(i))
        m.check()
        pix=screen(m.p)
        v=m.p[m.tri]
        a,b,c=v.transpose(1,0,2)
        surf=length(np.cross(b-a,c-a))*.5
        print(i,'AABB',np.round(pix.min(0)).astype(int),np.round(pix.max(0)).astype(int),
            'area',np.round([surf.min(),surf.max()],4))
