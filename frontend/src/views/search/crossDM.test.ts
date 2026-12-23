import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DMS } from "@/platform/mock/fixtures/dms";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { answer, choices } from "./filters";
import { request } from "@/platform/mock";
import { mockState } from "@/platform/mock/state";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { emit, mergeSettingsLocal } from "@/stores";
import { channelPath, navigate } from "@/router";
import { changeDMSearchDefault, dockedPanel, useUIState } from "@/views/uiState";
import { searchAllDMs, searchMessages } from "@/stores/actions/channels";
import { conversationName, currentChannelFilter, localDMQuery, searchResolver } from "./resolver";
import { queryFromTokens, tokenize } from "./tokenizer";
import { acceptSettingsPatch } from "@/stores/actions/settingsTestServer";

const transport = vi.hoisted(() => vi.fn());
const save = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  DiscordService: { request: transport, updateUserSettings: save },
  AppService: { setLocation: async () => undefined, notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));

beforeEach(() => {
  transport.mockReset().mockImplementation(request);
  save.mockReset().mockImplementation(acceptSettingsPatch);
  emit("READY", buildSnapshot(mockState()));
});

afterEach(() => emit("LOGOUT", null));

const single = { kind: "search", scope: "dm", id: DMS.otto.id, query: "weekend", sessionId: "single" } as const;
const across = { ...single, scope: "allDMs" } as const;
const panel = (key: keyof typeof DMS) => dockedPanel(useUIState.getState().sidePanels, DMS[key]);
const defaults = (enabled: boolean) => mergeSettingsLocal({ textAndImages: { isCrossDmSearchEnabled: enabled } });

test("one-off searches stay local; shared results skip hidden conversations and close from another DM", () => {
  const { setSidePanel } = useUIState.getState();
  setSidePanel(single.id, across);
  expect(panel("otto")).toMatchObject({ query: "weekend" });
  expect(panel("nova")).toBeUndefined();
  defaults(true);
  expect(panel("otto")).toBeUndefined();
  setSidePanel(single.id, across);
  expect(panel("weekend")).toMatchObject({ query: "weekend" });
  expect(panel("nova")).toMatchObject({ query: "weekend" });
  expect(panel("cleo")).toBeUndefined();
  expect(panel("vex")).toBeUndefined();
  expect(dockedPanel(useUIState.getState().sidePanels, G.rust.channels[0])).toBeUndefined();
  setSidePanel(DMS.weekend.id, undefined);
  expect(panel("otto")).toBeUndefined();
  setSidePanel(DMS.cleo.id, { ...across, id: DMS.cleo.id });
  expect(panel("nova")).toBeUndefined();
});

test("changing defaults outside results clears private searches, not profiles or server results", () => {
  const { setSidePanel } = useUIState.getState();
  setSidePanel(single.id, single);
  setSidePanel(DMS.lena.id, { kind: "profile", userId: U.lena.id });
  const server = G.rust.channels[0];
  setSidePanel(server.id, { ...single, scope: "guild", id: G.rust.id });
  defaults(true);
  expect(panel("otto")).toBeUndefined();
  setSidePanel(single.id, across);
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { textAndImages: { isCrossDmSearchEnabled: { value: true } } } });
  expect(panel("nova")).toMatchObject({ query: "weekend" });
  defaults(false);
  expect(panel("nova")).toBeUndefined();
  expect(panel("lena")).toMatchObject({ kind: "profile", userId: U.lena.id });
  expect(dockedPanel(useUIState.getState().sidePanels, server)).toMatchObject({ scope: "guild" });
});

test("the results gear transfers only the active query and narrows to the selected DM", async () => {
  const { setSidePanel } = useUIState.getState();
  navigate(channelPath(null, single.id));
  setSidePanel(DMS.lena.id, { ...single, id: DMS.lena.id, query: "other conversation" });
  setSidePanel(single.id, single);
  await changeDMSearchDefault(single, across);
  expect(panel("nova")).toMatchObject({ scope: "allDMs", query: "weekend" });
  navigate(channelPath(null, DMS.nova.id));
  await changeDMSearchDefault(across, { ...single, id: DMS.nova.id });
  expect(panel("nova")).toMatchObject({ scope: "dm", id: DMS.nova.id, query: "weekend" });
  expect(panel("otto")).toBeUndefined();
  expect(panel("lena")).toBeUndefined();
});

test("failed or late default changes cannot reopen a closed search", async () => {
  const { setSidePanel } = useUIState.getState();
  navigate(channelPath(null, single.id));
  setSidePanel(single.id, single);
  save.mockRejectedValueOnce(new Error("offline"));
  await expect(changeDMSearchDefault(single, across)).rejects.toThrow("offline");
  expect(panel("otto")).toMatchObject({ scope: "dm", query: "weekend" });
  let finish!: () => void;
  const response = new Promise<void>((resolve) => { finish = resolve; });
  save.mockImplementationOnce((accountId: string, patch: Record<string, unknown>) => response.then(() => acceptSettingsPatch(accountId, patch)));
  const change = changeDMSearchDefault(single, across);
  setSidePanel(single.id, undefined);
  finish();
  await change;
  expect(panel("otto")).toBeUndefined();
  expect(panel("nova")).toBeUndefined();
});

