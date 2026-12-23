import { gifPlayback } from "@/views/imageCrop/gif";
import { playCamera } from "../media";
import { mediaFor, type Background } from "./choices";
import { createSegmenter } from "./segment";

function surface(width: number, height: number, alpha = true) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha });
  if (!context) throw new Error("Camera compositing unavailable");
  return context;
}

function cover(ctx: CanvasRenderingContext2D, image: CanvasImageSource, width: number, height: number) {
  const { width: w, height: h } = ctx.canvas;
  const scale = Math.max(w / width, h / height);
  ctx.drawImage(image, (w - width * scale) / 2, (h - height * scale) / 2, width * scale, height * scale);
}

async function replacement(choice: NonNullable<Background>, signal: AbortSignal) {
  if (choice === "blur") {
    const small = surface(160, 90, false), blur = surface(32, 18, false);
    return (out: CanvasRenderingContext2D, frame: HTMLCanvasElement) => {
      small.drawImage(frame, 0, 0, 160, 90);
      blur.drawImage(small.canvas, 0, 0, 32, 18);
      small.drawImage(blur.canvas, 0, 0, 160, 90);
      out.drawImage(small.canvas, 0, 0, frame.width, frame.height);
    };
  }
  const { src, video, gif } = mediaFor(choice, 1280);
  if (video) {
    const movie = document.createElement("video");
    movie.playsInline = movie.loop = movie.muted = true;
    movie.crossOrigin = "anonymous";
    signal.addEventListener("abort", () => {
      movie.pause();
      movie.removeAttribute("src");
      movie.load();
    }, { once: true });
    movie.src = src;
    await movie.play();
    return (out: CanvasRenderingContext2D) => {
      if (movie.error || movie.readyState < 2) throw new Error("Camera background stopped");
      cover(out, movie, movie.videoWidth, movie.videoHeight);
    };
  }
  if (gif) {
    const response = await fetch(src, { signal, credentials: "omit" });
    if (!response.ok || Number(response.headers.get("Content-Length")) > 10 << 20) throw new Error("Cannot load GIF");
    const data = await response.arrayBuffer();
    signal.throwIfAborted();
    if (data.byteLength > 10 << 20) throw new Error("Oversized GIF");
    const { width, height, rgba, next } = gifPlayback(new Uint8Array(data));
    const buffer = surface(width, height), image = new ImageData(rgba, width, height);
    let advance = performance.now();
    return (out: CanvasRenderingContext2D) => {
      const now = performance.now();
      if (now >= advance) {
        advance = Math.max(advance, now - 100) + next();
        buffer.putImageData(image, 0, 0);
      }
      cover(out, buffer.canvas, width, height);
    };
  }
  const image = new Image();
  image.crossOrigin = "anonymous";
  signal.addEventListener("abort", () => image.removeAttribute("src"), { once: true });
  image.src = src;
  await image.decode();
  return (out: CanvasRenderingContext2D) => cover(out, image, image.naturalWidth, image.naturalHeight);
}

export async function filteredCamera(raw: MediaStream, choice: NonNullable<Background>, signal: AbortSignal, fail: () => void) {
  signal.throwIfAborted();
  const video = document.createElement("video");
  const deadline = AbortSignal.timeout(20_000);
  deadline.addEventListener("abort", fail, { once: true, signal });
  const [paint] = await Promise.all([replacement(choice, signal), playCamera(video, raw, signal, fail)]);
  signal.throwIfAborted();
  const width = Math.max(256, Math.min(1280, Math.floor(video.videoWidth / 16) * 16));
  const height = width * 9 / 16;
  const source = surface(width, height, false), layer = surface(width, height), out = surface(width, height, false);
  const stream = out.canvas.captureStream(30);
  const segment = createSegmenter(signal);
  let request = 0;
  function stop() {
    video.cancelVideoFrameCallback(request);
    for (const track of stream.getTracks()) track.stop();
    source.canvas.width = layer.canvas.width = out.canvas.width = 0;
  }
  signal.addEventListener("abort", stop, { once: true });
  out.canvas.addEventListener("contextlost", fail, { signal });
  layer.canvas.addEventListener("contextlost", fail, { signal });
  source.canvas.addEventListener("contextlost", fail, { signal });
  async function render() {
    signal.throwIfAborted();
    cover(source, video, video.videoWidth, video.videoHeight);
    const mask = await segment(source.canvas);
    try {
      signal.throwIfAborted();
      layer.globalCompositeOperation = "copy";
      layer.drawImage(mask, 0, 0, width, height);
      layer.globalCompositeOperation = "source-in";
      layer.drawImage(source.canvas, 0, 0);
      layer.globalCompositeOperation = "destination-over";
      paint(layer, source.canvas);
      out.globalCompositeOperation = "copy";
      out.drawImage(layer.canvas, 0, 0);
    } finally { mask.close(); }
    request = video.requestVideoFrameCallback(() => {
      void render().catch(() => { if (!signal.aborted) fail(); });
    });
  }
  await render();
  deadline.removeEventListener("abort", fail);
  return stream;
}
