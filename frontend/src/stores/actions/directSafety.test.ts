import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type ChannelSafetyWarning } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { select } from "../selected";
import { isChannelMuted } from "../userGuildSettings";
import { reviewDMAlert, safetyAlerts, safetyMessage, showSafetySetting, type SafetySurface } from "./directSafety";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const now = Date.UTC(2026, 11, 1);
const stranger = { id: "stranger", type: 1 };
const takeover = { id: "takeover", type: 2 };
const banner = { id: "banner", type: 3 };
const stolen = { id: "stolen", type: 4 };
const ack = ["POST", "/channels/41/safety-warnings/ack", null, { warning_ids: ["banner"] }];
const sender = { id: "21", username: "peer" };
const date = (delta: number) => new Date(now + delta).toISOString();
function ready(warnings: ChannelSafetyWarning[], { adult = false, staff = false, prescan = true, forced = false, enabled = true } = {}) {
  const assignments = [[murmurhash3("2026-04-inappropriate-conversations-prescan"), Number(prescan)],
    [murmurhash3("2026-04-inappropriate-conversations-default-on"), Number(forced)]];
  emit("READY", { user: { id: "10", nsfw_allowed: adult, flags: Number(staff) }, guilds: [], session_id: "gateway", auth_session_id_hash: "account",
    private_channels: [{ id: "41", type: ChannelType.DM, recipient_ids: [sender.id], safety_warnings: warnings }],
    user_settings: { privacy: { inappropriateConversationWarnings: { value: enabled } } }, users: [sender], relationships: [],
    apex_experiments: { assignments: { 1: { "10": { assignments } } } } });
  select(null, "41");
  return alerts();
}
function alerts() {
  const channel = getChannel("41");
  if (!channel) throw new Error("Expected a selected DM");
  return safetyAlerts(channel);
}
function review(surface: SafetySurface = "banner", mounted = () => true) {
  const warning = alerts()[surface];
  if (!warning) throw new Error("Expected a safety alert");
  return reviewDMAlert("41", sender.id, surface, warning, mounted);
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  service.request.mockResolvedValue({ status: 204 });
  service.requestWithOptions.mockResolvedValue({ status: 204 });
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

test("stranger warnings preempt stolen-account warnings until expiry for eligible recipients only", () => {
  expect(ready([stolen, stranger], { adult: true }).banner?.id).toBe("stolen");
  expect(ready([stolen, stranger], { adult: true, staff: true }).banner?.id).toBe("stranger");
  expect(ready([stolen, { ...stranger, expiry: date(100) }])).toMatchObject({ banner: stranger, next: now + 100 });
  vi.advanceTimersByTime(100);
  expect(alerts().banner?.id).toBe("stolen");
  expect(ready([{ ...stranger, expiry: "bad" }]).banner).toBeUndefined();
});

test("conversation history suppresses generic warnings; the rollout cannot override a takeover opt-out", () => {
  expect(ready([stolen, stranger, banner], { prescan: false }).banner).toBeUndefined();
  expect(showSafetySetting()).toBe(false);
  expect(ready([stolen, banner], { enabled: false }).banner).toBeUndefined();
  expect(showSafetySetting()).toBe(true);
  expect(ready([banner], { enabled: false, forced: true }).banner?.id).toBe("banner");
  expect(showSafetySetting()).toBe(false);
  expect(ready([takeover], { enabled: false, forced: true }).takeover).toBeUndefined();
  expect(ready([takeover, banner]).takeover?.id).toBe("takeover");
  expect(alerts().banner).toBeUndefined();
  expect(ready([takeover, { ...takeover, id: "duplicate" }]).takeover).toBeUndefined();
  expect(ready([banner], { adult: true, forced: true }).banner).toBeUndefined();
});

test.each([[takeover, 1], [banner, 12]] as const)("dismissed %j opens tools and delays the next reminder by %i hours", (previous, hours) => {
  const repeat = { ...banner, id: "repeat" };
  ready([{ ...previous, dismiss_timestamp: date(0) }, repeat]);
  expect(alerts()).toMatchObject({ tools: previous, initial: true, next: now + 5000 });
  expect(alerts().banner).toBeUndefined();
  vi.advanceTimersByTime(5000);
  expect(alerts().initial).toBeUndefined();
  expect(alerts().next).toBe(now + hours * 3_600_000);
  vi.advanceTimersByTime(hours * 3_600_000 - 5001);
  expect(alerts().nudge).toBeUndefined();
  vi.advanceTimersByTime(1);
  expect(alerts().nudge).toEqual(repeat);
});

test("an acknowledged repeat selects the most recent pending tier one without disclosing any other alert", async () => {
  ready([{ ...takeover, id: "past", dismiss_timestamp: date(-3_600_000) }, banner, takeover, { ...takeover, id: "new" }]);
  await review("nudge").dismiss();
  expect(service.request.mock.calls).toEqual([["POST", "/channels/41/safety-warnings/ack", null, { warning_ids: ["new"] }]]);
  expect(alerts().initial).toBeUndefined();
});

test("opening tools on a nudge survives its acknowledgement but not removal of the alert under review", async () => {
  ready([{ ...banner, id: "past", dismiss_timestamp: date(-12 * 3_600_000) }, banner]);
  const tools = review("tools");
  await review("nudge").dismiss();
  expect(alerts().tools?.id).toBe("banner");
  expect(alerts().initial).toBeUndefined();
  expect(tools.current()).toBe(true);
  emit("CHANNEL_UPDATE", { id: "41", safety_warnings: [{ ...banner, dismiss_timestamp: date(0) }] });
  expect(tools.current()).toBe(false);
});

test("a partial DM update never transfers the original recipient's alert to another person", () => {
  ready([takeover]);
  emit("CHANNEL_UPDATE", { id: "41", recipient_ids: [sender.id], last_message_id: "77" });
  expect(alerts().takeover).toEqual(takeover);
  emit("CHANNEL_UPDATE", { id: "41", recipients: [{ id: "22", username: "new" }] });
  expect(alerts().takeover).toBeUndefined();
  expect(getChannel("41")?.safety_warnings).toBeUndefined();
});
test("failure leaves the prompt retryable; duplicate clicks only dismiss that alert once", async () => {
  ready([banner, stranger]);
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "private" } });
  const panel = review();
  await expect(panel.dismiss()).rejects.toThrow();
  expect(alerts().banner?.id).toBe("banner");
  await Promise.all([panel.dismiss(), panel.dismiss()]);
  expect(service.request.mock.calls).toEqual([ack, ack]);
  expect(alerts().tools?.id).toBe("banner");
  expect(getChannel("41")?.safety_warnings?.[1]).toEqual(stranger);
  await review("tools").falsePositive();
  expect(service.request.mock.calls.at(-1)).toEqual(["POST", "/channels/41/safety-warning/report-false-positive", null, undefined]);
});

