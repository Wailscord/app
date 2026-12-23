import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { emit } from "@/stores";
import { Active, Completed, getGuildEvent, Scheduled, Voice, type ScheduledEvent } from "@/stores/events";
import { Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { leaveVoice, startVoice, useLiveVoice, type LiveCall } from "./liveVoice";
import { confirmDisconnect, requestDisconnect } from "./voiceDisconnect";
import { getStage } from "@/stores/stage";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/extensions/registry", () => ({ showToast: vi.fn() }));
vi.mock("@/platform/native", () => ({
  isMock: false,
  proxied: (url: string) => url,
  AppService: { setLocation: vi.fn(async () => undefined) },
  DiscordService: {
    request, joinVoice: async () => "voice", leaveVoice: async () => undefined,
    exchangeVoice: async () => ({ phase: "connected", canSpeak: true, canHear: true, requiresPTT: false }),
  },
}));
vi.mock("./voiceCodec", () => ({ openVoiceAudio: async () => ({ setEnabled: vi.fn(), listen: vi.fn(), resetInputDetection: vi.fn(), drain: () => [] }) }));

const channel = { id: "22", type: ChannelType.GUILD_VOICE, guild_id: "11" } as const;
const stageRoom = { id: "33", type: ChannelType.GUILD_STAGE_VOICE, guild_id: "11" } as const;
const stage = { id: "66", guild_id: "11", channel_id: stageRoom.id, topic: "Q&A", privacy_level: 2 };
const speaker = { guild_id: "11", channel_id: stageRoom.id, user_id: "1", session_id: "local", suppress: false };
const event: ScheduledEvent = {
  id: "44", name: "Planning", status: Active, creator_id: "1", guild_id: channel.guild_id, channel_id: channel.id,
  entity_type: Voice, scheduled_start_time: "2035-02-01T10:00:00Z", scheduled_end_time: null,
};
const peer = { guild_id: channel.guild_id, channel_id: channel.id, user_id: "2" };
const active = () => useLiveVoice.getState().call;

async function join(room: Channel = channel) {
  const onStage = room.type === ChannelType.GUILD_STAGE_VOICE;
  startVoice(room, onStage ? "stage" : "join", { stageId: onStage ? stage.id : undefined });
  await vi.advanceTimersByTimeAsync(0);
  if (onStage) emit("VOICE_STATE_UPDATE", speaker);
  const joined = active();
  if (!joined) throw new Error("Voice join failed");
  return joined;
}

function prompt(call: LiveCall) {
  const pending = requestDisconnect(call);
  if (!pending) throw new Error("Expected a disconnect prompt");
  return pending;
}

function deny(id: string, permission: bigint) {
  emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: [{ id, type: 1, allow: "0", deny: String(permission) }] });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", undefined);
  request.mockResolvedValue({ status: 200, body: { ...event, status: Completed } });
  const permissions = Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.CREATE_EVENTS;
  emit("READY", { session_id: "local", user: { id: "1", age_verification_status: 4 },
    regional_feature_config: { age_gated_features: 128 }, guilds: [{ id: channel.guild_id, owner_id: "3",
    roles: [{ id: channel.guild_id, permissions: String(permissions) }, { id: "77", permissions: String(STAGE_MODERATOR) }],
    channels: [channel, stageRoom], guild_scheduled_events: [event], stage_instances: [stage] }] });
  emit("GUILD_MEMBER_UPDATE", { guild_id: channel.guild_id, user_id: "1", roles: ["77"] });
});

afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("an ordinary listener with voice access keeps the event running without a prompt", async () => {
  const call = await join();
  emit("VOICE_STATE_UPDATE", peer);
  expect(requestDisconnect(call)).toBeUndefined();
  expect(active()).toBeNull();
  expect(getGuildEvent(event.guild_id, event.id)?.status).toBe(Active);
  expect(request).not.toHaveBeenCalled();
});

test.each([{ creator_id: "2" }, { status: Scheduled }])("leaving without a manageable live event disconnects directly: %o", async (patch) => {
  const call = await join();
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...event, ...patch });
  expect(requestDisconnect(call)).toBeUndefined();
  expect(active()).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

test.each([Permissions.CONNECT, Permissions.VIEW_CHANNEL])("a listener denied %s does not prevent the creator from choosing disconnect only", async (bit) => {
  const call = await join();
  emit("VOICE_STATE_UPDATE", { ...peer, user_id: "1" });
  emit("VOICE_STATE_UPDATE", peer);
  deny(peer.user_id, bit);
  const pending = prompt(call);
  expect(active()).toBe(call);
  await confirmDisconnect(pending, false);
  expect(active()).toBeNull();
  expect(getGuildEvent(event.guild_id, event.id)?.status).toBe(Active);
  expect(request).not.toHaveBeenCalled();
});

