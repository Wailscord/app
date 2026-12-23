import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Poll } from "@/discord/types";
import { request } from "@/platform/mock";
import { DMS } from "@/platform/mock/fixtures/dms";
import { G } from "@/platform/mock/fixtures/guilds";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import * as state from "@/platform/mock/state";
import { Permissions } from "@/utils/permissions";
import { appendPollVoters } from "@/views/chat/accessories/pollMath";
import { emit } from "../dispatcher";
import { getMessage, getOwnPollVotes } from "../message";
import { getUser } from "../user";
import { endPollEarly, fetchPollVoters, votePoll } from "./chat";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const guild = G.lounge;
const general = guild.ch.general;
const dm = DMS.nova.id;

function load(channelId: string, author: "me" | "ada" = "me", patch: Partial<Poll> = {}) {
  const writer = new Writer(channelId, channelId === general ? guild : null);
  const message = writer.say(5, author, "", { poll: {
    question: { text: "When?" }, answers: [{ answer_id: 7, poll_media: { text: "Today" } }, { answer_id: 42, poll_media: { text: "Tomorrow" } }],
    layout_type: 1, allow_multiselect: false, expiry: new Date(Date.now() + 60_000).toISOString(), ...patch,
  } });
  state.mockState().messages.set(channelId, writer.out);
  emit("LOAD_MESSAGES_SUCCESS", { channelId, messages: [structuredClone(message)], kind: "initial", limit: 50 });
  return message.id;
}

beforeEach(() => {
  vi.spyOn(state, "mockState").mockReturnValue(state.createState());
  service.request.mockReset().mockImplementation(request);
  emit("READY", { user: ME, guilds: [{ ...guild.properties, roles: guild.roles, channels: guild.channels, members: guild.members }], private_channels: [DMS.nova] });
});

afterEach(() => {
  emit("LOGOUT", {});
  vi.restoreAllMocks();
});

test("the voter cursor follows all 100 users, stops on the last page and never repeats voters", async () => {
  const id = load(general, "ada", { results: { is_finalized: false, answer_counts: [{ id: 42, count: 103, me_voted: true }] } });
  const first = await fetchPollVoters(general, id, 42);
  expect(first).toHaveLength(100);
  const cursor = first[99].id;
  const second = await fetchPollVoters(general, id, 42, cursor);
  expect(service.request).toHaveBeenLastCalledWith("GET", `/channels/${general}/polls/${id}/answers/42`, { limit: ["100"], type: ["2"], after: [cursor] }, undefined);
  expect(second).toHaveLength(3);
  expect(new Set([...first, ...second].map((user) => user.id)).size).toBe(103);
  const next = appendPollVoters(first, [first[99], second[0], ...second], 103, 100);
  expect(next.hasMore).toBe(false);
  expect(next.users).toHaveLength(103);
  expect(appendPollVoters(first, first, 103, 100).hasMore).toBe(false);
  expect(await fetchPollVoters(general, id, 7)).toEqual([]);
});

test("closing a DM poll preserves its votes and keeps voters readable without guild permissions", async () => {
  const id = load(dm, "me", { results: { is_finalized: false, answer_counts: [{ id: 7, count: 1, me_voted: false }] } });
  await votePoll(dm, id, [7]);
  await endPollEarly(dm, id);
  expect(getMessage(dm, id)?.poll?.results).toMatchObject({ is_finalized: true, answer_counts: [{ id: 7, count: 2, me_voted: true }, { id: 42, count: 0 }] });
  expect((await fetchPollVoters(dm, id, 7)).map((user) => user.id)).toEqual([ME.id, U.nova.id]);
  await expect(votePoll(dm, id, [])).rejects.toThrow();
  await expect(endPollEarly(dm, id)).rejects.toThrow();
  expect(request("PUT", `/channels/${dm}/polls/${id}/answers/@me`, null, { answer_ids: [] }).status).toBe(400);
  expect(getOwnPollVotes(dm, id)).toEqual([7]);
});

