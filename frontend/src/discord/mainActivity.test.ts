import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { activityLaunchLink, activityLinkParts, mainActivityEligible, validActivityCustomId } from "./mainActivity";
import { beginActivityFrame, canLaunchMainActivity, closeMainActivity, launchChannelPlay, launchOrFocusActivity, launchMainActivity, openActivityBookmark, registerActivityReady, reloadActivityFrame, setActivityPIP, useMainActivityStore, watchActivityRoute } from "@/stores/actions/mainActivity";
import { MainActivityHeader } from "@/views/activities/MainActivityHeader";
import { getRoute, navigate } from "@/router";
import { emit } from "@/stores/dispatcher";
import { select } from "@/stores/selected";
import "@/stores/user";

const service = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock("@/stores/activityLinks", () => ({ loadActivityLink: service.lookup }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: service.request }, AppService: { setLocation: async () => {} }, proxied: (url: string) => url }));

vi.mock("@/views/menus/alert", () => ({ openAlert: ({ onConfirm }: { onConfirm(): void }) => onConfirm() }));
const switched = (from: unknown) => vi.waitFor(() => expect(useMainActivityStore.getState().launch).not.toBe(from));

const app = { id: "42", name: "Orbit", embedded_surfaces: [0], flags: 512 };
const ready = { user: { id: "10" }, guilds: [], session_id: "connected", auth_session_id_hash: "account" };

afterEach(() => {
  useMainActivityStore.setState({ launch: null, room: null, ready: false, pip: false });
  navigate("/channels/@me");
  select(null, null);
  emit("LOGOUT", null);
  vi.resetAllMocks();
});

test("MAIN receives only bounded launch codes and canonical referrers, never a link channel", () => {
  const hint = { customId: "room&guild_id=14", referrerId: "20", linkId: "0-145", channelId: "7" };
  expect(activityLaunchLink(hint, "alternate", "1")).toEqual({ customId: "room&guild_id=14", referrerId: "20" });
  expect(activityLaunchLink({}, "alternate", "1")).toEqual({ customId: "alternate", referrerId: "1" });
  expect(activityLaunchLink({ customId: "x".repeat(65), referrerId: "18446744073709551616" })).toEqual({});
  expect(validActivityCustomId("𐐷".repeat(32))).toBe(true);
  for (const id of ["𐐷".repeat(33), "a\u0000", "\udefa", "\u202ditem", "\u2067", "bad\ufffd", 4]) {
    expect(validActivityCustomId(id)).toBe(false);
  }
  expect(activityLinkParts("0-123")).toEqual({ type: "managed", id: "123" });
  expect(activityLinkParts("1-456")).toEqual({ type: "quick", id: "456" });
  for (const invalid of ["2-1", "1-12-34", "0-1?", "0-../2", "1-123456789012345678901"]) expect(activityLinkParts(invalid)).toBeUndefined();
});

test("direct clicks resolve a link code once and a different room renews consent", async () => {
  emit("READY", ready);
  service.request.mockResolvedValue({ status: 200, body: [app] });
  service.lookup.mockResolvedValue({ customId: "room1" });
  expect(await openActivityBookmark("42", { linkId: "1-555", channelId: "4" }, "10")).toBe(true);
  const first = useMainActivityStore.getState().launch;
  expect(first?.link).toEqual({ customId: "room1" });
  expect(await openActivityBookmark("42", { linkId: "1-555", customId: "room2", referrerId: "2" }, "10")).toBe(true);
  if (first) closeMainActivity(first);
  expect(useMainActivityStore.getState().launch?.link).toEqual({ customId: "room2", referrerId: "2" });
  expect(service.lookup).toHaveBeenCalledOnce();
});

test("channel links bind consent to the selected room rather than the URL and pin the expected instance", async () => {
  emit("READY", { ...ready, users: [{ id: "2", username: "Peer" }], private_channels: [{ id: "5", type: 1, recipient_ids: ["2"] }] });
  select(null, "5");
  service.request.mockResolvedValue({ status: 200, body: [{ ...app, flags: 0 }] });
  expect(await openActivityBookmark("42", { channelId: "4" }, "10")).toBe(true);
  const start = useMainActivityStore.getState().launch;
  expect(start?.destination).toEqual({ channelId: "5" });
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", {
    application_id: "42", launch_id: "123", composite_instance_id: "pc:5:123",
    location: { id: "5", kind: "pc", channel_id: "5" }, participants: [{ user_id: "2", session_id: "peer" }],
  });
  expect(await openActivityBookmark("42", {}, "10")).toBe(true);
  const join = useMainActivityStore.getState().launch;
  expect(join?.destination).toEqual({ channelId: "5", instanceId: "pc:5:123" });
  if (start) closeMainActivity(start);
  expect(useMainActivityStore.getState().launch).toBe(join);
  launchMainActivity("42", {}, { botId: "2" });
  expect(useMainActivityStore.getState().launch?.destination).toEqual({ botId: "2" });
  launchMainActivity("42");
  expect(useMainActivityStore.getState().launch?.destination).toBeUndefined();
});

