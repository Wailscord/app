import { ChannelType } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { canViewGuildContent } from "../channelAccess";
import { getGuild, getRoles, isJoinedGuild } from "../guild";
import { getMember } from "../member";
import { can, computePermissions } from "../permission";
import { getCurrentUserId, getUser } from "../user";
import { invalidateCommandIndexes } from "./composer";
import { appDefault, appDefaults, changedPermissions, commandAccessible, Target, validPermissions,
  type CommandPermission, type CommandTarget } from "./integrationCommandPolicy";
import { DiscordAPIError } from "./messages";
import { canEditTarget, MANAGE_PERMISSIONS, supportsOverwrites } from "./overwritePolicy";
import { privatePanelSession } from "./privatePanelSession";

export interface IntegrationCommand {
  id: string;
  type: number;
  name: string;
  description: string;
  required?: bigint;
  permissions: CommandPermission[];
}

export interface CommandSettings {
  guildId: string;
  applicationId: string;
  commands: IntegrationCommand[];
  permissions: CommandPermission[];
  assertCurrent(): void;
}

export function canManageCommands(guildId: string) {
  return isJoinedGuild(guildId) && canViewGuildContent(guildId) && !!getMember(guildId, getCurrentUserId()) &&
    can(P.MANAGE_GUILD | P.MANAGE_ROLES, getGuild(guildId));
}

export function editableCommandTarget(guildId: string, target: CommandTarget) {
  const guild = getGuild(guildId), me = getCurrentUserId();
  if (!guild || !me) return false;
  if (appDefault(guildId, target)) return true;
  if (target.type === Target.Channel) {
    const channel = getChannel(target.id);
    return channel?.guild_id === guildId && channel.type !== ChannelType.GUILD_CATEGORY && supportsOverwrites(channel) && can(MANAGE_PERMISSIONS, channel);
  }
  const member = target.type === Target.Member;
  const user = member && getUser(target.id);
  if (member && (!user || user.bot || !can(P.USE_APPLICATION_COMMANDS, guild))) return false;
  return canEditTarget(guild, getRoles(guildId), me, getMember(guildId, me), { type: member ? 1 : 0, id: target.id },
    member ? getMember(guildId, target.id) : undefined);
}

export function hasCommandAccess(settings: CommandSettings, command?: IntegrationCommand, draft?: CommandPermission[]) {
  const { guildId } = settings;
  const guild = getGuild(guildId), member = getMember(guildId, getCurrentUserId());
  return !!guild && !!member && commandAccessible(guildId, member, computePermissions(guild),
    command ? settings.permissions : draft ?? settings.permissions, command ? draft ?? command.permissions : undefined, command?.required);
}

function invalid(): never {
  throw new Error("Invalid command permission data");
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function readPermissions(value: unknown, guildId: string, appId: string, id: string) {
  if (!record(value) || value.id !== id || (value.guild_id != null && value.guild_id !== guildId) ||
    (value.application_id != null && value.application_id !== appId) || !validPermissions(value.permissions)) invalid();
  const entries = value.permissions.map(({ id, type, permission }) => ({ id, type, permission }));
  return id === appId ? appDefaults(guildId, entries) : entries;
}

function supportsGuild(value: unknown) {
  if (value == null) return true;
  if (!Array.isArray(value) || !value.every(Number.isSafeInteger)) invalid();
  return value.includes(0);
}

function readCommands(value: unknown, guildId: string, appId: string) {
  if (!record(value) || !Array.isArray(value.application_commands) || !Array.isArray(value.permissions)) invalid();
  const permissions = new Map<string, CommandPermission[]>();
  for (const entry of value.permissions) {
    if (!snowflake(entry?.id) || permissions.has(entry.id)) invalid();
    permissions.set(entry.id, readPermissions(entry, guildId, appId, entry.id));
  }
  const commands: IntegrationCommand[] = [];
  const seen = new Set<string>();
  for (const command of value.application_commands) {
    if (!record(command) || command.application_id !== appId || !snowflake(command.id) || command.id === appId || seen.has(command.id) ||
      (command.guild_id != null && command.guild_id !== guildId)) invalid();
    seen.add(command.id);
    if (!supportsGuild(command.integration_types) || !supportsGuild(command.contexts)) continue;
    const { id, type, name, description, default_member_permissions: required } = command;
    if (typeof type !== "number" || ![1, 2, 3, 4].includes(type) || typeof name !== "string" || !name.trim() ||
      (description != null && typeof description !== "string") || (required != null && required !== "0" && !snowflake(required))) invalid();
    commands.push({ id, type, name, description: description ?? "", permissions: permissions.get(id) ?? [],
      required: required == null ? undefined : BigInt(required) });
  }
  return commands.sort((a, b) => Number(a.type === 1) - Number(b.type === 1) || a.name.localeCompare(b.name));
}

const permissionPath = (app: string, guild: string, id: string) => `/applications/${app}/guilds/${guild}/commands/${id}/permissions`;

export async function loadIntegrationCommands(guildId: string, applicationId: string, mounted: () => boolean): Promise<CommandSettings> {
  if (!snowflake(guildId) || !snowflake(applicationId)) invalid();
  const session = privatePanelSession(() => mounted() && canManageCommands(guildId));
  const [defaults, index] = await Promise.all([
    session.request("GET", permissionPath(applicationId, guildId, applicationId)).catch((error: unknown) => {
      if (error instanceof DiscordAPIError && error.status === 404) return { id: applicationId, permissions: [] };
      throw error;
    }),
    session.request("GET", `/guilds/${guildId}/application-commands/${applicationId}`),
  ]);
  session.assertCurrent();
  return { guildId, applicationId, assertCurrent: session.assertCurrent, permissions: readPermissions(defaults, guildId, applicationId, applicationId),
    commands: readCommands(index, guildId, applicationId) };
}

export async function saveIntegrationPermissions(settings: CommandSettings, id: string, entries: CommandPermission[]): Promise<CommandSettings> {
  settings.assertCurrent();
  const { applicationId, guildId } = settings;
  const command = settings.commands.find((c) => c.id === id);
  if ((!command && id !== applicationId) || !validPermissions(entries)) invalid();
  const draft = entries.map(({ type, id, permission }) => ({ type, id, permission }));
  if (!command && draft.filter((entry) => appDefault(guildId, entry)).length !== 2) invalid();
  const changes = changedPermissions(command?.permissions ?? settings.permissions, draft);
  if (!changes.length) return settings;
  const session = privatePanelSession(() => {
    settings.assertCurrent();
    return hasCommandAccess(settings, command) && hasCommandAccess(settings, command, draft) &&
      changes.every((entry) => editableCommandTarget(guildId, entry));
  });
  const permissions = command ? draft : draft.filter((p) => !p.permission || !appDefault(guildId, p));
  const response = await session.request("PUT", permissionPath(applicationId, guildId, id), { permissions });
  session.assertCurrent();
  invalidateCommandIndexes();
  const saved = readPermissions(response, guildId, applicationId, id);
  return command ? { ...settings, commands: settings.commands.map((item) => item === command ? { ...item, permissions: saved } : item) }
    : { ...settings, permissions: saved };
}
