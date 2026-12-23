import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { create } from "zustand";
import type { MenuEntry } from "@/components/common";
import { ChannelType, RelationshipType, type User } from "@/discord/types";
import { t } from "@/i18n";
import { loadApplication } from "@/stores/applications";
import { getChannel } from "@/stores/channel";
import { emit } from "@/stores/dispatcher";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useUserStore } from "@/stores/user";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { useMemberGameActions } from "./ProfileGameActions";

const io = vi.hoisted(() => ({
  request: vi.fn(), ask: vi.fn(), join: vi.fn(), launchable: vi.fn(), destination: vi.fn(), local: vi.fn(),
  open: vi.fn(), navigate: vi.fn(), toast: vi.fn(),
}));
vi.mock("@/platform/native", () => ({ DiscordService: { request: io.request }, proxied: (url: string) => url,
  AppService: { askToJoinGame: io.ask, joinGame: io.join, launchableGame: io.launchable } }));
vi.mock("@/views/activities/CloudPlay", () => ({ useLocalGameTarget: io.local, useNativeGameTarget: io.destination }));
vi.mock("@/views/menus/shared", () => ({ openModal: io.open }));
vi.mock("@/router", async load => ({ ...await load<object>(), navigate: io.navigate }));
vi.mock("@/extensions/registry", () => ({ showToast: io.toast }));
vi.mock("@/views/audio/liveVoice", () => ({ useLiveVoice: create(() => ({ call: null })) }));

const host: User = { id: "20", username: "player", discriminator: "0", avatar: null, global_name: null };
const game = { name: "Moonvale", type: 0, application_id: "42", session_id: "host", flags: 66, party: { id: "party", size: [1, 4] } };
const target = { applicationId: "42", activitySessionId: "host", partyId: "party", userId: host.id };
const dm = { type: ChannelType.DM, id: "80", recipient_ids: [host.id] };

beforeEach(async () => {
  io.request.mockResolvedValue({ status: 200, body: [{ id: "42", name: "Moonvale" }] });
  io.local.mockImplementation((id?: string) => id);
  io.destination.mockImplementation((_: string, id?: string) => id && "connected");
  io.ask.mockResolvedValue({ status: 200, body: dm });
  io.launchable.mockResolvedValue("42");
  io.join.mockResolvedValue({ status: 200, body: null });
  emit("READY", { user: { id: "10", username: "me" }, users: [host], session_id: "here", auth_session_id_hash: "account", guilds: [] });
  emit("PRESENCE_UPDATE", { user: host, status: "online", activities: [
    { ...game, flags: 258, application_id: "99" }, { ...game, session_id: "" }, game, { ...game, session_id: "other" },
  ] });
  await loadApplication("42", true);
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

function entries(enabled = true) {
  for (const store of [useUserStore, useEmbeddedActivitiesStore]) Object.assign(store.getInitialState(), store.getState());
  let items: MenuEntry[] = [];
  function Menu() {
    items = useMemberGameActions(host, enabled);
    return null;
  }
  renderToStaticMarkup(<Menu />);
  return items;
}

function approval() {
  const [item] = entries();
  if (item?.type !== "item" || !item.action) throw new Error("Missing game action");
  item.action();
  return io.open.mock.calls[0][0](vi.fn()).props;
}

test("one peer game opens a single confirmed request and only its private conversation", async () => {
  expect(entries()).toMatchObject([{ label: t("OKsSCR"), subtext: game.name, disabled: false }]);
  const { onConfirm } = approval();
  expect(io.ask).not.toHaveBeenCalled();
  await Promise.all([onConfirm(), onConfirm()]);
  expect(io.ask).toHaveBeenCalledExactlyOnceWith("10", "here", target);
  expect(io.navigate).toHaveBeenCalledExactlyOnceWith("/channels/@me/80");
  expect(io.join).not.toHaveBeenCalled();
});

test("a direct join never falls back to asking or launching, and a joined party is inert", async () => {
  emit("RELATIONSHIP_ADD", { id: host.id, type: RelationshipType.FRIEND });
  io.destination.mockReturnValueOnce("");
  expect(entries()).toMatchObject([{ label: t("VJlc0S"), subtext: game.name, disabled: true, action: undefined }]);
  const { onConfirm } = approval();
  expect(io.join).not.toHaveBeenCalled();
  await Promise.all([onConfirm(), onConfirm()]);
  expect(io.join).toHaveBeenCalledExactlyOnceWith("10", "here", { target, destination: "connected", channelId: undefined, messageId: undefined });
  expect(io.ask).not.toHaveBeenCalled();
  emit("SESSIONS_REPLACE", [{ active: true, activities: [game] }]);
  expect(entries()).toMatchObject([{ label: t("DPfdsq"), subtext: game.name, disabled: true, action: undefined }]);
});

test("URL-capable requests still send a native request, with no local launch requirement", async () => {
  emit("PRESENCE_UPDATE", { user: host, status: "online", activities: [{ ...game, flags: 2 | (1 << 11) }] });
  await approval().onConfirm();
  expect(io.launchable).not.toHaveBeenCalled();
  expect(io.ask).toHaveBeenCalledExactlyOnceWith("10", "here", target);
});

test("a replacement session cannot receive an already confirmed player's direct join", async () => {
  emit("RELATIONSHIP_ADD", { id: host.id, type: RelationshipType.FRIEND });
  const { onConfirm } = approval();
  emit("PRESENCE_UPDATE", { user: host, status: "online", activities: [{ ...game, session_id: "new" }] });
  await onConfirm();
  expect(io.join).not.toHaveBeenCalled();
  expect(io.ask).not.toHaveBeenCalled();
});

test.each(["login", "activity", "blocked", "hidden", "joined", "privacy"])("request approval rejects changed %s during availability check", async change => {
  const pending = approval().onConfirm();
  if (change === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  if (change === "activity") emit("PRESENCE_UPDATE", { user: host, status: "online", activities: [{ ...game, session_id: "next" }] });
  if (change === "blocked") emit("RELATIONSHIP_ADD", { id: host.id, type: RelationshipType.BLOCKED });
  if (change === "hidden") useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
  if (change === "joined") emit("SESSIONS_REPLACE", [{ active: true, activities: [game] }]);
  if (change === "privacy") emit("RELATIONSHIP_ADD", { id: host.id, type: RelationshipType.FRIEND });
  await pending;
  expect(io.ask).not.toHaveBeenCalled();
  expect(io.navigate).not.toHaveBeenCalled();
});

test.each([{ recipient_ids: ["21"] }, { recipient_ids: [host.id, "21"] }, { recipients: [{ ...host, id: "21" }] }, { is_spam: true }])(
  "a mismatched or hidden request result cannot enter the channel cache %#", async patch => {
    io.ask.mockResolvedValue({ status: 200, body: { ...dm, ...patch } });
    await approval().onConfirm();
    expect(getChannel(dm.id)).toBeUndefined();
    expect(io.navigate).not.toHaveBeenCalled();
  });

test("disabled, ignored, spam and hidden peers have no party control", () => {
  expect(entries(false)).toEqual([]);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: host.id });
  expect(entries()).toEqual([]);
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: host.id });
  emit("RELATIONSHIP_ADD", { id: host.id, type: RelationshipType.INCOMING_REQUEST, is_spam_request: true });
  expect(entries()).toEqual([]);
  emit("RELATIONSHIP_REMOVE", { id: host.id });
  emit("CHANNEL_CREATE", { ...dm, is_message_request: true });
  expect(entries()).toEqual([]);
});