const room = { channelId: "5", instanceId: "pc:5:123" };
const inDM = { ...ready, users: [{ id: "2", username: "Peer" }], private_channels: [{ id: "5", type: 1, recipient_ids: ["2"] }] };
const playing = {
  application_id: "42", launch_id: "123", composite_instance_id: room.instanceId,
  location: { id: "5", kind: "pc", channel_id: "5" },
  participants: [{ user_id: "10", session_id: "connected" }, { user_id: "2", session_id: "peer" }],
};

test("leaving a joined room minimizes it and expanding navigates to the confirmed room without rejoining", async () => {
  emit("READY", inDM);
  navigate("/channels/@me/5");
  service.request.mockResolvedValue({ status: 200, body: [{ ...app, flags: 0 }] });
  expect(await openActivityBookmark("42", {}, "10")).toBe(true);
  const joined = useMainActivityStore.getState().launch;
  if (!joined) throw new Error("Missing joined player");
  expect(joined.destination).toEqual({ channelId: "5" });
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", playing);
  registerActivityReady(joined, room);
  let reviewing = false;
  const stop = watchActivityRoute(joined, () => closeMainActivity(joined), () => reviewing);
  try {
    navigate("/discovery/servers");
    expect(useMainActivityStore.getState().pip).toBe(true);
    const header = () => renderToStaticMarkup(createElement(MainActivityHeader, {
      app, room: useMainActivityStore.getState().room, pip: true, toggle: vi.fn(), close: vi.fn(), fail: vi.fn(),
    }));
    expect(header()).toContain('alt="Peer"');
    launchMainActivity("42", {}, room);
    expect(useMainActivityStore.getState().launch).toBe(joined);
    expect(useMainActivityStore.getState().pip).toBe(false);
    expect(getRoute()).toMatchObject({ name: "channel", channelId: "5" });
    setActivityPIP(joined, true);
    navigate("/channels/@me");
    emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...playing, composite_instance_id: "pc:5:456", launch_id: "456" });
    expect(header()).not.toContain('alt="Peer"');
    setActivityPIP(joined, false);
    expect(getRoute()).toMatchObject({ name: "channel", channelId: null });
    reviewing = true;
    navigate("/discovery/servers");
    expect(useMainActivityStore.getState().launch).toBeNull();
  } finally { stop(); }
});

test.each([false, true])("Discover and Quests return to the confirmed game without replacing its link or opening a DM (DM: %s)", async (dm) => {
  const game = { ...app, bot: { id: "42" }, flags: dm ? 0 : 512 };
  emit("READY", inDM);
  navigate("/channels/@me/5");
  service.request.mockResolvedValue({ status: 200, body: [game] });
  expect(await openActivityBookmark(game.id, {}, "10")).toBe(true);
  launchMainActivity(game.id, { customId: "level-3" }, room);
  const current = useMainActivityStore.getState().launch;
  if (!current) throw new Error("Missing current game");
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", playing);
  registerActivityReady(current, room);
  const stop = watchActivityRoute(current, () => closeMainActivity(current), () => false);
  try {
    const profile = `/discovery/applications/${game.id}`;
    const botId = dm ? game.bot.id : undefined;
    for (const source of [profile, "/quest-home#123"]) {
      navigate(source);
      expect(useMainActivityStore.getState().pip).toBe(true);
      launchOrFocusActivity(game, botId, source === profile ? undefined : () => navigate("/quest-home"));
      expect(getRoute()).toMatchObject({ name: "channel", channelId: "5" });
      expect(useMainActivityStore.getState().launch).toBe(current);
      expect(useMainActivityStore.getState().pip).toBe(false);
    }
    navigate(profile);
    emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...playing, participants: [{ user_id: "2", session_id: "peer" }] });
    launchOrFocusActivity(game, botId);
    expect(getRoute().name).not.toBe("channel");
    expect(useMainActivityStore.getState().pip).toBe(true);
    expect(useMainActivityStore.getState().launch).toBe(current);
    launchOrFocusActivity({ ...game, id: "44", bot: { id: "44" } }, dm ? "44" : undefined);
    await switched(current);
    expect(useMainActivityStore.getState().launch).toMatchObject({ applicationId: "44", link: {}, destination: dm ? { botId: "44" } : undefined });
    expect(useMainActivityStore.getState().room).toBeNull();
    expect(service.request).toHaveBeenCalledOnce();
  } finally { stop(); }
});

