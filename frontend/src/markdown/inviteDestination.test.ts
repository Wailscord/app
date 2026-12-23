import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getPath, navigate } from "@/router";
import { emit } from "@/stores/dispatcher";
import { friendInviteDM } from "@/stores/friendInvites";
import { openAcceptedFriendDM } from "./inviteDestination";

vi.mock("@/platform/native", () => ({
  DiscordService: {}, AppService: { setLocation: vi.fn(async () => {}) },
  NativeEvents: { onConnection: () => vi.fn() }, proxied: (value: string) => value,
}));
const peer = { id: "2", username: "nova", discriminator: "0", avatar: null, global_name: null };
const ready = { user: { id: "1" }, users: [peer], auth_session_id_hash: "offline", session_id: "local", guilds: [] };
const dm = { id: "32", type: 1, recipient_ids: [peer.id] };
const add = () => emit("RELATIONSHIP_ADD", { id: peer.id, user: peer, type: 1 });
const open = (signal = new AbortController().signal) => openAcceptedFriendDM(peer.id, dm.id, "1", signal);

beforeEach(() => {
  vi.useFakeTimers();
  emit("READY", ready);
  navigate("/channels/@me");
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
});

test.each([true, false])("both live events are required for an accepted DM (channel first: %s)", async (channelFirst) => {
  const channel = () => emit("CHANNEL_CREATE", dm);
  const opening = open();
  (channelFirst ? channel : add)();
  await vi.advanceTimersByTimeAsync(1);
  expect(getPath()).toBe("/channels/@me");
  (channelFirst ? add : channel)();
  await opening;
  expect(getPath()).toBe("/channels/@me/32");
});

test.each([
  { flags: 1 << 5 }, { flags: 1 << 9 }, { flags: 1 << 16 }, { flags: 1 << 26 }, { is_message_request: true },
  { recipient_ids: ["3"] }, { recipient_ids: ["2", "3"] }, { recipients: [{ ...peer, id: "3" }] },
  { type: 3 }, { guild_id: "72" }, { parent_id: "83" }, { id: "33" },
])("a hidden or mismatched DM never becomes an invite destination: %o", async (patch) => {
  add();
  emit("CHANNEL_CREATE", { ...dm, ...patch });
  expect(friendInviteDM(peer.id, dm.id)).toBeUndefined();
  const opening = open();
  await vi.advanceTimersByTimeAsync(10_000);
  await opening;
  expect(getPath()).toBe("/channels/@me");
});

test.each(["close", "route", "session", "block", "timeout"])("late events after %s cannot pull the user into a DM", async (reason) => {
  const controller = new AbortController();
  const opening = open(controller.signal);
  if (reason === "close") controller.abort();
  if (reason === "route") navigate("/channels/@me/20");
  if (reason === "session") emit("READY", ready);
  if (reason === "block") emit("RELATIONSHIP_ADD", { id: peer.id, user: peer, type: 2 });
  if (reason === "timeout") await vi.advanceTimersByTimeAsync(10_000);
  await opening;
  add();
  emit("CHANNEL_CREATE", dm);
  expect(getPath()).toBe(reason === "route" ? "/channels/@me/20" : "/channels/@me");
});
