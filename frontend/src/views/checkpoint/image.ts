import { assetURL } from "@/utils/cdn";

function localIcon(svg: SVGSVGElement) {
  const icon = svg.cloneNode(true) as SVGSVGElement;
  icon.style.color = getComputedStyle(svg).color;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(icon))}`;
  return image;
}

function art(file: string) {
  const image = new Image();
  image.src = assetURL(file);
  return image;
}

function drawText(ctx: CanvasRenderingContext2D, element: Element, box: DOMRect) {
  const style = getComputedStyle(element);
  ctx.fillStyle = style.color;
  ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  ctx.direction = style.direction === "rtl" ? "rtl" : "ltr";
  ctx.textAlign = "start";
  ctx.textBaseline = "middle";
  const letter = ctx.direction === "rtl" ? box.right : box.x;
  let text = element.textContent ?? "";
  if (ctx.measureText(text).width > box.width) {
    const chars = Array.from(text);
    let lo = 0, hi = chars.length;
    while (lo < hi) {
      const middle = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(chars.slice(0, middle).join("") + "…").width <= box.width) lo = middle;
      else hi = middle - 1;
    }
    text = chars.slice(0, lo).join("") + "…";
  }
  ctx.fillText(text, letter, box.y + box.height / 2);
}

function panel(ctx: CanvasRenderingContext2D, element: Element, box: DOMRect) {
  const { x, y, width: w, height: h } = box;
  ctx.fillStyle = getComputedStyle(element).backgroundColor;
  if (element.classList.contains("cp-card-logo") || element.classList.contains("cp-card-footer")) {
    const footer = element.classList.contains("cp-card-footer");
    const cut = footer ? 12 : 11;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + w - (footer ? cut : 0), y);
    ctx.lineTo(x + w, y + (footer ? cut : h - cut));
    ctx.lineTo(x + w - (footer ? 0 : cut), y + h); ctx.lineTo(x, y + h); ctx.closePath();
    ctx.fill();
  } else ctx.fillRect(x, y, w, h);
}

function wordmark(ctx: CanvasRenderingContext2D, mask: HTMLImageElement, element: Element, box: DOMRect) {
  const layer = document.createElement("canvas");
  layer.width = Math.ceil(box.width * 6);
  layer.height = Math.ceil(box.height * 6);
  const icon = layer.getContext("2d");
  if (!icon) throw new Error("Missing image canvas");
  icon.drawImage(mask, 0, 0, layer.width, layer.height);
  icon.globalCompositeOperation = "source-in";
  icon.fillStyle = getComputedStyle(element).backgroundColor;
  icon.fillRect(0, 0, layer.width, layer.height);
  ctx.drawImage(layer, box.x, box.y, box.width, box.height);
}

export async function imageFor(root: HTMLDivElement) {
  const card = root.querySelector(".cp-card");
  const character = root.querySelector(".cp-character");
  const frame = card ?? character;
  if (!frame) throw new Error("The selection was closed");
  const texture = card && art("3315ebed311fec6c.png");
  const mask = card && art(character ? "0bf5537ed55246e9.svg" : "f93f1b48604a8834.svg");
  const images = new Map<Element, HTMLImageElement>();
  frame.querySelectorAll<HTMLImageElement | SVGSVGElement>("img, svg").forEach(el => images.set(el, el instanceof HTMLImageElement ? el : localIcon(el)));
  await Promise.all([document.fonts.ready, texture?.decode(), mask?.decode(), ...Array.from(images.values(), image => image.decode())]);
  const area = frame.getBoundingClientRect();
  const scale = 1024 / area.width;
  const height = Math.round(area.height * scale);
  if (!frame.isConnected || !root.contains(frame) || !area.width || height < 1 || height > 2560) throw new Error("Invalid selection");
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Missing image canvas");
  ctx.scale(scale, scale);
  ctx.translate(-area.left, -area.top);
  if (texture) {
    panel(ctx, frame, area);
    ctx.globalCompositeOperation = "overlay";
    const cover = Math.max(area.width / texture.naturalWidth, area.height / texture.naturalHeight);
    const width = cover * texture.naturalWidth, h = cover * texture.naturalHeight;
    ctx.drawImage(texture, area.x + (area.width - width) / 2, area.y + (area.height - h) / 2, width, h);
    ctx.globalCompositeOperation = "source-over";
  }
  for (const element of frame.querySelectorAll(".cp-card-logo,.cp-card-footer,.cp-card-stat,.cp-card-wordmark,.cp-card-initial,svg,img,.cp-card-stat > span:not(.hiddenVisually),.cp-card-footer > div")) {
    const box = element.getBoundingClientRect();
    const src = images.get(element);
    if (src) {
      if (!src.naturalWidth || !src.naturalHeight) throw new Error("Missing layer");
      const ratio = Math.min(box.width / src.naturalWidth, box.height / src.naturalHeight);
      const width = src.naturalWidth * ratio, h = src.naturalHeight * ratio;
      ctx.drawImage(src, box.x + (box.width - width) / 2, box.y + (box.height - h) / 2, width, h);
    } else if (mask && element.classList.contains("cp-card-wordmark")) wordmark(ctx, mask, element, box);
    else {
      panel(ctx, element, box);
      if (!element.children.length) drawText(ctx, element, box);
    }
  }
  return canvas.toDataURL("image/png").slice("data:image/png;base64,".length);
}
