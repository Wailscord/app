import { useCallback, useState, type ReactNode } from "react";
import { Button, Heading, Text } from "@/components/common";
import { cx } from "@/components/common/cx";
import { t, tx } from "@/i18n";
import { CheckmarkSmallBoldIcon, GiftIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useLightTheme } from "@/screens/AppShell/NitroPerkCard";
import { ShopPreview } from "@/screens/AppShell/ShopPreview";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import { applyShopProduct, COLLECTIBLES_APPLICATION_ID, fetchOwnedCollectibles, fetchShopProduct, type ShopProduct } from "@/stores/actions/shop";
import { useGiftPromotion } from "@/stores/marketing";
import { GameCommerceReceipt } from "@/views/gameProfile/commerce/Checkout";
import { giftCanReward, type GiftPlan, type Wrapping } from "./giftSale";

interface GiftReward { product: ShopProduct; owned: boolean }

function useGiftRewards(enabled: boolean): GiftReward[] {
  const key = useGiftPromotion()?.rewards.join() ?? "";
  const load = useCallback(async () => {
    const [owned, ...products] = await Promise.all([fetchOwnedCollectibles(), ...key.split(",").map((id) => fetchShopProduct(id).catch(() => undefined))]);
    return products.flatMap((product) => product ? [{ product, owned: owned.has(product.sku_id) }] : []);
  }, [key]);
  const { data } = useShopRequest(enabled && key ? load : null);
  return data?.some((reward) => !reward.owned) ? data : [];
}

export function useRewardStep(enabled: boolean, plan: GiftPlan | undefined, wrap: Wrapping, setWrap: (wrap: Wrapping) => void) {
  const [choosing, setChoosing] = useState(false);
  const offered = useGiftRewards(enabled), rewards = giftCanReward(plan) ? offered : [];
  const reward = rewards.find((item) => !item.owned && item.product.sku_id === wrap.rewardSkuId)?.product;
  function start() {
    if (!reward) setWrap({ ...wrap, rewardSkuId: rewards.find((item) => !item.owned)?.product.sku_id });
    setChoosing(true);
  }
  return { rewards, reward, choosing: choosing && rewards.length > 0, start, leave: () => setChoosing(false) };
}

export function GiftRewardBanner({ rewards }: { rewards: readonly GiftReward[] }) {
  const light = useLightTheme(), banner = useGiftPromotion()?.banner;
  const available = rewards.filter((reward) => !reward.owned).length;
  const art = light ? banner?.asset?.lightUrl : banner?.asset?.darkUrl;
  if (!banner || !available) return null;
  return <div className="giftRewardBanner">
    {art ? <img src={proxied(art)} alt="" /> : <GiftIcon size="lg" aria-hidden />}
    <div><Text variant="body-md/semibold">{t("sUvNeI", { count: 1 })}</Text>
      <Text variant="body-sm/normal" color="text-muted">{t("2h5M+X", { availableCount: available })}</Text></div>
  </div>;
}

export function RewardChoice({ rewards, value, onChange, onBack, onNext, busy, error }: {
  rewards: readonly GiftReward[]; value?: string; onChange(id: string): void; onBack(): void; onNext(): void; busy: boolean; error?: ReactNode;
}) {
  return <>
    <Heading variant="heading-lg/semibold">{t("OEtqpm")}</Heading>
    <Text variant="body-md/normal" color="text-muted">{t("h2nMp0")}</Text>
    <div className="giftRewards" role="radiogroup" aria-label={t("OEtqpm")}>{rewards.map(({ product, owned }) => <button key={product.sku_id} type="button" role="radio"
      className={cx("giftReward wc-focus-ring", value === product.sku_id && "chosen")} aria-checked={value === product.sku_id} disabled={owned || busy} onClick={() => onChange(product.sku_id)}>
      <span className="giftRewardArt"><ShopPreview product={product} />{owned && <CheckmarkSmallBoldIcon size="lg" aria-hidden />}</span>
      <Text tag="span" variant="heading-sm/semibold">{product.name}</Text>
      <Text tag="span" variant="body-sm/normal" color="text-muted">{t(owned ? "6cfuDj" : "QQsaCc")}</Text>
    </button>)}</div>
    {error && <div role="alert">{error}</div>}
    <div className="giftButtons"><Button variant="secondary" disabled={busy} onClick={onBack}>{t("13/7kX")}</Button>
      <Button submitting={busy} disabled={!value} onClick={onNext}>{t("PDTjLN")}</Button></div>
  </>;
}

export function SelectedReward({ product }: { product: ShopProduct }) {
  return <div className="giftSelectedReward"><span className="giftRewardArt"><ShopPreview product={product} /></span>
    <div><Text variant="body-sm/medium" color="text-muted">{tx("XWo+Bp", { count: 1 })}</Text><Text variant="body-md/semibold">{product.name}</Text></div></div>;
}

export function CollectReward({ skuId }: { skuId: string }) {
  const [open, setOpen] = useState(false);
  const { data: product } = useShopRequest(useCallback(async () => (await fetchOwnedCollectibles()).has(skuId) ? fetchShopProduct(skuId) : undefined, [skuId]));
  if (!product) return null;
  return <><Text variant="body-md/semibold">{tx("1fYyf4", { count: 1 })}</Text><Text variant="body-sm/normal" color="text-muted">{product.name}</Text>
    <Button fullWidth onClick={() => setOpen(true)}>{t("o18gVZ", { count: 1 })}</Button>
    {open && <GameCommerceReceipt applicationId={COLLECTIBLES_APPLICATION_ID} skuId={skuId} applicationName="" itemName={product.name} catalog="collectibles" product={product}
      onUse={() => applyShopProduct(skuId)} onClose={() => setOpen(false)} />}</>;
}
