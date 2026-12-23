import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MenuEntry } from "@/components/common";
import { ChannelType } from "@/discord/types";
import { closeMainActivity, launchMainActivity, registerActivityReady, useMainActivityStore } from "@/stores/actions/mainActivity";
import { loadApplication } from "@/stores/applications";
import { getChannel } from "@/stores/channel";
import { roomJoin, useChannelRooms, type ChannelRoom } from "@/stores/channelRooms";
import { emit } from "@/stores/dispatcher";
import { useSelectedChannelStore } from "@/stores/selected";
import { murmurhash3 } from "@/utils/murmurhash";
import { RoomPreview } from "@/views/guilds/ChannelActivityPreview";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { Permissions as P } from "@/utils/permissions";
import { useChannelActivityMenu } from "./ChannelActivityMenu";

const io = vi.hoisted(() => ({ request: vi.fn(), open: vi.fn(), toast: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: io.request }, AppService: {}, proxied: (url: string) => url }));
vi.mock("@/extensions/registry", () => ({ showToast: io.toast }));
vi.mock("@/views/menus/shared", () => ({ openModal: io.open }));

const app = { id: "42", name: "Orbit", flags: 0, embedded_surfaces: [0], embedded_activity_config: { supported_platforms: ["web"] } };
const permissions = P.VIEW_CHANNEL | P.CONNECT | P.SEND_MESSAGES | P.CREATE_INSTANT_INVITE | P.USE_EMBEDDED_ACTIVITIES;
const self = { user_id: "1", session_id: "here" }, peer = { user_id: "2", session_id: "remote" };
const room = (id: string, launch = "9", participants = [peer]) => ({
  application_id: app.id, launch_id: launch, composite_instance_id: `gc:${id}:${launch}`,
  location: { id, kind: "gc", channel_id: id, guild_id: "100" }, participants,
});
const ready = { user: { id: "1", username: "local" }, session_id: "here", auth_session_id_hash: "account",
  users: [{ id: "2", username: "peer" }, { id: "3", username: "other" }],
  private_channels: [{ id: "21", type: ChannelType.GROUP_DM, recipient_ids: ["2", "3"] }],
  guilds: [{ id: "100", name: "Club", owner_id: "2", roles: [{ id: "100", permissions: String(permissions) }],
    members: [{ user_id: "1", roles: [] }], channels: [
      { id: "11", type: ChannelType.GUILD_TEXT, name: "play" }, { id: "12", type: ChannelType.GUILD_TEXT, name: "chat" },
      { id: "13", type: ChannelType.GUILD_VOICE, name: "Game" },
    ], activity_instances: [room("11"), room("13")] }] };

