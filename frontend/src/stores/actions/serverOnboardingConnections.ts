import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import type { Connection } from "@/views/guilds/onboarding";
import { getApplication } from "../applications";
import { getGuildExperimentBucket, useGuildExperimentBucket } from "../experiments";
import { getGuild } from "../guild";
import { can } from "../permission";
import type { PrivatePanelSession } from "./privatePanelSession";

const experiment = murmurhash3("2026-12-community-account-link-onboarding");
export const maxConnections = 10;
export const maxConnectionDescription = 100;

export function onboardingConnectionsEnabled(guildId: string) {
  return getGuildExperimentBucket(guildId, experiment) === 1;
}

export function useOnboardingConnectionsEnabled(guildId: string) {
  return useGuildExperimentBucket(guildId, experiment) === 1;
}

export const connectionProviders = [
  "twitch", "youtube", "battlenet", "bluesky", "bungie", "steam", "reddit", "facebook", "twitter", "spotify", "xbox",
  "github", "playstation", "epicgames", "riotgames", "roblox", "paypal", "ebay", "letterboxd", "crunchyroll", "amazon-music",
];
const savedProviders = new Set([...connectionProviders, "samsung", "soundcloud", "tiktok", "meta_quest_or_horizon"]);

export function connectionKey(item: Connection) {
  return item.connection_type === 0 ? `app:${item.application_id}` : `provider:${item.provider_id}`;
}

export interface ConnectionApplication { id: string; name: string; icon?: string | null }
interface Catalog {
  guildId: string;
  ids: Promise<string[]>;
  apps: Map<string, ConnectionApplication>;
}
const catalogs = new WeakMap<PrivatePanelSession, Catalog>();

function assertAccess(guild: Guild | undefined) {
  if (!guild?.features.includes("COMMUNITY") || !onboardingConnectionsEnabled(guild.id) ||
    !can(Permissions.MANAGE_GUILD, guild) || !can(Permissions.MANAGE_ROLES, guild)) throw new Error(t("PD09Sl"));
}

export function connectionApplications(session: PrivatePanelSession, guildId: string) {
  const catalog = catalogs.get(session);
  return catalog?.guildId === guildId ? catalog.apps : undefined;
}

export async function loadConnectionApplications(session: PrivatePanelSession, guildId: string, update: (loading: string[]) => void) {
  function authorize() {
    session.assertCurrent();
    assertAccess(getGuild(guildId));
  }
  authorize();
  let catalog = catalogs.get(session);
  if (catalog?.guildId !== guildId) {
    const ids = session.request<{ application_ids: string[] }>("GET", `/guilds/${guildId}/onboarding/allowed-applications`, undefined, undefined, authorize)
      .then((body) => Array.isArray(body?.application_ids) ? [...new Set(body.application_ids.filter(snowflake))] : [], () => []);
    catalog = { guildId, ids, apps: new Map() };
    catalogs.set(session, catalog);
  }
  const { apps } = catalog;
  const ids = await catalog.ids;
  authorize();
  const loading = new Set<string>();
  for (const id of ids) {
    const cached = getApplication(id);
    if (cached) apps.set(id, cached);
    else if (!apps.has(id)) loading.add(id);
  }
  update([...loading]);
  await Promise.all(Array.from(loading, async (id) => {
    const app = await session.request<ConnectionApplication>("GET", `/applications/${id}/public`, undefined, { with_guild: ["false"] }, authorize)
      .catch(() => undefined);
    authorize();
    if (app?.id === id && typeof app.name === "string" && app.name.trim() && (app.icon == null || typeof app.icon === "string")) apps.set(id, app);
    loading.delete(id);
    update([...loading]);
  }));
}

interface ValidationScope { session: PrivatePanelSession; original: Connection[] }

export function validateConnections(guild: Guild, connections: Connection[], scope?: ValidationScope): void {
  assertAccess(guild);
  scope?.session.assertCurrent();
  if (!Array.isArray(connections)) throw new Error(t("PD09Sl"));
  if (connections.length > maxConnections) throw new Error(t("Nc7guW", { max: maxConnections }));
  const seen = new Set<string>();
  for (const item of connections) {
    const invalid = () => new Error(`${t("joNLrt")}: ${t("851k93")}`);
    if (item?.connection_type === 0) {
      if (!snowflake(item.application_id) || ("provider_id" in item && item.provider_id != null)) throw invalid();
    } else if (item?.connection_type === 1) {
      if (!savedProviders.has(item.provider_id) || ("application_id" in item && item.application_id != null)) throw invalid();
    } else throw invalid();
    const key = connectionKey(item);
    if (seen.has(key)) throw new Error(`${t("joNLrt")}: ${t("wwXl5h")}`);
    seen.add(key);
    if (scope && !scope.original.some((row) => connectionKey(row) === key)) {
      if (item.connection_type === 0 ? !connectionApplications(scope.session, guild.id)?.has(item.application_id)
        : !connectionProviders.includes(item.provider_id)) throw invalid();
    }
    if (item.description != null && (typeof item.description !== "string" || item.description.length > maxConnectionDescription)) {
      throw new Error(`${t("WoyrU8")}: ${t("ycEPx/", { maximum: maxConnectionDescription })}`);
    }
  }
}
