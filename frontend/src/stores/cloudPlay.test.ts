import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ApplicationRecord, GameRecord } from "@/discord/games";
import { launchMainActivity, useMainActivityStore } from "./actions/mainActivity";
import { getApplication, loadApplication } from "./applications";
import { cloudPlayApplication, cloudPlayTarget } from "./cloudPlay";
import { emit } from "./dispatcher";
import { useUserStore } from "./user";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (s: string) => s }));
const ready = { user: { id: "10", nsfw_allowed: false }, guilds: [], session_id: "gateway", country_code: "NL", auth_session_id_hash: "owner" };
const streaming: ApplicationRecord = { id: "42", name: "Orbit", bot: { id: "41" }, embedded_surfaces: [0], flags_new: "512" };
const links = [{ id: "30", type: 2 }, { id: "42", type: 3 }];
const game: GameRecord = { id: "20", name: "Moonvale", linked_applications: links };
const source: ApplicationRecord = { id: "30", name: game.name, linked_games: links.slice(1) };
async function record(app: ApplicationRecord) {
  request.mockResolvedValueOnce({ status: 200, body: [app] });
  return loadApplication(app.id, true);
}
beforeEach(() => emit("READY", ready));
afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

test("a direct MAIN demo with a bot wins over a linked game, even with high flags_new bits", async () => {
  const app = await record({ ...source, bot: { id: "31" }, embedded_surfaces: [0], flags_new: String((1n << 61n) | 2560n) });
  expect(cloudPlayApplication(source.id)).toBe(app);
  launchMainActivity(source.id, {}, undefined, source.id);
  expect(useMainActivityStore.getState().launch).toMatchObject({ applicationId: source.id, destination: undefined, link: {} });
});

test("only type 3 links qualify; clearing legacy flags selects the streaming application, never the official one", async () => {
  await record({ ...source, bot: { id: "31" }, embedded_surfaces: [0], flags: 2560, flags_new: "0" });
  const app = await record(streaming);
  expect(cloudPlayApplication(source.id)).toBe(app);
  expect(cloudPlayApplication(game)).toBe(app);
  expect(cloudPlayTarget({ ...game, linked_applications: links.slice(0, 1) })).toBeUndefined();
  launchMainActivity(source.id, {}, undefined, game);
  expect(useMainActivityStore.getState().launch).toBeNull();
  launchMainActivity(streaming.id, {}, undefined, game);
  expect(useMainActivityStore.getState().launch?.applicationId).toBe(streaming.id);
});

test("a nested preview cannot grant bot authority or overwrite a full streaming record", async () => {
  const preview = { ...streaming, bot: { id: "777" } };
  const linked_games = [{ type: 3, id: streaming.id, application: preview }];
  await record({ ...source, linked_games });
  expect(getApplication(streaming.id)?.bot?.id).toBe("777");
  expect(cloudPlayApplication(source.id)).toBeUndefined();
  const app = await record(streaming);
  await record({ ...source, id: "32", linked_games });
  expect(cloudPlayApplication(source.id)).toBe(app);
  expect(getApplication(streaming.id)?.bot?.id).toBe("41");
});

test.each(["source", "target"])("country restrictions on the %s apply only to Cloud Play and are checked again at review", async (side) => {
  const restricted = { blocked_locales: ["NL"], supported_locales: ["NL", "SK"] };
  await record({ ...source, embedded_activity_config: side === "source" ? restricted : {} });
  await record({ ...streaming, embedded_activity_config: side === "target" ? restricted : {} });
  useUserStore.setState({ countryCode: null });
  expect(cloudPlayApplication(source.id)?.id).toBe(streaming.id);
  useUserStore.setState({ countryCode: "SK" });
  expect(cloudPlayApplication(source.id)?.id).toBe(streaming.id);
  for (const countryCode of ["NL", "FR"]) {
    useUserStore.setState({ countryCode });
    expect(cloudPlayApplication(source.id)).toBeUndefined();
    launchMainActivity(streaming.id, {}, undefined, source.id);
    expect(useMainActivityStore.getState().launch).toBeNull();
  }
  expect(cloudPlayApplication(game)?.id).toBe(side === "source" ? streaming.id : undefined);
  launchMainActivity(streaming.id);
  expect(useMainActivityStore.getState().launch?.applicationId).toBe(streaming.id);
});

test.each([
  { bot: undefined }, { bot: { id: "0" } }, { embedded_surfaces: [5] },
  { embedded_activity_config: { supported_platforms: ["ios"] } },
  { embedded_activity_config: { requires_age_gate: true } },
  { content_classification: { developer_age_restricted: true } },
])("missing bot, surface, platform or age authority cannot open a cloud guest: %o", async (overrides) => {
  await record({ ...streaming, ...overrides });
  expect(cloudPlayApplication(game)).toBeUndefined();
  launchMainActivity(streaming.id, {}, undefined, game);
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("a late streaming lookup cannot cross into a replacement session", async () => {
  request.mockImplementationOnce(() => { emit("READY", { ...ready, session_id: "other" }); return { status: 200, body: [streaming] }; });
  await expect(loadApplication(streaming.id, true)).rejects.toMatchObject({ name: "AbortError" });
  expect(cloudPlayApplication(game)).toBeUndefined();
});
