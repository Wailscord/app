import { SPRINGS, springEasing } from "@/components/common/layer/motion";

export interface SlideLayer {
  element: HTMLElement;
  property: "translate" | "opacity";
  at(shown: number): string;
}

export class Slide {
  private animations: Animation[] = [];
  private from = 0;

  constructor(private readonly layers: readonly SlideLayer[], private shown: number) {}

  get moving() { return this.animations.length > 0; }

  position(): number {
    const progress = this.animations[0]?.effect?.getComputedTiming().progress;
    return progress == null ? this.shown : this.from + (this.shown - this.from) * progress;
  }

  place(shown: number): void {
    this.stop();
    this.shown = shown;
    for (const { element: { style }, property, at } of this.layers) {
      style.willChange = property;
      style.visibility = "visible";
      style[property] = at(shown);
    }
  }

  async settle(target: 0 | 1, velocity = 0, done?: () => void): Promise<void> {
    const from = this.position();
    const distance = target - from;
    this.stop();
    this.from = from;
    this.shown = target;
    if (Math.abs(distance) > .002 && !document.documentElement.classList.contains("reduce-motion")) {
      const { easing, duration } = springEasing(SPRINGS.slide, Math.max(0, velocity / distance));
      this.animations = this.layers.map(({ element, property, at }) => {
        element.style.visibility = "visible";
        element.style[property] = "";
        return element.animate({ [property]: [at(from), at(target)] }, { duration, easing, fill: "forwards" });
      });
      try { await Promise.all(this.animations.map(({ finished }) => finished)); }
      catch { return; }
    }
    done?.();
    this.release();
  }

  release(): void {
    this.stop();
    for (const { element: { style }, property } of this.layers) style[property] = style.visibility = style.willChange = "";
  }

  private stop() {
    const { animations } = this;
    this.animations = [];
    for (const animation of animations) animation.cancel();
  }
}
