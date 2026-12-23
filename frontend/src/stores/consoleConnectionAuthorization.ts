import { Browser } from "@wailsio/runtime";
import { clientPlatform } from "@/platform/phone";
import type { OAuthApplication } from "@/views/connections/OAuthConsent";
import type { ConnectedAccount, ConnectionData } from "@/discord/connections";
import { gameIsRestricted, type GameRecord } from "@/discord/games";
import { isMock } from "@/platform/native";
import { defineStore } from "./core";
import { onDispatch } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUser, getCurrentUserId, useUserStore } from "./user";
import { fetchConnections } from "./actions/connections";
import { api, DiscordAPIError } from "./actions/messages";
import { getChannel } from "./channel";
import { getSelectedChannelId } from "./selected";

export type ConsoleProvider = "xbox" | "playstation" | "crunchyroll";
export type ConsoleAuthorizationStep = "landing" | "pre-connect" | "waiting" | "discord-consent" | "error" | "success";

export const consoleApplications = {
  xbox: { id: "622174530214821906", scopes: ["voice", "dm_channels.read", "guilds", "guilds.members.read", "identify", "connections", "activities.read"] },
  playstation: { id: "1008890872156405890", scopes: ["voice", "dm_channels.read", "guilds", "guilds.members.read", "identify", "connections"] },
  crunchyroll: { id: "981509069309354054", scopes: ["activities.write", "email", "identify"] },
} as const;

export interface ConsoleConsent {
  application: OAuthApplication;
  disclosures: number[];
}

export interface ConsoleAuthorizationFlow {
  id: number;
  provider: ConsoleProvider;
  step: ConsoleAuthorizationStep;
  busy: boolean;
  reconnecting: boolean;
  consent?: ConsoleConsent;
  errorCode?: number;
}

export const useConsoleConnectionAuthorization = defineStore<{ v: number; flow: ConsoleAuthorizationFlow | null }>(() => ({ v: 0, flow: null }));

interface ConsoleSession {
  id: number;
  provider: ConsoleProvider;
  account: string;
  generation: number;
  gatewaySession: string;
  authSession: { hash: string } | null;
  controller: AbortController;
  restricted?: boolean;
  attempt: number;
  expectedState?: string;
  callback?: { code: string; state: string };
  mounted: boolean;
  opened: Promise<void>;
  resolveOpened(): void;
  rejectOpened(error: Error): void;
  cleanup: (() => void)[];
}

let sequence = 0;
let session: ConsoleSession | undefined;

function active(s: ConsoleSession): boolean {
  const gateway = useLurkingStore.getState();
  return session === s && getCurrentUserId() === s.account && gateway.generation === s.generation &&
    gateway.sessionId === s.gatewaySession && gateway.connected && useUserStore.getState().authSession === s.authSession &&
    (!s.restricted || getCurrentUser()?.nsfw_allowed === true);
}

function requireSession(s: ConsoleSession): void {
  if (!active(s)) throw new DOMException("The Discord session changed", "AbortError");
}

function update(s: ConsoleSession, patch: Partial<ConsoleAuthorizationFlow>): void {
  if (active(s)) useConsoleConnectionAuthorization.setState(({ flow }) => ({ flow: flow?.id === s.id ? { ...flow, ...patch } : flow }));
}

function fail(s: ConsoleSession, error: unknown): void {
  if (!active(s)) return;
  s.attempt++;
  s.expectedState = undefined;
  s.callback = undefined;
  update(s, { step: "error", busy: false, consent: undefined, errorCode: error instanceof DiscordAPIError ? error.code : undefined });
}

export function closeConsoleConnectionAuthorization(id: number): void {
  const s = session;
  if (!s || s.id !== id) return;
  session = undefined;
  s.controller.abort();
  s.expectedState = undefined;
  s.callback = undefined;
  for (const cleanup of s.cleanup) cleanup();
  useConsoleConnectionAuthorization.setState({ flow: null });
  if (!s.mounted) s.rejectOpened(new DOMException("Connection authorization closed", "AbortError"));
}

export function acknowledgeConsoleAuthorizationOpened(id: number): void {
  const s = session;
  if (!s || s.id !== id || !active(s)) return;
  s.mounted = true;
  s.resolveOpened();
}

