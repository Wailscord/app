import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { reviewIncidentResolution, type ResolutionReason } from "./resolveIncident";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const id = "100", path = "/guilds/100/auto-moderation/false-alarm";
const detected = "2026-12-21T11:30:00Z";
const raid = { raid_detected_at: detected, invites_disabled_until: "2026-12-21T18:00:00Z" };
const spam = { dm_spam_detected_at: detected };
const ok = { status: 204, body: null };
const aborted = { name: "AbortError" };
const read = P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY;
function ready(permission = P.MANAGE_GUILD, user = "1") {
  emit("READY", { user: { id: user, username: "local" }, session_id: "gateway", auth_session_id_hash: "account", guilds: [{
    id, name: "Community", owner_id: "9", incidents_data: raid, roles: [{ id, permissions: String(read | permission) }],
    members: [{ user_id: user, roles: [] }], channels: [{ id: "101", type: 0 }, { id: "102", type: 0 }],
  }] });
}
function review(mounted = () => true) {
  const result = reviewIncidentResolution(id, mounted);
  assert(result);
  return result;
}
function alert(messageId: string, channelId = "101") {
  return { id: messageId, channel_id: channelId, guild_id: id, type: 24, author: { id: "8", username: "AutoMod" },
    mentions: [], mention_roles: [], timestamp: detected, content: "untrusted 88888",
    embeds: [{ type: "auto_moderation_notification", fields: [{ name: "flagged_message_id", value: "99999" }] }] };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
  service.request.mockResolvedValue(ok);
  ready();
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); vi.resetAllMocks(); });

test("only the latest accessible AutoMod notification ID and highest priority reason leave the review", async () => {
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "101", kind: "initial", limit: 50, messages: [
    { ...alert("1050"), type: 0 }, { ...alert("1049"), guild_id: "200" }, { ...alert("1048"), embeds: [{ type: "auto_moderation_message" }] },
    { ...alert("1047"), state: "SENDING" }, alert("1046", "102"), alert("1000"), alert("999"),
  ] });
  emit("MESSAGE_CREATE", alert("998", "102"));
  const resolution = review();
  expect(service.request).not.toHaveBeenCalled();
  await resolution.submit(["OTHER", "JOIN_RAID", "DM_SPAM", "LEGITIMATE_ACTIVITY"]);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("POST", path, null, { alert_message_id: "1000", reason: "LEGITIMATE_ACTIVITY" });
  expect(getGuild(id)?.incidents_data).toEqual(raid);
});

test("a live alert in an unopened channel supersedes an older review without loading history", async () => {
  const previous = review();
  emit("MESSAGE_CREATE", alert("2000"));
  await expect(previous.submit([])).rejects.toMatchObject(aborted);
  emit("MESSAGE_CREATE", alert("999"));
  await review().submit(["JOIN_RAID", "DM_SPAM"]);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("POST", path, null, { alert_message_id: "2000", reason: "DM_SPAM" });
});

test.each<{ selected: ResolutionReason[]; reason: string }>([
  { selected: [], reason: "OTHER" }, { selected: ["OTHER", "JOIN_RAID"], reason: "JOIN_RAID" },
])("a spam-only detection can be confirmed as $reason without an alert", async ({ selected, reason }) => {
  emit("GUILD_UPDATE", { id, incidents_data: spam });
  emit("MESSAGE_CREATE", { ...alert("2001"), type: 0 });
  await review().submit(selected);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("POST", path, null, { alert_message_id: null, reason });
});

test("a review grant alone or a pause without a detection cannot authorize resolution", () => {
  ready(P.KICK_MEMBERS);
  expect(reviewIncidentResolution(id, () => true)).toBeUndefined();
  ready();
  emit("GUILD_UPDATE", { id, incidents_data: { invites_disabled_until: raid.invites_disabled_until } });
  expect(reviewIncidentResolution(id, () => true)).toBeUndefined();
  expect(service.request).not.toHaveBeenCalled();
});

test.each(["close", "account", "reauth", "gateway", "guild", "permission", "replacement", "expiry"])("%s invalidates the reviewed detection", async (change) => {
  let visible = true;
  const resolution = review(() => visible);
  if (change === "close") visible = false;
  if (change === "account") ready(P.MANAGE_GUILD, "2");
  if (change === "reauth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  if (change === "gateway") { emit("CONNECTION_CLOSED", {}); emit("CONNECTION_OPEN", {}); }
  if (change === "guild") emit("GUILD_DELETE", { id, unavailable: true });
  if (change === "permission") emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { id, permissions: String(P.BAN_MEMBERS) } });
  if (change === "replacement") emit("GUILD_UPDATE", { id, incidents_data: { ...raid, ...spam } });
  if (change === "expiry") vi.setSystemTime(new Date("2026-12-21T13:30:01Z"));
  await expect(resolution.submit(["OTHER"])).rejects.toMatchObject(aborted);
  expect(service.request).not.toHaveBeenCalled();
});

test("a challenge cannot replay a resolution against a replacement detection", async () => {
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "fixture", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce((_challenge, verify) => {
    emit("GUILD_UPDATE", { id, incidents_data: spam });
    return verify({ ticket: "fixture", mfa_type: "totp", data: "" });
  });
  await expect(review().submit([])).rejects.toMatchObject(aborted);
  expect(service.request).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("failed submissions can be retried but concurrent or acknowledged reports cannot be repeated", async () => {
  const first = review(), second = review();
  service.request.mockResolvedValueOnce({ status: 403, body: { code: 50013 } }).mockResolvedValueOnce({ status: 200, body: { error: true } });
  await expect(first.submit([])).rejects.toMatchObject({ status: 403 });
  await expect(first.submit([])).rejects.toThrow(/receipt/);
  const pending = first.submit([]);
  await expect(second.submit([])).rejects.toMatchObject(aborted);
  await pending;
  await expect(first.submit([])).rejects.toMatchObject(aborted);
  expect(reviewIncidentResolution(id, () => true)).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(3);
  emit("GUILD_UPDATE", { id, incidents_data: spam });
  const next = review().submit(["DM_SPAM"]);
  emit("GUILD_UPDATE", { id, incidents_data: null });
  await next;
  expect(getGuild(id)?.incidents_data).toBeNull();
});
