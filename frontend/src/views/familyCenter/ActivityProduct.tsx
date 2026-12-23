import { Text } from "@/components/common";
import { BoostGemIcon, NitroWheelIcon, ShopIcon } from "@/icons";
import { t } from "@/i18n";
import type { MessageKey } from "@/i18n/keys";
import { itemImage, Kind, shopImage, type ShopProduct } from "@/stores/actions/shop";
import { useFamilyCenter } from "@/stores/familyCenter";
import { avatarDecorationURL } from "@/utils";
import { boostPlanIds, boostPlanNameKey } from "@/views/guildSpace/boosts/policy";

const nitroPlans: Readonly<Record<string, MessageKey>> = {
  "978380692553465866": "0efVPy", "1024422698568122368": "eoVuBn",
  "511651871736201216": "7O6qSq", "511651876987469824": "Md5xbi",
  "511651880837840896": "FKYNC6", "511651885459963904": "cfu/5d",
  "642251038925127690": "wCbINr", "944037208325619722": "e3/ArU",
  "511651856145973248": "PD6k79", "511651860671627264": "LtJgTC",
};
function planName(id: string) {
  if (boostPlanIds[id]) return t(boostPlanNameKey(id));
  if (id === "1432523012455792640") return t("8bPDtb", { premiumGroupProductName: t("aFBQ3d") });
  const key = nitroPlans[id];
  return key && t(key);
}

const kinds: Readonly<Record<number, MessageKey>> = {
  [Kind.decoration]: "obi47v", [Kind.effect]: "RX8BMR", [Kind.nameplate]: "nNGEHk", [Kind.bundle]: "VS1fKo", [Kind.frame]: "JiIY1l",
};

function ProductIcon({ product, plan }: { product?: ShopProduct; plan?: string }) {
  if (plan) {
    const Icon = boostPlanIds[plan] ? BoostGemIcon : NitroWheelIcon;
    return <div className="familyProductIcon"><Icon size="custom" width={20} height={20} /></div>;
  }
  const item = product?.items?.[0];
  if (product && item) {
    if (product.type === Kind.frame && item.layers?.length) return <div className="familyProductFrame">
      {item.layers.map(({ id }) => <img alt="" key={id} src={itemImage(item, false, id)} />)}
    </div>;
    if (product.type === Kind.decoration || product.type === Kind.effect || product.type === Kind.nameplate) {
      const src = product.type === Kind.decoration ? avatarDecorationURL(item.asset, 40, true) ?? itemImage(item, false) :
        product.type === Kind.effect ? shopImage(item.thumbnailPreviewSrc) : itemImage(item, false);
      if (src) return <img alt="" width={40} height={40} src={src} className={product.type === Kind.nameplate ? "familyProductNameplate" : undefined} />;
    }
  }
  return <div className="familyProductIcon"><ShopIcon /></div>;
}

interface ActivityProductProps {
  item: { sku_id?: string; subscription_plan_id?: string };
  detail: string;
  purchase?: boolean;
}
export function ActivityProduct({ item, detail, purchase }: ActivityProductProps) {
  const { sku_id: sku, subscription_plan_id: plan } = item;
  const product = useFamilyCenter((s) => sku ? s.products.get(sku) : undefined);
  const name = product?.name ?? (plan && planName(plan));
  if (!name) return null;
  const kind = purchase && product ? kinds[product.type] : undefined;
  return <div className="familyActivityRow familyProductRow"><ProductIcon product={product} plan={plan} /><div>
    <Text variant="body-md/semibold">{kind ? `${name} \u2022 ${t(kind)}` : name}</Text>
    <Text variant="body-sm/medium" color="text-subtle">{detail}</Text>
  </div></div>;
}
