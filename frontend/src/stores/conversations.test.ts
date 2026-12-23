import { setImmediate as flush } from "node:timers/promises";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ApexAssignment } from "@/discord/experiments";
import { ChannelType, RelationshipType, type Message } from "@/discord/types";
import { reaction, Writer } from "@/platform/mock/fixtures/kit";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { agreeToRestrictedContent, setSpoilerAgreement } from "./channelAccess";
import { clearConversation, previewConversation, retryConversation, selectConversation, updateConversationViewport,
  useChannelConversations, useConversationAccess, useMessageConversation, type ChannelConversation } from "./conversations";
import { emit } from "./dispatcher";
import { getMessages } from "./message";
import { useRestrictedHours } from "./restrictedHours";
import { useRolePreviewStore } from "./rolePreview";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const layout = vi.hoisted(() => vi.fn());
vi.mock("react", async (original) => ({ ...await original<object>(), useLayoutEffect: layout }));
const unmounts = new Set<() => void>();
interface View {
  access?: "topics" | "highlights";
  scope: object;
  rows: readonly ChannelConversation[];
  selected?: ChannelConversation;
  context?: string;
}
function read(id = "101", enabled = true, messageId = "200") {
  let value: View | undefined;
  function Probe() {
    value = { access: useConversationAccess(id), context: useMessageConversation(id, messageId), ...useChannelConversations(id, enabled) };
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  if (!value) throw new Error("Missing conversation state");
  return value;
}
function mount(id = "101", enabled = true) {
  read(id, enabled);
  const setup = layout.mock.lastCall?.[0];
  if (!setup) throw new Error("Missing conversation effect");
  const release = setup();
  if (release) unmounts.add(release);
  return () => { if (unmounts.delete(release)) release(); };
}

const utility = murmurhash3("2026-03-conversation-highlighting-utility");
const staff = murmurhash3("2026-04-topical-navigation-staff-control");
const topical = murmurhash3("2026-06-topical-navigation-guild");
const processing = "CONVERSATIONS_EXTRACTION_PROCESSING";
const readable = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;
function ready(user: ApexAssignment[] = [[utility, 2]], features = [processing], guild: ApexAssignment[] = [], auth = "auth") {
  emit("READY", {
    user: { id: "1", nsfw_allowed: true }, auth_session_id_hash: auth, session_id: "gateway",
    apex_experiments: { assignments: { 1: { "1": { assignments: user } } } },
    private_channels: [{ id: "301", type: ChannelType.DM, recipient_ids: ["3"] }],
    guilds: [{ id: "100", owner_id: "4", features, joined_at: "2026-01-01", experiments: { assignments: guild },
      roles: [{ id: "100", permissions: String(readable) }], members: [{ user_id: "1", roles: [] }],
      channels: [
        { id: "101", type: ChannelType.GUILD_TEXT, last_message_id: "441" },
        { id: "102", type: ChannelType.GUILD_ANNOUNCEMENT }, { id: "103", type: ChannelType.GUILD_FORUM },
      ], threads: [{ id: "104", type: ChannelType.PUBLIC_THREAD, parent_id: "101" }],
    }],
  });
}
function grant(permissions: bigint) {
  emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: String(permissions) } });
}
function row(index = 20) {
  const ids = [String(index * 10), String(index * 10 + 1)];
  return { id: String(500 + index), channel_id: "101", guild_id: "100", start_message_id: ids[0], end_message_id: ids[1],
    user_ids: ["2", "3", "2"], message_count: 2, message_ids: ids,
    summary_map: { entries: [{ summary_type: "TOPIC_EXTRACTION_SUMMARY", content_json: JSON.stringify({
      title: "sample", brief_summary: "Short", key_points: [{ text: "One" }, null, { text: 3 }],
    }) }] } };
}
function page(start = 20, count = 25) {
  return { conversations: Array.from({ length: count }, (_, i) => row(start + i)) };
}
function message(id: string, author = "2", extra: Partial<Message> = {}) {
  return new Writer("101", null).say(1, { id: author, username: "User", avatar: null, global_name: null, discriminator: "0" },
    `message ${id}`, { id, ...extra });
}
const ok = (body: unknown) => ({ status: 200, body });
const path = "/channels/101/conversations";
function delayed() {
  let resolve!: (value: unknown) => void;
  const pending = new Promise((done) => { resolve = done; });
  service.request.mockReturnValueOnce(pending);
  return resolve;
}
async function load(body: unknown = page()) {
  service.request.mockResolvedValueOnce(ok(body));
  mount();
  updateConversationViewport("101", null);
  await flush();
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

test("utility and staff rollouts are distinct, and neither mounting nor a context lookup reads history", async () => {
  expect(read().access).toBe("highlights");
  expect(read("102").access).toBe("highlights");
  for (const id of ["301", "103", "104", "404"]) expect(read(id).access).toBeUndefined();
  ready([[utility, 2]], [processing, "SUMMARIES_ENABLED_GA"]);
  expect(read().access).toBe("highlights");
  ready([[utility, 2]], []);
  expect(read().access).toBeUndefined();
  ready([[utility, 1], [staff, 1]], [processing], [[topical, 1]]);
  expect(read().access).toBeUndefined();
  const assignments: ApexAssignment[] = [[staff, 1], [topical, 0, 8]];
  ready(assignments, [processing, "SUMMARIES_ENABLED_GA"], [[topical, 1]]);
  expect(read().access).toBeUndefined();
  ready(assignments, [processing], [[topical, 1]]);
  expect(read().access).toBe("topics");
  mount("101", false);
  updateConversationViewport("101", null);
  expect(await selectConversation("101", "520", "200")).toBeUndefined();
  mount();
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce(ok(page()));
  updateConversationViewport("101", null);
  await flush();
  expect(read().rows[0].id).toBe("520");
  expect(read().context).toBeUndefined();
});

test("privacy gates reject sparse guild eligibility, NSFW even after agreement, and unrevealed spoilers", () => {
  for (const patch of [{ joined_at: null }, { nsfw_level: 1 }, { geo_restricted: true }, { rules_channel_id: "101" }]) {
    ready();
    emit("GUILD_UPDATE", { id: "100", ...patch });
    agreeToRestrictedContent("100");
    expect(read().access).toBeUndefined();
  }
  for (const patch of [{ nsfw: true }, { flags: 1 << 11 }, { flags: 1 << 21 }]) {
    ready();
    emit("CHANNEL_UPDATE", { id: "101", ...patch });
    agreeToRestrictedContent("100");
    expect(read().access).toBeUndefined();
  }
  setSpoilerAgreement("101", true);
  expect(read().access).toBe("highlights");
  setSpoilerAgreement("101", false);
  expect(read().access).toBeUndefined();
  ready([[utility, 2]], [processing], [], "");
  expect(read().access).toBeUndefined();
  ready();
  for (const permission of [Permissions.VIEW_CHANNEL, Permissions.READ_MESSAGE_HISTORY]) {
    grant(permission);
    expect(read().access).toBeUndefined();
  }
  grant(readable);
  useRolePreviewStore.setState({ byGuild: new Map([["100", { userId: "1", roleIds: [] }]]) });
  expect(read().access).toBeUndefined();
  useRolePreviewStore.setState({ byGuild: new Map() });
  useRestrictedHours.setState({ active: true });
  expect(read().access).toBeUndefined();
});

test("only validated extraction entries reach the rail and its message context", async () => {
  const valid = row();
  const bad = (content_json: string) => ({ ...row(30), summary_map: { entries: [{ summary_type: "TOPIC_EXTRACTION_SUMMARY", content_json }] } });
  await load({ conversations: [row(32), valid, valid, null, bad("{"), bad('{"title":"Bad"}'), bad('{"title":"","brief_summary":""}'),
    { ...row(31), channel_id: "102" }, { ...row(34), guild_id: "200" }, { ...row(35), message_ids: ["0"] },
    { ...row(36), user_ids: ["1/2"] }, { ...row(38), id: "../1" }, { ...row(39), end_message_id: "1" }] });
  expect(service.request.mock.calls).toEqual([["GET", path, { limit: ["25"] }, undefined]]);
  const view = read();
  expect(view.rows.map((r) => r.id)).toEqual(["520", "532"]);
  expect(view.rows[0]).toMatchObject({ title: "Sample", briefSummary: "Short", keyPoints: ["One"], userIds: ["2", "3"] });
  expect(view.context).toBe("520");
  expect(await selectConversation("101", "999")).toBeUndefined();
  expect(await selectConversation("101", "520", "320")).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("around jumps supersede earlier pages, merge by start ID, and trim the opposite edge without losing selection", async () => {
  const finish = delayed();
  mount();
  updateConversationViewport("101", "10");
  updateConversationViewport("101", "10");
  service.request.mockResolvedValueOnce(ok(page()));
  updateConversationViewport("101", "320");
  await flush();
  finish(ok(page(1)));
  await flush();
  expect(read().rows[0].id).toBe("520");
  expect(service.request.mock.calls.map((call) => call[2])).toEqual([{ limit: ["25"], around: ["10"] }, { limit: ["25"], around: ["320"] }]);
  service.request.mockResolvedValueOnce(ok({ messages: [message("200")] }));
  await selectConversation("101", "520");
  await flush();
  for (const index of [45, 70]) {
    service.request.mockResolvedValueOnce(ok(page(index)));
    updateConversationViewport("101", String((index - 1) * 10));
    await flush();
    expect(service.request).toHaveBeenLastCalledWith("GET", path, { limit: ["25"], after: [String(500 + index - 1)] }, undefined);
  }
  expect(read().rows.map((r) => r.id)).toEqual(page(45, 50).conversations.map((r) => r.id));
  expect(read().selected?.messages?.[0].content).toBe("message 200");
  expect(read().context).toBeUndefined();
  service.request.mockResolvedValueOnce(ok(page(20)));
  updateConversationViewport("101", "450");
  await flush();
  expect(service.request).toHaveBeenLastCalledWith("GET", path, { limit: ["25"], before: ["545"] }, undefined);
  expect(read().rows[0].full).toBe(true);
  clearConversation("101");
  expect(read().selected).toBeUndefined();
});

test("empty directional reads mark an edge, latest expires after an hour and history jumps reopen both edges", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await load();
  service.request.mockResolvedValueOnce(ok(page(20, 1)));
  updateConversationViewport("101", "200");
  await flush();
  updateConversationViewport("101", "210");
  updateConversationViewport("101", null);
  expect(service.request).toHaveBeenCalledTimes(2);
  vi.setSystemTime(Date.now() + 3_600_001);
  service.request.mockResolvedValueOnce(ok({ conversations: [] }));
  updateConversationViewport("101", null);
  await flush();
  expect(service.request).toHaveBeenLastCalledWith("GET", path, { limit: ["25"], after: ["544"] }, undefined);
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "101", messages: [], around: "200", kind: "around", limit: 30 });
  service.request.mockResolvedValueOnce(ok({ conversations: [] }));
  updateConversationViewport("101", "200");
  await flush();
  expect(service.request).toHaveBeenLastCalledWith("GET", path, { limit: ["25"], before: ["520"] }, undefined);
});

