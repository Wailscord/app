import { hasSocialLayerIntegration } from "@/discord/connections";
import { getLocale } from "@/i18n";
import type { GameShopLink } from "@/markdown/gameShopLinks";
import { api } from "@/stores/actions/messages";
import { getApplication, loadApplication } from "@/stores/applications";
import { queueCodedLink, visibleLinkLookups } from "@/stores/codedLinks";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { isApplicationInTestMode } from "@/stores/testMode";
import { snowflake } from "@/utils/snowflake";
import { commerceAccount, fetchListing, guardCheckout, readStorefront, type CommerceConfig, type Storefront, type StoreListing } from "@/views/gameProfile/commerce/data";
import { useCommerceStore } from "@/views/gameProfile/commerce/store";

interface Preview { listing?: StoreListing; storefront?: Storefront; fetchedAt: number }
const pending = visibleLinkLookups();
const initial = () => ({ v: 0, entries: new Map<string, Preview>(), failures: new Map<string, number>() });
export const useShopPreviews = defineStore(initial);
let generation = useCommerceStore.getState().generation;
function reset() {
  pending.cancelAll();
  useShopPreviews.setState(initial(), true);
}
on(["AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], reset);
useCommerceStore.subscribe((state) => {
  if (state.generation !== generation) {
    generation = state.generation;
    reset();
  }
});

export function shopApplication(link: GameShopLink, config?: CommerceConfig) {
  const entry = config?.storefronts.findLast((shop) => link.guildId != null ? shop.guild_id === link.guildId : shop.application_id === link.applicationId);
  return entry?.application_id ?? (link.applicationId && isApplicationInTestMode(link.applicationId) ? link.applicationId : undefined);
}

export function shopPreviewKey(link: GameShopLink, applicationId: string) {
  return `${applicationId}:${link.guildId ?? "app"}:${link.skuIds.length === 1 ? link.skuIds[0] : "grid"}`;
}

export function watchShopApplication(id: string, visible: () => boolean) {
  if (getApplication(id) || !snowflake(id) || !visible()) return;
  const { failures } = useShopPreviews.getState();
  if ((failures.get(id) ?? 0) > Date.now()) return;
  return pending.watch(`application:${id}`, visible, async (signal, current) => {
    try {
      await queueCodedLink(signal, async () => { if (current() && !getApplication(id)) await loadApplication(id); });
    } catch {
      if (!current()) return;
      failures.set(id, Date.now() + 30_000);
      touch(useShopPreviews);
    }
  });
}

async function readPreview(link: GameShopLink, id: string, signal: AbortSignal): Promise<Preview> {
  const scope = commerceAccount();
  if (link.skuIds.length === 1) {
    const listing = await fetchListing(id, link.skuIds[0], scope, { guildId: link.guildId, signal });
    return { listing, fetchedAt: Date.now() };
  }
  const route = link.guildId ? `guilds/${link.guildId}` : `applications/${id}`;
  const query = isApplicationInTestMode(id) ? { test_mode: ["true"] } : undefined;
  const raw = await api<unknown>("GET", `/partner-sdk/${route}/application-storefront`, undefined, query, undefined, signal);
  guardCheckout(scope);
  return { storefront: readStorefront(raw, id), fetchedAt: Date.now() };
}

export function watchShopPreview(link: GameShopLink, id: string, visible: () => boolean) {
  if (!snowflake(id) || link.guildId != null && !snowflake(link.guildId) || !link.skuIds.length || !link.skuIds.every(snowflake)) return;
  const key = shopPreviewKey(link, id);
  const { entries } = useShopPreviews.getState();
  const cached = entries.get(key);
  if (cached && (cached.listing || Date.now() - cached.fetchedAt < (cached.storefront ? 1800_000 : 30_000))) return;
  const application = getApplication(id);
  if (!application || !hasSocialLayerIntegration(application)) return;
  const current = () => {
    const catalog = useCommerceStore.getState();
    return visible() && getApplication(id) === application && catalog.locale === getLocale() &&
      !catalog.previewIds.has(id) && shopApplication(link, catalog.config?.value) === id;
  };
  if (!current()) return;
  return pending.watch(key, current, async (signal, active) => {
    let entry: Preview | undefined;
    try {
      entry = await queueCodedLink(signal, async () => active() ? readPreview(link, id, signal) : undefined);
    } catch {
      entry = { fetchedAt: Date.now() };
    }
    if (!active() || !entry) return;
    entries.set(key, entry);
    touch(useShopPreviews);
  });
}
