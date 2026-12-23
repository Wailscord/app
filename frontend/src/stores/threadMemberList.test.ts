import { beforeEach, expect, test } from "vitest";
import { ChannelType, type Channel, type Guild, type Member, type PresenceStatus, type Role, type User } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "./dispatcher";
import { getChannel, putChannel, SPOILER_CHANNEL } from "./channel";
import { setSpoilerAgreement } from "./channelAccess";
import { useGuildStore } from "./guild";
import { getMember, putMember } from "./member";
import { getMemberListForChannel, useMemberListStore, type MemberList } from "./memberList";
import { getStatus } from "./presence";
import { getUser, upsertUser, useUserStore } from "./user";

const guildId = "100";
const parentId = "200";
const threadId = "300";
const me = "1";
const user = (id: string, name = id): User => ({ id, username: name, discriminator: "0", global_name: null, avatar: null });
const role = (id: string, position: number, patch: Partial<Role> = {}): Role => ({
  id, position, name: id, hoist: true, color: 0, permissions: "0", managed: false, mentionable: false, ...patch,
});
const everyone = role(guildId, 0, { hoist: false, permissions: String(P.VIEW_CHANNEL) });
const guild: Guild = { id: guildId, name: "Guild", owner_id: "999", icon: null, features: [], roles: [everyone], emojis: [] };
const thread = (id = threadId, type: Channel["type"] = ChannelType.PUBLIC_THREAD): Channel => ({
  id, type, guild_id: guildId, parent_id: parentId,
  thread_metadata: { archived: false, locked: false, auto_archive_duration: 60, archive_timestamp: "" },
});
const participant = (id: string, name = id, roles: string[] = [], status: PresenceStatus = "online") => ({
  user_id: id,
  member: { user: user(id, name), roles, joined_at: null } satisfies Member,
  presence: { user: { id }, status, activities: [], client_status: {} },
});
function snapshot(members = [participant("2")], id = threadId, guild_id = guildId) {
  emit("THREAD_MEMBER_LIST_UPDATE", { guild_id, thread_id: id, members });
}
function list(id = threadId) { return getMemberListForChannel(guildId, id); }
function ids(value: MemberList | undefined = list()) {
  return value?.rows.flatMap((r) => r?.type === "MEMBER" ? [r.userId] : []);
}
function groups(value: MemberList | undefined = list()) {
  return value?.groups.map((g) => [g.id, g.count]);
}
function updateRole(value: Role) { emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: value }); }
function updateParent(patch: Partial<Channel>) { emit("CHANNEL_UPDATE", { ...getChannel(parentId), ...patch }); }

beforeEach(() => {
  emit("LOGOUT", null);
  useUserStore.setState({ currentUserId: me });
  upsertUser(user(me));
  useGuildStore.setState({ guilds: new Map([[guildId, guild]]), roles: new Map([[guildId, new Map([[guildId, everyone]])]]) });
  putMember(guildId, { user_id: me, roles: [], joined_at: null });
  putChannel({ id: parentId, type: ChannelType.GUILD_TEXT, guild_id: guildId });
  putChannel(thread());
});

test("public and private threads never borrow the parent's member list, announcement threads still do", () => {
  emit("GUILD_MEMBER_LIST_UPDATE", {
    guild_id: guildId, id: "everyone", member_count: 2, online_count: 2,
    groups: [{ id: "online", count: 2 }],
    ops: [{ op: "SYNC", range: [0, 2], items: [{ group: { id: "online", count: 2 } }, { member: participant("2").member }, { member: participant("3").member }] }],
  });
  expect(ids(getMemberListForChannel(guildId, parentId))).toEqual(["2", "3"]);
  expect(list()).toBeUndefined();
  snapshot([participant("2")]);
  expect(ids()).toEqual(["2"]);
  expect(list()?.memberCount).toBe(1);
  putChannel({ ...thread("301", ChannelType.PRIVATE_THREAD), member: { user_id: me, join_timestamp: "" } });
  expect(list("301")).toBeUndefined();
  snapshot([participant("3")], "301");
  expect(ids(list("301"))).toEqual(["3"]);
  putChannel(thread("302", ChannelType.ANNOUNCEMENT_THREAD));
  expect(list("302")).toBe(getMemberListForChannel(guildId, parentId));
});