test("a Directory click cannot turn an installed channel frame or an unverified DM target into a launch", () => {
  emit("READY", ready);
  launchOrFocusActivity(app);
  launchOrFocusActivity({ ...app, bot: { id: "42" }, embedded_surfaces: [1] });
  launchOrFocusActivity({ ...app, bot: { id: "42" }, flags: 0 }, "43");
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("channel hints cannot minimize or preserve a frame before a matching READY", () => {
  emit("READY", inDM);
  launchMainActivity("42", {}, room);
  const launch = useMainActivityStore.getState().launch;
  if (!launch) throw new Error("Missing launch");
  registerActivityReady(launch, { ...room, channelId: "9" });
  registerActivityReady(launch, { ...room, instanceId: "pc:5:456" });
  setActivityPIP(launch, true);
  expect(useMainActivityStore.getState()).toMatchObject({ room: null, pip: false });
  const stop = watchActivityRoute(launch, () => closeMainActivity(launch), () => false);
  try {
    navigate("/discovery/servers");
    expect(useMainActivityStore.getState().launch).toBeNull();
  } finally { stop(); }
});

test("a standalone game floats only after READY and refocuses without losing its link or changing chat", async () => {
  const game = { ...app, bot: { id: "42" } };
  emit("READY", inDM);
  navigate("/discovery/applications/42");
  service.request.mockResolvedValue({ status: 200, body: [game] });
  expect(await openActivityBookmark(game.id, { customId: "level-3" }, "10")).toBe(true);
  const current = useMainActivityStore.getState().launch;
  if (!current) throw new Error("Missing standalone game");
  setActivityPIP(current, true);
  expect(useMainActivityStore.getState().pip).toBe(false);
  expect(registerActivityReady(current, room)).toBe(false);
  expect(registerActivityReady(current)).toBe(true);
  let reviewing = false;
  const stop = watchActivityRoute(current, () => closeMainActivity(current), () => reviewing);
  try {
    navigate("/channels/@me/5");
    expect(useMainActivityStore.getState()).toMatchObject({ pip: true, ready: true, room: null });
    setActivityPIP(current, false);
    expect(getRoute()).toMatchObject({ name: "channel", channelId: "5" });
    expect(useMainActivityStore.getState().pip).toBe(false);
    navigate("/discovery/applications/42");
    const profile = getRoute();
    launchOrFocusActivity(game);
    expect(useMainActivityStore.getState().launch).toBe(current);
    expect(current.link.customId).toBe("level-3");
    expect(useMainActivityStore.getState().pip).toBe(false);
    expect(getRoute()).toBe(profile);
    expect(service.request).toHaveBeenCalledOnce();
    reviewing = true;
    navigate("/channels/@me");
    expect(useMainActivityStore.getState()).toMatchObject({ launch: null, ready: false, pip: false });
  } finally { stop(); }
});

test("a late standalone READY cannot minimize a replacement, and an App Channel stays in its own frame", () => {
  emit("READY", ready);
  launchMainActivity("42");
  const old = useMainActivityStore.getState().launch;
  if (!old) throw new Error("Missing standalone game");
  launchMainActivity("42", {}, { channelId: "5", guildId: "6", appChannel: true });
  const current = useMainActivityStore.getState().launch;
  if (!current) throw new Error("Missing App Channel");
  expect(registerActivityReady(old)).toBe(false);
  expect(registerActivityReady(current)).toBe(true);
  setActivityPIP(current, true);
  expect(useMainActivityStore.getState().pip).toBe(false);
  const stop = watchActivityRoute(current, () => closeMainActivity(current), () => false);
  try {
    navigate("/discovery/servers");
    expect(useMainActivityStore.getState().launch).toBeNull();
  } finally { stop(); }
});

const launcherGuild = { id: "20", owner_id: "10", members: [{ user_id: "10", roles: [] }], roles: [], channels: [
  { id: "21", type: 0, guild_id: "20" }, { id: "22", type: 2, guild_id: "20" },
] };
const playTarget = { guildId: "20", channelId: "21" };
const source = { ...playTarget, guildSource: true as const };

test("only an explicit guild start supplies MAIN context, not a link, directory launch or DM", async () => {
  const game = { ...app, bot: { id: "42" } };
  emit("READY", { ...inDM, guilds: [launcherGuild] });
  service.request.mockResolvedValue({ status: 200, body: [game] });
  const current = () => useMainActivityStore.getState().launch;
  navigate("/channels/20/21");
  expect(await openActivityBookmark(game.id, { channelId: "21" }, "10")).toBe(true);
  expect(current()?.destination).toBeUndefined();
  launchChannelPlay(game, playTarget);
  const guildLaunch = current();
  if (!guildLaunch) throw new Error("Missing standalone game");
  expect(guildLaunch.destination).toEqual(source);
  expect(registerActivityReady(guildLaunch, { ...playTarget, instanceId: "gc:21:7" })).toBe(false);
  expect(registerActivityReady(guildLaunch)).toBe(true);
  setActivityPIP(guildLaunch, true);
  expect(useMainActivityStore.getState()).toMatchObject({ pip: true, room: null });
  navigate("/channels/@me/5");
  setActivityPIP(guildLaunch, false);
  expect(useMainActivityStore.getState()).toMatchObject({ launch: guildLaunch, pip: false });
  expect(getRoute()).toMatchObject({ channelId: "5" });
  launchChannelPlay(game, { channelId: "5" });
  expect(current()?.destination).toBeUndefined();
  navigate("/channels/20/21");
  launchChannelPlay(game, playTarget);
  expect(current()?.destination).toEqual(source);
  launchOrFocusActivity(game);
  expect(current()?.destination).toBeUndefined();
  expect(service.request).toHaveBeenCalledOnce();
});

test("a newly occupied room invalidates Start and an explicit Join still pins the activity instance", () => {
  emit("READY", { ...ready, guilds: [launcherGuild] });
  navigate("/channels/20/21");
  const current = () => useMainActivityStore.getState().launch;
  launchChannelPlay({ ...app, flags: 0 }, playTarget);
  expect(current()?.destination).toEqual(playTarget);
  launchChannelPlay(app, playTarget);
  expect(current()?.destination).toEqual(source);
  const active = current();
  if (active) closeMainActivity(active);
  const instanceId = "gc:21:7";
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { application_id: "42", launch_id: "7", composite_instance_id: instanceId,
    location: { id: "21", kind: "gc", channel_id: "21", guild_id: "20" }, participants: [{ user_id: "11", session_id: "other" }] });
  launchChannelPlay(app, playTarget);
  expect(current()).toBeNull();
  launchChannelPlay(app, { ...playTarget, instanceId });
  expect(current()?.destination).toEqual({ ...playTarget, instanceId });
});

test("source IDs need the visible current guild and cannot be supplied by a link, test frame or bot", () => {
  emit("READY", { ...ready, guilds: [launcherGuild] });
  navigate("/channels/20/22");
  launchChannelPlay(app, playTarget);
  for (const bad of [{ ...source, botId: "42" }, { ...source, instanceId: "other" }, { ...source, appChannel: true as const },
    { ...source, guildId: undefined }, { ...source, voiceCallId: "test" }]) {
    expect(canLaunchMainActivity(app, bad)).toBe(false);
    launchMainActivity(app.id, {}, bad);
  }
  launchMainActivity(app.id, { customId: "share" }, source);
  expect(useMainActivityStore.getState().launch).toBeNull();
  launchChannelPlay(app, { guildId: "20", channelId: "22" });
  expect(useMainActivityStore.getState().launch?.destination).toEqual({ ...source, channelId: "22" });
  expect(canLaunchMainActivity({ ...app, flags_new: "0" }, source)).toBe(false);
  expect(canLaunchMainActivity(app, { ...source, guildId: "30" })).toBe(false);
  expect(canLaunchMainActivity(app, source)).toBe(true);
  emit("CHANNEL_UPDATE", { id: "21", nsfw: true });
  expect(canLaunchMainActivity(app, source)).toBe(false);
  emit("RELATIONSHIP_ADD", { id: "42", type: 2 });
  expect(canLaunchMainActivity(app, { ...source, channelId: "22" })).toBe(false);
  expect(service.request).not.toHaveBeenCalled();
});

test("an assigned app is scoped to one local call and never joins, floats or inherits a link", () => {
  emit("READY", ready);
  const target = { channelId: "5", guildId: "6", voiceCallId: "call-A" };
  const current = () => useMainActivityStore.getState().launch;
  for (const invalid of [{ ...target, instanceId: "room" }, { ...target, appChannel: true as const }, { ...target, voiceCallId: "" }]) {
    launchMainActivity("42", {}, invalid);
    expect(current()).toBeNull();
  }
  launchMainActivity("42", { customId: "external" }, target);
  expect(current()).toBeNull();
  launchMainActivity("42", {}, target);
  const first = current();
  if (!first) throw new Error("Missing voice frame");
  expect(registerActivityReady(first, { ...room, guildId: "6" })).toBe(false);
  expect(registerActivityReady(first)).toBe(true);
  setActivityPIP(first, true);
  expect(useMainActivityStore.getState().pip).toBe(false);
  launchMainActivity("42", {}, { ...target, voiceCallId: "call-B" });
  closeMainActivity(first);
  const next = current();
  if (!next) throw new Error("Stale dismissal ended the next call");
  expect(next.destination?.voiceCallId).toBe("call-B");
  expect(registerActivityReady(next)).toBe(true);
  const stop = watchActivityRoute(next, () => closeMainActivity(next), () => false);
  try {
    navigate("/discovery/servers");
    expect(current()).toBeNull();
  } finally { stop(); }
});

test("standalone and installed frames never inherit a floating room or stale player controls", async () => {
  emit("READY", { ...inDM, users: [{ id: "2", bot: true }] });
  launchMainActivity("42", {}, { botId: "2" });
  const joined = useMainActivityStore.getState().launch;
  if (!joined) throw new Error("Missing joined player");
  registerActivityReady(joined, room);
  setActivityPIP(joined, true);
  expect(useMainActivityStore.getState().pip).toBe(true);
  for (const target of [undefined, { channelId: "5", guildId: "6", appChannel: true as const }]) {
    const previous = useMainActivityStore.getState().launch;
    launchMainActivity("42", {}, target);
    await switched(previous);
    const current = useMainActivityStore.getState().launch;
    if (!current) throw new Error("Missing replacement frame");
    registerActivityReady(joined, room);
    registerActivityReady(current, room);
    setActivityPIP(joined, true);
    setActivityPIP(current, true);
    expect(useMainActivityStore.getState()).toMatchObject({ pip: false, launch: current });
  }
});

test("the DM disclosure follows the approved bot and closes on a block without denying channel play", () => {
  const bot = { id: "17", bot: true };
  const activity = { ...app, flags: 0, bot };
  emit("READY", { ...ready, users: [bot] });
  expect(canLaunchMainActivity(activity, { botId: bot.id })).toBe(true);
  expect(canLaunchMainActivity(activity, { botId: "18" })).toBe(false);
  emit("RELATIONSHIP_ADD", { id: bot.id, type: 2, user: bot });
  expect(canLaunchMainActivity(activity, { botId: bot.id })).toBe(false);
  expect(canLaunchMainActivity(activity, { channelId: "5" })).toBe(true);
  expect(service.request).not.toHaveBeenCalled();
});

test("an app-channel bookmark stays bound to the selected installed app through link resolution", async () => {
  const channel = { id: "21", type: 21, application_id: "42", guild_id: "20" };
  const guild = { id: "20", owner_id: "10", members: [{ user_id: "10", roles: [] }], channels: [channel], roles: [] };
  emit("READY", { ...ready, guilds: [guild] });
  service.request.mockResolvedValue({ status: 200, body: [{ ...app, embedded_surfaces: [1] }] });
  expect(await openActivityBookmark("42", { channelId: "21" }, "10")).toBe(false);
  select("20", "21");
  expect(await openActivityBookmark("42", { channelId: "99" }, "10")).toBe(true);
  const active = useMainActivityStore.getState().launch;
  expect(active?.destination).toEqual({ appChannel: true, channelId: "21", guildId: "20" });
  if (active) closeMainActivity(active);
  service.lookup.mockImplementation(() => { emit("CHANNEL_UPDATE", { ...channel, application_id: "43" }); return { customId: "stale" }; });
  expect(await openActivityBookmark("42", { linkId: "0-5" }, "10")).toBe(false);
  expect(useMainActivityStore.getState().launch).toBeNull();
});

const project = { ...app, embedded_surfaces: [1], conjure_project_id: "77", bot: { id: "43" } };
const installed = { id: "21", type: 21, application_id: "42", guild_id: "20" };
const rooms = { ...ready, guilds: [{ id: "20", owner_id: "10", members: [{ user_id: "10", roles: [] }], roles: [], channels: [
  installed, { ...installed, id: "22", application_id: "44" }, { ...installed, id: "23", flags: 1 << 21 }, { ...installed, id: "24" },
] }] };
const location = { guild_id: "20", channel_id: "21" };

function currentLaunch() {
  const { launch } = useMainActivityStore.getState();
  if (!launch) throw new Error("Missing launch");
  return launch;
}

function deployed(application_id: string, time?: number) {
  emit("APPLICATION_FRAME_UPDATE", { application_id, updated_at: time == null ? undefined : new Date(time).toISOString() });
}

test("a deployment during startup waits for focus and reload replaces only the reviewed standalone document", async () => {
  emit("READY", ready);
  service.request.mockResolvedValue({ status: 200, body: [app] });
  expect(await openActivityBookmark(app.id, { customId: "lobby", referrerId: "33" }, ready.user.id)).toBe(true);
  const current = currentLaunch();
  const now = Date.now();
  expect(beginActivityFrame(current)).toBe(false);
  deployed("43");
  deployed(app.id, now - 5000);
  expect(useMainActivityStore.getState().updateAvailable).toBe(false);
  deployed(app.id, now + 1000);
  expect(useMainActivityStore.getState().updateAvailable).toBe(true);
  reloadActivityFrame(current, app);
  expect(currentLaunch()).toBe(current);
  registerActivityReady(current);
  setActivityPIP(current, true);
  reloadActivityFrame(current, app);
  expect(currentLaunch()).toBe(current);
  setActivityPIP(current, false);
  reloadActivityFrame(current, { ...app, flags_new: "0" });
  expect(currentLaunch()).toBe(current);
  reloadActivityFrame(current, app);
  const review = currentLaunch();
  expect(review.requestId).not.toBe(current.requestId);
  expect(review.link).toEqual({});
  expect(useMainActivityStore.getState()).toMatchObject({ ready: false, updateAvailable: false, room: null, pip: false });
  expect(beginActivityFrame(review)).toBe(true);
  registerActivityReady(review);
  deployed(app.id, now);
  expect(useMainActivityStore.getState().updateAvailable).toBe(false);
  deployed(app.id);
  reloadActivityFrame(current, app);
  closeMainActivity(current);
  expect(currentLaunch()).toBe(review);
  expect(useMainActivityStore.getState().updateAvailable).toBe(true);
});

test("SDK reload approval cannot target MAIN, force a deployment hint or follow a replaced room", () => {
  emit("READY", rooms);
  launchMainActivity(app.id);
  const main = currentLaunch();
  beginActivityFrame(main);
  registerActivityReady(main);
  deployed(app.id);
  reloadActivityFrame(main, app, "sdk");
  expect(currentLaunch()).toBe(main);
  emit("READY", rooms);
  navigate("/channels/20/21");
  const target = { appChannel: true as const, channelId: "21", guildId: "20" };
  launchMainActivity(app.id, { customId: "secret" }, target);
  const assigned = currentLaunch();
  beginActivityFrame(assigned);
  registerActivityReady(assigned);
  reloadActivityFrame(assigned, project, "sdk");
  const review = currentLaunch();
  expect(review.requestId).not.toBe(assigned.requestId);
  expect(review.destination).toEqual(target);
  expect(review.link).toEqual({});
  expect(beginActivityFrame(review)).toBe(false);
  registerActivityReady(review);
  reloadActivityFrame(assigned, project, "sdk");
  expect(currentLaunch()).toBe(review);
  emit("CHANNEL_UPDATE", { ...installed, application_id: "77" });
  reloadActivityFrame(review, project, "sdk");
  expect(currentLaunch()).toBe(review);
});

test("server-app reload preserves the assigned room, never a clicked fragment, and stops on reassignment", () => {
  emit("READY", rooms);
  navigate("/channels/20/21");
  const destination = { appChannel: true as const, channelId: "21", guildId: "20" };
  launchMainActivity(app.id, { frameLink: { hash: "level-3", expiresAt: Date.now() + 60_000 } }, destination);
  const first = currentLaunch();
  beginActivityFrame(first);
  registerActivityReady(first);
  reloadActivityFrame(first, project);
  const review = currentLaunch();
  expect(review).toMatchObject({ frameRefresh: true, destination });
  expect(review.link).toEqual({});
  expect(beginActivityFrame(review)).toBe(true);
  registerActivityReady(review);
  deployed(app.id);
  emit("CHANNEL_UPDATE", { ...installed, application_id: "77" });
  reloadActivityFrame(review, project);
  expect(currentLaunch()).toBe(review);
});

test("recent deployment hints expire after five seconds, reset with the session and exclude legacy joins", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
  try {
    emit("READY", inDM);
    deployed("42");
    launchMainActivity(app.id, {}, room);
    const joined = currentLaunch();
    expect(beginActivityFrame(joined)).toBe(false);
    registerActivityReady(joined, room);
    deployed(app.id);
    expect(useMainActivityStore.getState().updateAvailable).toBe(false);
    clock.mockReturnValue(1_800_000_004_999);
    launchMainActivity(app.id);
    await switched(joined);
    expect(beginActivityFrame(currentLaunch())).toBe(true);
    closeMainActivity(currentLaunch());
    clock.mockReturnValue(1_800_000_005_000);
    launchMainActivity(app.id);
    const before = currentLaunch();
    expect(beginActivityFrame(before)).toBe(false);
    registerActivityReady(before);
    deployed(app.id, Date.now() - 4999);
    expect(useMainActivityStore.getState().updateAvailable).toBe(true);
    emit("READY", { ...ready, user: { id: "11" }, session_id: "next" });
    reloadActivityFrame(before, app);
    expect(useMainActivityStore.getState().launch?.frameRefresh).not.toBe(true);
    launchMainActivity(app.id);
    expect(beginActivityFrame(currentLaunch())).toBe(false);
    expect(useMainActivityStore.getState().updateAvailable).toBe(false);
    emit("LOGOUT", null);
    expect(useMainActivityStore.getState().launch).toBeNull();
  } finally { clock.mockRestore(); }
});

