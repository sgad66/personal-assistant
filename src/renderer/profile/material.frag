#version 300 es
precision highp float;
in vec3 P, N;
in vec2 coord;
flat in vec4 data;
in float fresh;
uniform float time, light, count, selected, bands, growth;
uniform bool picking, cut, hasGoal;
uniform vec3 colors[6];
out vec4 pixel;

float lobe(float distance, float width) {
  float x = distance / width;
  return exp(-x*x);
}
float line(float x, float width) {
  float d = abs(fract(x + .5) - .5);
  return 1. - smoothstep(width, width + fwidth(x), d);
}

// Long studio softboxes reflected in a black room. The narrow and broad lights
// share a horizon, producing deep silver, hot edges, and dim reflected fill.
vec3 studio(vec3 r, vec3 tint) {
  float a = dot(r,vec3(.27,.94,-.21)) + .18 * sin(3.*r.x+P.z);
  float b = dot(r,vec3(.86,-.45,.27)) + .09 * P.y;
  float c = r.z - .25 * r.y + .2 * sin(P.x*3.);
  vec3 fill = tint * (.047 + .32 * lobe(a+.16,.22) + .39*lobe(b+.62,.32));
  float key = 1.35 * lobe(a-.61,.13) + .95 * lobe(b-.74,.076)
            + .74 * lobe(c+.78,.15) + 1.3*lobe(c-.5,.045);
  float strips = .85*lobe(a+.38,.022) + .75*lobe(b+.82,.045) + .68*lobe(a-.78,.014);
  return fill + tint * (key + strips) + vec3(.42,.43,.46)*pow(key,.9)*smoothstep(.4,1.3,key);
}

vec3 artifact(vec3 normal, int material, float part, vec3 base) {
  vec3 n = faceforward(normal, vec3(0,0,-1), normal);
  float rim = pow(1. - abs(n.z), 3.);
  vec3 r = reflect(normalize(vec3(P.xy*.12,-1.)), n);
  vec3 spectrum = .55 + .45 * cos(6.28 * (r.z + .2*r.x + vec3(.12,.31,.61)));
  if (part == 5.) return vec3(.20,.22,.26) * (.6 + .25*sin(140.*coord.x));
  if (part == 1.) return base * (.8 + .26*r.y + .6 * pow(1.-abs(n.z),.6));
  if (part == 2. && material == 5) base = colors[5];
  if (part == 6.) base = mix(colors[3],vec3(.95),.3);
  if (part == 6. && length(P) < .17 && hasGoal && growth > count*.2) base = colors[5];
  vec3 col = studio(r, base);
  if ((material == 0 || material == 1 || material == 2) && part == 0.) {
    vec3 inner = studio(refract(vec3(0,0,-1),n,.66) * 1.3,base);
    float rib = line(coord.x * (material == 2 ? 80. : 48.),.032);
    col = .73*col + .39*inner + .3*base*rim + base*(.23+rib*.44)*pow(abs(sin(3.14*coord.y)),4.);
    col += (material == 1 ? .47 : .14) * spectrum * (.25 + rim + .7*abs(r.y));
    if (material == 2) col += base * line(coord.y*21.,.07) * .23;
  }
  if (material == 4 && part == 0.) col = col*.65 + base * (.22+.28*n.y);
  if (material == 5 || (part == 6. && length(P)<.17 && hasGoal)) col *= vec3(1.28,.94,.69);
  return col + rim * (base * .53 + .18);
}

vec3 rock(vec3 n, vec3 base, bool side) {
  vec2 uv = coord;
  float f = sin(12.*uv.x + 3.*sin(9.*uv.y)) + .52*sin(31.*uv.x+19.*uv.y) + .16*sin(117.*uv.y);
  float shine = pow(max(0.,dot(n,normalize(vec3(.52,.81,.32)))),5.);
  vec3 stone = vec3(.049,.052,.061);
  vec3 gold = colors[5]*vec3(1.38,.96,.6);
  if (side) {
    float z = uv.y * max(1.,bands);
    float band = line(z,.034);
    float seam = line(uv.x * 4. + uv.y*.13 + .052*f,.009);
    vec3 tint = mix(vec3(.33,.33,.37),base,.65);
    stone += tint * (band * .59 + .14*line(uv.y*88. + f*.34,.04)) * (.62+.38*cos(uv.x*24.));
    stone += (seam*.85 + line(z*.25,.016) * .69) * gold * (.55 + .3*sin(uv.x*12. - time));
    return stone + (cut ? gold * .75 * step(bands-1.,z) : vec3(0));
  }
  float h = dot(P, vec3(0.,1.,0.));
  float contour = line(uv.x * 0. + (length(dFdx(P)) + length(dFdy(P))) * 8. + h * 74. + f*.4,.04);
  float grain = fract(sin(dot(floor(uv*550.),vec2(12.9898,78.233))) * 43758.);
  float vein = abs(sin(uv.x*12. + 2.*sin(uv.y*5.) + f*.4 + n.x*.08));
  float molten = lobe(vein,.052) + .27*lobe(vein,.19);
  vec3 facet = vec3(.81,.84,.92) * (.7*shine + .14*max(0., n.y)) + vec3(.12*grain);
  stone += facet + (.12+shine*.35)*contour;
  float peak = data.y == 5. ? .78 : .16;
  return mix(stone,stone * base * 1.6,peak) + gold * molten * (.82+.27*sin(12.*uv.y - time*2.))
    + gold*shine*peak*1.7;
}
void main() {
  float id = data.x;
  if (picking) {
    int k = max(0,int(id)+1);
    pixel = vec4(float(k&255),float((k>>8)&255),float((k>>16)&255),255.)/255.;
    return;
  }
  int material = clamp(int(data.y),0,5);
  vec3 base = colors[material];
  float part = data.z;
  vec3 n = normalize(N);
  vec3 col = part == 3. || part == 4. ? rock(n,base,part==4.) : artifact(n,material,part,base);
  col += fresh * (.08+.13*data.w) * base;
  if (selected >= 0. && id != selected) col *= .46;
  if (selected >= 0. && id == selected) col += .28 * base;
  pixel = vec4(col * light,1.);
}
