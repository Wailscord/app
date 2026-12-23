import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Activity, User } from "@/discord/types";
import { getChannel } from "@/stores/channel";
import { emit } from "@/stores/dispatcher";
import { getActivities } from "@/stores/presence";
import { useSelectedChannelStore } from "@/stores/selected";
import { getUser } from "@/stores/user";
import { listeningInvitation } from "./inviteToListen";

const io = vi.hoisted(() => ({ send: vi.fn(), open: vi.fn(), toast: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({ AppService: { sendSpotifyInvite: io.send }, DiscordService: { requestWithOptions: io.request }, proxied: (url: string) => url }));
vi.mock("@/extensions/registry", () => ({ showToast: io.toast }));
vi.mock("@/views/menus/shared", () => ({ openModal: io.open }));

const player = { name: "Spotify", type: 2, flags: 48, sync_id: "6kkwzB6hXLIONkEk9JciA6", session_id: "device",
  details: "Song", party: { id: "spotify:1" }, metadata: { album_id: "private" }, secrets: { join: "never-forward" } };
const dm = { id: "201", type: 1, recipient_ids: ["2"] };
const group = { id: "202", type: 3, name: "Lunch", recipient_ids: ["2", "3"] };
const friend = { id: "4", username: "remote", global_name: null, discriminator: "0", avatar: null };
const session = { active: true, status: "online", activities: [player] };
beforeEach(() => {
  io.send.mockResolvedValue({ status: 200, body: null });
  emit("READY", { user: { id: "1", username: "local" }, users: [{ id: "2", username: "guest" }, { id: "3", username: "team" }, friend],
    session_id: "here", auth_session_id_hash: "account", guilds: [], sessions: [session], private_channels: [dm, group],
    relationships: [{ id: "4", user_id: "4", user: friend, type: 1 }] });
  useSelectedChannelStore.setState({ channelId: dm.id });
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

function entry(id: string, host: Activity = getActivities("1")[0]) {
  const channel = getChannel(id);
  if (!channel) throw new Error("Missing test channel");
  return listeningInvitation(host, { channel });
}
function review(user?: User, id = dm.id) {
  const item = user ? listeningInvitation(getActivities("1")[0], { user }) : entry(id);
  if (item?.type !== "item" || !item.action) throw new Error("Missing listen invitation");
  item.action();
  expect(io.send).not.toHaveBeenCalled();
  expect(io.request).not.toHaveBeenCalled();
  return io.open.mock.calls[0][0](() => {}).props as { onClose(): void; onConfirm(): Promise<void> };
}

test("a DM already listening along cannot be invited, but a different party is eligible", () => {
  const update = (party: string) => emit("PRESENCE_UPDATE", { user: { id: "2" }, status: "online", activities: [{ ...player, party: { id: party } }] });
  update("spotify:1");
  expect(entry(dm.id)).toBeUndefined();
  update("spotify:2");
  expect(entry(dm.id)).toMatchObject({ label: "Invite guest to Listen to Spotify" });
});

test("the listening menu keeps the explicit group destination while a different DM is selected", async () => {
  const host = getActivities("1")[0];
  expect(entry(group.id)).toBeUndefined();
  const channel = getChannel(group.id);
  if (!channel) throw new Error("Missing group");
  const item = listeningInvitation(host, { channel, contextMenu: true });
  expect(item).toMatchObject({ label: "Invite to Listen Along", subtext: "Spotify" });
  if (item?.type !== "item") throw new Error("Missing group invitation");
  item.action?.();
  expect(io.send).not.toHaveBeenCalled();
  await io.open.mock.calls[0][0](() => {}).props.onConfirm();
  expect(io.send.mock.calls).toEqual([["1", "here", { channelId: group.id, audience: { type: 3, recipientIds: group.recipient_ids },
    syncId: player.sync_id, activitySessionId: player.session_id }]]);
});
test("only a visible host can advertise their own non-embedded, synchronized music", () => {
  for (const change of [{ flags: 32 }, { flags: 272 }, { party: { id: "spotify:2" } }, { type: 0 }, { application_id: "42" },
    { sync_id: "not-a-track" }, { session_id: "" }]) {
    const activity = { ...player, ...change };
    emit("SESSIONS_REPLACE", [{ ...session, activities: [activity] }]);
    expect(entry(dm.id)).toBeUndefined();
  }
  emit("SESSIONS_REPLACE", [{ ...session, status: "invisible" }]);
  expect(entry(dm.id)).toBeUndefined();
});

test.each(["membership", "block", "party", "channel", "login", "provider", "cancel", "unchanged"])("group approval rechecks %s", async action => {
  useSelectedChannelStore.setState({ channelId: group.id });
  const approval = review(undefined, group.id);
  if (action === "membership") emit("CHANNEL_UPDATE", { ...group, recipient_ids: ["3"] });
  if (action === "block") emit("RELATIONSHIP_ADD", { id: "2", type: 2, user: { id: "2" } });
  if (action === "party") emit("SESSIONS_REPLACE", [{ ...session, activities: [{ ...player, sync_id: "abcdefghijklmnopqrstuv" }] }]);
  if (action === "channel") useSelectedChannelStore.setState({ channelId: "201" });
  if (action === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  if (action === "provider") emit("USER_CONNECTIONS_UPDATE", {});
  if (action === "cancel") approval.onClose();
  await Promise.all([approval.onConfirm(), approval.onConfirm()]);
  if (action === "unchanged") {
    expect(io.send.mock.calls).toEqual([["1", "here", { channelId: "202", audience: { type: 3, recipientIds: ["2", "3"] },
      syncId: player.sync_id, activitySessionId: "device" }]]);
  } else expect(io.send).not.toHaveBeenCalled();
});

test.each(["accepted", "blocked", "wrong-recipient", "replaced", "canceled"])("a member action opens only the confirmed friend's DM: %s", async outcome => {
  const user = getUser("4");
  if (!user) throw new Error("Missing friend");
  const approval = review(user);
  io.request.mockImplementationOnce(async () => {
    if (outcome === "blocked") emit("RELATIONSHIP_ADD", { id: "4", type: 2, user: friend });
    if (outcome === "replaced") emit("SESSIONS_REPLACE", [{ ...session, activities: [] }]);
    if (outcome === "canceled") approval.onClose();
    return { status: 200, body: { id: "203", type: 1, recipient_ids: [outcome === "wrong-recipient" ? "3" : "4"] } };
  });
  await approval.onConfirm();
  expect(io.request).toHaveBeenCalledOnce();
  expect(io.request.mock.calls[0].slice(0, 2)).toEqual(["POST", "/users/@me/channels"]);
  expect(io.request.mock.calls[0][3]).toEqual({ recipients: ["4"] });
  if (outcome === "accepted") {
    expect(io.send).toHaveBeenCalledWith("1", "here", { channelId: "203", audience: { type: 1, recipientIds: ["4"] },
      syncId: player.sync_id, activitySessionId: "device" });
  } else expect(io.send).not.toHaveBeenCalled();
});

test("an ambiguous failure never retries the invitation", async () => {
  io.send.mockRejectedValueOnce(new Error("unconfirmed"));
  const approval = review();
  await approval.onConfirm();
  await approval.onConfirm();
  expect(io.send).toHaveBeenCalledOnce();
  expect(io.toast).toHaveBeenCalledWith("Failed to send invite", { kind: "error" });
});
