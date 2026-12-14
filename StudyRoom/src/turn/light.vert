#version 330
in vec3 P;
void main(){
    vec2 q=(P.xz+vec2(.78,-.27)*P.y-vec2(895.,-300.))/600.;
    gl_Position=vec4(q*2.-1.,-P.y/450.,1.);
}
