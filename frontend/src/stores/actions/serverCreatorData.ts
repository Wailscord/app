import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import type { ListingGroup, RoleListing, RoleTrial } from "@/views/roleSubscriptions/data";
import type { GuildProduct } from "@/views/serverShop/data";
import { getGuild } from "../guild";
import type { RolePreview } from "../rolePreview";
import { draftChannels, openTiers } from "../tierDrafts";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";
import { creatorSettings, type CreatorApplication, type CreatorData, type CreatorSection } from "./serverCreator";
import { creatorAccess, type CreatorAccess } from "./serverCreatorAccess";
import { creatorProduct, type CreatorProduct } from "./serverCreatorProducts";

function stale(): never { throw new DOMException("Server settings changed", "AbortError"); }
function invalid(): never { throw new Error("Invalid seller data"); }

export function creatorSession(id: string, section: CreatorSection, access: CreatorAccess, mounted: () => boolean): PrivatePanelSession {
  const base = privatePanelSession(() => {
    if (!mounted()) return false;
    const current = creatorAccess(id);
    return !!current?.[section] && current.owner === access.owner && current.enabled === access.enabled &&
      current.pending === access.pending && current.readOnly === access.readOnly;
  }, id);
  return {
    account: base.account, assertCurrent: base.assertCurrent,
    async request<T>(method: Parameters<PrivatePanelSession["request"]>[0], path: string, body?: unknown, query?: Record<string, string[]>, beforeWrite?: () => void) {
      const transfer = path === `/guilds/${id}/creator-monetization/ownership-transfer/onboarding`;
      const ownerOnly = path === "/teams" || path === "/applications" || path.startsWith("/applications/") ||
        path.startsWith(`/guilds/${id}/creator-monetization/`);
      function check() {
        base.assertCurrent();
        if (ownerOnly && getGuild(id)?.owner_id !== base.account) stale();
        if (method === "GET") return;
        if (transfer ? !access.pending || method !== "POST" : access.readOnly) stale();
        beforeWrite?.();
      }
      if (method === "GET") check();
      return base.request<T>(method, path, body, query, method === "GET" ? undefined : check);
    },
  };
}

function validListing(row: RoleListing, app: string | undefined, guildId: string) {
  if (!snowflake(row?.id) || !snowflake(row.application_id) || app && row.application_id !== app ||
    !snowflake(row.role_id) || row.role_id === guildId || typeof row.published !== "boolean" ||
    !Array.isArray(row.subscription_plans) || !Array.isArray(row.role_benefits?.benefits)) return false;
  if (row.image_asset && (!snowflake(row.image_asset.id) || row.image_asset.application_id != null && row.image_asset.application_id !== row.application_id)) return false;
  if (typeof row.name !== "string" || typeof row.description !== "string" || row.published && !row.subscription_plans.length) return false;
  return row.subscription_plans.every((plan) => snowflake(plan?.id) && snowflake(plan.sku_id) && Number.isSafeInteger(plan.price) && plan.price >= 0 &&
    typeof plan.currency === "string" && /^[a-z]{3}$/i.test(plan.currency) && Number.isInteger(plan.interval) && plan.interval_count > 0) &&
    row.role_benefits.benefits.every((item) => (item?.ref_type === 1 && snowflake(item.ref_id) || item?.ref_type === 2) &&
      typeof item.name === "string" && typeof item.description === "string");
}

function validGroups(groups: ListingGroup[], app: string | undefined, guildId: string) {
  if (!Array.isArray(groups)) return false;
  const ids = new Set<string>();
  for (const group of groups) {
    if (!snowflake(group?.id) || ids.has(group.id) || !Array.isArray(group.subscription_listings)) return false;
    ids.add(group.id);
    for (const row of group.subscription_listings) {
      if (!validListing(row, app, guildId) || ids.has(row.id)) return false;
      ids.add(row.id);
    }
  }
  return true;
}

