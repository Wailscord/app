import { ChannelType as C, type Channel, type Emoji, type Guild, type Role } from "@/discord/types";
import type { RoleIconChange } from "@/discord/roleIcons";
import { ELEVATED, hasPermission, parsePermissions, Permissions as P } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import type { RoleListing, RoleTrial, SubscriptionBenefit } from "@/views/roleSubscriptions/data";

export const MAX_TIERS = 3;
export const TRIAL_LIMITS = [10, 25, 50, 100];

export interface TemplateChannel extends Channel {
  name: string;
  description: string;
  topic?: string;
  tagline?: string;
  emoji_name?: string;
}
export interface TierTemplate {
  category: string;
  category_image: string;
  unselected_light_theme_category_image?: string;
  unselected_dark_theme_category_image?: string;
  listings: {
    name: string; description: string; image: string; role_color: number; price_tier: number;
    channels: TemplateChannel[]; additional_perks: SubscriptionBenefit[];
  }[];
}

export interface Benefit extends SubscriptionBenefit {
  template?: TemplateChannel;
  sourceRole?: string;
  sourceListing?: string;
}
export interface TierDraft {
  listing?: RoleListing;
  name: string;
  description: string;
  price?: number;
  image?: string;
  allChannels: boolean;
  channels: Benefit[];
  perks: Benefit[];
  color?: number;
  icon?: RoleIconChange;
  trialDays: number | null;
  trialLimit: number | null;
  emojiChanges: Map<string, { emoji: Emoji; add: boolean }>;
}

export function activeTier(listing: RoleListing) {
  return !listing.archived && !listing.soft_deleted;
}

export function safeTierRole(role: Role | undefined, guildId: string, listing: RoleListing): role is Role {
  return !!role && role.managed && snowflake(role.id) && role.id !== guildId && role.id === listing.role_id && role.position > 0 &&
    role.tags?.subscription_listing_id === listing.id && !role.tags.bot_id && !role.tags.integration_id &&
    /^\d+$/.test(role.permissions) && !(BigInt(role.permissions) & ELEVATED);
}

export function eligibleChannel(type: number) {
  return type === C.GUILD_TEXT || type === C.GUILD_VOICE || type === C.GUILD_ANNOUNCEMENT ||
    type === C.GUILD_STAGE_VOICE || type === C.GUILD_FORUM || type === C.GUILD_MEDIA;
}

export function creationTypes(guild: Guild) {
  const community = guild.features.includes("COMMUNITY");
  const media = guild.features.includes("INTERNAL_EMPLOYEE_ONLY") || community &&
    (guild.features.includes("CREATOR_MONETIZABLE") || guild.features.includes("CREATOR_MONETIZABLE_PROVISIONAL"));
  const types: number[] = [C.GUILD_TEXT, C.GUILD_VOICE];
  if (community) types.push(C.GUILD_STAGE_VOICE);
  types.push(C.GUILD_FORUM);
  if (media) types.push(C.GUILD_MEDIA);
  return types;
}

export function grantsChannel(channel: Channel, everyone: Role, role: Role) {
  const access = P.VIEW_CHANNEL | (channel.type === C.GUILD_VOICE || channel.type === C.GUILD_STAGE_VOICE ? P.CONNECT : 0n);
  const overwrites = channel.permission_overwrites ?? [];
  const base = overwrites.find((o) => o.id === everyone.id);
  const extra = overwrites.find((o) => o.id === role.id);
  const member = parsePermissions(everyone.permissions) & ~parsePermissions(base?.deny) | parsePermissions(base?.allow);
  const assigned = parsePermissions(role.permissions) & ~parsePermissions(base?.deny);
  return !hasPermission(member, access) && hasPermission((member | assigned) & ~parsePermissions(extra?.deny) | parsePermissions(extra?.allow), access);
}

export function tierDraft(listing?: RoleListing, role?: Role, trial?: RoleTrial): TierDraft {
  const benefits = listing?.role_benefits.benefits ?? [];
  return {
    listing, name: listing?.name ?? "", description: listing?.description ?? "", price: listing?.subscription_plans[0]?.price,
    channels: benefits.filter((b) => b.ref_type === 1), perks: benefits.filter((b) => b.ref_type === 2),
    allChannels: hasPermission(parsePermissions(role?.permissions), P.VIEW_CHANNEL),
    trialDays: trial?.active_trial?.interval_count ?? null, trialLimit: trial?.max_num_active_trial_users ?? null,
    emojiChanges: new Map(),
  };
}

export function fromTemplate(source: TierTemplate["listings"][number], channels: Channel[], price: number) {
  const draft = tierDraft();
  draft.name = source.name;
  draft.description = source.description;
  draft.image = source.image;
  draft.icon = { icon: source.image, unicode_emoji: null };
  draft.color = source.role_color;
  draft.price = price;
  draft.perks = source.additional_perks;
  draft.channels = source.channels.map((template) => {
    const existing = channels.find((channel) => channel.name === template.name && eligibleChannel(channel.type));
    return { ref_type: 1, ref_id: existing?.id ?? template.id, name: template.name, description: template.description,
      emoji_name: template.emoji_name, template: existing ? undefined : template };
  });
  return draft;
}

export function templatePrices(prices: number[], occupied: Set<number>, price: number) {
  if (prices.includes(price) && !occupied.has(price)) return [];
  const free = prices.filter((p) => !occupied.has(p));
  const higher = free.filter((p) => p > price);
  return (higher.length ? higher : free).slice(0, 3);
}

export function sameBenefit(a: Benefit, b: Benefit) {
  return a.ref_type === b.ref_type && a.ref_id === b.ref_id && a.name === b.name && a.description === b.description &&
    a.emoji_id === b.emoji_id && a.emoji_name === b.emoji_name;
}

export function listingPatch(draft: TierDraft, allChannels: boolean) {
  const { listing, name, description, image, price, channels, perks } = draft;
  const patch: Record<string, unknown> = {};
  if (listing?.name !== name) patch.name = name;
  if (listing?.description !== description) patch.description = description;
  if (!listing || price !== listing.subscription_plans[0]?.price) patch.price_tier = price;
  if (image != null) patch.image = image;
  if (!listing || draft.allChannels !== allChannels) patch.can_access_all_channels = draft.allChannels;
  const benefits = listing?.role_benefits.benefits;
  if (!benefits || benefits.length !== channels.length + perks.length ||
    !channels.every((b, i) => sameBenefit(b, benefits[i])) || !perks.every((b, i) => sameBenefit(b, benefits[channels.length + i]))) {
    patch.benefits = [...channels, ...perks].map(({ ref_type, ref_id, name, description, emoji_id, emoji_name }) =>
      ref_type === 1 && !name && !description && !emoji_id && !emoji_name ? { ref_type, ref_id } :
        { ref_type, ref_id, name, description, emoji_id, emoji_name });
  }
  return patch;
}

export function trialPatch(draft: TierDraft, trial?: RoleTrial) {
  const days = draft.trialDays;
  if (days === (trial?.active_trial?.interval_count ?? null) && (!days || draft.trialLimit === (trial?.max_num_active_trial_users ?? null))) return;
  return { trial: days == null ? null : { interval: 3, interval_count: days }, max_num_active_trial_users: draft.trialLimit };
}
