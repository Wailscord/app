import { setImmediate as flush } from "node:timers/promises";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { emit } from "./dispatcher";
import { MAX_QUERY } from "./searchHistory";
import type { SmartScope } from "./smartSearch";
import { useSuggestedSearches, type SuggestedSearches } from "./suggestedSearches";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const layout = vi.hoisted(() => vi.fn());
vi.mock("react", async (original) => ({ ...await original<object>(), useLayoutEffect: layout }));
const unmounts = new Set<() => void>();

function view(scope: SmartScope | undefined, size: 3 | 4 = 3) {
  let value: SuggestedSearches | undefined;
  function Probe() {
    value = useSuggestedSearches(scope, size);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const setup = layout.mock.lastCall?.[0];
  if (!value || !setup) throw new Error("Missing suggestion hook");
  const release = setup();
  if (release) unmounts.add(release);
  return { ...value, unmount() { if (unmounts.delete(release)) release(); } };
}

const utility = murmurhash3("2026-03-conversation-highlighting-utility");
const readable = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;
const guilds = Array.from({ length: 6 }, (_, i) => ({ guildId: String(100 * (i + 1)), channelIds: [] }));
const channels = guilds.map(({ guildId }) => ({ guildId, channelIds: [String(Number(guildId) + 1)] }));
const guild = guilds[0], channel = channels[0];
function ready() {
  emit("READY", {
    user: { id: "1" }, auth_session_id_hash: "auth", session_id: "gateway",
    apex_experiments: { assignments: { 1: { "1": { assignments: [[utility, 2]] } } } },
    guilds: guilds.map(({ guildId: id }) => ({
      id, owner_id: "4", joined_at: "2026-01-01", features: ["DISCOVERABLE", "CONVERSATIONS_EXTRACTION_PROCESSING"],
      members: [{ user_id: "1", roles: [] }], roles: [{ id, permissions: String(readable) }],
      channels: [1, 2].map((n) => ({ id: String(Number(id) + n), type: ChannelType.GUILD_TEXT, name: `room${n}` })),
    })),
  });
}
function grant(permissions: bigint) {
  emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: String(permissions) } });
}
function ok(...texts: string[]) {
  const suggestions = texts.map((text) => ({ suggestion_id: `id:${text}`, suggested_search_text: text }));
  return { status: 200, body: { request_id: "request", suggestions } };
}
function delayed() {
  let finish: (value: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  return (...texts: string[]) => finish(ok(...texts));
}

beforeEach(() => {
  vi.spyOn(React, "useSyncExternalStore").mockImplementation((_, snapshot) => snapshot());
  ready();
});
afterEach(() => {
  for (const release of unmounts) release();
  unmounts.clear();
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test("only eligible scopes post, and concurrent visits share a sorted channel set without changing the request", async () => {
  view(undefined).advance();
  view({ guildId: "100", channelIds: ["201"] });
  view({ guildId: "900", channelIds: [] });
  expect(service.request).not.toHaveBeenCalled();
  const finish = delayed();
  const scope = { guildId: "100", channelIds: ["102", "101"] };
  view(scope);
  const reversed = { guildId: "100", channelIds: ["101", "102"] };
  expect(view(reversed, 4).loading).toBe(true);
  service.request.mockResolvedValueOnce(ok("Guild question"));
  view(guild);
  await flush();
  const path = "/guilds/100/intelligence/search/suggestions";
  expect(service.request.mock.calls).toEqual([
    ["POST", path, null, { channel_ids: ["102", "101"], limit: 20 }],
    ["POST", path, null, { channel_ids: [], limit: 20 }],
  ]);
  expect(view(guild).items).toEqual(["Guild question"]);
  expect(view(scope).items).toEqual([]);
  finish("Channel question");
  await flush();
  expect(view(reversed).items).toEqual(["Channel question"]);
  expect(view(guild).items).toEqual(["Guild question"]);
  expect(view(undefined)).toMatchObject({ items: [], loading: false });
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("guilds and channel sets each retain their five most recently used entries", async () => {
  for (const scope of [...guilds.slice(0, 5), ...channels.slice(0, 5)]) {
    service.request.mockResolvedValueOnce(ok(scope.channelIds[0] ?? scope.guildId));
    view(scope);
  }
  await flush();
  expect(view(guild).items).toEqual(["100"]);
  expect(view(channel).items).toEqual(["101"]);
  service.request.mockResolvedValueOnce(ok("600")).mockResolvedValueOnce(ok("601"));
  view(guilds[5]);
  view(channels[5]);
  await flush();
  expect(view(guild).items).toEqual(["100"]);
  expect(view(channel).items).toEqual(["101"]);
  service.request.mockResolvedValueOnce(ok("new guild")).mockResolvedValueOnce(ok("new channel"));
  expect(view(guilds[1]).items).toEqual([]);
  expect(view(channels[1]).items).toEqual([]);
  await flush();
  expect(view(guilds[1]).items).toEqual(["new guild"]);
  expect(view(channels[1]).items).toEqual(["new channel"]);
  expect(service.request).toHaveBeenCalledTimes(14);
});

test("malformed, invisible, duplicate and filter-bearing rows never become questions or trigger searches", async () => {
  const max = "z".repeat(MAX_QUERY);
  const rows = ok("", "   ", "\u200b", "x\ny", "x\ry", "x\u2028y", "x\u0085y", "\u202ereversed", `${max}!`,
    "in:room2", "What In:#unknown", "why from:@me", "Has:", "  How?  ", "How?", max, "Time: noon?").body.suggestions;
  service.request.mockResolvedValueOnce({ status: 200, body: { suggestions: [null, { suggestion_id: "1", suggested_search_text: 7 },
    { suggestion_id: "2", suggested_search_text: { text: "not a string" } }, ...rows] } });
  view(channel, 4);
  await flush();
  const result = view(channel, 4);
  expect(result.items).toEqual(["How?", max, "Time: noon?"]);
  result.advance();
  expect(view(channel, 4).items).toEqual(result.items);
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("wrap, refill with only new questions, and wait for another click to reveal them", async () => {
  service.request.mockResolvedValueOnce(ok("a", "b", "c", "d", "e"));
  view(channel);
  await flush();
  const first = view(channel);
  expect(first.items).toEqual(["a", "b", "c"]);
  first.advance();
  first.advance();
  const last = view(channel);
  expect(last.items).toEqual(["d", "e", "a"]);
  expect(service.request).toHaveBeenCalledTimes(1);
  const refill = delayed();
  last.advance();
  const pending = view(channel);
  expect(pending).toMatchObject({ items: last.items, loading: true });
  pending.advance();
  refill("a", "f", "g", "d");
  await flush();
  const refilled = view(channel);
  expect(refilled).toMatchObject({ items: last.items, loading: false });
  refilled.advance();
  expect(view(channel).items).toEqual(["f", "g", "d"]);
  service.request.mockResolvedValueOnce(ok("g", "d"));
  view(channel).advance();
  await flush();
  expect(view(channel, 4).items).toEqual(["e", "a", "f", "g"]);
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("a failed refill still rotates the original questions, including during cooldown", async () => {
  service.request.mockResolvedValueOnce(ok("a", "b", "c", "d", "e")).mockRejectedValueOnce(new Error("offline"));
  view(guild, 4);
  await flush();
  view(guild, 4).advance();
  expect(view(guild, 4).items).toEqual(["e", "a", "b", "c"]);
  view(guild, 4).advance();
  await flush();
  expect(view(guild, 4).items).toEqual(["d", "e", "a", "b"]);
  view(guild, 4).advance();
  expect(view(guild, 4).items).toEqual(["c", "d", "e", "a"]);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("failed visits back off from a minute to an hour without timers; empty success stays idle", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  service.request.mockResolvedValue({ status: 503, body: {} });
  let attempts = 0;
  for (const minutes of [1, 2, 4, 8, 16, 32, 60, 60]) {
    view(channel);
    await flush();
    expect(service.request).toHaveBeenCalledTimes(++attempts);
    await vi.advanceTimersByTimeAsync(minutes * 60_000 - 1);
    expect(view(channel)).toMatchObject({ items: [], loading: false });
    await vi.advanceTimersByTimeAsync(1);
    expect(service.request).toHaveBeenCalledTimes(attempts);
  }
  service.request.mockResolvedValueOnce(ok());
  view(channel);
  await flush();
  await vi.advanceTimersByTimeAsync(3_600_000);
  view(channel).advance();
  expect(view(channel, 4)).toMatchObject({ items: [], loading: false });
  expect(service.request).toHaveBeenCalledTimes(attempts + 1);
});

test("an old advance cannot page a later lookup even if it uses the same cache entry", async () => {
  service.request.mockResolvedValueOnce(ok("a", "b", "c", "d"));
  view(channel);
  await flush();
  const old = view(channel);
  old.unmount();
  const current = view(channel, 4);
  old.advance();
  expect(view(channel, 4).items).toEqual(["a", "b", "c", "d"]);
  const refill = delayed();
  current.advance();
  current.unmount();
  view(channel);
  refill("new");
  await flush();
  expect(view(channel).items).toEqual(["a", "b", "c"]);
  view(channel).advance();
  expect(view(channel).items).toEqual(["d", "a", "b"]);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test.each([
  ["permission loss", () => { grant(Permissions.VIEW_CHANNEL); grant(readable); }],
  ["reauthentication", () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" })],
  ["reconnect", () => { emit("CONNECTION_CLOSED", null); emit("CONNECTION_OPEN", null); }],
  ["gateway replacement", ready],
  ["logout", () => { emit("LOGOUT", null); ready(); }],
] as const)("%s drops cached and pending questions even after immediate restoration", async (_, reset) => {
  service.request.mockResolvedValueOnce(ok("old"));
  view(channel);
  await flush();
  const stale = view(channel);
  expect(stale.items).toEqual(["old"]);
  const second = { guildId: "100", channelIds: ["102"] };
  const finish = delayed();
  view(second);
  await flush();
  reset();
  service.request.mockResolvedValueOnce(ok("new")).mockResolvedValueOnce(ok("second"));
  expect(view(channel).items).toEqual([]);
  expect(view(second).loading).toBe(false);
  await flush();
  finish("late");
  stale.advance();
  await flush();
  expect(view(channel).items).toEqual(["new"]);
  expect(view(second).items).toEqual(["second"]);
  expect(service.request).toHaveBeenCalledTimes(4);
});
