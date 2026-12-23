import type { GuildSpace, GuildSpaceCatalogEntry, GuildSpaceSettings } from "@/discord/guildSpace";
import { t } from "@/i18n";
import { serializeGuildSpace } from "@/views/guildSpace/draft";
import { on } from "../dispatcher";
import { canEditGuildSpace, guildSpaceEntry, isCurrentGuildSpaceEntry, notifyGuildSpace, retainGuildSpaceDraft, type GuildSpaceEntry, type GuildSpacePowerup, type GuildSpacePowerupFeatures, type GuildSpacePowerupEntitlement } from "../guildSpace";
import { api, DiscordAPIError } from "./messages";

function retryable(error: unknown): boolean {
  return error instanceof DiscordAPIError && (error.status === 0 || error.status === 429 || error.status >= 500);
}
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function stale(): never { throw new DOMException("The Server Hub request was superseded", "AbortError"); }
function current(guildId: string, entry: GuildSpaceEntry): void { if (!isCurrentGuildSpaceEntry(guildId, entry)) stale(); }
export function loadGuildSpace(guildId: string, force = false): Promise<GuildSpace> {
  const entry = guildSpaceEntry(guildId);
  if (!force && entry.space) return Promise.resolve(entry.space);
  if (!force && entry.spacePromise) return entry.spacePromise;
  const pending = fetchGuildSpace(guildId);
  entry.spacePromise = pending;
  return pending;
}
async function fetchGuildSpace(guildId: string): Promise<GuildSpace> {
  const entry = guildSpaceEntry(guildId);
  const token = {};
  entry.request = token;
  entry.status = "loading";
  entry.error = undefined;
  clearTimeout(entry.fetchRetry);
  notifyGuildSpace();
  try {
    let space: GuildSpace;
    let missing = false;
    try { space = await api<GuildSpace>("GET", `/guilds/${guildId}/space`); }
    catch (error) {
      if (!(error instanceof DiscordAPIError) || error.status !== 404) throw error;
      space = { guild_id: guildId, header: { custom_banner_hash: null }, widgets: [] };
      missing = true;
    }
    current(guildId, entry);
    if (entry.request !== token) stale();
    entry.space = space;
    entry.missing = missing;
    entry.status = "success";
    entry.fetchAttempts = 0;
    const ids = new Set(space.widgets.map((widget) => widget.id));
    for (const id of entry.hydration.keys()) if (!ids.has(id)) { entry.hydration.delete(id); entry.hydrationAttempts.delete(id); }
    return space;
  } catch (error) {
    if (isCurrentGuildSpaceEntry(guildId, entry) && entry.request === token) {
      entry.status = "error";
      entry.error = errorMessage(error);
      if (retryable(error)) {
        const delay = Math.min(60_000, 1000 * 2 ** entry.fetchAttempts++);
        entry.fetchRetry = window.setTimeout(() => { if (isCurrentGuildSpaceEntry(guildId, entry)) void loadGuildSpace(guildId, true).catch(() => undefined); }, delay);
      }
    }
    throw error;
  } finally {
    if (isCurrentGuildSpaceEntry(guildId, entry) && entry.request === token) {
      entry.request = undefined;
      entry.spacePromise = undefined;
      notifyGuildSpace();
    }
  }
}
export async function loadGuildSpaceCatalog(guildId: string): Promise<void> {
  const entry = guildSpaceEntry(guildId);
  const token = {};
  entry.catalogRequest = token;
  entry.catalogStatus = "loading";
  entry.catalogError = undefined;
  notifyGuildSpace();
  try {
    const result = await api<{ widgets: GuildSpaceCatalogEntry[] }>("GET", `/guilds/${guildId}/space/widgets/catalog`);
    current(guildId, entry);
    if (entry.catalogRequest !== token) stale();
    entry.catalog = result.widgets;
    entry.catalogStatus = "success";
  } catch (error) {
    if (isCurrentGuildSpaceEntry(guildId, entry) && entry.catalogRequest === token) { entry.catalogStatus = "error"; entry.catalogError = errorMessage(error); }
    throw error;
  } finally { if (isCurrentGuildSpaceEntry(guildId, entry) && entry.catalogRequest === token) { entry.catalogRequest = undefined; notifyGuildSpace(); } }
}
export async function hydrateGuildSpace(guildId: string, force = false): Promise<void> {
  const entry = guildSpaceEntry(guildId);
  if (entry.hydrationRequest) return;
  const widgets = (entry.draft ?? entry.space)?.widgets ?? [];
  if (force) {
    clearTimeout(entry.hydrationRetry);
    for (const widget of widgets) if (entry.hydration.get(widget.id)?.status === "error") { entry.hydration.delete(widget.id); entry.hydrationAttempts.delete(widget.id); }
  }
  const ids = widgets.filter((widget) => widget.requires_hydration && (force || !entry.hydration.has(widget.id) || entry.hydration.get(widget.id)?.status === "idle")).map((widget) => widget.id);
  if (!ids.length) return;
  const token = {};
  entry.hydrationRequest = token;
  for (const id of ids) if (entry.hydration.get(id)?.status !== "success") {
    entry.hydration.set(id, { status: "loading" });
    entry.hydrationAttempts.set(id, (entry.hydrationAttempts.get(id) ?? 0) + 1);
  }
  notifyGuildSpace();
  let retry = true;
  let failure: string | undefined;
  const returned = new Map<string, unknown>();
  try {
    const result = await api<{ widgets: { id: string; data: unknown }[] }>("GET", `/guilds/${guildId}/space/widgets/hydrate`, undefined, { widget_ids: ids });
    for (const widget of result.widgets) if (widget.data != null) returned.set(widget.id, widget.data);
  } catch (error) { retry = retryable(error); failure = errorMessage(error); }
  if (!isCurrentGuildSpaceEntry(guildId, entry) || entry.hydrationRequest !== token) return;
  entry.hydrationRequest = undefined;
  const retryIds: string[] = [];
  const currentIds = new Set((entry.draft ?? entry.space)?.widgets.map((widget) => widget.id) ?? []);
  let attempts = 0;
  for (const id of ids) {
    if (!currentIds.has(id)) continue;
    if (returned.has(id)) { entry.hydration.set(id, { status: "success", data: returned.get(id) }); entry.hydrationAttempts.set(id, 0); }
    else if (entry.hydration.get(id)?.status !== "success") {
      const count = entry.hydrationAttempts.get(id) ?? 0;
      if (retry && count < 3) { retryIds.push(id); attempts = Math.max(attempts, count); }
      else entry.hydration.set(id, { status: "error", error: failure });
    }
  }
  if (retryIds.length) entry.hydrationRetry = window.setTimeout(() => {
    if (!isCurrentGuildSpaceEntry(guildId, entry)) return;
    for (const id of retryIds) if (entry.hydration.get(id)?.status === "loading") entry.hydration.set(id, { status: "idle" });
    void hydrateGuildSpace(guildId);
  }, Math.min(10_000, 1000 * 2 ** Math.max(0, attempts - 1)));
  notifyGuildSpace();
}
function saveError(error: unknown, entry: GuildSpaceEntry): string {
  if (error instanceof DiscordAPIError) {
    const walk = (value: unknown, path: string[]): string | undefined => {
      if (!value || typeof value !== "object") return;
      const node = value as Record<string, unknown>;
      if (path[0] === "widgets" && Array.isArray(node._errors)) {
        const first: unknown = node._errors[0];
        const message = first != null && typeof first === "object" && "message" in first && typeof first.message === "string" ? first.message : undefined;
        const widget = entry.draft?.widgets[Number(path[1])];
        const name = entry.catalog?.find((item) => item.type === widget?.type)?.name;
        if (message) return name ? `${name}: ${message}` : message;
      }
      for (const [key, child] of Object.entries(node)) { const found = walk(child, [...path, key]); if (found) return found; }
    };
    const found = walk(error.body.errors, []);
    if (found) return found;
    if (error.body.message) return error.body.message;
  }
  return t("HmFYc5");
}
export async function saveGuildSpace(guildId: string): Promise<boolean> {
  const entry = guildSpaceEntry(guildId);
  const draft = entry.draft;
  if (!canEditGuildSpace(guildId) || !draft || entry.saveStatus === "saving") return false;
  entry.saveStatus = "saving";
  entry.saveError = undefined;
  notifyGuildSpace();
  try {
    const saved = await api<GuildSpace>("PUT", `/guilds/${guildId}/space`, serializeGuildSpace(draft));
    current(guildId, entry);
    if (entry.draft !== draft) return false;
    entry.request = undefined;
    entry.spacePromise = undefined;
    entry.space = saved;
    entry.status = "success";
    entry.missing = false;
    entry.draft = undefined;
    entry.initial = undefined;
    entry.saveStatus = "idle";
    entry.hydrationRequest = undefined;
    clearTimeout(entry.hydrationRetry);
    entry.hydration.clear();
    entry.hydrationAttempts.clear();
    return true;
  } catch (error) {
    if (isCurrentGuildSpaceEntry(guildId, entry) && entry.draft === draft) {
      entry.saveStatus = "error";
      entry.saveError = saveError(error, entry);
      if (!retainGuildSpaceDraft(guildId)) { entry.draft = undefined; entry.initial = undefined; }
    }
    return false;
  } finally { if (isCurrentGuildSpaceEntry(guildId, entry)) notifyGuildSpace(); }
}
export async function saveGuildSpaceSettings(guildId: string, settings: GuildSpaceSettings): Promise<GuildSpaceSettings> {
  if (!canEditGuildSpace(guildId)) throw new Error(t("RW4lJz"));
  return api<GuildSpaceSettings>("PATCH", `/guilds/${guildId}/space/settings`, { ...settings, ...(settings.enabled === false ? { publish_status: 0 } : {}) });
}
interface PowerupListing {
  summary: string;
  description?: string;
  powerup_metadata?: {
    category_type?: string;
    animated_image_url?: string;
    static_image_url?: string;
    store_removal_date?: string;
    deactivation_cooldown_period_days?: number;
  };
  sku: {
    id: string;
    dependent_sku_id?: string;
    powerup_metadata?: {
      boost_price: number;
      animated_image_url?: string;
      static_image_url?: string;
      guild_features?: Omit<GuildSpacePowerupFeatures, "total_emoji_slots" | "total_sound_slots" | "total_sticker_slots">;
    };
  };
}
export function normalizeGuildSpacePowerups(listings: PowerupListing[]): Map<string, GuildSpacePowerup> {
  const bySku = new Map(listings.map((item) => [item.sku.id, item]));
  const powerups = new Map<string, GuildSpacePowerup>();
  for (const item of listings) {
    const metadata = item.sku.powerup_metadata;
    const type = item.powerup_metadata?.category_type;
    if (!metadata || (type !== "level" && type !== "perk") || (type === "level" && !metadata.guild_features)) continue;
    const powerup: GuildSpacePowerup = {
      type, skuId: item.sku.id, title: item.summary, cost: metadata.boost_price,
      dependencies: item.sku.dependent_sku_id ? [item.sku.dependent_sku_id] : [],
      animatedImageUrl: item.powerup_metadata?.animated_image_url ?? metadata.animated_image_url,
      staticImageUrl: item.powerup_metadata?.static_image_url ?? metadata.static_image_url,
      storeRemovalDate: item.powerup_metadata?.store_removal_date,
      deactivationCooldownPeriodDays: item.powerup_metadata?.deactivation_cooldown_period_days,
    };
    if (type === "perk") powerup.description = item.description ?? "";
    if (type === "level" && metadata.guild_features) {
      const features = metadata.guild_features;
      let emoji = 50 + features.additional_emoji_slots;
      let sound = 8 + features.additional_sound_slots;
      let sticker = 5 + features.additional_sticker_slots;
      let dependency = item.sku.dependent_sku_id;
      const visited = new Set([item.sku.id]);
      while (dependency && !visited.has(dependency)) {
        visited.add(dependency);
        const parent = bySku.get(dependency);
        const inherited = parent?.sku.powerup_metadata?.guild_features;
        emoji += inherited?.additional_emoji_slots ?? 0;
        sound += inherited?.additional_sound_slots ?? 0;
        sticker += inherited?.additional_sticker_slots ?? 0;
        dependency = parent?.sku.dependent_sku_id;
      }
      powerup.features = { ...features, total_emoji_slots: emoji, total_sound_slots: sound, total_sticker_slots: sticker };
    }
    powerups.set(powerup.skuId, powerup);
  }
  return powerups;
}
export function loadGuildSpacePowerups(guildId: string): Promise<void> {
  const entry = guildSpaceEntry(guildId);
  if (entry.powerupRequest) return entry.powerupRequest;
  entry.powerupStatus = "loading";
  entry.powerupError = undefined;
  entry.powerupRequest = fetchPowerups(guildId, entry);
  notifyGuildSpace();
  return entry.powerupRequest;
}

