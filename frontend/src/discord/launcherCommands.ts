import type { ApplicationCommand, CommandIndex } from "@/stores/actions/composer";
import { isPrivateChannel, isThread } from "@/stores/channel";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { gameIsRestricted } from "./games";
import { ChannelType, type Channel } from "./types";

export interface LauncherAccess {
  channel: Channel;
  userId: string;
  roleIds: readonly string[];
  grants: bigint;
  preview?: { roleIds: readonly string[]; actualGrants: bigint };
  nsfwAllowed: boolean;
  guildNsfw?: boolean;
  channelNsfw?: boolean;
  viewNsfwCommands?: boolean;
  menu?: boolean;
}

const CHAT = 1, MENU_TYPES = [2, 3];
const GUILD = 0, BOT_DM = 1, PRIVATE_CHANNEL = 2;
const GUILD_INSTALL = 0, USER_INSTALL = 1;
type Overrides = ApplicationCommand["permissions"];

function memberOverride(overrides: Overrides, guildId: string, roleIds: readonly string[], preview: boolean) {
  if (!preview && overrides?.user != null) return overrides.user;
  const roles = overrides?.roles;
  if (!roles) return;
  let denied = false;
  for (const id of roleIds) {
    if (id === guildId) continue;
    if (roles[id] === true) return true;
    if (roles[id] === false) denied = true;
  }
  return denied ? false : roles[guildId];
}

function channelOverride(overrides: Overrides, guildId: string, channelId: string) {
  const channels = overrides?.channels;
  if (!channels) return;
  return channels[channelId] ?? (snowflake(guildId) ? channels[String(BigInt(guildId) - 1n)] : undefined);
}

export function launcherCommandAllowed(
  command: ApplicationCommand, app: CommandIndex["applications"][number], access: LauncherAccess,
  guildInstalled: boolean, userInstalled: boolean,
): boolean {
  const { channel, grants, roleIds } = access;
  const guildId = channel.guild_id;
  if (!access.userId || command.application_id !== app.id || MENU_TYPES.includes(command.type) !== !!access.menu) return false;
  if ((guildId == null) !== isPrivateChannel(channel)) return false;
  if (command.guild_id != null && command.guild_id !== guildId) return false;

  const recipient = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  const botDM = channel.type === ChannelType.DM && recipient != null && recipient === (app.bot_id ?? app.bot?.id);
  const context = guildId != null ? GUILD : botDM ? BOT_DM : PRIVATE_CHANNEL;
  if (command.contexts != null) {
    if (!command.contexts.includes(context)) return false;
  } else if (context === PRIVATE_CHANNEL || (botDM && command.dm_permission === false)) return false;

  const installs = command.integration_types;
  const viaGuild = guildInstalled && context !== PRIVATE_CHANNEL && (installs == null || installs.includes(GUILD_INSTALL));
  const onDemand = !guildInstalled && !userInstalled && (app.integration_types_config == null || app.integration_types_config[USER_INSTALL] != null);
  const viaUser = command.guild_id == null && (userInstalled || onDemand) && installs?.includes(USER_INSTALL);
  if (!viaGuild && !viaUser) return false;

  const thread = isThread(channel);
  if (command.nsfw || gameIsRestricted(app, false)) {
    if (!access.nsfwAllowed) return false;
    if (guildId == null) {
      if (!access.viewNsfwCommands) return false;
    } else if (!access.guildNsfw && !(access.channelNsfw ?? channel.nsfw)) return false;
  }

  if (guildId == null || hasPermission(grants, Permissions.ADMINISTRATOR)) return true;
  if (viaUser && (userInstalled || command.type === CHAT)) return true;
  if (viaGuild) {
    const send = thread ? Permissions.SEND_MESSAGES_IN_THREADS : Permissions.SEND_MESSAGES;
    if (!hasPermission(grants, Permissions.VIEW_CHANNEL | Permissions.USE_APPLICATION_COMMANDS | send)) return false;
  }

  const channelId = thread ? channel.parent_id ?? channel.id : channel.id;
  const allowed = channelOverride(command.permissions, guildId, channelId) ?? channelOverride(app.permissions, guildId, channelId);
  if (allowed === false) return false;
  if (access.preview) {
    const { actualGrants, roleIds: selected } = access.preview;
    if (!hasPermission(actualGrants, Permissions.ADMINISTRATOR) && !roleAllowed(command, app, guildId, roleIds, actualGrants, false)) return false;
    return roleAllowed(command, app, guildId, selected, grants, true);
  }
  return roleAllowed(command, app, guildId, roleIds, grants, false);
}

function roleAllowed(command: ApplicationCommand, app: CommandIndex["applications"][number], guildId: string,
  roleIds: readonly string[], grants: bigint, preview: boolean) {
  const member = memberOverride(command.permissions, guildId, roleIds, preview);
  if (member != null) return member;
  if (memberOverride(app.permissions, guildId, roleIds, preview) === false) return false;

  const required = command.default_member_permissions;
  if (required == null) return true;
  if (!/^\d{1,20}$/.test(required)) return false;
  const mask = parsePermissions(required);
  return mask !== 0n && hasPermission(grants, mask);
}
