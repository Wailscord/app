import { snowflake } from "@/utils/snowflake";

const sections = {
  profile: "profile",
  "profile/profile-visibility": "profile-visibility",
  tag: "tag",
  access: "access",
  overview: "profile",
  "overview/display": "profile",
  "overview/default-notifications": "engagement-notifications",
  engagement: "engagement",
  "engagement/engagement-guild-space": "engagement-guild-space",
  "guild-space": "engagement-guild-space",
  "boost-perks": "boost-perks",
  "boost-perks/boost-perks-vanity-url": "boost-perks-vanity",
  community: "community",
  onboarding: "onboarding",
  "onboarding/server-guide": "onboarding-guide",
  analytics: "analytics",
  "community-welcome": "welcome",
  "linked-game-organization": "linked-game",
  "role-subscriptions": "subscriptions",
  "role-subscriptions/role-subscription-emoji": "subscriptions-emoji",
  "role-subscriptions/role-subscription-tiers": "subscriptions-tiers",
  "role-subscriptions/role-subscription-tier-template": "subscriptions-template",
  "guild-products": "products",
  "role-subscriptions-store-page": "promo",
  "discovery-landing-page": "discovery",
  "access/access-discoverable": "access-discoverable",
  safety: "safety",
  "safety/safety-overview": "safety",
  "safety/safety-automod": "safety-automod",
  "safety/safety-captcha-and-raid-protection": "safety-raid",
  "safety/safety-dm-and-spam-protection": "safety-spam",
  "safety/safety-permissions": "safety-permissions",
  "member-verification": "safety-spam",
  moderation: "moderation",
  "guild-automod": "automod",
  emoji: "emoji",
  stickers: "stickers",
  soundboard: "soundboard",
  "official-messages": "official-messages",
  members: "members",
  roles: "roles",
  "instant-invites": "invites",
  invites: "invites",
  integrations: "integrations",
  "app-directory": "APP_DIRECTORY",
  "audit-log": "audit",
  bans: "bans",
  "guild-templates": "template",
} as const;

type Section = keyof typeof sections;
export type GuildSettingsTab = typeof sections[Section] | "subscriptions-onboard";
export type GuildDialog = { kind: "guildDialog" } & (
  | { action: "create" }
  | { action: "notifications"; guildId: string }
  | { action: "boosts"; guildId: string }
  | { action: "settings"; guildId?: string; tab?: GuildSettingsTab }
);

export function guildDialog(path: string): GuildDialog | undefined {
  const onboarding = /^\/channels\/(\d{1,20})\/server-monetization-onboarding\/?(?:[?#]|$)/.exec(path);
  if (onboarding && snowflake(onboarding[1])) return { kind: "guildDialog", action: "settings", guildId: onboarding[1], tab: "subscriptions-onboard" };
  if (/^\/guilds\/create\/?(?:[?#]|$)/.test(path)) return { kind: "guildDialog", action: "create" };
  const match = /^\/guilds\/(?:(\d{1,20})\/)?(notification-settings|premium-guild-subscriptions|settings(?:\/[A-Za-z_-]{1,64}){0,2})\/?(?:[?#]|$)/.exec(path);
  if (!match) return;
  const [, guildId, page] = match;
  if (guildId != null && !snowflake(guildId)) return;
  if (page === "notification-settings") return guildId ? { kind: "guildDialog", action: "notifications", guildId } : undefined;
  if (page === "premium-guild-subscriptions") return guildId ? { kind: "guildDialog", action: "boosts", guildId } : undefined;
  if (page === "settings") return { kind: "guildDialog", action: "settings", guildId };
  const section = page.slice("settings/".length).toLowerCase().replaceAll("_", "-");
  if (guildId == null && section === "role-subscriptions" && path.includes("?")) {
    const feature = new URLSearchParams(path.slice(path.indexOf("?") + 1).split("#", 1)[0]).getAll("feature");
    if (feature.length === 1 && feature[0] === "server-subscriptions-onboarding") return { kind: "guildDialog", action: "settings", tab: "subscriptions-onboard" };
    if (feature.length === 1 && feature[0] === "server-subscriptions-create-tier-from-template") return { kind: "guildDialog", action: "settings", tab: "subscriptions-template" };
  }
  if (Object.hasOwn(sections, section)) return { kind: "guildDialog", action: "settings", guildId, tab: sections[section as Section] };
}

export const communityTargets = { home: "@home", guide: "@home", browse: "channel-browser", customize: "customize-community" } as const;
export type GuildPage = keyof typeof communityTargets | "linked-roles";
export type CommunitySection = typeof communityTargets[keyof typeof communityTargets];

export function isCommunitySection(page: string): page is CommunitySection {
  return page === "@home" || page === "channel-browser" || page === "customize-community";
}

export function communityPage(path: string) {
  const match = /^\/channels\/(\d{1,20})\/(home|guide|browse|customize|linked-roles)(?:\/(\d{1,20}))?\/?(?:[?#]|$)/.exec(path);
  if (!match || !snowflake(match[1]) || (match[3] != null && !snowflake(match[3]))) return;
  const page = match[2] as GuildPage;
  return { kind: "guildPage", guildId: match[1], page, itemId: match[3] } as const;
}

export function boostLink(path: string) {
  const match = /^\/channels\/(\d{1,20})\/boosts\/?(?:\?([^#]*))?(?:#.*)?$/.exec(path);
  if (!match || !snowflake(match[1])) return;
  const [, guildId, search] = match;
  const base = `/channels/${guildId}/boosts`;
  if (search) {
    const query = new URLSearchParams(search);
    const ids = query.getAll(query.has("powerupId") ? "powerupId" : "powerupSkuId");
    const id = ids[0];
    if (ids.length === 1 && (id === "guildTagsBadgePacks" || snowflake(id))) {
      return { guildId, powerupId: id, path: `${base}?powerupId=${id}` };
    }
  }
  return { guildId, path: base };
}

export function guildFeature(path: string) {
  const match = /^(\/channels\/(\d{1,20})\/(@home|channel-browser|customize-community|onboarding|official-messages|guild-space|role-subscriptions|member-safety|member-applications))\/?(?:[?#]|$)/.exec(path);
  if (match && snowflake(match[2])) return { path: match[1], guildId: match[2], page: match[3] };
}
