import { expect, test } from "vitest";
import type { ApplicationCommand, CommandIndex } from "@/stores/actions/composer";
import { Permissions as P } from "@/utils/permissions";
import { launcherCommandAllowed as allowed, type LauncherAccess } from "./launcherCommands";
import { ChannelType } from "./types";

const app: CommandIndex["applications"][number] = { id: "10", name: "Tools", bot_id: "11", icon: null };
const chat: ApplicationCommand = { id: "12", application_id: app.id, version: "1", type: 1, name: "roll", description: "Roll dice" };
const guild = "999999999999999999", allChannels = "999999999999999998";
const grants = P.VIEW_CHANNEL | P.USE_APPLICATION_COMMANDS | P.SEND_MESSAGES;
const access: LauncherAccess = {
  channel: { id: "20", type: ChannelType.GUILD_TEXT, guild_id: guild }, userId: "30", roleIds: ["40", "41"], grants, nsfwAllowed: true,
};
const botDM: LauncherAccess = { ...access, channel: { id: "21", type: ChannelType.DM, recipient_ids: ["11"] }, grants: 0n };
const dm: LauncherAccess = { ...botDM, channel: { ...botDM.channel, recipient_ids: ["55"] } };
const group: LauncherAccess = { ...botDM, channel: { id: "22", type: ChannelType.GROUP_DM, recipient_ids: ["11", "55"] } };
const thread: LauncherAccess = {
  ...access, channel: { id: "23", type: ChannelType.PUBLIC_THREAD, parent_id: "20", guild_id: guild },
  grants: P.VIEW_CHANNEL | P.USE_APPLICATION_COMMANDS | P.SEND_MESSAGES_IN_THREADS,
};

test("a command cannot cross application, guild, command type or installation boundaries, even for admins", () => {
  const admin = { ...access, grants: P.ADMINISTRATOR };
  expect(allowed({ ...chat, type: 4, guild_id: guild }, app, admin, true, false)).toBe(true);
  for (const fields of [{ type: 2 }, { type: 3 }, { application_id: "99" }, { guild_id: "99" }, { contexts: [2] }, { integration_types: [] }]) {
    expect(allowed({ ...chat, ...fields }, app, admin, true, true)).toBe(false);
  }
  expect(allowed({ ...chat, guild_id: guild, integration_types: [1] }, app, admin, true, true)).toBe(false);
  expect(allowed({ ...chat, guild_id: guild }, app, botDM, true, false)).toBe(false);
  expect(allowed({ ...chat, integration_types: [0] }, app, admin, false, true)).toBe(false);
  expect(allowed({ ...chat, integration_types: [1] }, app, admin, true, false)).toBe(false);
  expect(allowed(chat, app, { ...access, userId: "" }, true, false)).toBe(false);
});

test("bot DMs match the command's own bot; explicit contexts replace the legacy DM flag", () => {
  const legacy = { ...chat, default_member_permissions: "0" };
  expect(allowed(legacy, app, botDM, true, false)).toBe(true);
  expect(allowed({ ...legacy, dm_permission: false }, app, botDM, true, false)).toBe(false);
  const explicit = { ...legacy, contexts: [1], dm_permission: false };
  expect(allowed(explicit, app, botDM, true, false)).toBe(true);
  expect(allowed(explicit, { ...app, bot_id: undefined, bot: { id: "11" } }, botDM, true, false)).toBe(true);
  expect(allowed(explicit, app, dm, true, false)).toBe(false);
  expect(allowed(explicit, app, group, true, false)).toBe(false);
  expect(allowed(explicit, app, access, true, false)).toBe(false);
});

test("other DMs and groups require both private context and user installation support", () => {
  const user = { ...chat, dm_permission: true, integration_types: [1] };
  for (const target of [dm, group]) {
    expect(allowed(user, app, target, false, true)).toBe(false);
    expect(allowed({ ...user, contexts: [2] }, app, target, false, true)).toBe(true);
    expect(allowed({ ...user, contexts: [2], integration_types: [0] }, app, target, true, false)).toBe(false);
  }
  expect(allowed({ ...user, contexts: [2] }, app, botDM, false, true)).toBe(false);
});

test("on-demand chat requires an explicit user integration, not an installed app's missing authority", () => {
  const user = { ...chat, integration_types: [1], contexts: [0, 2], default_member_permissions: "0" };
  const readOnly = { ...access, grants: P.VIEW_CHANNEL };
  expect(allowed(user, app, readOnly, false, false)).toBe(true);
  expect(allowed(user, app, group, false, false)).toBe(true);
  expect(allowed(user, { ...app, integration_types_config: { 0: {} } }, readOnly, false, false)).toBe(false);
  expect(allowed(user, app, readOnly, true, false)).toBe(false);
  expect(allowed({ ...user, guild_id: guild }, app, access, false, false)).toBe(false);
  expect(allowed(chat, app, access, false, false)).toBe(false);
  expect(allowed({ ...chat, integration_types: [0] }, app, access, false, false)).toBe(false);
  const primary = { ...user, type: 4 };
  expect(allowed(primary, app, access, false, false)).toBe(false);
  expect(allowed({ ...primary, default_member_permissions: null }, app, readOnly, false, false)).toBe(true);
  expect(allowed(primary, app, readOnly, false, true)).toBe(true);
});

