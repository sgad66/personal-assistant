#version 330
uniform sampler2D colors;
uniform sampler2D guide;
uniform float pixels;
in vec2 uv;
out vec4 result;
void main(){
    ivec2 p=ivec2(gl_FragCoord.xy);
    vec4 c=texelFetch(colors,p,0);
    vec4 q=texelFetch(guide,p,0);
    float width=(q.y==1.? .86 : (q.y==2.?.655:.52));
    vec3 ink=(q.y==1.? vec3(.53,.328,.233):(q.y==2.?vec3(.409,.212,.166):vec3(.596,.353,.258)));
    float d=0.; float r=0.;float a=0.;
    if(q.y>0. && q.y<3.9) {
        for(int i=0;i<12;i++){
            float x=float(i)*.5235987756;
            vec4 v=texelFetch(guide,p+ivec2(round(pixels*width*vec2(cos(x),sin(x)))),0);
            bool gap=(v.y==0.||v.y>3.9);
            bool id=(v.y!=q.y);
            float z=q.x-v.x;
            d+=gap||id ? 1. : smoothstep(q.y==1.? 9.3 : 3.9,q.y==1.?15.2:6.2,z);
            if(!gap){
                float occ=v.x-q.x;
                r+=smoothstep(1.9,4.4,occ)*(1.-smoothstep(8.,23.,occ));
            }
        }
        float fierce=q.y==1.?.84:(q.y==2.?.987:.68);
        float line=clamp(d*.38,0.,1.)*fierce;
        float lit=smoothstep(.29,.98,q.w);
        if(q.y==1.)line*=1.-.64*lit;
        if(q.y==2.)ink=mix(ink,vec3(.72,.362,.254),lit*.55);
        c.rgb=mix(c.rgb,ink*c.a,line*c.a);
        c.rgb*=1.-min(.27,.052*r);
    }
    result=c;
}