test("guest fragments cannot authorize MAIN, stale, cross-room or mixed launch data", () => {
  emit("READY", rooms);
  const destination = { appChannel: true as const, channelId: "21", guildId: "20" };
  const frameLink = { hash: "level/5", expiresAt: Date.now() + 60_000 };
  launchMainActivity("42", { frameLink });
  launchMainActivity("42", { frameLink }, { channelId: "21", guildId: "20" });
  launchMainActivity("42", { frameLink, customId: "mixed" }, destination);
  for (const expiresAt of [Date.now() - 1, Date.now() + 500_000, NaN]) launchMainActivity("42", { frameLink: { ...frameLink, expiresAt } }, destination);
  expect(useMainActivityStore.getState().launch).toBeNull();
  launchMainActivity("42", { frameLink }, destination);
  const incoming = useMainActivityStore.getState().launch;
  expect(incoming?.link).toEqual({ frameLink });
  emit("CHANNEL_UPDATE", { ...installed, application_id: "55" });
  expect(canLaunchMainActivity(project, incoming?.destination)).toBe(false);
  emit("CHANNEL_UPDATE", installed);
  launchMainActivity("42", {}, destination);
  expect(useMainActivityStore.getState().launch?.link).toEqual({});
});

test("a non-contextless voice project never uses a selected DM or bot command to start a shared game", async () => {
  const voice = { ...project, embedded_surfaces: [0, 2], flags_new: "0" };
  emit("READY", inDM);
  navigate("/channels/@me/5");
  service.request.mockResolvedValue({ status: 200, body: [voice] });
  expect(await openActivityBookmark(voice.id, { linkId: "1-77" }, "10")).toBe(false);
  expect(canLaunchMainActivity(voice, { channelId: "5" })).toBe(false);
  expect(canLaunchMainActivity(voice, { botId: "43" })).toBe(false);
  expect(canLaunchMainActivity(voice, room)).toBe(true);
  expect(canLaunchMainActivity({ ...voice, flags_new: "512" })).toBe(true);
  expect(canLaunchMainActivity(app, { channelId: "5" })).toBe(false);
  launchChannelPlay(voice, { channelId: "5" });
  launchOrFocusActivity(voice, "43");
  expect(useMainActivityStore.getState().launch).toBeNull();
  expect(service.lookup).not.toHaveBeenCalled();
  expect(service.request).toHaveBeenCalledOnce();
});

