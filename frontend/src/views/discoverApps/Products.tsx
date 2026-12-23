import { Button, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { Guild } from "@/discord/types";
import { getLocale, t } from "@/i18n";
import { BadgeIcon, LinkIcon, ServerIcon, TicketIcon, UserIcon } from "@/icons";
import { guildIconURL, storeAssetURL } from "@/utils/cdn";
import { billingMoney, planRate } from "@/views/billing/data";
import { copyText } from "@/views/menus/shared";
import { nextGrantChange, productStateAt, type DirectoryProduct } from "./storeData";

export function useCurrentProduct(row: DirectoryProduct): DirectoryProduct;
export function useCurrentProduct(row?: DirectoryProduct): DirectoryProduct | undefined;
export function useCurrentProduct(row?: DirectoryProduct) {
  const now = Date.now();
  useDeadline(nextGrantChange(row?.ownership, now));
  if (!row?.ownership) return row;
  const state = productStateAt(row, now);
  return state === row.state ? row : { ...row, state };
}

export function CopyStoreLink({ appId, skuId }: { appId: string; skuId?: string }) {
  return <Button variant="icon-only" aria-label={t("WqhZss")} icon={LinkIcon}
    onClick={() => copyText(`https://discord.com/discovery/applications/${appId}/store${skuId ? `/${skuId}` : ""}`, t("L/PwZf"))} />;
}

function imageURL(appId: string, assetId: string | undefined, size: number, mime?: string) {
  if (mime && !mime.startsWith("image/")) return;
  return storeAssetURL(appId, assetId, size, mime === "image/gif" ? "gif" : "webp");
}

function Benefits({ row, expanded, subtitle }: { row: DirectoryProduct; expanded?: boolean; subtitle?: boolean }) {
  const { benefits, sku } = row;
  if (!benefits?.length) return null;
  const limit = expanded ? benefits.length : subtitle ? 4 : 5;
  return <div className="apps-benefits">
    <Text variant="body-sm/medium">{t("STOREFRONT_BENEFITS_TITLE")}</Text>
    {(expanded ? benefits : benefits.slice(0, limit)).map(({ id, icon, name, description }) => {
      const image = icon?.type === 1 && imageURL(sku.application_id, icon.store_asset_id, 24);
      return <div key={id} className="apps-benefit">
        <span aria-hidden>{image ? <img src={image} alt="" loading="lazy" /> : icon?.type === 2 ? icon.emoji : null}</span>
        <div>
          {expanded && <Text variant="body-md/semibold" color="text-strong">{name}</Text>}
          <Text variant="body-sm/normal">{expanded ? description : name}</Text>
        </div>
      </div>;
    })}
    {benefits.length > limit && <Text variant="body-md/semibold" color="text-subtle">{t("STOREFRONT_MORE_BENEFITS", { count: benefits.length - limit })}</Text>}
  </div>;
}

function availability(row: DirectoryProduct) {
  return row.sku.type === 2 ? t(row.state === "acquired" ? "bm82mm" : "6gprwf") : undefined;
}

export function productLabel(row: DirectoryProduct, priceOnly = false) {
  const { state, plan, sku } = row;
  if (state === "acquired") return t("6cfuDj");
  if (state === "unavailable") return t("DLAKbi");
  if (plan) {
    const rate = planRate(plan);
    if (priceOnly && state === "available") return rate;
    return t(state === "upcoming" ? "k1ew5N" : state === "current" ? "Hs3Y+I" : "i4T8vz", { rate });
  }
  if (!sku.price) return t("DLAKbi");
  const price = billingMoney(sku.price.amount, sku.price.currency);
  return priceOnly ? price : t("Xp5WTn", { price });
}

function ChangeDate({ row }: { row: DirectoryProduct }) {
  if (row.changeAt == null) return null;
  const date = new Intl.DateTimeFormat(getLocale(), { month: "short", day: "numeric" }).format(row.changeAt);
  return <Text variant="body-sm/normal">{t(row.state === "current" ? "EV2lZz" : "2w6+NN", { date })}</Text>;
}

function ServerSubscribed({ guild }: { guild: Guild }) {
  const src = guildIconURL(guild, 32);
  return <Text className="apps-serverSubscribed" variant="body-sm/normal">
    {src ? <img alt={guild.name} src={src} width={20} height={20} /> : <ServerIcon size="sm" aria-label={guild.name} />}
    {t("l8ufqL")}
  </Text>;
}

export function ProductCard({ row: source, details, purchase, subscribedServer }: {
  row: DirectoryProduct; details(id: string): void; purchase?(row: DirectoryProduct): void; subscribedServer?: Guild;
}) {
  const row = useCurrentProduct(source);
  const { title, sku, image, scope, description } = row;
  const src = imageURL(sku.application_id, image?.id, 256, image?.mime_type);
  const open = () => details(sku.id);
  const heading = <Text variant={scope ? "heading-lg/semibold" : "body-md/semibold"} color="text-strong">
    <button type="button" className="apps-productTitle wc-focus-ring" onClick={open} aria-label={`${t("FdGl5A")}: ${title}`}>{title}</button>
  </Text>;
  const action = purchase || row.state !== "available" ?
    <Button disabled={row.state !== "available"} onClick={() => purchase?.(row)}>{productLabel(row)}</Button> :
    <Text variant="body-md/semibold">{productLabel(row, true)}</Text>;
  const summary = description && <Text className="apps-productSummary" lineClamp={2} color={scope ? "text-default" : "text-muted"}
    variant={scope ? "body-sm/medium" : "body-sm/normal"}>{description}</Text>;
  if (scope) return <article className="apps-product apps-plan">
    <div className="apps-planBody">
      {heading}
      <div className="apps-planImage">{src ? <img src={src} alt="" loading="lazy" /> : <BadgeIcon size="custom" width={48} height={48} />}</div>
      {action}
      {row.changeAt != null ? <ChangeDate row={row} /> : subscribedServer && <ServerSubscribed guild={subscribedServer} />}
      {summary}
    </div>
    <Benefits row={row} subtitle={row.changeAt != null || !!subscribedServer} />
  </article>;
  return <article className="apps-product apps-item">
    <div className="apps-itemImage">{src ? <img src={src} alt="" loading="lazy" /> : <TicketIcon size="custom" width={80} height={80} color="white" />}</div>
    <div className="apps-itemBody">{heading}{summary}</div>
    <div className="apps-itemAction">
      <Text variant="body-sm/normal">{availability(row)}</Text>{action}
    </div>
  </article>;
}

export function ProductDetails({ row }: { row: DirectoryProduct }) {
  const { sku, image, scope, plan, title, description } = row;
  const src = imageURL(sku.application_id, image?.id, 256, image?.mime_type);
  const Fallback = scope ? BadgeIcon : TicketIcon;
  const Scope = scope === "guild" ? ServerIcon : UserIcon;
  const tag = scope ? t(scope === "guild" ? "STOREFRONT_SERVER_SUBSCRIPTION" : "STOREFRONT_USER_SUBSCRIPTION") : availability(row);
  return <div className="apps-productDetail">
    <div className="apps-productHero">
      {src ? <><div style={{ backgroundImage: `url("${src}")` }} /><img src={src} alt="" /></>
        : <Fallback size="custom" color="var(--text-muted)" width={96} height={96} />}
    </div>
    <div className="apps-productInfo">
      {tag && <div className="apps-productTag">{scope && <Scope size="xxs" />}<Text variant="body-sm/medium" color="text-strong">{tag}</Text></div>}
      <Text variant="heading-xl/semibold" color="text-strong">{plan?.name || title}</Text>
      {description && <Text variant="body-md/normal" className="apps-productDescription">{description}</Text>}
      <ChangeDate row={row} />
      <Benefits row={row} expanded />
    </div>
  </div>;
}
