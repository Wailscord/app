interface Counters {
  readers: number;
  frames: number;
  bytes: number;
  width: number;
  height: number;
}
const meters = new WeakMap<object, Counters>();

export function videoFrame(source: object, width: number, height: number, bytes = 0) {
  const meter = meters.get(source);
  if (!meter) return;
  meter.frames++;
  meter.bytes += bytes;
  meter.width = width;
  meter.height = height;
}

export function measureVideo(source: object) {
  const meter = meters.get(source) ?? { readers: 0, frames: 0, bytes: 0, width: 0, height: 0 };
  if (!meter.readers) meters.set(source, meter);
  meter.readers++;
  let { frames, bytes } = meter;
  let start = performance.now();
  return {
    sample() {
      const now = performance.now();
      const elapsed = now - start;
      if (elapsed <= 0) return;
      const fps = Math.round((meter.frames - frames) * 1000 / elapsed);
      const kbps = (meter.bytes - bytes) * 8 / elapsed;
      start = now;
      frames = meter.frames;
      bytes = meter.bytes;
      if (frames) return { width: meter.width, height: meter.height, fps, kbps };
    },
    stop() {
      meter.readers--;
      if (meter.readers === 0) meters.delete(source);
    },
  };
}
