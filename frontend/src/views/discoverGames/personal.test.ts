import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import { ME } from "@/platform/mock/fixtures/users";
import { useDataConsents } from "@/stores/actions/consent";
import { getCachedGame } from "@/stores/actions/statusGames";
import { emit } from "@/stores/dispatcher";
import { loadGameStatistics } from "@/stores/gameStatistics";
import { MessageFlags } from "@/views/chat/constants";
import { announcementPreview, loadPersonalShelves, usePersonalGames } from "./personal";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url, isMock: false }));

const stats = "/users/@me/activities/statistics/applications";
const updates = "/games/announcements/latest";
const similar = "/content-inventory/users/@me/similar-games/";
const now = Date.parse("2026-10-12T13:40:00Z");
const { getState } = usePersonalGames;
function login(personalization?: boolean) {
  emit("READY", { user: ME, guilds: [], consents: personalization == null ? undefined : {
    usage_statistics: { consented: false }, personalization: { consented: personalization },
  } });
}
function statistic(application_id: string, minutesAgo = 1, total_duration = 1800) {
  return { application_id, total_duration, last_played_at: new Date(now - minutesAgo * 60_000).toISOString() };
}
function game(id: string) {
  return { id, name: `Game ${id}`, media: { icon: { type: "hash", value: "icon" } } };
}

beforeEach(() => {
  vi.useFakeTimers({ now });
  service.request.mockReset().mockImplementation(async (_method, path, query) => {
    if (path === stats) return { status: 200, body: [statistic("1")] };
    if (path === "/applications/public") return { status: 200, body: query.application_ids.map((id: string) => ({ id, type: 5 })) };
    if (path === "/games") return { status: 200, body: query.game_ids.map(game) };
    if (path === updates) return { status: 200, body: { announcements: [{ game_id: "1", message: { content: "# Patch notes" } }] } };
    if (path === `${similar}1`) return { status: 200, body: { similar_games: ["2"] } };
    throw new Error(`Unexpected request ${path}`);
  });
  login(true);
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("unknown or denied Personalization never requests history and revocation immediately discards both shelves", async () => {
  login();
  await loadPersonalShelves();
  login(false);
  await loadPersonalShelves();
  expect(service.request).not.toHaveBeenCalled();
  useDataConsents.setState({ values: { personalization: true, usage_statistics: false } });
  await Promise.all([loadPersonalShelves(), loadPersonalShelves()]);
  expect(getState().recent?.[0].game.id).toBe("1");
  expect(getState().because?.games[0].id).toBe("2");
  expect(getState().session.updates.get("1")?.preview?.text).toBe("Patch notes");
  useDataConsents.setState({ values: { personalization: false, usage_statistics: true } });
  await loadPersonalShelves();
  expect(getState().recent).toBeUndefined();
  expect(getState().because).toBeUndefined();
  expect(getState().session.updates.has("1")).toBe(false);
  expect(service.request.mock.calls.filter(([, path]) => path === stats)).toHaveLength(1);
});

test("Library and personalized shelves share only validated statistics and keep the final row per game", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [statistic("1"), null,
    { ...statistic("3"), last_played_at: "invalid" }, statistic("1", 3, 1799), statistic("2", 4, -30), statistic("../foo")] });
  const [history] = await Promise.all([loadGameStatistics(), loadPersonalShelves()]);
  expect([...history?.keys() ?? []]).toEqual(["1", "2"]);
  expect(history?.get("2")?.duration).toBe(0);
  expect(getState().recent?.map(({ playedAt }) => playedAt)).toEqual([now - 180_000, now - 240_000]);
  expect(getState().because).toBeNull();
  await loadGameStatistics();
  expect(service.request.mock.calls.filter(([, path]) => path === stats)).toHaveLength(1);
});

test.each(["AUTH_SESSION_CHANGE", "CONNECTION_CLOSED", "revoke"])("%s discards the old history before a second reader can reuse it", async (reason) => {
  let finish!: (response: unknown) => void;
  service.request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const pending = loadPersonalShelves();
  if (reason === "revoke") {
    for (const personalization of [false, true]) useDataConsents.setState({ values: { personalization, usage_statistics: false } });
  } else emit(reason, {});
  if (reason === "CONNECTION_CLOSED") {
    await loadPersonalShelves();
    expect(service.request).toHaveBeenCalledOnce();
    emit("CONNECTION_OPEN", {});
  }
  await loadPersonalShelves();
  finish({ status: 200, body: [statistic("7")] });
  await pending;
  expect([...(await loadGameStatistics())?.keys() ?? []]).toEqual(["1"]);
  expect(getState().recent?.map(({ game }) => game.id)).toEqual(["1"]);
  expect(service.request.mock.calls.filter(([, path]) => path === stats)).toHaveLength(2);
});

