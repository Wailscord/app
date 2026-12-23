import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { changeStageVoice, endStage, getVisibleStage, saveStage } from "./stage";
import { getStage, stageRole } from "../stage";
import { getVoiceState } from "../voiceState";
import { endEvent } from "./eventLifecycle";
import { Active, Voice } from "../events";

const { request, requestWithOptions, prompt } = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), prompt: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: { request, requestWithOptions }, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const stage = { id: "300", guild_id: "100", channel_id: "200", topic: "Town hall", privacy_level: 2 };
const moderator = Permissions.MUTE_MEMBERS | Permissions.MANAGE_CHANNELS | Permissions.MOVE_MEMBERS;
const raised = "2026-03-05T00:00:00Z";
function join(permissions: bigint, ageGate = 0, live = true) {
  request.mockResolvedValue({ status: 204 });
  emit("READY", {
    user: { id: "1" }, regional_feature_config: { age_gated_features: ageGate },
    guilds: [{
      id: "100", owner_id: "9", channels: [{ type: ChannelType.GUILD_STAGE_VOICE, id: "200" }],
      roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT | permissions) }],
      stage_instances: live ? [stage] : [],
    }],
  });
}
function voice(user_id: string, suppress: boolean, request_to_speak_timestamp: string | null = null) {
  emit("VOICE_STATE_UPDATE", { guild_id: "100", channel_id: "200", user_id, suppress, request_to_speak_timestamp });
  const state = getVoiceState("100", user_id);
  assert.isDefined(state);
  return state;
}
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
  requestWithOptions.mockReset();
  prompt.mockReset();
});

