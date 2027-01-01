export const ratios = { avatar: 1, "guild-icon": 1, banner: 17 / 6, "guild-banner": 16 / 9, guide: 4, background: 16 / 9, event: 5 / 2 };
export type CropKind = keyof typeof ratios;
export const center = { x: 50, y: 50, zoom: 1, rotation: 0 };

export interface CropArea {
  left: number;
  top: number;
  width: number;
  height: number;
  rotation: number;
  flip?: boolean;
}

export function cropArea(width: number, height: number, { x, y, zoom, rotation }: typeof center, ratio: number): CropArea {
  const w = Math.min(width, height * ratio) / zoom;
  const h = Math.min(height, width / ratio) / zoom;
  return { left: (width - w) * x / 100, top: (height - h) * y / 100, width: w, height: h, rotation };
}

const stageWidth = 432;

function displaySize(ratio: number, width: number, height: number): [number, number] {
  if (ratio === 1) return [width, height];
  const scale = Math.min(1, stageWidth / width);
  return width / height < ratio ? [width * scale, height * scale] : [stageWidth / ratio * width / height, stageWidth / ratio];
}

export function frameWidth(kind: CropKind, width: number, height: number, rotated: boolean, stage: number) {
  const ratio = ratios[kind];
  let [w, h] = displaySize(ratio, stage * width / height, stage);
  if (rotated) [w, h] = displaySize(ratio, h, w);
  return Math.min(ratio === 1 ? Math.min(w, h) : Math.min(w, stageWidth), stage * ratio);
}

export function rasterArea(area: CropArea, width: number, height: number) {
  const w = Math.max(1, Math.round(area.width));
  const h = Math.max(1, Math.round(area.height));
  return { left: Math.min(width - w, Math.round(area.left)), top: Math.min(height - h, Math.round(area.top)),
    width: w, height: h, rotation: area.rotation };
}

export function outputSize(area: CropArea, kind: CropKind) {
  if (kind === "background" && area.width >= 1280) return { width: 1280, height: 720 };
  const width = Math.min(area.width, ratios[kind] === 1 ? 1024 : 2400);
  return { width, height: Math.max(1, Math.round(width * area.height / area.width)) };
}

export function drawCrop(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, image: CanvasImageSource,
  w: number, h: number, area: CropArea) {
  const rotated = area.rotation % 180 !== 0;
  context.setTransform(context.canvas.width / area.width, 0, 0, context.canvas.height / area.height, 0, 0);
  context.translate((rotated ? h : w) / 2 - area.left, (rotated ? w : h) / 2 - area.top);
  context.rotate(area.rotation * Math.PI / 180);
  if (area.flip) context.scale(-1, 1);
  context.drawImage(image, -w / 2, -h / 2);
}