test("closing the source DM or changing accounts drops the shared query", () => {
  const { setSidePanel } = useUIState.getState();
  defaults(true);
  setSidePanel(single.id, across);
  emit("CHANNEL_DELETE", { id: single.id });
  expect(panel("nova")).toBeUndefined();
  setSidePanel(DMS.nova.id, { ...across, id: DMS.nova.id });
  expect(panel("lena")).toMatchObject({ query: "weekend" });
  emit("READY", { user: { id: "another" }, guilds: [], user_settings: { textAndImages: { isCrossDmSearchEnabled: true } } });
  expect(panel("nova")).toBeUndefined();
});

test("narrowing a search drops every conversation filter but retains other terms and usernames", () => {
  const scoped = currentChannelFilter(DMS.unnamed, true);
  expect(queryFromTokens(tokenize(scoped, searchResolver()))).toEqual({ channel_id: [DMS.unnamed.id] });
  expect(localDMQuery(`${scoped}in:"Nova" from:me weekend`).value).toBe("from:me weekend");
  expect(localDMQuery(scoped).value).toBe("");
});

test("cross-DM pages exclude pending requests and guilds without moving later hits", async () => {
  const query = { content: "weekend", limit: 2, sort_by: "timestamp", sort_order: "desc" };
  const first = await searchAllDMs({ ...query, offset: 0 }, "s", "q");
  const second = await searchAllDMs({ ...query, offset: 2 }, "s", "q");
  if (first.status !== "ok" || second.status !== "ok") throw new Error("Unexpected indexing response");
  expect(first.body.total_results).toBe(3);
  expect(first.body.messages.map(([hit]) => hit.channel_id)).toEqual([DMS.otto.id]);
  emit("CHANNEL_UPDATE", { id: DMS.cleo.id, is_message_request: false });
  const accepted = await searchAllDMs({ ...query, offset: 0 }, "s", "q");
  expect(accepted).toMatchObject({ body: { messages: [[{ channel_id: DMS.otto.id }], [{ channel_id: DMS.cleo.id }]] } });
  expect(second.body.messages.map(([hit]) => hit.channel_id)).toEqual([DMS.weekend.id]);
  expect(second.body.messages[0][0]).toMatchObject({ hit: true, content: "Weekend plans" });
  const oldest = await searchAllDMs({ ...query, sort_order: "asc", limit: 1 }, "s", "q");
  expect(oldest).toMatchObject({ body: { messages: second.body.messages } });
  const guildOnly = await searchAllDMs({ content: "borrowck errors" }, "s", "q");
  expect(guildOnly).toMatchObject({ body: { total_results: 0 } });
});

test("in: resolves direct and unnamed group conversations, and pinned:false stays a boolean", async () => {
  const resolver = searchResolver();
  expect(conversationName(DMS.unnamed)).toBe("Kai, Ada");
  const query = queryFromTokens(tokenize('in:"Kai, Ada" in:"Nova" pinned:false', resolver));
  const result = await searchAllDMs(query, "s", "q");
  if (result.status !== "ok") throw new Error("Unexpected indexing response");
  expect(new Set(result.body.messages.map(([hit]) => hit.channel_id))).toEqual(new Set([DMS.unnamed.id, DMS.nova.id]));
});

test("sender suggestions respect the current DM and selected cross-DM channels", () => {
  const direct = choices("FROM", DMS.otto, "dm", "", []);
  expect(direct.map((option) => option.value)).toEqual([ME.id, U.otto.id]);
  expect(answer(direct[0])).toBe("@me");
  const people = choices("MENTIONS", DMS.otto, "allDMs", "", [DMS.pingu.id, DMS.cleo.id]);
  expect(people.map((option) => option.value)).toEqual([ME.id, U.pingu.id]);
  expect(queryFromTokens(tokenize(`mentions:${answer(people[1])}`, searchResolver()))).toEqual({ mentions: [U.pingu.id] });
});

test("cross-DM relevance ranks leading words ahead of newer partial matches before paging", async () => {
  const params = { content: "weekend", sort_by: "relevance", limit: 1, channel_id: [DMS.weekend.id, DMS.otto.id] };
  const page = await searchAllDMs(params, "s", "q");
  expect(page).toMatchObject({ body: { messages: [[{ content: "Weekend plans", channel_id: DMS.weekend.id }]] } });
  const bots = await searchAllDMs({ ...params, author_type: ["bot"] }, "s", "q");
  expect(bots).toMatchObject({ body: { total_results: 0 } });
});

