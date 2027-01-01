import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import type { DirectoryApplication } from "@/discord/appDirectory";
import type { AppInstallLink, InstallTarget } from "@/discord/appInstallLink";
import { isProviderIdentityRequest } from "@/discord/connections";
import type { OAuthRequest } from "@/discord/oauthLink";
import { accountScopes, unknownScope } from "@/discord/oauthScopes";
import { applicationWebURL } from "@/utils/externalURL";
import { ALL, hasPermission, Permissions, type PermissionName } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { isApplicationRestricted, isProjectApplication, useApplications } from "../applications";
import { getChannel } from "../channel";
import { getGuild, isJoinedGuild, useGuildStore } from "../guild";
import { useMemberStore } from "../member";
import { computePermissions } from "../permission";
import { getSelectedChannelId } from "../selected";
import { getCurrentUser, useUserStore } from "../user";
import { api } from "./messages";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";

type Integration = InstallTarget["type"];
interface GuildOption { id: string; name: string; permissions: bigint }
interface Authorization {
  user: { id: string };
  application: DirectoryApplication & { approximate_guild_count?: number | null };
  bot?: { id: string; public_flags?: number; approximate_guild_count?: number | null } | null;
  guilds?: { id: string; name: string; permissions: string }[];
  redirect_uri?: string | null;
}

const permissionOrder: PermissionName[] = [
  "ADMINISTRATOR", "MANAGE_GUILD", "MANAGE_ROLES", "MANAGE_CHANNELS", "KICK_MEMBERS", "BAN_MEMBERS", "CREATE_INSTANT_INVITE",
  "MANAGE_NICKNAMES", "CHANGE_NICKNAME", "MANAGE_GUILD_EXPRESSIONS", "CREATE_GUILD_EXPRESSIONS", "MANAGE_WEBHOOKS", "VIEW_AUDIT_LOG",
  "VIEW_CHANNEL", "MANAGE_EVENTS", "CREATE_EVENTS", "MODERATE_MEMBERS", "VIEW_GUILD_ANALYTICS", "VIEW_CREATOR_MONETIZATION_ANALYTICS",
  "USE_EXTERNAL_APPS", "SEND_MESSAGES", "SEND_MESSAGES_IN_THREADS", "CREATE_PUBLIC_THREADS", "CREATE_PRIVATE_THREADS", "SEND_TTS_MESSAGES",
  "MANAGE_MESSAGES", "MANAGE_THREADS", "EMBED_LINKS", "ATTACH_FILES", "READ_MESSAGE_HISTORY", "MENTION_EVERYONE", "ADD_REACTIONS",
  "USE_EXTERNAL_EMOJIS", "USE_EXTERNAL_STICKERS", "USE_APPLICATION_COMMANDS", "SEND_VOICE_MESSAGES", "SEND_POLLS", "PIN_MESSAGES",
  "BYPASS_SLOWMODE", "MANAGE_OFFICIAL_MESSAGES", "CONNECT", "SPEAK", "MUTE_MEMBERS", "DEAFEN_MEMBERS", "MOVE_MEMBERS", "USE_VAD",
  "PRIORITY_SPEAKER", "REQUEST_TO_SPEAK", "STREAM", "USE_EMBEDDED_ACTIVITIES", "USE_SOUNDBOARD", "USE_EXTERNAL_SOUNDS", "SET_VOICE_CHANNEL_STATUS",
];

export function installPermissions(mask: bigint) {
  return permissionOrder.filter((name) => hasPermission(mask, Permissions[name]));
}

function configured(app: DirectoryApplication) {
  const targets: InstallTarget[] = [];
  for (const type of [1, 0] as const) {
    const params = app.integration_types_config?.[type]?.oauth2_install_params;
    if (params) targets.push({ type, params });
  }
  return targets;
}

function hasInstallConfig(app: DirectoryApplication) {
  return app.integration_types_config?.[0]?.oauth2_install_params != null || app.integration_types_config?.[1]?.oauth2_install_params != null;
}