test("a manager can end another user's event and disconnect after it completes", async () => {
  const call = await join();
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...event, creator_id: "2" });
  emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: [
    { id: channel.guild_id, type: 0, allow: String(Permissions.MANAGE_EVENTS), deny: "0" },
  ] });
  const pending = prompt(call);
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { guild_id: event.guild_id, id: event.id, user_count: 7 });
  const ending = confirmDisconnect(pending, true);
  expect(active()).toBe(call);
  await ending;
  expect(getGuildEvent(event.guild_id, event.id)).toBeUndefined();
  expect(active()).toBeNull();
});

test.each<[string, () => void]>([
  ["another listener joins", () => emit("VOICE_STATE_UPDATE", peer)],
  ["the creator loses connect access", () => deny("1", Permissions.CONNECT)],
  ["the creator loses event rights", () => deny("1", Permissions.CREATE_EVENTS)],
  ["the occurrence changes", () => emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...event, scheduled_start_time: "2035-02-08T10:00:00Z" })],
  ["the event changes privacy level", () => emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...event, privacy_level: 1 })],
  ["a different event starts", () => {
    emit("GUILD_SCHEDULED_EVENT_DELETE", event);
    emit("GUILD_SCHEDULED_EVENT_CREATE", { ...event, id: "55" });
  }],
])("neither old choice takes effect when %s", async (_, change) => {
  const call = await join();
  const pending = prompt(call);
  change();
  await confirmDisconnect(pending, false);
  await confirmDisconnect(pending, true);
  expect(active()).toBe(call);
  expect(request).not.toHaveBeenCalled();
});

test("when ending the event fails, the caller can still disconnect without ending it", async () => {
  const call = await join();
  const pending = prompt(call);
  request.mockResolvedValueOnce({ status: 403, body: { message: "Cannot end event" } });
  await expect(confirmDisconnect(pending, true)).rejects.toThrow("Cannot end event");
  expect(active()).toBe(call);
  expect(getGuildEvent(event.guild_id, event.id)?.status).toBe(Active);
  await confirmDisconnect(pending, false);
  expect(active()).toBeNull();
});

test("a prompt from an earlier connection cannot end the event after rejoining the same channel", async () => {
  const pending = prompt(await join());
  leaveVoice();
  const replacement = await join();
  await confirmDisconnect(pending, true);
  expect(active()).toBe(replacement);
  expect(request).not.toHaveBeenCalled();
});

test("a late completion cannot hang up a replacement call in the same channel", async () => {
  const ending = confirmDisconnect(prompt(await join()), true);
  leaveVoice();
  const replacement = await join();
  await ending;
  expect(getGuildEvent(event.guild_id, event.id)).toBeUndefined();
  expect(active()).toBe(replacement);
});

test("the last moderator on stage can end it without a scheduled event, even with other speakers and audience moderators", async () => {
  const call = await join(stageRoom);
  emit("VOICE_STATE_UPDATE", { ...speaker, user_id: "2" });
  emit("VOICE_STATE_UPDATE", { ...speaker, user_id: "3", suppress: true });
  request.mockResolvedValueOnce({ status: 204 });
  await confirmDisconnect(prompt(call), true);
  expect(getStage(stageRoom.id)).toBeUndefined();
  expect(active()).toBeNull();
});

test("quiet disconnect leaves the Stage live", async () => {
  const call = await join(stageRoom);
  await confirmDisconnect(prompt(call), false);
  expect(active()).toBeNull();
  expect(getStage(stageRoom.id)).toEqual(stage);
  expect(request).not.toHaveBeenCalled();
});

test.each<[string, () => void]>([
  ["a second moderator takes the stage", () => emit("VOICE_STATE_UPDATE", { ...speaker, user_id: "3" })],
  ["the speaker becomes age restricted", () => emit("USER_UPDATE", { id: "1", age_verification_status: 2 })],
  ["the last moderator returns to the audience", () => emit("VOICE_STATE_UPDATE", { ...speaker, suppress: true })],
  ["the speaker loses moderator rights", () => emit("GUILD_MEMBER_UPDATE", { guild_id: "11", user_id: "1", roles: [] })],
])("the Stage prompt expires and disconnect becomes immediate when %s", async (_, change) => {
  const call = await join(stageRoom);
  const pending = prompt(call);
  change();
  await confirmDisconnect(pending, true);
  expect(active()).toBe(call);
  expect(requestDisconnect(call)).toBeUndefined();
  expect(active()).toBeNull();
  expect(getStage(stageRoom.id)).toEqual(stage);
  expect(request).not.toHaveBeenCalled();
});
