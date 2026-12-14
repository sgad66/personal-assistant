"""Build the reusable room, desk, chair, curtains, notebook and skirt layers."""
from studio import *

Y,X=np.mgrid[0:H,0:W].astype('f')
def note(room,wide):
    # Recover the bound notebook under the fingers from the master and its clean plate.
    # Map just the unoccluded ruled part on one spread, retaining the original book block.
    page=mask([(757,617),(764,613),(853,608),(921,607),(931,611,943,611),(990,611),
               (991,620),(1013,647),(960,651),(768,655)],feather=.55)
    safe=mask([(785,592),(896,582),(906,617),(898,632),(784,630)],feather=3)
    spread=wide.copy()
    # Soft printed rulings continue all the way across the notebook and curve with the spine.
    u=X-.35*(Y-617)
    v=Y+.040*(X-761)+.0002*(X-841)**2
    sheet=mask([(764,615),(820,613),(884,609),(919,609),(929,611,947,633,954,645),
                (913,638,868,648,774,649)],feather=.65)
    paper=wide.copy()
    noise=np.random.default_rng(122).normal(0,1.1,X.shape).astype('f')
    val=oval(X,Y,933,619,50,25)*(-27)+noise+np.sin(u*.048+v*.133)*1.6
    col=np.stack([255+val*.64,247+val,232+val],axis=-1)
    ruling=saturate((np.cos(v*TAU/4.4)-.28)*.86)*ramp(775,783,u)*ramp(936,912,u)
    col-=ruling[:,:,None]*np.float32([22,22,18])
    paper[:,:,:3]=u8(col)
    spread=over(spread,alpha(paper,sheet))
    # At the wrist, do not bring the original arm or its contact shadow into the clean plate.
    spread=over(spread,alpha(room,safe*(1.-sheet)))
    room=over(room,alpha(spread,page))
    return room

def make_curtains(wide):
    # Semi-transparent cotton gauze. Full-resolution hem, fixed pleats and hand-placed eyelets.
    light=wide[:,:,:3].astype('f')
    L=mask([(96,19),(244,63),(238,204,215,282,205,494),(194,498,189,494),
            (186,502,173,500),(174,513,162,514),(160,522,119,508,102,513),
            (50,505),(53,413,64,203,96,19)])
    # The leaves in front of the left curtain are on their own layer.
    leaf=(light[:,:,1]>light[:,:,2]+16.)&(light[:,:,0]<195)&(Y>160)&(X<150)&(Y<428)
    stems=(X<102)&(Y>220)&(light[:,:,1]<118)&(Y<520)
    occlusion=cv2.dilate((leaf|stems).astype(np.uint8),np.ones((3,3),np.uint8))
    clean=wide.copy()
    clean[:,:,:3]=cv2.inpaint(clean[:,:,:3],occlusion,5,cv2.INPAINT_TELEA)
    left=clean.copy()
    # High-frequency weave and trim are preserved. Transmitted window light is on the window plate.
    luma=clean[:,:,:3].astype('f').mean(2)
    mix_amount=.26+.52*ramp(215,146,luma)
    left[:,:,:3]=u8(mix(clean[:,:,:3].astype('f'),np.float32([252,235,214]),mix_amount[:,:,None]))
    la=.59+.26*ramp(202,251,luma)+.13*ramp(470,495,Y)
    asset('gauze_west',alpha(left,L*saturate(la)))
    asset('ficus',alpha(wide,blur((leaf|stems).astype('f'),.4)*ramp(52,105,X)*ramp(488,415,Y)))
    R=mask([(474,124),(586,155),(589,180,578,217,586,265),
            (602,283,619,305,626,338),(637,350,663,378,676,393),
            (660,385,653,393,637,388),(614,390,598,400,588,402),
            (591,409),(586,412,581,412),(578,426,551,428,542,432),
            (540,415,546,389,539,375),(502,304,482,214,474,124)])
    silk=wide.copy()
    # Remove flower overlap at the curling tip.
    fl=mask([(607,408),(626,396),(638,392),(657,389),(691,390),(688,430),(605,428)])
    silk[:,:,:3]=cv2.inpaint(silk[:,:,:3],(fl>.2).astype(np.uint8),4,cv2.INPAINT_TELEA)
    mono=silk[:,:,:3].astype('f').mean(2)
    amt=ramp(540,472,X)*.47+.11
    silk[:,:,:3]=u8(mix(silk[:,:,:3].astype('f'),np.float32([250,235,221]),amt[...,None]))
    a=.76+.18*ramp(188,249,mono)-.12*ramp(567,510,X)-.10*ramp(365,395,Y)
    asset('gauze_east',alpha(silk,R*a))

