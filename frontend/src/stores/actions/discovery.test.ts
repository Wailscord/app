import { afterEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { isFriend } from "../relationship";
import { clearScreeningPrompt, fetchScreening, useScreeningStore } from "./memberScreening";
import { InviteApprovalRequired, fetchGuildProfile, inviteActivity, joinInvite, previewInvite } from "./guilds";
import { getResolvedInvite, profileAction } from "../resolvedInvites";
import { ALL_SERVERS, STUDENT_HUBS, discoveryPage, filterServerSearch, loadDiscoveryCategories, loadDiscoveryServers, resetServerDiscovery, selectServerTab, serverFacets, submitServerSearch, useServerDiscovery, useServerDraft } from "../discoverServers";

const service = vi.hoisted(() => ({ request: vi.fn(), resolveInvite: vi.fn(), acceptInvite: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

afterEach(() => {
  emit("LOGOUT", null);
  vi.resetAllMocks();
});

test("a reassigned or non-server invite cannot join a different community", async () => {
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { guild: { id: "2" } } });
  await expect(joinInvite("drawing", "1")).rejects.toThrow();
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: {} });
  await expect(joinInvite("group", "1")).rejects.toThrow();
  expect(service.acceptInvite).not.toHaveBeenCalled();
});

test("a group invite must still point to the group shown before confirmation", async () => {
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { channel: { id: "4", type: 3 } } });
  await expect(joinInvite("https://discord.gg/example", undefined, "3")).rejects.toThrow();
  expect(service.acceptInvite).not.toHaveBeenCalled();
  await expect(joinInvite("https://discord.gg/unexpected/path")).rejects.toThrow();
  expect(service.resolveInvite).not.toHaveBeenCalledWith("unexpected/path", expect.anything());
});

test("a manual join needs a destination and preserves it when acceptance returns no details", async () => {
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { code: "unsupported" } });
  await expect(joinInvite("unsupported")).rejects.toThrow();
  expect(service.acceptInvite).not.toHaveBeenCalled();
  for (const body of [{ guild: { id: "42" } }, { channel: { id: "91", type: 3 } }]) {
    service.resolveInvite.mockResolvedValueOnce({ status: 200, body });
    service.acceptInvite.mockResolvedValueOnce({ status: 204, body: null });
    await expect(joinInvite("invite")).resolves.toMatchObject(body);
  }
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { guild: { id: "42" } } });
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: { guild: { id: "43" } } });
  await expect(joinInvite("invite")).rejects.toThrow();
});

const activityInvite = {
  code: "orbit", type: 0, target_type: 2, guild: { id: "42", name: "Study", icon: null },
  channel: { id: "43", type: 2 as const, name: "Coffee" }, target_application: { id: "44", name: "Orbit" },
};
const activityReady = { user: ME, guilds: [], session_id: "local", auth_session_id_hash: "offline" };

const peer = { id: "46", username: "mint", discriminator: "0", avatar: null, global_name: "M" };
const friendLink = { code: "mint", type: 2, inviter: peer };
const acceptFriendLink = (invite = friendLink) => joinInvite(invite.code, undefined, undefined,
  { invite, fromMessage: true, assertCurrent: vi.fn() });

test("friend links require consent, keep their origin and grant no friendship without a gateway event", async () => {
  emit("READY", activityReady);
  service.resolveInvite.mockResolvedValue({ status: 200, body: friendLink });
  await expect(joinInvite("https://discord.gg/mint")).rejects.toBeInstanceOf(InviteApprovalRequired);
  expect(service.acceptInvite).not.toHaveBeenCalled();
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: { ...friendLink, channel: { id: "26", type: 1 } } });
  await expect(acceptFriendLink()).resolves.toMatchObject({ channel: { id: "26" } });
  expect(isFriend(peer.id)).toBe(false);
  expect(service.acceptInvite).toHaveBeenCalledExactlyOnceWith("mint", expect.objectContaining({ location: "Invite Button Embed" }), undefined);
  emit("RELATIONSHIP_ADD", { id: peer.id, type: 1, user: peer });
  await expect(acceptFriendLink()).rejects.toThrow();
  expect(service.acceptInvite).toHaveBeenCalledTimes(1);
});