test("a single DM stays local to the channel and a guild stays local to the server", async () => {
  const direct = await searchMessages("dm", DMS.otto.id, { content: "weekend" });
  expect(direct).toMatchObject({ body: { total_results: 1, messages: [[{ channel_id: DMS.otto.id }]] } });
  const guild = await searchMessages("guild", G.rust.id, { content: "borrowck errors" });
  expect(guild).toMatchObject({ body: { total_results: 1, messages: [[{ channel_id: G.rust.ch.help }]] } });
});

test("Find in channel targets just the open channel, including duplicate names, spaces and threads", () => {
  const guild_id = "100000000000000000";
  const first = { id: "100000000000000001", type: 0, name: "general", guild_id } as const;
  const duplicate = { ...first, id: "100000000000000002" };
  const voice = { ...first, type: 2, id: "100000000000000003", name: "Study room" } as const;
  const hidden = { ...first, id: "100000000000000004", name: "secret", permission_overwrites: [{ id: guild_id, type: 0, deny: "1024", allow: "0" }] };
  const thread = { ...first, id: "100000000000000005", type: 11, parent_id: first.id } as const;
  emit("READY", { user: { id: "1" }, guilds: [{ id: guild_id, roles: [{ id: guild_id, permissions: "66560" }],
    channels: [first, duplicate, voice, hidden], threads: [thread] }] });
  const resolver = searchResolver(guild_id);
  expect(resolver.findChannels("secret")).toEqual([]);
  const selected = choices("IN", first, "guild", "gen", []).find((option) => option.value === duplicate.id);
  if (!selected) throw new Error("Missing second general channel");
  expect(queryFromTokens(tokenize(`in:${answer(selected)}`, resolver))).toEqual({ channel_id: [duplicate.id] });
  for (const channel of [first, duplicate, voice, thread]) {
    const input = `${currentChannelFilter(channel)}hello`;
    expect(queryFromTokens(tokenize(input, resolver))).toEqual({ channel_id: [channel.id], content: "hello" });
  }
  expect(currentChannelFilter(DMS.otto)).toBe("");
});

test.each([{ flags: 32 }, { flags: 1 << 26 }, { is_message_request: true }])("cross-DM search skips filtered conversations without changing the cursor: %o", async (patch) => {
  emit("CHANNEL_UPDATE", { id: DMS.otto.id, ...patch });
  const result = await searchAllDMs({ content: "weekend", limit: 2, sort_order: "desc" }, "s", "q");
  expect(result).toMatchObject({ body: { total_results: 3, messages: [] } });
  const next = await searchAllDMs({ content: "weekend", limit: 2, offset: 2, sort_order: "desc" }, "s", "q");
  expect(next).toMatchObject({ body: { messages: [[{ channel_id: DMS.weekend.id }]] } });
  expect(searchResolver().findChannels(conversationName(DMS.otto))).toEqual([]);
  const direct = await searchMessages("dm", DMS.otto.id, { content: "weekend" });
  expect(direct).toMatchObject({ body: { messages: [[{ channel_id: DMS.otto.id }]] } });
});

test("an out-of-scope hit cannot override either form of channel filter", async () => {
  const hit = { channel_id: DMS.otto.id, author: { id: "900", username: "other" } };
  for (const channel_id of [DMS.weekend.id, [DMS.weekend.id]]) {
    transport.mockResolvedValueOnce({ status: 200, body: { tabs: { messages: { total_results: 1, results: [[hit]] } } } });
    const result = await searchAllDMs({ channel_id }, "s", "q");
    expect(result).toMatchObject({ body: { total_results: 1, messages: [] } });
  }
});

test("ephemeral messages are never search history even in a readable DM", async () => {
  const hidden = { channel_id: DMS.otto.id, author: U.otto, hit: true, flags: 64 };
  transport.mockResolvedValueOnce({ status: 200, body: { total_results: 1, messages: [[hidden]] } });
  const result = await searchMessages("dm", DMS.otto.id, { content: "weekend" });
  expect(result).toMatchObject({ body: { messages: [] } });
});

test("partial cross-DM results retain both the match and the historical indexing progress", async () => {
  const match = { channel_id: DMS.otto.id, author: U.otto, hit: true };
  transport.mockResolvedValueOnce({ status: 200, body: { tabs: { messages: {
    results: [[match]], total_results: 1, documents_indexed: 394, doing_deep_historical_index: true,
  } } } });
  const result = await searchAllDMs({ content: "weekend" }, "s", "q");
  expect(result).toMatchObject({ status: "ok", body: { messages: [[match]], documents_indexed: 394, doing_deep_historical_index: true } });
});

test("indexing and errors are handled before decoding tabs", async () => {
  transport.mockReturnValueOnce({ status: 202, body: { retry_after: 2 } });
  await expect(searchAllDMs({ content: "weekend" }, "s", "q")).resolves.toEqual({ status: "indexing", retryAfterMs: 2000 });
  transport.mockReturnValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(searchAllDMs({ content: "weekend" }, "s", "q")).rejects.toThrow("Denied");
});