def build():
    wide,room,loft=art('wide'),art('room'),art('loft')
    # Original view out to the mountains. Keep sash edges and handles fixed.
    window=mask([(242,102),(466,161),(466,349),(350,367),(319,358),(224,355)],feather=4)
    room=over(room,alpha(wide,window))
    room=note(room,wide)
    # Free floor for blocking other actions. Keep the master look away from the foreground.
    fix=mask([(150,375),(510,345),(557,422),(608,480),(653,475),(706,419),(990,417),(1020,537),
              (1420,561),(1550,739),(1489,950),(96,952),(130,665),(153,520)],feather=12)
    shell=over(room.copy(),alpha(loft,fix))
    lamp=mask([(304,629),(313,600),(339,595),(340,579),(343,499),(337,497),(332,479,354,469),
               (393,419),(396,397,406,375,430,370),(437,371),(447,386),(456,380),(472,405),
               (494,410,511,426,516,438),(514,449,439,477,429,471),(422,448,429,432,436,416),
               (416,426),(365,490),(356,492),(352,598),(402,596),(414,639),(323,647)],feather=.9)
    flowers=mask([(225,625),(245,596),(225,574),(199,583),(175,562),(184,543),(236,480),
                  (261,486),(291,514),(325,498),(349,535),(292,591),(310,623)],feather=3.6)
    desk=mask([(152,722),(252,626),(314,606),(383,606),(367,528),(365,519,380,521),(521,533),
               (534,534,535,546),(552,607),(1009,607),(1013,605),(1082,596,1112,592,1143,610),
               (1170,589,1200,592,1258,607),(1252,576),(1250,563,1308,562,1308,575),
               (1331,569,1338,604,1307,610),(1392,609),(1514,723),(1514,743),
               (1441,744),(1437,946),(1383,946),(1380,801),(1212,801),(1213,946),(1175,946),
               (1174,903),(1163,883),(1163,920),(1140,921),(1139,882),(532,882),(531,921),(509,921),
               (509,884),(501,912),(501,944),(457,944),(458,801),(334,801),(334,946),(296,946),
               (293,801),(285,801),(286,946),(230,946),(229,743),(152,744)])
    desk*=1.-mask([(530,744),(1141,744),(1142,864),(530,865)])
    desk*=1.-mask([(500,801),(509,801),(509,872),(500,888)])
    desk*=1.-mask([(1162,801),(1175,801),(1174,882),(1162,864)])
    desk=np.maximum.reduce([desk,flowers,lamp])
    chair=mask([(710,637),(660,529,681,435,833,436),(1018,435,996,562,969,637),
                (974,740),(991,781),(988,804),(980,810),(1013,947),(985,947),(960,824),
                (976,947),(961,947),(942,908),(731,909),(726,947),(708,947),(715,864),
                (696,947),(675,947),(699,809),(686,804),(685,779),(697,741)])
    chair*=1.-mask([(739,817),(938,817),(947,890),(732,890)])
    chair*=1.-mask([(728,905),(944,905),(963,952),(720,952)])
    # The top of the desktop occludes the skirt, upper arms and backrest.
    chair*=1.-desk
    asset('loft',gradient(shell,.29))
    asset('desk',alpha(gradient(room,.25),desk))
    asset('windsor',alpha(gradient(room,.2),chair))
    skirt=mask([(700,739),(1012,739),(1036,766,1023,788),(1048,802,1039,857),
                (1061,921,1068,946),(666,947),(682,860,694,843),(688,820,700,788),
                (694,769,700,739)],feather=.42)
    skirt*=ramp(742.8,744,Y)*saturate((wide[:,:,2].astype('f')-wide[:,:,0]+34.)/16.)
    asset('skirt',alpha(gradient(wide,.14),skirt))
    make_curtains(wide)

def still():
    bg=get('loft')
    for name in ['gauze_west','gauze_east','ficus','windsor','desk','skirt']: over(bg,get(name))
    cel=open_cel('ink')
    bodysoft=ramp(577,605,np.arange(CW))*ramp(946,925,np.arange(CW))
    cel=alpha(cel,1.-bodysoft[None,:]*ramp(978,982,np.arange(CH))[:,None])
    sh=oval(X,Y,915,613,216,11)*.19+oval(X,Y,790,619,90,5)*.35+oval(X,Y,1113,616,79,6)*.36
    bg=tint(bg,sh,(86,45,39))
    save(WORK/'plate.png',bg)
    cam=np.float32([[1,0,-FRAME[0]],[0,1,-FRAME[1]]])*(3840/FRAME[2])
    render=cv2.warpAffine(bg,cam,(3840,2160),flags=cv2.INTER_LANCZOS4)
    T=(cam@np.vstack([mat(ORIGIN,0,UNIT),[0,0,1]]))
    fg=cv2.warpAffine(pm(cel),T,(3840,2160),flags=cv2.INTER_LANCZOS4)
    over(render,unpm(fg))
    save(REVIEW/'layout.png',cv2.resize(render,(1920,1080),interpolation=cv2.INTER_AREA))
if __name__=='__main__':
    build()
    still()
