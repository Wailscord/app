import { setImmediate as flush } from "node:timers/promises";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { agreeToRestrictedContent, setSpoilerAgreement } from "./channelAccess";
import { emit } from "./dispatcher";
import { useRolePreviewStore } from "./rolePreview";
import {
  canDeleteSummary, canShowSummaries, deleteSummary, fetchSummary, toggleTopics,
  useCanShowSummaries, useSummaries, useTopicsVisible, type ConversationSummary,
} from "./summaries";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const challenge = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: challenge }));

const layout = vi.hoisted(() => vi.fn());
vi.mock("react", async (original) => ({ ...await original<object>(), useLayoutEffect: layout }));
const unmounts = new Set<() => void>();
function read(id = "101", enabled = true) {
  let value: { rows: readonly ConversationSummary[]; loading: boolean; failed: boolean; retry(): void; visible: boolean; eligible: boolean } | undefined;
  function Probe() {
    value = { visible: useTopicsVisible(), eligible: useCanShowSummaries(id), ...useSummaries(id, enabled) };
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  if (!value) throw new Error("Missing summary state");
  return value;
}
function mount(id = "101", enabled = true) {
  read(id, enabled);
  const setup = layout.mock.lastCall?.[0];
  if (!setup) throw new Error("Missing summary effect");
  const release = setup();
  if (release) unmounts.add(release);
  return () => { if (unmounts.delete(release)) release(); };
}

const features = ["SUMMARIES_ENABLED_GA", "SUMMARIES_ENABLED_BY_USER"];
const readable = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;
const moderator = readable | Permissions.MANAGE_MESSAGES;
function ready(user = "1", auth = "auth") {
  emit("READY", {
    user: { id: user, nsfw_allowed: true }, auth_session_id_hash: auth, session_id: "gateway",
    private_channels: [{ id: "301", type: ChannelType.DM, recipient_ids: ["3"] }],
    guilds: [{ id: "100", owner_id: "4", features, joined_at: "2026-01-01",
      roles: [{ id: "100", permissions: String(moderator) }], members: [{ user_id: user, roles: [] }],
      channels: [
        { id: "101", type: ChannelType.GUILD_TEXT }, { id: "102", type: ChannelType.GUILD_TEXT },
        { id: "103", type: ChannelType.GUILD_ANNOUNCEMENT }, { id: "104", type: ChannelType.GUILD_FORUM },
      ], threads: [{ id: "105", type: ChannelType.PUBLIC_THREAD, parent_id: "101" }],
    }],
  });
}
function grant(permissions: bigint) {
  emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: String(permissions) } });
}
function update(channel_id = "101", guild_id = "100") {
  emit("CONVERSATION_SUMMARY_UPDATE", { channel_id, guild_id });
}
const row = { id: "a-1", topic: "Topic", summ_short: "Body", start_id: "90", end_id: "101", people: ["2", "1", "2"], count: 4 };
const ok = (body: unknown) => ({ status: 200, body });
function delayed() {
  let resolve!: (value: unknown) => void;
  const request = new Promise((done) => { resolve = done; });
  service.request.mockReturnValueOnce(request);
  return resolve;
}
const storage = new Map<string, string>();
beforeEach(() => {
  vi.spyOn(React, "useSyncExternalStore").mockImplementation((_, snapshot) => snapshot());
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  ready();
});
afterEach(() => {
  for (const release of unmounts) release();
  unmounts.clear();
  vi.unstubAllGlobals();
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test("only an enabled subscription to a joined, readable standard text channel can request history", async () => {
  expect(read().eligible).toBe(true);
  expect(await fetchSummary("101", row.id)).toBeUndefined();
  mount("101", false);
  for (const id of ["301", "103", "104", "105", "404"]) {
    expect(read(id).eligible).toBe(false);
    mount(id);
  }
  for (const patch of [{ features: features.slice(1) }, { features: features.slice(0, 1) }, { rules_channel_id: "101" },
    { joined_at: null }, { nsfw_level: 1 }, { owner_configured_content_level: 3 }, { geo_restricted: true }]) {
    ready();
    emit("GUILD_UPDATE", { id: "100", ...patch });
    agreeToRestrictedContent("100");
    expect(canShowSummaries("101"), JSON.stringify(patch)).toBe(false);
    mount();
  }
  for (const patch of [{ nsfw: true }, { flags: 1 << 11 }, { flags: 1 << 21 }]) {
    ready();
    emit("CHANNEL_UPDATE", { id: "101", ...patch });
    agreeToRestrictedContent("100");
    expect(read().eligible).toBe(false);
    mount();
  }
  setSpoilerAgreement("101", true);
  expect(canShowSummaries("101")).toBe(true);
  for (const permission of [Permissions.VIEW_CHANNEL, Permissions.READ_MESSAGE_HISTORY]) {
    grant(permission);
    expect(canShowSummaries("101")).toBe(false);
    mount();
  }
  ready("1", "");
  expect(read().eligible).toBe(false);
  mount();
  expect(service.request).not.toHaveBeenCalled();
});

test("the cache shares in-flight reads and retains only the newest 75 distinct safe projections", async () => {
  const finish = delayed();
  const release = mount();
  release();
  mount();
  mount();
  expect(read().loading).toBe(true);
  expect(service.request.mock.calls).toEqual([["GET", "/channels/101/summaries", null, undefined]]);
  const rows = Array.from({ length: 80 }, (_, i) => ({ ...row, id: String(i + 1), start_id: String(80 - i) }));
  const newest = { ...row, start_id: "9007199254740993", end_id: "9007199254740994", source: "extra", type: 2 };
  finish(ok({ summaries: [newest, { ...newest, id: "next", start_id: "9007199254740992" }, ...rows,
    null, {}, { ...newest, id: "../other" }, { ...newest, id: "x", channel_id: "102" }, { ...newest, id: "y", guild_id: "200" },
    { ...newest, id: "z", start_id: "0" }, { ...newest, id: "bad", count: -1 }, { ...newest, id: "wrong", end_id: "89" }, rows[0]] }));
  await flush();
  const view = read();
  expect(view.loading).toBe(false);
  expect(view.rows.map((r) => r.id)).toEqual([row.id, "next", ...rows.slice(0, 73).map((r) => r.id)]);
  expect(view.rows[0]).toEqual({ id: row.id, topic: row.topic, summary: row.summ_short, people: ["2", "1"], count: 4,
    startId: newest.start_id, endId: newest.end_id, channelId: "101" });
  expect(read("101", false).rows).toEqual([]);
  mount();
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(storage.size).toBe(0);
});

test("the topic bar preference is the only stored field and follows a different login", async () => {
  service.request.mockResolvedValueOnce(ok([row]));
  mount();
  await flush();
  expect(read().visible).toBe(true);
  toggleTopics();
  expect(read().visible).toBe(false);
  expect([...storage]).toEqual([["SummaryStore", JSON.stringify({ shouldShowTopicsBar: false })]]);
  ready("2");
  expect(read()).toMatchObject({ visible: false, rows: [] });
  toggleTopics();
  expect(read().visible).toBe(true);
});

test("failed lists are retryable without exposing error text or allowing a stale retry", async () => {
  service.request.mockResolvedValueOnce({ status: 500, body: { message: "private error" } }).mockResolvedValueOnce(ok([row]));
  mount();
  await flush();
  const failed = read();
  expect(failed).toMatchObject({ rows: [], failed: true, loading: false });
  failed.retry();
  failed.retry();
  await flush();
  expect(read()).toMatchObject({ rows: [{ id: row.id }], failed: false });
  failed.retry();
  await flush();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("ID invalidations discard rows immediately, coalesce during a read and defer an inactive refresh", async () => {
  service.request.mockResolvedValueOnce(ok([row]));
  const finish = delayed();
  service.request.mockResolvedValueOnce(ok([{ ...row, topic: "fresh" }])).mockResolvedValueOnce(ok([]));
  const release = mount();
  await flush();
  update("102");
  update("101", "200");
  expect(read().rows[0].topic).toBe("Topic");
  update();
  expect(read().rows).toEqual([]);
  await flush();
  update();
  update();
  expect(service.request).toHaveBeenCalledTimes(2);
  finish(ok([{ ...row, topic: "stale" }]));
  await flush();
  expect(read().rows[0].topic).toBe("fresh");
  expect(service.request).toHaveBeenCalledTimes(3);
  release();
  update();
  await flush();
  expect(service.request).toHaveBeenCalledTimes(3);
  mount();
  await flush();
  expect(service.request).toHaveBeenCalledTimes(4);
  expect(read().rows).toEqual([]);
});

test.each([
  ["history", () => grant(Permissions.VIEW_CHANNEL)],
  ["preview", () => useRolePreviewStore.setState({ byGuild: new Map([["100", { userId: "1", roleIds: [] }]]) })],
  ["spoilers", () => emit("CHANNEL_UPDATE", { id: "101", flags: 1 << 21 })],
  ["disabled", () => emit("CHANNEL_UPDATE", { id: "101", flags: 1 << 11 })],
  ["member pending", () => emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user_id: "1", pending: true })],
  ["member left", () => emit("GUILD_MEMBER_REMOVE", { guild_id: "100", user: { id: "1" } })],
  ["guild unavailable", () => emit("GUILD_DELETE", { id: "100", unavailable: true })],
  ["guild removed", () => emit("GUILD_DELETE", { id: "100" })],
  ["channel removed", () => emit("CHANNEL_DELETE", { id: "101", guild_id: "100" })],
  ["disconnected", () => emit("CONNECTION_CLOSED", null)],
  ["logout", () => emit("LOGOUT", null)],
] as const)("%s immediately closes access, including details, old rows and background updates", async (_, revoke) => {
  service.request.mockResolvedValueOnce(ok([row]));
  const finish = delayed();
  mount();
  await flush();
  const old = read().rows[0];
  const pending = fetchSummary("101", row.id);
  revoke();
  expect(read()).toMatchObject({ rows: [], eligible: false });
  expect(canDeleteSummary(old)).toBe(false);
  update();
  finish(ok(row));
  expect(await pending).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test.each([
  ["re-granted history", () => { grant(Permissions.VIEW_CHANNEL); grant(moderator); }],
  ["reauthentication", () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" })],
  ["gateway replacement", () => ready()],
  ["account switch", () => ready("2")],
] as const)("%s rejects a late list even if access is already restored", async (_, change) => {
  const finish = delayed();
  service.request.mockResolvedValueOnce(ok([{ ...row, topic: "new" }]));
  mount();
  change();
  mount();
  finish(ok([row]));
  await flush();
  expect(read().rows[0].topic).toBe("new");
});

test("detail reads require a matching active channel and ID, deduplicate for five seconds and respect invalidation", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  service.request.mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok(row));
  mount();
  await flush();
  expect(await fetchSummary("102", row.id)).toBeUndefined();
  expect(await fetchSummary("101", "../id")).toBeUndefined();
  const one = fetchSummary("101", row.id);
  const two = fetchSummary("101", row.id);
  const detail = await one;
  expect(await two).toBe(detail);
  expect(read().rows[0]).toBe(detail);
  vi.setSystemTime(Date.now() + 4999);
  expect(await fetchSummary("101", row.id)).toBe(detail);
  expect(service.request.mock.calls.slice(1)).toEqual([["GET", "/channels/101/summaries/a-1", null, undefined]]);
  vi.setSystemTime(Date.now() + 1);
  service.request.mockResolvedValueOnce(ok({ ...row, id: "other" }));
  expect(await fetchSummary("101", row.id)).toBeUndefined();
  const finish = delayed();
  const pending = fetchSummary("101", "linked");
  service.request.mockResolvedValueOnce(ok([]));
  update();
  finish(ok({ ...row, id: "linked" }));
  expect(await pending).toBeUndefined();
  await flush();
  expect(read().rows).toEqual([]);
});

test("a linked older conversation remains selectable when the full list arrives later", async () => {
  const finish = delayed();
  mount();
  service.request.mockResolvedValueOnce(ok({ ...row, start_id: "1", end_id: "10" }));
  const detail = await fetchSummary("101", row.id);
  finish(ok(Array.from({ length: 75 }, (_, i) => ({ ...row, id: `page-${i}`, start_id: String(20 + i) }))));
  await flush();
  expect(read().rows).toHaveLength(75);
  expect(read().rows.at(-1)).toBe(detail);
  expect(read().rows[0].id).toBe("page-74");
});

test("a missing topic cannot be restored by a late page or a stale menu", async () => {
  const finish = delayed();
  mount();
  service.request.mockResolvedValueOnce({ status: 404, body: { message: "private" } });
  expect(await fetchSummary("101", row.id)).toBeUndefined();
  finish(ok([row, { ...row, id: "another" }]));
  await flush();
  const remaining = read().rows[0];
  expect(read().rows.map((entry) => entry.id)).toEqual(["another"]);
  service.request.mockResolvedValueOnce({ status: 404, body: {} });
  await fetchSummary("101", remaining.id);
  expect(read().rows).toEqual([]);
  expect(canDeleteSummary(remaining)).toBe(false);
});

test("a forbidden detail wipes existing history and request authority before a gateway update", async () => {
  service.request.mockResolvedValueOnce(ok([row])).mockResolvedValueOnce({ status: 403, body: { code: 50001 } });
  mount();
  await flush();
  const previous = read().rows[0];
  expect(await fetchSummary("101", row.id)).toBeUndefined();
  expect(read()).toMatchObject({ rows: [], failed: true });
  expect(canDeleteSummary(previous)).toBe(false);
  expect(await fetchSummary("101", "linked")).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("a completed delete removes the active row and a failed delete preserves its identity for retry", async () => {
  service.request.mockResolvedValueOnce(ok([row])).mockResolvedValueOnce({ status: 500, body: { message: "private" } })
    .mockResolvedValueOnce({ status: 204 });
  mount();
  await flush();
  const current = read().rows[0];
  await expect(deleteSummary(current)).rejects.toThrow("HTTP 500");
  expect(canDeleteSummary(current)).toBe(true);
  await deleteSummary(current);
  expect(read().rows).toEqual([]);
  expect(canDeleteSummary(current)).toBe(false);
});

test("the same summary ID in a replacement session cannot inherit an old delete or its confirmation", async () => {
  service.request.mockResolvedValueOnce(ok([row]));
  mount();
  await flush();
  const previous = read().rows[0];
  const finish = delayed();
  const deleted = deleteSummary(previous);
  ready("2");
  service.request.mockResolvedValueOnce(ok([row]));
  mount();
  await flush();
  finish({ status: 204 });
  await expect(deleted).rejects.toMatchObject({ name: "AbortError" });
  expect(canDeleteSummary(previous)).toBe(false);
  expect(canDeleteSummary(read().rows[0])).toBe(true);
});

test("only the exact current row with Manage Messages can be deleted; late detail and list reads cannot restore it", async () => {
  service.request.mockResolvedValueOnce(ok([row]));
  mount();
  await flush();
  const current = read().rows[0];
  expect(canDeleteSummary({ ...current })).toBe(false);
  grant(readable);
  await expect(deleteSummary(current)).rejects.toMatchObject({ name: "AbortError" });
  grant(moderator);
  expect(canDeleteSummary(current)).toBe(true);
  const finishDetail = delayed();
  const detail = fetchSummary("101", row.id);
  const finishDelete = delayed();
  const deletion = deleteSummary(current);
  expect(canDeleteSummary(current)).toBe(false);
  expect(service.request.mock.lastCall).toEqual(["DELETE", "/channels/101/summaries/a-1", null, undefined]);
  const finishRefresh = delayed();
  update();
  await flush();
  finishDelete({ status: 204 });
  await deletion;
  finishDetail(ok(row));
  finishRefresh(ok([row]));
  expect(await detail).toBeUndefined();
  await flush();
  expect(read().rows).toEqual([]);
  expect(await fetchSummary("101", row.id)).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(4);
});

test("a delete challenge cannot replay after a permission loss and re-grant", async () => {
  service.request.mockResolvedValueOnce(ok([row])).mockResolvedValueOnce({ status: 401,
    body: { code: 60003, mfa: { ticket: "step", methods: [{ type: "totp" }] } } });
  challenge.mockImplementationOnce((_, submit) => {
    grant(readable);
    grant(moderator);
    return submit({ ticket: "step", mfa_type: "totp" });
  });
  mount();
  await flush();
  const current = read().rows[0];
  await expect(deleteSummary(current)).rejects.toMatchObject({ name: "AbortError" });
  expect(challenge).toHaveBeenCalledTimes(1);
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(read().rows[0]).toBe(current);
});
