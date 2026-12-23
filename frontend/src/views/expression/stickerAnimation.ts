const MAX_BYTES = 1536 * 1024;
const unsupported: Record<string, true | undefined> = {
  prototype: true, __complete: true, completed: true, length: true, _length: true,
  segments: true, fonts: true, fPath: true, chars: true, slots: true,
  images: true, audio: true, assetsPath: true, expression: true,
};

type LottieObject = Record<string, unknown>;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid or unsupported sticker animation");
}

function record(value: unknown): value is LottieObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function integer(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function inspect(value: unknown, weights: WeakMap<LottieObject, number>, depth = 0): number {
  check(depth <= 48);
  let weight = 1;
  if (Array.isArray(value)) {
    check(value.length <= 8192);
    for (const item of value) weight += inspect(item, weights, depth + 1);
  } else if (record(value)) {
    for (const key in value) {
      check(!Object.hasOwn(unsupported, key) && !Object.hasOwn(Object.prototype, key));
      weight += Math.floor(key.length / 8);
      if (key === "x" && typeof value.x === "string") {
        delete value.x;
        continue;
      }
      weight += inspect(value[key], weights, depth + 1);
    }
    if (typeof value.ty === "number") weights.set(value, weight);
  } else if (typeof value === "number") {
    check(Math.abs(value) <= 10_000_000);
  } else if (typeof value === "string") {
    check(value.length <= 8192);
    weight += Math.ceil(value.length / 8);
  }
  return weight;
}

function checkPath(property: unknown) {
  function path(data: unknown) {
    check(record(data) && Array.isArray(data.v) && data.v.length > 0);
    for (const points of [data.v, data.i, data.o]) {
      check(Array.isArray(points) && points.length === data.v.length);
      for (const point of points) check(Array.isArray(point) && typeof point[0] === "number" && typeof point[1] === "number");
    }
  }
  check(record(property));
  if (!Array.isArray(property.k)) return path(property.k);
  check(property.k.length > 0 && property.k[0]?.s);
  for (const frame of property.k) {
    check(record(frame));
    for (const key of [frame.s, frame.e]) {
      if (key === undefined) continue;
      check(Array.isArray(key));
      path(key[0]);
    }
  }
}

function shapeCost(shapes: unknown): number {
  check(Array.isArray(shapes) && shapes.length <= 512);
  let cost = 1;
  for (const shape of shapes) {
    check(record(shape) && typeof shape.ty === "string");
    switch (shape.ty) {
      case "gr": cost = Math.max(cost, shapeCost(shape.it)); break;
      case "sh": checkPath(shape.ks); break;
      case "sr": check(record(shape.pt) && integer(shape.pt.k) && shape.pt.k >= 2 && shape.pt.k <= 128); break;
      case "gf": case "gs": check(record(shape.g) && integer(shape.g.p) && shape.g.p > 0 && shape.g.p <= 64); break;
      case "rp":
        check(record(shape.c) && integer(shape.c.k) && shape.c.k > 0 && shape.c.k <= 32);
        check(record(shape.o) && typeof shape.o.k === "number" && Math.abs(shape.o.k) <= 128);
        cost *= shape.c.k + 1;
        break;
      case "rd": cost *= 2; break;
      case "fl": case "st": case "el": case "rc": case "tr": case "tm": case "pb": case "mm": break;
      default: check(false);
    }
    check(cost <= 64);
  }
  return cost;
}

export function parseStickerAnimation(text: string): LottieObject {
  check(text.length <= MAX_BYTES && (text.length <= MAX_BYTES / 3 || new TextEncoder().encode(text).length <= MAX_BYTES));
  const data: unknown = JSON.parse(text);
  check(record(data) && Array.isArray(data.layers) && data.layers.length > 0);
  check(data.v === undefined || typeof data.v === "string");
  for (const size of [data.w, data.h]) check(integer(size) && size > 0 && size <= 4096);
  check(typeof data.fr === "number" && data.fr >= 1 && data.fr <= 120);
  check(typeof data.ip === "number" && typeof data.op === "number" && data.op - data.ip >= 1 && data.op - data.ip <= data.fr * 30);
  const weights = new WeakMap<LottieObject, number>();
  check(inspect(data, weights) <= 180_000);

  const assets = new Map<string, unknown[]>();
  check(data.assets === undefined || Array.isArray(data.assets));
  for (const asset of data.assets ?? []) {
    check(record(asset) && typeof asset.id === "string" && asset.id && !assets.has(asset.id));
    check(Array.isArray(asset.layers) && !("p" in asset || "u" in asset || "e" in asset || "t" in asset || asset.xt));
    assets.set(asset.id, asset.layers);
  }

  const unused = new Set(assets.keys());
  const visiting = new Set<string>();
  let remainingLayers = 512, remainingNodes = 240_000, remainingMattes = 32;
  function composition(layers: unknown[]) {
    remainingLayers -= layers.length;
    check(remainingLayers >= 0 && visiting.size <= 16);
    const indexed = new Map<number, LottieObject>();
    for (const layer of layers) {
      check(record(layer) && record(layer.ks) && !("layers" in layer));
      if (layer.ind !== undefined) {
        check(integer(layer.ind) && !indexed.has(layer.ind));
        indexed.set(layer.ind, layer);
      }
      if (layer.parent !== undefined) check(integer(layer.parent) && integer(layer.ind));
      if (layer.masksProperties !== undefined || layer.hasMask) {
        check(Array.isArray(layer.masksProperties));
        for (const mask of layer.masksProperties) {
          check(record(mask));
          checkPath(mask.pt);
        }
      }
      check(layer.ty === 0 || layer.ty === 1 || layer.ty === 3 || layer.ty === 4);
      const weight = weights.get(layer);
      check(weight !== undefined);
      remainingNodes -= weight * (layer.ty === 4 ? shapeCost(layer.shapes) : 1);
      check(remainingNodes >= 0);
      if (layer.ty === 0) {
        const id = layer.refId;
        check(typeof id === "string" && !visiting.has(id));
        const children = assets.get(id);
        check(children);
        unused.delete(id);
        visiting.add(id);
        composition(children);
        visiting.delete(id);
      }
      if (layer.ty === 1) check(typeof layer.sc === "string" && /^#[\da-f]{6}$/i.test(layer.sc) && integer(layer.sw) && integer(layer.sh));
      if (layer.tt !== undefined && layer.tt !== 0) {
        remainingMattes--;
        check(integer(layer.tt) && layer.tt >= 1 && layer.tt <= 2 && integer(layer.ind) && remainingMattes >= 0);
        check(layer.tp === undefined || integer(layer.tp));
      }
    }
    for (const layer of indexed.values()) {
      for (const matte of [false, true]) {
        let current = layer;
        for (let depth = 0; ; depth++) {
          const ref = matte ? (current.tt ? current.tp ?? Number(current.ind) - 1 : undefined) : current.parent;
          if (ref === undefined) break;
          check(integer(ref) && depth < 64);
          const next = indexed.get(ref);
          check(next);
          current = next;
        }
      }
    }
  }
  composition(data.layers);
  for (const [id, layers] of assets) if (unused.has(id)) composition(layers);
  return data;
}

export async function loadStickerAnimation(src: string, signal: AbortSignal) {
  const response = await fetch(src, { signal, mode: "same-origin", credentials: "omit", redirect: "error" });
  check(response.ok && response.body);
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return parseStickerAnimation(text + decoder.decode());
      bytes += value.byteLength;
      check(bytes <= MAX_BYTES);
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
}
