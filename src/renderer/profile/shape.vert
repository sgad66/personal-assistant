#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 record;
layout(location=3) in vec2 uv;
uniform mat3 rotation;
uniform vec2 scale;
uniform float time, growth, count, folds, selected, burst;
uniform vec2 pointer;
out vec3 P, N;
out vec2 coord;
flat out vec4 data;
out float fresh;

void main() {
  vec3 p = position;
  float index = record.x;
  float part = record.z;
  float duration = min(1.0, (growth+0.001) / max(count,1.0));
  float delay = clamp(.11 * count, 1., 95.);
  float age = (growth - index) / delay;
  float born = smoothstep(0., 1., age);
  fresh = sin(born * 3.14159);
  if (part == 3. || part == 4.) {
    float stack = smoothstep(0., 1., duration);
    float active = index < 0. ? stack : born;
    if (part == 3.) p.y *= active * folds;
    else p.y = p.y > 0. ? p.y * stack * folds : p.y * stack;
    p.x += .013 * sin(67. * duration) * (1. - stack);
  } else {
    float seedGrowth = smoothstep(0., .32, duration);
    float motion = sin(p.y * 4. + 1.3 * time) * cos(3.2 * p.x - .58 * time);
    p.z += p.x * (folds - 1.) * .43;
    p += normal * (.009 * motion + burst * .022 * sin(12.*p.x + 6.*p.z + 3.*time));
    p *= 1. + .017 * sin(time * 1.2 + p.x * 2.) + burst * .055;
    if (index >= 0.) {
      float emerge = smoothstep(0., .67, age - .33 * uv.x);
      p *= emerge;
      p += normal * (.012 * record.w * fresh);
      if (selected == index) p *= 1.18;
    } else if (part == 6.) {
      p *= length(position) < .17 ? 2.1 - seedGrowth : seedGrowth;
    }
  }
  P = rotation * p;
  N = rotation * normal;
  float dist = length(P.xy - pointer);
  float ripple = exp(-dist*dist*16.) * sin(26.*dist - 3.5*time);
  if (part < 3. || part == 6.) {
    P += .024 * ripple * N;
    N.xy += .16 * ripple;
  }
  coord = uv;
  data = record;
  gl_Position = vec4(P.xy * scale, -P.z * .4, 1.);
}