async function productList(session: PrivatePanelSession, guildId: string, app: string) {
  const result = await session.request<{ listings: unknown[] }>("GET", `/guilds/${guildId}/products/listings`);
  if (!Array.isArray(result?.listings) || !result.listings.every((item) => creatorProduct(item, guildId, app)) ||
    new Set(result.listings.map((row) => row.id)).size !== result.listings.length) invalid();
  return result.listings;
}

export async function loadCreatorData(session: PrivatePanelSession, guildId: string, section: CreatorSection): Promise<CreatorData> {
  const apps = await session.request<CreatorApplication[]>("GET", `/guilds/${guildId}/applications`, undefined, { type: ["4"], include_team: ["true"] });
  if (!Array.isArray(apps) || apps.length > 1 || !apps.every((app) => app?.guild_id === guildId && app.type === 4 && snowflake(app.id) &&
    (app.team == null || snowflake(app.team.id) && typeof app.team.name === "string"))) invalid();
  const application = apps[0];
  session.assertCurrent();
  const base = `/guilds/${guildId}/role-subscriptions`;
  const [settings, groups, trials, products] = await Promise.all([
    session.request<unknown>("GET", `${base}/settings`),
    session.request<ListingGroup[]>("GET", `${base}/group-listings`, undefined, { include_soft_deleted: ["true"] }),
    session.request<RoleTrial[]>("GET", `${base}/trials`),
    application && section === "products" ? productList(session, guildId, application.id) : [],
  ]);
  session.assertCurrent();
  if (!creatorSettings(settings, guildId) || !validGroups(groups, application?.id, guildId) || !Array.isArray(trials) ||
    !trials.every((row) => snowflake(row?.id) && (!row.active_trial || snowflake(row.active_trial.id) && row.active_trial.interval_count > 0))) invalid();
  return { application, settings, groups, trials, products };
}

function draftGroups(guildId: string, applicationId: string, groups: ListingGroup[]): ListingGroup[] {
  const editors = openTiers(guildId);
  if (!editors.length) return groups;
  const [first = { id: guildId, subscription_listings: [] }, ...rest] = groups;
  const drafted = editors.map(({ key, draft }): RoleListing => ({ ...draft.listing ?? { id: key, application_id: applicationId, role_id: "", published: false },
    name: draft.name, description: draft.description, preview_image: draft.image, role_benefits: { benefits: [...draft.channels, ...draft.perks] },
    subscription_plans: draft.listing && draft.listing.subscription_plans[0]?.price === draft.price ? draft.listing.subscription_plans
      : [{ id: key, sku_id: key, interval: 1, interval_count: 1, price: draft.price ?? 0, currency: "usd" }] }));
  const saved = first.subscription_listings.map((row) => drafted.find(({ id }) => id === row.id) ?? row);
  return [{ ...first, subscription_listings: [...saved, ...drafted.filter(({ id }) => !saved.some((row) => row.id === id))] }, ...rest];
}

export async function shopPreview(session: PrivatePanelSession, guild: Guild, section: "subscriptions" | "products", data: CreatorData): Promise<NonNullable<RolePreview["shop"]>> {
  if (!data.application || data.application.guild_id !== guild.id) stale();
  const { groups, trials, settings } = data;
  const listings = section === "subscriptions" && creatorAccess(guild.id)?.products ? await productList(session, guild.id, data.application.id) : data.products;
  session.assertCurrent();
  const published = (row: CreatorProduct): row is GuildProduct => row.published;
  const products = listings.every(published) ? listings : listings.map((row): GuildProduct => published(row) ? row : {
    ...row, name: row.name || t("EmqIwl"), description: row.description || t("11NA2L"), price_tier: row.price_tier ?? 0,
    price: row.price ?? (row.price_tier ? { amount: row.price_tier, currency: "usd" } : null),
  });
  if (section === "subscriptions") return { section, products, settings, channels: draftChannels(guild.id),
    roles: { groups: draftGroups(guild.id, data.application.id, groups), trials, settings, subscriptions: [], restrictions: [] } };
  return { section, products, settings, roles: { groups, trials, settings, subscriptions: [], restrictions: [] } };
}
