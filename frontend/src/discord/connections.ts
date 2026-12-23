import { fuzzy } from "@/utils/fuzzy";
import { isAccountText } from "@/utils/isAccountText";
import { snowflake } from "@/utils/snowflake";
import { ApplicationFlag, applicationFlags } from "./applicationFlags";
import { supportsConnectionMetadata } from "./connectionMetadata";
import type { User } from "./types";

export interface CreatorIntegration {
  id: string;
  type: "twitch" | "youtube";
  name: string;
  account: { id: string; name: string };
  enabled: boolean;
  user?: User | null;
  role_id?: string | null;
  subscriber_count?: number;
  synced_at?: string | null;
  syncing?: boolean;
  revoked?: boolean;
  expire_behavior?: 0 | 1;
  expire_grace_period?: number;
  enable_emoticons?: boolean;
}

export const gracePeriods = [1, 3, 7, 14, 30];

export type BrowserConnectionProvider = "amazon-music" | "battlenet" | "bluesky" | "bungie" | "ebay" | "epicgames" | "facebook" | "github" |
  "letterboxd" | "paypal" | "reddit" | "riotgames" | "roblox" | "spotify" | "steam" | "twitter" | CreatorIntegration["type"];

const identityProviders = new Set([
  "twitch", "youtube", "battlenet", "bluesky", "bungie", "leagueoflegends", "steam", "reddit", "facebook", "twitter",
  "spotify", "xbox", "github", "playstation", "epicgames", "riotgames", "roblox", "paypal", "ebay", "letterboxd",
  "crunchyroll", "domain", "amazon-music",
]);

export const identityScopeLabels = {
  "application_identities.write": "1zioRF",
  "managed_platform.application_identities.write": "4l1DWw",
} as const;

export function isProviderIdentityRequest(provider: string, scopes: string[]) {
  return identityProviders.has(provider) && Array.isArray(scopes) && scopes.length <= 2 &&
    scopes.includes("managed_platform.application_identities.write") && new Set(scopes).size === scopes.length &&
    scopes.every((scope) => scope === "managed_platform.application_identities.write" || scope === "activities.write");
}

export interface ConnectionData {
  type: string;
  id: string;
  name: string;
  verified: boolean;
  revoked: boolean;
  visibility: 0 | 1;
  metadata_visibility: 0 | 1;
  two_way_link?: boolean;
  integrations?: unknown[] | null;
  metadata?: Record<string, unknown> | null;
  show_activity: boolean;
  friend_sync: boolean;
}

export interface SubscriberServer {
  id: string;
  type: CreatorIntegration["type"];
  account: { id: string; name: string };
  guild: { id: string; name: string; icon: string | null };
}

export function subscriberServers(connection: ConnectionData): SubscriberServer[] {
  const { type, integrations } = connection;
  if ((type !== "twitch" && type !== "youtube") || connection.verified !== true || connection.revoked !== false ||
      !isAccountText(connection.id) || !isAccountText(connection.name) ||
      !Array.isArray(integrations) || !integrations.length) return [];
  const servers = new Map<string, SubscriberServer | null>();
  for (const raw of integrations) {
    if (!raw || typeof raw !== "object") continue;
    const { id, account, guild } = raw as Partial<SubscriberServer>;
    if (!(id === "twitch-partners" && type === "twitch") && !snowflake(id)) continue;
    if (servers.has(id) || !("type" in raw) || raw.type !== type || !guild || !snowflake(guild.id) || !isAccountText(guild.name) ||
        !account || !isAccountText(account.id) || !isAccountText(account.name)) {
      servers.set(id, null);
      continue;
    }
    const icon = typeof guild.icon === "string" && /^(?:a_)?[a-f0-9]{32}$/i.test(guild.icon) ? guild.icon : null;
    servers.set(id, { id, type, guild: { id: guild.id, name: guild.name, icon }, account: { id: account.id, name: account.name } });
  }
  return [...servers.values()].filter((row) => row !== null);
}

export interface AppAuthorization {
  id: string;
  application: { id: string; name: string; icon?: string | null; parent_id?: string | null };
  scopes: string[];
  connectedGame: boolean;
}

export interface AuthorizationData extends Omit<AppAuthorization, "connectedGame"> {
  application: AppAuthorization["application"] & {
    flags?: number | string | null;
    flags_new?: number | string | null;
    description?: string | null;
    privacy_policy_url?: string | null;
    terms_of_service_url?: string | null;
    bot?: { id: string; username?: string; bot?: boolean } | null;
  };
  disclosures?: number[] | null;
}

export function hasSocialLayerIntegration(application: Pick<AuthorizationData["application"], "flags_new" | "flags">): boolean {
  return (applicationFlags(application) & ApplicationFlag.SocialLayer) !== 0n;
}

export function authorizationDetails({ id, application, scopes }: AuthorizationData): AppAuthorization {
  if (!/^\d+$/.test(id) || !Array.isArray(scopes) || !scopes.every((scope) => typeof scope === "string")) {
    throw new Error("Invalid application authorization.");
  }
  const connectedGame = application.parent_id == null &&
    scopes.some((scope) => scope === "sdk.social_layer" || scope === "sdk.social_layer_presence") &&
    hasSocialLayerIntegration(application);
  return { id, application: { id: application.id, name: application.name, icon: application.icon, parent_id: application.parent_id }, scopes, connectedGame };
}

export function filterAuthorizedApps<T extends AppAuthorization>(apps: T[], query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return apps;
  return apps.filter(({ application }) => {
    const name = application.name.toLowerCase();
    return apps.length < 100 ? fuzzy(term, name) : name.includes(term);
  });
}

export type ConnectionSetting = "visibility" | "metadata_visibility" | "show_activity" | "friend_sync";
export interface ConnectedAccount extends Pick<ConnectionData, "type" | "id" | "name" | "verified" | "revoked"> {
  settings: Partial<Record<ConnectionSetting, boolean>>;
}

const activityProviders = new Set(["spotify", "xbox", "playstation", "playstation-stg", "crunchyroll"]);

export function connectionDetails(account: ConnectionData): ConnectedAccount {
  const { type, id, name, verified, revoked } = account;
  const settings: ConnectedAccount["settings"] = {};
  if (type !== "contacts") {
    settings.visibility = account.visibility === 1;
    if (supportsConnectionMetadata(type) && account.metadata && typeof account.metadata === "object" && !Array.isArray(account.metadata)) {
      settings.metadata_visibility = account.metadata_visibility === 1;
    }
  }
  if (!revoked && activityProviders.has(type)) settings.show_activity = account.show_activity;
  if (!revoked && (type === "contacts" || type === "facebook" || (type === "steam" && account.friend_sync))) {
    settings.friend_sync = account.friend_sync;
  }
  return { type, id, name, verified, revoked, settings };
}
