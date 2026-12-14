#version 300 es
precision highp float;
in vec3 P, N;
in vec2 coord;
flat in vec4 data;
in float fresh;
in float altitude;
uniform float time, light, count, selected, bands, growth, reveal, cut, arranged, goalLight;
uniform bool picking;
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
  vec3 fill = tint * (.035 + .31 * lobe(a+.21,.26) + .25*lobe(b+.65,.32));
  float key = 1.25 * lobe(a-.67,.112) + .94 * lobe(b-.74,.046)
            + .57 * lobe(c+.78,.24) + .58*lobe(c-.43,.058);
  float strips = .95*lobe(a+.38,.012) + .68*lobe(b+.82,.018) + .82*lobe(a-.78,.008);
  float wall = .17 * pow(max(r.y,0.),4.) + .39*lobe(c+.68,.12);
  float shadow = mix(.36,1.,smoothstep(-.8,.66,P.z + .43*r.y));
  return (fill + tint * (key + wall + strips) + vec3(.28,.29,.32)*key*key) * shadow;
}

vec3 artifact(vec3 normal, int material, float part, vec3 base) {
  vec3 n = faceforward(normal, vec3(0,0,-1), normal);
  float rim = pow(1. - abs(n.z), 3.);
  vec3 r = reflect(normalize(vec3(P.xy*.12,-1.)), n);
  vec3 spectrum = .55 + .45 * cos(6.28 * (r.z + .2*r.x + vec3(.12,.31,.61)));
  if (part == 5.) return vec3(.20,.22,.26) * (.6 + .25*sin(140.*coord.x));
  if (part == 1.) return mix(base,vec3(1.),.35) * (.66 + .32*r.y + .45 * pow(1.-abs(n.z),.6));
  if (part == 2. && material == 5) base = colors[5];
  if (part >= 6.) base = vec3(.88,.9,.97);
  if (part == 7. || part == 2.) {
    vec3 metal = part == 2. ? mix(colors[5], base,.38) : colors[5];
    float key = lobe(length((n.xy - vec2(-.18,.55))*vec2(1.,1.55)), .42);
    vec3 gold = metal*(.17 + .36*n.y*n.y + .32*rim + lobe(r.x+.85,.1)*.32)
      + (vec3(.69) + .59*metal)*key + studio(r,metal)*(.16 + rim);
    if (part == 2.) return gold;
    return mix(studio(r, base) + rim * (base * .42 + .14), gold, smoothstep(0.,1.,goalLight));
  }
  vec3 col = studio(r, base);
  if ((material == 0 || material == 1 || material == 2) && part == 0.) {
    vec3 inner = studio(refract(vec3(0,0,-1),n,.66) * 1.3,base);
    float rib = line(coord.x * (material == 2 ? 130. : 94.) + sin(12.*coord.y),.019);
    vec3 ice = material == 0 ? base*vec3(.34,.99,.88) : base;
    col = .67*col + .18*inner + .23*base*rim + ice*(.09+rib*.26)*pow(abs(sin(3.14*coord.y)),4.);
    col += (material == 1 ? .33 : .11) * spectrum * (rim + .4*abs(r.y));
    col += vec3(1.) * (lobe(r.z-.55,.04) + rim * .24) * .52;
    col *= material == 0 ? vec3(.63,1.,.97) : vec3(1.);
    if (material == 2) col += base * line(coord.y*22.,.03) * .095;
  }
  if (material == 4 && part == 0.) col = col*.7 + base * (.17+.16*n.y);
  if (material == 5) col *= vec3(1.28,.94,.69);
  return col + rim * (base * .42 + .14);
}

vec3 rock(vec3 n, vec3 base, bool side) {
  vec2 uv = coord;
  if (count == 0. || data.x >= growth || growth == 0.) {
    float grid = side ? line(uv.y*4.,.012) : max(line(uv.x*24.,.01),line(uv.y*24.,.01));
    float edge = 1. - smoothstep(0., .005, min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y)));
    return vec3(.62,.72,.85) * (.064 + .14 * grid + .69 * edge);
  }
  float f = sin(12.*uv.x + 3.*sin(9.*uv.y)) + .52*sin(31.*uv.x+19.*uv.y) + .16*sin(117.*uv.y);
  float shine = pow(max(0.,dot(-n,normalize(vec3(-.55,.73,.26)))),6.);
  vec3 stone = vec3(.028,.031,.038);
  vec3 gold = colors[5]*vec3(1.38,.96,.6);
  if (side) {
    float z = uv.y * max(1.,bands);
    float band = line(z,.018);
    float seam = line(uv.x * 4. + uv.y*.13 + .052*f,.004);
    vec3 tint = mix(vec3(.33,.33,.37),base,.65);
    stone += tint * (band * .5 + .14*line(uv.y*88. + f*.34,.04)) * (.53+.37*cos(uv.x*24.+f*1.2));
    stone += (seam*.93 + line(z*.25,.012) * .6) * gold * (.45 + .3*sin(uv.x*12. - time));
    return stone + gold * .75 * cut * step(bands-1.,z);
  }
  float contour = line(altitude*87.,.027);
  float grain = fract(sin(dot(floor(uv*550.),vec2(12.9898,78.233))) * 43758.);
  float vein = abs(sin(uv.x*11. + 2.*sin(uv.y*5.) + f*.49 + altitude*2.));
  float molten = lobe(vein,.044) + .24*lobe(vein,.135);
  vec3 facet = vec3(.86,.89,.96) * (.68*shine + .09*max(0., -n.y)) + vec3(.06*grain);
  stone += facet + (.115+shine*.28)*contour;
  float peak = smoothstep(.19,.48,altitude);
  float flare = (data.y == 5. ? .3 : .05) + peak*.85;
  return mix(stone,stone * base * 1.4,flare) + gold * molten * (.99+.27*sin(12.*uv.y - time*2.))
    + gold*(shine+.15+n.x*n.x)*flare*1.25;
}
void main() {
  float id = data.x;
  if (picking) {
    int k = (data.z == 3. || data.z == 4.) && id >= growth ? 0 : max(0,int(id)+1);
    pixel = vec4(float(k&255),float((k>>8)&255),float((k>>16)&255),255.)/255.;
    return;
  }
  int material = clamp(int(data.y),0,5);
  vec3 base = colors[material];
  float part = data.z;
  vec3 n = normalize(N);
  vec3 col = part == 3. || part == 4. ? rock(n,base,part==4.) : artifact(n,material,part,base);
  col += fresh * (.08+.13*data.w) * base;
  if (id >= 0. && id != selected) col *= 1. - .69 * arranged * (1. - smoothstep(0., .7, growth - id));
  if (selected >= 0. && id != selected) col *= 1. - .6 * reveal;
  if (selected >= 0. && id == selected) col += .27 * base * reveal;
  col *= light;
  pixel = vec4(mix(col, .76 + .24*(1. - exp(-max(col-.76,0.)*3.7)),step(.76,col)),1.);
}
