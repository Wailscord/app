import type { ShopItem } from "@/stores/actions/shop";
import { snowflake } from "@/utils/snowflake";

const layerId = /^[a-zA-Z0-9_-]{1,128}$/;

export function profileFrameStyle(item: ShopItem) {
  const { inner_width: width, overflow_horizontal: horizontal = 0, overflow_top: top = 0, overflow_bottom: bottom = 0 } = item;
  if (width == null || !Number.isSafeInteger(width) || width <= 0) return;
  for (const value of [horizontal, top, bottom]) {
    if (!Number.isSafeInteger(value) || value < 0 || value > width) return;
  }
  return {
    "--custom-profile-frame-container-width": width,
    "--custom-profile-frame-overflow-horizontal": horizontal,
    "--custom-profile-frame-overflow-top": top,
    "--custom-profile-frame-overflow-bottom": bottom,
  };
}

export function frameInsets(item: ShopItem, width: number): { top: number; bottom: number; side: number } | undefined {
  if (!Number.isFinite(width) || width <= 0) return;
  const style = profileFrameStyle(item);
  if (!style) return;
  const scale = width / style["--custom-profile-frame-container-width"];
  return {
    top: style["--custom-profile-frame-overflow-top"] * scale,
    bottom: style["--custom-profile-frame-overflow-bottom"] * scale,
    side: style["--custom-profile-frame-overflow-horizontal"] * scale,
  };
}

export function profileFrameLayout(item: ShopItem, modal: boolean) {
  const style = profileFrameStyle(item);
  if (!style || !snowflake(item.sku_id) || !Array.isArray(item.layers) || item.layers.length > 32) return;
  const seen = new Set<string>();
  const layers = item.layers.filter((layer) => {
    if (!layer || typeof layer.id !== "string" || !layerId.test(layer.id) || seen.has(layer.id)) return false;
    const { type, anchor, order } = layer;
    if (type !== "staple" && type !== "rail" && type !== "border") return false;
    if (anchor !== "top" && anchor !== "bottom" && anchor !== "center") return false;
    if (order !== "front" && order !== "back") return false;
    if (modal && type === "staple" && anchor === "bottom") return false;
    seen.add(layer.id);
    return true;
  });
  if (layers.length) return { style, layers };
}

export function borderCopies(image: Pick<HTMLImageElement, "naturalWidth" | "naturalHeight">, size?: { width: number; height: number }) {
  if (!size || !image.naturalWidth || !image.naturalHeight || !size.width) return 5;
  const tileHeight = size.width * (image.naturalHeight / image.naturalWidth);
  return Math.ceil(size.height / tileHeight) + 1;
}
