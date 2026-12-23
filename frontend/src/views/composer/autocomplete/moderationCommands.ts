import type { Channel, Guild, User } from "@/discord/types";
import { t } from "@/i18n";
import { can, computePermissions, getChannel, getCurrentUserId, getGuild, getMember, getRoles, getUser, isUnavailable } from "@/stores";
import type { CommandOption, CommandOptionValue } from "@/stores/actions/composer";
import { DiscordAPIError } from "@/stores/actions/messages";
import { banMember, kickMember, timeoutMember } from "@/stores/actions/people";
import { hasPermission, Permissions, userTag } from "@/utils";
import { outranks } from "@/views/profile/perms";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

export type ModerationName = "ban" | "kick" | "timeout";

const commands = {
  kick: { permission: Permissions.KICK_MEMBERS, user: "gF8IpD", reason: "QWldgj", denied: "6RIwPI", failed: "l0gNlp", success: "9wzHDV" },
  ban: { permission: Permissions.BAN_MEMBERS, user: "z3XPjr", reason: "dG4noU", denied: "R27LJl", failed: "w2J6Qs", success: "YflWdM" },
  timeout: { permission: Permissions.MODERATE_MEMBERS, user: "UU3VRm", reason: "akHScA", denied: "F5pqSf", failed: "+mWyVq", success: "BbRV6o" },
} as const;

const intervals = {
  kick: [],
  ban: [
    { value: 0, label: () => t("4obaMS") },
    { value: 3600, label: () => t("RKpitY") },
    { value: 21600, label: () => t("8WfJZ8") },
    { value: 43200, label: () => t("p1up7u") },
    { value: 86400, label: () => t("XuVkkD") },
    { value: 259200, label: () => t("gMcDS+") },
    { value: 604800, label: () => t("FA7IUk") },
  ],
  timeout: [
    { value: 60, label: () => t("4zv/jq", { secs: 60 }) },
    { value: 300, label: () => t("opVZ9q", { mins: 5 }) },
    { value: 600, label: () => t("opVZ9q", { mins: 10 }) },
    { value: 3600, label: () => t("xCjYxK", { hours: 1 }) },
    { value: 86400, label: () => t("k2UNz+", { days: 1 }) },
    { value: 604800, label: () => t("EmoBD2", { weeks: 1 }) },
  ],
};

export function moderationChoices(name: ModerationName) {
  return intervals[name].map(({ value, label }) => ({ value, name: label() }));
}

const intervalName = { ban: "delete_messages", timeout: "duration" };

export function moderationOptions(name: ModerationName): CommandOption[] {
  const options: CommandOption[] = [{ type: 6, name: "user", required: true, description: t(commands[name].user) }];
  if (name !== "kick") options.push({
    type: 4, name: intervalName[name], required: true, description: t(name === "ban" ? "smrvA6" : "SNqN1e"), choices: moderationChoices(name),
  });
  options.push({ type: 3, name: "reason", required: false, description: t(commands[name].reason), max_length: 512 });
  return options;
}

function authorizedGuild(guildId: string, name: ModerationName) {
  const guild = getGuild(guildId);
  if (!guild || isUnavailable(guild.id) || !getMember(guild.id, getCurrentUserId())) return;
  if (can(commands[name].permission, guild)) return guild;
}

export function canModerate(channel: Channel, name: ModerationName): boolean {
  return channel.guild_id != null && getChannel(channel.id)?.guild_id === channel.guild_id && authorizedGuild(channel.guild_id, name) != null;
}

function validTarget(guild: Guild, name: ModerationName, id: string, user: User | undefined): boolean {
  if (!outranks(guild, id)) return false;
  const member = getMember(guild.id, id);
  if (!member) return name === "ban" && guild.owner_id === getCurrentUserId();
  const roles = getRoles(guild.id);
  if (member.roles.some((role) => !roles.has(role))) return false;
  if (name === "ban") return true;
  if (!user) return false;
  return name === "kick" || (!user.system && !(user.bot && user.discriminator === "0000") &&
    !hasPermission(computePermissions(guild, id), Permissions.ADMINISTRATOR));
}

export function canModerateMember(guildId: string, name: ModerationName, id: string): boolean {
  const guild = authorizedGuild(guildId, name);
  return guild != null && validTarget(guild, name, id, getUser(id));
}

function tag(user: User) {
  const modern = user.discriminator == null || user.discriminator === "0" || user.discriminator === "0000";
  if (hidePersonalInformation(useStreamerMode.getState())) return modern ? `${user.username[0]}…` : user.username;
  return modern ? user.username : userTag(user);
}

export async function moderateMember(guildId: string, name: ModerationName, id: string, seconds: number, reason?: string, report?: string): Promise<string> {
  const command = commands[name];
  if (!/^[1-9]\d{16,19}$/.test(id) || (reason != null && reason.length > 512) ||
    (name !== "kick" && !intervals[name].some((choice) => choice.value === seconds))) throw new Error(t(command.failed));
  if (!canModerateMember(guildId, name, id)) throw new Error(t(command.denied));
  const user = getUser(id);
  try {
    if (name === "kick") await kickMember(guildId, id, reason, report);
    else if (name === "ban") await banMember(guildId, id, seconds, reason, report);
    else await timeoutMember(guildId, id, new Date(Date.now() + seconds * 1000).toISOString(), reason, report);
  } catch (cause) {
    if (!(cause instanceof DiscordAPIError)) throw cause;
    throw new Error(t(command.failed), { cause });
  }
  return t(command.success, { user: user ? tag(user) : id, duration: seconds });
}

export async function moderate(channel: Channel, name: ModerationName, options: CommandOptionValue[]): Promise<string> {
  if (channel.guild_id == null || getChannel(channel.id)?.guild_id !== channel.guild_id) throw new Error(t(commands[name].denied));
  let id: string | undefined;
  let seconds = name === "kick" ? 0 : undefined;
  let reason: string | undefined;
  for (const option of options) {
    if (!("value" in option)) throw new Error(t(commands[name].failed));
    const { name: field, type, value } = option;
    if (field === "user" && type === 6 && typeof value === "string" && id == null) id = value;
    else if (field === "reason" && type === 3 && typeof value === "string" && reason == null) reason = value;
    else if (name !== "kick" && field === intervalName[name] && type === 4 && typeof value === "number" && seconds == null) seconds = value;
    else throw new Error(t(commands[name].failed));
  }
  if (!id || seconds == null) throw new Error(t(commands[name].failed));
  return moderateMember(channel.guild_id, name, id, seconds, reason);
}
