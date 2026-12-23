import { afterEach, assert, beforeEach, expect, test } from "vitest";
import { ChannelType } from "@/discord/types";
import { emit, dispatch } from "@/stores/dispatcher";
import { getGuilds, isJoinedGuild, isLurkingGuild } from "@/stores/guild";
import { can } from "@/stores/permission";
import { getChannel } from "@/stores/channel";
import { Permissions } from "@/utils/permissions";
import { on } from "@/platform/mock/emitter";
import { GAME_COMMUNITY_FIXTURE } from "@/platform/mock/fixtures/gameCommunities";
import { G, GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { gameCommunityRoutes } from "@/platform/mock/rest/gameCommunities";
import { guildRoutes } from "@/platform/mock/rest/guilds";
import { SESSION_ID } from "@/platform/mock/session";
import { createState, type MockState } from "@/platform/mock/state";
import type { GatewayDispatch } from "@/platform/types";

let state: MockState;
let off: () => void;
const id = GAME_COMMUNITY_FIXTURE.guildIds[1];
const routes = [...gameCommunityRoutes, ...guildRoutes];
function request(method: string, path: string, query: Record<string, string[]> = {}, body: Record<string, unknown> = {}) {
  for (const route of routes) {
    if (method !== route.method) continue;
    const match = route.pattern.exec(path);
    if (!match) continue;
    const req = { method, path, query, body, params: match.slice(1) };
    if (!route.matches || route.matches(req, state)) return route.handler(req, state);
  }
  throw new Error(`No offline community route for ${method} ${path}`);
}
beforeEach(() => {
  state = createState();
  emit("READY", { user: ME, guilds: [], session_id: SESSION_ID });
  off = on("discord:dispatch", (event) => dispatch(event as GatewayDispatch));
});
afterEach(() => {
  off();
  emit("LOGOUT", {});
  for (const fixtureId of GAME_COMMUNITY_FIXTURE.guildIds.slice(1)) {
    const index = GUILDS.findIndex((guild) => guild.id === fixtureId);
    if (index >= 0) GUILDS.splice(index, 1);
  }
});

test("filtered discovery never substitutes an unrelated public server", () => {
  const response = request("GET", "/discoverable-guilds", { guild_ids: [id, "999999999999999999"] });
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ guilds: [expect.objectContaining({ id })] });
  expect(getGuilds()).toEqual([]);
});

test("a basic public identity lookup never starts a preview or lists members", () => {
  const reply = request("GET", `/guilds/${id}/basic`);
  expect(reply.body).toMatchObject({ id, name: "Orbit Workshop (Offline)" });
  expect(reply.body).not.toHaveProperty("members");
  expect(reply.body).not.toHaveProperty("channels");
  expect(isLurkingGuild(id)).toBe(false);
  expect(isJoinedGuild(id)).toBe(false);
});
test("offline preview is readable but not membership, and joining requires an explicit second action", () => {
  expect(request("PUT", `/guilds/${id}/members/@me`, { lurker: ["true"], session_id: [SESSION_ID] }).status).toBe(200);
  const channel = [...state.channels.values()].find((channel) => channel.guild_id === id && channel.type === ChannelType.GUILD_TEXT);
  expect(channel).toBeDefined();
  expect(isJoinedGuild(id)).toBe(false);
  expect(getGuilds()).toEqual([]);
  expect(can(Permissions.READ_MESSAGE_HISTORY, getChannel(channel?.id))).toBe(true);
  expect(request("POST", `/channels/${channel?.id}/messages`, {}, { content: "unjoined write" }).status).toBe(403);
  expect(request("PUT", `/guilds/${id}/members/@me`, { lurker: ["false"] }).status).toBe(200);
  expect(isJoinedGuild(id)).toBe(true);
  expect(can(Permissions.SEND_MESSAGES, getChannel(channel?.id))).toBe(true);
  expect(request("DELETE", `/users/@me/guilds/${id}`, {}, { lurking: true }).status).toBe(403);
  expect(isJoinedGuild(id)).toBe(true);
});

