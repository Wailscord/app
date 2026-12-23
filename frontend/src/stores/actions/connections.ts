import { create } from "zustand";
import { authorizationDetails, connectionDetails, subscriberServers, type AppAuthorization, type AuthorizationData,
  type ConnectedAccount, type ConnectionData, type ConnectionSetting, type SubscriberServer } from "@/discord/connections";
import { applicationFlags, ApplicationFlag } from "@/discord/applicationFlags";
import { connectionMetadata, supportsConnectionMetadata } from "@/discord/connectionMetadata";
import { applicationWebURL } from "@/utils/externalURL";
import { compareIds, snowflake } from "@/utils/snowflake";
import { emit, on } from "../dispatcher";
import { getGuild, isUnavailable } from "../guild";
import { getCurrentUserId, useUserStore } from "../user";
import { useLurkingStore } from "../lurking";
import { openConsoleConnectionAuthorization, type ConsoleProvider } from "../consoleConnectionAuthorization";
import { api } from "./messages";
import { privatePanelSession } from "./privatePanelSession";

const connections = "/users/@me/connections";
const authorizations = "/oauth2/tokens";

function accountPath({ type, id }: ConnectedAccount) {
  if (!/^[a-z0-9_-]+$/.test(type) || !id || id === "." || id === "..") throw new Error("Invalid connection.");
  return `${connections}/${type}/${encodeURIComponent(id)}`;
}

function refreshProfile() {
  const id = getCurrentUserId();
  if (id) emit("USER_PROFILE_UPDATE", { user: { id } });
}

async function loadConnections() {
  const assertCurrent = authorizationSession();
  const accounts = await api<ConnectionData[]>("GET", connections);
  assertCurrent();
  return accounts;
}

export async function fetchConnections() {
  return (await loadConnections()).map(connectionDetails);
}

function settingsConnection(raw: ConnectionData) {
  return {
    ...connectionDetails(raw),
    details: raw.revoked ? undefined : connectionMetadata(raw.type, raw.metadata),
    twoWayLink: raw.two_way_link === true,
    servers: subscriberServers(raw),
  };
}

export type SettingsConnection = ReturnType<typeof settingsConnection>;

export async function fetchSettingsConnections() {
  return (await loadConnections()).map(settingsConnection);
}

let connectionsRevision = 0;
on("USER_CONNECTIONS_UPDATE", () => { connectionsRevision++; });
const joining = new Set<string>();

export async function joinSubscriberServer(account: SettingsConnection, server: SubscriberServer, mounted: () => boolean) {
  const revision = connectionsRevision;
  const guildId = server.guild.id;
  const session = privatePanelSession(() => mounted() && revision === connectionsRevision);
  function beforeJoin() {
    if (getGuild(guildId) || isUnavailable(guildId)) throw new DOMException("Membership changed", "AbortError");
  }
  if (account.revoked || !account.verified || !account.servers.includes(server) || joining.has(guildId)) {
    throw new DOMException("This connection is no longer available", "AbortError");
  }
  beforeJoin();
  joining.add(guildId);
  try {
    const accounts = await session.request<ConnectionData[]>("GET", connections);
    const matching = accounts.filter((row) => row.type === account.type && row.id === account.id);
    const current = matching.length === 1 && matching[0].name === account.name &&
      subscriberServers(matching[0]).find((row) => row.id === server.id);
    if (!current || current.type !== server.type || current.guild.id !== guildId || current.guild.name !== server.guild.name ||
        current.guild.icon !== server.guild.icon || current.account.id !== server.account.id || current.account.name !== server.account.name) {
      throw new DOMException("This subscription changed", "AbortError");
    }
    await session.request("POST", `/integrations/${current.id}/join`, undefined, undefined, beforeJoin);
  } finally { joining.delete(guildId); }
}

