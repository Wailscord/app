import type { DrawingPoint } from "@/platform/types";
import type { DrawingChannel, DrawingTool } from "./channel";
import { stampSize, type Position } from "./effects";
import { contain, normalize, type Size } from "./paint";

export type Source = HTMLCanvasElement | HTMLVideoElement;
interface Press {
  pointer: number;
  point: DrawingPoint;
  start: number;
  pressed: number;
  last: number;
}

function linear(value: number) {
  const channel = value / 255;
  return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
}

export function whiteOutline(data: Uint8ClampedArray) {
  let luminance = 0;
  for (let i = 0; i < data.length; i += 4) {
    luminance += .2126 * linear(data[i]) + .7152 * linear(data[i + 1]) + .0722 * linear(data[i + 2]);
  }
  return luminance / (data.length / 4) < .179;
}

interface Surface {
  source: Source;
  canvas: HTMLCanvasElement;
  view: Window & typeof globalThis;
  channel: DrawingChannel;
  frame(): Size | undefined;
  openStamps(): void;
  cursor(point?: DrawingPoint): void;
  discard(id: string): void;
}

export class Gestures {
  private controller: AbortController;
  private press?: Press;
  private interval?: number;
  private pendingRelease?: number;
  private lastCursor?: DrawingPoint;
  private sentAt = 0;
  private sample: CanvasRenderingContext2D | null = null;

