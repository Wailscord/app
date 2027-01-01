import { proxied } from "@/platform/native";
import { impactLife, type Director } from "./director";
import { applyHeat, C, F, L, layerCount, layerSize, lookSize } from "./looks";
import { maxRocks, Rocks, rockStride } from "./rocks";
import { fullVertex, lensFragment, rockFragment, rockVertex, sceneFragment } from "./shaders";

export const plateURL = "https://cdn.discordapp.com/assets/content/09b8825721e9829ee508c103dd42eab4e76d12012702f0bbf9e96a652e80bbb2.webp";
const shapeURLs = [
  "66f00596e147cc3e98bc676b44cd1d5ec4e16af04b514ddac9e4a4446a67501e", "c8e34520b14f4625fd684a878a7d145a8fcb4246543da5116f7b473ab6293396",
  "edeec4bbf1960d0974db5d5c39cffd5db85784fcd9c518b81e9a136ca63469ac", "d9503e74fd5682aa3aefbc412182292a416c616b196a0b55e076c36b85f1d6d5",
].map((name) => `https://cdn.discordapp.com/assets/content/${name}.svg`);
const shapeSize = 256;

export type Quality = "full" | "low" | "still";
const software = /swiftshader|llvmpipe|lavapipe|softpipe|software|basic render/i;

export function voidQuality(): Quality {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "still";
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const slow = software.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return slow ? "low" : "full";
}

