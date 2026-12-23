import { useEffect, useMemo, useState } from "react";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { launcherCommandAllowed, type LauncherAccess } from "@/discord/launcherCommands";
import { ChannelType } from "@/discord/types";
import {
  fetchCommandIndex, fetchUserCommandIndex, useCommandRevision, type ApplicationCommand, type CommandIndex,
} from "@/stores/actions/composer";
import { getChannel, isAgeRestrictedChannel, useChannel } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { getUserExperimentBucket, useExperimentBucket } from "@/stores/experiments";
import { getGuild, useGuild } from "@/stores/guild";
import { getMember, useMember } from "@/stores/member";
import { commandPreview, computePermissions } from "@/stores/permission";
import { useRolePreview } from "@/stores/rolePreview";
import { isBlocked, useRelationship } from "@/stores/relationship";
import { getCurrentUser, getUser, useCurrentUser, useUser } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { murmurhash3 } from "@/utils/murmurhash";
import { hasPermission, Permissions, restrictedLevel } from "@/utils/permissions";
import { launcherAllowed } from "./appLauncher";
import { commandLeaves, type SlashCommand } from "./autocomplete/commands";

const nsfwExperiment = murmurhash3("2025-09-server-nsfw-level");
type IndexApp = CommandIndex["applications"][number];
export interface LauncherIndexes { context?: CommandIndex; user: CommandIndex; revision: number }
export interface AppGroup {
  app: DirectoryApplication;
  context: boolean;
  user: boolean;
  commands: SlashCommand[];
  primary?: ApplicationCommand;
}

export function launcherStartLabel(primary: ApplicationCommand) {
  const name = primary.name_localized || primary.name;
  return (name.charAt(0).toLocaleUpperCase() + name.slice(1)).replaceAll("_", " ").trim();
}

export function launcherAccess(channelId: string, menu = false): LauncherAccess | undefined {
  const channel = getChannel(channelId), me = getCurrentUser();
  if (!channel || !me || channelBarrier(channel, channel.guild_id ?? null) || (!(menu && channel.guild_id) && !launcherAllowed(channel))) return;
  const recipient = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  if (channel.type === ChannelType.DM && recipient && isBlocked(recipient)) return;
  const member = getMember(channel.guild_id, me.id);
  if (channel.guild_id && (!member || member.pending)) return;
  const guild = getGuild(channel.guild_id);
  const level = getUserExperimentBucket(nsfwExperiment) === 1 ? guild?.nsfw_level : guild?.owner_configured_content_level;
  const gated = (useDataRestrictions.getState().ageGates & 32) !== 0;
  return {
    menu, channel, userId: me.id, roleIds: member?.roles ?? [], grants: computePermissions(channel), preview: commandPreview(channel), nsfwAllowed: me.nsfw_allowed === true,
    guildNsfw: restrictedLevel(level), channelNsfw: isAgeRestrictedChannel(channel),
    viewNsfwCommands: setting("textAndImages", "viewNsfwCommands") === true &&
      (!gated || (me.age_verification_status !== 1 && me.age_verification_status !== 99999)),
  };
}

function contextIndex({ channel, grants }: LauncherAccess) {
  if (channel.guild_id) return hasPermission(grants, Permissions.VIEW_CHANNEL | Permissions.USE_APPLICATION_COMMANDS);
  return channel.type === ChannelType.DM && getUser(channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id)?.bot === true;
}

export async function launcherIndexes(channelId: string, menu = false): Promise<LauncherIndexes> {
  const access = launcherAccess(channelId, menu);
  if (!access) throw new DOMException("Channel unavailable", "AbortError");
  const revision = useCommandRevision.getState();
  const [context, user] = await Promise.all([contextIndex(access) ? fetchCommandIndex(access.channel) : undefined, fetchUserCommandIndex()]);
  if (revision !== useCommandRevision.getState()) throw new DOMException("Command index changed", "AbortError");
  return { context, user, revision };
}