test("approval cannot transfer to another account, tag, role, guild, DM recipient or application", async () => {
  emit("READY", activityReady);
  for (const change of [
    { inviter: { ...peer, id: "47" } }, { inviter: { ...peer, discriminator: "2548" } }, { inviter: { ...peer, username: "other" } },
    { inviter: { ...peer, bot: true } }, { inviter: { ...peer, system: true } }, { target_user: peer }, { roles: [{ id: "3" }] },
    { target_type: 2, target_application: { id: "3" } }, { channel: { id: "4", type: 1, recipient_ids: ["3"] } },
    { guild: activityInvite.guild, type: 0 }, { channel: { id: "5", type: 3 }, type: 1 }, { flags: 1 }, { guild_id: "4" },
  ]) {
    service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { ...friendLink, ...change } });
    await expect(acceptFriendLink()).rejects.toThrow();
  }
  const own = { ...friendLink, inviter: { ...peer, id: ME.id } };
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: own });
  await expect(acceptFriendLink(own)).rejects.toThrow();
  service.resolveInvite.mockResolvedValue({ status: 200, body: friendLink });
  for (const entry of [{ type: 2 }, { type: 3, user_ignored: true }]) {
    emit("RELATIONSHIP_ADD", { id: peer.id, user: peer, ...entry });
    await expect(acceptFriendLink()).rejects.toThrow();
  }
  expect(service.acceptInvite).not.toHaveBeenCalled();
});

test("gateway friendship can arrive before acceptance, but a response for a different inviter is rejected", async () => {
  emit("READY", activityReady);
  service.resolveInvite.mockResolvedValue({ status: 200, body: friendLink });
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: { inviter: { ...peer, id: "3" } } })
    .mockImplementationOnce(() => {
      emit("RELATIONSHIP_ADD", { id: peer.id, type: 1, user: peer });
      return Promise.resolve({ status: 200, body: friendLink });
    });
  await expect(acceptFriendLink()).rejects.toThrow();
  await expect(acceptFriendLink()).resolves.toEqual(friendLink);
  expect(isFriend(peer.id)).toBe(true);
});

const streamLink = {
  code: "stream", type: 0, guild: activityInvite.guild, channel: { ...activityInvite.channel, type: 2 as const },
  target_type: 1, target_user: peer,
};

test("a stream invite pins its source user and cannot silently become a generic profile join", async () => {
  emit("READY", activityReady);
  service.resolveInvite.mockResolvedValue({ status: 200, body: streamLink });
  await expect(joinInvite("stream")).rejects.toBeInstanceOf(InviteApprovalRequired);
  const invite = await previewInvite("stream");
  expect(getResolvedInvite(streamLink.guild.id)).toBeUndefined();
  const approval = { invite, fromMessage: true, assertCurrent: vi.fn() };
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { ...streamLink, target_user: { ...peer, id: "48" } } });
  await expect(joinInvite("stream", "42", undefined, approval)).rejects.toThrow();
  expect(service.acceptInvite).not.toHaveBeenCalled();
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: streamLink });
  await expect(joinInvite("stream", "42", undefined, approval)).resolves.toEqual(streamLink);
});

test("guest codes require explicit consent and cannot transfer that consent to a normal server join", async () => {
  emit("READY", activityReady);
  const guest = { ...streamLink, target_type: undefined, target_user: undefined, flags: 1 };
  service.resolveInvite.mockResolvedValue({ status: 200, body: guest });
  await expect(joinInvite(guest.code)).rejects.toBeInstanceOf(InviteApprovalRequired);
  const approval = { invite: guest, assertCurrent: vi.fn() };
  expect(getResolvedInvite(guest.guild.id)).toBeUndefined();
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { ...guest, flags: 0 } });
  await expect(joinInvite(guest.code, guest.guild.id, undefined, approval)).rejects.toThrow();
  expect(service.acceptInvite).not.toHaveBeenCalled();
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: guest });
  await expect(joinInvite(guest.code, guest.guild.id, undefined, approval)).resolves.toEqual(guest);
  expect(getGuild(guest.guild.id)).toBeUndefined();
  expect(getResolvedInvite(guest.guild.id)).toBeUndefined();
});

