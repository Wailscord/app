import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { getPublicActivity, loadApplication } from "@/stores/applications";
import { emit } from "@/stores/dispatcher";
import { Permissions } from "@/utils/permissions";
import { joinFrame } from "./frameJoin";

const state = vi.hoisted(() => ({ request: vi.fn(), prepare: vi.fn(), failed: vi.fn() }));
vi.mock("@/platform/native", () => ({
  isMock: false, AppService: { prepareActivityJoin: state.prepare, setLocation: vi.fn(async () => {}) },
  DiscordService: { request: state.request }, NativeEvents: { onConnection: () => vi.fn() }, proxied: (value: string) => value,
  errorText: (error: unknown) => String(error),
}));
vi.mock("./joinProblem", () => ({ activityFailed: state.failed }));

const party = { name: "Orbit", type: 0, application_id: "42", flags: 834, session_id: "peer", party: { id: "p", size: [1, 4] as [number, number] } };
const guild = {
  id: "100", name: "Study", owner_id: "2", joined_at: "2026-01-01T00:00:00Z",
  roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL) }], members: [{ user_id: "1", roles: [] }],
  channels: [{ id: "101", type: ChannelType.GUILD_APP, name: "orbit", application_id: "42" }],
};

async function join(fields: object, channelId?: string) {
  state.request.mockImplementation(async (_method: string, path: string) => {
    if (path === "/applications/public") return { status: 200, body: [{ id: "42", name: "Orbit", ...fields }] };
    if (path.endsWith("/metadata")) return { status: 200, body: { channel_id: channelId } };
    return { status: 200, body: [] };
  });
  await loadApplication("42", true);
  const app = getPublicActivity("42");
  if (!app) throw new Error("application missing");
  await joinFrame({ app, userId: "3", activity: party, party: true, current: () => true });
  return useMainActivityStore.getState().launch;
}

beforeEach(() => {
  emit("READY", { user: { id: "1", nsfw_allowed: true }, users: [{ id: "3", username: "Peer" }], auth_session_id_hash: "login", session_id: "here", guilds: [guild] });
  state.prepare.mockResolvedValue({ status: 200, body: null });
});
afterEach(() => { emit("LOGOUT", null); vi.clearAllMocks(); });

const main = { flags_new: "512", embedded_surfaces: [0] };
const project = { conjure_project_id: "7", flags_new: "0" };

test("the party is prepared before the app opens for the user", async () => {
  const launch = await join(main);
  expect(state.prepare).toHaveBeenCalledWith("1", "here", {
    target: { userId: "3", applicationId: "42", activitySessionId: "peer", partyId: "p" }, channelId: undefined, messageId: undefined });
  expect(launch).toMatchObject({ applicationId: "42", link: {} });
  expect(launch?.destination).toBeUndefined();
});

test("a server app opens in the channel where the host has it open", async () => {
  expect((await join({ ...project, embedded_surfaces: [1] }, "101"))?.destination).toMatchObject({ appChannel: true, channelId: "101", guildId: "100" });
});

test("a voice app whose host left voice has ended", async () => {
  expect(await join({ ...project, embedded_surfaces: [2] })).toBeNull();
  expect(state.failed).toHaveBeenCalledWith("This activity has ended");
  expect(state.prepare).not.toHaveBeenCalled();
});

test("an unknown session says the activity ended and opens nothing", async () => {
  state.prepare.mockResolvedValue({ status: 404, body: { code: 10020, message: "Unknown Session" } });
  expect(await join(main)).toBeNull();
  expect(state.failed).toHaveBeenCalledWith("This activity has ended");
});
