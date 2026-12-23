import { setImmediate as flush } from "node:timers/promises";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType, type Message } from "@/discord/types";
import { Writer } from "@/platform/mock/fixtures/kit";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { emit } from "./dispatcher";
import { getMessages } from "./message";
import { useSearchAnswer, type SearchAnswer } from "./searchAnswers";
import type { SmartQuery } from "./smartSearch";
import { getUser } from "./user";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const layout = vi.hoisted(() => vi.fn());
vi.mock("react", async (original) => ({ ...await original<object>(), useLayoutEffect: layout }));

const query: SmartQuery = { guildId: "100", channelIds: ["101"], key: "where are the notes in:general", text: "where are the notes" };
const wide: SmartQuery = { ...query, key: query.text, channelIds: [] };
const utility = murmurhash3("2026-03-conversation-highlighting-utility");
const readable = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;
function ready(count = 1) {
  emit("READY", {
    user: { id: "1", nsfw_allowed: true }, auth_session_id_hash: "auth", session_id: "gateway",
    apex_experiments: { assignments: { 1: { "1": { assignments: [[utility, 2]] } } } },
    private_channels: [{ id: "301", type: ChannelType.DM, recipient_ids: ["3"] }],
    guilds: Array.from({ length: count }, (_, i) => {
      const base = 100 + i * 10, id = String(base);
      return { id, owner_id: "4", features: ["DISCOVERABLE", "CONVERSATIONS_EXTRACTION_PROCESSING"], joined_at: "2026-01-01",
        roles: [{ id, permissions: String(readable) }], members: [{ user_id: "1", roles: [] }], channels: [
          { id: String(base + 1), type: ChannelType.GUILD_TEXT }, { id: String(base + 2), type: ChannelType.GUILD_TEXT },
          { id: String(base + 3), type: ChannelType.GUILD_TEXT, nsfw: true },
        ], threads: [{ id: String(base + 4), type: ChannelType.PRIVATE_THREAD, parent_id: String(base + 1) }] };
    }),
  });
}
function read(input: SmartQuery | undefined): SearchAnswer | undefined {
  let value: SearchAnswer | undefined;
  function Probe() {
    value = useSearchAnswer(input);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return value;
}
function submit(input: SmartQuery | undefined) {
  read(input);
  layout.mock.lastCall?.[0]();
}
function message(id = "200", author = "2", extra: Partial<Message> = {}) {
  return new Writer("101", null).say(1, { id: author, username: "User", avatar: null, global_name: null, discriminator: "0" },
    `message ${id}`, { id, ...extra });
}
function citation(row = message()) {
  return { guild_id: "100", channel_id: row.channel_id, source_type: "message", source_id: row.id, message_id: row.id, message: row };
}
const ok = (body: unknown) => ({ status: 200, body });
function success(rows = [citation()], text = "the answer") {
  return ok({ search_status: "success", answer_text: text, message_citations: rows });
}
function delayed() {
  let finish!: (response: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  return finish;
}

beforeEach(() => {
  vi.spyOn(React, "useSyncExternalStore").mockImplementation((_, snapshot) => snapshot());
  ready();
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test("only a submitted, eligible question sends text and the selected channels", () => {
  for (const input of [undefined, { ...query, text: "  " }, { ...query, guildId: "@me" }, { ...query, channelIds: ["301"] },
    { ...query, channelIds: ["101", "103"] }]) {
    submit(input);
    expect(read(input)).toBeUndefined();
  }
  expect(service.request).not.toHaveBeenCalled();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("concurrent mounts and revisits share private, plain text results with validated conversation links", async () => {
  const finish = delayed();
  submit(query);
  submit({ ...query, channelIds: ["101"] });
  expect(read(query)).toEqual({ status: "loading" });
  expect(service.request).toHaveBeenCalledWith("POST", "/guilds/100/intelligence/search", null,
    { query_text: query.text, channel_ids: ["101"] });
  const reply = message("201", "3", { type: 19, message_reference: { channel_id: "101", message_id: "99" }, referenced_message: message("99", "7") });
  const text = "<strong>notes</strong> [1]";
  finish(success([citation(), { ...citation(reply), source_type: "conversation", source_id: "channels/101/conversations/501" },
    { ...citation(message("202")), source_type: "conversation", source_id: "502" }], text));
  await flush();
  const answer = read(query);
  if (answer?.status !== "ready") throw new Error("Missing answer");
  expect(answer.text).toBe(text);
  expect(answer.messages.map((m) => m.id)).toEqual(["200", "201", "202"]);
  expect(answer.messages[1].referenced_message).toBeUndefined();
  expect(answer.conversationIds).toEqual(new Map([["201", "501"], ["202", "502"]]));
  expect(getMessages("101")).toEqual([]);
  expect(getUser("2")).toBeUndefined();
  expect(read(undefined)).toBeUndefined();
  submit({ ...query });
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(read(query)).toBe(answer);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "7" });
  expect(read(query)).toBeUndefined();
});

test.each([
  ["404", { status: 404, body: { message: "private error" } }, "empty"],
  ["unqualified", ok({ search_status: "not_qualified" }), "unqualified"],
  ["no results", ok({ search_status: "no_results", answer_text: "ignored" }), "empty"],
  ["no citations", success([]), "empty"],
  ["bad status", ok({ search_status: "unexpected", message_citations: [citation()] }), "error"],
  ["missing text", ok({ search_status: "success", message_citations: [citation()] }), "error"],
] as const)("%s never exposes a response body", async (_, response, status) => {
  service.request.mockResolvedValueOnce(response);
  submit(wide);
  await flush();
  expect(read(wide)).toEqual({ status });
  expect(service.request).toHaveBeenCalledWith("POST", "/guilds/100/intelligence/search", null, { query_text: wide.text, channel_ids: [] });
});

test("errors stay generic until the next submission and timed-out responses cannot replace a retry", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  service.request.mockResolvedValueOnce({ status: 500, body: { message: "sensitive error" } });
  submit(query);
  await flush();
  expect(read(query)).toEqual({ status: "error" });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(service.request).toHaveBeenCalledTimes(1);
  const late = delayed();
  submit({ ...query });
  await vi.advanceTimersByTimeAsync(29_999);
  expect(read(query)?.status).toBe("loading");
  await vi.advanceTimersByTimeAsync(1);
  expect(read(query)).toEqual({ status: "error" });
  service.request.mockResolvedValueOnce(success());
  submit({ ...query });
  await flush();
  late(success([citation()], "stale"));
  await flush();
  expect(read(query)).toMatchObject({ status: "ready", text: "the answer" });
  expect(service.request).toHaveBeenCalledTimes(3);
});

const row = citation(message("201"));
test.each([
  ["foreign guild", { ...row, guild_id: "400" }],
  ["foreign message guild", citation(message("201", "2", { guild_id: "400" }))],
  ["foreign message channel", { ...row, message: message("201", "2", { channel_id: "102" }) }],
  ["wrong message", { ...row, message_id: "202", source_id: "202" }],
  ["wrong source", { ...row, source_id: "202" }],
  ["invalid conversation", { ...row, source_type: "conversation", source_id: "result/18446744073709551616" }],
  ["invalid message ID", citation(message("00"))],
  ["invalid author", citation(message("201", "0"))],
  ["blocked author", citation(message("201", "7"))],
  ["ignored author", citation(message("201", "8"))],
  ["suspended author", citation(message("201", "2", { flags: 1 << 17 }))],
  ["bad timestamp", citation(message("201", "2", { timestamp: "invalid" }))],
  ["bad edit", citation(message("201", "2", { edited_timestamp: "invalid" }))],
  ["ephemeral", citation(message("201", "2", { flags: 64 }))],
  ["snapshot", citation(message("201", "2", { message_snapshots: [{ message: { content: "private" } }] }))],
  ["forward", citation(message("201", "2", { message_reference: { type: 1, channel_id: "101", message_id: "99" } }))],
  ["private reply", citation(message("201", "2", { message_reference: { message_id: "99" }, referenced_message: message("99", "2", { channel_id: "301" }) }))],
  ["blocked reply", citation(message("201", "2", { message_reference: { message_id: "99" }, referenced_message: message("99", "7") }))],
  ["DM", citation(message("201", "2", { channel_id: "301" }))],
  ["private thread", citation(message("201", "2", { channel_id: "104" }))],
  ["age restricted", citation(message("201", "2", { channel_id: "103" }))],
] as const)("one unsafe citation withholds the entire guild answer (%s)", async (_, unsafe) => {
  emit("RELATIONSHIP_ADD", { id: "7", type: RelationshipType.BLOCKED });
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "8" });
  service.request.mockResolvedValueOnce(success([citation(), unsafe], "quote from a private source"));
  submit(wide);
  await flush();
  expect(read(wide)).toEqual({ status: "empty" });
});

test("the raw key cannot reuse a differently scoped answer or accept a stale response", async () => {
  const finish = delayed();
  submit(query);
  const other = { ...query, channelIds: ["102"] };
  expect(read(other)).toBeUndefined();
  service.request.mockResolvedValueOnce(success());
  submit(other);
  await flush();
  finish(success());
  await flush();
  expect(read(query)).toBeUndefined();
  expect(read(other)).toEqual({ status: "empty" });
});

const source = { channel_id: "101", id: "200" };
test.each([
  ["edit", () => emit("MESSAGE_UPDATE", { ...source, content: "changed" })],
  ["delete", () => emit("MESSAGE_DELETE", source)],
  ["bulk delete", () => emit("MESSAGE_DELETE_BULK", { channel_id: "101", ids: ["202", "200"] })],
  ["block", () => {
    emit("RELATIONSHIP_ADD", { id: "2", type: RelationshipType.BLOCKED });
    emit("RELATIONSHIP_REMOVE", { id: "2" });
  }],
  ["ignore", () => {
    emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
    emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "2" });
  }],
  ["channel restriction", () => {
    emit("CHANNEL_UPDATE", { id: "101", nsfw: true });
    emit("CHANNEL_UPDATE", { id: "101", nsfw: false });
  }],
] as const)("%s removes both visible and pending citations even after a restore", async (_, invalidate) => {
  service.request.mockResolvedValueOnce(success());
  submit(query);
  await flush();
  expect(read(query)?.status).toBe("ready");
  const finish = delayed();
  submit(wide);
  invalidate();
  expect(read(query)).toBeUndefined();
  finish(success());
  await flush();
  expect(read(wide)).toEqual({ status: "empty" });
});

