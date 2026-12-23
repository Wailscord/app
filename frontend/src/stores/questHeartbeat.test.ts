import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import type { RecognizedGame } from "@/platform/types";
import type { Quest, QuestStatus, QuestTaskType } from "@/views/quests/data";
import { useMainActivityStore, type MainActivityLaunch } from "./actions/mainActivity";
import { emit } from "./dispatcher";
import { installQuestHeartbeats, startQuestTimer, useQuestGames } from "./questHeartbeat";
import { useQuestStore } from "./quests";

const native = vi.hoisted(() => ({ request: vi.fn(), recognizedGames: vi.fn() }));
vi.mock("@/platform/native", async (original) => ({
  ...await original<object>(), DiscordService: { request: native.request, requestWithOptions: native.request }, AppService: { recognizedGames: native.recognizedGames },
}));

const game = "501", path = "applications/moonvale.app";
let running: RecognizedGame[], uninstall: () => void;
const beats = () => native.request.mock.calls.filter(([method]) => method === "POST").map(([, url, , body]) => [url, body]);
const playing = { application_id: game, terminal: false, executable_path: path };

function status(change: Partial<QuestStatus> = {}): QuestStatus {
  return { user_id: ME.id, quest_id: "9", enrolled_at: "2026-01-01T00:00:00Z", progress: {}, ...change };
}
function accept(type: QuestTaskType, user_status: QuestStatus | null = status(), features: number[] = []) {
  const quest: Quest = { id: "9", user_status, config: { id: "9", config_version: 2, starts_at: "2020-01-01T00:00:00Z", expires_at: "2099-01-01T00:00:00Z", features, assets: {},
    messages: { quest_name: "Moonvale", game_title: "Moonvale", game_publisher: "Studio" },
    task_config_v2: { join_operator: "or", tasks: { [type]: { type, target: 900, applications: [{ id: game }] } } } } };
  useQuestStore.setState({ loaded: true, eligible: new Set(["9"]), quests: new Map([["9", quest]]) });
}
function openActivity(open: boolean) {
  const launch: MainActivityLaunch = { requestId: 1, link: {}, applicationId: game, accountId: ME.id, sessionId: "s", epoch: 1 };
  useMainActivityStore.setState({ launch: open ? launch : null, ready: open });
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  running = [];
  native.recognizedGames.mockReset().mockImplementation(async () => running);
  native.request.mockReset().mockImplementation(async (method: string) => method === "POST" ? { status: 200, body: useQuestStore.getState().quests.get("9")?.user_status } : { status: 200, body: [] });
  emit("READY", { user: ME, guilds: [], session_id: "heartbeat" });
  uninstall = installQuestHeartbeats();
});
afterEach(() => { uninstall(); openActivity(false); emit("LOGOUT", {}); vi.useRealTimers(); });

test("no report leaves without a running registered game", async () => {
  accept("PLAY_ON_DESKTOP");
  await wait(120_000);
  expect(useQuestGames.getState()).toMatchObject({ checked: true, registered: new Set() });
  running = [{ id: "test.moonvale", gameId: game }];
  await wait(120_000);
  expect(useQuestGames.getState().registered).toEqual(new Set(["9"]));
  running = [{ id: "test.moonvale", gameId: "777", path }];
  await wait(120_000);
  expect(beats()).toEqual([]);
});

test("a running game reports every minute and ends with one terminal beat", async () => {
  accept("PLAY_ON_DESKTOP");
  running = [{ id: "test.moonvale", gameId: game, path }];
  await wait(5_000);
  expect(beats()).toEqual([["/quests/9/heartbeat", playing]]);
  expect(Object.keys(playing)).toEqual(Object.keys(beats()[0][1]));
  await wait(60_000);
  expect(beats()).toHaveLength(2);
  running = [{ id: "test.moonvale", gameId: game }];
  await wait(180_000);
  expect(beats().slice(2)).toEqual([["/quests/9/heartbeat", { terminal: true }]]);
});

test("the last report comes just after the target is reached", async () => {
  running = [{ id: "test.moonvale", gameId: game, path }];
  accept("PLAY_ON_DESKTOP", status({ progress: { PLAY_ON_DESKTOP: { event_name: "PLAY_ON_DESKTOP", value: 880 } } }));
  await wait(100);
  expect(beats()).toHaveLength(1);
  await wait(20_500);
  expect(beats()).toHaveLength(1);
  await wait(600);
  expect(beats()).toHaveLength(2);
});

test.each([
  ["completed", () => accept("PLAY_ON_DESKTOP", status({ completed_at: "2026-01-02T00:00:00Z" }))],
  ["abandoned", () => accept("PLAY_ON_DESKTOP", null)],
  ["signed out", () => emit("LOGOUT", {})],
  ["disconnected", () => emit("CONNECTION_CLOSED", {})],
])("a %s Quest stops at once without a terminal beat", async (_name, change) => {
  accept("PLAY_ON_DESKTOP");
  running = [{ id: "test.moonvale", gameId: game, path }];
  await wait(5_000);
  native.request.mockClear();
  change();
  await wait(300_000);
  expect(beats()).toEqual([]);
});

test("an open Activity reports its ID and nothing else", async () => {
  accept("PLAY_ACTIVITY");
  await wait(60_000);
  expect(beats()).toEqual([]);
  openActivity(true);
  await wait(60_000);
  expect(beats()).toEqual(Array(2).fill(["/quests/9/heartbeat", { application_id: game, terminal: false, executable_path: undefined }]));
  openActivity(false);
  await wait(60_000);
  expect(beats().at(-1)).toEqual(["/quests/9/heartbeat", { terminal: true }]);
  expect(beats()).toHaveLength(3);
});

test("a Quest with a manual start waits for its open Activity to begin", async () => {
  accept("PLAY_ACTIVITY", status(), [24]);
  await startQuestTimer("9");
  openActivity(true);
  await wait(120_000);
  expect(beats()).toEqual([]);
  await startQuestTimer("9");
  await wait(0);
  expect(beats()).toHaveLength(1);
});