export function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${url}`));
    image.src = proxied(url) ?? url;
  });
}

const linear = (c: number) => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;

class Program {
  readonly program: WebGLProgram;
  private readonly places = new Map<string, WebGLUniformLocation | null>();
  constructor(private readonly gl: WebGL2RenderingContext, vertex: string, fragment: string) {
    this.program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("WebGL is unavailable");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.program) ?? "The shader failed to link");
  }
  at(name: string) {
    let place = this.places.get(name);
    if (place === undefined) this.places.set(name, place = this.gl.getUniformLocation(this.program, name));
    return place;
  }
  attribute(name: string, size: number, stride = 0, offset = 0, divisor = 0) {
    const { gl } = this, place = gl.getAttribLocation(this.program, name);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, size, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(place, divisor);
  }
}

export class VoidRenderer {
  readonly rocks = new Rocks();
  private readonly gl: WebGL2RenderingContext;
  private readonly scene: Program;
  private readonly rock: Program;
  private readonly lens: Program | undefined;
  private readonly look = new Float32Array(lookSize);
  private readonly layers = new Float32Array(layerCount * 24);
  private readonly impacts = new Float32Array(32);
  private readonly pulses = new Float32Array(24);
  private readonly wakes = new Float32Array(96);
  private readonly wakeForms = new Float32Array(96);
  private readonly rotations = new Float32Array(layerCount);
  private readonly flows = new Float32Array(layerCount);
  private readonly full: WebGLVertexArrayObject;
  private readonly quads: WebGLVertexArrayObject;
  private readonly rockBuffer: WebGLBuffer;
  private readonly plate: WebGLTexture;
  private readonly shapes: WebGLTexture;
  private readonly target: WebGLTexture;
  private readonly buffer: WebGLFramebuffer;
  private ready = false;
  private last: number | undefined;
  private drawn = -Infinity;
  private core = 0;
  private wave = 0;
  private swell = 0;
  private turn = 0;
  private released = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly director: Director, private readonly quality: Quality) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) throw new Error("WebGL is unavailable");
    this.gl = gl;
    this.scene = new Program(gl, fullVertex, sceneFragment);
    this.rock = new Program(gl, rockVertex, rockFragment);
    this.lens = quality === "full" ? new Program(gl, fullVertex, lensFragment) : undefined;
    this.full = gl.createVertexArray();
    this.quads = gl.createVertexArray();
    this.rockBuffer = gl.createBuffer();
    this.plate = gl.createTexture();
    this.shapes = gl.createTexture();
    this.target = gl.createTexture();
    this.buffer = gl.createFramebuffer();
    gl.bindVertexArray(this.full);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.scene.attribute("aCorner", 2);
    gl.bindVertexArray(this.quads);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.rock.attribute("aCorner", 2);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rockBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, maxRocks * rockStride * 4, gl.DYNAMIC_DRAW);
    this.rock.attribute("aRock", 4, rockStride, 0, 1);
    this.rock.attribute("aMore", 3, rockStride, 4, 1);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.emptyShapes();
  }

  async load() {
    const { gl } = this;
    const plate = await loadImage(plateURL);
    if (this.released) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.plate);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, plate);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.sampling(gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR);
    this.ready = true;
    void this.loadShapes();
  }

  private sampling(target: number, minify: number) {
    const { gl } = this;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, minify);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private emptyShapes() {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.shapes);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.sampling(gl.TEXTURE_2D_ARRAY, gl.LINEAR);
  }

  private async loadShapes() {
    const images = (await Promise.allSettled(shapeURLs.map(loadImage))).flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    if (this.released || !images.length) return;
    const { gl } = this, canvas = document.createElement("canvas"), context = canvas.getContext("2d");
    if (!context) return;
    canvas.width = shapeSize;
    canvas.height = shapeSize * images.length;
    images.forEach((image, i) => {
      const fit = shapeSize / 1.5 / Math.max(image.width, image.height), width = image.width * fit, height = image.height * fit;
      context.drawImage(image, (shapeSize - width) / 2, shapeSize * i + (shapeSize - height) / 2, width, height);
    });
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.shapes);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA, shapeSize, shapeSize, images.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    this.sampling(gl.TEXTURE_2D_ARRAY, gl.LINEAR_MIPMAP_LINEAR);
    this.rocks.shapes = images.length;
  }

  private resize() {
    const { canvas, gl, quality } = this;
    const scale = quality === "full" ? Math.min(devicePixelRatio || 1, 2) : .5;
    const size = Math.round(canvas.clientWidth * scale);
    if (!size || canvas.width === size) return size > 0;
    canvas.width = canvas.height = size;
    if (this.lens) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.target);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this.sampling(gl.TEXTURE_2D, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.target, 0);
    }
    return true;
  }

  private packLayers(seconds: number) {
    const { look, layers, director } = this, surge = 1 + director.tuning.surge.layers * director.surge;
    for (let i = 0; i < layerCount; i++) {
      const from = i * layerSize, at = i * 24, v = (field: number) => look[from + field];
      this.rotations[i] += v(L.spin) * seconds;
      this.flows[i] += v(L.speed) * seconds;
      layers.set([linear(v(L.tint)), linear(v(L.tint + 1)), linear(v(L.tint + 2)), v(L.opacity), linear(v(L.glowTint)), linear(v(L.glowTint + 1)), linear(v(L.glowTint + 2)), v(L.intensity) * surge,
        v(L.black), v(L.gamma), v(L.glow), v(L.glowTail), v(L.whiteout), v(L.scale), v(L.rotation) + this.rotations[i], this.flows[i],
        v(L.inner), v(L.outer), v(L.glowOuter), v(L.flow), v(L.swirl), v(L.pull), v(L.noise), v(L.seed)], at);
    }
  }

  private packEvents(now: number) {
    const { impacts, pulses, wakes, wakeForms, director } = this;
    impacts.fill(0);
    director.impacts.forEach(({ angle, radius, born }, i) => impacts.set([angle, radius, (now - born) / 1000, now - born < impactLife * 1000 ? 1 : 0], i * 4));
    pulses.fill(0);
    director.pulses.forEach(({ born, gain, seed, size }, i) => pulses.set([(now - born) / 1000, gain, seed, size], i * 4));
    director.wakes.forEach((wake, i) => {
      wakes.set([wake.x, wake.y, wake.vx, wake.vy], i * 4);
      wakeForms.set([wake.strength, wake.spacing, wake.width, Number(wake.head) + 2 * Number(wake.tail)], i * 4);
    });
  }

  private waves(seconds: number) {
    const { director: { fx, heat } } = this, warm = 1 + (fx[F.heatBoost] - 1) * heat;
    this.wave = (this.wave + seconds * fx[F.waveSpeed] / fx[F.waveLength]) % 1;
    this.swell = (this.swell + seconds / fx[F.waveSwellSeconds]) % 1;
    this.turn += seconds * fx[F.flareOrbit];
    const power = (1 - fx[F.waveSwell] * (.5 + .5 * Math.cos(this.swell * Math.PI * 2))) * warm;
    return { warm, power, shape: [fx[F.waveLength], this.wave, Math.round(fx[F.waveSpiral]), fx[F.waveReach]] as const };
  }

  private drawScene(program: Program, waves: ReturnType<VoidRenderer["waves"]>, radius: number) {
    const { gl, look, director } = this, { pulse, calm } = director.tuning;
    gl.useProgram(program.program);
    gl.bindVertexArray(this.full);
    gl.uniform1i(program.at("uPlate"), 0);
    gl.uniform4fv(program.at("uLayer"), this.layers);
    gl.uniform3f(program.at("uCoreTint"), linear(look[C.tint]), linear(look[C.tint + 1]), linear(look[C.tint + 2]));
    gl.uniform4f(program.at("uCore"), radius, look[C.softness], look[C.edge], this.core);
    gl.uniform4f(program.at("uCoreGlow"), look[C.glow] * (1 + director.tuning.surge.glow * director.surge), look[C.glowOffset], look[C.glowWidth], look[C.glowTail]);
    gl.uniform3f(program.at("uCoreLook"), look[C.whiteout], look[C.edgeScale], pulse.push);
    gl.uniform4fv(program.at("uImpact"), this.impacts);
    gl.uniform4fv(program.at("uPulse"), this.pulses);
    gl.uniform4f(program.at("uRing"), pulse.life, pulse.attack, pulse.speed, pulse.width);
    gl.uniform4f(program.at("uRingLook"), pulse.fade, pulse.soften, pulse.brightness, pulse.lift);
    gl.uniform3f(program.at("uRingMotion"), pulse.ease, pulse.ripple, pulse.spin);
    gl.uniform4f(program.at("uWave"), ...waves.shape);
    gl.uniform2f(program.at("uWavePower"), director.fx[F.wave] * waves.power, director.fx[F.waveLift] * waves.power);
    gl.uniform4fv(program.at("uWake"), this.wakes);
    gl.uniform4fv(program.at("uWakeForm"), this.wakeForms);
    gl.uniform1i(program.at("uWakes"), calm ? 0 : director.wakes.length);
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private drawRocks(radius: number) {
    const { gl, look, rock } = this;
    gl.useProgram(rock.program);
    gl.bindVertexArray(this.quads);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rockBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.rocks.data);
    gl.uniform1i(rock.at("uShapes"), 1);
    gl.uniform3f(rock.at("uRim"), linear(look[C.tint]) * 2.5, linear(look[C.tint + 1]) * 2.5, linear(look[C.tint + 2]) * 2.5);
    gl.uniform1f(rock.at("uCoreRadius"), radius);
    gl.enable(gl.BLEND);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, maxRocks);
  }

  private drawLens(lens: Program, waves: ReturnType<VoidRenderer["waves"]>, radius: number) {
    const { gl, look, director } = this, { fx } = director, angle = fx[F.flareAngle] + this.turn;
    const reach = Math.max(fx[F.flareDistance], 1 + look[C.edge]) * radius * .32;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(lens.program);
    gl.bindVertexArray(this.full);
    gl.disable(gl.BLEND);
    gl.uniform1i(lens.at("uScene"), 2);
    gl.uniform4f(lens.at("uSplit"), fx[F.chroma] * waves.warm, fx[F.chromaStart], fx[F.chromaFalloff], fx[F.chromaTwist]);
    gl.uniform2f(lens.at("uSplitMore"), Math.max(3, Math.round(fx[F.chromaSamples])), fx[F.chromaWave] * waves.power);
    gl.uniform4f(lens.at("uWave"), ...waves.shape);
    gl.uniform1f(lens.at("uCoreRadius"), radius);
    gl.uniform4f(lens.at("uFlare"), fx[F.flareR], fx[F.flareG], fx[F.flareB], fx[F.flare] * waves.warm);
    gl.uniform4f(lens.at("uSource"), Math.cos(angle) * reach, Math.sin(angle) * reach, fx[F.flareSize], -this.turn);
    gl.uniform2f(lens.at("uParts"), fx[F.flareRays], fx[F.flareGhosts]);
    gl.uniform2f(lens.at("uVeil"), fx[F.vignette], Math.min(1, director.flash));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  render(now: number) {
    if (!this.ready || this.gl.isContextLost() || this.quality === "low" && now - this.drawn < 30 || !this.resize()) return;
    this.drawn = now;
    const { gl, look, director, canvas } = this, { motion } = director.tuning;
    const seconds = this.last == null ? 0 : Math.min(.1, (now - this.last) / 1000);
    this.last = now;
    look.set(director.look);
    applyHeat(look, director.heat);
    const radius = director.coreRadius();
    this.core += seconds * look[C.edgeSpeed] * motion;
    this.packLayers(seconds * motion);
    this.packEvents(now);
    const waves = this.waves(seconds * motion);
    this.rocks.step(director, radius, seconds);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lens ? this.buffer : null);
    this.drawScene(this.scene, waves, radius);
    this.drawRocks(radius);
    if (this.lens) this.drawLens(this.lens, waves, radius);
  }

  release() {
    this.released = true;
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