test("plain voice invite acceptance also needs a live session and destination-specific confirmation", async () => {
  const voice = { ...streamLink, target_type: undefined, target_user: undefined };
  service.resolveInvite.mockResolvedValue({ status: 200, body: voice });
  await expect(joinInvite("stream")).rejects.toThrow();
  emit("READY", activityReady);
  await expect(joinInvite("stream")).rejects.toBeInstanceOf(InviteApprovalRequired);
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: voice });
  await expect(joinInvite("stream", "42", undefined, { invite: voice, assertCurrent: vi.fn() })).resolves.toEqual(voice);
  expect(service.acceptInvite).toHaveBeenCalledTimes(1);
});

test("activity invites require disclosure, even for an existing member or a previously plain code", async () => {
  emit("READY", { ...activityReady, guilds: [activityInvite.guild] });
  service.resolveInvite.mockResolvedValue({ status: 200, body: activityInvite });
  await expect(joinInvite("https://discord.gg/orbit")).rejects.toBeInstanceOf(InviteApprovalRequired);
  const plain = { code: "orbit", guild: activityInvite.guild };
  await expect(joinInvite("orbit", "42", undefined, { invite: plain, assertCurrent: vi.fn() })).rejects.toThrow();
  expect(service.acceptInvite).not.toHaveBeenCalled();
  const invite = await previewInvite("orbit");
  expect(getResolvedInvite("42")).toBeUndefined();
  expect(inviteActivity(invite, "orbit")).toEqual({ guildId: "42", channelId: "43", applicationId: "44", channelType: 2 });
  expect(inviteActivity(invite, "orbit", { guildId: "42", channelId: "43", applicationId: "45", channelType: 2 })).toBeUndefined();
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: activityInvite });
  await joinInvite("orbit", "42", undefined, { invite, assertCurrent: vi.fn() });
  expect(service.acceptInvite.mock.calls).toEqual([["orbit", {
    location: "Join Guild", location_guild_id: "42", location_channel_id: "43", location_channel_type: 2,
    invite_guild_scheduled_event_id: undefined,
  }, undefined]]);
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: activityInvite });
  await joinInvite("orbit", "42", undefined, { invite, fromMessage: true, assertCurrent: vi.fn() });
  expect(service.acceptInvite.mock.calls[1][1].location).toBe("Invite Button Embed");
});

const inviteRoles = [
  { id: "81", name: "Artists", color: 123, position: 3 },
  { id: "82", name: "Sketch club", color: 321, position: 2 },
];
const artistInvite = { code: "artists", type: 0, guild: activityInvite.guild, channel: activityInvite.channel, roles: inviteRoles };

test("granting roles needs approval even for members and never creates a generic profile join", async () => {
  emit("READY", { ...activityReady, guilds: [artistInvite.guild] });
  service.resolveInvite.mockResolvedValue({ status: 200, body: artistInvite });
  await expect(joinInvite("artists")).rejects.toBeInstanceOf(InviteApprovalRequired);
  expect(getResolvedInvite("42")).toBeUndefined();
  expect(service.acceptInvite).not.toHaveBeenCalled();
  const approval = { invite: artistInvite, fromMessage: true, assertCurrent: vi.fn() };
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { ...artistInvite, flags: 2, roles: [...inviteRoles].reverse() } });
  service.acceptInvite.mockResolvedValueOnce({ status: 204 });
  await expect(joinInvite("artists", "42", undefined, approval)).resolves.toMatchObject({ guild: artistInvite.guild });
  expect(service.acceptInvite.mock.calls[0][1].location).toBe("Invite Button Embed");
});

test("changes to channel, role identity, role grants or bypass before or during acceptance invalidate consent", async () => {
  emit("READY", activityReady);
  const approval = { invite: artistInvite, fromMessage: true, assertCurrent: vi.fn() };
  const submit = () => joinInvite("artists", "42", undefined, approval);
  for (const change of [
    { roles: null }, { roles: [{ ...inviteRoles[0], id: "83" }, inviteRoles[1]] }, { roles: [inviteRoles[0], inviteRoles[0]] },
    { roles: [{ ...inviteRoles[0], name: "Changed" }, inviteRoles[1]] }, { flags: 8 }, { flags: 1 },
    { channel: { id: "77", type: 0 } }, { type: 1 }, { profile: { id: "77", name: "Other" } }, { target_type: 1 },
  ]) {
    const changed = { ...artistInvite, ...change };
    service.resolveInvite.mockResolvedValueOnce({ status: 200, body: changed });
    await expect(submit()).rejects.toThrow();
    expect(service.acceptInvite).not.toHaveBeenCalled();
    service.resolveInvite.mockResolvedValueOnce({ status: 200, body: artistInvite });
    service.acceptInvite.mockResolvedValueOnce({ status: 200, body: changed });
    await expect(submit()).rejects.toThrow();
    service.acceptInvite.mockClear();
  }
});