test("only an explicitly supported user install bypasses guild defaults, overrides and send restrictions", () => {
  const restricted = { ...chat, permissions: { user: false }, default_member_permissions: "0" };
  const both = { ...restricted, integration_types: [0, 1] };
  expect(allowed(both, app, { ...access, grants: P.VIEW_CHANNEL }, true, true)).toBe(true);
  expect(allowed(both, app, access, true, false)).toBe(false);
  expect(allowed(restricted, app, access, true, true)).toBe(false);
  expect(allowed({ ...both, guild_id: guild }, app, access, true, true)).toBe(false);
  expect(allowed(restricted, app, { ...access, grants: P.ADMINISTRATOR }, true, false)).toBe(true);
  for (const bit of [P.VIEW_CHANNEL, P.USE_APPLICATION_COMMANDS, P.SEND_MESSAGES]) {
    expect(allowed({ ...chat, permissions: { user: true } }, app, { ...access, grants: grants & ~bit }, true, false)).toBe(false);
  }
});

test("thread permission targets the parent, not the thread or a non-thread's category", () => {
  const denied = { ...app, permissions: { channels: { [allChannels]: false } } };
  const parent = { ...chat, permissions: { channels: { 20: true } } };
  expect(allowed(chat, denied, thread, true, false)).toBe(false);
  expect(allowed(parent, denied, thread, true, false)).toBe(true);
  expect(allowed(parent, denied, { ...thread, grants }, true, false)).toBe(false);
  expect(allowed({ ...chat, permissions: { channels: { 23: true } } }, denied, thread, true, false)).toBe(false);
  const categorized = { ...access, channel: { ...access.channel, parent_id: "24" } };
  expect(allowed({ ...chat, permissions: { channels: { 24: true } } }, denied, categorized, true, false)).toBe(false);
});

test("a channel decision is independent of member overrides and command rules precede app rules", () => {
  const blocked = { ...app, permissions: { channels: { 20: false }, user: false } };
  const allow = { ...chat, permissions: { channels: { [allChannels]: true }, user: true } };
  expect(allowed(allow, blocked, access, true, false)).toBe(true);
  expect(allowed({ ...chat, permissions: { user: true } }, blocked, access, true, false)).toBe(false);
  expect(allowed({ ...chat, permissions: { channels: { 20: true } } }, blocked, access, true, false)).toBe(false);
  expect(allowed({ ...chat, permissions: { user: true, channels: { 20: false, [allChannels]: true } } }, app, access, true, false)).toBe(false);
});

test("member rules prioritize the user, any matching role allow, matching denies, then everyone", () => {
  const roles = { 40: false, 41: true, [guild]: false };
  const disabled = { ...chat, default_member_permissions: "0" };
  expect(allowed({ ...disabled, permissions: { roles } }, app, access, true, false)).toBe(true);
  expect(allowed({ ...chat, permissions: { user: false, roles } }, app, access, true, false)).toBe(false);
  expect(allowed({ ...disabled, permissions: { user: true, roles } }, app, { ...access, roleIds: ["40"] }, true, false)).toBe(true);
  expect(allowed(chat, { ...app, permissions: { roles: { 40: false, [guild]: true } } }, access, true, false)).toBe(false);
  expect(allowed(chat, { ...app, permissions: { roles } }, { ...access, roleIds: [] }, true, false)).toBe(false);
});

test("an application allow cannot grant missing default bits or a command disabled by default", () => {
  const permitted = { ...app, permissions: { user: true } };
  const required = P.MANAGE_THREADS | P.VIEW_CHANNEL;
  const command = { ...chat, default_member_permissions: String(required) };
  expect(allowed(command, permitted, access, true, false)).toBe(false);
  expect(allowed(command, permitted, { ...access, grants: grants | required }, true, false)).toBe(true);
  for (const mask of ["0", "", "bad"]) expect(allowed({ ...chat, default_member_permissions: mask }, permitted, access, true, false)).toBe(false);
});

test("command and application age restrictions precede every installation and administrator bypass", () => {
  const mature = { ...chat, nsfw: true, integration_types: [0, 1], contexts: [0, 1, 2] };
  const ageChannel = { ...access, channel: { ...access.channel, nsfw: true } };
  expect(allowed(mature, app, { ...access, grants: P.ADMINISTRATOR }, true, true)).toBe(false);
  expect(allowed(mature, app, ageChannel, true, false)).toBe(true);
  expect(allowed(mature, app, { ...ageChannel, nsfwAllowed: false }, true, true)).toBe(false);
  expect(allowed(mature, app, { ...access, guildNsfw: true }, true, false)).toBe(true);
  expect(allowed(mature, app, { ...thread, channelNsfw: true }, true, false)).toBe(true);
  expect(allowed(mature, app, botDM, true, false)).toBe(false);
  expect(allowed(mature, app, { ...dm, viewNsfwCommands: true }, false, true)).toBe(true);
  expect(allowed(mature, app, { ...group, nsfwAllowed: false, viewNsfwCommands: true }, false, true)).toBe(false);
  const restricted = { ...app, content_classification: { discord_classifications: "8" } };
  expect(allowed(chat, restricted, access, true, false)).toBe(false);
  expect(allowed(chat, restricted, ageChannel, true, false)).toBe(true);
});
