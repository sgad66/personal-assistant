"""A single sculpted, connected left hand, with four interdigital webs and thumb saddle.
Palm and digit contours are explicitly modelled in bone coordinates. Finger rays branch
from shared palm loops. Spatially varying weights round each knuckle, keeping the same
topology through pronation, opposition and extension. Units are plate pixels.
"""
from .surface import *
from .anatomy import pose,DIGITS,BASE,LENGTHS,THUMB_LEN
from .check import RADII,FIVE
from scipy.sparse import csr_matrix

# 24 points per phalanx cross-section. 6 points per fourth of each loop.
D=6
M=4*D
R=10*D
BONES=('forearm.L','hand.L')+tuple(n+'.'+str(i) for n in FIVE for i in range(3))
# Main wrist to metacarpal surface.
PALM=np.r_[-27.,-20.,-14.,-9.,-5.,-2.,0.,2.5,5.,9.8,14.6,19.4,24.2,29.,33.8,36.5,39.3,42.,45.,47.]
H0=8;H1=H0+D
U0=R-4;U1=R+2
FRACTIONS=np.r_[.245,.30,.36,.43,.5,.57,.64,.71,.78,.84,.9,.95,1.,1.05,1.12,1.19,
            1.27,1.36,1.45,1.54,1.64,1.74,1.82,1.9,1.97,2.03,2.11,2.20,
            2.31,2.42,2.53,2.64,2.75,2.86,2.94,3.]
CAPANG=np.linspace(0.,pi/2.,10)[1:-1]
THETA=(np.arange(M)/M+.625)*2.*pi
PAX=np.r_[np.linspace(-1.,1.,M+1),np.ones(D-1),np.linspace(1.,-1.,M+1),-np.ones(D-1)]
PAY=np.r_[-np.ones(M+1),np.linspace(-1.,1.,D+1)[1:-1],np.ones(M+1),np.linspace(1.,-1.,D+1)[1:-1]]
def hole():
    # Counter-clockwise boundary of the thumb opening, in unwrapped hand space.
    v=np.r_[np.full(D,H0),np.arange(H0,H1),np.full(D,H1),np.arange(H1,H0,-1)]
    u=np.r_[np.arange(U0,U1),np.full(D,U1),np.arange(U1,U0,-1),np.full(D,U0)]
    return v*R+u%R
def finger_openings():
    n=len(PALM)
    v=np.arange(n*R-R,n*R)
    ventral=v[:M+1]
    dorsal=v[M+D:M+D+M+1][::-1]
    bridges=[np.r_[v[0],v[-1:-D:-1],v[-D]]]
    webs=n*R+np.arange(3*(D-1)).reshape(3,D-1)
    for i in range(3):bridges.append(np.r_[ventral[(i+1)*D],webs[i],dorsal[(i+1)*D]])
    bridges.append(v[M:M+D+1])
    arms=[]
    for i in range(4):
        a,b=i*D,(i+1)*D
        arms.append(np.r_[ventral[a:b],bridges[i+1][:-1],dorsal[a+1:b+1][::-1],bridges[i][:0:-1]])
    return np.stack([*arms,hole()])

def palm(k):
    z,x=np.meshgrid(PALM,PAX,indexing='ij')
    y=PAY[None,:]
    # Thenar and hypothenar convexities. A palm arch rather than an ellipse.
    taper=shaped(z,(-27,18.5),(-12,16.9),(0,16.15),(8,17.1),(27.,21.4),(41.,21.3),(47.,20.9))
    thickness=shaped(z,(-27.,13.),(-7.,11.4),(5.,11.55),(16.,12.1),(27.,11.2),
                    (36.,9.2),(43.,7.),(47.,5.9))
    xp=x*taper*(1.+.104*(1-y*y)*x**6)
    yp=y*thickness*np.sqrt(1.-.53*x**4)
    yp+=1.15*gauss((z-30.)/18.)-.94*x*x+.45*gauss((z-1.6)/4.)*y
    yp-=3.65*gauss((z-20.)/13.)*gauss((x+.45)/.34)*clip(-y)
    yp-=1.68*gauss((z-22.)/12.)*gauss((x-.61)/.38)*clip(-y)
    yp+=2.2*gauss((z-29.)/14.)*gauss((x+.04)/.34)*clip(-y)
    # Individual knuckle pads track the metacarpal arc, even for a fist.
    t=ease(26,47,z)
    u=(x+1)*2
    row=(0.,.5,1.,1.5,2.,2.5,3.,3.5,4.)
    xedge=shaped(u,*zip(row,[-20.5,-15.,-9.5,-4.,1.5,7.,11.9,16.5,21.1]))
    yedge=shaped(u,*zip(row,[.4,.9,1.,1.95,1.12,.6,-.2,-1.1,-1.6]))
    zedge=shaped(u,*zip(row,[48.5,50.,51.,53.,51.2,50.,47.,44.6,43.7]))
    arc=np.sin(pi*u)**2
    xp=mix(xp,xedge+1.16*(1-y*y)*x**8,t)
    yp=mix(yp,yedge+y*(4.86+.94*arc-.59*ease(2.5,4,u)),t)
    zp=z+(zedge-47.)*t
    local=np.stack([xp,yp,zp],-1)
    w=k['wrist.L']
    f=unit(w-k['elbow.L'])
    b=k.basis
    fore=orient(f,swing(b[:,1],b[:,2],f))
    blend=ease(15.,-21.,z)
    p=mix(local@b.T,local@fore.T,blend[...,None])+w
    # Same edge vertices belong to both neighbouring finger webs.
    web=[]
    for i in range(1,4):
        index=i*D
        v=p[-1,index];d=p[-1,M+D+M-index]
        q=np.arange(1,D)/D
        web.append(mix(v,d,q[:,None])+1.8*np.sin(q*pi)[:,None]*b[:,2])
    wc=np.zeros((z.size+3*(D-1),len(BONES)))
    wc[:z.size,0]=blend.ravel()
    wc[:,1]=1-wc[:,0]
    v=np.vstack([p.reshape(-1,3),*web])
    tex=to_rows(x,y,z)
    tex=np.vstack([tex,np.tile([0.,0.,48.],(3*(D-1),1))])
    data=to_rows(0.,clip((z+7.)/14),xp/22.,yp/14.)
    data=np.vstack((data,np.tile([0.,1.,0.,0.],(3*(D-1),1))))
    return v,tex,data,wc