test("a second consumer does not extend the six hours from the first response", async () => {
  let finish!: (response: unknown) => void;
  service.request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const request = loadGameStatistics();
  vi.advanceTimersByTime(60_000);
  finish({ status: 200, body: [statistic("7")] });
  await request;
  vi.advanceTimersByTime(6 * 3600_000 - 1);
  await loadPersonalShelves();
  expect(getState().recent?.[0].game.id).toBe("7");
  vi.advanceTimersByTime(1);
  await loadPersonalShelves();
  expect(getState().recent?.[0].game.id).toBe("1");
  expect(service.request.mock.calls.filter(([, path]) => path === stats)).toHaveLength(2);
});

test("a failed or malformed read is not cached as never played and an auth change retires existing recommendations", async () => {
  service.request.mockResolvedValueOnce({ status: 500, body: {} }).mockResolvedValueOnce({ status: 200, body: {} })
    .mockResolvedValueOnce({ status: 200, body: [statistic("not-an-id")] });
  expect(await loadGameStatistics()).toBeUndefined();
  expect(await loadGameStatistics()).toBeUndefined();
  expect(await loadGameStatistics()).toBeUndefined();
  await loadPersonalShelves();
  expect(getState().because?.games[0].id).toBe("2");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  expect(getState().because).toBeUndefined();
  expect(getState().recent).toBeUndefined();
  expect(getState().session.updates.size).toBe(0);
});

test("an in-flight metadata response cannot populate the shared game cache after revoke and re-grant", async () => {
  let finish!: (response: unknown) => void, started!: () => void;
  const pending = new Promise<void>((resolve) => { started = resolve; });
  service.request.mockResolvedValueOnce({ status: 200, body: [statistic("9")] })
    .mockResolvedValueOnce({ status: 200, body: [{ id: "9", type: 5 }] })
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; started(); }));
  const loading = loadPersonalShelves();
  await pending;
  for (const personalization of [false, true]) useDataConsents.setState({ values: { personalization, usage_statistics: false } });
  finish({ status: 200, body: [game("9")] });
  await loading;
  expect(getCachedGame("9")).toBeUndefined();
  expect(getState().recent).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("READY replaces even a same-user session while statistics are in flight", async () => {
  let finish!: (response: unknown) => void;
  service.request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const old = loadPersonalShelves();
  login(true);
  await loadPersonalShelves();
  finish({ status: 200, body: [statistic("7")] });
  await old;
  expect(getState().recent?.map(({ game }) => game.id)).toEqual(["1"]);
  expect(getCachedGame("7")).toBeUndefined();
});

test("independent recent and thirty-minute windows resolve official apps, deduplicate canonical games and skip unusable seeds", async () => {
  const blocked = "700136079562375258";
  const rows = [statistic("7", 7), statistic("6", 6), statistic("5", 5, 1799), statistic("4", 4, 1799), statistic("3", 3, 5),
    statistic("2", 2, 60), statistic("1", 1, 25), { ...statistic("8"), last_played_at: "bad" }];
  const apps = ["1", "2", "3", "4", "5", "6", "7"].map((id) => Number(id) <= 2
    ? { id, linked_games: [{ id: "10", application: { id: "10", type: 5 } }] } : { id, type: 5 });
  const candidates = ["20", "21", "22", "23", "24", "25", "26", "27", "28"];
  service.request.mockImplementation(async (_method, path, query) => {
    if (path === stats) return { status: 200, body: rows };
    if (path === "/applications/public") return { status: 200, body: apps };
    if (path === updates) return { status: 200, body: { announcements: [] } };
    if (path === "/games") return { status: 200, body: query.game_ids.map((id: string) => {
      if (id === "3") return { ...game(id), game_flags: 1 };
      if (id === "4") return { ...game(id), content_classification: { developer_age_restricted: true } };
      if (id === "11") return { ...game(id), media: {} };
      return game(id);
    }) };
    if (path === `${similar}6`) return { status: 200, body: { similar_games: ["6", blocked, "11", "3", "4"] } };
    if (path === `${similar}7`) return { status: 200, body: { similar_games: [blocked, "7", "20", ...candidates] } };
    throw new Error(`Unexpected request ${path}`);
  });
  await loadPersonalShelves();
  const { recent, because } = getState();
  expect(recent?.map(({ game, playedAt }) => [game.id, playedAt])).toEqual([["10", now - 60_000], ["5", now - 300_000]]);
  expect(because?.seed.id).toBe("7");
  expect(because?.games.map(({ id }) => id)).toEqual(candidates.slice(0, 8));
  expect(service.request).toHaveBeenCalledWith("GET", updates, { game_ids: ["10", "3", "4", "5"] }, undefined);
  expect(getCachedGame(blocked)).toBeUndefined();
});