beforeEach(async () => {
  emit("READY", ready);
  useSelectedChannelStore.setState({ channelId: "12" });
  io.request.mockResolvedValue({ status: 200, body: [app] });
  await loadApplication(app.id, true);
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

function entries(id = "11") {
  let groups: MenuEntry[][] = [];
  function Menu() {
    groups = useChannelActivityMenu(getChannel(id));
    return null;
  }
  renderToStaticMarkup(createElement(Menu));
  return groups.flat().filter(entry => entry.type === "item");
}
function sidebar(id = "11") {
  const channel = getChannel(id);
  if (!channel) throw new Error("Missing sidebar channel");
  const current = channel;
  let rooms: readonly ChannelRoom[] = [];
  function Cards() {
    rooms = useChannelRooms("100").get(id) ?? [];
    return rooms.map(room => createElement(RoomPreview, { key: room.app.id, room, channel: current, close: vi.fn() }));
  }
  const markup = renderToStaticMarkup(createElement(Cards));
  return { markup, rooms, join: rooms[0] && roomJoin(channel, rooms[0])?.join };
}

function deny(id: string, bit: bigint) {
  emit("CHANNEL_UPDATE", { id, permission_overwrites: [{ type: 1, id: "1", deny: String(bit), allow: "0" }] });
}
function joined() {
  const target = { guildId: "100", channelId: "11", instanceId: "gc:11:9" };
  launchMainActivity(app.id, {}, target);
  const launch = useMainActivityStore.getState().launch;
  if (!launch) throw new Error("Missing activity");
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("11", "9", [peer, self]));
  expect(registerActivityReady(launch, target, "active")).toBe(true);
}

test("the sidebar can join a read-only room without enabling the chat menu or starting a new instance", () => {
  deny("11", P.SEND_MESSAGES);
  expect(entries()).toEqual([]);
  const { markup, join } = sidebar();
  expect(markup).toContain("Orbit");
  expect(markup).toContain(">Join<");
  emit("CHANNEL_UPDATE", { id: "11", last_message_id: "77" });
  if (!join) throw new Error("Expected a visible Join action");
  join();
  expect(useMainActivityStore.getState().launch?.destination).toEqual({ guildId: "100", channelId: "11", instanceId: "gc:11:9" });
});

test("only the first participant supplies current presence and duplicate sessions share one roster slot", () => {
  const show = (id: string, details: string, instance_id: string) => emit("PRESENCE_UPDATE", { user: { id }, status: "online",
    activities: [{ name: "Orbit", type: 0, application_id: app.id, details, state: "Camp", instance_id }] });
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("11", "9", [peer, { ...peer, session_id: "other" }, { ...peer, user_id: "3" }]));
  show("2", "Another room", "gc:13:9");
  show("3", "Not the first player", "gc:11:9");
  const { markup } = sidebar();
  expect(markup).not.toContain("Another room");
  expect(markup).not.toContain("Not the first player");
  expect(markup.match(/alt="peer"/g)).toHaveLength(1);
  expect(markup).toContain('alt="other"');
  show("2", "Current game discord.gg/shared", "gc:11:9");
  expect(sidebar().markup).toContain("Current game discord.gg/shared");
  const initial = useStreamerMode.getInitialState(), normal = { ...initial };
  try {
    Object.assign(initial, { enabled: true, hidePersonalInformation: false, hideInstantInvites: true });
    const masked = sidebar().markup;
    expect(masked).toContain("Current game");
    expect(masked).not.toContain("discord.gg/shared");
    initial.hidePersonalInformation = true;
    const hidden = sidebar().markup;
    expect(hidden).toContain("Orbit");
    expect(hidden).not.toMatch(/Current game|Camp|alt="peer"|alt="other"/);
  } finally { Object.assign(initial, normal); }
});

test.each(["replaced", "new leader", "block", "role", "missing", "age", "logout"])("a preview cannot join after %s", change => {
  const { join } = sidebar();
  if (change === "replaced") emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("11", "10"));
  if (change === "new leader") emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("11", "9", [{ ...peer, user_id: "3" }, peer]));
  if (change === "block") emit("RELATIONSHIP_ADD", { type: 2, id: peer.user_id, user: ready.users[0] });
  if (change === "role") deny("11", P.USE_EMBEDDED_ACTIVITIES);
  if (change === "missing") emit("EMBEDDED_ACTIVITY_UPDATE_V2", { application_id: app.id, location: { id: "11" } });
  if (change === "age") emit("CHANNEL_UPDATE", { id: "11", nsfw: true });
  if (change === "logout") emit("LOGOUT", null);
  if (!join) throw new Error("Expected a visible Join action");
  join();
  expect(useMainActivityStore.getState().launch).toBeNull();
  if (change !== "replaced" && change !== "new leader" && change !== "logout") expect(sidebar().rooms).toEqual([]);
});

test("pending and hidden classifications apply to each row, not every room of the same app", async () => {
  const filter = murmurhash3("2026-06-content-classification-embedded-activity-filter");
  emit("READY", { ...ready, apex_experiments: { assignments: { 1: { "1": { assignments: [[filter, 1]] } } } } });
  await loadApplication(app.id, true);
  expect(sidebar().rooms).toEqual([]);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...room("11"), content_classification: { loaded: true, data: {} } });
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...room("13"), content_classification: { loaded: true, data: { discord_classifications: 8 } } });
  expect(sidebar().markup).toContain("Orbit");
  expect(sidebar("13").rooms).toEqual([]);
});

test("a visible full voice room has a roster but no Join action", () => {
  emit("CHANNEL_UPDATE", { id: "13", user_limit: 1 });
  emit("VOICE_STATE_UPDATE", { ...peer, guild_id: "100", channel_id: "13" });
  const { markup, join } = sidebar("13");
  expect(markup).toContain('alt="peer"');
  expect(markup).not.toContain(">Join<");
  expect(join).toBeUndefined();
  deny("13", P.CONNECT);
  expect(sidebar("13").rooms).toEqual([]);
});
test("Join Activity reviews the exact right-clicked instance, not the active chat or a start", () => {
  expect(entries("12")).toEqual([]);
  const [join] = entries();
  expect(join).toMatchObject({ label: "Join Activity", subtext: "Orbit", disabled: false });
  emit("CHANNEL_PINS_UPDATE", { channel_id: "11", last_pin_timestamp: "2026-02-11T00:00:00Z" });
  join.action?.();
  expect(useMainActivityStore.getState().launch?.destination).toEqual({ guildId: "100", channelId: "11", instanceId: "gc:11:9" });
  expect(entries()[0]).toMatchObject({ label: "Joining", disabled: true });
});