function useCommandAccess(channelId?: string, menu = false) {
  const channel = useChannel(channelId);
  const user = useCurrentUser();
  const member = useMember(channel?.guild_id, user?.id);
  const preview = useRolePreview(channel?.guild_id);
  const guild = useGuild(channel?.guild_id);
  const parent = useChannel(channel?.parent_id);
  const recipient = channel?.type === ChannelType.DM ? channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id : undefined;
  const peer = useUser(recipient);
  const relationship = useRelationship(recipient ?? "");
  const grants = useAccess(() => channel && !channelBarrier(channel, channel.guild_id ?? null) ? computePermissions(channel) : undefined);
  const gate = useDataRestrictions((s) => channelId && s.ageGates);
  const level = useExperimentBucket("2025-09-server-nsfw-level");
  const nsfw = useUserSetting(() => channelId && setting("textAndImages", "viewNsfwCommands"));
  return useMemo(() => channelId && grants != null ? launcherAccess(channelId, menu) : undefined,
    [channelId, menu, channel, user, member, guild, parent, peer, relationship, grants, preview, gate, level, nsfw]);
}

export function useInstalledIndexes(channelId?: string, menu = false) {
  const access = useCommandAccess(channelId, menu);
  const revision = useCommandRevision((v) => channelId ? v : 0);
  const context = access && contextIndex(access);
  const guildId = access?.channel.guild_id;
  const scope = useMemo(() => !channelId || context == null ? undefined : { channelId, guildId, context, revision, menu },
    [channelId, menu, guildId, context, revision]);
  const [result, setResult] = useState<{ scope: NonNullable<typeof scope>; indexes?: LauncherIndexes }>();
  useEffect(() => {
    if (!scope) {
      setResult(undefined);
      return;
    }
    let mounted = true;
    void launcherIndexes(scope.channelId, scope.menu).then((indexes) => { if (mounted) setResult({ scope, indexes }); },
      () => { if (mounted) setResult({ scope }); });
    return () => { mounted = false; };
  }, [scope]);
  const current = result?.scope === scope ? result : undefined;
  return { access, revision, indexes: current?.indexes, loading: !!scope && !current, error: !scope || !!current && !current.indexes };
}

function fromIndex(app: IndexApp): DirectoryApplication {
  return { id: app.id, name: app.name, icon: app.icon, description: app.description, flags: app.flags, flags_new: app.flags_new,
    bot: app.bot_id ? { id: app.bot_id } : app.bot ?? undefined,
    integration_types_config: app.integration_types_config, embedded_surfaces: app.embedded_surfaces,
    content_classification: app.content_classification ?? undefined };
}

function commandGuard({ channel: { id, guild_id, type }, userId, menu }: LauncherAccess, revision: number, command: ApplicationCommand, app: IndexApp, user: boolean) {
  return () => {
    if (revision !== useCommandRevision.getState()) return false;
    const current = launcherAccess(id, menu);
    return current?.userId === userId && current.channel.guild_id === guild_id && current.channel.type === type &&
      launcherCommandAllowed(command, app, current, !user, user);
  };
}

export const CommandType = { CHAT: 1, USER: 2, MESSAGE: 3, PRIMARY_ENTRY_POINT: 4 } as const;

function menuCommand(root: ApplicationCommand): SlashCommand {
  return { root, path: [], name: root.name, displayName: root.name_localized ?? root.name, description: root.description, options: [] };
}