test("a private invitation cannot target a hidden, interview or server channel", async () => {
  const group = { id: "33", type: 3 as const };
  const invite = { code: "group", channel: group, type: 1 };
  for (const change of [{ flags: 1 << 16 }, { flags: 1 << 26 }, { is_message_request: true }, { guild_id: "99" }, { type: 1 }]) {
    emit("READY", { ...activityReady, private_channels: [{ ...group, ...change }] });
    service.resolveInvite.mockResolvedValueOnce({ status: 200, body: invite });
    await expect(joinInvite("group", undefined, "33")).rejects.toThrow();
  }
  expect(service.acceptInvite).not.toHaveBeenCalled();
});

test("oversized codes cannot resolve or supply a card target", async () => {
  const code = "x".repeat(129);
  await expect(previewInvite(code)).rejects.toThrow();
  expect(service.resolveInvite).not.toHaveBeenCalled();
  expect(inviteActivity({ ...activityInvite, code }, code)).toBeUndefined();
});

test("reassigned, malformed and expired activity targets fail before acceptance and before recording a result", async () => {
  emit("READY", activityReady);
  const approval = { invite: activityInvite, assertCurrent: vi.fn() };
  const accept = () => joinInvite("orbit", "42", undefined, approval);
  const join_request = { guild_id: "42", user_id: ME.id, application_status: "STARTED", join_request_id: "99" };
  for (const change of [
    { code: "changed" }, { code: undefined }, { type: 1 }, { target_type: 1 }, { target_type: undefined, target_application: undefined },
    { guild_id: "41" }, { channel: { ...activityInvite.channel, guild_id: "41" } },
    { guild: { id: "41" } }, { channel: undefined }, { channel: { id: "45", type: 2 } }, { channel: { id: "43", type: 0 } },
    { target_application: undefined }, { target_application: { id: "45" } }, { state: "EXPIRED" },
    { expires_at: "invalid" }, { expires_at: "2001-01-01T00:00:00Z" },
  ]) {
    const body = { ...activityInvite, ...change, join_request };
    service.resolveInvite.mockResolvedValueOnce({ status: 200, body });
    await expect(accept()).rejects.toThrow();
    expect(service.acceptInvite).not.toHaveBeenCalled();
    service.resolveInvite.mockResolvedValueOnce({ status: 200, body: activityInvite });
    service.acceptInvite.mockResolvedValueOnce({ status: 200, body });
    await expect(accept()).rejects.toThrow();
    expect(useScreeningStore.getState().requests.has("42")).toBe(false);
    service.acceptInvite.mockClear();
  }
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: activityInvite });
  service.acceptInvite.mockResolvedValueOnce({ status: 204, body: null });
  await expect(accept()).rejects.toThrow();
});

test("a dismissed approval, new authentication or gateway generation cancels the last resolve before POST", async () => {
  const controller = new AbortController();
  const approval = { invite: activityInvite, assertCurrent: () => controller.signal.throwIfAborted() };
  for (const interrupt of [
    () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" }),
    () => emit("CONNECTION_CLOSED", null),
    () => controller.abort(),
  ]) {
    emit("READY", activityReady);
    service.resolveInvite.mockResolvedValueOnce({ status: 200, body: activityInvite });
    const accepting = joinInvite("orbit", "42", undefined, approval);
    interrupt();
    await expect(accepting).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(service.acceptInvite).not.toHaveBeenCalled();
});

test("a fresh resolve cannot extend the lifetime of an expired approval", async () => {
  emit("READY", activityReady);
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: activityInvite });
  const invite = { ...activityInvite, expires_at: "2001-01-01T00:00:00Z" };
  await expect(joinInvite("orbit", "42", undefined, { invite, assertCurrent: vi.fn() })).rejects.toThrow();
  expect(service.acceptInvite).not.toHaveBeenCalled();
});

