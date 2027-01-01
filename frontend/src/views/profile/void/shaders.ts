const noise = `
float random(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float grain(vec2 p) {
  vec2 cell = floor(p), at = fract(p), ease = at * at * (3.0 - 2.0 * at);
  float top = mix(random(cell), random(cell + vec2(1.0, 0.0)), ease.x);
  float bottom = mix(random(cell + vec2(0.0, 1.0)), random(cell + 1.0), ease.x);
  return mix(top, bottom, ease.y);
}
float cloud(vec2 p) {
  float sum = 0.0, weight = 0.5;
  for (int i = 0; i < 4; i++) { sum += weight * grain(p); p *= 2.02; weight *= 0.5; }
  return sum;
}
float distanceRun(float age, float ease) { return 1.0 - pow(1.0 - clamp(age, 0.0, 1.0), max(ease, 1.0)); }
float waveCrest(float r, float angle, vec4 shape, float core) {
  float out_ = r - core;
  if (out_ <= 0.0) return 0.0;
  return sin(6.2831853 * (out_ / shape.x - shape.y) + shape.z * angle) * smoothstep(0.0, 0.08, out_) * exp(-out_ / shape.w);
}
vec3 display(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }`;

export const fullVertex = `#version 300 es
in vec2 aCorner;
out vec2 vUv;
void main() { vUv = aCorner * 0.5 + 0.5; gl_Position = vec4(aCorner, 0.0, 1.0); }`;

export const sceneFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 color;
uniform sampler2D uPlate;
uniform vec4 uLayer[24];
uniform vec3 uCoreTint;
uniform vec4 uCore;
uniform vec4 uCoreGlow;
uniform vec3 uCoreLook;
uniform vec4 uImpact[8];
uniform vec4 uPulse[6];
uniform vec4 uRing;
uniform vec4 uRingLook;
uniform vec3 uRingMotion;
uniform vec4 uWave;
uniform vec2 uWavePower;
uniform vec4 uWake[24];
uniform vec4 uWakeForm[24];
uniform int uWakes;
${noise}
const float UNIT = 0.32;
const float EDGE = 1.5625;
const vec3 CHANNEL[4] = vec3[4](vec3(0, 0, 1), vec3(0, 1, 0), vec3(1, 0, 0), vec3(1, 0, 0));