def ray(k,num,opening):
    name=FIVE[num]
    joints=np.array([k[name+'.'+str(i)] for i in range(4)])
    lengths=LENGTHS[num] if num<4 else THUMB_LEN
    thumb=num==4
    q=FRACTIONS.copy()
    if thumb:q[:8]=np.linspace(.44,.685,8)
    r=RADII[num]
    # Smooth-step weights over *physical* lengths on the two sides of a joint.
    x=np.interp(q,np.arange(4),np.r_[0,np.cumsum(lengths)])
    d1=ease(lengths[0]-6.9,lengths[0]+6.0,x)
    d2=ease(lengths[:2].sum()-4.9,lengths[:2].sum()+4.,x)
    wg=np.stack([1.-d1,d1-d2,d2],1)
    dirs=unit(np.diff(joints,axis=0))
    tau=unit(wg@dirs)
    line=joints[None,:3,:]+dirs[None]*(x[:,None,None]-np.array([0,lengths[0],sum(lengths[:2])])[None,:,None])
    center=np.einsum('ijk,ij->ik',line,wg)
    # Radial skin contour of each finger. Tapered pads and narrow flexion creases.
    girth=np.interp(q,np.arange(4),r)
    girth*=1.-.056*gauss((q-.65)/.2)-.05*gauss((q-1.49)/.23)-.05*gauss((q-2.34)/.18)
    if thumb:girth*=1.+.115*gauss((q-.52)/.24)
    joint=gauss((q-1.)/.095)+.84*gauss((q-2.)/.105)
    tipr=r[-1]
    center=np.vstack([center,joints[-1]+np.sin(CAPANG)[:,None]*tipr*dirs[-1]])
    tau=np.vstack([tau,np.tile(dirs[-1],(len(CAPANG),1))])
    wg=np.vstack([wg,np.tile([0.,0.,1.],(len(CAPANG),1))])
    girth=np.r_[girth,tipr*np.cos(CAPANG)]
    joint=np.r_[joint,np.zeros(len(CAPANG))]
    q=np.r_[q,3.+(tipr/lengths[-1])*np.sin(CAPANG)]
    if not thumb:
        spread=radians(k.flex[num,-1])
        xx=k.basis@np.array([cos(spread),0.,-sin(spread)])
        yy=unit(np.cross(tau,xx))
        xx=np.cross(yy,tau)
    else:
        # The thumbnail turns outward from the saddle as opposition increases.
        closed=ease(8.,31.,k.f)*ease(95.,73.,k.f)
        direction=unit(mix(k.basis@np.array([-1.,-.13,-.1]),-k.normal,closed))
        xx=unit(np.cross(direction,tau))
        yy=np.cross(tau,xx)
    a=THETA
    if thumb:
        # Register the first ray to the actual oval opening, not an arbitrary
        # seam. Carry that fit toward the IP while the nail turns independently.
        r0=opening-opening.mean(0)
        comp=(r0@xx[0]+1j*(r0@yy[0]))*np.exp(-1j*THETA)
        a=THETA+np.angle(comp.sum())
    cs,sn=np.broadcast_arrays(np.cos(a)[None,:],np.sin(a)[None,:])
    r=girth[:,None]
    bulge=(.073*gauss((q-.49)/.31)+.045*gauss((q-1.52)/.23))[:,None]*clip(-sn)
    volar=(.165*joint[:,None])*clip(-sn)**1.3
    nail=gauss((q[:,None]-2.85)/.47)*clip(sn)**2
    h=.945+.055*ease(2.,3.,q)[:,None]
    rad=cs[...,None]*xx[:,None]+(sn*h*(1.+bulge-volar-.055*nail))[...,None]*yy[:,None]
    p=center[:,None]+rad*r[...,None]
    # Web to fleshy proximal pad. Closed topology, with no overlapping primitives.
    u=ease(.40 if thumb else .2,.69 if thumb else .37,q)[:,None,None]
    bridge=mix(opening[None],p,u*.47+.53)
    p[:4]=bridge[:4]
    # Round the cap and close at an anatomical fingertip.
    v=np.vstack([p.reshape(-1,3),joints[-1]+tipr*dirs[-1]])
    tex=to_rows(cs,sn,q[:,None])
    color=to_rows(num+1,ease(.12,.45,q)[:,None],joint[:,None],nail)
    tex=np.vstack([tex,[0.,0.,q[-1]+.01]])
    color=np.vstack([color,[num+1,1.,0.,0.]])
    weight=np.zeros((len(v),len(BONES)))
    weight[:-1,2+num*3:5+num*3]=np.repeat(wg,M,axis=0)
    weight[-1,num*3+4]=1.
    inner=.48*ease(.68 if thumb else .43,.2,q)
    weight[:-1]*=np.repeat(1.-inner,M)[:,None]
    weight[:-1,1]=np.repeat(inner,M)
    return v,tex,color,weight

