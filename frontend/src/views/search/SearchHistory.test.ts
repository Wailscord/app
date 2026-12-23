import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DMS } from "@/platform/mock/fixtures/dms";
import { G } from "@/platform/mock/fixtures/guilds";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import { emit } from "@/stores";
import { clearSearchHistory } from "@/stores/searchHistory";
import { setStreamerMode } from "@/views/settings/streamerMode";
import { dockedPanel, useUIState } from "@/views/uiState";
import { historyOptions, recordQuery } from "./SearchHistory";

const guild = G.rust.id;
const dm = DMS.otto.id;
const ready = () => emit("READY", buildSnapshot(mockState()));
const queries = () => historyOptions(guild, "guild").map(({ value }) => value);

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  ready();
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
});

test("recents keep five distinct searches, extend only the latest prefix and move repeats to the top", () => {
  for (const q of ["older", "rust", "rust fmt", "foo", "bar", "baz", "end", "  foo  ", "   ", "x".repeat(513)]) recordQuery(guild, q);
  ready();
  expect(queries()).toEqual(["foo", "end", "baz", "bar", "rust fmt"]);
  recordQuery(guild, "foo bar");
  expect(queries()).toEqual(["foo bar", "end", "baz", "bar", "rust fmt"]);
});

test("DM history belongs to the originating conversation and drops other channels on local replay", () => {
  recordQuery(dm, 'in:"Nova" weekend');
  recordQuery(dm, 'in:"Kai, Ada" weekend');
  recordQuery(dm, 'in:"Nova"');
  expect(historyOptions(dm, "dm").map((item) => item.value)).toEqual(["weekend"]);
  expect(historyOptions(dm, "allDMs").map((item) => item.value)).toEqual(['in:"Nova"', 'in:"Kai, Ada" weekend', 'in:"Nova" weekend']);
  expect(historyOptions(DMS.nova.id, "allDMs")).toEqual([]);
  expect(queries()).toEqual([]);
});

test("clearing a server leaves other history intact, but logout and account switches erase it", () => {
  recordQuery(guild, "private");
  recordQuery(dm, "weekend");
  clearSearchHistory(guild);
  ready();
  expect(queries()).toEqual([]);
  expect(historyOptions(dm, "dm").map((item) => item.value)).toEqual(["weekend"]);
  emit("READY", { user: { id: "another" }, guilds: [] });
  expect(historyOptions(dm, "dm")).toEqual([]);
  recordQuery(guild, "another account");
  emit("LOGOUT", null);
  ready();
  expect(historyOptions(dm, "allDMs")).toEqual([]);
  expect(queries()).toEqual([]);
  emit("READY", { user: { id: "another" }, guilds: [] });
  expect(queries()).toEqual([]);
});

test("one server search follows channel jumps and can be closed from the destination", () => {
  const [first, second] = G.lounge.channels.filter((channel) => channel.type === 0);
  const { setSidePanel } = useUIState.getState();
  const search = { kind: "search", scope: "guild", id: G.lounge.id, query: "new build", sessionId: "lounge" } as const;
  setSidePanel(dm, { kind: "search", scope: "dm", id: dm, query: "weekend", sessionId: "direct" });
  setSidePanel(first.id, search);
  const current = () => useUIState.getState().sidePanels;
  expect(dockedPanel(current(), second)).toMatchObject({ query: "new build" });
  expect(dockedPanel(current(), G.rust.channels[0])).toBeUndefined();
  expect(dockedPanel(current(), DMS.otto)).toMatchObject({ query: "weekend" });
  expect(dockedPanel(current(), DMS.nova)).toBeUndefined();
  setSidePanel(second.id, { ...search, query: "revised", sessionId: "other" });
  expect(dockedPanel(current(), first)).toMatchObject({ query: "revised" });
  setSidePanel(second.id, undefined);
  expect(dockedPanel(current(), first)).toBeUndefined();
  expect(dockedPanel(current(), DMS.otto)).toMatchObject({ query: "weekend" });
});

test("reconnect retains a server search but leaving or switching accounts clears it", () => {
  const channel = G.lounge.channels.find((c) => c.type === 0);
  if (!channel) throw new Error("Missing lounge text channel");
  const open = () => useUIState.getState().setSidePanel(channel.id, {
    kind: "search", scope: "guild", id: G.lounge.id, query: "private", sessionId: "lounge",
  });
  const panel = () => dockedPanel(useUIState.getState().sidePanels, channel);
  open();
  ready();
  expect(panel()).toMatchObject({ query: "private" });
  emit("GUILD_DELETE", { id: G.lounge.id });
  ready();
  expect(panel()).toBeUndefined();
  open();
  emit("READY", { user: { id: "another" }, guilds: [] });
  expect(panel()).toBeUndefined();
});

test("Streamer Mode hides prior queries and does not record searches it would hide", () => {
  recordQuery(guild, "notes");
  recordQuery(guild, "discord.gg/first");
  setStreamerMode({ enabled: true, hidePersonalInformation: true });
  expect(queries()).toEqual([]);
  recordQuery(guild, "on stream");
  setStreamerMode({ hidePersonalInformation: false, hideInstantInvites: true });
  expect(queries()).toEqual(["notes"]);
  recordQuery(guild, "discord.gg/second");
  setStreamerMode({ enabled: false });
  expect(queries()).toEqual(["discord.gg/first", "notes"]);
});
