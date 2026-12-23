import type { Corner } from "@/views/audio/picturePosition";

export function avoidCall(position: Corner, occupied?: Corner): Corner {
  return position !== occupied ? position : position === "top-left" ? "bottom-left" : "top-left";
}

type Box = Pick<DOMRect, "width" | "height" | "top" | "left" | "right" | "bottom">;
export function inlineVisible(inline: boolean, slot: Box, viewport: Box) {
  const width = Math.min(slot.right, viewport.right) - Math.max(slot.left, viewport.left);
  const height = Math.min(slot.bottom, viewport.bottom) - Math.max(slot.top, viewport.top);
  const area = Math.min(slot.width, viewport.width) * Math.min(slot.height, viewport.height);
  return width > 0 && height > 0 && area > 0 && (inline || width * height >= area / 2);
}

export function mediaSize(width: number, height: number, aspect: number, frame: boolean) {
  const max = Math.max(1, Math.min(480, width - 160, (height - 212) * aspect));
  const min = Math.min(frame ? 200 * aspect : 200, max);
  return { min, max };
}
