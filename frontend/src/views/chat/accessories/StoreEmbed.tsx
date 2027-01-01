import { useCallback, useState, type ReactNode } from "react";
import { Button } from "@/components/common";
import { t } from "@/i18n";
import { navigate } from "@/router";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import { api } from "@/stores/actions/messages";
import { storeAssetURL } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { billingMoney } from "@/views/billing/data";
import type { Embed } from "@/discord/types";
import { StorePreview } from "./StorePreview";
import { StoreTile } from "./StoreTile";

interface Price { amount: number; currency: string; sale_amount?: number | null; sale_percentage?: number | null }
interface StoreSKU {
  id: string; application_id: string; name: string; flags: number; premium?: boolean; product_line?: number; exclusive?: boolean; price?: Price | null;
  external_purchase_url?: string | null; preorder_release_at?: string | null; preorder_approximate_release_date?: string | null;
}
interface Listing { sku: StoreSKU; tagline?: string | null; thumbnail?: { id: string } | null; preview_video?: { id: string; mime_type?: string } | null }

const AVAILABLE = 4, NITRO_LINE = 1;
const winners = new Set(["500428425362931713", "451550535720501248", "471376328319303681", "466696214818193408"]);
const link = /^https?:\/\/(?:(?:canary|ptb|www)\.)?discord(?:app)?\.com\/store\/skus\/(\d+)/;

export function storeSku(embed: Embed) {
  if (embed.type !== "article" || embed.provider?.name !== "Discord") return;
  const id = link.exec(embed.url ?? "")?.[1];
  return snowflake(id) ? id : undefined;
}

export function storePrice({ flags, price, external_purchase_url }: StoreSKU): string {
  if (!(flags & AVAILABLE) && !external_purchase_url) return t("RWouSQ");
  if (!price) return t("RWouSQ");
  const amount = price.sale_amount ?? price.amount;
  return amount > 0 ? billingMoney(amount, price.currency) : t("QQsaCc");
}

export function StoreEmbed({ skuId, children }: { skuId: string; children: ReactNode }) {
  const load = useCallback((signal: AbortSignal) => api<Listing>("GET", `/store/published-listings/skus/${skuId}`, undefined, undefined, undefined, signal), [skuId]);
  const { data } = useShopRequest(load);
  const [hovered, setHovered] = useState(false);
  if (!data?.sku) return children;
  const { sku, tagline, thumbnail, preview_video: preview } = data, art = storeAssetURL(sku.application_id, thumbnail?.id, 600), sale = sku.price?.sale_percentage;
  const award = sku.exclusive ? t("8IfYqa") : winners.has(sku.id) ? t("14lP0W") : undefined;
  const video = sku.product_line === NITRO_LINE ? storeAssetURL(sku.application_id, preview?.id, undefined, "mp4") : undefined;
  return <div className="storeTiles"><StoreTile title={sku.name} body={tagline} onHover={video ? setHovered : undefined} inspect={sku.product_line === NITRO_LINE ? () => navigate("/store") : undefined}
    media={(art || video) && <>{video ? <StorePreview video={video} poster={art} playing={hovered} /> : <img className="storeTileCover" src={art} alt="" />}{award && <span className="storeTileAward" data-hidden={!!video && hovered}>{award}</span>}</>}
    actions={<>
      <Button size="small" variant="success" onClick={() => navigate("/store")}>{t("W+NB90")}</Button>
      {!sku.premium && <span className="storeTilePrice">
        {!!sale && sku.price && <><span>-{sale}%</span><s>{billingMoney(sku.price.amount, sku.price.currency)}</s></>}<span>{storePrice(sku)}</span>
      </span>}
    </>} /></div>;
}
