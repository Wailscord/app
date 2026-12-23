import type { Guild } from "@/discord/types";
import { getLocale } from "@/i18n";
import { getGuild } from "../guild";
import { discoveryRequirements, type DiscoveryChecklist } from "./guildDiscovery";
import { DiscordAPIError, api } from "./messages";
import { canEditServerProfile } from "./serverEditor";
import { listed, sameList, validMetadata, type DiscoveryMetadata } from "./serverAccessPolicy";
import type { Category } from "./serverAccessDiscovery";

export const reasonLimits = { count: 4, min: 10, max: 128 }, aboutLimits = { min: 300, max: 2400 }, maxSocialLinks = 9;

export interface JoinReason { reason: string; emoji_name: string | null }

export interface WebPageMetadata extends DiscoveryMetadata {
  is_published: boolean;
  automatic_pages?: boolean;
  reasons_to_join: JoinReason[];
  social_links: string[];
  about: string | null;
  partner_actioned_timestamp?: string | null;
  partner_application_timestamp?: string | null;
}

export interface WebPageDraft {
  metadata: WebPageMetadata;
  description: string;
  discovery_splash: string | null;
}

export interface WebPage {
  base: WebPageDraft;
  categories: Category[];
  slug: string | null;
  checklist?: DiscoveryChecklist;
}

function requireGuild(id: string): Guild {
  const guild = getGuild(id);
  if (!guild || !canEditServerProfile(id)) throw new DOMException("Server unavailable", "AbortError");
  return guild;
}

function readMetadata(value: WebPageMetadata): WebPageMetadata {
  if (!validMetadata(value)) throw new Error("Invalid Discovery metadata");
  return { ...value, reasons_to_join: value.reasons_to_join ?? [], social_links: value.social_links ?? [], about: value.about ?? "" };
}

const path = (id: string) => `/guilds/${id}/discovery-metadata`;

export function webPageListed({ features }: Pick<Guild, "features">, metadata?: Pick<WebPageMetadata, "is_published" | "automatic_pages">) {
  return features.includes(listed) || !!metadata?.is_published || (!!metadata?.automatic_pages && features.includes("COMMUNITY"));
}

export async function loadWebPageMetadata(id: string) {
  requireGuild(id);
  const metadata = readMetadata(await api<WebPageMetadata>("GET", path(id)));
  requireGuild(id);
  return metadata;
}

async function loadSlug(id: string) {
  try {
    const page = await api<{ seo?: { canonical_url?: string } }>("GET", `/index/servers/${id}`);
    return page.seo?.canonical_url ? new URL(page.seo.canonical_url).pathname.replace(/^\/servers\//, "") : null;
  } catch (error) {
    if (error instanceof DOMException) throw error;
    return null;
  }
}

export async function loadWebPage(id: string, mounted: () => boolean): Promise<WebPage> {
  const [metadata, categories, slug] = await Promise.all([loadWebPageMetadata(id),
    api<Category[]>("GET", "/discovery/categories", undefined, { locale: [getLocale()], primary_only: ["false"] }), loadSlug(id)]);
  const guild = requireGuild(id);
  if (!Array.isArray(categories)) throw new Error("Invalid Discovery categories");
  const checklist = metadata.automatic_pages && !guild.features.includes(listed) ? await discoveryRequirements(id, mounted) : undefined;
  return { base: webPageDraft(guild, metadata), categories, slug, checklist };
}

export function webPageDraft(guild: Guild, metadata: WebPageMetadata): WebPageDraft {
  return { metadata, description: guild.description ?? "", discovery_splash: guild.discovery_splash ?? null };
}

const sameReasons = (a: JoinReason[], b: JoinReason[]) => a.length === b.length &&
  a.every(({ reason, emoji_name }, i) => reason === b[i].reason && emoji_name === b[i].emoji_name);

function metadataChanged(a: WebPageMetadata, b: WebPageMetadata) {
  return a.primary_category_id !== b.primary_category_id || a.about !== b.about || !sameList(a.social_links, b.social_links) ||
    !sameReasons(a.reasons_to_join, b.reasons_to_join);
}

export function webPageChanged(base: WebPageDraft, draft: WebPageDraft) {
  return base.description !== draft.description || base.discovery_splash !== draft.discovery_splash ||
    !sameList(base.metadata.category_ids, draft.metadata.category_ids) || metadataChanged(base.metadata, draft.metadata);
}

const completeReason = ({ reason, emoji_name }: JoinReason) => reason.length >= reasonLimits.min && reason.length <= reasonLimits.max && emoji_name !== null;

export function webPageSteps({ metadata: { about, reasons_to_join: reasons }, description, discovery_splash }: WebPageDraft) {
  return {
    cover: !!discovery_splash,
    description: !!description,
    about: !!about && about.length >= aboutLimits.min && about.length <= aboutLimits.max,
    reasons: reasons.every((item) => (!item.reason && item.emoji_name === null) || completeReason(item)) && reasons.filter(completeReason).length >= 2,
  };
}

export async function saveWebPage(id: string, base: WebPageDraft, draft: WebPageDraft, publish?: boolean): Promise<WebPageDraft> {
  const guild = requireGuild(id);
  const patch: Partial<Guild> = {};
  if (draft.description !== base.description) patch.description = draft.description;
  if (draft.discovery_splash !== base.discovery_splash) patch.discovery_splash = draft.discovery_splash;
  const saved = Object.keys(patch).length ? await api<Guild>("PATCH", `/guilds/${id}`, patch) : guild;
  const { metadata } = draft, before = base.metadata.category_ids;
  for (const category of before) if (!metadata.category_ids.includes(category)) await api<void>("DELETE", `/guilds/${id}/discovery-categories/${category}`);
  for (const category of metadata.category_ids) if (!before.includes(category)) await api<void>("PUT", `/guilds/${id}/discovery-categories/${category}`);
  const { primary_category_id, keywords, emoji_discoverability_enabled, partner_actioned_timestamp, partner_application_timestamp,
    reasons_to_join, social_links, about, automatic_pages, is_published } = metadata;
  const result = await api<WebPageMetadata>("PATCH", path(id), {
    primary_category_id, emoji_discoverability_enabled, partner_actioned_timestamp, partner_application_timestamp, keywords,
    ...(automatic_pages ? {} : { is_published: publish ?? is_published }), reasons_to_join, social_links, about,
  });
  requireGuild(id);
  return webPageDraft(saved, { ...readMetadata(result), automatic_pages });
}

export type WebPageErrors = Partial<Record<"primary_category_id" | "discovery_splash" | "reasons_to_join" | "social_links" | "about" | "is_published", string>>;

function firstMessage(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return;
  if ("message" in value && typeof value.message === "string") return value.message;
  for (const entry of Object.values(value)) {
    const message = firstMessage(entry);
    if (message) return message;
  }
}

export function webPageErrors(error: unknown): WebPageErrors {
  const fields = error instanceof DiscordAPIError ? error.body.errors : undefined;
  if (!fields || typeof fields !== "object") return {};
  return Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, firstMessage(value)]));
}