vec2 rolling(vec2 p, float time) {
  const float step_ = 0.015;
  p.y += time * 0.02;
  float here = cloud(p);
  return vec2(cloud(p + vec2(0.0, step_)) - here, here - cloud(p + vec2(step_, 0.0))) / step_;
}
vec2 inside(vec2 p) {
  float r = length(p), knee = EDGE * 0.8, room = EDGE * 0.18;
  return r <= knee ? p : p / r * (knee + room * (1.0 - exp((knee - r) / room)));
}
float art(vec3 channel, vec2 p, float level, float black) {
  float value = dot(textureLod(uPlate, 0.5 + inside(p) * UNIT, level).rgb, channel);
  return max(value - black, 0.0) / (1.0 - black);
}
void disturb(vec2 p, inout vec2 push, inout float glow, inout float lift, inout float flare, inout float bulge) {
  float r = length(p), angle = atan(p.y, p.x);
  vec2 outward = p / max(r, 1e-4);
  for (int i = 0; i < 8; i++) {
    vec4 hit = uImpact[i];
    float age = hit.z / 0.8;
    if (hit.w <= 0.0 || age >= 1.0) continue;
    float fade = (1.0 - age) * (1.0 - age);
    vec2 away = p - vec2(cos(hit.x), sin(hit.x)) * hit.y;
    float far = length(away);
    vec2 heading = away / max(far, 1e-4);
    float warp = (cloud(heading * 1.7 + float(i) * 13.1 + hit.z * 0.8) - 0.5) * 0.24 * age;
    float width = 0.035 * (1.0 + hit.z * 3.0), off = (far + warp - 0.44 * distanceRun(age, 2.5)) / width;
    float ring = exp(-off * off) * 0.035 / width;
    push += heading * ring * fade * 0.035;
    flare += (exp(-far * far / 0.0081) + ring * 0.3) * fade;
    float turn = atan(sin(angle - hit.x), cos(angle - hit.x));
    bulge += exp(-turn * turn * 4.0) * fade;
  }
  for (int i = 0; i < 6; i++) {
    vec4 pulse = uPulse[i];
    float age = pulse.x / uRing.x;
    if (pulse.y <= 0.0 || pulse.x < 0.0 || age >= 1.0) continue;
    float fade = pow(1.0 - age, uRingLook.x) * (uRing.y > 0.0 ? smoothstep(0.0, uRing.y, pulse.x) : 1.0);
    float run = distanceRun(age, uRingMotion.x), turn = uRingMotion.z * run;
    vec2 spun = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * outward;
    float ripple = (cloud(spun * 1.1456 + pulse.z * 7.7 + pulse.x * 0.9) - 0.5) * 2.0 * uRingMotion.y;
    float off = (r - uCore.x - uRing.z * uRing.x * run - ripple) / (uRing.w * pulse.w * (1.0 + pulse.x * uRingLook.y));
    float ring = exp(-off * off) * fade;
    push += outward * ring * uCoreLook.z;
    glow += ring * uRingLook.z * pulse.y;
    lift += ring * uRingLook.w * pulse.y;
  }
  if (uWavePower.x > 0.0 || uWavePower.y > 0.0) {
    float crest = waveCrest(r, angle, uWave, uCore.x) * (1.0 - smoothstep(EDGE * 0.7, EDGE * 0.98, r));
    push += outward * crest * uWavePower.x;
    lift += pow(max(crest, 0.0), 2.0) * uWavePower.y;
  }
}
float stir(vec2 p, inout vec2 push) {
  float light = 0.0;
  for (int i = 0; i < uWakes; i++) {
    vec2 speed = uWake[i].zw, ahead = speed / max(length(speed), 1e-4), from = p - uWake[i].xy;
    vec4 form = uWakeForm[i];
    float along = dot(from, ahead), across = dot(from, vec2(-ahead.y, ahead.x));
    float back = form.w >= 2.0 ? exp(min(along, 0.0) / 0.3) : max(0.0, 1.0 + along / form.y);
    float front = mod(form.w, 2.0) >= 1.0 ? exp(-along * along / 0.0025) : max(0.0, 1.0 - along / form.y);
    float spread = 0.05 * form.z * (1.0 + max(-along, 0.0) * 3.0);
    float shape = (along < 0.0 ? back : front) * exp(-across * across / (spread * spread)) * form.x * 0.05 / spread;
    push += ahead * shape * 0.06;
    light += shape;
  }
  return light;
}
vec3 layers(vec2 p) {
  vec3 light = vec3(0.0);
  float r = length(p), angle = atan(p.y, p.x);
  vec2 around = vec2(-p.y, p.x) / max(r, 1e-4), inward = -p / max(r, 1e-4);
  vec2 stream = vec2(0.0);
  float density = 0.5;
  for (int i = 0; i < 4; i++) {
    vec4 a = uLayer[i * 6], b = uLayer[i * 6 + 1], c = uLayer[i * 6 + 2], d = uLayer[i * 6 + 3], e = uLayer[i * 6 + 4], f = uLayer[i * 6 + 5];
    if (i < 3) {
      vec2 q = (0.5 + p * UNIT) * f.z + f.w;
      stream = rolling(q, d.w) * 0.9 + rolling(q * 0.46 + 4.7, d.w * 1.7) * 0.6;
      density = cloud(q * 1.5 + stream * 0.5 + vec2(0.0, d.w * 0.05));
    }
    if (a.w <= 0.001) continue;
    float own = r / max(d.y, 0.01), turned = angle + d.z;
    vec2 rest = vec2(cos(turned), sin(turned)) * own;
    vec2 drift = (stream + around * f.x + inward * f.y) * e.w / UNIT;
    float first = fract(d.w * 0.14), second = fract(d.w * 0.14 + 0.5), cross_ = abs(1.0 - 2.0 * first);
    vec2 one = rest + drift * (first - 0.5), two = rest + drift * (second - 0.5), middle = mix(one, two, cross_);
    float value = pow(mix(art(CHANNEL[i], one, 0.0, c.x), art(CHANNEL[i], two, 0.0, c.x), cross_), c.y);
    float bloom = 0.0, total = 0.0, weight = 1.0;
    for (int k = 1; k <= 5; k++) { bloom += art(CHANNEL[i], middle, float(k), c.x) * weight; total += weight; weight *= c.w; }
    float keep = a.w * (1.0 + (density - 0.5) * 0.35) * (1.0 - smoothstep(EDGE * 0.8, EDGE * 0.98, own)) * smoothstep(e.x, e.x + 0.22, own);
    float sharp = value * keep * (1.0 - smoothstep(e.y - 0.35, e.y, own)) * b.w;
    float soft = c.z * bloom / total * keep * (1.0 - smoothstep(e.z - 0.35, e.z, own)) * b.w;
    float hot = clamp(sharp + soft - 0.65, 0.0, 1.0) * d.x;
    light += mix(a.rgb, vec3(1.0), hot) * sharp + mix(b.rgb, vec3(1.0), hot) * soft;
  }
  return light;
}
void main() {
  vec2 p = (vec2(vUv.x, 1.0 - vUv.y) - 0.5) / UNIT;
  float r = length(p), near = 1.0 - smoothstep(EDGE * 0.7, EDGE * 0.98, r);
  vec2 push = vec2(0.0);
  float ring = 0.0, lift = 0.0, flare = 0.0, bulge = 0.0;
  disturb(p, push, ring, lift, flare, bulge);
  float trail = stir(p, push);
  vec3 light = layers(p - push) * (1.0 + lift);
  float time = uCore.w, c = cos(time * 0.35), s = sin(time * 0.35);
  vec2 bumps = mat2(c, -s, s, c) * p * uCoreLook.y;
  float rough = cloud(bumps + vec2(time * 0.4, -time * 0.25)) * 0.65 + cloud(bumps * 2.3 - vec2(time * 0.3, time * 0.5) + 17.0) * 0.35;
  float edge = uCore.x * (1.0 + uCore.z * (rough - 0.5) * 2.0 + bulge * 0.04);
  float off = abs(r - edge - uCoreGlow.y) / uCoreGlow.z, halo = 0.0, total = 0.0, weight = 1.0;
  for (int k = 0; k < 4; k++) { float x = off / exp2(float(k)); halo += exp(-x * x * 0.6931) * weight; total += weight; weight *= uCoreGlow.w; }
  float glow = (uCoreGlow.x * halo / total + flare * 1.4 + trail * 0.3) * near + ring;
  light += mix(uCoreTint, vec3(1.0), clamp(glow - 0.65, 0.0, 1.0) * uCoreLook.x) * glow;
  float hole = 1.0 - smoothstep(edge - uCore.y, edge, r);
  vec2 border = min(vUv, 1.0 - vUv);
  float frame = smoothstep(0.0, 0.02, min(border.x, border.y));
  vec3 shown = clamp(display(max(light, 0.0) * (1.0 - hole) * frame), 0.0, 1.0);
  float alpha = max(max(shown.r, shown.g), max(shown.b, hole * frame));
  color = vec4(shown, alpha);
}`;

export const rockVertex = `#version 300 es
in vec2 aCorner;
in vec4 aRock;
in vec3 aMore;
out vec2 vAt;
out vec2 vInward;
flat out vec4 vRock;
flat out float vSpin;
void main() {
  float margin = aMore.z >= 0.0 ? 1.5 : 1.3, r = length(aRock.xy);
  vec2 at = (aRock.xy + aCorner * aRock.z * margin) * 0.64;
  gl_Position = vec4(at.x, -at.y, 0.0, 1.0);
  vAt = aCorner * margin;
  vInward = -aRock.xy / max(r, 1e-4);
  vRock = vec4(aMore, r);
  vSpin = aRock.w;
}`;

export const rockFragment = `#version 300 es
precision highp float;
in vec2 vAt;
in vec2 vInward;
flat in vec4 vRock;
flat in float vSpin;
out vec4 color;
uniform vec3 uRim;
uniform float uCoreRadius;
uniform mediump sampler2DArray uShapes;
${noise}
void main() {
  float c = cos(vSpin), s = sin(vSpin), edge, depth, trust = 1.0;
  mat2 turn = mat2(c, s, -s, c);
  vec2 at = turn * vAt, outward;
  if (vRock.z >= 0.0) {
    vec2 cell = at / 3.0 + 0.5;
    float solid = texture(uShapes, vec3(cell, vRock.z)).a, wide = textureLod(uShapes, vec3(cell, vRock.z), 3.0).a;
    vec2 slope = vec2(textureLod(uShapes, vec3(cell + vec2(0.03, 0.0), vRock.z), 3.0).a - textureLod(uShapes, vec3(cell - vec2(0.03, 0.0), vRock.z), 3.0).a,
      textureLod(uShapes, vec3(cell + vec2(0.0, 0.03), vRock.z), 3.0).a - textureLod(uShapes, vec3(cell - vec2(0.0, 0.03), vRock.z), 3.0).a);
    edge = 0.5 - solid;
    depth = clamp(wide * 2.0 - 1.0, 0.0, 1.0);
    outward = -slope * turn;
    trust = smoothstep(0.05, 0.3, length(slope));
    outward /= max(length(outward), 1e-5);
  } else {
    float angle = atan(at.y, at.x), seed = vRock.x;
    float bend = 0.5 * sin(2.0 * angle + seed * 6.283) + 0.3 * sin(3.0 * angle + seed * 17.13) + 0.2 * sin(5.0 * angle + seed * 29.71);
    float radius = 0.8 * (1.0 + 0.3158 * bend), far = length(at);
    edge = far - radius;
    depth = clamp(1.0 - far / radius, 0.0, 1.0);
    outward = vAt / max(length(vAt), 1e-4);
  }
  float soft = max(fwidth(edge), 1e-4), alpha = (1.0 - smoothstep(-soft, soft, edge)) * vRock.y;
  if (alpha <= 0.001) discard;
  float facing = pow(dot(outward, vInward) * 0.5 + 0.5, 4.8), close = clamp(uCoreRadius / max(vRock.w, 1e-4), 0.0, 1.0);
  vec3 lit = vec3(0.0023, 0.0015, 0.0049) + uRim * (1.0 - smoothstep(0.0, 0.35, depth)) * trust * facing * mix(1.0, 3.0, close * close);
  color = vec4(display(clamp(lit, 0.0, 1.0)) * alpha, alpha);
}`;

export const lensFragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 color;
uniform sampler2D uScene;
uniform vec4 uSplit;
uniform vec2 uSplitMore;
uniform vec4 uWave;
uniform float uCoreRadius;
uniform vec4 uFlare;
uniform vec4 uSource;
uniform vec2 uParts;
uniform vec2 uVeil;
${noise}
const vec3 CAST[5] = vec3[5](vec3(1.0, 0.6, 0.3), vec3(0.45, 0.8, 1.0), vec3(0.7, 1.0, 0.5), vec3(1.0, 0.45, 0.8), vec3(0.6, 0.6, 1.0));
const vec2 GHOST[5] = vec2[5](vec2(-0.35, 0.035), vec2(-0.7, 0.07), vec2(-1.15, 0.022), vec2(-1.65, 0.11), vec2(0.45, 0.016));
vec4 split(vec2 p, float r) {
  float amount = uSplit.x * pow(max(r - uSplit.y, 0.0) / (1.0 - uSplit.y), uSplit.z);
  if (uSplitMore.y > 0.0) amount += uSplitMore.y * max(waveCrest(r, atan(-p.y, p.x), uWave, uCoreRadius), 0.0);
  if (amount > 0.03) amount = 0.03 + 0.03 * tanh((amount - 0.03) / 0.03);
  if (amount < 3e-5) return texture(uScene, vUv);
  vec2 outward = p / max(length(p), 1e-4), stride = normalize(mix(outward, vec2(-outward.y, outward.x), uSplit.w) + 1e-5) * amount * 0.32;
  float steps = uSplitMore.x - 1.0, shift = steps > 2.0 ? (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / steps : 0.0;
  vec3 sum = vec3(0.0), weight = vec3(0.0);
  float alpha = 0.0;
  for (float i = 0.0; i <= steps; i++) {
    float t = clamp(i / steps + shift, 0.0, 1.0);
    vec4 tap = texture(uScene, vUv + stride * (t * 2.0 - 1.0));
    vec3 w = max(vec3(0.0), 1.0 - abs(t - vec3(0.0, 0.5, 1.0)) * 2.0);
    sum += tap.rgb * w; weight += w; alpha = max(alpha, tap.a);
  }
  return vec4(sum / max(weight, 1e-4), alpha);
}
vec3 glare(vec2 p) {
  vec2 from = p - uSource.xy;
  float far = length(from), size = 0.05 * uSource.z, angle = atan(from.y, from.x) + uSource.w;
  float rays = pow(abs(cos(angle * 3.0)), 60.0) + 0.6 * pow(abs(cos(angle * 5.0 + 0.7)), 90.0) + 0.4 * pow(abs(cos(angle * 8.0 + 1.9)), 140.0);
  vec3 light = uFlare.rgb * (exp(-far / size) + 0.35 * exp(-far / (size * 4.0)) + rays * exp(-far / (0.32 * uSource.z)) * uParts.x);
  float spread = clamp(length(uSource.xy) / 0.32, 0.0, 1.0);
  for (int i = 0; i < 5; i++) {
    float r = length(p - uSource.xy * GHOST[i].x) / GHOST[i].y, rim = (r - 0.92) / 0.08;
    light += mix(uFlare.rgb, CAST[i], 0.6) * ((1.0 - smoothstep(0.75, 1.0, r)) * 0.35 + exp(-rim * rim) * 0.65) * uParts.y * 0.18 * spread;
  }
  return light;
}
void main() {
  vec2 p = vUv - 0.5;
  vec4 scene = split(p, length(p) / 0.32);
  if (uFlare.w > 0.0) { scene.rgb += glare(p) * uFlare.w; scene.a = max(scene.a, max(scene.r, max(scene.g, scene.b))); }
  float dark = uVeil.x * smoothstep(0.3, 0.75, length(p));
  scene = vec4(scene.rgb * (1.0 - dark), scene.a + (1.0 - scene.a) * dark);
  scene = clamp(scene * (1.0 - uVeil.y) + uVeil.y, 0.0, 1.0);
  color = vec4(min(scene.rgb, scene.a), scene.a);
}`;