test("a live MAIN slot wins over a project link's channel hint, without transferring any source or room IDs", async () => {
  const dual = { ...project, embedded_surfaces: [0, 1] };
  emit("READY", rooms);
  service.request.mockResolvedValueOnce({ status: 200, body: [dual] });
  launchMainActivity(app.id, { customId: "first" });
  const current = currentLaunch();
  registerActivityReady(current);
  setActivityPIP(current, true);
  expect(await openActivityBookmark(app.id, { customId: "second", channelId: "21" }, "10")).toBe(true);
  expect(getRoute()).toMatchObject({ name: "channel", channelId: null });
  expect(currentLaunch()).toMatchObject({ link: { customId: "second" }, destination: undefined });
  expect(useMainActivityStore.getState().ready).toBe(false);
  expect(await openActivityBookmark(app.id, { customId: "third", channelId: "21" }, "10")).toBe(true);
  expect(currentLaunch().destination).toEqual({ appChannel: true, channelId: "21", guildId: "20" });
  registerActivityReady(currentLaunch());
  expect(await openActivityBookmark(app.id, { channelId: "24" }, "10")).toBe(true);
  expect(currentLaunch().destination?.channelId).toBe("24");
  expect(service.request).toHaveBeenCalledOnce();
});

test("a link cannot reopen MAIN or fall back to a project room after the active document closes", async () => {
  emit("READY", rooms);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ ...project, embedded_surfaces: [0, 1] }] });
  launchMainActivity(app.id);
  const current = currentLaunch();
  registerActivityReady(current);
  service.lookup.mockImplementation(() => { closeMainActivity(current); return { customId: "stale" }; });
  expect(await openActivityBookmark(app.id, { linkId: "1-55", channelId: "21" }, "10")).toBe(false);
  expect(useMainActivityStore.getState().launch).toBeNull();
  expect(getRoute()).toMatchObject({ name: "channel", channelId: null });
});