test("Discover previews isolate public templates, release channels, and allow only an explicit join", () => {
  const { guilds } = request("GET", "/discoverable-guilds").body as { guilds: { id: string }[] };
  const publicId = guilds.find((entry) => !GUILDS.some((guild) => guild.id === entry.id))?.id;
  assert.isDefined(publicId);
  const path = `/guilds/${publicId}/members/@me`;
  const leave = `/users/@me/guilds/${publicId}`;
  const query = { lurker: ["true"], session_id: [SESSION_ID], location: ["Guild Discovery"] };
  const original = structuredClone(request("GET", `/guilds/${publicId}/preview`).body);
  expect(request("PUT", path, { ...query, session_id: ["expired"] }).status).toBe(403);
  expect(request("PUT", path, query).status).toBe(200);
  expect(isLurkingGuild(publicId)).toBe(true);
  expect(state.gameCommunities.guilds.has(publicId)).toBe(false);
  expect(GUILDS.some((guild) => guild.id === publicId)).toBe(false);
  const channel = [...state.channels.values()].find((entry) => entry.guild_id === publicId);
  assert.isDefined(channel);
  expect(can(Permissions.READ_MESSAGE_HISTORY, getChannel(channel.id))).toBe(true);
  expect(request("POST", `/channels/${channel.id}/messages`, {}, { content: "blocked" }).status).toBe(403);
  expect(request("GET", `/guilds/${publicId}/preview`).body).toEqual(original);
  expect(request("DELETE", leave, {}, { lurking: true }).status).toBe(204);
  expect(state.channels.has(channel.id)).toBe(false);
  expect(state.guildOf.has(channel.id)).toBe(false);
  expect(state.messages.has(channel.id)).toBe(false);
  expect(isLurkingGuild(publicId)).toBe(false);
  expect(request("PUT", path, query).status).toBe(200);
  try {
    expect(request("PUT", path, { lurker: ["false"] }).status).toBe(200);
    expect(isJoinedGuild(publicId)).toBe(true);
    expect(request("DELETE", leave, {}, { lurking: true }).status).toBe(403);
    expect(isJoinedGuild(publicId)).toBe(true);
    expect(request("GET", `/guilds/${publicId}/preview`).body).toEqual(original);
    expect(state.gameCommunities.guilds.has(publicId)).toBe(false);
  } finally {
    const index = GUILDS.findIndex((guild) => guild.id === publicId);
    if (index >= 0) GUILDS.splice(index, 1);
  }
});

test("an existing public membership cannot be turned into or deleted as a preview", () => {
  const joinedAt = G.lounge.properties.joined_at;
  const channel = G.lounge.channels[0];
  expect(request("PUT", `/guilds/${G.lounge.id}/members/@me`, { lurker: ["true"], session_id: [SESSION_ID] }).status).toBe(200);
  expect(request("DELETE", `/users/@me/guilds/${G.lounge.id}`, {}, { lurking: true }).status).toBe(403);
  expect(GUILDS).toContain(G.lounge);
  expect(G.lounge.properties.joined_at).toBe(joinedAt);
  expect(G.lounge.members.some((member) => member.user_id === ME.id)).toBe(true);
  expect(state.guildOf.get(channel.id)).toBe(G.lounge);
  expect(request("DELETE", `/users/@me/guilds/${G.pixel.id}`, {}, { lurking: true }).status).toBe(403);
  expect(GUILDS).toContain(G.pixel);
});

test("a rejected preview does not load channels or join the offline server", () => {
  expect(request("PUT", `/guilds/${id}/members/@me`, { lurker: ["true"], session_id: ["old-offline-session"] }).status).toBe(403);
  expect(state.gameCommunities.lurking.size).toBe(0);
  expect([...state.channels.values()].some((channel) => channel.guild_id === id)).toBe(false);
  expect(getGuilds()).toEqual([]);
});

test("leaving an offline preview releases its channels without registering membership", () => {
  request("PUT", `/guilds/${id}/members/@me`, { lurker: ["true"], session_id: [SESSION_ID] });
  expect(request("DELETE", `/users/@me/guilds/${id}`, {}, { lurking: true }).status).toBe(204);
  expect(state.gameCommunities.lurking.has(id)).toBe(false);
  expect([...state.channels.values()].some((channel) => channel.guild_id === id)).toBe(false);
  expect(getGuilds()).toEqual([]);
});
