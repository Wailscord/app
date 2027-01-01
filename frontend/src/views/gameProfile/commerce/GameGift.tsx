import { useState } from "react";
import { Text, TextButton } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t } from "@/i18n";
import { navigate } from "@/router";
import { GiftStep } from "@/screens/AppShell/shopCheckout/GiftCustomization";
import { storeAssetURL } from "@/utils/cdn";
import { billingMoney } from "@/views/billing/data";
import { GiftEffects } from "@/views/billing/gifting/GiftOptions";
import "@/views/billing/gifting/nitroGift.css";
import { GameCommerceCheckout } from "./Checkout";
import { pendingGamePurchase, storefrontPrice, type CommerceSKU, type Effects, type GiftDelivery, type StorefrontPricing } from "./data";

interface Props { applicationId: string; sku: CommerceSKU; pricing?: StorefrontPricing; recipientId?: string; onClose(): void }

function Item({ applicationId, sku, pricing, onClose }: Omit<Props, "recipientId">) {
  const own = storefrontPrice(pricing, sku), price = storefrontPrice(pricing, sku, true) ?? own;
  const art = storeAssetURL(applicationId, sku.tenant_metadata?.social_layer?.card_image_asset_id ?? sku.thumbnail_asset_id, 128);
  return <>
    <div className="shopGiftItem">
      <Text variant="body-md/medium" color="text-strong">{t("PpoJzt")}</Text>
      <div className="shopGiftTile">
        <div className="shopGiftArt">{art && <img src={art} alt="" />}</div>
        <div className="shopGiftName"><Text variant="body-md/semibold">{sku.name}</Text></div>
        {price && <Text tag="span" variant="body-md/semibold">{billingMoney(price.amount, price.currency)}</Text>}
      </div>
    </div>
    {(own?.amount !== price?.amount || own?.currency !== price?.currency) && <InlineNotice type="info">{t("lORYb6")}</InlineNotice>}
    <TextButton textVariant="body-sm/medium" className="shopGiftView" onClick={() => {
      onClose();
      navigate(`/shop?tab=game-shops&applicationId=${applicationId}&skuId=${sku.id}`);
    }}>{t("ImioFL")}</TextButton>
  </>;
}

export function GameGift(props: Props) {
  const { applicationId, sku, recipientId, onClose } = props;
  const [delivery, setDelivery] = useState<GiftDelivery>(), [effects, setEffects] = useState<Effects>({});
  if (!delivery && !pendingGamePurchase(applicationId, sku.id)) {
    return <GiftStep recipientId={recipientId} onContinue={(gift) => setDelivery({ ...gift, ...effects })} onClose={onClose}
      item={() => <><GiftEffects value={effects} change={setEffects} /><Item {...props} /></>} />;
  }
  return <GameCommerceCheckout applicationId={applicationId} skuId={sku.id} gift giftRecipientId={recipientId} delivery={delivery} onClose={onClose} />;
}
