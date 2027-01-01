import { useEffect, useState } from "react";
import { MEMBER_DIRECTORY, VIEW_BANS } from "@/discord/memberSearch";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import type { GuildDialog, GuildSettingsTab } from "@/markdown/guildLinks";
import { canUnlink } from "@/stores/actions/guildIntegrations";
import { linkedGameEnabled, useLinkedGameEnabled } from "@/stores/actions/linkedGameAccess";
import { canEditServerProfile } from "@/stores/actions/serverEditor";
import { loadWebPageMetadata, webPageListed, type WebPageMetadata } from "@/stores/actions/serverWebPage";
import { creatorAccess, isCreatorSection, needsCreatorDecision, useCreatorAccess } from "@/stores/actions/serverCreatorAccess";
import { canManageServerWelcome, getServerWelcome, useServerWelcomeAvailable } from "@/stores/serverWelcome";
import { getGuildChannels } from "@/stores/channel";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { getGuild, isJoinedGuild } from "@/stores/guild";
import { canUseMemberPages } from "@/stores/guildPages";
import { guildSpaceExperimentEnabled } from "@/stores/guildSpaceAccess";
import { getOfficialGuild, useOfficialGuild } from "@/stores/officialMessages";
import { computePermissions } from "@/stores/permission";
import { useWebPresence } from "@/stores/webPresence";
import { Permissions as P } from "@/utils/permissions";

const expressions = P.CREATE_GUILD_EXPRESSIONS | P.MANAGE_GUILD_EXPRESSIONS;
const integrations = P.MANAGE_GUILD | P.MANAGE_WEBHOOKS;
export const contextSettingsMask = integrations | expressions | P.MANAGE_ROLES | P.BAN_MEMBERS | P.MANAGE_NICKNAMES | P.VIEW_AUDIT_LOG;
export const settingsMask = contextSettingsMask | P.VIEW_GUILD_ANALYTICS | P.ADMINISTRATOR;

const pages = [
  { id: "profile", label: "txdaxf", group: "server", any: settingsMask },
  { id: "tag", label: "2QmKZ2", group: "server", any: P.MANAGE_GUILD },
  { id: "engagement", label: "6TAHbx", group: "server", any: settingsMask },
  { id: "boost-perks", label: "UKgg5N", group: "server", any: settingsMask },
  { id: "emoji", label: "sMOuuS", group: "expression", any: expressions },
  { id: "stickers", label: "R5nQkS", group: "expression", any: expressions },
  { id: "soundboard", label: "OWQNYr", group: "expression", any: expressions },
  { id: "official-messages", label: "xHEzFh", group: "expression", any: P.MANAGE_GUILD },
  { id: "members", label: "9Oq93m", group: "people", any: MEMBER_DIRECTORY },
  { id: "roles", label: "LPJmL/", group: "people", any: P.MANAGE_ROLES },
  { id: "invites", label: "YOt3Om", group: "people", any: P.MANAGE_GUILD },
  { id: "access", label: "YJlvBM", group: "people", any: P.MANAGE_GUILD },
  { id: "integrations", label: "CIsNZw", group: "apps", any: integrations },
  { id: "APP_DIRECTORY", label: "AKcFUj", group: "apps", any: settingsMask },
  { id: "linked-game", label: "SwOlOR", group: "apps", any: P.ADMINISTRATOR },
  { id: "safety", label: "suhY+Y", group: "moderation", any: P.MANAGE_GUILD },
  { id: "moderation", label: "suhY+Y", group: "moderation", any: P.MANAGE_GUILD },
  { id: "audit", label: "ZmrHfK", group: "moderation", any: P.VIEW_AUDIT_LOG },
  { id: "bans", label: "ZbeITS", group: "moderation", any: VIEW_BANS },
  { id: "automod", label: "IRFZwu", group: "moderation", any: P.MANAGE_GUILD },
  { id: "community", label: "8nY2LE", group: "community", any: P.MANAGE_GUILD | P.VIEW_GUILD_ANALYTICS },
  { id: "onboarding", label: "LdxCK/", group: "community", any: P.MANAGE_GUILD },
  { id: "analytics", label: "0wWfUG", group: "community", any: P.VIEW_GUILD_ANALYTICS },
  { id: "welcome", label: "2rkmDr", group: "community", any: P.MANAGE_GUILD },
  { id: "discovery", label: "kGlQGF", group: "community", any: P.MANAGE_GUILD },
  { id: "subscriptions", label: "KzCF/6", group: "community", any: P.ADMINISTRATOR },
  { id: "products", label: "X6h2gz", group: "community", any: P.ADMINISTRATOR },
  { id: "promo", label: "ipTYsk", group: "community", any: P.ADMINISTRATOR },
  { id: "template", label: "KUw7Ss", group: "actions", any: P.MANAGE_GUILD },
] as const;

