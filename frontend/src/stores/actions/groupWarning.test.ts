import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { emit } from "../dispatcher";
import { select } from "../selected";
import { acknowledgeVoicePeers, needsVoiceWarning } from "../sharedSpaces";
import { reviewSelectedGroup } from "./groupWarning";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const group: Channel = { id: "41", type: ChannelType.GROUP_DM, recipient_ids: ["21", "22", "23"], owner_id: "21" };
const ack = ["POST", "/channels/41/blocked-user-warning-dismissal", null, undefined];
const leave = ["DELETE", "/channels/41", { silent: ["true"] }, undefined];
function ready(account = "10") {
  emit("READY", { user: { id: account }, guilds: [], session_id: "gateway", auth_session_id_hash: "account",
    private_channels: [group, { ...group, id: "42" }, { ...group, id: "43", type: ChannelType.DM },
      { ...group, id: "44", blocked_user_warning_dismissed: true }],
    relationships: [{ id: "21", type: 2 }, { id: "22", type: 1, user_ignored: true }], users: [] });
  select(null, group.id);
}
function review(id = group.id, mounted = () => true) {
  const result = reviewSelectedGroup(id, mounted);
  if (!result) throw new Error("Expected a warning");
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  service.request.mockResolvedValue({ status: 204 });
  ready();
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

test("only a selected group with unacknowledged, restricted recipients prompts", () => {
  expect([...review().peers]).toEqual([["21", "blocked"], ["22", "ignored"]]);
  expect(reviewSelectedGroup("42", () => true)).toBeUndefined();
  for (const id of ["43", "44"]) {
    select(null, id);
    expect(reviewSelectedGroup(id, () => true)).toBeUndefined();
  }
  select(null, group.id);
  emit("CHANNEL_UPDATE", { id: group.id, recipient_ids: ["23"] });
  expect(reviewSelectedGroup(group.id, () => true)).toBeUndefined();
  expect(service.request).not.toHaveBeenCalled();
});

test("dismissal survives reload for exactly three days without muting voice or another account or group", async () => {
  service.request.mockResolvedValueOnce({ status: 503, body: {} });
  const now = Date.now(), period = 72 * 3_600_000;
  const warning = review();
  await warning.decide("stay");
  await warning.decide("leave");
  expect(service.request.mock.calls).toEqual([ack]);
  expect(needsVoiceWarning(["21"])).toBe(true);
  acknowledgeVoicePeers(["21", "22"]);
  select(null, "42");
  expect(review("42").peers.get("21")).toBe("blocked");
  ready("11");
  expect(review().peers.get("22")).toBe("ignored");
  ready();
  vi.setSystemTime(now + period - 1);
  expect(reviewSelectedGroup(group.id, () => true)).toBeUndefined();
  vi.setSystemTime(now + period);
  expect(review().peers.size).toBe(2);
});

test("only an explicit leave sends one silent delete, even with repeated clicks or a failed acknowledgement", async () => {
  service.request.mockResolvedValueOnce({ status: 403, body: {} });
  const warning = review();
  emit("CHANNEL_UPDATE", { id: group.id, last_message_id: "77" });
  await Promise.all([warning.decide("leave"), warning.decide("leave")]);
  expect(service.request.mock.calls).toEqual([ack, leave]);
});

test.each(["recipient", "restriction", "ownership", "selection", "ack", "deletion", "gateway", "auth", "account", "close"])(
  "a change of %s invalidates an open review before any request", async (reason) => {
    let mounted = true;
    const warning = review(group.id, () => mounted);
    switch (reason) {
      case "recipient": emit("CHANNEL_RECIPIENT_REMOVE", { channel_id: group.id, user: { id: "23" } }); break;
      case "restriction": emit("RELATIONSHIP_ADD", { id: "22", type: 2 }); break;
      case "ownership": emit("CHANNEL_UPDATE", { id: group.id, owner_id: "10" }); break;
      case "selection": select(null, "42"); break;
      case "ack": emit("CHANNEL_UPDATE", { id: group.id, blocked_user_warning_dismissed: true }); break;
      case "deletion": emit("CHANNEL_DELETE", { id: group.id }); break;
      case "gateway": emit("CONNECTION_CLOSED", null); break;
      case "auth": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "fresh" }); break;
      case "account": ready("11"); break;
      case "close": mounted = false; break;
    }
    await expect(warning.decide("leave")).rejects.toMatchObject({ name: "AbortError" });
    expect(service.request).not.toHaveBeenCalled();
  });

test("a group replacement during step-up prevents sending the silent delete with proof", async () => {
  service.request.mockResolvedValueOnce({ status: 204 })
    .mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "session", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (challenge, verify) => {
    emit("CHANNEL_UPDATE", { id: group.id, recipient_ids: ["21", "22", "24"] });
    return verify({ ticket: challenge.ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(review().decide("leave")).rejects.toThrow();
  expect(service.request.mock.calls).toEqual([ack, leave]);
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});
