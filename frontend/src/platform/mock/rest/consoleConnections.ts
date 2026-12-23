import type { ConsoleProvider } from "@/stores/consoleConnectionAuthorization";
import { dispatch } from "../emitter";
import { ME } from "../fixtures/users";
import { mockState, type MockState } from "../state";
import { mockConnections } from "./connections";
import { fail, noContent, ok, q1, type Req, type Route } from "./core";

const applications = {
  xbox: { id: "622174530214821906", name: "Xbox", scopes: "voice dm_channels.read guilds guilds.members.read identify connections activities.read" },
  playstation: { id: "1008890872156405890", name: "PlayStation Network", scopes: "voice dm_channels.read guilds guilds.members.read identify connections" },
  crunchyroll: { id: "981509069309354054", name: "Crunchyroll", scopes: "activities.write email identify" },
} as const;

type Outcome = "success" | "waiting" | "denied" | "underage";
interface Attempt {
  state: string;
  callbackCode: string;
  opened: boolean;
  discordCode?: string;
  acknowledged: boolean;
}
interface ConsoleFixtures {
  outcome: Outcome;
  sequence: number;
  attempts: Map<ConsoleProvider, Attempt>;
}
const fixtures = new WeakMap<MockState, ConsoleFixtures>();

export function mockConsoleConnections(s: MockState): ConsoleFixtures {
  let fixture = fixtures.get(s);
  if (!fixture) {
    const mode = new URLSearchParams(globalThis.location?.search).get("console-link");
    const outcome: Outcome = mode === "waiting" || mode === "denied" || mode === "underage" ? mode : "success";
    fixture = { outcome, sequence: 0, attempts: new Map() };
    fixtures.set(s, fixture);
  }
  return fixture;
}

function providerOf(req: Req): ConsoleProvider | undefined {
  const id = q1(req, "client_id");
  return (Object.keys(applications) as ConsoleProvider[]).find((provider) => applications[provider].id === id);
}

function validQuery(req: Req, provider: ConsoleProvider): boolean {
  return q1(req, "scope") === applications[provider].scopes && q1(req, "response_type") === "code" &&
    (provider !== "playstation" || q1(req, "redirect_uri") === "https://discord.com/connections/playstation/link");
}

export async function openMockConsoleAuthorization(provider: ConsoleProvider, url: string): Promise<void> {
  const s = mockState(), fixture = mockConsoleConnections(s), attempt = fixture.attempts.get(provider);
  const target = new URL(url);
  if (!attempt || target.origin !== "https://console-authorization.invalid" || target.pathname !== `/${provider}` || target.searchParams.get("state") !== attempt.state) {
    throw new Error("This offline console authorization was not issued by the fixture.");
  }
  attempt.opened = true;
  if (fixture.outcome === "waiting") return;
  queueMicrotask(() => {
    if (mockState() !== s || fixture.attempts.get(provider) !== attempt) return;
    dispatch("USER_CONNECTIONS_LINK_CALLBACK", { provider, callback_code: attempt.callbackCode, callback_state: attempt.state });
  });
}

export const consoleConnectionRoutes: Route[] = [
  { method: "GET", pattern: /^\/connections\/(xbox|playstation|crunchyroll)\/authorize$/, handler: (req, s) => {
    if (q1(req, "two_way_link") !== "true" || q1(req, "two_way_link_type") !== "desktop") return fail(400, 50035, "This fixture requires the console desktop flow.");
    const provider = req.params[0] as ConsoleProvider, fixture = mockConsoleConnections(s);
    const number = ++fixture.sequence;
    const attempt: Attempt = { state: `offline-${provider}-${number}`, callbackCode: `offline-provider-code-${number}`, opened: false, acknowledged: false };
    fixture.attempts.set(provider, attempt);
    return ok({ url: `https://console-authorization.invalid/${provider}?state=${attempt.state}` });
  } },
  { method: "GET", pattern: /^\/oauth2\/authorize$/, matches: (req) => providerOf(req) !== undefined, handler: (req, s) => {
    const provider = providerOf(req);
    if (!provider || !validQuery(req, provider) || q1(req, "integration_type") !== "0" || !mockConsoleConnections(s).attempts.get(provider)?.opened) return fail(400, 50035, "The console callback is not ready.");
    const application = applications[provider];
    return ok({ application: { id: application.id, name: application.name }, user: { id: ME.id }, authorized: false });
  } },
  { method: "POST", pattern: /^\/oauth2\/authorize$/, matches: (req) => providerOf(req) !== undefined, handler: (req, s) => {
    const provider = providerOf(req), fixture = mockConsoleConnections(s);
    if (!provider) return fail(400, 50035, "Unknown console application.");
    const attempt = fixture.attempts.get(provider);
    if (!validQuery(req, provider) || !attempt?.opened || req.body.authorize !== true || req.body.integration_type !== 0 || req.body.permissions !== "0") return fail(400, 50035, "Invalid console consent.");
    if (fixture.outcome === "denied") return fail(403, 50013, "Offline authorization declined.");
    attempt.discordCode = `offline-discord-code-${fixture.sequence}`;
    const redirect = provider === "playstation" ? "https://discord.com/connections/playstation/link" : "https://discord.com/oauth2/authorized";
    return ok({ location: `${redirect}?code=${attempt.discordCode}` });
  } },
  { method: "GET", pattern: /^\/applications\/(622174530214821906|1008890872156405890|981509069309354054)\/disclosures$/, handler: () => ok({ disclosures: [], acked_disclosures: [], all_acked: true }) },
  { method: "POST", pattern: /^\/applications\/(622174530214821906|1008890872156405890|981509069309354054)\/disclosures$/, handler: (req, s) => {
    const provider = (Object.keys(applications) as ConsoleProvider[]).find((key) => applications[key].id === req.params[0]);
    const attempt = provider && mockConsoleConnections(s).attempts.get(provider);
    if (!attempt?.discordCode || !Array.isArray(req.body.disclosures) || req.body.disclosures.length !== 0) return fail(400, 50035, "Invalid disclosure acknowledgment.");
    attempt.acknowledged = true;
    return noContent();
  } },
  { method: "POST", pattern: /^\/connections\/(xbox|playstation|crunchyroll)\/callback$/, handler: (req, s) => {
    const provider = req.params[0] as ConsoleProvider, fixture = mockConsoleConnections(s), attempt = fixture.attempts.get(provider);
    if (!attempt?.acknowledged || req.body.code !== attempt.callbackCode || req.body.state !== attempt.state || req.body.two_way_link_code !== attempt.discordCode ||
      req.body.insecure !== false || req.body.friend_sync !== false) return fail(400, 50035, "The console callback does not match the offline authorization.");
    if (fixture.outcome === "underage") return fail(400, 20024, "Offline account is under the minimum age.");
    const { accounts } = mockConnections(s);
    const prior = accounts.findIndex((account) => account.type === provider);
    const connection = { type: provider, id: `offline-${provider}-account`, name: { xbox: "WrenOnXbox", playstation: "WrenOnPlayStation", crunchyroll: "WrenOnCrunchyroll" }[provider], verified: true,
      revoked: false, visibility: 1 as const, metadata_visibility: 0 as const, show_activity: true, friend_sync: false, two_way_link: true };
    if (prior === -1) accounts.push(connection);
    else accounts[prior] = connection;
    fixture.attempts.delete(provider);
    dispatch("USER_CONNECTIONS_UPDATE", {});
    return noContent();
  } },
];
