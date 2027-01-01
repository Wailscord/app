type RGB = readonly [number, number, number];

export const layerCount = 4;
export const L = {
  tint: 0, glowTint: 3, hotTint: 6, tintFollow: 9, outerFollow: 10, opacity: 11, intensity: 12, black: 13, gamma: 14, glow: 15, glowTail: 16,
  whiteout: 17, scale: 18, rotation: 19, spin: 20, inner: 21, outer: 22, glowOuter: 23, speed: 24, flow: 25, swirl: 26, pull: 27, noise: 28, seed: 29,
  hotOpacity: 30, hotIntensity: 31, hotGlow: 32, hotSpeed: 33, hotFlow: 34, hotSpin: 35, hotOuter: 36, hotScale: 37,
} as const;
export const layerSize = 38;
const core = layerSize * layerCount;
export const C = {
  tint: core, hotTint: core + 3, radius: core + 6, softness: core + 7, edge: core + 8, edgeScale: core + 9, edgeSpeed: core + 10, glow: core + 11,
  glowOffset: core + 12, glowWidth: core + 13, glowTail: core + 14, whiteout: core + 15, saturation: core + 16,
  hotRadius: core + 17, hotGlow: core + 18, hotWidth: core + 19, hotSpeed: core + 20,
} as const;
export const lookSize = core + 21;
export type Look = Float32Array;

interface LayerSpec {
  tint: RGB; hotTint: RGB; glowTint?: RGB; glowOuter?: number;
  values: Partial<Record<Exclude<keyof typeof L, "tint" | "hotTint" | "glowTint" | "glowOuter" | "tintFollow" | "outerFollow">, number>>;
}
interface CoreSpec { tint: RGB; hotTint: RGB; values: Partial<Record<Exclude<keyof typeof C, "tint" | "hotTint">, number>> }
interface LookSpec { layers: readonly LayerSpec[]; core: CoreSpec }

const base: LookSpec = {
  layers: [
    { tint: [0, .1, 1], hotTint: [.43, .09, .85], values: { opacity: 1.0632, intensity: 1.9, black: .0116, gamma: 1.1, glow: 2.1368, glowTail: .2912, whiteout: .8, scale: 1.2716,
      spin: -.1053, outer: 1.35, speed: .35, flow: .2026, swirl: .5, pull: .2, noise: 1.6, hotOuter: 1.11, hotIntensity: 1.35, hotSpeed: 2.57 } },
    { tint: [.35, .34, 1], hotTint: [.5, .45, 1], values: { opacity: 1.0263, intensity: 1.1789, gamma: 1.2, glow: 1.0632, glowTail: .3754, whiteout: .8, scale: 1.0063,
      spin: -.153, inner: .2, outer: 1.56, speed: .6737, flow: .124, swirl: 1.35, pull: .55, noise: .5, seed: 11.3,
      hotOpacity: 1.0526, hotIntensity: 1.32, hotGlow: 1.2807, hotSpeed: .6842, hotFlow: 1.2632, hotSpin: 2.5614, hotOuter: 1.7018 } },
    { tint: [0, .95, .96], hotTint: [1, .4, .8], values: { opacity: .9684, intensity: 3.2, black: .0042, gamma: 1.4274, glow: .1368, glowTail: .6526, whiteout: .2386, scale: 1,
      spin: -.2147, inner: .1, outer: 1.4937, speed: .7439, flow: .0393, swirl: 1.7, pull: .4, noise: 1.68, seed: 24.7,
      hotIntensity: 5, hotGlow: 3.2807, hotSpeed: 3.1053, hotFlow: 1.8772, hotSpin: 3, hotOuter: 5 } },
    { tint: [.62, .3, 1], hotTint: [1, .35, .6], values: { opacity: 0, intensity: 2.6, black: .0042, gamma: 1.4274, glow: .3, glowTail: .6526, whiteout: .2386, scale: 1.0063, rotation: .8929,
      spin: -.27, inner: .1, outer: 1.4, speed: .7439, flow: .0393, swirl: 1.7, pull: .4, noise: 1.68, seed: 24.7,
      hotIntensity: 4, hotGlow: 3, hotSpeed: 3.1053, hotFlow: 1.8772, hotSpin: 3, hotOuter: 5 } },
  ],
  core: { tint: [0, .95, .96], hotTint: [1, .4, .8], values: { radius: .334, softness: .1, edge: .08, edgeScale: 4.1439, edgeSpeed: .2632, glow: 1.1263, glowOffset: -.0042,
    glowWidth: .1218, glowTail: .1018, whiteout: .4, saturation: 1, hotRadius: 1.5614, hotGlow: 1.4035, hotWidth: 2.1228, hotSpeed: 4.5789 } },
};

