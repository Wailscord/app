import { useEffect, useState } from "react";
import { proxied } from "@/platform/native";

const none: readonly string[] = [];
const cache = new Map<string, readonly string[]>();

interface Bin {
  count: number;
  r: number;
  g: number;
  b: number;
}

const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1)}`;
const white = (r: number, g: number, b: number) => r > 250 && g > 250 && b > 250;

export function dominantColors(pixels: Uint8ClampedArray): string[] {
  const bins = new Map<number, Bin>();
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    if (pixels[i + 3] < 125 || white(r, g, b)) continue;
    const key = (r >> 5 << 6) | (g >> 5 << 3) | (b >> 5);
    const bin = bins.get(key);
    if (!bin) bins.set(key, { count: 1, r, g, b });
    else { bin.count++; bin.r += r; bin.g += g; bin.b += b; }
  }
  const ranked = [...bins.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  return ranked.map(({ count, r, g, b }) => [r / count, g / count, b / count]).filter((channels) => Math.max(...channels) >= 48)
    .slice(0, 3).map(([r, g, b]) => hex(r, g, b));
}

export async function imageColors(src: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = proxied(src) ?? src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return [];
  context.drawImage(image, 0, 0, 32, 32);
  return dominantColors(context.getImageData(0, 0, 32, 32).data);
}

interface LottieValue {
  k?: unknown;
}

function still(value: unknown): unknown {
  const { k }: LottieValue = value && typeof value === "object" ? value : {};
  const first: unknown = Array.isArray(k) ? k[0] : undefined;
  return first && typeof first === "object" && "s" in first ? first.s : k;
}

function countFills(node: unknown, totals: Map<string, number>) {
  if (Array.isArray(node)) return node.forEach((entry) => countFills(entry, totals));
  if (!node || typeof node !== "object") return;
  if ("ty" in node && "c" in node && (node.ty === "fl" || node.ty === "st")) {
    const color = still(node.c), opacity = still("o" in node ? node.o : undefined);
    if (Array.isArray(color) && color.length >= 3 && color.every((channel) => typeof channel === "number") && color[3] !== 0 && opacity !== 0) {
      const [r, g, b] = color.map((channel) => Math.min(Math.max(channel, 0), 1) * 255);
      if (!white(r, g, b)) totals.set(hex(r, g, b), (totals.get(hex(r, g, b)) ?? 0) + 1);
    }
  }
  for (const value of Object.values(node)) countFills(value, totals);
}

export function animationColors(animation: unknown): string[] {
  const totals = new Map<string, number>();
  countFills(animation, totals);
  return [...totals].sort((a, b) => b[1] - a[1]).map(([color]) => color)
    .filter((color) => Math.max(...[1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16))) >= 48).slice(0, 3);
}

export interface GlowSource {
  src: string;
  load(src: string): Promise<readonly string[]>;
}

export function useGlow(source: GlowSource | undefined) {
  const src = source?.src, load = source?.load;
  const [, loaded] = useState<string>();
  useEffect(() => {
    if (!src || !load || cache.has(src)) return;
    let live = true;
    void load(src).catch(() => none).then((colors) => {
      cache.set(src, colors);
      if (live) loaded(src);
    });
    return () => { live = false; };
  }, [src, load]);
  return src && (cache.get(src) ?? none);
}
