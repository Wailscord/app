export interface Point { x: number; y: number }
export interface View extends Point { scale: number }
export interface Range { min: number; max: number }
export interface Curve { end: number; duration: number; at(seconds: number): number }

export const TAP_ZOOM = 2.5;
export const MAX_ZOOM = 8;
const GLIDE = .325;
const STIFFNESS = 20;

export const clamp = (value: number, { min, max }: Range) => Math.min(max, Math.max(min, value));

export function panRange(scale: number, size: number, viewport: number, offset = 0): Range {
  const middle = offset * clamp(scale - 1, { min: 0, max: 1 });
  const limit = Math.max(0, (size * scale - viewport) / 2);
  return { min: middle - limit, max: middle + limit };
}

export function resist(value: number, range: Range, viewport: number): number {
  const edge = clamp(value, range);
  const over = Math.abs(value - edge);
  return edge + Math.sign(value - edge) * viewport * (1 - 1 / (over * .55 / viewport + 1));
}

export function resistZoom(scale: number): number {
  if (scale < 1) return scale ** .4;
  return scale > MAX_ZOOM ? MAX_ZOOM * (scale / MAX_ZOOM) ** .3 : scale;
}

export function zoomView(view: View, scale: number, focus: Point, moved = focus): View {
  const ratio = scale / view.scale;
  return { scale, x: moved.x - (focus.x - view.x) * ratio, y: moved.y - (focus.y - view.y) * ratio };
}

export function spring(from: number, end: number, velocity = 0): Curve {
  const offset = from - end;
  const speed = velocity + STIFFNESS * offset;
  return { end, duration: offset || velocity ? 10 / STIFFNESS : 0, at: (seconds) => end + (offset + speed * seconds) * Math.exp(-STIFFNESS * seconds) };
}

export function glide(from: number, velocity: number, range: Range): Curve {
  const distance = velocity * GLIDE;
  const end = from + distance;
  if (clamp(from, range) !== from || clamp(end, range) !== end) return spring(from, clamp(end, range), velocity);
  return { end, duration: velocity ? 6 * GLIDE : 0, at: (seconds) => end - distance * Math.exp(-seconds / GLIDE) };
}