export function installedGroups(indexes: LauncherIndexes, access: LauncherAccess, only?: { application_id: string; id?: string },
  type: number = CommandType.CHAT): Map<string, AppGroup> {
  const groups = new Map<string, AppGroup>();
  const apps = new Map<string, IndexApp>();
  for (const app of indexes.context?.applications ?? []) {
    if (only && app.id !== only.application_id) continue;
    apps.set(app.id, app);
    groups.set(app.id, { app: fromIndex(app), context: true, user: false, commands: [] });
  }
  for (const app of indexes.user.applications) {
    if (only && app.id !== only.application_id) continue;
    const group = groups.get(app.id);
    if (group) {
      group.user = true;
      const context = apps.get(app.id);
      const bot = app.bot_id ?? app.bot?.id;
      if (context && ((!group.app.bot && bot) || (!context.content_classification && app.content_classification))) {
        const merged = { ...context, bot_id: group.app.bot?.id ?? bot, content_classification: context.content_classification ?? app.content_classification };
        apps.set(app.id, merged);
        group.app = fromIndex(merged);
      }
    } else {
      apps.set(app.id, app);
      groups.set(app.id, { app: fromIndex(app), context: false, user: true, commands: [] });
    }
  }
  const seen = new Set<string>();
  for (const user of [true, false]) {
    const index = user ? indexes.user : indexes.context;
    if (!index) continue;
    for (const root of index.application_commands) {
      if ((only?.id && root.id !== only.id) || seen.has(root.id)) continue;
      const group = groups.get(root.application_id), app = apps.get(root.application_id);
      if (!app || !group || !(user ? group.user : group.context)) continue;
      if (root.type !== type && (type !== CommandType.CHAT || root.type !== CommandType.PRIMARY_ENTRY_POINT)) continue;
      if (!launcherCommandAllowed(root, app, access, !user, user)) continue;
      seen.add(root.id);
      if (root.type === CommandType.PRIMARY_ENTRY_POINT) { group.primary ??= root; continue; }
      const available = commandGuard(access, indexes.revision, root, app, user);
      for (const leaf of type === CommandType.CHAT ? commandLeaves([root]) : [menuCommand(root)]) {
        leaf.available = available;
        group.commands.push(leaf);
      }
    }
  }
  return groups;
}

export function profileCommands(indexes: LauncherIndexes, access: LauncherAccess, applicationId: string, botId: string, ids: readonly string[]) {
  const group = installedGroups(indexes, access, { application_id: applicationId }).get(applicationId);
  if (!group || (group.app.bot?.id ?? applicationId) !== botId) return [];
  const commands = new Map<string, SlashCommand>();
  for (const command of group.commands) {
    if (!command.root.nsfw && command.path.length === 0) commands.set(command.root.id, command);
  }
  const ranked: SlashCommand[] = [];
  for (const id of ids) {
    const command = commands.get(id);
    if (!command) continue;
    commands.delete(id);
    if (!group.user || indexes.user.application_commands.includes(command.root)) ranked.push(command);
  }
  return ranked;
}

export function resolveMention(indexes: LauncherIndexes, access: LauncherAccess, id: string, name: string) {
  if (access.channel.guild_id && !contextIndex(access)) return;
  const root = indexes.user.application_commands.find((cmd) => cmd.id === id) ?? indexes.context?.application_commands.find((cmd) => cmd.id === id);
  if (!root || root.type !== 1) return;
  const group = installedGroups(indexes, access, root).get(root.application_id);
  return group?.commands.find((command) => command.name === name);
}

export function onDemandCommands(index: CommandIndex, source: DirectoryApplication, access: LauncherAccess) {
  const indexed = index.applications.find((app) => app.id === source.id);
  if (!indexed) return [];
  const app = { ...indexed, content_classification: source.content_classification ?? indexed.content_classification };
  return commandLeaves(index.application_commands.filter((root) => root.application_id === source.id && root.type === 1 &&
    root.integration_types?.includes(1) && launcherCommandAllowed(root, app, access, false, false)));
}

export function installedSelection(group: AppGroup | undefined, requested: SlashCommand) {
  if (!group?.user || group.app.id !== requested.root.application_id) return;
  return group.commands.find((row) => row.root.id === requested.root.id && row.root.version === requested.root.version &&
    row.name === requested.name && row.root.integration_types?.includes(1));
}

export function launcherCommands(rows: SlashCommand[], order: string) {
  const canSort = rows.length > 1 && rows.some(({ root }) => root.global_popularity_rank != null);
  const commands = rows.toSorted((a, b) => {
    if (canSort && order === "popular") {
      const rank = (a.root.global_popularity_rank ?? Infinity) - (b.root.global_popularity_rank ?? Infinity);
      if (rank) return rank;
    }
    return a.displayName.localeCompare(b.displayName);
  });
  return { commands, canSort };
}
