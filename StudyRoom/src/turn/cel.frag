#version 330
in vec3 pos;
in vec3 norm;
in vec3 tex;
in vec4 paint;
in float depth;
uniform int material;
uniform vec3 yoke;
uniform sampler2D lightmap;
uniform sampler2D frontPage;
uniform sampler2D backPage;
uniform sampler2D yarn;
layout(location=0) out vec4 layer;
layout(location=1) out vec4 guide;

const vec3 eye=vec3(0.,.185,.98273852);
const vec3 sun=vec3(-.601,.771,.208);
const float pi=3.1415926536;
float sat(float t){return clamp(t,0.,1.);}
float sq(float x){return x*x;}
float bell(float x){return exp(-x*x);}
float soft(float a,float b,float x){float t=sat((x-a)/(b-a));return t*t*(3.-2.*t);}
float shade(vec3 p,vec3 n) {
    p+=n*1.14;
    vec2 at=(p.xz+vec2(.78,-.27)*p.y-vec2(895.,-300.))/600.;
    float z=(.5-texture(lightmap,at).r)*900.-p.y;
    float width=clamp(z*.142+.97,1.13,13.5);
    float s=0.;
    vec2 v=vec2(.72,.69);
    for(int j=0;j<20;j++){
        v=mat2(-.737369,.67549,-.67549,-.737369)*v;
        float r=sqrt((float(j)+.5)/20.);
        float d=(.5-texture(lightmap,at+width*r*v/600.).r)*900.-p.y;
        s+=soft(.57,2.8+width*.23,d);
    }
    return s*.05;
}

