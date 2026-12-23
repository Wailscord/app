import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { navigate } from "@/router";
import { emit, isSoundDisabled, mergeSettingsLocal, MESSAGE_SOUND, RING_SOUND, setNotificationSettings, useVoiceStateStore } from "@/stores";
import { setStreamerMode } from "@/views/settings/streamerMode";
import { Permissions } from "@/utils/permissions";
import { callURL, resumeCallUpdates, watchPrivateCall } from "./calls";
import { ringingChannel } from "./privateTarget";
import { respondToRing } from "./ringing";

const openURL = vi.hoisted(() => vi.fn(async (_url: string) => undefined));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: openURL } }));

vi.mock("@/platform/native", () => ({
  AppService: { setLocation: vi.fn(async () => undefined) },
  DiscordService: { gatewaySend: vi.fn(async () => undefined), stopRinging: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const send = vi.mocked(DiscordService.gatewaySend);
const decline = vi.mocked(DiscordService.stopRinging);
const rings = () => useVoiceStateStore.getState().rings;
const incoming = { channel_id: "10", message_id: "20", region: "london", ongoing_rings: { "1": {} } };
const dm = (id: string, recipient: string) => ({ id, type: ChannelType.DM, recipient_ids: [recipient] });

beforeEach(() => {
  vi.stubGlobal("localStorage", undefined);
  emit("READY", {
    user: { id: "1" }, users: [{ id: "2" }, { id: "3", bot: true }, { id: "4", system: true }, { id: "5" }],
    guilds: [{ id: "100", owner_id: "5", roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT) }], channels: [
      { id: "101", type: ChannelType.GUILD_VOICE }, { id: "102", type: ChannelType.GUILD_STAGE_VOICE },
      { id: "103", type: ChannelType.GUILD_TEXT },
    ] }],
    private_channels: [
      dm("10", "2"), dm("11", "3"), dm("12", "4"), dm("13", "1"), dm("14", "9"),
      { ...dm("15", "2"), is_message_request: true }, { ...dm("16", "2"), flags: 1 << 5 },
      { id: "17", type: ChannelType.GROUP_DM, recipient_ids: ["1", "2", "5"] }, dm("18?x=y", "2"),
    ],
  });
});

afterEach(() => {
  navigate("/channels/@me");
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test("only eligible human conversations have a browser target and receive call updates", () => {
  expect(callURL("10")).toBe("https://discord.com/channels/@me/10");
  expect(callURL("17")).toBe("https://discord.com/channels/@me/17");
  for (const id of ["11", "12", "13", "14", "15", "16", "18?x=y", "103"]) {
    expect(callURL(id)).toBeUndefined();
    watchPrivateCall(id);
  }
  emit("RELATIONSHIP_ADD", { id: "2", type: RelationshipType.BLOCKED });
  expect(callURL("10")).toBeUndefined();
  watchPrivateCall("10");
  expect(callURL("17")).toBeDefined();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "5" });
  expect(callURL("17")).toBeUndefined();
  watchPrivateCall("17");
  expect(send).not.toHaveBeenCalled();
});

test("declining silences just one conversation, even with repeated clicks and late updates", async () => {
  emit("CALL_CREATE", incoming);
  emit("CALL_CREATE", { ...incoming, channel_id: "17", message_id: "21" });
  const [first, group] = rings();
  await Promise.all([respondToRing(first, "decline"), respondToRing(first, "decline")]);
  emit("CALL_UPDATE", { ...incoming, region: "rotterdam" });
  expect(rings().filter(ringingChannel)).toEqual([group]);
  expect(decline.mock.calls).toEqual([["1", "10", "20"]]);
  expect(openURL).not.toHaveBeenCalled();
  emit("CALL_UPDATE", { channel_id: "10", ongoing_rings: {} });
  expect(rings()).toEqual([group]);
  emit("CALL_UPDATE", incoming);
  expect(rings().filter(ringingChannel)).toHaveLength(2);
});

test("browser handoff silences locally without declining or exposing ring data", async () => {
  emit("CALL_CREATE", { ...incoming, ongoing_rings: { "1": { token: "private" } } });
  const [ring] = rings();
  openURL.mockRejectedValueOnce(new Error("Cannot open browser"));
  await expect(respondToRing(ring, "browser")).rejects.toThrow("Cannot open browser");
  expect(rings().filter(ringingChannel)).toEqual([ring]);
  await respondToRing(ring, "browser");
  expect(openURL).toHaveBeenLastCalledWith("https://discord.com/channels/@me/10");
  expect(rings().filter(ringingChannel)).toEqual([]);
  expect(decline).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test("a failed action cannot restore the old alert over a replacement or a reconnect", async () => {
  emit("CALL_CREATE", incoming);
  const [old] = rings();
  decline.mockRejectedValueOnce(new Error("Network error"));
  const pending = respondToRing(old, "decline");
  emit("CALL_CREATE", { ...incoming, message_id: "25" });
  await pending;
  expect(rings().filter(ringingChannel).map((r) => r.messageId)).toEqual(["25"]);
  await respondToRing(old, "browser");
  const [replacement] = rings();
  emit("CONNECTION_CLOSED", null);
  await respondToRing(replacement, "decline");
  expect(decline).toHaveBeenCalledOnce();
  expect(openURL).not.toHaveBeenCalled();
  expect(rings()).toEqual([]);
});

test("a pending decline is no longer actionable after another device answers", async () => {
  emit("CALL_CREATE", incoming);
  const [ring] = rings();
  decline.mockRejectedValueOnce(new Error("Network error"));
  const pending = respondToRing(ring, "decline");
  emit("VOICE_STATE_UPDATE", { user_id: "1", channel_id: "10" });
  await pending;
  expect(rings()).toEqual([]);
  await respondToRing(ring, "browser");
  expect(openURL).not.toHaveBeenCalled();
});

test("the current privacy rules apply even if the call was already ringing", async () => {
  emit("CALL_CREATE", incoming);
  const [ring] = rings();
  expect(ringingChannel(ring)?.channel.id).toBe("10");
  mergeSettingsLocal({ status: { status: "dnd" } });
  expect(ringingChannel(ring)).toBeUndefined();
  mergeSettingsLocal({ status: { status: "online" }, notifications: { quietMode: true } });
  expect(ringingChannel(ring)).toBeUndefined();
  mergeSettingsLocal({ notifications: { quietMode: false } });
  expect(ringingChannel(ring)).toBeDefined();
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: [{ channel_id: "10", muted: true }] });
  expect(ringingChannel(ring)).toBeUndefined();
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: [] });
  expect(ringingChannel(ring)).toBeDefined();
  emit("RELATIONSHIP_ADD", { id: "2", type: RelationshipType.BLOCKED });
  await respondToRing(ring, "decline");
  expect(decline).not.toHaveBeenCalled();
  expect(ringingChannel(ring)).toBeUndefined();
});