test("an auth change during acceptance cannot install an activity invite's application in the new session", async () => {
  emit("READY", activityReady);
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: activityInvite });
  service.acceptInvite.mockImplementationOnce(async () => {
    emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
    return { status: 200, body: { ...activityInvite, join_request: { guild_id: "42", user_id: ME.id, application_status: "STARTED" } } };
  });
  await expect(joinInvite("orbit", "42", undefined, { invite: activityInvite, assertCurrent: vi.fn() })).rejects.toMatchObject({ name: "AbortError" });
  expect(useScreeningStore.getState().requests.has("42")).toBe(false);
});

test("guild profile actions respect membership, existing requests, bypass flags and recruitment visibility", async () => {
  emit("READY", { user: ME, guilds: [] });
  const guild = { id: "42", name: "Study", icon: null, features: ["DISCOVERABLE", "MEMBER_VERIFICATION_GATE_ENABLED", "MEMBER_VERIFICATION_MANUAL_APPROVAL"] };
  const action = () => profileAction(guild, false, false, false, getResolvedInvite(guild.id));
  expect(action()).toBe("preview");
  expect(profileAction({ ...guild, visibility: 3 }, false, false, false)).toBe("apply");
  expect(profileAction({ ...guild, features: [] }, false, false, false)).toBeUndefined();
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { guild, flags: 0 } });
  await previewInvite("study");
  expect(action()).toBe("apply");
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { guild, flags: 8 } });
  await previewInvite("study");
  const cached = getResolvedInvite(guild.id);
  expect(action()).toBe("invite");
  expect(profileAction(guild, false, false, true, cached)).toBe("application");
  expect(profileAction(guild, true, false, true, cached)).toBe("visit");
  expect(profileAction(guild, true, true, true, cached)).toBe("adopt");
  expect(service.acceptInvite).not.toHaveBeenCalled();
  emit("INVITE_DELETE", { code: "study" });
  expect(action()).toBe("preview");
});

test("reassigned, expired and previous-session invite codes never survive on a guild profile", async () => {
  emit("READY", { user: ME, guilds: [] });
  const resolve = async (id: string, extra = {}) => {
    service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { guild: { id }, ...extra } });
    await previewInvite("study");
  };
  await resolve("42");
  await resolve("43");
  expect(getResolvedInvite("42")).toBeUndefined();
  expect(getResolvedInvite("43")?.code).toBe("study");
  for (const extra of [{ state: "BANNED" }, { state: "EXPIRED" }, { expires_at: "2020-01-01" }, { type: 1 }]) {
    await resolve("43", extra);
    expect(getResolvedInvite("43")).toBeUndefined();
  }
  const pending = resolve("43");
  emit("INVITE_DELETE", { code: "study" });
  await pending;
  expect(getResolvedInvite("43")).toBeUndefined();
  await resolve("43");
  emit("READY", { user: ME, guilds: [] });
  expect(getResolvedInvite("43")).toBeUndefined();
});

test("a recruitment profile supplies its invite only to the active verification form", async () => {
  emit("READY", { user: ME, guilds: [] });
  const guild = { id: "42", name: "Study", icon: null };
  useScreeningStore.setState({ prompt: { guildId: guild.id, returnTo: "/discovery/servers", inviteCode: "study" } });
  service.request.mockResolvedValue({ status: 200, body: { version: "v1", form_fields: [], guild } });
  await fetchScreening(guild.id, ME.id);
  expect(service.request.mock.calls[0][2]).toEqual({ with_guild: ["true"], invite_code: ["study"] });
  clearScreeningPrompt();
  useScreeningStore.setState({ prompt: { guildId: guild.id, returnTo: "/discovery/servers" } });
  await fetchScreening(guild.id, ME.id);
  expect(service.request.mock.calls[1][2]).toEqual({ with_guild: ["true"] });
  expect(service.acceptInvite).not.toHaveBeenCalled();
});