test.each(["end", "replaced", "other device", "revoke", "lost chat", "selection", "new login", "ambiguous"])(
  "a join action cannot outlive its instance: %s", change => {
    const [join] = entries();
    if (change === "end") emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("11", "9", []));
    if (change === "replaced") emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("11", "10"));
    if (change === "other device") {
      emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("11", "9", [{ ...self, session_id: "phone" }]));
      expect(entries()[0]).toMatchObject({ label: "You can't join yourself", disabled: true });
    }
    if (change === "ambiguous") emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...room("11"), location: { ...room("11").location, id: "second" } });
    if (change === "revoke") deny("11", P.USE_EMBEDDED_ACTIVITIES);
    if (change === "lost chat") deny("11", P.SEND_MESSAGES);
    if (change === "selection") useSelectedChannelStore.setState({ channelId: "11" });
    if (change === "new login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
    join.action?.();
    expect(useMainActivityStore.getState().launch).toBeNull();
    if (["end", "ambiguous", "revoke", "lost chat"].includes(change)) expect(entries()).toEqual([]);
  });

test("no native host means no link, and a live host cannot confer link authority on a private destination", () => {
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("11", "9", [peer, self]));
  expect(entries()).toMatchObject([{ label: "Joined", disabled: true }]);
  joined();
  expect(entries()).toMatchObject([{ label: "Invite to Join" }, { label: "Joined", disabled: true }]);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...room("21"), composite_instance_id: "pc:21:9", location: { id: "21", channel_id: "21", kind: "pc" } });
  expect(entries("21")).toMatchObject([{ label: "Join Activity" }]);
  emit("RELATIONSHIP_ADD", { type: 2, id: "2", user: { id: "2", username: "peer" } });
  expect(entries("21")).toEqual([]);
});

test("a voice invitation only requires link and join access, not permission to send a message", () => {
  joined();
  deny("13", P.SEND_MESSAGES);
  expect(entries("13")).toMatchObject([{ label: "Invite to Join" }, { label: "Join Activity" }]);
  deny("13", P.CREATE_INSTANT_INVITE);
  expect(entries("13")).toMatchObject([{ label: "Join Activity" }]);
  deny("13", P.CONNECT);
  expect(entries("13")).toEqual([]);
});

test("an invite survives unrelated traffic in both the source and destination", () => {
  joined();
  const [invite] = entries("13");
  for (const id of ["11", "13"]) emit("CHANNEL_UPDATE", { id, last_message_id: "456" });
  invite.action?.();
  expect(io.open).toHaveBeenCalledOnce();
});

test("another activity waits for an answer before it takes the place of a shared one", async () => {
  joined();
  const { launch } = useMainActivityStore.getState();
  launchMainActivity("55");
  await vi.dynamicImportSettled();
  expect(io.open).toHaveBeenCalledOnce();
  expect(useMainActivityStore.getState().launch).toBe(launch);
});

test.each(["source", "destination", "permission", "close", "session", "rename"])("a stale %s cannot open the server link dialog", change => {
  joined();
  const [invite] = entries("13");
  expect(invite.label).toBe("Invite to Join");
  if (change === "source") emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("11", "10", [self]));
  if (change === "destination") emit("EMBEDDED_ACTIVITY_UPDATE_V2", room("13", "10"));
  if (change === "rename") emit("CHANNEL_UPDATE", { id: "11", name: "secret" });
  if (change === "permission") deny("11", P.CREATE_INSTANT_INVITE);
  const { launch } = useMainActivityStore.getState();
  if (change === "close" && launch) closeMainActivity(launch);
  if (change === "session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "another" });
  invite.action?.();
  expect(io.open).not.toHaveBeenCalled();
  expect(io.toast).toHaveBeenCalledWith("Failed to send invite", { kind: "error" });
});
