import { useEffect, useState } from "react";
import type { DisplayNameStyles } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import type { WearKind } from "@/stores/actions/profileInventory";
import { fetchShopProduct, itemImage } from "@/stores/actions/shop";
import { validNameStyle } from "@/utils/displayNameOptions";
import { rgbHex } from "@/utils/profileColors";
import { effectLabels, fontLabels } from "../look";

export const inherited = (value: string) => t("7Q/ajl", { value });

export function imageValue(field: "avatar" | "banner", draft: string | null | undefined, saved: unknown, description?: string) {
  if (draft === null || draft === undefined && saved == null) return t("3Xph0/");
  if (draft) return description ?? t(field === "avatar" ? "cqdtrR" : "keN7ib");
  return t(field === "avatar" ? "16GpW/" : "keN7ib");
}

export function nameStyleValue(style: DisplayNameStyles | null | undefined) {
  if (!validNameStyle(style)) return t("3Xph0/");
  return t("Igwax6", { fontName: t(fontLabels[style.font_id]), effectName: t(effectLabels[style.effect_id]), colors: style.colors.map(rgbHex).join(", ") });
}

const loading: Record<WearKind, [pending: MessageKey, current: MessageKey]> = {
  0: ["SZPJG4", "K77yQe"], 1: ["1M4m8w", "+Du7ua"], 2: ["mo1Huz", "s9kNKK"], 3: ["yFeGB5", "2kAxKM"],
};

export function wearValue(kind: WearKind, name: string | undefined, pending: boolean) {
  return name || t(loading[kind][pending ? 0 : 1]);
}

interface Product { sku: string; name: string; image?: string }

export function useCollectible(kind: WearKind, sku: string | null | undefined) {
  const [product, setProduct] = useState<Product>();
  useEffect(() => {
    if (!sku) return;
    let mounted = true;
    void fetchShopProduct(sku).then(({ name, items }) => {
      const item = items?.find(({ type }) => type === kind);
      if (mounted) setProduct({ sku, name, image: item && itemImage(item, false) });
    }, () => undefined);
    return () => { mounted = false; };
  }, [kind, sku]);
  return product && product.sku === sku ? product : undefined;
}
