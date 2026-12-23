import { Kind, shopImage, type ShopItem } from "@/stores/actions/shop";
import { snowflake } from "@/utils/snowflake";

export function effectPlayback(item: ShopItem, focused: boolean, reduced: boolean, autoPlay: boolean, hovering: boolean) {
  const { animationType = 0 } = item;
  if (item.type !== Kind.effect || !snowflake(item.sku_id) || ![0, 1, 2].includes(animationType)) return "hidden";
  if (!focused && animationType === 2) return "hidden";
  return !focused || reduced || (!autoPlay && !hovering) ? "still" : "animate";
}

const asset = /^(?:https:\/\/(?:discord\.com|cdn\.discordapp\.com|media\.discordapp\.net))?\/assets\//;
const collectible = /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/media\/v1\/collectibles-shop\/([^/]+)\//;
const file = /^(?:[\w-](?:[\w.-]|%20)*\/)*[\w-](?:[\w.-]|%20)*(?:\?[\w.-]+=[\w.-]+(?:&[\w.-]+=[\w.-]+)*)?$/;

export function effectSource(value: unknown) {
  if (typeof value !== "string" || value.length > 2048) return;
  const prefix = asset.exec(value) ?? collectible.exec(value);
  if (!prefix || (prefix[1] !== undefined && !snowflake(prefix[1])) || !file.test(value.slice(prefix[0].length))) return;
  return shopImage(value);
}

export interface EffectLayer {
  src: string;
  zIndex: number;
  x: number;
  y: number;
  start: number;
  duration: number;
  loop: boolean;
  loopDelay: number;
}

function milliseconds(n: number) {
  return Number.isInteger(n) && n >= 0 && n <= 0x7fffffff;
}

export function effectLayers(effects: ShopItem["effects"], random: number) {
  const layers: EffectLayer[] = [];
  if (!Array.isArray(effects) || effects.length > 32) return layers;
  let count = Infinity;
  for (const layer of effects) {
    const options = layer?.randomizedSources;
    if (Array.isArray(options) && options.length) count = Math.min(count, options.length);
  }
  const index = count === Infinity ? 0 : Math.floor(random * count);
  for (const layer of effects) {
    if (!layer) continue;
    const { start = 0, duration = 0, loop = false, loopDelay = 0, position, zIndex = 0, randomizedSources: options } = layer;
    if (!milliseconds(start) || !milliseconds(duration) || !milliseconds(loopDelay) || typeof loop !== "boolean") continue;
    if (!duration && (!loop || loopDelay)) continue;
    if (position != null && (typeof position !== "object" || Array.isArray(position))) continue;
    const { x = 0, y = 0 } = position ?? {};
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !Number.isSafeInteger(zIndex)) continue;
    if (options != null && !Array.isArray(options)) continue;
    const src = effectSource(options?.length ? options[index]?.src : layer.src);
    if (src) layers.push({ src, zIndex, x, y, start, duration, loop, loopDelay });
  }
  return layers.sort((a, b) => a.zIndex - b.zIndex);
}

export function effectFrame(layers: readonly EffectLayer[], time: number) {
  const visible: { layer: EffectLayer; key: string }[] = [];
  let next = Infinity;
  for (const [index, layer] of layers.entries()) {
    const { start, duration, loop, loopDelay } = layer;
    if (time < start) {
      next = Math.min(next, start);
      continue;
    }
    let iteration = 0;
    if (!loop || loopDelay > 0) {
      const period = duration + loopDelay;
      if (loop) iteration = Math.floor((time - start) / period);
      const from = start + iteration * period;
      if (time > from + duration) {
        if (loop) next = Math.min(next, from + period);
        continue;
      }
      next = Math.min(next, from + duration + 1);
    }
    visible.push({ layer, key: `${index}:${iteration}` });
  }
  return { visible, next };
}