async function fetchPowerups(guildId: string, entry: GuildSpaceEntry): Promise<void> {
  try {
    const [listings, entitlements] = await Promise.all([
      api<PowerupListing[]>("GET", "/store/published-listings/skus", undefined, { application_id: ["1340102344645283891"], guild_id: [guildId] }),
      api<GuildSpacePowerupEntitlement[]>("GET", `/guilds/${guildId}/powerups`, undefined, { include_ends_at: ["true"] }),
    ]);
    current(guildId, entry);
    entry.powerups = normalizeGuildSpacePowerups(listings);
    entry.powerupEntitlements = entitlements;
    entry.unlocked = new Set(entitlements.filter((item) => item.sku?.powerup_metadata != null || item.sku?.tenant_metadata?.guild_monetization?.powerup != null).map((item) => item.sku_id));
    entry.powerupStatus = "success";
    if (entry.space?.widgets.some((widget) => widget.locked && entry.unlocked.has(entry.catalog?.find((item) => item.type === widget.type)?.powerup_sku_id ?? ""))) {
      await loadGuildSpace(guildId, true);
    }
  } catch (error) {
    if (isCurrentGuildSpaceEntry(guildId, entry)) { entry.powerupStatus = "error"; entry.powerupError = errorMessage(error); }
    throw error;
  } finally {
    entry.powerupRequest = undefined;
    if (isCurrentGuildSpaceEntry(guildId, entry)) notifyGuildSpace();
  }
}
on<{ guildId: string; entitlements: { sku_id: string }[] }>(["GUILD_POWERUP_ENTITLEMENTS_CREATE", "GUILD_POWERUP_ENTITLEMENTS_DELETE"], ({ guildId }) => {
  if (canEditGuildSpace(guildId)) void loadGuildSpacePowerups(guildId).catch(() => undefined);
});
