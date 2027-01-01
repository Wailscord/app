import { WHITEBOARD_APPLICATION_ID } from "@/discord/embeddedActivities";
import { G, GUILDS } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { pixelStore } from "../fixtures/channelActivity";
import { guildPermissions } from "../permissions";
import { hash, sf } from "../util";
import { SESSION_ID } from "../session";
import { fail, noContent, ok, q1, type Req, type Route } from "./core";

const redirect = "https://example.com/callback";
const publisher = { id: sf(Date.UTC(2024, 2, 4), 71), name: "Moonvale Games", icon: hash("Moonvale Games"), flags_new: String(1n << 33n) };
const restricted = { id: sf(Date.UTC(2024, 6, 9), 72), name: "Night Market", icon: hash("Night Market"), content_classification: { developer_age_restricted: true } };
const applications = new Map<string, { id: string; name: string; icon: string; [key: string]: unknown }>([
  [restricted.id, restricted],
  [WHITEBOARD_APPLICATION_ID, { id: WHITEBOARD_APPLICATION_ID, name: "Whiteboard", icon: hash("Whiteboard") }],
  [publisher.id, { ...publisher, privacy_policy_url: "https://example.com/privacy", terms_of_service_url: "https://example.com/terms" }],
  [pixelStore.id, { id: pixelStore.id, name: "Pixel Foundry", icon: hash("Pixel Foundry"), privacy_policy_url: "https://example.com/privacy" }],
]);

const listed = new Set([publisher.id, restricted.id, WHITEBOARD_APPLICATION_ID]);
const matches = (req: Req) => applications.has(q1(req, "client_id") ?? "") &&
  (!!q1(req, "redirect_uri") || /sdk\.|webhook|identify/.test(q1(req, "scope") ?? ""));

export const oauthLinks = [
  `https://discord.com/oauth2/authorize?client_id=${pixelStore.id}&response_type=code&redirect_uri=${encodeURIComponent(redirect)}&scope=identify+email+guilds&state=demo`,
  `https://discord.com/oauth2/authorize?client_id=${pixelStore.id}&response_type=code&redirect_uri=${encodeURIComponent(redirect)}&scope=webhook.incoming&guild_id=${G.lounge.id}`,
  `https://discord.com/oauth2/authorize?client_id=${publisher.id}&response_type=code&redirect_uri=${encodeURIComponent(redirect)}&scope=openid+sdk.social_layer`,
  "discord://-/activate",
  `https://discord.com/oauth2/authorize?client_id=${restricted.id}&response_type=code&redirect_uri=${encodeURIComponent(redirect)}&scope=identify+email`,
];

let pending = new URLSearchParams(globalThis.location?.search).has("rpcAuthorization");

export function mockRPCAuthorizations(accountId: string, sessionId: string) {
  if (!pending || accountId !== ME.id || sessionId !== SESSION_ID) return [];
  return [{ id: "browser", accountId, sessionId, search: new URL(oauthLinks[0]).search, browser: true, answered: true }];
}

export function finishMockRPCAuthorization() { pending = false; }

function decide(req: Req) {
  const target = new URL(q1(req, "redirect_uri") ?? "https://discord.com/oauth2/authorized");
  if (req.body.authorize !== true) {
    target.searchParams.set("error", "access_denied");
    target.searchParams.set("error_description", "The resource owner or authorization server denied the request");
  } else if (target.origin !== "https://discord.com") target.searchParams.set("code", "offline-code");
  const state = q1(req, "state");
  if (state) target.searchParams.set("state", state);
  return ok({ location: target.href });
}

export const oauthRoutes: Route[] = [
  { method: "GET", pattern: /^\/oauth2\/authorize\/webhook-channels$/, handler: (req) => ok(q1(req, "guild_id") === G.lounge.id
    ? [{ id: G.lounge.ch.general, name: "general" }, { id: G.lounge.ch.announcements, name: "announcements" }] : []) },
  { method: "GET", pattern: /^\/oauth2\/authorize$/, matches, handler: (req) => ok({ application: applications.get(q1(req, "client_id") ?? ""), user: ME,
    redirect_uri: q1(req, "redirect_uri") ?? null, authorized: false,
    guilds: GUILDS.map((guild) => ({ id: guild.id, name: guild.properties.name, permissions: String(guildPermissions(guild)) })) }) },
  { method: "POST", pattern: /^\/oauth2\/authorize$/, matches, handler: decide },
  { method: "GET", pattern: /^\/applications\/(\d+)\/disclosures$/, matches: (req) => listed.has(req.params[0]), handler: () => ok({ disclosures: [1], all_acked: false }) },
  { method: "POST", pattern: /^\/applications\/(\d+)\/disclosures$/, matches: (req) => listed.has(req.params[0]), handler: () => noContent() },
  { method: "POST", pattern: /^\/oauth2\/device\/verify$/, handler: (req) => req.body.user_code === "MOONVALE"
    ? ok({ client_id: publisher.id, scopes: ["openid", "sdk.social_layer_presence"], two_way_link_code: null })
    : fail(404, 10020, "Unknown code") },
  { method: "POST", pattern: /^\/oauth2\/device\/finish$/, handler: () => noContent() },
];