export async function refreshConnection(account: SettingsConnection) {
  if (account.revoked || !account.verified || (!account.details && !supportsConnectionMetadata(account.type))) {
    throw new Error("This connection cannot be refreshed.");
  }
  const assertCurrent = authorizationSession();
  await api<void>("POST", `${accountPath(account)}/refresh`);
  assertCurrent();
  const rows = await loadConnections();
  assertCurrent();
  const updated = rows.find((row) => row.type === account.type && row.id === account.id);
  if (!updated || updated.revoked || !updated.verified) throw new Error("This connection is no longer available.");
  refreshProfile();
  return settingsConnection(updated);
}

export function openConnectionAuthorization(provider: ConsoleProvider): Promise<void> {
  return openConsoleConnectionAuthorization(provider);
}

async function patchConnection(account: ConnectedAccount, field: ConnectionSetting, enabled: boolean) {
  if (!Object.hasOwn(account.settings, field) || (field === "metadata_visibility" && !account.settings.visibility)) {
    throw new Error("This account doesn’t support that setting.");
  }
  if (enabled && (account.revoked || !account.verified)) throw new Error("Reconnect this account first.");
  const assertCurrent = authorizationSession();
  const value = field === "visibility" || field === "metadata_visibility" ? Number(enabled) : enabled;
  const updated = await api<ConnectionData>("PATCH", accountPath(account), { [field]: value });
  assertCurrent();
  if (updated.id !== account.id || updated.type !== account.type || updated[field] !== value ||
      (enabled && (updated.revoked || !updated.verified || (field === "metadata_visibility" && updated.visibility !== 1)))) {
    throw new Error("Discord didn’t save this setting.");
  }
  refreshProfile();
  return updated;
}

export async function updateConnection(account: ConnectedAccount, field: ConnectionSetting, enabled: boolean) {
  return connectionDetails(await patchConnection(account, field, enabled));
}

export async function updateSettingsConnection(account: SettingsConnection, field: ConnectionSetting, enabled: boolean) {
  return settingsConnection(await patchConnection(account, field, enabled));
}

export async function disconnectAccount(account: ConnectedAccount) {
  const assertCurrent = authorizationSession();
  await api<void>("DELETE", accountPath(account));
  assertCurrent();
  refreshProfile();
}

function authorizationSession() {
  const { currentUserId, authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  return () => {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    if (user.currentUserId !== currentUserId || user.authSession !== authSession || gateway.generation !== generation || gateway.sessionId !== sessionId) {
      throw new DOMException("The Discord session changed", "AbortError");
    }
  };
}

export const useAuthorizationRevision = create(() => 0);
let fullRead: ReturnType<typeof readAuthorizations> | undefined;
const targeted = new Set<{ ids: string[]; stale: boolean }>();

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_OPEN", "CONNECTION_CLOSED", "USER_CONNECTIONS_UPDATE", "OAUTH2_TOKEN_CREATE", "OAUTH2_TOKEN_DELETE"], () => {
  fullRead = undefined;
  targeted.clear();
  useAuthorizationRevision.setState((version) => version + 1, true);
});

function grantSession() {
  const assertCurrent = authorizationSession();
  const revision = useAuthorizationRevision.getState();
  return () => {
    assertCurrent();
    if (revision !== useAuthorizationRevision.getState()) throw new DOMException("Application grants changed", "AbortError");
  };
}