test("a project bookmark prefers a matching room over MAIN and keeps its hint out of the launch code", async () => {
  emit("READY", rooms);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ ...project, embedded_surfaces: [0, 1] }] });
  expect(await openActivityBookmark("42", { channelId: "24", referrerId: "33", customId: "lobby" }, "10")).toBe(true);
  expect(getRoute()).toMatchObject({ name: "channel", guildId: "20", channelId: "24" });
  const request = useMainActivityStore.getState().launch;
  expect(request?.destination).toEqual({ appChannel: true, guildId: "20", channelId: "24" });
  expect(request?.link).toEqual({ customId: "lobby", referrerId: "33" });
  expect(service.request).toHaveBeenCalledOnce();
});

test("the first accessible installation wins over a mismatched hint and unrelated, gated or malformed directory rows", async () => {
  emit("READY", rooms);
  service.request.mockResolvedValueOnce({ status: 200, body: [project] }).mockResolvedValueOnce({ status: 200, body: [
    null, { ...location, channel_id: "22" }, { ...location, channel_id: "23" }, { ...location, guild_id: "55", channel_id: "24" },
    { ...location, channel_id: "99" }, location, { ...location, channel_id: "24" },
  ] });
  expect(await openActivityBookmark("42", { channelId: "22" }, "10", project)).toBe(true);
  expect(service.request.mock.calls[1]).toEqual(["GET", "/conjure/applications/42/channels", null, undefined]);
  expect(getRoute()).toMatchObject({ name: "channel", guildId: "20", channelId: "21" });
  expect(useMainActivityStore.getState().launch?.destination).toEqual({ appChannel: true, guildId: "20", channelId: "21" });
});