export function appInstallURL(app: DirectoryApplication) {
  if (app.custom_install_url) return app.custom_install_url;
  const query = new URLSearchParams({ client_id: app.id });
  if (app.install_params && !hasInstallConfig(app)) {
    const { permissions, scopes } = app.install_params;
    if (permissions != null) query.set("permissions", permissions);
    if (scopes) query.set("scope", scopes.join(" "));
  }
  return `https://discord.com/oauth2/authorize?${query}`;
}

function installState(app: DirectoryApplication | undefined, nsfwAllowed: boolean | null | undefined) {
  if (!app || !snowflake(app.id)) return "unavailable";
  if (isProjectApplication(app)) return "project";
  if (!app.name || isApplicationRestricted(app, nsfwAllowed)) return "unavailable";
  const configured = app.custom_install_url != null ? applicationWebURL(app.custom_install_url) : !!app.install_params || hasInstallConfig(app);
  return configured ? "available" : "unavailable";
}

export function canInstallApp(app: DirectoryApplication) {
  return installState(app, getCurrentUser()?.nsfw_allowed) === "available";
}

export function useAppInstallState(app?: DirectoryApplication) {
  const nsfwAllowed = useUserStore(() => getCurrentUser()?.nsfw_allowed);
  return useApplications(() => installState(app, nsfwAllowed));
}

export class OAuthErrorPage extends Error {}

function eligible(app: DirectoryApplication, id: string) {
  return app?.id === id && !!app.name && !isProjectApplication(app) && !isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed);
}

function guildAccess(id: string) {
  const guild = getGuild(id);
  return guild && !guild.unavailable && isJoinedGuild(id) ? computePermissions(guild) : 0n;
}

