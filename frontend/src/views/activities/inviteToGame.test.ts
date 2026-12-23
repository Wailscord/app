import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MenuEntry } from "@/components/common";
import { getChannel } from "@/stores/channel";
import { emit } from "@/stores/dispatcher";
import { getUser } from "@/stores/user";
import { useSelectedChannelStore } from "@/stores/selected";
import { appendGameInvites, appendWatchInvites } from "./inviteToGame";

const io = vi.hoisted(() => ({ send: vi.fn(), open: vi.fn(), toast: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({ AppService: { sendGameInvite: io.send, sendWatchInvite: io.send },
  DiscordService: { requestWithOptions: io.request }, proxied: (url: string) => url }));
vi.mock("@/extensions/registry", () => ({ showToast: io.toast }));
vi.mock("@/views/menus/shared", () => ({ openModal: io.open }));

const game = { name: "Orbit", activity_id: "old", type: 0, application_id: "42", session_id: "game", flags: 2,
  party: { id: "party", size: [1, 4] }, secrets: { join: "not-for-the-bridge" } };
const group = { id: "202", type: 3, name: "Tournament", recipient_ids: ["2", "3"] };
const friend = { id: "4", username: "remote", global_name: "Player" };

beforeEach(() => {
  io.send.mockResolvedValue({ status: 200, body: null });
  emit("READY", { user: { id: "1", username: "local" }, users: [{ id: "2", username: "guest" }, { id: "3", username: "team" }, friend],
    user_settings: { status: { showCurrentGame: true } }, relationships: [{ id: "4", type: 1, user: friend }],
    session_id: "here", auth_session_id_hash: "account", guilds: [], sessions: [{ active: true, status: "online", activities: [game] }],
    private_channels: [{ id: "201", type: 1, recipient_ids: ["2"] }, group] });
});
afterEach(() => { emit("LOGOUT", null); vi.clearAllMocks(); });

function entries(id: string) {
  useSelectedChannelStore.setState({ channelId: id });
  const channel = getChannel(id);
  if (!channel) throw new Error("Missing test channel");
  const items: MenuEntry[] = [];
  appendGameInvites(items, { channel });
  return items;
}

function choose(id: string) {
  const first = entries(id)[0];
  if (first?.type !== "item" || !first.action) throw new Error("Missing Invite to Play action");
  first.action();
  return first.label;
}

test("a DM invitation names the peer and sends only the visible game and audience", () => {
  expect(choose("201")).toBe("Invite guest to Play Orbit");
  expect(io.open).not.toHaveBeenCalled();
  expect(io.send.mock.calls).toEqual([["1", "here", { channelId: "201", audience: { type: 1, recipientIds: ["2"] },
    applicationId: "42", partyId: "party", activitySessionId: "game" }]]);
});

test.each(["members", "party", "channel", "login", "blocked", "unchanged"])("group approval rechecks %s", async (change) => {
  expect(choose("202")).toBe("Invite Tournament to Play Orbit");
  expect(io.send).not.toHaveBeenCalled();
  const { onConfirm } = io.open.mock.calls[0][0](() => {}).props;
  if (change === "members") emit("CHANNEL_UPDATE", { ...group, recipient_ids: ["2"] });
  if (change === "party") emit("SESSIONS_REPLACE", [{ active: true, activities: [{ ...game, session_id: "next" }] }]);
  if (change === "channel") useSelectedChannelStore.setState({ channelId: "201" });
  if (change === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  if (change === "blocked") emit("RELATIONSHIP_ADD", { id: "2", type: 2, user: { id: "2", username: "guest" } });
  await Promise.all([onConfirm(), onConfirm()]);
  if (change === "unchanged") {
    expect(io.send).toHaveBeenCalledOnce();
    expect(io.send.mock.calls[0][2]).toMatchObject({ channelId: "202", audience: { type: 3, recipientIds: ["2", "3"] } });
  } else {
    expect(io.send).not.toHaveBeenCalled();
    expect(io.toast).toHaveBeenCalledWith("Failed to send invite", { kind: "error" });
  }
});

test.each(["sent", "changed", "switch", "cancel"])("a channel menu invites the reviewed group, never the open chat: %s", async change => {
  useSelectedChannelStore.setState({ channelId: "201" });
  const channel = getChannel(group.id);
  if (!channel) throw new Error("Missing group");
  const items: MenuEntry[] = [];
  appendGameInvites(items, { channel });
  expect(items).toEqual([]);
  appendGameInvites(items, { channel, contextMenu: true });
  const item = items[0];
  expect(item).toMatchObject({ label: "Invite to Join", subtext: game.name });
  if (item.type !== "item") throw new Error("Missing group invitation");
  item.action?.();
  const { onConfirm, onClose } = io.open.mock.calls[0][0](() => {}).props;
  expect(io.send).not.toHaveBeenCalled();
  if (change === "changed") emit("CHANNEL_UPDATE", { ...group, recipient_ids: ["2"] });
  if (change === "switch") useSelectedChannelStore.setState({ channelId: group.id });
  if (change === "cancel") onClose();
  await Promise.all([onConfirm(), onConfirm()]);
  if (change === "sent") expect(io.send.mock.calls).toEqual([["1", "here", { channelId: group.id,
    audience: { type: 3, recipientIds: group.recipient_ids }, applicationId: "42", partyId: "party", activitySessionId: "game" }]]);
  else expect(io.send).not.toHaveBeenCalled();
});

function memberAction(id: string) {
  const user = getUser(id);
  if (!user) throw new Error("Missing member");
  const items: MenuEntry[] = [];
  appendGameInvites(items, { user });
  const first = items[0];
  if (first?.type === "item") return first;
}

function review(id: string) {
  const entry = memberAction(id);
  expect(entry).toMatchObject({ label: "Invite to Join", subtext: game.name });
  entry?.action?.();
  expect(io.request).not.toHaveBeenCalled();
  expect(io.send).not.toHaveBeenCalled();
  return io.open.mock.calls[0][0](() => {}).props as { onClose(): void; onConfirm(): Promise<void> };
}

test.each(["sent", "cancel", "party", "joined", "blocked", "hidden", "invisible", "pending", "channel", "embedded", "private", "new login", "failure"])(
  "a member invite goes only to the approved private chat: %s", async change => {
    useSelectedChannelStore.setState({ channelId: group.id });
    const approval = review("2");
    if (change === "cancel") approval.onClose();
    if (change === "party") emit("SESSIONS_REPLACE", [{ active: true, status: "online", activities: [{ ...game, session_id: "another" }] }]);
    if (change === "joined") emit("PRESENCE_UPDATE", { user: { id: "2" }, status: "online", activities: [game] });
    if (change === "blocked" || change === "pending") emit("RELATIONSHIP_ADD", { id: "2", type: change === "blocked" ? 2 : 3, user: { id: "2", username: "guest" } });
    if (change === "invisible" || change === "hidden") emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: {
      status: { showCurrentGame: change !== "hidden", status: change === "invisible" ? "invisible" : "online" } } });
    if (change === "channel") emit("CHANNEL_UPDATE", { id: "201", type: 1, recipient_ids: ["3"] });
    if (change === "embedded") emit("EMBEDDED_ACTIVITY_UPDATE_V2", { application_id: "42", launch_id: "900", composite_instance_id: "pc:202:900",
      location: { id: "202", channel_id: "202", kind: "pc" }, participants: [{ user_id: "1", session_id: "here" }] });
    if (change === "private") emit("LIBRARY_APPLICATION_UPDATE", { application: { id: "42", name: "Orbit" }, branch_id: "42", flags: 2,
      sku: { id: "45" }, entitlements: [{ user_id: "1", type: 1, sku_id: "45", application_id: "42" }] });
    if (change === "new login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
    if (change === "failure") io.send.mockRejectedValueOnce(new Error("unconfirmed"));
    await Promise.all([approval.onConfirm(), approval.onConfirm()]);
    expect(io.request).not.toHaveBeenCalled();
    if (change === "sent" || change === "failure") {
      expect(io.send.mock.calls).toEqual([["1", "here", { channelId: "201", audience: { type: 1, recipientIds: ["2"] },
        applicationId: "42", partyId: "party", activitySessionId: "game" }]]);
      if (change === "failure") expect(io.toast).toHaveBeenCalledWith("Failed to send invite", { kind: "error" });
    } else expect(io.send).not.toHaveBeenCalled();
    if (change === "joined") expect(entries("201")).toEqual([]);
  });

test.each(["new chat", "wrong peer", "joined", "cancel", "blocked", "switched", "new login", "request"])(
  "after opening a new DM check the peer and party again: %s", async change => {
    useSelectedChannelStore.setState({ channelId: "201" });
    expect(memberAction("3")).toBeUndefined();
    const approval = review("4");
    io.request.mockImplementationOnce(async () => {
      if (change === "joined") emit("PRESENCE_UPDATE", { user: friend, status: "online", activities: [game] });
      if (change === "switched") useSelectedChannelStore.setState({ channelId: group.id });
      if (change === "blocked") emit("RELATIONSHIP_ADD", { id: "4", type: 2, user: friend });
      if (change === "cancel") approval.onClose();
      if (change === "new login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
      return { status: 200, body: { id: "203", type: 1, recipient_ids: [change === "wrong peer" ? "3" : "4"], is_message_request: change === "request" } };
    });
    await approval.onConfirm();
    expect(io.request).toHaveBeenCalledOnce();
    expect(io.request.mock.calls[0][3]).toEqual({ recipients: ["4"] });
    if (change === "new chat") expect(io.send.mock.calls).toEqual([["1", "here", { channelId: "203", audience: { type: 1, recipientIds: ["4"] },
      applicationId: "42", partyId: "party", activitySessionId: "game" }]]);
    else expect(io.send).not.toHaveBeenCalled();
  });

const show = { ...game, type: 3, flags: 16, sync_id: "private-video", details: "Unshared movie title" };

function watches(id: string) {
  const channel = getChannel(id);
  if (!channel) throw new Error("Missing test channel");
  useSelectedChannelStore.setState({ channelId: id });
  const items: MenuEntry[] = [];
  appendWatchInvites(items, channel);
  return items;
}

test("Watch excludes streams, stages, embedded, listening and inactive or private parties", () => {
  emit("SESSIONS_REPLACE", [{ active: false, activities: [show] }]);
  expect(watches("201")).toEqual([]);
  emit("SESSIONS_REPLACE", [{ active: true, activities: [game, { ...show, flags: 0 }, { ...show, flags: 272 },
    { ...show, platform: "embedded" }, { ...show, type: 2 }, { ...show, type: 1 }, { ...show, session_id: "" },
    { ...show, application_id: undefined }, { ...show, party: { id: "spotify:1" } }] }]);
  expect(watches("201")).toEqual([]);
  emit("SESSIONS_REPLACE", [{ active: true, activities: [show] }]);
  expect(entries("201")).toEqual([]);
  expect(memberAction("2")).toBeUndefined();
  emit("PRESENCE_UPDATE", { user: { id: "2" }, status: "online", activities: [show] });
  expect(watches("201")).toEqual([]);
});

test.each(["approved", "gateway", "cancel", "session", "joined", "blocked", "login", "chat", "members", "hidden"])("reviewed Watch delivery: %s", async change => {
  const groupChat = change === "members" || change === "gateway";
  const host = change === "gateway" ? { ...show, party: undefined, session_id: undefined } : show;
  emit("SESSIONS_REPLACE", [{ active: true, activities: [host] }]);
  const first = watches(groupChat ? "202" : "201")[0];
  if (first?.type !== "item") throw new Error("No Watch invitation");
  expect(first.label).toBe(groupChat ? "Invite Tournament to Watch Orbit" : "Invite guest to Watch Orbit");
  first.action?.();
  const { onClose, onConfirm } = io.open.mock.calls[0][0](() => {}).props;
  expect(io.send).not.toHaveBeenCalled();
  if (change === "cancel") onClose();
  if (change === "session") emit("SESSIONS_REPLACE", [{ active: true, activities: [{ ...show, session_id: "next" }] }]);
  if (change === "joined") emit("PRESENCE_UPDATE", { user: { id: "2" }, status: "online", activities: [show] });
  if (change === "blocked") emit("RELATIONSHIP_ADD", { id: "2", type: 2, user: { id: "2", username: "guest" } });
  if (change === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  if (change === "chat") useSelectedChannelStore.setState({ channelId: "202" });
  if (change === "members") emit("CHANNEL_UPDATE", { ...group, recipient_ids: ["2"] });
  if (change === "hidden") emit("SESSIONS_REPLACE", [{ active: true, activities: [], hidden_activities: [show] }]);
  await Promise.all([onConfirm(), onConfirm()]);
  if (change === "approved" || change === "gateway") expect(io.send.mock.calls).toEqual([["1", "here", {
    name: "Orbit", channelId: groupChat ? "202" : "201", audience: groupChat ? { type: 3, recipientIds: ["2", "3"] } : { type: 1, recipientIds: ["2"] },
    applicationId: "42", partyId: host.party?.id ?? "", activitySessionId: host.session_id ?? "",
  }]]);
  else expect(io.send).not.toHaveBeenCalled();
});

test("only the active session’s non-embedded, open games have an invitation action", () => {
  emit("SESSIONS_REPLACE", [{ active: false, activities: [game] }, { active: true, activities: [
    { ...game, flags: 258 }, { ...game, type: 2 }, { ...game, flags: 0 }, { ...game, party: { id: "party", size: [4, 4] } },
  ] }]);
  expect(entries("201")).toEqual([]);
});
