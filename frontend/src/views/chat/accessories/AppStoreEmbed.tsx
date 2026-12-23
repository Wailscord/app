import { Button, Text } from "@/components/common";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { t } from "@/i18n";
import { ServerIcon, ShopIcon, UserIcon } from "@/icons";
import { getPublicActivity } from "@/stores/applications";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { useUserStore } from "@/stores/user";
import { openAppStore } from "@/views/discoverApps/actions";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { CopyStoreLink, productLabel, useCurrentProduct } from "@/views/discoverApps/Products";
import { previewPlan, storePreview, useStoreBadge } from "@/views/discoverApps/storePreviews";
import "./appStoreEmbed.css";

interface Props { app: DirectoryApplication; guildId?: string; skuId?: string; allowAdult: boolean }

function summary(subCount: number, itemCount: number) {
  if (subCount && itemCount) return t("jA648+", { subCount, itemCount });
  if (subCount) return t("GSfibA", { count: subCount });
  if (itemCount) return t("j7Go5A", { count: itemCount });
  return t("rMA98g");
}

export function AppStoreEmbed({ app, skuId, guildId, allowAdult }: Props) {
  const owner = useUserStore((state) => state.authSession);
  const sandbox = useApplicationTestMode(() => isApplicationInTestMode(app.id));
  const { data } = storePreview.useResult(app.id, allowAdult);
  const row = skuId && data ? data.items.find((item) => item.sku.id === skuId) ?? data.plans.find((item) => item.sku.id === skuId) : undefined;
  const { data: plan } = previewPlan.useResultWhen(!!row?.scope, skuId ?? "");
  const badge = useStoreBadge(app.id, skuId);
  const known = row && badge?.listingId === row.listingId ? badge : undefined;
  const product = useCurrentProduct(row && { ...row, state: known?.state ?? row.state, plan: known?.plan ?? plan, ownership: known?.ownership });
  if (!owner || skuId && !row) return null;
  const current = () => useUserStore.getState().authSession === owner && getPublicActivity(app.id) === app;
  const open = () => { if (current()) openAppStore(app, { guildId }); };
  function select(purchase: boolean) {
    if (!product || !current() || sandbox !== isApplicationInTestMode(app.id)) return;
    openAppStore(app, { guildId, selection: { product, purchase, authorization: useApplicationTestMode.getState().authorizationGeneration } });
  }
  const title = product ? product.sku.name : t("XDRjs5", { appName: app.name });
  const Scope = product?.scope === "guild" ? ServerIcon : UserIcon;
  const description = !product ? summary(data?.plans.length ?? 0, data?.items.length ?? 0) : product.scope ?
    <><Scope size="custom" width={12} height={12} /> {t(product.scope === "guild" ? "NRC3ar" : "wnifjC")}</> : product.description;
  const missingPlan = product?.scope && !product.plan;
  return <article className="appStoreEmbed">
    <header><ShopIcon size="xxs" /><Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{app.name}</Text>
      <CopyStoreLink appId={app.id} /></header>
    <div>
      <div className="appStoreEmbedInfo">
        <button className="wc-focus-ring" aria-label={`${t("kRvlKJ")}: ${app.name}`} onClick={open}><AppIcon app={app} size={44} /></button>
        <div><Text variant="heading-sm/semibold">{title}</Text>
          {description && <Text variant="heading-sm/medium" color="text-muted" lineClamp={1}>{description}</Text>}
        </div>
      </div>
      {product ? <div className="appStoreEmbedActions">
        <Button variant="secondary" onClick={() => select(false)}>{t("DXYfjO")}</Button>
        <Button disabled={product.state !== "available" || !!product.scope && sandbox} icon={missingPlan ? undefined : ShopIcon}
          onClick={() => select(!missingPlan)}>{missingPlan ? t("uuzaAK") : productLabel(product)}</Button>
      </div> : <Button onClick={open}>{t("kRvlKJ")}</Button>}
    </div>
  </article>;
}
