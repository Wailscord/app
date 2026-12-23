import { color, fade, type Artist, type Trail } from "./effects";

export interface Size { width: number; height: number }
type Box = Size & { left: number; top: number };

export function contain(tile: Size, frame: Size): Box {
  const scale = Math.min(tile.width / frame.width, tile.height / frame.height);
  const width = frame.width * scale, height = frame.height * scale;
  return { left: (tile.width - width) / 2, top: (tile.height - height) / 2, width, height };
}

export function normalize(box: Box, left: number, top: number) {
  const x = (left - box.left) / box.width, y = (top - box.top) / box.height;
  if (x >= 0 && x <= 1 && y >= 0 && y <= 1) return { x, y };
}

function resize(ctx: CanvasRenderingContext2D, tile: Size, ratio: number) {
  const canvas = ctx.canvas;
  const w = Math.round(tile.width * ratio), h = Math.round(tile.height * ratio);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.lineCap = ctx.lineJoin = "round";
}

function outline(ctx: CanvasRenderingContext2D, outer: string, inner: string, width: number) {
  ctx.strokeStyle = outer;
  ctx.lineWidth = width * 2;
  ctx.stroke();
  ctx.strokeStyle = inner;
  ctx.lineWidth = width;
  ctx.stroke();
}

function ink(ctx: CanvasRenderingContext2D, trail: Trail, box: Box, now: number) {
  const { points } = trail;
  const a = points[0], b = points[1];
  const fraction = b && a.expires < now ? (now - a.expires) / (b.expires - a.expires) : 0;
  const startX = box.left + (fraction ? a.x + fraction * (b.x - a.x) : a.x) * box.width;
  const startY = box.top + (fraction ? a.y + fraction * (b.y - a.y) : a.y) * box.height;
  const fading = a.expires < now + fade;
  let x = startX, y = startY;
  if (fading) {
    ctx.lineWidth = 6;
    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      const nx = box.left + p.x * box.width, ny = box.top + p.y * box.height;
      if (x === nx && y === ny) continue;
      const prev = Math.max(now, points[i - 1].expires);
      if (prev >= now + fade) ctx.strokeStyle = trail.outline;
      else {
        const gradient = ctx.createLinearGradient(x, y, nx, ny);
        gradient.addColorStop(0, trail.outline + alpha(prev - now));
        if (p.expires > now + fade) gradient.addColorStop((now + fade - prev) / (p.expires - prev), trail.outline);
        gradient.addColorStop(1, trail.outline + alpha(p.expires - now));
        ctx.strokeStyle = gradient;
      }
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      x = nx; y = ny;
    }
  }
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  let dot = true;
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    x = box.left + p.x * box.width;
    y = box.top + p.y * box.height;
    if (x !== startX || y !== startY) dot = false;
    ctx.lineTo(x, y);
  }
  if (dot) {
    const last = points.at(-1) ?? a;
    ctx.globalAlpha = Math.min(1, (last.expires - now) / fade);
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fillStyle = trail.outline;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = trail.color;
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (fading) {
    ctx.globalCompositeOperation = "source-atop";
    ctx.strokeStyle = trail.color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
  } else outline(ctx, trail.outline, trail.color, 3);
}

function alpha(remaining: number) {
  return Math.round(255 * Math.min(1, remaining / fade)).toString(16).padStart(2, "0");
}

export type Paint = (users: Map<string, Artist>, tile: Size, box: Box, now: number, reduced: boolean) => void;

export function painter(canvas: HTMLCanvasElement, view: Window): Paint {
  const context = canvas.getContext("2d");
  let scratch: CanvasRenderingContext2D | null = null;
  let painted = false;
  return (users, tile, box, now, reduced) => {
    if (!context) return;
    const ratio = Math.min(view.devicePixelRatio || 1, 4096 / Math.max(tile.width, tile.height));
    let drawing = false;
    for (const artist of users.values()) {
      if (!artist.trails.size && !artist.pings.size) continue;
      if (!drawing) resize(context, tile, ratio);
      drawing = true;
      for (const trail of artist.trails.values()) {
        if (trail.points[0].expires >= now + fade) ink(context, trail, box, now);
        else {
          scratch ??= canvas.ownerDocument.createElement("canvas").getContext("2d");
          if (!scratch) continue;
          resize(scratch, tile, ratio);
          ink(scratch, trail, box, now);
          context.drawImage(scratch.canvas, 0, 0, tile.width, tile.height);
        }
      }
    }
    for (const artist of users.values()) for (const { time, point } of artist.pings.values()) {
      const remaining = 1 - (now - time) / fade;
      const radius = reduced ? 14 : 30 - 22 * remaining ** 3;
      context.globalAlpha = remaining;
      context.beginPath();
      context.arc(box.left + point.x * box.width, box.top + point.y * box.height, radius, 0, Math.PI * 2);
      outline(context, point.outlineWhite ? "#fff" : "#000", color(point), 2);
      context.globalAlpha = 1;
    }
    if (painted && !drawing) {
      context.resetTransform();
      context.clearRect(0, 0, canvas.width, canvas.height);
    }
    painted = drawing;
  };
}
