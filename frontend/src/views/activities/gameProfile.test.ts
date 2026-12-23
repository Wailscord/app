import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { resolveActivityGame, type GameProfilePrompt } from "./gameProfile";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (s: string) => s }));
const ready = { user: { id: "10", nsfw_allowed: false }, guilds: [], session_id: "gateway", auth_session_id_hash: "owner" };
const game = { id: "18446744073709551615", name: "Moonvale" };
const application = { id: "42", name: "Orbit", linked_games: [{ id: game.id, application: { ...game, type: 5 } }] };
const lookup = (target: Pick<GameProfilePrompt, "applicationId" | "gameId">, signal = new AbortController().signal) =>
  resolveActivityGame({ type: "gameProfile", requestId: "request", ...target }, () => signal.throwIfAborted(), signal);

beforeEach(() => emit("READY", ready));
afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

test("an application reference resolves through its linked game, never the first game in a response", async () => {
  request.mockResolvedValueOnce({ status: 200, body: [application] })
    .mockResolvedValueOnce({ status: 200, body: [{ id: application.id, name: "Other" }, game] });
  expect(await lookup({ applicationId: application.id })).toEqual(game);
  expect(request.mock.calls.map((call) => call.slice(0, 3))).toEqual([
    ["GET", "/applications/public", { application_ids: [application.id] }], ["GET", "/games", { game_ids: [game.id] }],
  ]);
});

test("type 5 applications are their own games, and unlinked applications are not", async () => {
  request.mockResolvedValueOnce({ status: 200, body: [{ ...game, type: 5 }] })
    .mockResolvedValueOnce({ status: 200, body: [game] })
    .mockResolvedValueOnce({ status: 200, body: [{ ...application, linked_games: [] }] });
  expect(await lookup({ applicationId: game.id })).toEqual(game);
  expect(await lookup({ applicationId: application.id })).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(3);
});

test("ambiguous, malformed and empty targets never trigger lookups", async () => {
  for (const target of [{}, { gameId: "0" }, { applicationId: "01" }, { gameId: "42", applicationId: "42" }]) {
    expect(await lookup(target)).toBeUndefined();
  }
  expect(request).not.toHaveBeenCalled();
});

test("a disabled, missing, substituted or now age-restricted game cannot reach the profile", async () => {
  emit("USER_UPDATE", { id: "10", nsfw_allowed: true });
  for (const body of [[], [{ ...game, id: "11" }], [{ ...game, game_flags: 3 }]]) {
    request.mockResolvedValueOnce({ status: 200, body });
    expect(await lookup({ gameId: game.id })).toBeUndefined();
  }
  request.mockImplementationOnce(() => {
    emit("USER_UPDATE", { id: "10", nsfw_allowed: false });
    return { status: 200, body: [{ ...game, content_classification: { developer_age_restricted: true } }] };
  });
  expect(await lookup({ gameId: game.id })).toBeUndefined();
});

test("dismissal before the application finishes prevents the second request", async () => {
  const controller = new AbortController();
  request.mockImplementationOnce(() => { controller.abort(); return { status: 200, body: [application] }; });
  await expect(lookup({ applicationId: application.id }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledTimes(1);
});

test("a reconnected session cannot open an old game response", async () => {
  request.mockImplementationOnce(() => { emit("READY", { ...ready, session_id: "other" }); return { status: 200, body: [game] }; });
  await expect(lookup({ gameId: game.id })).rejects.toMatchObject({ name: "AbortError" });
});