@lru_cache(None)
def build_index(sizes):
    n=len(PALM)
    raw=loops(n,R)
    # Remove a rectangular opening for the thumb. Compact unused cage vertices.
    x=(raw[:,1]%R-U0)%R if False else np.min((raw%R-U0)%R,axis=1)
    y=np.min(raw//R,axis=1)
    cut=((raw%R-U0)%R<=D).all(axis=1)&(y>=H0)&(y<H1)
    faces=[raw[~cut]]
    ii=sizes[0]
    A=finger_openings()
    for j,base in enumerate(A):
        count=(sizes[1+j]-1)//M
        index=np.r_[base,np.arange(ii,ii+count*M)]
        faces.append(index[loops(count+1,M)])
        end=index[-M:]
        faces.append(np.stack([end,np.roll(end,-1),np.full_like(end,ii+count*M)],-1))
        ii+=sizes[j+1]
    used,tris=np.unique(np.vstack(faces).ravel(),return_inverse=True)
    tri=tris.reshape(-1,3).astype('i4')
    # Tangent-preserving fairing across web saddles and palm branch junctions.
    i=tri.ravel();j=np.roll(tri,1,1).ravel()
    mat=csr_matrix((np.ones(len(i)),(i,j)),shape=(len(used),len(used)))
    mat=mat.multiply(1./np.maximum(1,mat.sum(axis=1))).tocsr()
    smooth=np.full(ii,.0)
    smooth[A]=.56
    smooth[(n-3)*R:n*R]=.36
    smooth[A[-1]]= .63
    ii=sizes[0]
    for j in range(5):
        smooth[ii:ii+M*3]=np.repeat([.45,.28,.11],M)
        ii+=sizes[j+1]
    return used,tri,mat,smooth[used,None]

def hand(k):
    blocks=[palm(k)]
    for j,indices in enumerate(finger_openings()):
        blocks.append(ray(k,j,blocks[0][0][indices]))
    used,tri,mat,sm=build_index(tuple(len(b[0]) for b in blocks))
    v,tex,paint,w=[np.vstack(values)[used] for values in zip(*blocks)]
    for _ in range(3):v=mix(v,mat@v,sm)
    n=normals(v,tri)
    return Patch('Hand',v,n,tri,tex,paint,w,BONES)

if __name__=='__main__':
    for f in [0,18,28,34,42,59,68,75,82,103]:
        k=pose(f);m=hand(k);m.check()
        if f==0:
            edges=np.sort(np.vstack([m.tri[:,[0,1]],m.tri[:,[1,2]],m.tri[:,[2,0]]]),axis=1)
            tally=np.unique(edges,axis=0,return_counts=True)[1]
            print(len(m.p),len(m.tri),'edge counts',np.bincount(tally))
        a,b,c=m.p[m.tri].transpose(1,0,2)
        area=length(np.cross(b-a,c-a))*.5
        print(f,'area',area.min().round(4),area.max().round(3),'bbox',np.rint(screen(m.p).min(0)),np.rint(screen(m.p).max(0)))