test("neither message moderation nor a stale confirmation permits closing someone else's poll", async () => {
  const id = load(general, "ada");
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild.id, user: ME, roles: [guild.role.Moderator] });
  await expect(endPollEarly(general, id)).rejects.toThrow();
  expect(request("POST", `/channels/${general}/polls/${id}/expire`, null, undefined).status).toBe(403);
  const expired = load(general, "me", { expiry: new Date().toISOString() });
  await expect(endPollEarly(general, expired)).rejects.toThrow();
  await expect(votePoll(general, expired, [7])).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("a revoked channel cannot import voters from an outstanding response or issue another request", async () => {
  const id = load(general);
  service.request.mockResolvedValueOnce({ status: 200, body: { users: [{ ...U.ada, id: "991" }] } });
  const page = fetchPollVoters(general, id, 7);
  emit("CHANNEL_UPDATE", { id: general, permission_overwrites: [{ id: guild.id, type: 0, allow: "0", deny: String(Permissions.READ_MESSAGE_HISTORY) }] });
  await expect(page).rejects.toThrow();
  expect(getUser("991")).toBeUndefined();
  await expect(fetchPollVoters(general, id, 7)).rejects.toThrow();
  await expect(endPollEarly(general, id)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("a failed close leaves the poll open", async () => {
  const id = load(general);
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(endPollEarly(general, id)).rejects.toThrow("Denied");
  await votePoll(general, id, [7]);
  expect(getOwnPollVotes(general, id)).toEqual([7]);
});

test("a failed vote cannot overwrite finalized gateway results", async () => {
  const id = load(general);
  service.request.mockResolvedValueOnce({ status: 400, body: { message: "Poll closed" } });
  const vote = votePoll(general, id, [7]);
  expect(getOwnPollVotes(general, id)).toEqual([7]);
  const poll = getMessage(general, id)?.poll;
  emit("MESSAGE_UPDATE", { channel_id: general, id, poll: { ...poll, results: { is_finalized: true, answer_counts: [{ id: 42, count: 3, me_voted: true }] } } });
  await expect(vote).rejects.toThrow("Poll closed");
  expect(getOwnPollVotes(general, id)).toEqual([42]);
});

test("a failed removal restores the original vote", async () => {
  const id = load(general, "me", { results: { is_finalized: false, answer_counts: [{ id: 7, count: 1, me_voted: true }] } });
  service.request.mockResolvedValueOnce({ status: 429, body: { message: "Too many requests" } });
  await expect(votePoll(general, id, [])).rejects.toMatchObject({ status: 429 });
  expect(getOwnPollVotes(general, id)).toEqual([7]);
});

test("a mismatched close response cannot replace the poll", async () => {
  const id = load(general, "me", { results: { is_finalized: false, answer_counts: [] } });
  service.request.mockResolvedValueOnce({ status: 200, body: { id, channel_id: dm, poll: { results: { is_finalized: true } } } });
  await expect(endPollEarly(general, id)).rejects.toThrow();
  expect(getMessage(general, id)?.poll?.results?.is_finalized).toBe(false);
});

test("changing accounts discards an outstanding voter page", async () => {
  const id = load(dm);
  service.request.mockResolvedValueOnce({ status: 200, body: { users: [{ ...U.ada, id: "992" }] } });
  const voters = fetchPollVoters(dm, id, 42);
  emit("READY", { user: U.otto, guilds: [] });
  await expect(voters).rejects.toMatchObject({ name: "AbortError" });
  expect(getUser("992")).toBeUndefined();
});

test("unavailable answers, multiple choices in single select, timeouts and forwarded snapshots cannot submit", async () => {
  const id = load(general);
  await expect(votePoll(general, id, [8])).rejects.toThrow();
  await expect(votePoll(general, id, [7, 42])).rejects.toThrow();
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild.id, user: ME, communication_disabled_until: new Date(Date.now() + 30_000).toISOString() });
  await expect(votePoll(general, id, [42])).rejects.toThrow();
  emit("MESSAGE_UPDATE", { id, channel_id: general, message_reference: { type: 1 } });
  await expect(fetchPollVoters(general, id, 7)).rejects.toThrow();
  await expect(endPollEarly(general, id)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});
