import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { idFromTimestamp } from "@/utils/snowflake";
import { emit } from "../dispatcher";
import { getChannel } from "../channel";
import { getReadState } from "../readState";
import { groupLeaveFailure, reviewInactiveGroups } from "./inactiveGroups";
import { DiscordAPIError } from "./messages";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const now = new Date(2026, 6, 2, 12).getTime();
const day = 86400000;
const boundary = new Date(now);
boundary.setDate(boundary.getDate() - 180);
function group(days: number, patch: Partial<Channel> = {}): Channel {
  return { id: idFromTimestamp(now - days * day), type: ChannelType.GROUP_DM, recipient_ids: ["22"], ...patch };
}
function ready(channels: Channel[]) {
  emit("READY", { user: { id: "10", username: "local" }, session_id: "gateway", auth_session_id_hash: "account",
    private_channels: channels, users: [{ id: "22", username: "another" }], guilds: [] });
}
function review() { return reviewInactiveGroups(() => true, now); }

afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("only listed group conversations strictly older than 180 local days are eligible", () => {
  const old = group(400);
  const near = group(900, { last_message_id: idFromTimestamp(+boundary - 1) });
  const recent = group(890), staleRead = group(880, { last_message_id: idFromTimestamp(now - 1) });
  ready([near, old, group(800, { last_message_id: idFromTimestamp(+boundary) }), group(500, { type: ChannelType.DM }),
    group(300, { is_message_request: true }), group(301, { flags: 1 << 5 }), group(302, { flags: 1 << 26 }),
    group(303, { is_spam: true }), group(304, { last_message_id: "invalid" }), recent, staleRead]);
  getReadState(recent.id).lastMessageId = idFromTimestamp(now);
  getReadState(staleRead.id).lastMessageId = idFromTimestamp(now - 500 * day);
  expect(review().candidates.map(row => row.channel.id)).toEqual([old.id, near.id]);
  expect(service.request).not.toHaveBeenCalled();
});

test("review keeps the oldest 5,000, and one confirmed batch can leave at most 1,000", async () => {
  const rows = Array.from({ length: 5001 }, (_, index) => group(364, { id: idFromTimestamp(now - 364 * day - index) }));
  ready(rows);
  const batch = review();
  const ids = batch.candidates.map(row => row.channel.id);
  expect(ids).toEqual(rows.slice(1).reverse().map(row => row.id));
  await expect(batch.leave(new Set())).rejects.toThrow();
  await expect(batch.leave(new Set(ids.slice(0, 1001)))).rejects.toThrow();
  await expect(batch.leave(new Set([rows[0].id]))).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce({ status: 202 });
  const selected = new Set(ids.slice(0, 1000));
  await batch.leave(selected);
  await expect(batch.leave(selected)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledExactlyOnceWith("POST", "/users/@me/channels/bulk-leave", null, { channel_ids: [...selected] });
  expect(getChannel(ids[0])?.id).toBe(ids[0]);
});

test("group activity, deletion and a new login invalidate an open review without substituting a group", async () => {
  const first = group(401), second = group(400);
  ready([first, second]);
  const batch = review();
  const both = new Set([first.id, second.id]);
  getReadState(second.id).lastMessageId = idFromTimestamp(now);
  await expect(batch.leave(both)).rejects.toThrow();
  emit("CHANNEL_DELETE", { id: first.id });
  await expect(batch.leave(new Set([first.id]))).rejects.toThrow();
  ready([first, second]);
  await expect(batch.leave(both)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
});

test("a group becoming hidden during MFA prevents retrying the whole write", async () => {
  const first = group(401), second = group(402);
  ready([first, second]);
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "session", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (challenge, verify) => {
    emit("CHANNEL_UPDATE", { id: first.id, is_message_request: true });
    return verify({ ticket: challenge.ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(review().leave(new Set([first.id, second.id]))).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("rate limits retain only the numeric retry delay and a failed batch may be retried", async () => {
  const target = group(365);
  ready([target]);
  const batch = review(), ids = new Set([target.id]);
  service.request.mockResolvedValueOnce({ status: 429, body: { message: "private", retry_after: 2.1 } })
    .mockResolvedValueOnce({ status: 409, body: {} }).mockResolvedValueOnce({ status: 204 });
  const limited = await batch.leave(ids).catch(error => error);
  expect(limited.body).toEqual({ retry_after: 2.1 });
  expect(groupLeaveFailure(limited)).toContain("3 seconds");
  expect(groupLeaveFailure(new DiscordAPIError(429, { retry_after: -1 }))).toContain("wait a moment");
  expect(groupLeaveFailure(await batch.leave(ids).catch(error => error))).toContain("last batch");
  await batch.leave(ids);
  expect(service.request).toHaveBeenCalledTimes(3);
});