function hasLinkedChannels(guildId: string) {
  return getGuildChannels(guildId).some(canUnlink);
}

export function useCanUnlinkChannels(guildId: string) {
  return useAccess(() => hasLinkedChannels(guildId));
}

export function useWebPageListed(guild: Guild | undefined) {
  const [metadata, setMetadata] = useState<{ id: string; value: WebPageMetadata }>();
  const id = guild?.id;
  const readable = useAccess(() => !!id && canEditServerProfile(id)) && guild?.features.includes("COMMUNITY");
  useEffect(() => {
    if (!id || !readable) return;
    let current = true;
    loadWebPageMetadata(id).then((value) => { if (current) setMetadata({ id, value }); }, () => undefined);
    return () => { current = false; };
  }, [id, readable]);
  return !!guild && webPageListed(guild, metadata?.id === id ? metadata?.value : undefined);
}

export function useGuildTabOptions(guild: Guild | undefined, canUnlinkChannels: boolean, webPage = !!guild && webPageListed(guild)) {
  const officialMessages = !!useOfficialGuild(guild?.id);
  const linkedGame = useLinkedGameEnabled(guild?.id ?? "");
  const welcome = useServerWelcomeAvailable(guild?.id) && !guild?.features.includes("GUILD_SERVER_GUIDE");
  const creator = useCreatorAccess(guild?.id ?? "");
  const webPresence = useWebPresence(guild?.id ?? "");
  return { webPage, webPresence, officialMessages, linkedGame, welcome, creator, canUnlinkChannels, community: guild?.features.includes("COMMUNITY") };
}

export function onboardingStatus(features: string[], step: number) {
  if (features.includes("GUILD_ONBOARDING")) return t("pPSmxg").toUpperCase();
  if (features.includes("GUILD_ONBOARDING_EVER_ENABLED")) return t("HDF4o/").toUpperCase();
  return step < 0 ? undefined : t("5r28iW", { count: step + 1, total: 5 });
}

type TabOptions = Partial<ReturnType<typeof useGuildTabOptions>>;

function visible({ id, any, group }: typeof pages[number], permissions: bigint, options: TabOptions) {
  if (!(permissions & settingsMask) && !options.canUnlinkChannels) return false;
  if (id === "discovery") return !!options.webPage && (any & permissions) !== 0n;
  return ((any & permissions) !== 0n || (options.canUnlinkChannels && (any === settingsMask || id === "integrations"))) &&
    (isCreatorSection(id) ? options.creator?.[id] : group !== "community" || options.community || (id === "community" && !!(permissions & P.MANAGE_GUILD))) &&
    (id !== "onboarding" || !!(permissions & P.MANAGE_ROLES)) && (id !== "welcome" || options.welcome) &&
    (id !== "linked-game" || options.linkedGame) &&
    (id !== "safety" || options.community) && ((id !== "moderation" && id !== "automod") || !options.community) &&
    (id !== "official-messages" || options.officialMessages);
}