export function openConsoleConnectionAuthorization(provider: ConsoleProvider): Promise<void> {
  const account = getCurrentUserId(), gateway = useLurkingStore.getState();
  if (!account || !gateway.connected || !gateway.sessionId) return Promise.reject(new Error("A connected Discord session is required."));
  if (session?.provider === provider && active(session)) return session.opened;
  if (session) closeConsoleConnectionAuthorization(session.id);
  let resolveOpened!: () => void, rejectOpened!: (error: Error) => void;
  const opened = new Promise<void>((resolve, reject) => { resolveOpened = resolve; rejectOpened = reject; });
  const s: ConsoleSession = {
    id: ++sequence, provider, account, generation: gateway.generation, gatewaySession: gateway.sessionId,
    authSession: useUserStore.getState().authSession, controller: new AbortController(), attempt: 0, mounted: false,
    opened, resolveOpened, rejectOpened, cleanup: [],
  };
  session = s;
  const invalidate = () => { if (!active(s)) closeConsoleConnectionAuthorization(s.id); };
  s.cleanup.push(useUserStore.subscribe(invalidate), useLurkingStore.subscribe(invalidate), onDispatch((event) => {
    if (!active(s)) return;
    if (event.t === "USER_CONNECTIONS_LINK_CALLBACK") receiveCallback(s, event.d);
  }));
  useConsoleConnectionAuthorization.setState({ flow: { id: s.id, provider, step: "landing", busy: false, reconnecting: false } });
  void api<(ConnectionData & { two_way_link?: boolean })[]>("GET", "/users/@me/connections", undefined, undefined, undefined, s.controller.signal).then((accounts) => {
    update(s, { reconnecting: accounts.some((account) => account.type === provider && account.two_way_link === false) });
  }).catch((error: unknown) => {
    if (useConsoleConnectionAuthorization.getState().flow?.step === "landing") fail(s, error);
  });
  return opened;
}

function oauthQuery(provider: ConsoleProvider): Record<string, string[]> {
  const application = consoleApplications[provider];
  return {
    client_id: [application.id], scope: [application.scopes.join(" ")], response_type: ["code"],
    ...(provider === "playstation" ? { redirect_uri: ["https://discord.com/connections/playstation/link"] } : {}),
  };
}

function receiveCallback(s: ConsoleSession, value: unknown): void {
  if (typeof value !== "object" || value == null) return;
  const callback = value as Record<string, unknown>;
  if (callback.provider !== s.provider || !s.expectedState || callback.callback_state !== s.expectedState ||
    typeof callback.callback_code !== "string" || !callback.callback_code || useConsoleConnectionAuthorization.getState().flow?.step !== "waiting") return;
  s.callback = { code: callback.callback_code, state: s.expectedState };
  s.expectedState = undefined;
  update(s, { step: "discord-consent", busy: true });
  void loadConsent(s).catch((error: unknown) => fail(s, error));
}

async function loadConsent(s: ConsoleSession): Promise<void> {
  const { id } = consoleApplications[s.provider];
  const [authorization, disclosures] = await Promise.all([
    api<{ application: OAuthApplication & Pick<GameRecord, "content_classification">; user: { id: string } }>("GET", "/oauth2/authorize", undefined,
      { ...oauthQuery(s.provider), integration_type: ["0"] }, undefined, s.controller.signal),
    api<{ disclosures: number[] }>("GET", `/applications/${id}/disclosures`, undefined, undefined, undefined, s.controller.signal),
  ]);
  requireSession(s);
  if (authorization.application?.id !== id || authorization.user?.id !== s.account || typeof authorization.application.name !== "string" || !authorization.application.name ||
    !Array.isArray(disclosures.disclosures) || disclosures.disclosures.some((id) => id !== 1 && id !== 2)) {
    throw new Error("Discord did not return this console's authorization details.");
  }
  const restricted = gameIsRestricted(authorization.application, false);
  if (restricted && getCurrentUser()?.nsfw_allowed !== true) throw new Error("This application is age restricted.");
  s.restricted = restricted;
  const { name, icon, flags, flags_new, privacy_policy_url, terms_of_service_url } = authorization.application;
  update(s, { consent: { application: { id, name, icon, flags, flags_new, privacy_policy_url, terms_of_service_url }, disclosures: disclosures.disclosures }, busy: false });
}