test.each([
  ["logout", () => { emit("LOGOUT", null); ready(); }],
  ["reauthentication", () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" })],
  ["reconnect", () => { emit("CONNECTION_CLOSED", null); ready(); }],
  ["gateway replacement", () => ready()],
] as const)("%s clears private answers and invalidates pending requests and stale effects", async (_, reset) => {
  service.request.mockResolvedValueOnce(success());
  submit(wide);
  await flush();
  expect(read(wide)?.status).toBe("ready");
  const finish = delayed();
  submit(query);
  const staleEffect = layout.mock.lastCall?.[0];
  reset();
  staleEffect();
  expect(read(query)).toBeUndefined();
  expect(read(wide)).toBeUndefined();
  service.request.mockResolvedValueOnce(success([], "fresh"));
  submit(query);
  finish(success());
  await flush();
  expect(read(query)).toEqual({ status: "empty" });
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("a transient history revocation covers a guild-wide citation even when the scope remains eligible", async () => {
  service.request.mockResolvedValueOnce(success());
  submit(wide);
  await flush();
  const finish = delayed();
  submit(query);
  for (const permissions of [Permissions.VIEW_CHANNEL, readable]) {
    emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: String(permissions) } });
  }
  finish(success());
  await flush();
  expect(read(wide)).toBeUndefined();
  expect(read(query)).toBeUndefined();
});

test("eviction bounds both guilds and questions, including in-flight requests", async () => {
  ready(11);
  const questions = Array.from({ length: 6 }, (_, index) => ({ ...query, key: String(index), text: String(index) }));
  const finish = delayed();
  service.request.mockResolvedValue(success([]));
  for (const input of questions) submit(input);
  finish(success());
  await flush();
  expect(read(questions[0])).toBeUndefined();
  expect(read(questions[1])).toEqual({ status: "empty" });
  for (let i = 1; i <= 10; i++) submit({ ...wide, guildId: String(100 + i * 10) });
  await flush();
  expect(read(questions[1])).toBeUndefined();
  expect(read({ ...wide, guildId: "110" })).toEqual({ status: "empty" });
});