test("an accepted application supplies the invite code to the form without joining the server", async () => {
  emit("READY", { user: ME, guilds: [] });
  const guild = { id: "42", name: "Study", icon: null };
  const invite = { code: "study", guild };
  const join_request = { guild_id: guild.id, user_id: ME.id, application_status: "STARTED", join_request_id: "99" };
  service.resolveInvite.mockResolvedValue({ status: 200, body: invite });
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: { ...invite, join_request } });
  await joinInvite("study", guild.id);
  expect(getGuild(guild.id)).toBeUndefined();
  service.request.mockResolvedValueOnce({ status: 200, body: { version: "v1", form_fields: [], guild } });
  await fetchScreening(guild.id, ME.id);
  expect(service.request.mock.calls[0][2]).toEqual({ with_guild: ["true"], invite_code: ["study"] });
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: { ...invite, join_request } });
  const accepting = joinInvite("study", guild.id);
  emit("READY", { user: ME, guilds: [] });
  await expect(accepting).rejects.toThrow();
  expect(useScreeningStore.getState().requests.size).toBe(0);
});

const state = useServerDiscovery.getState;
const results = () => Array.from(discoveryPage(state())?.guilds.values() ?? []);

function pendingRequest() {
  let finish!: (value: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  return finish;
}

test("featured categories use independent snapshots, expire after ten minutes and never query Student Hubs", async () => {
  service.request.mockImplementation(request);
  const clock = vi.spyOn(Date, "now").mockReturnValue(12_000_000);
  try {
    await Promise.all([loadDiscoveryServers(), loadDiscoveryServers()]);
    expect(service.request).toHaveBeenCalledTimes(1);
    expect(service.request.mock.calls[0].slice(0, 3)).toEqual(["GET", "/discoverable-guilds", { offset: ["0"], limit: ["30"] }]);
    const home = results();
    selectServerTab(1);
    await loadDiscoveryServers();
    expect(service.request.mock.calls[1][2]).toEqual({ categories: ["1"] });
    expect(results().map((guild) => guild.name)).toEqual(["Midnight Arcade", "Speedrun Club"]);
    selectServerTab(STUDENT_HUBS);
    await loadDiscoveryServers();
    expect(results()).toEqual([]);
    selectServerTab(ALL_SERVERS);
    await loadDiscoveryServers();
    expect(results()).toEqual(home);
    expect(service.request).toHaveBeenCalledTimes(2);
    clock.mockReturnValue(12_600_001);
    await loadDiscoveryServers();
    expect(service.request).toHaveBeenCalledTimes(3);
  } finally { clock.mockRestore(); }
});

test("submitted searches use total_count, keep server facets on filter changes and do not accept an invite", async () => {
  service.request.mockImplementation(request);
  await loadDiscoveryCategories("fr");
  expect(service.request.mock.calls[0][2]).toEqual({ locale: ["fr"], primary_only: ["false"] });
  submitServerSearch("   ");
  expect(state().search).toBeUndefined();
  submitServerSearch("a");
  await loadDiscoveryServers();
  expect(service.request.mock.calls[1].slice(0, 3)).toEqual(["GET", "/discoverable-guilds/search", {
    query: ["a"], limit: ["12"], offset: ["0"], with_counts: ["true"],
  }]);
  const counts = serverFacets(state());
  expect(counts.get(ALL_SERVERS)).toBeGreaterThan(12);
  await loadDiscoveryServers("more");
  expect(service.request.mock.calls[2][2]).toMatchObject({ with_counts: ["false"], offset: ["12"] });
  expect(results().length).toBe(counts.get(ALL_SERVERS));
  await loadDiscoveryServers("more");
  expect(service.request).toHaveBeenCalledTimes(3);
  filterServerSearch(5, "fr");
  await loadDiscoveryServers();
  expect(service.request.mock.calls[3][2]).toMatchObject({ category_id: ["5"], language_code: ["fr"], with_counts: ["false"], offset: ["0"] });
  expect(results().map((guild) => guild.name)).toEqual(["Repair Café"]);
  expect(serverFacets(state())).toEqual(counts);
  const profile = await fetchGuildProfile(results()[0].id);
  expect(profile.name).toBe("Repair Café");
  expect(profile.approximate_presence_count).toBe(results()[0].approximate_presence_count);
  expect(GUILDS.some((g) => g.id === profile.id)).toBe(false);
  expect(service.acceptInvite).not.toHaveBeenCalled();
});

test("opening a profile updates counts across results without copying private profile fields or stale counts", async () => {
  const card = { id: "1", name: "Library", approximate_member_count: 7, approximate_presence_count: 4 };
  const page = { status: 200, body: { guilds: [card], total_count: 1 } };
  service.request.mockResolvedValueOnce(page).mockResolvedValueOnce(page);
  await loadDiscoveryServers();
  submitServerSearch("Library");
  await loadDiscoveryServers();

  const finish = pendingRequest();
  const profile = { id: "1", name: "Members only", description: "Not for discovery" };
  service.request.mockResolvedValueOnce({ status: 200, body: { ...profile, member_count: 8, online_count: 0 } });
  const slow = fetchGuildProfile("1");
  await fetchGuildProfile("1");
  finish({ status: 200, body: { ...profile, member_count: 5, online_count: 3 } });
  await slow;
  const refreshed = { id: "1", name: "Library", approximate_member_count: 8, approximate_presence_count: 0 };
  expect(results()).toEqual([refreshed]);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...profile, online_count: -1 } });
  await fetchGuildProfile("1");
  selectServerTab(ALL_SERVERS);
  expect(results()).toEqual([refreshed]);
  expect(card.approximate_member_count).toBe(7);
});