test("complete snapshots replace membership and incremental updates add and remove only joined participants", () => {
  snapshot([participant("2"), participant("3")]);
  const first = list();
  snapshot([participant("4")]);
  expect(ids()).toEqual(["4"]);
  expect(list()).not.toBe(first);
  emit("THREAD_MEMBERS_UPDATE", { guild_id: guildId, id: threadId, added_members: [participant("5", "Five")], removed_member_ids: ["4"] });
  expect(ids()).toEqual(["5"]);
  expect(getUser("5")?.username).toBe("Five");
  expect(getMember(guildId, "5")?.roles).toEqual([]);
  expect(getStatus("5")).toBe("online");
  expect(list()?.memberCount).toBe(1);
  snapshot([]);
  expect(ids()).toEqual([]);
  expect(list()?.memberCount).toBe(0);
});

test("display names are case insensitive with snowflake ties and react to identity and nickname updates", () => {
  snapshot([participant("10", "Alpha"), participant("2", "alpha"), participant("3", "Zulu")]);
  expect(ids()).toEqual(["2", "10", "3"]);
  const first = list();
  emit("USER_UPDATE", { ...user("3", "Zulu"), global_name: "Aardvark" });
  expect(ids()).toEqual(["3", "2", "10"]);
  expect(list()).not.toBe(first);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, ...participant("10").member, nick: "AAA" });
  expect(ids()).toEqual(["10", "3", "2"]);
  const beforeUnrelated = list();
  emit("USER_UPDATE", user("88", "Unrelated"));
  emit("PRESENCE_UPDATE", { user: { id: "88" }, guild_id: guildId, status: "idle" });
  expect(list()).toBe(beforeUnrelated);
});

test("presence and hoisted role changes update sections, counts and list identities in guild role order", () => {
  updateRole(role("20", 4));
  updateRole(role("10", 4));
  updateRole(role("30", 5));
  snapshot([participant("2", "Two", ["20", "10"]), participant("3", "Three", ["30"]), participant("4", "Four")]);
  expect(groups()).toEqual([["30", 1], ["10", 1], ["online", 1]]);
  expect(list()?.onlineCount).toBe(3);
  const first = list();
  emit("PRESENCE_UPDATE", { guild_id: guildId, user: { id: "3" }, status: "invisible" });
  expect(groups()).toEqual([["10", 1], ["online", 1], ["offline", 1]]);
  expect(list()?.onlineCount).toBe(2);
  expect(list()).not.toBe(first);
  emit("PRESENCE_UPDATE", { guild_id: guildId, user: { id: "2" }, status: "offline" });
  expect(groups()).toEqual([["online", 1], ["offline", 2]]);
  emit("PRESENCE_UPDATE", { guild_id: guildId, user: { id: "2" }, status: "idle" });
  updateRole(role("10", 4, { hoist: false }));
  expect(groups()).toEqual([["20", 1], ["online", 1], ["offline", 1]]);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, ...participant("4").member, roles: ["30"] });
  expect(groups()).toEqual([["30", 1], ["20", 1], ["offline", 1]]);
  emit("GUILD_ROLE_DELETE", { guild_id: guildId, role_id: "30" });
  expect(groups()).toEqual([["20", 1], ["online", 1], ["offline", 1]]);
  emit("GUILD_MEMBER_REMOVE", { guild_id: guildId, user: user("4") });
  expect(ids()).not.toContain("4");
  expect(list()?.memberCount).toBe(2);
});

test("the current user's own session presence moves their joined row between online and offline", () => {
  snapshot([participant(me), participant("2")]);
  expect(groups()).toEqual([["online", 2]]);
  emit("SESSIONS_REPLACE", [{ status: "invisible", active: true, activities: [] }]);
  expect(groups()).toEqual([["online", 1], ["offline", 1]]);
  expect(list()?.onlineCount).toBe(1);
  emit("SESSIONS_REPLACE", [{ status: "dnd", active: true, activities: [] }]);
  expect(groups()).toEqual([["online", 2]]);
  expect(list()?.onlineCount).toBe(2);
});

test("chunks and passive member data rebuild only lists containing changed members", () => {
  snapshot([participant("2", "Zulu"), participant("3", "Alpha")]);
  putChannel(thread("301"));
  snapshot([participant("4")], "301");
  const unrelated = list("301");
  emit("GUILD_MEMBERS_CHUNK", { guild_id: guildId, members: [{ ...participant("2").member, nick: "AAA" }] });
  expect(ids()).toEqual(["2", "3"]);
  expect(list("301")).toBe(unrelated);
  emit("PASSIVE_UPDATE_V2", { guild_id: guildId, updated_members: [{ ...participant("3").member, nick: "AA" }] });
  expect(ids()).toEqual(["3", "2"]);
  expect(list("301")).toBe(unrelated);
});

