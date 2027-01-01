import { assetURL } from "@/utils";
import { usePartyMode } from "@/stores/partyMode";

const COLORS = ["#FF73FA", "#FFC0FF", "#FFD836", "#FF9A15", "#A5F7DE", "#51BC9D", "#AEC7FF", "#3E70DD"];
const TINTED = ["96e81ba43b4186c1", "89303650b25da344", "f405d8ee38d35380", "e2d32c242db2061a", "832ad8dc0d14f87c", "f5082ff45959302c", "c6b4f2297bec6f8d"];
const PLAIN = "99c37d0072d3b000";
export const RARE_SPRITE = "89303650b25da344";
const SPRITE_SIZE = 64;
const GRAVITY = 9.8;
const DRAG = 0.5 * 1.2041 * 0.001;

interface Particle {
  x: number; y: number; vx: number; vy: number;
  rotation: number; spin: number; size: number;
  sprite: string; color: string; image?: string; drag: number;
}

interface Burst {
  count?: number;
  sprite?: string;
  image?: string;
  drag?: number;
  spread?: readonly [number, number];
  color?: string;
  velocity?: { x: readonly [number, number]; y: readonly [number, number] };
  sizes?: readonly [number, number];
  document?: Document;
}

const between = (low: number, high: number) => low + Math.random() * (high - low);
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const sources = new Map<string, HTMLImageElement>();
const tinted = new Map<string, HTMLCanvasElement>();

function source(name: string, src = assetURL(`${name}.svg`)) {
  let image = sources.get(name);
  if (!image) {
    image = new Image(SPRITE_SIZE, SPRITE_SIZE);
    image.src = src;
    sources.set(name, image);
  }
  return image.complete && image.naturalWidth > 0 ? image : undefined;
}

export const preloadConfetti = (image: string) => void source(image, image);

function spriteFor({ sprite, color, image: custom }: Particle): CanvasImageSource | undefined {
  if (custom) return source(custom, custom);
  const image = source(sprite);
  if (!image || sprite === PLAIN) return image;
  const key = sprite + color;
  let canvas = tinted.get(key);
  if (canvas) return canvas;
  canvas = document.createElement("canvas");
  canvas.width = canvas.height = SPRITE_SIZE;
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  context.drawImage(image, 0, 0, SPRITE_SIZE, SPRITE_SIZE);
  context.globalCompositeOperation = "source-in";
  context.fillStyle = color;
  context.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  tinted.set(key, canvas);
  return canvas;
}

function advance(particle: Particle, elapsed: number) {
  const drag = (speed: number) => DRAG * particle.drag * speed * speed * (speed > 0 ? -1 : 1);
  const dx = drag(particle.vx), dy = GRAVITY * elapsed + drag(particle.vy);
  particle.vx += dx;
  particle.vy += dy;
  particle.x += particle.vx * elapsed;
  particle.y += particle.vy * elapsed;
  particle.rotation += particle.spin * elapsed;
}

class Field {
  private readonly particles: Particle[] = [];
  private readonly canvas: HTMLCanvasElement;
  private readonly view: Window;
  private last = 0;
  private frame = 0;

  constructor(doc: Document) {
    this.view = doc.defaultView ?? window;
    this.canvas = doc.createElement("canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:10000";
  }

  add(particles: Particle[]) {
    this.particles.push(...particles);
    if (this.frame) return;
    this.canvas.ownerDocument.body.append(this.canvas);
    this.last = this.view.performance.now();
    this.frame = this.view.requestAnimationFrame(this.draw);
  }

  private readonly draw = (now: number) => {
    const { canvas, view, particles } = this;
    const context = canvas.getContext("2d");
    const elapsed = Math.max(0, now - this.last) / 100;
    const ratio = view.devicePixelRatio || 1;
    const width = view.innerWidth, height = view.innerHeight;
    this.last = now;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    context?.clearRect(0, 0, width, height);
    let kept = 0;
    for (const particle of particles) {
      advance(particle, elapsed);
      if (particle.y > height + particle.size) continue;
      particles[kept++] = particle;
      const sprite = context && spriteFor(particle);
      if (!context || !sprite) continue;
      context.save();
      context.translate(particle.x, particle.y);
      context.rotate(particle.rotation * Math.PI / 180);
      context.drawImage(sprite, -particle.size / 2, -particle.size / 2, particle.size, particle.size);
      context.restore();
    }
    particles.length = context ? kept : 0;
    this.frame = kept && context ? view.requestAnimationFrame(this.draw) : 0;
    if (!this.frame) canvas.remove();
  };
}

const fields = new WeakMap<Document, Field>();

export function fireConfetti(x: number, y: number, { count, sprite, image, color, velocity, sizes, drag = 1.66, spread = [0, 0], document: doc = document }: Burst = {}) {
  if (doc.documentElement.classList.contains("reduce-motion")) return;
  const { confettiSize, confettiCount } = usePartyMode.getState();
  const particles = Array.from({ length: Math.round(count ?? confettiCount) }, () => ({
    x: x + between(...spread), y, image, drag, vx: between(...velocity?.x ?? [-30, 30]), vy: between(...velocity?.y ?? [-180, -80]),
    rotation: between(0, 360), spin: between(-25, 25), size: Math.max(1, between(...sizes ?? [confettiSize - 7, confettiSize + 7])),
    sprite: sprite ?? pick([...TINTED, PLAIN]), color: color ?? pick(COLORS),
  }));
  let field = fields.get(doc);
  if (!field) fields.set(doc, field = new Field(doc));
  field.add(particles);
}

export function fireConfettiFrom(element: Element | null | undefined, burst?: Burst) {
  if (!element) return;
  const box = element.getBoundingClientRect();
  fireConfetti(box.left + box.width / 2, box.top + box.height / 2, { ...burst, document: element.ownerDocument });
}