async function readAuthorizations(applicationIds?: string[]) {
  const assertCurrent = grantSession();
  const read = applicationIds && { ids: applicationIds, stale: false };
  if (read) targeted.add(read);
  try {
    const data = await api<AuthorizationData[]>("GET", authorizations, undefined, applicationIds ? { application_ids: applicationIds } : undefined);
    assertCurrent();
    if (read?.stale) throw new DOMException("Application grants changed", "AbortError");
    const tokens: Record<string, AppAuthorization | null> = Object.fromEntries(applicationIds?.map((id) => [id, null]) ?? []);
    const latest = new Map<string, AuthorizationData>();
    for (const row of data) {
      const id = row.application.id;
      if (applicationIds && !Object.hasOwn(tokens, id)) continue;
      if (!snowflake(id) || !snowflake(row.id)) throw new Error("Invalid application authorization.");
      if (compareIds(row.id, latest.get(id)?.id) > 0) latest.set(id, row);
    }
    for (const [id, row] of latest) tokens[id] = authorizationDetails(row);
    for (const earlier of targeted) {
      if (earlier === read) break;
      if (!read || earlier.ids.some((id) => Object.hasOwn(tokens, id))) earlier.stale = true;
    }
    emit("USER_AUTHORIZED_APPS_UPDATE", { isFullFetch: !read, tokens });
    return { tokens, latest };
  } finally {
    if (read) targeted.delete(read);
  }
}

function loadAuthorizations() {
  if (fullRead) return fullRead;
  const revision = useAuthorizationRevision.getState();
  const request = readAuthorizations().finally(() => {
    if (fullRead === request) fullRead = undefined;
  });
  if (revision === useAuthorizationRevision.getState()) fullRead = request;
  return request;
}

export async function fetchLatestAuthorization(applicationId: string): Promise<AppAuthorization | null> {
  const assertCurrent = grantSession();
  while (fullRead) {
    await fullRead;
    assertCurrent();
  }
  return (await readAuthorizations([applicationId])).tokens[applicationId];
}

export async function fetchAuthorizations(applicationIds?: string[]): Promise<AppAuthorization[]> {
  const filter = applicationIds && fullRead ? new Set(applicationIds) : null;
  const { tokens, latest } = await (applicationIds && !filter ? readAuthorizations(applicationIds) : loadAuthorizations());
  const grants: AppAuthorization[] = [];
  for (const id of latest.keys()) {
    const grant = tokens[id];
    if (grant && (!filter || filter.has(id))) grants.push(grant);
  }
  return grants;
}

export interface AuthorizedApp extends AppAuthorization {
  publisher: boolean;
  botName?: string;
  description?: string;
  terms?: string;
  privacy?: string;
  disclosures: (1 | 2)[];
}

export async function fetchAuthorizedApps() {
  const { tokens, latest } = await loadAuthorizations();
  const apps: AuthorizedApp[] = [];
  for (const { application, disclosures } of latest.values()) {
    const grant = tokens[application.id];
    if (!grant || grant.application.parent_id != null) continue;
    const { bot, description, terms_of_service_url: terms, privacy_policy_url: privacy } = application;
    apps.push({
      ...grant,
      publisher: (applicationFlags(application) & ApplicationFlag.Parent) !== 0n,
      botName: bot?.bot === true && bot.id === application.id && typeof bot.username === "string" ? bot.username : undefined,
      description: typeof description === "string" ? description : undefined,
      terms: typeof terms === "string" ? applicationWebURL(terms) : undefined,
      privacy: typeof privacy === "string" ? applicationWebURL(privacy) : undefined,
      disclosures: Array.isArray(disclosures) ? disclosures.filter((n) => n === 1 || n === 2) : [],
    });
  }
  return apps.sort((a, b) => compareIds(b.id, a.id));
}

export async function fetchConnectedGames() {
  const { tokens } = await loadAuthorizations();
  const games: AppAuthorization["application"][] = [];
  for (const id in tokens) {
    const grant = tokens[id];
    if (grant?.connectedGame) games.push(grant.application);
  }
  return games.sort((a, b) => compareIds(b.id, a.id));
}

export async function revokeAuthorization(grant: { id: string; application: { id: string } }) {
  if (!snowflake(grant.id) || !snowflake(grant.application.id)) throw new Error("Invalid application authorization.");
  const assertCurrent = authorizationSession();
  await api<void>("DELETE", `${authorizations}/${grant.id}`);
  assertCurrent();
  emit("OAUTH2_TOKEN_DELETE", { id: grant.id, applicationId: grant.application.id });
  refreshProfile();
}
