import { useCallback, useEffect, useState } from "react";
import { Anchor, Button, Heading, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { t, tx } from "@/i18n";
import { ClockIcon, NitroWheelIcon } from "@/icons";
import { navigate } from "@/router";
import { api } from "@/stores/actions/messages";
import { shopImage, type ShopBlock } from "@/stores/actions/shop";
import { useCurrentUser } from "@/stores/user";
import { storeAssetURL } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { ProductCard, ProductDialog, type ProductSelection } from "@/views/gameProfile/commerce";
import { loadCommerceListing, useCommerceStore, useGameStorefront } from "@/views/gameProfile/commerce/store";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { useShopRequest } from "./useShopRequest";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

function timeLeft(left: number) {
  if (left <= 0) return undefined;
  if (left >= DAY) return t("BXpdIg", { days: Math.floor(left / DAY) });
  if (left >= HOUR) return t("PPaJSw", { hours: Math.floor(left / HOUR) });
  return t("7Z+aIf", { minutes: Math.max(1, Math.floor(left / MINUTE)) });
}

function PartnerAction({ applicationId, kind }: { applicationId: string; kind: ShopBlock["cta_type"] }) {
  const nitro = useCurrentUser()?.premium_type === 2;
  const load = useCallback((signal: AbortSignal) =>
    api<{ name: string }>("GET", `/applications/${applicationId}/public`, undefined, { with_guild: ["false"] }, undefined, signal), [applicationId]);
  const { data } = useShopRequest(kind === "none" ? null : load);
  if (kind === "none") return null;
  if (kind === "nitro" && !nitro) return <Button size="small" variant="expressive" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("pj0XBN")}</Button>;
  return <Button size="small" variant="overlay-primary" onClick={() => navigate(`/shop?tab=game-shops&applicationId=${applicationId}`)}>
    {data ? t("8OFeFD", { applicationName: data.name }) : t("apFNLU")}</Button>;
}

export function PartnerBlock({ block, applicationId }: { block: ShopBlock; applicationId: string }) {
  const { resource } = useGameStorefront(applicationId);
  const listings = useCommerceStore((state) => state.listings);
  useCommerceStore((state) => state.v);
  const [selection, setSelection] = useState<ProductSelection>();
  const end = block.end_time ? Date.parse(block.end_time) : NaN;
  const ids = (block.sku_ids ?? []).filter(snowflake), key = ids.join();
  useDeadline(Number.isFinite(end) ? end : Infinity);
  useEffect(() => {
    for (const id of key ? key.split(",") : []) loadCommerceListing(applicationId, id).catch(() => { });
  }, [applicationId, key]);
  const storefront = resource?.value;
  const shown = ids.filter((id) => listings.get(id)?.sku.application_id === applicationId);
  if (!storefront || !shown.length) return null;
  const colors = block.gradient_colors ?? [], background = shopImage(block.background_image_url);
  const logo = shopImage(block.logo_url) ?? storeAssetURL(applicationId, storefront.logo_asset_id, 256), left = Number.isFinite(end) ? timeLeft(end - Date.now()) : undefined;
  return <section className="shopPartner theme-dark" data-single={shown.length === 1 || undefined}
    style={colors.length ? { backgroundImage: `linear-gradient(${block.gradient_angle ?? 0}deg, ${colors.length === 1 ? [...colors, ...colors].join(", ") : colors.join(", ")})` } : undefined}>
    {background && <img className="shopPartner-art" src={background} alt="" />}
    <div className="shopPartner-copy">
      {logo && <img className="shopPartner-logo" src={logo} alt="" />}
      <div>
        <Heading level={2} variant={block.subheader_text ? "heading-xl/semibold" : "heading-lg/medium"} color="text-overlay-light">{block.header_text}</Heading>
        {block.subheader_text && <Text variant="body-lg/normal" color="text-overlay-light">{block.subheader_text}</Text>}
      </div>
      <div className="shopPartner-meta">
        <PartnerAction applicationId={applicationId} kind={block.cta_type} />
        {left && <span className="shopPartner-time"><ClockIcon size="xs" /><Text tag="span" variant="body-xs/medium" color="none">{left}</Text></span>}
        {block.terms_url && <Text variant="body-sm/medium">{tx("mYS7uY", { helpCenterLink: block.terms_url,
          $link: (children, linkKey, href) => <Anchor key={linkKey} href={href}>{children}</Anchor> })}</Text>}
      </div>
    </div>
    <div className="shopPartner-items" role="group" aria-label={t("kocF+6")}>
      {shown.map((skuId) => <ProductCard key={skuId} storefront={storefront} skuId={skuId} onOpen={(id, action) => setSelection({ skuId: id, action })} />)}
    </div>
    {selection && <ProductDialog storefront={storefront} selection={selection} select={setSelection} />}
  </section>;
}
