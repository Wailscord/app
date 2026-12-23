import { drawCrop, type CropArea } from "@/views/imageCrop/geometry";
import { animatedImage } from "@/utils/imageType";

export const STAGE = 288;
export const MAX_ZOOM = 4;
const OUTPUT = 128;

export interface Edit { x: number; y: number; zoom: number; rotation: number; flip: boolean }
export interface Size { width: number; height: number }
export const untouched: Edit = { x: 0, y: 0, zoom: 1, rotation: 0, flip: false };

export function initialEdit({ width, height }: Size): Edit {
  return { ...untouched, zoom: Math.min(Math.max(width, height) / Math.min(width, height), MAX_ZOOM) };
}

const turned = ({ width, height }: Size, rotation: number): Size => rotation % 180 ? { width: height, height: width } : { width, height };
const scaleOf = ({ width, height }: Size, zoom: number) => STAGE * zoom / Math.max(width, height);

export function clampEdit(edit: Edit, size: Size, animated: boolean): Edit {
  const { width, height } = turned(size, edit.rotation);
  const scale = scaleOf(size, edit.zoom);
  const spareX = Math.abs(STAGE - width * scale) / 2, spareY = Math.abs(STAGE - height * scale) / 2;
  const fixed = animated && (width * scale < STAGE - 0.01 || height * scale < STAGE - 0.01);
  const limit = (value: number, spare: number) => fixed ? 0 : Math.max(-spare, Math.min(spare, value));
  return { ...edit, x: limit(edit.x, spareX), y: limit(edit.y, spareY) };
}

export function editArea(edit: Edit, size: Size): CropArea {
  const { width, height } = turned(size, edit.rotation);
  const scale = scaleOf(size, edit.zoom);
  return {
    left: width / 2 - (STAGE / 2 + edit.x) / scale, top: height / 2 - (STAGE / 2 + edit.y) / scale,
    width: STAGE / scale, height: STAGE / scale, rotation: edit.rotation, flip: edit.flip,
  };
}

export function animatedArea(edit: Edit, size: Size): { area: CropArea; output: Size } {
  const area = editArea(edit, size), { width, height } = turned(size, edit.rotation);
  const left = Math.max(0, Math.round(area.left)), top = Math.max(0, Math.round(area.top));
  const w = Math.max(1, Math.min(width, Math.round(area.left + area.width)) - left);
  const h = Math.max(1, Math.min(height, Math.round(area.top + area.height)) - top);
  const longest = Math.min(OUTPUT, Math.max(size.width, size.height)), ratio = longest / Math.max(w, h);
  return { area: { ...area, left, top, width: w, height: h }, output: { width: Math.max(1, Math.round(w * ratio)), height: Math.max(1, Math.round(h * ratio)) } };
}

export function isUntouched(edit: Edit, { width, height }: Size) {
  return width === height && !edit.rotation && !edit.flip && edit.zoom === 1 && !edit.x && !edit.y;
}

function cropStill(image: HTMLImageElement, edit: Edit, size: Size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(OUTPUT, Math.max(size.width, size.height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");
  drawCrop(context, image, size.width, size.height, editArea(edit, size));
  return canvas.toDataURL("image/png");
}

function cropAnimated(file: File, source: string, edit: Edit, size: Size, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(new URL("../imageCrop/animation.worker.ts", import.meta.url), { type: "module" });
    const stop = () => { worker.terminate(); reject(signal.reason); };
    signal.addEventListener("abort", stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<{ result?: unknown }>) => {
      worker.terminate();
      signal.removeEventListener("abort", stop);
      if (typeof data.result === "string") resolve(data.result);
      else reject(new Error("Could not crop animation"));
    };
    worker.onerror = () => { worker.terminate(); reject(new Error("Could not crop animation")); };
    const { area, output } = animatedArea(edit, size);
    worker.postMessage({ file, area, size: output, webp: source.startsWith("data:image/webp;") });
  });
}

export function renderEmoji(file: File, image: HTMLImageElement, edit: Edit, size: Size, signal: AbortSignal): string | Promise<string> {
  const source = image.src;
  if (isUntouched(edit, size) && file.size <= 262_144 || source.startsWith("data:image/avif;")) return source;
  return animatedImage(source) ? cropAnimated(file, source, edit, size, signal) : cropStill(image, edit, size);
}
