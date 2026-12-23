import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { sendMessage as echo } from "@/platform/mock/discord";
import { ME } from "@/platform/mock/fixtures/users";
import { mockState } from "@/platform/mock/state";
import { emit } from "@/stores";
import { Permissions } from "@/utils/permissions";
import { sendCardShare } from "@/views/chat/message/cardDelivery";
import { forwardDestinations } from "@/views/chat/message/forwarding";
import { planClipShare } from "./sharing";

const transport = vi.hoisted(() => vi.fn<typeof echo>());
vi.mock("@/platform/native", () => ({
  DiscordService: { sendClips: transport },
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));
vi.mock("./library", () => ({ currentClips: (owner: { signal: AbortSignal }, clips: unknown[]) => clips.length && !owner.signal.aborted, markClipsPosted: vi.fn() }));

const user = { id: "10", username: "nova", global_name: "Avery", discriminator: "0", avatar: null };
const group: Channel = { id: "201", type: ChannelType.GROUP_DM, recipients: [user], name: "Friends" };
const dm: Channel = { id: "200", type: ChannelType.DM, recipients: [user] };
const server: Channel = { id: "101", name: "general", guild_id: "100", type: ChannelType.GUILD_TEXT };
const old = { id: "first", title: "Edited moment", size: 20, createdAt: 1740000000000, durationMs: 2000, revision: 3 };
const second = { ...old, id: "second", title: "Last round" };
const data = btoa("reviewed");
const source = { data: btoa("private source"), edits: "private recipe", durationMs: 3000 };
let session: AbortController;

beforeEach(() => {
  vi.useFakeTimers();
  session = new AbortController();
  transport.mockReset().mockImplementation(echo);
  emit("READY", { user: ME, users: [user], auth_session_id_hash: "identity", session_id: "gateway", private_channels: [dm, group],
    guilds: [{ id: "100", name: "Game", roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES |
      Permissions.ATTACH_FILES | Permissions.READ_MESSAGE_HISTORY) }], channels: [server] }] });
  const state = mockState();
  state.clips = { files: new Map([old, second].map(clip => [clip.id, { clip, data, source }])), media: new Map(), uploads: new Map(),
    location: { folder: "/clips", chosen: false, missing: false } };
  for (const channel of [group, dm, server]) state.channels.set(channel.id, channel);
});

afterEach(() => {
  emit("LOGOUT", null);
  const state = mockState();
  for (const channel of [group, dm, server]) { state.channels.delete(channel.id); state.messages.delete(channel.id); }
  delete state.clips;
  vi.useRealTimers();
});

function plan(ids: string[], clips = [old, second], note = "caption") {
  const targets = forwardDestinations(null);
  const rows = ids.map(id => { const row = targets.find(item => item.id === id); assert(row); return row; });
  return planClipShare({ account: ME.id, nitro: true, session: "gateway", signal: session.signal }, clips, rows, note, session.signal);
}

test("caption retries keep their nonce and don't resend completed clips or destinations", async () => {
  const batch = plan([dm.id, group.id]);
  assert(batch);
  transport.mockImplementation((id, input) => id === dm.id && input.content ? Promise.reject(new Error("Offline")) : echo(id, input));
  const first = sendCardShare(batch);
  await vi.advanceTimersByTimeAsync(1500);
  await first;
  expect(batch.pending.map(job => job.channelId)).toEqual([dm.id]);
  const message = mockState().messages.get(dm.id)?.[0];
  expect(message?.attachments).toMatchObject([{ title: old.title, flags: 1, clip_participants: [] }, { title: second.title, flags: 1 }]);
  expect(mockState().messages.get(group.id)?.map(item => item.content)).toEqual(["", "caption"]);
  expect(transport.mock.calls[0][1]).toMatchObject({ account_id: ME.id, session_id: "gateway", clip_audience: { type: 1, recipientIds: [user.id] },
    local_clips: [{ id: old.id, revision: 3, title: old.title }, { id: second.id, revision: 3, title: second.title }] });
  expect(JSON.stringify(transport.mock.calls)).not.toContain(source.data);
  for (const url of mockState().clips?.media.values() ?? []) expect(url).toBe(`data:video/mp4;base64,${data}`);
  const nonce = transport.mock.calls[1][1].nonce;
  expect(nonce).not.toEqual(transport.mock.calls[0][1].nonce);
  transport.mockImplementation(echo);
  const retry = sendCardShare(batch);
  await vi.advanceTimersByTimeAsync(600);
  await retry;
  expect(batch.pending).toEqual([]);
  expect(mockState().messages.get(dm.id)?.map(item => [item.content, item.nonce])).toEqual([["", message?.nonce], ["caption", nonce]]);
  expect(mockState().messages.get(group.id)).toHaveLength(2);
});

test("rejects duplicate or excess media, and rechecks file access and group membership on submit", async () => {
  expect(plan([dm.id], [old, old])).toBeUndefined();
  expect(plan([dm.id], Array.from({ length: 11 }, (_, i) => ({ ...old, id: String(i) })))).toBeUndefined();
  const batch = plan([group.id, server.id]);
  assert(batch);
  emit("CHANNEL_UPDATE", { ...group, recipients: [user, { ...user, id: "22" }] });
  emit("CHANNEL_UPDATE", { ...server, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(Permissions.ATTACH_FILES) }] });
  const sent = sendCardShare(batch);
  await vi.advanceTimersByTimeAsync(900);
  await sent;
  expect(transport).not.toHaveBeenCalled();
  expect(batch.pending.map(job => job.channelId)).toEqual([group.id, server.id]);
});

test("session turnover stops caption, next channel and retry", async () => {
  const batch = plan([dm.id, group.id]);
  assert(batch);
  const sent = sendCardShare(batch);
  session.abort();
  await vi.advanceTimersByTimeAsync(800);
  await sent;
  await sendCardShare(batch);
  expect(transport).toHaveBeenCalledTimes(1);
  expect(mockState().messages.get(dm.id)?.map(item => item.content)).toEqual([""]);
  expect(mockState().messages.has(group.id)).toBe(false);
});