test("foreign and missing snapshots cannot hydrate users, members or presence", () => {
  snapshot([participant("50")], threadId, "foreign");
  snapshot([participant("51")], "missing");
  emit("THREAD_MEMBERS_UPDATE", { guild_id: "foreign", id: threadId, added_members: [participant("52")] });
  expect(list()).toBeUndefined();
  for (const id of ["50", "51", "52"]) {
    expect(getUser(id)).toBeUndefined();
    expect(getMember(guildId, id)).toBeUndefined();
    expect(getStatus(id)).toBe("offline");
  }
});

test("revoked view permission drops membership and rejects late hydration independently of history permission", () => {
  snapshot();
  expect(ids()).toEqual(["2"]);
  updateParent({ permission_overwrites: [{ id: me, type: 1, allow: "0", deny: String(P.VIEW_CHANNEL) }] });
  expect(list()).toBeUndefined();
  snapshot([participant("50")]);
  emit("THREAD_MEMBERS_UPDATE", { guild_id: guildId, id: threadId, added_members: [participant("51")] });
  expect(getUser("50")).toBeUndefined();
  expect(getMember(guildId, "51")).toBeUndefined();
  expect(getStatus("51")).toBe("offline");
  updateParent({ permission_overwrites: [] });
  expect(list()).toBeUndefined();
  snapshot([participant("3")]);
  expect(ids()).toEqual(["3"]);
});

test.each(["spoiler", "age", "geo"])("%s barriers discard membership and reject late hydration", (barrier) => {
  snapshot();
  const block = (enabled: boolean) => {
    if (barrier === "geo") emit("GUILD_UPDATE", { id: guildId, geo_restricted: enabled });
    else updateParent(barrier === "spoiler" ? { flags: enabled ? SPOILER_CHANNEL : 0 } : { nsfw: enabled });
  };
  block(true);
  expect(list()).toBeUndefined();
  snapshot([participant("50")]);
  emit("THREAD_MEMBERS_UPDATE", { guild_id: guildId, id: threadId, added_members: [participant("51")] });
  for (const id of ["50", "51"]) {
    expect(getUser(id)).toBeUndefined();
    expect(getMember(guildId, id)).toBeUndefined();
    expect(getStatus(id)).toBe("offline");
  }
  block(false);
  expect(list()).toBeUndefined();
  snapshot([participant("3")]);
  expect(ids()).toEqual(["3"]);
});

test("re-hiding a parent clears agreed thread membership without restoring it on consent alone", () => {
  emit("READY", {
    user: user(me),
    guilds: [{ ...guild, members: [{ user: user(me), roles: [], joined_at: null }],
      channels: [{ id: parentId, type: ChannelType.GUILD_TEXT, flags: SPOILER_CHANNEL }],
      threads: [thread()] }],
  });
  setSpoilerAgreement(parentId, true);
  snapshot();
  expect(ids()).toEqual(["2"]);
  setSpoilerAgreement(parentId, false);
  expect(list()).toBeUndefined();
  snapshot([participant("50")]);
  emit("THREAD_MEMBERS_UPDATE", { guild_id: guildId, id: threadId, added_members: [participant("51")] });
  expect(getUser("50")).toBeUndefined();
  expect(getMember(guildId, "51")).toBeUndefined();
  setSpoilerAgreement(parentId, true);
  expect(list()).toBeUndefined();
  snapshot([participant("3")]);
  expect(ids()).toEqual(["3"]);
});

test.each(["role", "member"])("current %s permission changes drop membership before accepting more data", (source) => {
  updateRole(role("400", 2, { permissions: String(P.VIEW_CHANNEL) }));
  updateRole({ ...everyone, permissions: "0" });
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: me, roles: ["400"], joined_at: null });
  snapshot();
  expect(ids()).toEqual(["2"]);
  if (source === "role") updateRole(role("400", 2));
  else emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: me, roles: [], joined_at: null });
  expect(list()).toBeUndefined();
  snapshot([participant("50")]);
  expect(getUser("50")).toBeUndefined();
  expect(getMember(guildId, "50")).toBeUndefined();
  updateRole(everyone);
  expect(list()).toBeUndefined();
});