test("muting the ringtone leaves messages audible and Streamer Mode can mute both", () => {
  setNotificationSettings({ disabledSounds: [RING_SOUND] });
  expect(isSoundDisabled(RING_SOUND)).toBe(true);
  expect(isSoundDisabled(MESSAGE_SOUND)).toBe(false);
  setNotificationSettings({ disabledSounds: [] });
  expect(isSoundDisabled(RING_SOUND)).toBe(false);
  setStreamerMode({ enabled: true });
  expect(isSoundDisabled(RING_SOUND)).toBe(true);
  expect(isSoundDisabled(MESSAGE_SOUND)).toBe(true);
  setStreamerMode({ disableSounds: false });
  expect(isSoundDisabled(RING_SOUND)).toBe(false);
});

test("voice and stage handoffs follow both view and connect permission changes", () => {
  expect(callURL("101")).toBe("https://discord.com/channels/100/101");
  expect(callURL("102")).toBe("https://discord.com/channels/100/102");
  for (const permission of [Permissions.CONNECT, Permissions.VIEW_CHANNEL]) {
    emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "1", type: 1, deny: String(permission), allow: "0" }] });
    expect(callURL("101")).toBeUndefined();
  }
  watchPrivateCall("102");
  expect(send).not.toHaveBeenCalled();
  emit("GUILD_DELETE", { id: "100", unavailable: true });
  expect(callURL("102")).toBeUndefined();
});

test("resume requests the visible conversation once and never joins or rings it", () => {
  navigate("/channels/@me/10");
  watchPrivateCall("10");
  watchPrivateCall("10");
  emit("CONNECTION_CLOSED", null);
  navigate("/channels/@me/17");
  watchPrivateCall("17");
  expect(send.mock.calls).toEqual([[13, { channel_id: "10" }]]);
  resumeCallUpdates();
  watchPrivateCall("17");
  emit("CONNECTION_CLOSED", null);
  emit("CHANNEL_DELETE", { id: "17" });
  resumeCallUpdates();
  expect(send.mock.calls).toEqual([[13, { channel_id: "10" }], [13, { channel_id: "17" }]]);
});
