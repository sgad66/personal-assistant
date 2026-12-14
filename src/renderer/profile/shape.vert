#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 record;
layout(location=3) in vec2 uv;
uniform mat3 rotation;
uniform vec2 scale;
uniform float time, growth, count, folds, selected, burst, reveal;
uniform vec2 pointer;
out vec3 P, N;
out vec2 coord;
flat out vec4 data;
out float fresh;
out float altitude;

void main() {
  vec3 p = position;
  float index = record.x;
  float part = record.z;
  float duration = count == 0. ? 1. : min(1., growth / count);
  float age = growth - index;
  float born = smoothstep(0., 1., age);
  fresh = index < 0. ? 0. : sin(born * 3.14159);
  altitude = p.y;
  if (part == 3. || part == 4.) {
    float stack = smoothstep(0., 1., duration);
    float raised = index < 0. ? stack : born;
    if (part == 3.) {
      altitude *= raised;
      p.y = altitude * folds;
    }
    else {
      float thickness = p.y > 0. ? p.y * folds : p.y;
      p.y = thickness * min(stack, raised + .03);
    }
    p.x += .013 * sin(67. * duration) * (1. - stack);
  } else {
    float seedGrowth = smoothstep(0., .32, duration);
    float motion = sin(p.y * 4. + 1.3 * time) * cos(3.2 * p.x - .58 * time);
    p.z += p.x * (folds - 1.) * .43;
    p.z += .022 * motion + burst * .045 * sin(12.*p.x + 6.*p.z + 3.*time);
    p *= 1. + .017 * sin(time * 1.2 + p.x * 2.) + burst * .055;
    if (index >= 0.) {
      float emerge = smoothstep(0., .67, age - .33 * uv.x);
      p *= emerge;
      if (part == 0.) p += normal * (.006 * record.w * fresh);
      if (selected == index) p *= 1. + .09 * reveal;
    } else if (part == 6.) {
      p *= length(position) < .17 ? 2.1 - seedGrowth : seedGrowth;
    }
  }
  P = rotation * p;
  N = rotation * normal;
  if (selected >= 0. && part != 3. && part != 4.) {
    if (index == selected) {
      P.z += reveal * 1.18;
      P += N * (part == 1. ? .005 : .012) * reveal;
    } else P *= 1. - .13 * reveal;
  }
  float dist = length(P.xy - pointer);
  float ripple = exp(-dist*dist*16.) * sin(26.*dist - 3.5*time);
  if (part < 3. || part == 6.) {
    P.z += .045 * ripple;
    P.xy += .018 * ripple * (P.xy - pointer);
    N.xy += .16 * ripple;
  }
  coord = uv;
  data = record;
  gl_Position = vec4(P.xy * scale, -P.z * .4, 1.);
}
