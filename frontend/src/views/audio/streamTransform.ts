export interface StreamTransform { scale: number; x: number; y: number }
export const identity: StreamTransform = { scale: 1, x: 0, y: 0 };
export const maxZoom = 5;

export function pan(scale: number, x: number, y: number): StreamTransform {
  const limit = (scale - 1) / 2;
  return { scale, x: Math.max(-limit, Math.min(limit, x)), y: Math.max(-limit, Math.min(limit, y)) };
}

export function zoomAt(view: StreamTransform, next: number, x = 0, y = 0) {
  const scale = Math.min(maxZoom, Math.max(1, next));
  if (scale === view.scale) return view;
  if (scale === 1) return identity;
  const ratio = scale / view.scale;
  return pan(scale, (view.x - x) * ratio + x, (view.y - y) * ratio + y);
}

export function wheelZoom(view: StreamTransform, delta: number, x: number, y: number) {
  const factor = 1.1 ** Math.max(-1, Math.min(1, -delta / 100));
  return zoomAt(view, view.scale * factor, x, y);
}

export function indicator({ scale, x, y }: StreamTransform) {
  const size = `${100 / scale}%`;
  return { width: size, height: size, left: `${50 - (x + .5) * 100 / scale}%`, top: `${50 - (y + .5) * 100 / scale}%` };
}
