import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, Spinner, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { navigate } from "@/router";
import { GameItemStatus, skuName, supportURL, type Receipt } from "@/stores/actions/billingHistory";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { useGuild, useRole } from "@/stores/guild";
import { userName } from "@/utils/names";
import { billingError } from "@/views/billing/data";
import { loadServerProduct, serverShopFeatures, type GuildProduct } from "@/views/serverShop/data";
import { ProductDownload, ProductRole } from "@/views/serverShop/ProductBenefits";
import { useSettingsNavigation } from "./navigation";
import { closeSettings } from "./store";

export interface Listing { guildId: string; listingId: string }

export function useListing(account: string, listing: Listing | undefined): GuildProduct | null | undefined {
  const guildId = listing?.guildId, listingId = listing?.listingId;
  const [product, setProduct] = useState<GuildProduct | null>();
  useEffect(() => {
    if (!guildId || !listingId) return;
    const controller = new AbortController();
    loadServerProduct(guildId, listingId, account, controller.signal).then(setProduct, () => { if (!controller.signal.aborted) setProduct(null); });
    return () => controller.abort();
  }, [account, guildId, listingId]);
  return product;
}

function productType(product: GuildProduct): string | undefined {
  const files = product.attachments_count > 0;
  if (product.role_id != null) return t(files ? "ih4QMU" : "H11qcT");
  return files ? t("DWYJua") : undefined;
}

export function GuildProductRows({ listing, product }: { listing: Listing; product: GuildProduct | null | undefined }) {
  const guild = useGuild(listing.guildId);
  const type = product && productType(product);
  const open = () => {
    if (!guild) return;
    navigate(serverShopFeatures(guild).products ? `/channels/${guild.id}/shop/${listing.listingId}` : `/channels/${guild.id}`);
    closeSettings();
  };
  return <>
    {type && <li><div>{t("lXPbJb")}</div><div>{type}</div></li>}
    {guild && <li><div>{t("Wpn8z8")}</div><div><button type="button" className="anchor anchorUnderlineOnHover" onClick={open}>{guild.name}</button></div></li>}
  </>;
}

export function GuildProductBenefits({ product }: { product: GuildProduct | null | undefined }) {
  const role = useRole(product?.guild_id ?? "", product?.role_id ?? "");
  if (product === undefined) return <div className="receiptBenefits"><Spinner aria-label={t("pfChQr")} /></div>;
  const files = !!product?.attachments?.length;
  if (!product || !files && !role) return null;
  return <div className="receiptBenefits">
    {files && <div><Text variant="body-xs/semibold">{t("hxawoy")}</Text><ProductDownload product={product} /></div>}
    {role && <div><Text variant="body-xs/semibold">{t("gWBNet")}</Text><ProductRole product={product} /></div>}
  </div>;
}

type GameItem = NonNullable<Receipt["game_item"]>;
type Application = NonNullable<NonNullable<Receipt["sku"]>["application"]>;
const bold = { $b: (children: ReactNode, key?: string | number) => <b key={key}>{children}</b> };

function ConnectAccount({ application, sku }: { application: Application; sku: string }) {
  const commands = useGameApplicationCommands(application.id);
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => active.current?.abort(), []);
  const values = { ...bold, applicationName: application.name, skuName: sku };
  async function connect() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError("");
    try { await commands.startAuthorization({ signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted() }); }
    catch (failure) { if (!(failure instanceof DOMException && failure.name === "AbortError")) setError(billingError(failure)); }
    finally { active.current = null; setBusy(false); }
  }
  if (commands.hasAlreadyLinked) return <><div>{tx("DQQCAw", values)}</div>
    <Button onClick={() => openContentLink(supportURL())}>{t("zoztQA")}</Button></>;
  return <><div>{tx("ED2BqF", values)}</div>
    <Button submitting={busy} disabled={!commands.canStartAuthorization} onClick={() => void connect()}>{t("jCqvk/")}</Button>
    {error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}</>;
}

function gift(recipient: User) { return { ...bold, username: userName(recipient) }; }

export function GameItemInfo({ receipt, item }: { receipt: Receipt; item: GameItem }) {
  const { navigate: openPage } = useSettingsNavigation();
  const application = receipt.sku?.application, recipient = item.gift_recipient;
  let body: ReactNode;
  switch (item.status) {
    case GameItemStatus.REDEEMED: return null;
    case GameItemStatus.REFUNDED:
      body = recipient ? tx("Q1K9eg", gift(recipient)) : t("IBtGwC", { applicationName: application?.name ?? "" });
      break;
    case GameItemStatus.CLAIMED: case GameItemStatus.UNCLAIMED:
      body = recipient ? tx("vfUW65", gift(recipient)) : <><div>{t("18wIqp")}</div><Button onClick={() => openPage("gift-inventory")}>{t("jcSP+g")}</Button></>;
      break;
    default: body = application && <ConnectAccount application={application} sku={skuName(receipt.sku)} />;
  }
  return <section><Heading variant="heading-md/semibold">{t("gIGB/A")}</Heading><div className="receiptItemInfo">{body}</div></section>;
}
