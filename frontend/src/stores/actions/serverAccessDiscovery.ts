import type { Guild } from "@/discord/types";
import { getLocale } from "@/i18n";
import { getGuild } from "../guild";
import { discoveryRequirements, type DiscoveryChecklist } from "./guildDiscovery";
import type { AccessSession } from "./serverAccess";
import { listed, sameList, validMetadata, type DiscoveryMetadata } from "./serverAccessPolicy";

export interface Category { id: number; name: string; is_primary?: boolean }
export interface Listing extends DiscoveryMetadata {
  description: string;
  preferred_locale: string;
  discovery_splash: string | null;
}
export interface DiscoveryEditor {
  categories: Category[];
  base: Listing;
  draft: Listing;
}

function eligible(guild: Guild, data: DiscoveryChecklist) {
  return guild.features.includes("VERIFIED") || data.sufficient || (guild.features.includes(listed) &&
    data.sufficient_without_grace_period && data.grace_period_end_date && Date.parse(data.grace_period_end_date) > Date.now());
}

function metadata(id: string, value: DiscoveryMetadata & { guild_id?: string }): DiscoveryMetadata {
  if (!validMetadata(value) || (value.guild_id != null && id !== value.guild_id)) throw new Error("Invalid Discovery metadata");
  const { primary_category_id, category_ids, keywords, emoji_discoverability_enabled } = value;
  return { primary_category_id, category_ids, keywords, emoji_discoverability_enabled };
}

async function getMetadata(session: AccessSession) {
  const id = session.guildId;
  return metadata(id, await session.request("GET", `/guilds/${id}/discovery-metadata`));
}

export async function discoveryEligible(session: AccessSession) {
  const id = session.guildId;
  session.assertCurrent();
  const checklist = await discoveryRequirements(id, () => { session.assertCurrent(); return true; });
  session.assertCurrent();
  const guild = getGuild(id);
  return !!guild && !!eligible(guild, checklist);
}

export async function loadDiscoveryEditor(session: AccessSession): Promise<DiscoveryEditor | null> {
  const id = session.guildId;
  if (!await discoveryEligible(session)) return null;
  const [values, categories] = await Promise.all([getMetadata(session),
    session.request<Category[]>("GET", "/discovery/categories", undefined, { locale: [getLocale()], primary_only: ["false"] })]);
  session.assertCurrent();
  const guild = getGuild(id);
  if (!guild?.features.includes("COMMUNITY") || !Array.isArray(categories) ||
    categories.some((c) => !Number.isSafeInteger(c?.id) || typeof c.name !== "string")) throw new Error("Invalid Discovery categories");
  const base = { ...values, preferred_locale: guild.preferred_locale ?? "en-US", discovery_splash: guild.discovery_splash ?? null,
    description: guild.description ?? "" };
  return { base, draft: base, categories: categories.filter((c) => c.id > 0).sort((a, b) =>
    a.id === 13 ? 1 : b.id === 13 ? -1 : a.name.localeCompare(b.name, getLocale())) };
}

function metadataChanged(base: DiscoveryMetadata, draft: DiscoveryMetadata) {
  return base.primary_category_id !== draft.primary_category_id || base.emoji_discoverability_enabled !== draft.emoji_discoverability_enabled ||
    !sameList(base.keywords, draft.keywords);
}

const sameCategories = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id));

export function discoveryChanged({ base, draft }: DiscoveryEditor) {
  return base !== draft && (metadataChanged(base, draft) || !sameCategories(base.category_ids, draft.category_ids) ||
    base.description !== draft.description || base.preferred_locale !== draft.preferred_locale || base.discovery_splash !== draft.discovery_splash);
}

export function validListing({ draft, base, categories }: DiscoveryEditor, enabling: boolean) {
  return validMetadata(draft) && draft.description.length <= 300 &&
    (!enabling || !!draft.description.trim() && !!draft.primary_category_id && draft.keywords.length > 0) &&
    (draft.discovery_splash === base.discovery_splash || draft.discovery_splash === null || /^data:image\/(png|jpeg|webp);base64,/.test(draft.discovery_splash)) &&
    (draft.primary_category_id === 0 || draft.primary_category_id === base.primary_category_id ||
      categories.some((category) => category.id === draft.primary_category_id && (category.is_primary || category.id === 13))) &&
    draft.category_ids.every((id) => base.category_ids.includes(id) || categories.some((c) => c.id === id && id !== 13));
}

export function assertListingCurrent(guild: Guild, { base, draft }: DiscoveryEditor) {
  if ((base.description !== draft.description && (guild.description ?? "") !== base.description) ||
    (base.discovery_splash !== draft.discovery_splash && (guild.discovery_splash ?? null) !== base.discovery_splash) ||
    (base.preferred_locale !== draft.preferred_locale && (guild.preferred_locale ?? "en-US") !== base.preferred_locale)) {
    throw new Error("Discovery listing changed");
  }
}

export async function saveMetadata(session: AccessSession, editor: DiscoveryEditor,
  check: () => void, progress: (editor: DiscoveryEditor) => void) {
  const id = session.guildId;
  let { base } = editor;
  const { draft } = editor;
  const latest = await getMetadata(session);
  if (metadataChanged(base, latest) || !sameCategories(latest.category_ids, base.category_ids)) throw new Error("Discovery metadata changed");
  const path = `/guilds/${id}`;
  async function category(method: "PUT" | "DELETE", categoryId: number) {
    await session.request(method, `${path}/discovery-categories/${categoryId}`, undefined, undefined, check);
    check();
    base = { ...base, category_ids: method === "PUT" ? [...base.category_ids, categoryId] : base.category_ids.filter((i) => i !== categoryId) };
    progress({ ...editor, base });
  }
  for (const id of base.category_ids) if (!draft.category_ids.includes(id)) await category("DELETE", id);
  for (const id of draft.category_ids) if (!base.category_ids.includes(id)) await category("PUT", id);
  if (!metadataChanged(base, draft)) return;
  const { primary_category_id, keywords, emoji_discoverability_enabled } = draft;
  const result = metadata(id, await session.request("PATCH", `${path}/discovery-metadata`,
    { primary_category_id, keywords, emoji_discoverability_enabled }, undefined, check));
  check();
  if (metadataChanged(result, draft) || !sameCategories(result.category_ids, draft.category_ids)) throw new Error("Unexpected Discovery metadata");
  progress({ ...editor, base: { ...base, ...result } });
}