async function startProviderAuthorization(s: ConsoleSession): Promise<void> {
  const attempt = ++s.attempt;
  s.callback = undefined;
  s.expectedState = undefined;
  update(s, { busy: true });
  const response = await api<{ url: string }>("GET", `/connections/${s.provider}/authorize`, undefined, {
    two_way_link: ["true"], two_way_link_type: [clientPlatform],
  }, undefined, s.controller.signal);
  requireSession(s);
  if (s.attempt !== attempt) return;
  const destination = new URL(response.url);
  const state = destination.searchParams.get("state");
  if (destination.protocol !== "https:" || destination.username || destination.password || !state || destination.searchParams.getAll("state").length !== 1) {
    throw new Error("Discord did not return a valid console authorization URL.");
  }
  s.expectedState = state;
  update(s, { step: "waiting" });
  if (isMock) {
    const { openMockConsoleAuthorization } = await import("@/platform/mock/rest/consoleConnections");
    requireSession(s);
    await openMockConsoleAuthorization(s.provider, destination.href);
  } else {
    requireSession(s);
    await Browser.OpenURL(destination.href);
  }
  requireSession(s);
  if (s.attempt === attempt && s.expectedState === state) update(s, { busy: false });
}

async function authorizeDiscord(s: ConsoleSession): Promise<void> {
  const flow = useConsoleConnectionAuthorization.getState().flow;
  if (!s.callback || !flow?.consent) throw new Error("Console authorization is not ready.");
  const callback = s.callback, consent = flow.consent;
  update(s, { busy: true });
  const channel = getChannel(getSelectedChannelId());
  const answer = await api<{ location: string }>("POST", "/oauth2/authorize", {
    authorize: true, integration_type: 0, permissions: "0",
    location_context: { guild_id: channel?.guild_id ?? "10000", channel_id: channel?.id ?? "10000", channel_type: channel?.type ?? 10000 },
  }, oauthQuery(s.provider), undefined, s.controller.signal);
  requireSession(s);
  const destination = new URL(answer.location);
  const discordCode = destination.searchParams.get("code");
  if (destination.protocol !== "https:" || destination.username || destination.password ||
    destination.searchParams.has("error") || !discordCode || destination.searchParams.getAll("code").length !== 1 ||
    (s.provider === "playstation" && (destination.origin !== "https://discord.com" || destination.pathname !== "/connections/playstation/link"))) {
    throw new Error("Discord did not complete console authorization.");
  }
  await api("POST", `/applications/${consoleApplications[s.provider].id}/disclosures`, { disclosures: consent.disclosures }, undefined, undefined, s.controller.signal);
  requireSession(s);
  await api("POST", `/connections/${s.provider}/callback`, {
    code: callback.code, state: callback.state, two_way_link_code: discordCode, insecure: false, friend_sync: false,
  }, undefined, undefined, s.controller.signal);
  requireSession(s);
  s.callback = undefined;
  const connections = await fetchConnections();
  requireSession(s);
  if (!connections.some((connection) => isLinkedConsole(connection, s.provider))) {
    throw new Error("Discord has not confirmed the console connection.");
  }
  update(s, { step: "success", busy: false, consent: undefined });
}

export async function continueConsoleConnectionAuthorization(id: number): Promise<void> {
  const s = session, flow = useConsoleConnectionAuthorization.getState().flow;
  if (!s || s.id !== id || !flow || flow.busy) return;
  requireSession(s);
  try {
    switch (flow.step) {
      case "landing": update(s, { step: "pre-connect" }); break;
      case "error": update(s, { step: "pre-connect", errorCode: undefined }); break;
      case "pre-connect": case "waiting": await startProviderAuthorization(s); break;
      case "discord-consent": await authorizeDiscord(s); break;
      case "success": closeConsoleConnectionAuthorization(s.id); break;
    }
  } catch (error) { fail(s, error); }
}

export function isLinkedConsole(account: Pick<ConnectedAccount, "type" | "revoked">, provider: ConsoleProvider): boolean {
  return account.type === provider && account.revoked === false;
}