function restyle({ layers, core: center }: LookSpec, changes: readonly Partial<LayerSpec>[], edit: Partial<CoreSpec>): LookSpec {
  return {
    layers: layers.map((layer, i) => ({ ...layer, ...changes[i], values: { ...layer.values, ...changes[i]?.values } })),
    core: { ...center, ...edit, values: { ...center.values, ...edit.values } },
  };
}

interface Boost { radius: number; glow: number; intensity: number; speed: number; spin: number; flow: number }
function boosted({ layers, core: center }: LookSpec, by: Boost): LookSpec {
  const times = (value: number | undefined, factor: number) => (value ?? 0) * factor;
  return {
    layers: layers.map(({ values, ...layer }) => ({ ...layer, values: { ...values, intensity: times(values.intensity, by.intensity), speed: times(values.speed, by.speed),
      spin: times(values.spin, by.spin), flow: times(values.flow, by.flow) } })),
    core: { ...center, values: { ...center.values, radius: times(center.values.radius, by.radius), glow: times(center.values.glow, by.glow), edgeSpeed: times(center.values.edgeSpeed, by.speed) } },
  };
}

function pack({ layers, core: center }: LookSpec, heat: number): Look {
  const look = new Float32Array(lookSize);
  const softened = (value = 1) => 1 + (value - 1) * heat;
  layers.forEach((layer, i) => {
    const at = i * layerSize;
    for (let hot: number = L.hotOpacity; hot <= L.hotScale; hot++) look[at + hot] = 1;
    look.set(layer.tint, at + L.tint);
    look.set(layer.glowTint ?? layer.tint, at + L.glowTint);
    look.set(layer.hotTint, at + L.hotTint);
    look[at + L.tintFollow] = layer.glowTint ? 0 : 1;
    look[at + L.outerFollow] = layer.glowOuter == null ? 1 : 0;
    for (const key of Object.keys(L) as (keyof typeof L)[]) {
      const value = key in layer.values ? (layer.values as Partial<Record<string, number>>)[key] : undefined;
      if (value != null) look[at + L[key]] = value;
    }
    look[at + L.glowOuter] = layer.glowOuter ?? layer.values.outer ?? 0;
    look[at + L.hotIntensity] = softened(layer.values.hotIntensity);
    look[at + L.hotGlow] = softened(layer.values.hotGlow);
  });
  look.set(center.tint, C.tint);
  look.set(center.hotTint, C.hotTint);
  for (const key of Object.keys(C) as (keyof typeof C)[]) {
    if (key !== "tint" && key !== "hotTint") look[C[key]] = center.values[key] ?? 0;
  }
  look[C.hotRadius] = softened(center.values.hotRadius);
  look[C.hotGlow] = softened(center.values.hotGlow);
  look[C.hotWidth] = softened(center.values.hotWidth);
  return look;
}

const hungry = restyle(base, [
  { glowTint: [0, .1, 1], glowOuter: 1.35, values: { intensity: 2.185, spin: -.1316, speed: .455, flow: .2229 } },
  { glowTint: [.35, .34, 1], glowOuter: 1.56, values: { intensity: 1.3557, spin: -.1913, speed: .8758, flow: .1364 } },
  { glowTint: [0, .95, .96], glowOuter: 1.4937, values: { intensity: 3.68, spin: -.2684, speed: .9671, flow: .0432 } },
  { tint: [.78, .3, 1], glowTint: [.3, .66, 1], glowOuter: 1.4, values: { opacity: .9105, intensity: 5.8386, glow: .4211, spin: -.3804, speed: .9671, flow: .0432 } },
], { values: { radius: .3741, edgeSpeed: .3422, glow: 1.4642 } });
const ravenous = restyle(boosted(base, { radius: 1.25, glow: 1.5, intensity: 1.25, speed: 1.6, spin: 1.5, flow: 1.3 }), [
  { tint: [.22, .04, .95], hotTint: [.55, .05, .8] }, { tint: [.55, .3, 1], hotTint: [.85, .4, 1] }, { tint: [.8, .3, 1], hotTint: [1, .3, .6] },
  { tint: [0, .9, .96], hotTint: [.5, 1, 1], values: { opacity: .75 } },
], { tint: [.8, .3, 1], hotTint: [1, .3, .6] });
const singularity = restyle(boosted(base, { radius: 1.4, glow: 1.9, intensity: 1.4, speed: 2, spin: 1.9, flow: 1.5 }), [
  { tint: [.4, .04, .85], hotTint: [.7, .1, .6], values: { hotScale: 1.2 } }, { tint: [.75, .45, 1], hotTint: [1, .6, .9], values: { hotScale: 1.15 } },
  { tint: [1, .4, .75], hotTint: [1, .75, .6], values: { whiteout: .5 } }, { tint: [.55, .35, 1], hotTint: [.9, .6, 1], values: { opacity: 1, whiteout: .4 } },
], { tint: [1, .8, .65], hotTint: [1, .95, .9], values: { whiteout: .7, saturation: 1.15 } });

