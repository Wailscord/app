export type Side = "top" | "bottom" | "left" | "right";
export type Align = "start" | "center" | "end";

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface PositionOptions {
  target: Rect;
  layer: Size;
  viewport: Size;
  position: Side;
  align?: Align;
  spacing?: number;
  autoInvert?: boolean;
  nudgeIntoViewport?: boolean;
}

export interface PositionResult {
  position: Side;
  left: number;
  top: number;
  nudge: number;
}

export const VIEWPORT_PADDING = 12;

const OPPOSITE: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };

function mainAxis(side: Side, o: PositionOptions): { left?: number; top?: number } {
  const { target, layer } = o;
  const spacing = o.spacing ?? 0;
  switch (side) {
    case "top":
      return { top: target.top - spacing - layer.height };
    case "bottom":
      return { top: target.top + target.height + spacing };
    case "left":
      return { left: target.left - spacing - layer.width };
    case "right":
      return { left: target.left + target.width + spacing };
  }
}

function freeSpace(side: Side, pos: { left?: number; top?: number }, o: PositionOptions): number {
  const { layer, viewport } = o;
  switch (side) {
    case "top":
      return pos.top ?? 0;
    case "bottom":
      return viewport.height - ((pos.top ?? 0) + layer.height);
    case "left":
      return pos.left ?? 0;
    case "right":
      return viewport.width - ((pos.left ?? 0) + layer.width);
  }
}

function nudgeStart(ideal: number, size: number, extent: number, enabled: boolean): number {
  if (!enabled) return ideal;
  const overflow = ideal + size - extent + VIEWPORT_PADDING;
  return overflow > 0 ? Math.max(VIEWPORT_PADDING, ideal - overflow) : Math.max(VIEWPORT_PADDING, ideal);
}

function crossAxis(side: Side, o: PositionOptions): { value: number; nudge: number } {
  const { target, layer, viewport } = o;
  const align = o.align ?? "center";
  const nudge = o.nudgeIntoViewport ?? false;
  const horizontal = side === "top" || side === "bottom";
  const start = horizontal ? target.left : target.top;
  const length = horizontal ? target.width : target.height;
  const size = horizontal ? layer.width : layer.height;
  const extent = horizontal ? viewport.width : viewport.height;
  let ideal: number;
  if (align === "start") ideal = start;
  else if (align === "end") ideal = start + length - size;
  else ideal = start + (length - size) / 2;
  const value = Math.round(nudgeStart(ideal, size, extent, nudge));
  return { value, nudge: Math.round(ideal) - value };
}

function place(side: Side, o: PositionOptions): PositionResult {
  const main = mainAxis(side, o);
  const cross = crossAxis(side, o);
  const horizontal = side === "top" || side === "bottom";
  return {
    position: side,
    left: Math.round(horizontal ? cross.value : (main.left ?? 0)),
    top: Math.round(horizontal ? (main.top ?? 0) : cross.value),
    nudge: cross.nudge,
  };
}

export function computePosition(o: PositionOptions): PositionResult {
  let result = place(o.position, o);
  let space = freeSpace(result.position, result, o);
  if (o.autoInvert && space < 0) {
    const flipped = place(OPPOSITE[o.position], o);
    const flippedSpace = freeSpace(flipped.position, flipped, o);
    if (flippedSpace > space) {
      result = flipped;
      space = flippedSpace;
    }
  }
  if (space >= 0) return result;
  const { layer, viewport } = o;
  if (result.position === "top" || result.position === "bottom") {
    const top = Math.min(Math.max(0, result.top), Math.max(0, viewport.height - layer.height));
    return { ...result, top };
  }
  const left = Math.min(Math.max(0, result.left), Math.max(0, viewport.width - layer.width));
  return { ...result, left };
}

export function maxLayerHeight(result: PositionResult, viewport: Size): number {
  if (result.position === "bottom") return Math.max(0, viewport.height - result.top - VIEWPORT_PADDING);
  if (result.position === "top") return Math.max(0, viewport.height - VIEWPORT_PADDING * 2);
  return Math.max(0, viewport.height - VIEWPORT_PADDING * 2);
}
