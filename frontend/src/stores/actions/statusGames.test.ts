import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "../dispatcher";
import { requestStatusGames, statusGameText } from "./statusGames";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const celeste = "412349175045914625";
const token = `<@$${celeste}>`;

function login() {
  emit("READY", { user: { ...ME, nsfw_allowed: false }, guilds: [], private_channels: [] });
}

beforeEach(() => {
  vi.useFakeTimers();
  service.request.mockReset().mockImplementation(request);
  login();
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
});

test("replaces only game tokens, including repeats, and remembers missing games", async () => {
  const plain = "<@12> <@!13> <@$> <@$4x> <:wave:123>";
  expect(statusGameText(plain)).toBe(plain);
  requestStatusGames(plain);
  const text = `${plain} ${token} vs <@$123> ${token}`;
  requestStatusGames(text);
  expect(statusGameText(text)).toBe(`${plain} unknown-game vs unknown-game unknown-game`);
  await vi.advanceTimersByTimeAsync(0);
  expect(statusGameText(text)).toBe(`${plain} Celeste vs unknown-game Celeste`);
  await vi.advanceTimersByTimeAsync(15_000);
  requestStatusGames(text);
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/games", { game_ids: [celeste, "123"] }, undefined);
});

test("filters each mature classification only for a user explicitly denied mature content", async () => {
  const classifications = [
    { developer_age_restricted: true },
    { discord_classifications: 1 },
    { discord_classifications: "8" },
    { discord_classifications: 16 },
    { agency_ratings: { esrb: { rating: 5 } } },
    { agency_ratings: { gop: { classification: 1 } } },
    { agency_ratings: { igdb: { themes: [3, 21] } } },
    { developer_age_restricted: false, discord_classifications: 38,
      agency_ratings: { esrb: { rating: 4 }, gop: { classification: 0 }, igdb: { themes: [20] } } },
    null,
  ];
  const games = classifications.map((content_classification, i) => ({ id: String(i + 1), name: `Game ${i + 1}`, content_classification }));
  const text = games.map(({ id }) => `<@$${id}>`).join(", ");
  service.request.mockResolvedValueOnce({ status: 200, body: games });
  requestStatusGames(text);
  await vi.advanceTimersByTimeAsync(0);
  const filtered = [...Array(7).fill("unknown-game"), "Game 8", "Game 9"].join(", ");
  expect(statusGameText(text)).toBe(filtered);
  for (const nsfw_allowed of [true, null, undefined]) {
    emit("USER_UPDATE", { id: ME.id, nsfw_allowed });
    expect(statusGameText(text)).toBe(games.map((game) => game.name).join(", "));
  }
  emit("USER_UPDATE", { id: ME.id, nsfw_allowed: false });
  expect(statusGameText(text)).toBe(filtered);
});

test("batches overlapping statuses by 20 and deduplicates games still in flight", async () => {
  const ids = Array.from({ length: 21 }, (_, i) => String(i + 1));
  const tokens = ids.map((id) => `<@$${id}>`);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ id: "1", name: "One" }] });
  requestStatusGames(tokens.slice(0, 15).join(""));
  requestStatusGames(tokens.slice(10).join(""));
  await Promise.resolve();
  requestStatusGames(tokens.join(""));
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request.mock.calls).toEqual([
    ["GET", "/games", { game_ids: ids.slice(0, 20) }, undefined],
    ["GET", "/games", { game_ids: ["21"] }, undefined],
  ]);
  expect(statusGameText(tokens[0])).toBe("One");
});

test("failed games can be requested again after 15 seconds", async () => {
  service.request.mockResolvedValueOnce({ status: 503, body: { message: "Unavailable" } });
  requestStatusGames(token);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(14_999);
  requestStatusGames(token);
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).toHaveBeenCalledOnce();
  expect(statusGameText(token)).toBe("unknown-game");
  await vi.advanceTimersByTimeAsync(1);
  requestStatusGames(token);
  await vi.advanceTimersByTimeAsync(0);
  expect(statusGameText(token)).toBe("Celeste");
});

test("logout drops queued requests, late responses and cached labels even on re-login to the same account", async () => {
  requestStatusGames(token);
  emit("LOGOUT", null);
  requestStatusGames(token);
  login();
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).not.toHaveBeenCalled();

  service.request.mockResolvedValueOnce({ status: 200, body: [{ id: celeste, name: "Previous login" }] });
  requestStatusGames(token);
  await Promise.resolve();
  expect(service.request).toHaveBeenCalledOnce();
  emit("LOGOUT", null);
  login();
  await vi.advanceTimersByTimeAsync(0);
  expect(statusGameText(token)).toBe("unknown-game");
  requestStatusGames(token);
  await vi.advanceTimersByTimeAsync(0);
  expect(statusGameText(token)).toBe("Celeste");
  emit("LOGOUT", null);
  expect(statusGameText(token)).toBe("unknown-game");
});