test.each([0, 512])("missing installations allow only an independently authorized MAIN, not a legacy join (flags %i)", async (flags) => {
  emit("READY", rooms);
  const dual = { ...project, embedded_surfaces: [0, 1], flags };
  service.request.mockResolvedValueOnce({ status: 200, body: [dual] }).mockResolvedValueOnce({ status: 403, body: {} });
  expect(await openActivityBookmark("42", { channelId: "23" }, "10")).toBe(!!flags);
  expect(getRoute()).toMatchObject({ name: "channel", guildId: null, channelId: null });
  const launch = useMainActivityStore.getState().launch;
  if (flags) expect(launch).toMatchObject({ applicationId: "42", destination: undefined });
  else expect(launch).toBeNull();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test.each(["route", "session", "reassigned", "blocked", "newer"])("an installation response cannot outlive its source: %s", async (reason) => {
  emit("READY", rooms);
  service.request.mockResolvedValueOnce({ status: 200, body: [project] }).mockImplementationOnce(() => {
    if (reason === "route") navigate("/discovery/applications/42");
    if (reason === "session") emit("READY", { ...rooms, session_id: "other" });
    if (reason === "reassigned") emit("CHANNEL_UPDATE", { ...installed, application_id: "99" });
    if (reason === "blocked") emit("RELATIONSHIP_ADD", { id: "43", type: 2 });
    if (reason === "newer") launchMainActivity("55");
    return { status: 200, body: [location] };
  });
  expect(await openActivityBookmark("42", {}, "10", project)).toBe(false);
  expect(getRoute().name).toBe(reason === "route" ? "guild-discovery" : "channel");
  expect(useMainActivityStore.getState().launch?.applicationId).toBe(reason === "newer" ? "55" : undefined);
});

test("a launcher card can't switch bot or project while the public application is loading", async () => {
  emit("READY", rooms);
  service.request.mockResolvedValueOnce({ status: 200, body: [project] });
  for (const change of [{ bot: { id: "44" } }, { conjure_project_id: "88" }]) {
    expect(await openActivityBookmark("42", { channelId: "21" }, "10", { ...project, ...change })).toBe(false);
  }
  expect(service.request).toHaveBeenCalledOnce();
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("a bookmark cannot follow a channel change while looking up an activity", async () => {
  emit("READY", ready);
  select(null, "5");
  service.request.mockResolvedValue({ status: 200, body: [app] });
  service.lookup.mockImplementation(() => { select(null, "6"); });
  expect(await openActivityBookmark("42", { linkId: "0-5" }, "10")).toBe(false);
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("classification and READY changes prevent stale link data from opening a guest", async () => {
  emit("READY", ready);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ ...app, content_classification: { developer_age_restricted: true } }] });
  expect(await openActivityBookmark("42", { linkId: "0-5" }, "10")).toBe(false);
  expect(service.lookup).not.toHaveBeenCalled();
  emit("READY", ready);
  service.request.mockResolvedValue({ status: 200, body: [app] });
  service.lookup.mockImplementation(async () => { emit("READY", ready); return { customId: "stale" }; });
  expect(await openActivityBookmark("42", { linkId: "0-5" }, "10")).toBe(false);
  expect(service.lookup).toHaveBeenCalledOnce();
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("a slow link cannot replace a newer Play request", async () => {
  emit("READY", ready);
  service.request.mockResolvedValue({ status: 200, body: [app] });
  const slow = openActivityBookmark("42", { customId: "slow" }, "10");
  launchMainActivity("55");
  expect(await slow).toBe(false);
  expect(useMainActivityStore.getState().launch?.applicationId).toBe("55");
});

test("Play needs the MAIN surface and the current application contextless bit", () => {
  expect(mainActivityEligible({ ...app, flags_new: "9007199254741504" }, false)).toBe(true);
  expect(mainActivityEligible({ ...app, flags_new: 0 }, true)).toBe(false);
  expect(mainActivityEligible({ ...app, flags_new: null }, true)).toBe(true);
  for (const flags_new of ["512.0", "-1", -1, "18446744073709552128", Number.MAX_SAFE_INTEGER + 513, " 512", "foo"]) {
    expect(mainActivityEligible({ ...app, flags_new }, true)).toBe(false);
  }
  expect(mainActivityEligible({ ...app, id: "-1" }, true)).toBe(false);
  expect(mainActivityEligible({ ...app, embedded_surfaces: [1, 2, 5] }, true)).toBe(false);
  expect(mainActivityEligible({ ...app, embedded_activity_config: { supported_platforms: ["ios"] } }, true)).toBe(false);
});

test("confirming age never overrides known restrictions", () => {
  const gated = { ...app, embedded_activity_config: { supported_platforms: ["web"], requires_age_gate: true } };
  expect(mainActivityEligible(gated, false)).toBe(false);
  expect(mainActivityEligible(gated, undefined)).toBe(true);
  for (const content_classification of [{ developer_age_restricted: true }, { discord_classifications: "16" },
    { agency_ratings: { esrb: { rating: 5 } } }, { agency_ratings: { igdb: { themes: [21] } } }]) {
    expect(mainActivityEligible({ ...gated, content_classification }, undefined)).toBe(false);
    expect(mainActivityEligible({ ...gated, content_classification }, true)).toBe(true);
  }
});

test("repeated entry focuses a single request and an old dismiss cannot close a new app", () => {
  const current = () => useMainActivityStore.getState().launch;
  launchMainActivity(app.id);
  expect(current()).toBeNull();
  emit("READY", { user: { id: "10" }, guilds: [], session_id: "connected", auth_session_id_hash: "account" });
  launchMainActivity(app.id);
  const first = current();
  expect(first).toMatchObject({ applicationId: "42", accountId: "10", sessionId: "connected" });
  launchMainActivity(app.id);
  expect(current()).toBe(first);
  launchMainActivity("43");
  if (first) closeMainActivity(first);
  expect(current()?.applicationId).toBe("43");
});
