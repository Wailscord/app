import { U, ME } from "./fixtures/users";
import { messageMember } from "./fixtures/kit";
import { dispatch, later } from "./emitter";
import { mockState, type MockState } from "./state";
import { noContent, ok, fail, type Route } from "./rest/core";
import { desktopSession } from "./snapshot";

const session = "mock-console";
const mode = () => new URLSearchParams(globalThis.location?.search).get("console");

export const consoleAccounts = () => mode() == null ? [] : (["xbox", "playstation"] as const).map((type) => ({
  type, id: `${type}-${ME.id}`, name: "WrenBuilds", verified: true, visibility: 1 as const, friend_sync: false, show_activity: true, metadata_visibility: 0 as const,
  two_way_link: mode() !== "unlinked", revoked: false, integrations: [],
}));

function move(s: MockState, channelId: string | null, muted = false, deafened = false) {
  const guild = [...new Set(s.guildOf.values())].find((item) => channelId ? s.guildOf.get(channelId) === item : item.voiceStates.some((voice) => voice.session_id === session));
  if (!guild) return;
  const member = messageMember(guild, ME.id);
  const voice = { guild_id: guild.id, channel_id: channelId, user_id: ME.id, member: member && { ...member, user: ME }, session_id: session,
    deaf: false, mute: false, self_mute: muted, self_deaf: deafened, self_video: false, suppress: false, request_to_speak_timestamp: null };
  guild.voiceStates = guild.voiceStates.filter(({ user_id }) => user_id !== ME.id);
  if (channelId) guild.voiceStates.push(voice);
  dispatch("SESSIONS_REPLACE", channelId ? [desktopSession(s), { session_id: session, status: "online", activities: [], client_info: { os: mode() === "xbox" ? "xbox" : "playstation" } }] : [desktopSession(s)]);
  dispatch("VOICE_STATE_UPDATE", voice);
}

export function consoleCommand(payload: { type: string; self_mute?: boolean; self_deaf?: boolean }) {
  const s = mockState();
  if (payload.type === "DISCONNECT") { move(s, null); return; }
  const voice = [...new Set(s.guildOf.values())].flatMap((guild) => guild.voiceStates).find(({ session_id }) => session_id === session);
  if (voice?.channel_id) move(s, voice.channel_id, payload.self_mute, payload.self_deaf);
}

export const consoleRoutes: Route[] = [
  { method: "GET", pattern: /^\/consoles\/playstation\/devices$/, handler: () => ok({ devices: mode() === "none" ? [] : [
    { id: "ps5-living", name: "Living Room PS5", platform: "PS5" }, { id: "ps5-desk", name: `${U.nova.username}'s PS5`, platform: "PS5" },
  ] }) },
  { method: "POST", pattern: /^\/consoles\/connect-request$/, handler: () => ok({ nonce: crypto.randomUUID() }) },
  { method: "POST", pattern: /^\/consoles\/playstation\/devices\/[^/]+\/commands$/, handler: ({ body }, s) => {
    if (mode() === "refused") return fail(400, 50035, "Invalid command");
    const id = crypto.randomUUID();
    later(3000, () => {
      if (mode() === "failed") dispatch("CONSOLE_COMMAND_UPDATE", { id, result: "failed", error: { code: 270004 } });
      else if (mode() !== "waiting") move(s, String(body.channel_id));
    });
    return ok({ id });
  } },
  { method: "DELETE", pattern: /^\/consoles\/playstation\/devices\/[^/]+\/commands\/[^/]+$/, handler: () => noContent() },
  { method: "DELETE", pattern: /^\/consoles\/connect-request\/[^/]+$/, handler: () => noContent() },
];