export const F = {
  chroma: 0, chromaStart: 1, chromaFalloff: 2, chromaTwist: 3, chromaSamples: 4, chromaWave: 5, wave: 6, waveLift: 7, waveLength: 8, waveSpeed: 9, waveSpiral: 10, waveReach: 11,
  waveSwell: 12, waveSwellSeconds: 13, flare: 14, flareR: 15, flareG: 16, flareB: 17, flareAngle: 18, flareOrbit: 19, flareDistance: 20, flareSize: 21, flareRays: 22,
  flareGhosts: 23, vignette: 24, tremor: 25, heatBoost: 26,
} as const;
export type Effects = Float32Array;
function effects(values: Partial<Record<keyof typeof F, number>>): Effects {
  const all: Partial<Record<keyof typeof F, number>> = { chromaStart: .3, chromaFalloff: 1.5, chromaSamples: 3, waveLength: .3, waveSpeed: .15, waveReach: 1, waveSwellSeconds: 5,
    flareR: 1, flareG: .85, flareB: .7, flareAngle: 2.3, flareDistance: 1, flareSize: 1, flareRays: .6, flareGhosts: .5, heatBoost: 1, ...values };
  return Float32Array.from((Object.keys(F) as (keyof typeof F)[]), (key) => all[key] ?? 0);
}

export interface Intro { inhale: number; rings: number; spacing: number; gain: number; falloff: number; shake: number; flash: number; chroma: number; flare: number }
export interface Phase { threshold: number; look: Look; fx: Effects; intro: Intro }
export const phases: readonly Phase[] = [
  { threshold: 0, look: pack(base, 1), fx: effects({ heatBoost: 1.5 }), intro: { inhale: 0, rings: 1, spacing: 0, gain: .6, falloff: 1, shake: .25, flash: 0, chroma: 0, flare: 0 } },
  { threshold: 25, look: pack(hungry, .7), fx: effects({ vignette: .15, wave: .0193, waveLift: 3, waveSpeed: -.0737, waveSpiral: 3, heatBoost: 1.5 }),
    intro: { inhale: .6, rings: 1, spacing: 0, gain: 1.2533, falloff: 1, shake: 1, flash: 0, chroma: .0232, flare: .2246 } },
  { threshold: 100, look: pack(ravenous, .5), fx: effects({ chroma: .0098, chromaWave: .01, flare: .9158, flareR: .64, flareG: .4, flareB: 1, flareDistance: .9333, flareRays: 0, flareGhosts: .4842,
    wave: .0442, waveLift: 2.8105, waveLength: .1568, waveSpeed: -.0667, waveSpiral: 4, waveReach: .3849, waveSwell: .5, vignette: .25, tremor: .25, heatBoost: 2 }),
    intro: { inhale: .8, rings: 2, spacing: .22, gain: 1.4, falloff: .7, shake: .9, flash: .35, chroma: .06, flare: 0 } },
  { threshold: 250, look: pack(singularity, .4), fx: effects({ chroma: .0232, chromaStart: .3526, chromaFalloff: 1.9747, chromaTwist: .1579, chromaSamples: 9, chromaWave: .0274, flare: 1.3579,
    flareR: .88, flareG: .32, flareB: .76, flareAngle: 2.4141, flareOrbit: -.0105, flareDistance: .9275, flareSize: .6533, flareRays: .4, flareGhosts: 2.0842, vignette: .35, tremor: .5,
    wave: .0467, waveLift: 3, waveLength: .1925, waveSpeed: -.0947, waveSpiral: 3, waveReach: .3951, waveSwellSeconds: .5, heatBoost: 2 }),
    intro: { inhale: 1.5, rings: 3, spacing: .2, gain: 1.8, falloff: .8, shake: 1, flash: .8, chroma: .1, flare: 1.5 } },
];
export const overdrive = { span: 300, speed: 1.6, spin: 1.5, glow: 1.3, chroma: 1.8, flare: 1.6, wave: 1.6, heatScale: 2.5, ringEvery: 50, ringGain: .9 };

const palette = (strength: number, rank: number, ...colors: [haze: RGB, streaks: RGB, swirl: RGB, echo: RGB, core: RGB, heat: RGB]) =>
  Float32Array.of(strength, 1 + .04 * rank, ...colors.flat());
