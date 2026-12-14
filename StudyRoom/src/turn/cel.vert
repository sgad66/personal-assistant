#version 330
in vec3 P;
in vec3 N;
in vec3 T;
in vec4 C;
uniform vec4 view;
out vec3 pos;
out vec3 norm;
out vec3 tex;
out vec4 paint;
out float depth;
void main(){
    vec2 q=vec2(P.x,607.+.185*P.z-.98273852*P.y);
    depth=.185*P.y+.98273852*P.z;
    gl_Position=vec4(((q-view.xy)/view.zw)*2.-1.,-depth/600.,1.);
    pos=P;norm=N;tex=T;paint=C;
}