test("helpfulness is local only; stolen-account mute is scoped to the current DM", async () => {
  ready([stolen]);
  const panel = review();
  panel.vote(0);
  expect(alerts().banner?.feedback_type).toBe(0);
  panel.vote(1);
  expect(alerts().banner?.feedback_type).toBe(1);
  expect(service.request).not.toHaveBeenCalled();
  await panel.mute();
  expect(service.request.mock.calls).toEqual([["PATCH", "/users/@me/guilds/@me/settings", null, { channel_overrides: { "41": { muted: true } } }]]);
  expect(isChannelMuted(null, "41")).toBe(true);
  expect(isChannelMuted(null, "42")).toBe(false);
});

test.each(["recipient", "restriction", "spam", "request", "selection", "replaced", "expired", "deleted", "gateway", "auth", "close"])(
  "a change of %s cancels every pending decision", async reason => {
    ready([{ ...banner, expiry: date(100) }]);
    let mounted = true;
    const panel = review("banner", () => mounted);
    switch (reason) {
      case "recipient": emit("CHANNEL_UPDATE", { id: "41", recipient_ids: ["42"] }); break;
      case "restriction": emit("USER_SETTINGS_PROTO_UPDATE", { decoded: { privacy: { inappropriateConversationWarnings: false } }, settings: { type: 1 }, partial: true }); break;
      case "spam": emit("CHANNEL_UPDATE", { id: "41", flags: 1 << 5 }); break;
      case "request": emit("CHANNEL_UPDATE", { id: "41", is_message_request: true }); break;
      case "selection": select(null, "42"); break;
      case "replaced": emit("CHANNEL_UPDATE", { id: "41", safety_warnings: [{ ...banner, id: "different" }] }); break;
      case "expired": vi.advanceTimersByTime(100); break;
      case "deleted": emit("CHANNEL_DELETE", { id: "41" }); break;
      case "gateway": emit("CONNECTION_CLOSED", null); break;
      case "auth": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" }); break;
      case "close": mounted = false; break;
    }
    await expect(panel.dismiss()).rejects.toMatchObject({ name: "AbortError" });
    expect(() => panel.block(true)).toThrow();
    await expect(panel.falsePositive()).rejects.toThrow();
    expect(service.request).not.toHaveBeenCalled();
    expect(service.requestWithOptions).not.toHaveBeenCalled();
  });

test("alert replacement during MFA prevents a retry with proof", async () => {
  ready([banner]);
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "session", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (challenge, verify) => {
    emit("CHANNEL_UPDATE", { id: "41", safety_warnings: [takeover] });
    return verify({ ticket: challenge.ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(review().dismiss()).rejects.toThrow();
  expect(service.request.mock.calls).toEqual([ack]);
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(alerts().takeover?.id).toBe("takeover");
});

test("a report binds the newest loaded message by the sender, not a local reply or a webhook", () => {
  ready([takeover]);
  const message = { id: "40", channel_id: "41", author: sender, content: "hi", type: 0, mentions: [], mention_roles: [] };
  const own = { ...message, id: "46", author: { id: "10" } };
  const messages = [own, { ...message, id: "45", webhook_id: "44" }, { ...message, id: "43" }, message];
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "41", messages, kind: "initial", limit: 50 });
  expect(safetyMessage("41", "21")?.id).toBe("43");
  emit("MESSAGE_DELETE", { channel_id: "41", id: "43" });
  expect(safetyMessage("41", "21")?.id).toBe("40");
  emit("MESSAGE_DELETE", { channel_id: "41", id: "40" });
  expect(safetyMessage("41", "21")).toBeUndefined();
});