  constructor(private surface: Surface, private tool: DrawingTool) {
    const { canvas, view } = surface;
    this.controller = new view.AbortController();
    const { signal } = this.controller;
    function swallow(e: MouseEvent) {
      if (e.button === 0) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    canvas.addEventListener("pointerdown", this.down, { signal });
    canvas.addEventListener("pointerenter", this.move, { signal });
    canvas.addEventListener("pointermove", this.move, { signal });
    canvas.addEventListener("pointerleave", e => { if (e.isTrusted && e.isPrimary && !this.press) this.hide(); }, { signal });
    canvas.addEventListener("pointerup", this.up, { signal });
    canvas.addEventListener("pointercancel", this.lost, { signal });
    canvas.addEventListener("lostpointercapture", this.lost, { signal });
    view.addEventListener("pointerup", e => {
      if (this.pendingRelease != null) this.up(e);
    }, { signal, capture: true });
    for (const name of ["mousedown", "mouseup", "click", "dblclick"] as const) canvas.addEventListener(name, swallow, { signal });
    view.addEventListener("blur", this.cancel, { signal });
    view.addEventListener("pagehide", this.cancel, { signal });
    canvas.ownerDocument.addEventListener("visibilitychange", this.cancel, { signal });
  }

  detach() {
    this.cancel();
    this.controller.abort();
  }

  cancel = () => {
    this.finish();
    this.hide();
  };

  private outline() {
    const { source, view } = this.surface;
    if (!this.sample) {
      const image = source.ownerDocument.createElement("canvas");
      image.width = image.height = 16;
      this.sample = image.getContext("2d", { willReadFrequently: true });
    }
    if (!this.sample) return false;
    try {
      this.sample.drawImage(source, 0, 0, 16, 16);
      return whiteOutline(this.sample.getImageData(0, 0, 16, 16).data);
    } catch (error) {
      if (error instanceof view.DOMException && (error.name === "SecurityError" || error.name === "InvalidStateError")) return false;
      throw error;
    }
  }

  private id() {
    const words = this.surface.view.crypto.getRandomValues(new Uint32Array(2));
    return words[0].toString(16).padStart(8, "0") + words[1].toString(16).padStart(8, "0");
  }

  private active() {
    const { canvas, source } = this.surface;
    const doc = canvas.ownerDocument;
    return !this.controller.signal.aborted && doc.visibilityState === "visible" && doc.hasFocus() && canvas.isConnected && source.isConnected;
  }

  private locate(e: PointerEvent, size: Size) {
    const tile = this.surface.canvas.getBoundingClientRect();
    return normalize(contain(tile, size), e.clientX - tile.left, e.clientY - tile.top);
  }

  private hide() {
    const last = this.lastCursor;
    if (!last) return;
    this.surface.cursor();
    this.lastCursor = undefined;
    this.surface.canvas.style.removeProperty("cursor");
    if (this.active()) this.surface.channel.send({ ...last, sequence: last.sequence + 1, end: true });
  }

  private hover(position: Position | undefined, size: Size, force = false) {
    const { tool, emoji, color } = this.tool;
    if (tool === "stamp" && !emoji || this.press?.point.kind === 4) return;
    if (!position) return this.hide();
    const last = this.lastCursor;
    const now = this.surface.view.performance.now();
    const point: DrawingPoint = {
      kind: 1, ...size, ...position, strokeId: last?.strokeId ?? this.id(), sequence: (last?.sequence ?? -1) + 1,
      end: false, color, emoji: tool === "stamp" ? emoji : undefined,
      outlineWhite: this.press?.point.outlineWhite ?? last?.outlineWhite ?? this.outline(),
    };
    this.surface.cursor(point);
    this.surface.canvas.style.cursor = "none";
    if (!force && last && (now - this.sentAt < 40 || last.x === point.x && last.y === point.y)) return;
    this.sentAt = now;
    this.lastCursor = point;
    this.surface.channel.send(point);
  }

  private finish(release?: PointerEvent) {
    const { view, canvas, channel } = this.surface;
    const held = this.press;
    this.press = undefined;
    view.clearInterval(this.interval);
    view.clearTimeout(this.pendingRelease);
    this.pendingRelease = undefined;
    if (!held) return;
    const { pointer, point } = held;
    if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    const sequence = point.sequence + 1;
    if (point.kind === 0 && this.active()) channel.send({ ...point, sequence, end: true });
    if (point.kind !== 4) return;
    if (release && this.active()) {
      const stamp = { ...point, kind: 3 as const, sequence, stampSize: stampSize(release.timeStamp - held.pressed) };
      delete stamp.stampElapsed;
      if (channel.send(stamp)) return;
    } else if (point.sequence && this.active()) channel.send({ ...point, sequence, end: true });
    this.surface.discard(point.strokeId);
  }

  private tick = () => {
    const { view, canvas, channel, frame } = this.surface;
    if (!this.active() || !frame() || !this.press || !canvas.hasPointerCapture(this.press.pointer)) return this.cancel();
    const { point } = this.press;
    const sequence = point.sequence + 1;
    if (point.kind === 4) {
      const now = view.performance.now();
      const elapsed = Math.round(now - this.press.start);
      if (elapsed <= 150) return;
      const size = stampSize(elapsed);
      if (point.sequence && size === point.stampSize && now - this.press.last < 500) return;
      this.press.point = { ...point, sequence, stampElapsed: elapsed, stampSize: size };
      this.press.last = now;
    } else this.press.point = { ...point, sequence };
    channel.send(this.press.point);
  };

  private down = (e: PointerEvent) => {
    if (!e.isTrusted || !e.isPrimary || e.button !== 0 || !(e.buttons & 1) || this.press || !this.active()) return;
    e.preventDefault();
    e.stopPropagation();
    const { canvas, view, channel, frame, openStamps } = this.surface;
    const size = frame();
    if (!size) return;
    const position = this.locate(e, size);
    if (!position) return;
    canvas.focus({ preventScroll: true });
    const { tool, emoji, color } = this.tool;
    if (tool === "stamp" && !emoji) return openStamps();
    const kind = e.altKey || tool === "ping" ? 2 : tool === "stamp" ? 4 : 0;
    const point: DrawingPoint = { ...position, ...size, kind, strokeId: this.id(), sequence: 0, color, end: false };
    if (kind === 4) {
      this.hover(position, size, true);
      point.stampElapsed = 0;
      point.stampSize = 16;
    } else point.outlineWhite = this.outline();
    if (tool === "stamp") point.emoji = emoji;
    canvas.setPointerCapture(e.pointerId);
    const start = view.performance.now();
    this.press = { point, pointer: e.pointerId, start, pressed: e.timeStamp, last: start };
    if (kind !== 4) channel.send(point);
    if (kind !== 2) this.interval = view.setInterval(this.tick, kind === 4 ? 60 : 1000 / 30);
    if (kind === 0) this.hover(position, size);
  };

  private move = (e: PointerEvent) => {
    if (!e.isTrusted || !e.isPrimary || this.press && e.pointerId !== this.press.pointer) return;
    if (!this.active()) return this.cancel();
    const size = this.surface.frame();
    if (!size) return this.cancel();
    if (this.press) {
      e.preventDefault();
      e.stopPropagation();
      if (!(e.buttons & 1) || !this.surface.canvas.hasPointerCapture(e.pointerId)) return this.cancel();
    } else if (e.buttons) return;
    const position = this.locate(e, size);
    this.hover(position, size);
    if (this.press?.point.kind !== 0) return;
    let latest = position;
    if (!latest) {
      const samples = e.getCoalescedEvents?.();
      if (samples) for (let i = samples.length - 1; i >= 0 && !latest; i--) latest = this.locate(samples[i], size);
    }
    if (latest) this.press.point = { ...this.press.point, ...latest };
  };

  private up = (e: PointerEvent) => {
    if (!e.isTrusted || !e.isPrimary || e.button !== 0 || this.press?.pointer !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const size = this.active() && this.surface.frame();
    if (!size || !this.press) return this.cancel();
    const position = e.target === this.surface.canvas ? this.locate(e, size) : undefined;
    if (this.press.point.kind === 0 && position) this.press.point = { ...this.press.point, ...position };
    const stamp = this.press.point.kind === 4;
    this.finish(e);
    if (stamp) this.hover(position, size, true);
  };

  private lost = (e: PointerEvent) => {
    if (!e.isTrusted || this.press?.pointer !== e.pointerId) return;
    if (e.type !== "lostpointercapture" || e.buttons || this.press.point.kind !== 4) return this.cancel();
    const { view } = this.surface;
    view.clearInterval(this.interval);
    this.pendingRelease = view.setTimeout(this.cancel, 0);
  };
}