test("failure backs off against the latest viewport and a closed panel cancels the retry", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  service.request.mockResolvedValue({ status: 500, body: { message: "private error" } });
  const release = mount();
  updateConversationViewport("101", null);
  await flush();
  updateConversationViewport("101", "200");
  await vi.advanceTimersByTimeAsync(3999);
  expect(service.request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(service.request).toHaveBeenLastCalledWith("GET", path, { limit: ["25"], around: ["200"] }, undefined);
  release();
  await flush();
  await vi.advanceTimersByTimeAsync(180_000);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("preview never selects and cannot replace full history, which stays private and reconciles edits and references", async () => {
  await load();
  const hover = delayed();
  previewConversation("101", "520");
  previewConversation("101", "520");
  expect(read().selected).toBeUndefined();
  expect(service.request).toHaveBeenLastCalledWith("GET", `${path}/520/messages`, { limit: ["4"] }, undefined);
  const finish = delayed();
  const selected = await selectConversation("101", "520");
  expect(selected?.loading).toBe(true);
  expect(service.request).toHaveBeenLastCalledWith("GET", `${path}/520/messages`,
    { include_message_references: ["true"], include_reactions: ["true"] }, undefined);
  emit("MESSAGE_UPDATE", { channel_id: "101", id: "200", content: "edited while loading" });
  const reference = { type: 0 as const, channel_id: "101", message_id: "99" };
  finish(ok({ messages: [message("200", "2", { type: 19, message_reference: reference, reactions: [reaction("star", 1)] }),
    message("201", "3", { type: 19, message_reference: { ...reference, channel_id: "102" }, referenced_message: message("99") }),
    message("777")], reference_messages: [message("99", "4", { referenced_message: message("800") })] }));
  await flush();
  hover(ok({ messages: [message("200", "2", { content: "late preview" })] }));
  await flush();
  const history = () => read().selected?.messages;
  expect(read().selected?.full).toBe(true);
  expect(history()?.map((m) => m.content)).toEqual(["edited while loading", "message 201"]);
  expect(history()?.[0].referenced_message?.id).toBe("99");
  expect(history()?.[0].referenced_message?.referenced_message).toBeUndefined();
  expect(history()?.[1].message_reference).toBeUndefined();
  expect(history()?.[1].referenced_message).toBeUndefined();
  expect(getMessages("101")).toEqual([]);
  emit("MESSAGE_UPDATE", { channel_id: "101", id: "99", content: "new reply source" });
  emit("MESSAGE_REACTION_REMOVE_ALL", { channel_id: "101", message_id: "200" });
  expect(history()?.[0].referenced_message?.content).toBe("new reply source");
  expect(history()?.[0].reactions).toEqual([]);
  emit("RELATIONSHIP_ADD", { id: "4", type: RelationshipType.BLOCKED });
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "3" });
  expect(history()?.[0].referenced_message).toBeNull();
  expect(history()?.map((m) => m.id)).toEqual(["200"]);
  expect(read().selected?.userIds).toEqual(["2"]);
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "3" });
  expect(history()?.map((m) => m.id)).toEqual(["200", "201"]);
  emit("MESSAGE_DELETE_BULK", { channel_id: "101", ids: ["99", "200"] });
  expect(history()?.map((m) => m.id)).toEqual(["201"]);
  expect(read().context).toBeUndefined();
});