export type Palette = Float32Array;
export const noPalette: Palette = Float32Array.from({ length: 20 }, (_, i) => i === 1 ? 1 : 0);
export const palettes: readonly Palette[] = [
  palette(.5, 0, [.25, .4, .75], [.6, .7, .85], [.62, .85, .95], [.55, .6, .8], [.7, .9, 1], [.85, .9, 1]),
  palette(.55, 1, [.12, .3, .8], [.45, .62, .9], [.4, .8, .97], [.45, .55, .9], [.5, .85, 1], [.75, .85, 1]),
  palette(.6, 2, [.05, .22, .85], [.3, .55, .95], [.2, .75, .98], [.35, .5, 1], [.3, .8, 1], [.7, .8, 1]),
  palette(.65, 3, [.03, .12, 1], [.15, .4, 1], [.05, .6, 1], [.25, .35, 1], [.1, .65, 1], [.6, .7, 1]),
  palette(.7, 4, [0, .35, .6], [.15, .7, .8], [.05, .95, .85], [.1, .6, .9], [.1, 1, .9], [.7, 1, .9]),
  palette(.7, 5, [0, .45, .25], [.2, .8, .45], [.3, .95, .25], [.1, .75, .55], [.35, 1, .3], [.8, 1, .6]),
  palette(.75, 6, [0, .4, .3], [.58, .43, .96], [.2, .9, .2], [.58, .43, .96], [.25, 1, .3], [.7, .5, 1]),
  palette(.75, 7, [.27, .05, .65], [.2, .27, 1], [.96, .14, 1], [.2, .27, 1], [1, .25, 1], [1, .6, 1]),
  palette(.75, 8, [.33, .03, .63], [.46, .33, 1], [.99, .1, .45], [0, .68, .66], [1, .39, .69], [1, .7, .85]),
  palette(.8, 9, [.55, 0, .1], [1, 0, .38], [1, .55, 0], [1, 0, .88], [1, .77, 0], [1, .92, .6]),
];

export function blend(out: Float32Array, from: Float32Array, to: Float32Array, amount: number) {
  for (let i = 0; i < out.length; i++) out[i] = from[i] + (to[i] - from[i]) * amount;
}

function tintTo(look: Look, at: number, colors: Palette, color: number, amount: number, warm = 0) {
  for (let c = 0; c < 3; c++) {
    const target = colors[2 + color * 3 + c] * (1 - warm) + colors[17 + c] * warm;
    look[at + c] += (target - look[at + c]) * amount;
  }
}

export function paint(look: Look, colors: Palette) {
  const strength = colors[0];
  for (let i = 0; i < layerCount; i++) {
    const at = i * layerSize;
    tintTo(look, at + L.tint, colors, i, strength);
    tintTo(look, at + L.glowTint, colors, i, strength);
    tintTo(look, at + L.hotTint, colors, i, strength, i > 1 ? 1 : .4);
  }
  look[C.radius] *= colors[1];
  tintTo(look, C.tint, colors, 4, strength);
  tintTo(look, C.hotTint, colors, 5, strength);
}

function warm(look: Look, at: number, factor: number, heat: number) { look[at] *= 1 + (look[factor] - 1) * heat; }

export function applyHeat(look: Look, heat: number) {
  for (let i = 0; i < layerCount; i++) {
    const at = i * layerSize;
    for (let c = 0; c < 3; c++) {
      const tint = look[at + L.tint + c] += (look[at + L.hotTint + c] - look[at + L.tint + c]) * heat;
      look[at + L.glowTint + c] += (tint - look[at + L.glowTint + c]) * look[at + L.tintFollow];
    }
    warm(look, at + L.opacity, at + L.hotOpacity, heat);
    warm(look, at + L.intensity, at + L.hotIntensity, heat);
    warm(look, at + L.glow, at + L.hotGlow, heat);
    warm(look, at + L.speed, at + L.hotSpeed, heat);
    warm(look, at + L.flow, at + L.hotFlow, heat);
    warm(look, at + L.spin, at + L.hotSpin, heat);
    warm(look, at + L.outer, at + L.hotOuter, heat);
    warm(look, at + L.scale, at + L.hotScale, heat);
    look[at + L.glowOuter] += (look[at + L.outer] - look[at + L.glowOuter]) * look[at + L.outerFollow];
  }
  for (let c = 0; c < 3; c++) look[C.tint + c] += (look[C.hotTint + c] - look[C.tint + c]) * heat;
  warm(look, C.radius, C.hotRadius, heat);
  warm(look, C.glow, C.hotGlow, heat);
  warm(look, C.glowWidth, C.hotWidth, heat);
  warm(look, C.edgeSpeed, C.hotSpeed, heat);
}
