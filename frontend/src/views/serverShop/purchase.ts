import { Browser } from "@wailsio/runtime";
import { api } from "@/stores/actions/messages";
import { useLurkingStore } from "@/stores/lurking";
import { getMember } from "@/stores/member";
import { can } from "@/stores/permission";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { isApplicationInTestMode } from "@/stores/testMode";
import { safeURL } from "@/utils/externalURL";
import { Permissions } from "@/utils";
import { billingAccess, billingSessionId } from "../billing/data";
import { loadServerProduct, serverShopFeatures, type GuildProduct } from "./data";

function productSession(product: GuildProduct) {
  const account = getCurrentUserId();
  const session = billingSessionId();
  const { authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  function assertCurrent() {
    const gateway = useLurkingStore.getState();
    if (!account || !authSession || authSession !== useUserStore.getState().authSession || !gateway.connected || generation !== gateway.generation) {
      throw new DOMException("Reopen Server Shop.", "AbortError");
    }
    const guild = billingAccess(product.guild_id, account, session);
    if (!serverShopFeatures(guild).products || !product.published || getMember(guild.id, account)?.pending || can(Permissions.ADMINISTRATOR, guild)) {
      throw new DOMException("This product is unavailable.", "NotAllowedError");
    }
    return { guild, account };
  }
  async function current(signal: AbortSignal) {
    const { guild, account } = assertCurrent();
    const latest = await loadServerProduct(guild.id, product.id, account, signal);
    signal.throwIfAborted();
    assertCurrent();
    if (latest.application_id !== product.application_id || latest.name !== product.name || latest.role_id !== product.role_id ||
        latest.attachments_count !== product.attachments_count || latest.description !== product.description ||
        product.attachments?.some((file) => !latest.attachments?.some((row) => row.id === file.id && row.filename === file.filename))) {
      throw new Error("This product changed. Reopen Server Shop.");
    }
    return latest;
  }
  return { assertCurrent, current };
}

export function serverPurchase(product: GuildProduct) {
  const session = productSession(product);
  let ownedProduct: GuildProduct | undefined;
  return {
    guildId: product.guild_id, product,
    get ownedProduct() { return ownedProduct; },
    assertCurrent() {
      if (isApplicationInTestMode(product.application_id)) throw new DOMException("Exit application test mode first.", "NotAllowedError");
      return session.assertCurrent().guild;
    },
    async checkOwnership(applicationId: string, skuId: string) {
      this.assertCurrent();
      if (product.id !== skuId || product.application_id !== applicationId) throw new Error("Invalid server product.");
      const latest = await session.current(new AbortController().signal);
      this.assertCurrent();
      ownedProduct = latest.has_entitlement === true ? latest : undefined;
      return ownedProduct != null;
    },
  };
}
export type ServerPurchase = ReturnType<typeof serverPurchase>;

export async function downloadProductFile(product: GuildProduct, fileId: string, signal: AbortSignal) {
  const session = productSession(product);
  const latest = await session.current(signal);
  if (!latest.has_entitlement || !latest.attachments?.some((file) => file.id === fileId)) {
    throw new DOMException("This file is unavailable.", "NotAllowedError");
  }
  const path = `/guilds/${latest.guild_id}/products/listings/${latest.id}/attachments/${fileId}/download`;
  const result = await api<{ url: string }>("POST", path, undefined, undefined, undefined, signal);
  await openProductDownload(result, signal, session.assertCurrent);
}

export async function openProductDownload(result: { url: string }, signal: AbortSignal, assertCurrent: () => void) {
  signal.throwIfAborted();
  assertCurrent();
  const url = typeof result?.url === "string" && safeURL(result.url);
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password ||
      (url.hostname !== "cdn.discordapp.com" && url.hostname !== "media.discordapp.net")) throw new Error("Invalid download URL.");
  const { checkExternalLinkSecurity } = await import("@/utils/linkSecurity");
  if (await checkExternalLinkSecurity(url, signal) === "cancel") return;
  signal.throwIfAborted();
  assertCurrent();
  await Browser.OpenURL(url.href);
}