test("previews, failed full reads and retries reject deleted, ephemeral and foreign messages", async () => {
  await load();
  service.request.mockResolvedValueOnce(ok({ messages: [message("200"), message("201", "3", { flags: 64 })] }));
  previewConversation("101", "520");
  await flush();
  expect(read().rows[0].messages?.map((m) => m.id)).toEqual(["200"]);
  service.request.mockResolvedValueOnce({ status: 500, body: { message: "private" } });
  await selectConversation("101", "520");
  await flush();
  expect(read().selected).toMatchObject({ failed: true, loading: false, messages: [{ id: "200" }] });
  const finish = delayed();
  retryConversation("101", "520");
  retryConversation("101", "520");
  emit("MESSAGE_DELETE", { channel_id: "101", id: "200" });
  finish(ok({ messages: [message("200"), message("201", "3", { channel_id: "102" }), message("201", "3", { guild_id: "300" })] }));
  await flush();
  expect(read().selected).toMatchObject({ failed: false, full: true, messages: [] });
  expect(service.request).toHaveBeenCalledTimes(4);
});

test("links require a matching detail and message, stop on clear, and lose to a newer selection", async () => {
  await load(page(20, 1));
  for (const detail of [row(25), { ...row(30), guild_id: "200" }, { ...row(30), message_count: 1 }, row(30)]) {
    service.request.mockResolvedValueOnce(ok(detail));
    expect(await selectConversation("101", "530", detail.message_count === 1 ? "300" : "3010")).toBeUndefined();
  }
  const cancel = delayed();
  const pending = selectConversation("101", "530", "300");
  clearConversation("101");
  cancel(ok(row(30)));
  expect(await pending).toBeUndefined();
  expect(read().selected).toBeUndefined();
  const late = delayed();
  const first = selectConversation("101", "530", "300");
  service.request.mockResolvedValueOnce(ok({ messages: [] }));
  await selectConversation("101", "520");
  late(ok(row(30)));
  expect(await first).toBeUndefined();
  expect(read().selected?.id).toBe("520");
  service.request.mockResolvedValueOnce(ok(row(30))).mockResolvedValueOnce(ok({ messages: [message("300")] }));
  expect((await selectConversation("101", "530", "300"))?.id).toBe("530");
  await flush();
  expect(read().rows.map((r) => r.id)).toEqual(["520"]);
  expect(read().selected?.messages?.[0].id).toBe("300");
  expect(service.request).toHaveBeenCalledWith("GET", `${path}/530`, null, undefined);
});

test.each([
  ["permissions", () => { grant(Permissions.VIEW_CHANNEL); grant(readable); }],
  ["reauthentication", () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" })],
  ["gateway replacement", () => ready()],
] as const)("%s drops loaded rows and in-flight reads even when immediately restored", async (_, reset) => {
  await load();
  const old = read().scope;
  const finish = delayed();
  await selectConversation("101", "520");
  reset();
  expect(read().scope).not.toBe(old);
  await load(page(30, 1));
  finish(ok({ messages: [message("200")] }));
  await flush();
  expect(read().rows.map((r) => r.id)).toEqual(["530"]);
  expect(read().selected).toBeUndefined();
});

test("REST denial clears private history and prevents pending pages from restoring it", async () => {
  await load();
  const finish = delayed();
  updateConversationViewport("101", "100");
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "private denial" } });
  await selectConversation("101", "520");
  await flush();
  finish(ok(page()));
  await flush();
  expect(read().rows).toEqual([]);
  expect(read().selected).toBeUndefined();
  expect(await selectConversation("101", "520", "200")).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(3);
});