test.each(["Stage", "voice event"])("ending a %s cannot end its replacement after MFA", async kind => {
  const event = { id: "301", guild_id: "100", channel_id: "201", entity_type: Voice, status: Active, name: "Gathering",
    scheduled_start_time: "2035-02-01T10:00:00Z", scheduled_end_time: null };
  emit("READY", { user: { id: "1" }, guilds: [{ id: "100", owner_id: "1", stage_instances: [stage], guild_scheduled_events: [event],
    channels: [{ type: ChannelType.GUILD_STAGE_VOICE, id: "200" }, { type: ChannelType.GUILD_VOICE, id: "201" }] }] });
  request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "offline", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (challenge, verify) => {
    if (kind === "Stage") emit("STAGE_INSTANCE_CREATE", { ...stage, id: "302" });
    else emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...event, scheduled_start_time: "2035-02-08T10:00:00Z" });
    return verify({ ticket: challenge.ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(kind === "Stage" ? endStage(stage) : endEvent(event)).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(requestWithOptions).not.toHaveBeenCalled();
});

test("Stage inspection follows edits but not a replacement or an ended Stage", () => {
  join(0n);
  const current = () => getVisibleStage("200", "300", "1");
  expect(current()).toEqual(stage);
  emit("STAGE_INSTANCE_UPDATE", { ...stage, topic: "New topic" });
  expect(current()?.topic).toBe("New topic");
  emit("STAGE_INSTANCE_CREATE", { ...stage, id: "301" });
  expect(current()).toBeUndefined();
  emit("STAGE_INSTANCE_DELETE", stage);
  expect(getVisibleStage("200", "301", "1")?.id).toBe("301");
  emit("STAGE_INSTANCE_DELETE", { ...stage, id: "301" });
  expect(getVisibleStage("200", "301", "1")).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
});

test("Stage inspection needs visibility but not Connect and stays bound to the opening account", () => {
  const current = () => getVisibleStage("200", "300", "1");
  const ready = (accountId: string, permission = Permissions.VIEW_CHANNEL, flags = 0) => emit("READY", {
    user: { id: accountId },
    guilds: [{
      id: "100", owner_id: "9", channels: [{ type: ChannelType.GUILD_STAGE_VOICE, id: "200", flags }],
      roles: [{ id: "100", permissions: String(permission) }], stage_instances: [stage],
    }],
  });
  ready("1");
  expect(current()).toEqual(stage);
  ready("1", Permissions.CONNECT);
  expect(current()).toBeUndefined();
  ready("1", Permissions.VIEW_CHANNEL, 1 << 9);
  expect(current()).toBeUndefined();
  ready("2");
  expect(current()).toBeUndefined();
  expect(getVisibleStage("200", "300", "2")).toEqual(stage);
});

test("an invite is not permission to transmit until the gateway confirms acceptance", async () => {
  join(0n);
  const audience = voice("1", true);
  await expect(changeStageVoice(stage, audience, "request")).rejects.toThrow();
  await expect(changeStageVoice(stage, audience, "switch")).rejects.toThrow();
  const invite = voice("1", false, raised);
  await changeStageVoice(stage, invite, "accept");
  expect(request.mock.calls).toEqual([["PATCH", "/guilds/100/voice-states/@me", null,
    { channel_id: "200", suppress: false, request_to_speak_timestamp: null }]]);
  expect(getVoiceState("100", "1")).toBe(invite);
  expect(stageRole(invite)).toBe("invited");
  const speaker = voice("1", false);
  expect(stageRole(speaker)).toBe("speaker");
  await expect(changeStageVoice(stage, invite, "decline")).rejects.toThrow();
  await changeStageVoice(stage, speaker, "return");
  expect(request.mock.calls.at(-1)?.[3]).toEqual({ channel_id: "200", suppress: true, self_video: false, self_stream: false });
});

test("age restrictions block speaking but never block lowering a hand or declining", async () => {
  join(Permissions.REQUEST_TO_SPEAK | moderator, 128);
  const audience = voice("1", true);
  await expect(changeStageVoice(stage, audience, "request")).rejects.toThrow();
  await expect(changeStageVoice(stage, audience, "switch")).rejects.toThrow();
  await changeStageVoice(stage, voice("1", true, raised), "cancel");
  const invite = voice("1", false, raised);
  await expect(changeStageVoice(stage, invite, "accept")).rejects.toThrow();
  await changeStageVoice(stage, invite, "decline");
  expect(request.mock.calls.map((call) => call[3])).toEqual([
    { channel_id: "200", request_to_speak_timestamp: null },
    { channel_id: "200", suppress: true, request_to_speak_timestamp: null },
  ]);
  emit("USER_UPDATE", { id: "1", age_verification_status: 4 });
  await changeStageVoice(stage, voice("1", true), "request");
  expect(request.mock.calls.at(-1)?.[3]).toMatchObject({ request_to_speak_timestamp: expect.stringMatching(/Z$/) });
});

test("request approval preserves the raised hand timestamp and cannot target a moved member", async () => {
  join(moderator);
  voice("1", true);
  const requester = voice("2", true, raised);
  await changeStageVoice(stage, requester, "invite");
  expect(request.mock.calls[0]).toEqual(["PATCH", "/guilds/100/voice-states/2", null, { channel_id: "200", suppress: false }]);
  emit("VOICE_STATE_UPDATE", { ...requester, channel_id: "201" });
  await expect(changeStageVoice(stage, requester, "dismiss")).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});

test("partial moderator permissions cannot create, end, or invite", async () => {
  join(moderator & ~Permissions.MOVE_MEMBERS);
  voice("1", true);
  await expect(changeStageVoice(stage, voice("2", true), "invite")).rejects.toThrow();
  await expect(endStage(stage)).rejects.toThrow();
  emit("STAGE_INSTANCE_DELETE", stage);
  await expect(saveStage("200", undefined, "Test", false)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("a delayed end or update cannot remove the next Stage in the same channel", async () => {
  join(moderator);
  const ending = endStage(stage);
  const replacement = { ...stage, id: "301", topic: "Next event" };
  emit("STAGE_INSTANCE_CREATE", replacement);
  emit("STAGE_INSTANCE_UPDATE", stage);
  await ending;
  expect(getStage("200")).toEqual(replacement);
  await expect(endStage(stage)).rejects.toThrow();
  emit("GUILD_CREATE", { id: "100", stage_instances: [] });
  expect(getStage("200")).toBeUndefined();
});

test("creation cannot resurrect an ended Stage or write through a new session", async () => {
  join(moderator, 0, false);
  request.mockResolvedValue({ status: 200, body: stage });
  const saving = saveStage("200", undefined, " Town hall ", false);
  emit("STAGE_INSTANCE_CREATE", stage);
  emit("STAGE_INSTANCE_DELETE", stage);
  await saving;
  expect(getStage("200")).toBeUndefined();
  const stale = saveStage("200", undefined, "Town hall", false);
  emit("LOGOUT", null);
  await expect(stale).rejects.toMatchObject({ name: "AbortError" });
  expect(getStage("200")).toBeUndefined();
});