test("re-authentication discards an outstanding profile, submitted results and an unsubmitted search draft", async () => {
  emit("READY", activityReady);
  service.request.mockResolvedValueOnce({ status: 200, body: { guilds: [{ id: "1", name: "Library" }], total_count: 1 } });
  submitServerSearch("Library");
  await loadDiscoveryServers();
  const finish = pendingRequest();
  const old = fetchGuildProfile("1");
  useServerDraft.setState({ query: "new draft" });
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" });
  finish({ status: 200, body: { id: "1", name: "Library", online_count: 100 } });
  await expect(old).rejects.toMatchObject({ name: "AbortError" });
  expect(results()).toEqual([]);
  expect(state().search).toBeUndefined();
  expect(useServerDraft.getState().query).toBe("");
});

test("failed pages retry without discarding earlier matches or getting stuck on duplicate cards", async () => {
  const match = { id: "1", name: "Library" };
  const page = (guilds: unknown[]) => ({ status: 200, body: { guilds, total_count: 7 } });
  service.request.mockResolvedValueOnce(page([match])).mockResolvedValueOnce({ status: 503 })
    .mockResolvedValueOnce(page([match, { id: "2", name: "Library B" }])).mockResolvedValueOnce(page([]));
  submitServerSearch("library");
  await loadDiscoveryServers();
  await loadDiscoveryServers("more");
  expect(discoveryPage(state())?.status).toBe("error");
  expect(results()).toEqual([match]);
  await loadDiscoveryServers("retry");
  expect(results().map((g) => g.id)).toEqual(["1", "2"]);
  await loadDiscoveryServers("more");
  await loadDiscoveryServers("more");
  expect(service.request.mock.calls.map((call) => call[2].offset[0])).toEqual(["0", "1", "1", "3"]);
});

test("changing language during a search cannot replace the original facets, and reselecting Servers clears the language", async () => {
  const finish = pendingRequest();
  service.request.mockImplementation(request);
  submitServerSearch("a");
  const original = loadDiscoveryServers();
  filterServerSearch(ALL_SERVERS, "fr");
  await loadDiscoveryServers();
  expect(service.request.mock.calls[1][2].with_counts).toEqual(["false"]);
  finish({ status: 200, body: { guilds: [], total_count: 7, categories: [{ id: "5", count: 4 }] } });
  await original;
  expect(serverFacets(state()).get(5)).toBe(4);
  expect(results().map((guild) => guild.name)).toEqual(["Repair Café"]);
  resetServerDiscovery();
  submitServerSearch("Stargazers");
  await loadDiscoveryServers();
  expect(results().map((guild) => guild.name)).toEqual(["Stargazers"]);
});

test("an old query or account cannot repopulate current search results or counts", async () => {
  for (const reset of [() => submitServerSearch("new"), () => emit("READY", { user: ME, guilds: [] })]) {
    const finish = pendingRequest();
    submitServerSearch("old");
    const loading = loadDiscoveryServers();
    reset();
    finish({ status: 200, body: { guilds: [{ id: "2" }], total_count: 1, categories: [{ id: "1", count: 40 }] } });
    await loading;
    expect(results()).toEqual([]);
    expect(serverFacets(state()).has(1)).toBe(false);
  }
  service.request.mockResolvedValueOnce({ status: 200, body: { id: "2", name: "Other server" } });
  await expect(fetchGuildProfile("1")).rejects.toThrow();
});