test("an omitted announcement backs off while explicit null and successful updates remain fresh for fifteen minutes", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  service.request.mockResolvedValueOnce({ status: 200, body: [statistic("1", 1, 0)] })
    .mockResolvedValueOnce({ status: 200, body: [{ id: "1", type: 5 }] })
    .mockResolvedValueOnce({ status: 200, body: [game("1")] })
    .mockResolvedValueOnce({ status: 200, body: { announcements: [] } });
  await loadPersonalShelves();
  vi.advanceTimersByTime(29_999);
  await loadPersonalShelves();
  expect(service.request).toHaveBeenCalledTimes(4);
  vi.advanceTimersByTime(1);
  service.request.mockResolvedValueOnce({ status: 200, body: { announcements: [{ game_id: "1", message: null }] } });
  await loadPersonalShelves();
  vi.advanceTimersByTime(899_999);
  await loadPersonalShelves();
  expect(getState().session.updates.get("1")?.preview).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(5);
  vi.advanceTimersByTime(1);
  await loadPersonalShelves();
  expect(getState().session.updates.get("1")?.preview?.text).toBe("Patch notes");
  expect(service.request).toHaveBeenCalledTimes(6);
  vi.setSystemTime(now + 6 * 3_600_000);
  await loadPersonalShelves();
  expect(service.request.mock.calls.filter(([, path]) => path === stats)).toHaveLength(2);
});

test("similar game rate limits honor retry_after without hiding recent games or refetching their updates", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [statistic("1")] })
    .mockResolvedValueOnce({ status: 200, body: [{ id: "1", type: 5 }] })
    .mockResolvedValueOnce({ status: 200, body: [game("1")] })
    .mockResolvedValueOnce({ status: 200, body: { announcements: [{ game_id: "1", message: null }] } })
    .mockResolvedValueOnce({ status: 429, body: { retry_after: 40 } });
  await loadPersonalShelves();
  expect(getState().retryAt).toBe(now + 40_000);
  expect(getState().recent?.[0].game.id).toBe("1");
  vi.advanceTimersByTime(39_999);
  await loadPersonalShelves();
  expect(getState().because).toBeNull();
  vi.advanceTimersByTime(1);
  await loadPersonalShelves();
  expect(getState().because?.games[0].id).toBe("2");
  expect(service.request.mock.calls.filter(([, path]) => path === updates)).toHaveLength(1);
});

test("announcement previews flatten Markdown and component titles and never load third-party thumbnails", () => {
  const preview = (fields: Partial<Message>) => announcementPreview(fields as Message);
  expect(preview({ content: "# **Winter** [news](https://example.org)\nBody" }).text).toBe("Winter news");
  expect(preview({ content: "https://example.org", embeds: [{ title: "Season 3", description: "Body", image: { url: "https://example.org/tracking" } }] })).toEqual({ text: "Season 3" });
  expect(preview({ flags: MessageFlags.IS_COMPONENTS_V2, components: [
    { type: 10, content: "## New **map**" }, { type: 10, content: "Body" },
    { type: 12, items: [{ media: { proxy_url: "https://media.discordapp.net/attachments/1/2/img.png" }, description: "New map" }] },
  ] })).toMatchObject({ text: "New map", image: { alt: "New map", src: expect.stringContaining("format=webp") } });
  expect(preview({ content: "||hidden||", embeds: [{ thumbnail: { url: "https://cdn.discordapp.com.example.org/test.png" } }] }).image).toBeUndefined();
  const image = { url: "https://cdn.discordapp.com/attachments/1/2/card.jpg" };
  const card = { type: "rich", title: "Private", image };
  expect(preview({ content: "", embeds: [card], flags: MessageFlags.SUPPRESS_EMBEDS })).toEqual({ text: "" });
  expect(preview({ content: "", embeds: [{ ...card, type: "post_preview" }] })).toEqual({ text: "" });
  expect(preview({ content: "", embeds: [{ ...card, flags: 64 }] })).toEqual({ text: "" });
  expect(preview({ content: "", embeds: [{ ...card, image: { ...image, flags: 128 } }] }).image).toBeUndefined();
});