test("embedded member identities cannot hydrate a different user", () => {
  const entry = participant("50");
  snapshot([{ ...entry, member: { ...entry.member, user: user("51") }, presence: { ...entry.presence, user: { id: "51" } } }]);
  expect(ids()).toEqual([]);
  expect(getUser("51")).toBeUndefined();
  expect(getMember(guildId, "51")).toBeUndefined();
  expect(getStatus("51")).toBe("offline");
});

test("a missing or foreign parent and a scheduled deletion reject membership before hydration", () => {
  putChannel({ ...thread(), parent_id: "missing" });
  snapshot([participant("50")]);
  putChannel({ id: "201", type: ChannelType.GUILD_TEXT, guild_id: "foreign" });
  putChannel({ ...thread(), parent_id: "201" });
  snapshot([participant("51")]);
  putChannel({ ...thread(), flags: 1 << 9 });
  snapshot([participant("52")]);
  for (const id of ["50", "51", "52"]) {
    expect(getUser(id)).toBeUndefined();
    expect(getMember(guildId, id)).toBeUndefined();
    expect(getStatus(id)).toBe("offline");
  }
  expect(list()).toBeUndefined();
});

test("private membership revocation rejects late snapshots until access returns, without reviving old membership", () => {
  putChannel({ ...thread(threadId, ChannelType.PRIVATE_THREAD), member: { user_id: me, join_timestamp: "" } });
  snapshot();
  emit("THREAD_MEMBERS_UPDATE", { guild_id: guildId, id: threadId, removed_member_ids: [me] });
  expect(list()).toBeUndefined();
  snapshot([participant("50")]);
  expect(getUser("50")).toBeUndefined();
  emit("THREAD_MEMBER_UPDATE", { id: threadId, user_id: me, join_timestamp: "" });
  expect(list()).toBeUndefined();
  snapshot([participant("3")]);
  expect(ids()).toEqual(["3"]);
});

test("archive, deletion and unavailable guilds clear lists and prevent late hydration", () => {
  snapshot();
  emit("THREAD_UPDATE", { id: threadId, thread_metadata: { ...getChannel(threadId)?.thread_metadata, archived: true } });
  expect(list()).toBeUndefined();
  snapshot([participant("50")]);
  emit("THREAD_MEMBERS_UPDATE", { guild_id: guildId, id: threadId, added_members: [participant("52")] });
  expect(getUser("50")).toBeUndefined();
  expect(getUser("52")).toBeUndefined();
  expect(getStatus("52")).toBe("offline");
  emit("THREAD_UPDATE", { id: threadId, thread_metadata: { ...getChannel(threadId)?.thread_metadata, archived: false } });
  expect(list()).toBeUndefined();
  snapshot();
  emit("THREAD_DELETE", { id: threadId, guild_id: guildId });
  putChannel(thread());
  expect(list()).toBeUndefined();
  snapshot();
  emit("GUILD_DELETE", { id: guildId, unavailable: true });
  expect(list()).toBeUndefined();
  snapshot([participant("51")]);
  expect(getUser("51")).toBeUndefined();
});

test.each(["READY", "LOGOUT"])("%s discards retained membership", (event) => {
  snapshot();
  expect(ids()).toEqual(["2"]);
  emit(event, event === "READY" ? { user: user(me), guilds: [], private_channels: [] } : null);
  expect(useMemberListStore.getState().threads.size).toBe(0);
  expect(list()).toBeUndefined();
});

test("switching accounts cannot retain participants from the previous account", () => {
  snapshot();
  emit("READY", { user: user("99"), guilds: [], private_channels: [] });
  expect(useMemberListStore.getState().threads.size).toBe(0);
  expect(list()).toBeUndefined();
  expect(getUser("2")).toBeUndefined();
});

test("only three lists per guild are retained and recently read lists survive eviction", () => {
  snapshot([participant("2")]);
  for (const id of ["301", "302"]) {
    putChannel(thread(id));
    snapshot([participant("3")], id);
  }
  expect(ids()).toEqual(["2"]);
  putChannel(thread("303"));
  snapshot([participant("4")], "303");
  expect(list("301")).toBeUndefined();
  expect(ids(list("302"))).toEqual(["3"]);
  expect(ids(list("303"))).toEqual(["4"]);
  expect(ids()).toEqual(["2"]);
  expect(useMemberListStore.getState().threads.get(guildId)?.size).toBe(3);
});
