import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import type { APIResponse } from "@/platform/types";
import { Permissions as P } from "@/utils/permissions";
import { emit, getChannel } from "../index";
import { canRemoveThreadMember, setSpoilerAgreement } from "../channelAccess";
import { removeThreadMember } from "./channels";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (url: string) => url }));

const guild = "100";
const parent = "110";
const thread = "112";
const target = "2";
const base = P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY | P.SEND_MESSAGES_IN_THREADS;

function ready(account = "1", manager = false) {
  emit("READY", {
    user: { id: account, username: "creator", nsfw_allowed: true },
    guilds: [{ id: guild, owner_id: "9", roles: [
      { id: guild, permissions: String(base) },
      { id: "120", permissions: String(P.MANAGE_THREADS) },
    ], members: [{ user: { id: account }, roles: manager ? ["120"] : [] }],
    channels: [{ id: parent, type: ChannelType.GUILD_TEXT }],
    threads: [{ id: thread, guild_id: guild, parent_id: parent, type: ChannelType.PRIVATE_THREAD, owner_id: "1",
      thread_metadata: { archived: true, locked: true }, member: { user_id: account, join_timestamp: "" },
      member_count: 3, member_ids_preview: [account, target, "3"] }] }],
  });
}

beforeEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
  request.mockResolvedValue({ status: 204, body: null });
  ready();
});
afterEach(() => emit("LOGOUT", null));

test("a locked private thread creator removes another member without optimistic membership changes", async () => {
  expect(canRemoveThreadMember(thread, target)).toBe(true);
  await removeThreadMember(thread, target);
  expect(request).toHaveBeenCalledExactlyOnceWith("DELETE", `/channels/${thread}/thread-members/${target}`, { location: ["Context Menu"] }, undefined);
  expect(getChannel(thread)).toMatchObject({ member_count: 3, member_ids_preview: ["1", target, "3"], member: { user_id: "1" } });
  emit("THREAD_MEMBERS_UPDATE", { id: thread, guild_id: guild, removed_member_ids: [target], member_count: 2 });
  expect(getChannel(thread)).toMatchObject({ member_count: 2, member_ids_preview: ["1", "3"], member: { user_id: "1" } });
});

test("ordinary members and public thread creators have no removal privilege", async () => {
  emit("THREAD_UPDATE", { id: thread, owner_id: target });
  expect(canRemoveThreadMember(thread, target)).toBe(false);
  await expect(removeThreadMember(thread, target)).rejects.toThrow();
  emit("THREAD_UPDATE", { id: thread, owner_id: "1", type: ChannelType.PUBLIC_THREAD });
  expect(canRemoveThreadMember(thread, target)).toBe(false);
  emit("CHANNEL_UPDATE", { id: parent, type: ChannelType.GUILD_FORUM });
  await expect(removeThreadMember(thread, target)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test.each([ChannelType.GUILD_TEXT, ChannelType.GUILD_FORUM])("thread managers can remove from public threads under channel type %s", async (type) => {
  ready("1", true);
  emit("CHANNEL_UPDATE", { id: parent, type });
  emit("THREAD_UPDATE", { id: thread, owner_id: target, type: ChannelType.PUBLIC_THREAD });
  expect(canRemoveThreadMember(thread, target)).toBe(true);
  await removeThreadMember(thread, target, "Custom Location");
  expect(request).toHaveBeenCalledExactlyOnceWith("DELETE", `/channels/${thread}/thread-members/${target}`, { location: ["Custom Location"] }, undefined);
});

test("self, media threads, missing channels and nonthreads cannot be removed through this action", async () => {
  ready("1", true);
  await expect(removeThreadMember(thread, "1")).rejects.toThrow();
  emit("THREAD_UPDATE", { id: thread, type: ChannelType.MEDIA_THREAD });
  await expect(removeThreadMember(thread, target)).rejects.toThrow();
  await expect(removeThreadMember(parent, target)).rejects.toThrow();
  await expect(removeThreadMember("missing", target)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("threads must still belong to an available guild parent", async () => {
  expect(canRemoveThreadMember(thread, target)).toBe(true);
  emit("CHANNEL_DELETE", { id: parent, guild_id: guild });
  await expect(removeThreadMember(thread, target)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test.each(["owner", "view", "spoiler", "geo", "unavailable", "deleted", "account"])("removal rechecks %s changes after a menu becomes eligible", async (change) => {
  expect(canRemoveThreadMember(thread, target)).toBe(true);
  if (change === "owner") emit("THREAD_UPDATE", { id: thread, owner_id: target });
  else if (change === "view") emit("CHANNEL_UPDATE", { id: parent, permission_overwrites: [{ id: "1", type: 1, allow: "0", deny: String(P.VIEW_CHANNEL) }] });
  else if (change === "spoiler") {
    emit("CHANNEL_UPDATE", { id: parent, flags: 1 << 21 });
    setSpoilerAgreement(parent, true);
    expect(canRemoveThreadMember(thread, target)).toBe(true);
    setSpoilerAgreement(parent, false);
  } else if (change === "geo") emit("GUILD_UPDATE", { id: guild, geo_restricted: true });
  else if (change === "unavailable") emit("GUILD_DELETE", { id: guild, unavailable: true });
  else if (change === "deleted") emit("THREAD_DELETE", { id: thread, guild_id: guild });
  else ready("4");
  expect(canRemoveThreadMember(thread, target)).toBe(false);
  await expect(removeThreadMember(thread, target)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test.each(["role", "member"])("revoking manager %s access prevents the request", async (change) => {
  ready("1", true);
  emit("THREAD_UPDATE", { id: thread, owner_id: target, type: ChannelType.PUBLIC_THREAD });
  expect(canRemoveThreadMember(thread, target)).toBe(true);
  if (change === "role") emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: { id: "120", permissions: "0" } });
  else emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user: { id: "1" }, roles: [] });
  expect(canRemoveThreadMember(thread, target)).toBe(false);
  await expect(removeThreadMember(thread, target)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test.each(["READY", "LOGOUT"])("%s aborts a pending removal without hydrating returned state", async (event) => {
  let finish!: (response: APIResponse) => void;
  request.mockReturnValueOnce(new Promise<APIResponse>((resolve) => { finish = resolve; }));
  const removing = removeThreadMember(thread, target);
  if (event === "READY") ready("4");
  else emit("LOGOUT", null);
  finish({ status: 200, body: { member_count: 0, member_ids_preview: [], member: { user_id: target } } });
  await expect(removing).rejects.toMatchObject({ name: "AbortError" });
  if (event === "READY") expect(getChannel(thread)).toMatchObject({ member_count: 3, member_ids_preview: ["4", target, "3"], member: { user_id: "4" } });
  else expect(getChannel(thread)).toBeUndefined();
});

test("HTTP failures propagate without removing anyone locally", async () => {
  request.mockResolvedValueOnce({ status: 403, body: { message: "Missing Permissions", code: 50013 } });
  await expect(removeThreadMember(thread, target)).rejects.toMatchObject({ status: 403, code: 50013, message: "Missing Permissions" });
  expect(getChannel(thread)).toMatchObject({ member_count: 3, member_ids_preview: ["1", target, "3"] });
});
