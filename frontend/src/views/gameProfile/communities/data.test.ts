import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { emit } from "@/stores/dispatcher";
import { useExperimentStore } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import {
  fetchGameCommunityGuilds, fetchGameCommunityInvite, filteredGameCommunityGuilds, gameCommunityGuilds,
  gameCommunityInviteCode, gameCommunityLocales, toggleGameCommunityLocale, useGameCommunityStore,
  validGameCommunityInvite, type GameCommunityGuild,
} from "@/stores/gameCommunities";
import { useGameCommunitiesAvailable } from "./index";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), resolveInvite: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: { setLocation: vi.fn(async () => {}) }, proxied: (value: string) => value }));
const game = { id: "10", name: "Offline Game", community_guild_ids: ["101", "102", "103"] };
const guild = (id: string, preferred_locale?: string): GameCommunityGuild => ({ id, name: `Offline ${id}`, icon: null, preferred_locale });
beforeEach(() => emit("READY", { user: { id: "1" }, session_id: "session", guilds: [] }));
afterEach(() => { emit("LOGOUT", {}); vi.resetAllMocks(); });

function Available({ ids }: { ids: string[] }) {
  return createElement("span", null, String(useGameCommunitiesAvailable({ ...game, community_guild_ids: ids })));
}
test("only variation one and three source guild IDs expose the communities tab", () => {
  const hash = murmurhash3("2026-09-game-profiles-v3-communities-tab");
  const available = (ids = game.community_guild_ids) => renderToStaticMarkup(createElement(Available, { ids })).includes(">true<");
  expect(available()).toBe(false);
  useExperimentStore.getState().user.set(hash, [hash, 1]);
  expect(available()).toBe(true);
  expect(available(["101", "102"])).toBe(false);
  useExperimentStore.getState().user.set(hash, [hash, 1, 8]);
  expect(available()).toBe(false);
  emit("READY", { user: { id: "2" }, guilds: [] });
  expect(available()).toBe(false);
});

test("discovery preserves game order, loads every source ID and caches omitted guilds without fallback pages", async () => {
  const ids = Array.from({ length: 9 }, (_, index) => String(100 + index));
  service.request.mockResolvedValue({ status: 200, body: { guilds: [guild("108", "de"), guild("100", "en-US")] } });
  await fetchGameCommunityGuilds(ids);
  expect(gameCommunityGuilds(ids).map((value) => value.id)).toEqual(["100", "108"]);
  expect(service.request.mock.calls[0][2]).toEqual({ guild_ids: ids });
  await fetchGameCommunityGuilds(ids);
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(useGameCommunityStore.getState().guilds.get("101")).toMatchObject({ guild: null, status: "ready" });
});

test("overlapping requests cannot drop or duplicate communities", async () => {
  let finish!: (value: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  service.request.mockResolvedValueOnce({ status: 200, body: { guilds: [guild("103")] } });
  const first = fetchGameCommunityGuilds(["101", "102"]);
  const overlapping = fetchGameCommunityGuilds(["102", "103"]);
  finish({ status: 200, body: { guilds: [guild("102"), guild("101")] } });
  await Promise.all([first, overlapping]);
  expect(gameCommunityGuilds(game.community_guild_ids).map((value) => value.id)).toEqual(game.community_guild_ids);
  expect(service.request.mock.calls[1][2]).toEqual({ guild_ids: ["103"] });
});

test("language filtering keeps unclassified guilds and never excludes the final available language", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { guilds: [guild("101", "en-US"), guild("102", "fr"), guild("103")] } });
  await fetchGameCommunityGuilds(game.community_guild_ids);
  const guilds = gameCommunityGuilds(game.community_guild_ids);
  const locales = gameCommunityLocales(guilds);
  toggleGameCommunityLocale(game.id, "en-US", locales);
  toggleGameCommunityLocale(game.id, "fr", locales);
  expect(filteredGameCommunityGuilds(game.id, guilds).map((value) => value.id)).toEqual(["102", "103"]);
  expect(filteredGameCommunityGuilds("another-game", guilds).map((value) => value.id)).toEqual(game.community_guild_ids);
  toggleGameCommunityLocale(game.id, "en-US", locales);
  expect(filteredGameCommunityGuilds(game.id, guilds).map((value) => value.id)).toEqual(game.community_guild_ids);
});

test("a failed refresh preserves cards and an explicit retry can recover", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { guilds: [guild("101")] } });
  await fetchGameCommunityGuilds(["101"]);
  const cached = useGameCommunityStore.getState().guilds.get("101");
  assert(cached);
  cached.fetchedAt = 0;
  service.request.mockResolvedValueOnce({ status: 503, body: { message: "Discovery unavailable" } });
  await expect(fetchGameCommunityGuilds(["101"])).rejects.toThrow("Discovery unavailable");
  expect(gameCommunityGuilds(["101"]).map((value) => value.id)).toEqual(["101"]);
  service.request.mockResolvedValueOnce({ status: 200, body: { guilds: [] } });
  await fetchGameCommunityGuilds(["101"]);
  expect(gameCommunityGuilds(["101"])).toEqual([]);
});

test.each(["same-account READY", "different account", "logout"])("late discovery cannot populate %s", async (change) => {
  let finish!: (value: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const loading = fetchGameCommunityGuilds(["101"]);
  if (change === "logout") emit("LOGOUT", {});
  else emit("READY", { user: { id: change === "different account" ? "2" : "1" }, guilds: [] });
  finish({ status: 200, body: { guilds: [guild("101")] } });
  await loading;
  expect(gameCommunityGuilds(["101"])).toEqual([]);
  expect(useGameCommunityStore.getState().guilds.size).toBe(0);
});

test("overview resolves only the captured Discord website and suppresses expired or banned invites", async () => {
  expect(gameCommunityInviteCode({ ...game, websites: [{ category: 1, url: "https://example.com" }] })).toBeNull();
  expect(gameCommunityInviteCode({ ...game, websites: [{ category: 18, url: "https://discord.gg/offline" }] })).toBe("offline");
  const invite = { code: "offline", guild: guild("101"), expires_at: "2000-01-01T00:00:00.000Z" };
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: invite });
  await fetchGameCommunityInvite("offline");
  expect(useGameCommunityStore.getState().invites.get("offline")?.invite).toBeNull();
  expect(validGameCommunityInvite({ ...invite, expires_at: null, state: "BANNED" })).toBe(false);
  expect(validGameCommunityInvite({ ...invite, expires_at: null })).toBe(true);
});