function tabLabel({ id, label }: typeof pages[number], options: TabOptions) {
  if (id === "community" && !options.community) return "ElKTeb";
  if (id === "subscriptions" && !options.creator?.enabled) return "Tn7Koo";
  return id === "discovery" && options.webPresence ? "tdhddn" : label;
}

export function guildSettingsTabs(permissions: bigint, options: TabOptions = {}) {
  return pages.filter((page) => visible(page, permissions, options)).map((page) => ({ id: page.id, label: t(tabLabel(page, options)), group: page.group }));
}

type SafetyPage = Extract<GuildSettingsTab, `safety-${string}`>;

export function safetyPage(tab: string, community: boolean): SafetyPage | undefined {
  if (tab === "automod" && community) return "safety-automod";
  if (tab === "safety-raid" || tab === "safety-spam" || tab === "safety-automod" || tab === "safety-permissions") return tab;
}

export function settingsRoot(tab: string, community: boolean) {
  if (tab === "profile-visibility") return "profile";
  if (tab === "engagement-guild-space" || tab === "engagement-notifications") return "engagement";
  if (tab === "boost-perks-vanity") return "boost-perks";
  if (tab === "access-discoverable") return "access";
  if (tab === "integrations-links") return "integrations";
  if (tab === "onboarding-guide") return "onboarding";
  if (tab === "subscriptions-emoji" || tab === "subscriptions-tiers" || tab === "subscriptions-template" || tab === "subscriptions-onboard") return "subscriptions";
  return safetyPage(tab, community) ? "safety" : tab;
}

export function canOpenGuildTab(guildId: string, tab?: GuildSettingsTab): boolean {
  const guild = getGuild(guildId);
  if (!guild || !isJoinedGuild(guildId) || !canViewGuildContent(guildId)) return false;
  const permissions = computePermissions(guild);
  if (!tab) return (permissions & settingsMask) !== 0n || hasLinkedChannels(guildId);
  const root = settingsRoot(tab, guild.features.includes("COMMUNITY"));
  const page = pages.find(({ id }) => id === root);
  if (tab === "engagement-guild-space" && !guildSpaceExperimentEnabled(guildId)) return false;
  if (tab === "boost-perks-vanity" && !(permissions & P.ADMINISTRATOR)) return false;
  return !!page && !!visible(page, permissions, {
    canUnlinkChannels: (root === "integrations" || page.any === settingsMask) && (permissions & page.any) === 0n && hasLinkedChannels(guildId),
    officialMessages: tab === "official-messages" && !!getOfficialGuild(guildId),
    linkedGame: tab === "linked-game" && linkedGameEnabled(guildId),
    creator: isCreatorSection(root) ? creatorAccess(guildId, tab === "subscriptions-onboard" || tab === "subscriptions") : undefined,
    welcome: tab === "welcome" && canManageServerWelcome(guildId) && getServerWelcome(guildId)?.welcome_channels.length !== 0,
    community: guild.features.includes("COMMUNITY"),
    webPage: guild.features.includes("COMMUNITY") || webPageListed(guild),
  });
}

export function pendingCreatorLink(guildId: string, tab?: GuildSettingsTab) {
  return !!tab && isCreatorSection(settingsRoot(tab, false)) && needsCreatorDecision(guildId);
}

export function canOpenGuildDialog(target: GuildDialog) {
  if (target.action === "create") return true;
  if (target.action === "boosts") return canUseMemberPages(target.guildId);
  if (target.action === "notifications") return isJoinedGuild(target.guildId) && canViewGuildContent(target.guildId);
  return !target.guildId || canOpenGuildTab(target.guildId, target.tab) || pendingCreatorLink(target.guildId, target.tab);
}

export function useSettingsPermissions(guild: Guild | undefined): bigint {
  return useAccess(() => guild && canViewGuildContent(guild.id) ? computePermissions(guild) : 0n);
}