vec3 knit(vec3 n,float l,float occ){
    float a=atan(tex.y,tex.x);
    float q=tex.z;
    float cap=smoothstep(118.,123.,q);
    float value=dot(n,normalize(vec3(-.69,.64,.42)));
    float warm=.28+.16*value+.10*soft(-.68,.72,l)+.37*soft(-.25,.16,value);
    warm+=.096*dot(n,eye)+.15*paint.z-.20*paint.x-.20*occ;
    float rib=cos(26.*a+.16*tex.y);
    float edge=soft(.38,.015,abs(dot(n,eye)));
    float rim=edge*soft(.12,.91,l);
    float lightEdge=soft(.64,.95,value);
    float seam=paint.w;
    float ss=soft(3.,-5.,seam);
    vec2 xy=vec2(40.*a,q);
    float grain=texture(yarn,xy/vec2(251.3274,173.)).r-.5;
    float thread=.5+.5*cos(a*60.+.052*q+.45*sin(4.*a+q*.03)+grain*.44);
    float ribbing=.33*soft(.33,-.09,rib)+.67*(.5-.5*rib);
    float warp=mix(thread*.7+.2,ribbing,cap);
    warm+=grain*.68-(warp-.5)*(.094+.10*cap);
    warm-=.06*bell((seam+3.)/4.2)*(.4+.6*sin(a*66.));
    vec3 rgb=mix(vec3(161.,110.,84.),vec3(223.,170.,140.),soft(-.15,.39,warm));
    rgb=mix(rgb,vec3(246.,201.,168.),soft(.26,.79,warm));
    rgb+=vec3(5.,7.,6.)*lightEdge;
    rgb+=vec3(40.,43.,39.)*(grain*1.28+.03);
    rgb-=vec3(17.,18.,18.)*paint.x;
    rgb=mix(rgb,vec3(132.,84.,64.),.47*paint.y);
    rgb=mix(rgb,vec3(112.,61.,47.),.65*soft(149.,152.,q));
    rgb=mix(rgb,vec3(255.,244.,215.),.64*rim);
    return rgb;
}
vec3 flesh(vec3 n,float l,float occ) {
    float light=dot(n,normalize(vec3(-.36,.91,.46)));
    float value=.48+.24*light+.195*soft(-.42,-.19,light)-.14*occ;
    float q=tex.z;
    float id=paint.x;
    float crease=0.,glaze=0.,rosy=0.,nail=0.,border=0.;
    if(id>.94 && q<4.){
        float underside=sat(-tex.y);
        float j=bell((q-.985)/.043)+bell((q-1.97)/.05);
        crease=j*(.28+.69*underside)*(.56+.44*soft(.2,.84,abs(tex.x)));
        crease+=.28*(bell((q-1.09)/.04)+bell((q-2.1)/.05))*sat(tex.y);
        rosy=.17*paint.z+.27*soft(2.3,3.,q);
        float ellipse=sq((tex.x+.02)/.669)+sq((q-2.908)/.426);
        nail=soft(1.13,.82,ellipse)*soft(.22,.48,tex.y);
        border=bell((ellipse-.94)/.15)*soft(.44,.78,tex.y)*soft(3.3,2.71,q);
        glaze=nail*bell((tex.x+.27)/.15)*bell((q-2.89)/.29);
    }
    if(id<.1)value-=.35*soft(6.,-9.,q);
    vec3 rgb=mix(vec3(166.,79.,53.),vec3(235.,145.,107.),soft(.01,.38,value));
    rgb=mix(rgb,vec3(255.,197.,162.),soft(.28,.69,value));
    rgb+=vec3(4.,12.,17.)*soft(.67,1.,value);
    rgb-=rosy*vec3(0.,25.,8.)+occ*vec3(27.,41.,41.);
    rgb=mix(rgb,vec3(255.,178.,148.)+vec3(0.,18.,22.)*value,nail*.66);
    rgb=mix(rgb,vec3(151.,69.,47.),sat(crease*.67+border*.65));
    rgb=mix(rgb,vec3(255.,246.,213.),.87*glaze+.71*soft(.38,.08,abs(dot(eye,n)))*soft(.23,.9,l));
    return rgb;
}
vec3 page(vec3 n,float l,float occ){
    vec2 uv=tex.xy;
    float ink;
    if(dot(eye,normalize(norm))>0.){
        ink=texture(frontPage,vec2(uv.x,1.-uv.y)).r;
    }else{
        ink=texture(backPage,vec2(1.-uv.x,1.-uv.y)).r;
    }
    float weight=clamp((.985-ink)*1.35,0.,.8);
    float w=dot(n,sun);
    vec3 color=mix(vec3(225.,192.,161.),vec3(255.,239.,222.),smoothstep(-.76,.87,w));
    color-=vec3(91.,124.,139.)*weight;
    color-=vec3(32.,42.,47.)*exp(-uv.x*15.);
    color-=vec3(33.,44.,52.)*occ;
    color+=vec3(14.)*soft(.972,.999,uv.x);
    return color;
}
void main(){
    vec3 n=normalize(norm);
    if(material==1 && pos.z<0. && 607.+.185*pos.z-.98273852*pos.y>607.)discard;
    if(material==3 && dot(eye,n)<0.)n=-n;
    float l=dot(n,sun);
    float occ=shade(pos,n);
    vec3 rgb=vec3(0.);
    float a=1.;
    if(material==1) {
        rgb=knit(n,l,occ);
        float x=pos.x-yoke.x;
        float y=607.+.185*pos.z-.98273852*pos.y-yoke.y;
        // Yoke joins inside the hand-painted bodice and runs under the front hair.
        float blend=soft(-5.,21.,x+(.5-.32*yoke.z)*y-8.);
        a=max(soft(24.,64.,y),blend)*soft(-18.,4.,y+.16*x);
        if(tex.z> -70.)a=1.;
    }
    if(material==2)rgb=flesh(n,l,occ);
    if(material==3)rgb=page(n,l,occ);
    if(material==4) {
        rgb=vec3(79.,36.,30.);
        a=.235*occ*soft(1268.,1244.,pos.x);
        if(pos.y<.5)a*=soft(0.,48.,pos.z);
    }
    layer=vec4(clamp(rgb/255.,vec3(0.),vec3(1.))*a,a);
    guide=vec4(depth,float(material),dot(n,eye),l);
}
