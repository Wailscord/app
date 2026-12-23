import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { emit, getChannel } from "../index";
import { requestVoiceInfo, updateVoiceStatus } from "./voiceStatus";

const service = vi.hoisted(() => ({ gatewaySend: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));

const voice = { user_id: "1", channel_id: "11", guild_id: "10", session_id: "desktop" };
const joined = P.VIEW_CHANNEL | P.CONNECT | P.SET_VOICE_CHANNEL_STATUS;
const guild = {
  id: "10", owner_id: "2", joined_at: "2026-01-01T00:00:00Z",
  roles: [{ id: "10", permissions: String(joined) }],
  channels: [
    { id: "11", type: ChannelType.GUILD_VOICE, status: "Welcome", voice_start_time: 12 },
    { id: "12", type: ChannelType.GUILD_VOICE },
    { id: "13", type: ChannelType.GUILD_STAGE_VOICE },
  ],
  voice_states: [voice], members: [{ user_id: "1", roles: [] }],
  emojis: [{ id: "21", name: "wave" }, { id: "22", name: "locked", roles: ["23"] }],
};

beforeEach(() => {
  service.gatewaySend.mockReset().mockResolvedValue(undefined);
  service.request.mockReset().mockResolvedValue({ status: 204, body: null });
  emit("READY", { user: { id: "1" }, session_id: "desktop", guilds: [guild] });
});
afterEach(() => { emit("LOGOUT", null); });

test("fetches once per visible server per connection, including after a guild rejoins", () => {
  requestVoiceInfo("13");
  emit("CHANNEL_UPDATE", { id: "12", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: String(P.VIEW_CHANNEL) }] });
  requestVoiceInfo("12");
  expect(service.gatewaySend).not.toHaveBeenCalled();
  requestVoiceInfo("11");
  emit("CHANNEL_UPDATE", { id: "12", permission_overwrites: [] });
  requestVoiceInfo("12");
  emit("CONNECTION_CLOSED", null);
  requestVoiceInfo("11");
  expect(service.gatewaySend).toHaveBeenCalledExactlyOnceWith(43, { guild_id: "10", fields: ["status", "voice_start_time"] });
  emit("RESUMED", {});
  requestVoiceInfo("12");
  expect(service.gatewaySend).toHaveBeenCalledTimes(2);
  emit("GUILD_DELETE", { id: "10" });
  emit("GUILD_CREATE", guild);
  requestVoiceInfo("11");
  expect(service.gatewaySend).toHaveBeenCalledTimes(3);
});

test("bulk info replaces both fields, while individual updates cannot overwrite the other field or guild", () => {
  emit("CHANNEL_INFO", { guild_id: "10", channels: [{ id: "12", status: "Playing", voice_start_time: "14" }, { id: "13", status: "no" }] });
  expect(getChannel("11")).toMatchObject({ status: null, voice_start_time: null });
  expect(getChannel("13")?.status).toBeUndefined();
  emit("VOICE_CHANNEL_STATUS_UPDATE", { guild_id: "10", id: "12", status: null, voice_start_time: null });
  expect(getChannel("12")).toMatchObject({ status: null, voice_start_time: "14" });
  emit("VOICE_CHANNEL_START_TIME_UPDATE", { guild_id: "10", id: "12", voice_start_time: 0, status: "wrong field" });
  emit("VOICE_CHANNEL_STATUS_UPDATE", { guild_id: "20", id: "12", status: "wrong server" });
  expect(getChannel("12")).toMatchObject({ status: null, voice_start_time: 0 });
});

test("a late save cannot change another session's status or bypass revoked permissions", async () => {
  const save = () => updateVoiceStatus("11", { action: "set", status: "Hi" });
  emit("VOICE_STATE_UPDATE", { ...voice, session_id: "other" });
  await expect(save()).rejects.toThrow(/permission/i);
  emit("VOICE_STATE_UPDATE", voice);
  for (const bit of [P.VIEW_CHANNEL, P.CONNECT, P.SET_VOICE_CHANNEL_STATUS]) {
    emit("CHANNEL_UPDATE", { id: "11", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: String(bit) }] });
    await expect(save()).rejects.toThrow(/permission/i);
  }
  emit("CHANNEL_UPDATE", { id: "11", permission_overwrites: [] });
  emit("CONNECTION_CLOSED", null);
  await expect(save()).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
  emit("RESUMED", {});
  await save();
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PUT", "/channels/11/voice-status", null, { status: "Hi" });
  expect(getChannel("11")?.status).toBe("Welcome");
  emit("VOICE_CHANNEL_STATUS_UPDATE", { guild_id: "10", id: "11", status: "Hi" });
  expect(getChannel("11")?.status).toBe("Hi");
});

test("only a manager with both grants can clear a different channel, never replace its status", async () => {
  const clear = () => updateVoiceStatus("12", { action: "clear" });
  emit("VOICE_CHANNEL_STATUS_UPDATE", { guild_id: "10", id: "12", status: "Open" });
  emit("CHANNEL_UPDATE", { id: "12", permission_overwrites: [{ id: "10", type: 0, allow: String(P.MANAGE_CHANNELS), deny: "0" }] });
  await expect(clear()).rejects.toThrow(/permission/i);
  emit("GUILD_ROLE_UPDATE", { guild_id: "10", role: { id: "10", permissions: String(P.VIEW_CHANNEL | P.MANAGE_CHANNELS) } });
  await expect(updateVoiceStatus("12", { action: "set", status: "Changed" })).rejects.toThrow(/permission/i);
  await clear();
  emit("VOICE_CHANNEL_STATUS_UPDATE", { guild_id: "10", id: "12", status: null });
  await expect(clear()).rejects.toThrow(/permission/i);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PUT", "/channels/12/voice-status", null, { status: "" });
});

test("text limits and custom emoji access apply before the request, and API errors reach the editor", async () => {
  const save = (status: string) => updateVoiceStatus("11", { action: "set", status });
  await expect(save("x".repeat(501))).rejects.toThrow(/long/i);
  await expect(save("one\ntwo")).rejects.toThrow(/invalid input/i);
  await expect(save("<:locked:22>")).rejects.toThrow(/emoji/i);
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce({ status: 429, body: { message: "Try later" } });
  await expect(save("<:wave:21>")).rejects.toMatchObject({ status: 429, message: "Try later" });
  expect(getChannel("11")?.status).toBe("Welcome");
});