function allowedGuilds(rows: Authorization["guilds"]) {
  const choices: GuildOption[] = [];
  for (const row of rows ?? []) {
    if (!snowflake(row.id) || !/^\d{1,20}$/.test(row.permissions)) continue;
    const mask = BigInt(row.permissions);
    const available = guildAccess(row.id) & (hasPermission(mask, Permissions.ADMINISTRATOR) ? ALL : mask);
    if (hasPermission(available, Permissions.MANAGE_GUILD)) choices.push({ id: row.id, name: row.name, permissions: available });
  }
  return choices.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

export function useInstallGuilds(guilds: GuildOption[]) {
  const access = useShallow(() => guilds.map((guild) => guild.permissions & guildAccess(guild.id)));
  useGuildStore(access);
  useMemberStore(access);
  const masks = useUserStore(access);
  return useMemo(() => guilds.flatMap((guild, i) => {
    const permissions = masks[i];
    if (!hasPermission(permissions, Permissions.MANAGE_GUILD)) return [];
    return permissions === guild.permissions ? guild : { ...guild, permissions };
  }), [guilds, masks]);
}

export async function beginProviderIdentityConsent(session: PrivatePanelSession, id: string, provider: string, scopes: string[]) {
  if (!snowflake(id) || !isProviderIdentityRequest(provider, scopes)) throw new Error("Unsupported game identity request");
  const requested = scopes.slice();
  const { disclosures } = await session.request<{ disclosures: number[] }>("GET", `/applications/${id}/disclosures`);
  if (!Array.isArray(disclosures) || disclosures.some((n) => n !== 1 && n !== 2)) throw new Error("Unknown disclosure");
  const review = await loadConsent(session, id, 1, requested, 0n, disclosures, { provider });
  return { ...review, authorize: () => review.authorize(undefined, 0n) };
}

async function consent(session: PrivatePanelSession, id: string, { type, params }: InstallTarget, disclosures: number[], lockedGuildId?: string) {
  const scopes = params.scopes.filter((scope) => scope !== "rpc.api");
  if (scopes.includes("bot") && !scopes.includes("applications.commands")) scopes.push("applications.commands");
  const mask = params.permissions ?? "0";
  if (!scopes.length || scopes.some((scope) => scope !== "applications.commands" && (scope !== "bot" || type !== 0)) || !/^\d{1,20}$/.test(mask)) {
    throw new Error("Invalid app installation request");
  }
  const permissions = BigInt(mask);
  if ((permissions & ~ALL) !== 0n || (permissions && !scopes.includes("bot"))) throw new Error("Unsupported bot permissions");
  return loadConsent(session, id, type, scopes, permissions, disclosures, { lockedGuildId });
}

interface ConsentOptions {
  provider?: string;
  lockedGuildId?: string;
  oauth?: OAuthRequest;
}

function redirected(location: string, redirect: string | null | undefined) {
  const url = new URL(location);
  if (url.origin === "https://discord.com" && !url.username && !url.password && (url.pathname === "/oauth2/authorized" || url.pathname === "/oauth2/error")) return url;
  const target = redirect ? URL.parse(redirect) : null;
  if (!target || url.protocol !== target.protocol || url.host !== target.host || url.pathname !== target.pathname) throw new Error("The app was not authorized");
  return url;
}

function reviewedPermissions(scopes: string[], mask: string) {
  const permissions = scopes.includes("bot") ? BigInt(mask) : 0n;
  if ((permissions & ~ALL) !== 0n) throw new Error("Invalid permission(s) provided.");
  return permissions;
}

export async function beginOAuth(request: OAuthRequest, mounted: () => boolean) {
  const session = privatePanelSession(mounted);
  const invalid = unknownScope(request.scopes);
  if (invalid) throw new Error(`Invalid scope: ${invalid}`);
  const permissions = reviewedPermissions(request.scopes, request.permissions);
  const { disclosures } = await session.request<{ disclosures: number[] }>("GET", `/applications/${request.clientId}/disclosures`);
  if (!Array.isArray(disclosures) || disclosures.some((n) => n !== 1 && n !== 2)) throw new Error("Unknown disclosure");
  return loadConsent(session, request.clientId, request.integrationType ?? 0, request.scopes, permissions, disclosures, { oauth: request });
}

export async function webhookChannels(session: PrivatePanelSession, guildId: string) {
  const channels = await session.request<{ id: string; name: string }[]>("GET", "/oauth2/authorize/webhook-channels", undefined, { guild_id: [guildId] });
  return channels.sort((a, b) => a.name.localeCompare(b.name));
}

async function loadConsent(session: PrivatePanelSession, id: string, type: Integration, scopes: string[], permissions: bigint, disclosures: number[],
  { provider, lockedGuildId, oauth }: ConsentOptions) {
  const query: Record<string, string[]> = { client_id: [id], scope: [scopes.join(" ")] };
  for (const [name, value] of Object.entries(oauth?.grant ?? {})) query[name] = [value];
  const preview = { ...query, integration_type: [String(type)], ...(provider && { connected_account_provider: [provider] }) };
  const response = await (oauth ? api<Authorization>("GET", "/oauth2/authorize", undefined, preview) : session.request<Authorization>("GET", "/oauth2/authorize", undefined, preview));
  session.assertCurrent();
  const { application, redirect_uri: redirect } = response;
  const restricted = !!oauth && isApplicationRestricted(application, getCurrentUser()?.nsfw_allowed);
  if (!restricted && !eligible(application, id) || application?.id !== id || response.user?.id !== session.account || redirect && !oauth) throw new Error("Invalid consent target");
  const guilds = type === 0 ? allowedGuilds(lockedGuildId ? response.guilds?.filter((row) => row.id === lockedGuildId) : response.guilds) : [];
  if (lockedGuildId && guilds.length !== 1) throw new Error("Unavailable installation server");
  const webhook = type === 0 && scopes.includes("webhook.incoming");
  const needsGuild = type === 0 && (webhook || scopes.includes("bot") || scopes.includes("applications.commands"));
  const bot = response.bot?.id === id ? response.bot : undefined;
  const publicFlags = bot?.public_flags ?? 0;
  const verifiedBot = bot && Number.isSafeInteger(publicFlags) && publicFlags >= 0 ? !!(publicFlags & (1 << 16)) : undefined;
  const count = application.approximate_guild_count ?? bot?.approximate_guild_count;
  const guildCount = scopes.includes("bot") && count != null && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
  let submitted = false;
  async function send(approved: boolean, selected: bigint, guild?: GuildOption, channelId?: string) {
    const required = selected | Permissions.MANAGE_GUILD;
    const grant = privatePanelSession(() => {
      session.assertCurrent();
      return (!approved || eligible(application, id)) && (!guild || hasPermission(guild.permissions & guildAccess(guild.id), required));
    });
    submitted = true;
    const channel = getChannel(getSelectedChannelId());
    const body = {
      ...(guild && { guild_id: guild.id }), ...(guild && channelId && { webhook_channel_id: channelId }),
      permissions: String(selected), authorize: approved, integration_type: type,
      ...(provider && { connected_account_provider: provider }),
      location_context: { guild_id: channel?.guild_id ?? "10000", channel_id: channel?.id ?? "10000", channel_type: channel?.type ?? 10000 },
    };
    const answer = await (oauth
      ? api<{ location: string }>("POST", "/oauth2/authorize", body, query, undefined, undefined, grant.assertCurrent)
      : grant.request<{ location: string }>("POST", "/oauth2/authorize", body, query));
    return redirected(answer.location, redirect);
  }
  async function authorize(guildId: string | undefined, selected: bigint, channelId?: string) {
    session.assertCurrent();
    const guild = guilds.find((row) => row.id === guildId);
    if (submitted || (selected & ~permissions) !== 0n || (needsGuild ? !guild : guildId !== undefined) || webhook && !channelId) throw new Error("Invalid consent");
    const location = await send(true, selected, guild, channelId);
    const refused = location.pathname === "/oauth2/error" && location.origin === "https://discord.com";
    if (refused) throw new OAuthErrorPage(location.searchParams.get("error_description") ?? location.searchParams.get("error") ?? "");
    if (!oauth && (location.searchParams.has("error") || location.hash)) {
      throw new Error(location.searchParams.get("error_description") ?? "The app was not authorized");
    }
    try {
      await session.request("POST", `/applications/${id}/disclosures`, { disclosures });
      return { acknowledged: true, location };
    } catch {
      session.assertCurrent();
      return { acknowledged: false, location };
    }
  }
  return { application, restricted, type, scopes: oauth ? accountScopes(scopes) : scopes, permissions, disclosures, guilds, lockedGuildId, verifiedBot, guildCount,
    needsGuild, redirect: redirect ?? undefined, webhook: webhook ? (guildId: string) => webhookChannels(session, guildId) : undefined,
    authorize, deny: () => send(false, 0n) };
}

export async function beginAppInstall(source: DirectoryApplication | AppInstallLink, mounted: () => boolean) {
  const { id } = source;
  const link = "name" in source ? undefined : source;
  let app = "name" in source ? source : undefined;
  if (!snowflake(id) || (app ? app.custom_install_url || !canInstallApp(app) : isProjectApplication(source))) throw new Error("Invalid app");
  const session = privatePanelSession(() => mounted() && (app ? canInstallApp(app) : !isProjectApplication(source)) &&
    (source === app || !("name" in source) || !isApplicationRestricted(source, getCurrentUser()?.nsfw_allowed)));
  const modern = app && hasInstallConfig(app);
  const [details, { disclosures }] = await Promise.all([
    app && !modern ? app : session.request<DirectoryApplication>("GET", `/applications/${id}/public`, undefined, { with_guild: ["false"] }),
    session.request<{ disclosures: number[] }>("GET", `/applications/${id}/disclosures`),
  ]);
  if (!eligible(details, id) || details.custom_install_url != null || !Array.isArray(disclosures) || disclosures.some((n) => n !== 1 && n !== 2)) {
    throw new Error("Invalid app disclosure");
  }
  const targets = configured(details);
  if (!targets.length && details.install_params && !modern) targets.push({ type: 0, params: details.install_params });
  app = details;
  const lockedGuildId = link?.locked ? link.guildId : undefined;
  const requested = link?.target;
  if (requested || lockedGuildId) {
    const target = targets.find((row) => row.type === (lockedGuildId ? 0 : requested?.type));
    if (!target || requested?.params.scopes.includes("bot") && !target.params.scopes.includes("bot")) {
      throw new Error("Unsupported installation target");
    }
    targets.length = 1;
    targets[0] = requested ?? target;
  }
  if (!targets.length) throw new Error("No supported app installation");
  return { application: details, targets: targets.map((target) => ({
    type: target.type, select: () => consent(session, id, target, disclosures, lockedGuildId),
  })) };
}

export type AppInstall = Awaited<ReturnType<typeof beginAppInstall>>;
export type AppConsent = Awaited<ReturnType<typeof consent>>;
