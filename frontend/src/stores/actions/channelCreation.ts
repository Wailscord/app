import { ChannelType, type Channel, type Guild, type PermissionOverwrite } from "@/discord/types";
import { t } from "@/i18n";
import { murmurhash3 } from "@/utils/murmurhash";
import { hasPermission, parsePermissions, Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { canEditChannel } from "../channelAccess";
import { getGuildExperimentBucket } from "../experiments";
import { GAME_INVITES } from "../forum";
import { getEveryoneRole, getGuild, getRole, isJoinedGuild, isUnavailable } from "../guild";
import { useLurkingStore } from "../lurking";
import { getMember } from "../member";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId, useUserStore } from "../user";
import { appChannelExperiment, canConfigureAppChannel } from "./appChannels";
import { MANAGE_CHANNEL, privateAccess, type NewChannelType } from "./channelSettings";
import { sameOverwrite, type OverwriteTarget } from "./overwritePolicy";

const gameInvites = murmurhash3("2026-06-game-invites-channel");
const webAdmin = murmurhash3("2026-10-pinot-admin");
const discoverable = murmurhash3("2026-10-pinot-channel-discoverable");
const excludeSummaries = 1 << 24;
const excludeMessages = 1 << 25;
const excludeBoth = excludeSummaries | excludeMessages;

export function supportsCreation(guild: Guild, type: ChannelType, lfg = false): type is NewChannelType {
  const features = guild.features;
  if (lfg) return type === ChannelType.GUILD_FORUM && getGuildExperimentBucket(guild.id, gameInvites) === 1;
  switch (type) {
    case ChannelType.GUILD_TEXT:
    case ChannelType.GUILD_VOICE:
    case ChannelType.GUILD_CATEGORY:
    case ChannelType.GUILD_FORUM: return true;
    case ChannelType.GUILD_ANNOUNCEMENT: return features.includes("NEWS");
    case ChannelType.GUILD_STORE: return features.includes("COMMERCE");
    case ChannelType.GUILD_STAGE_VOICE: return features.includes("COMMUNITY") && can(Permissions.MANAGE_CHANNELS | Permissions.MANAGE_ROLES, guild);
    case ChannelType.GUILD_MEDIA: return features.includes("INTERNAL_EMPLOYEE_ONLY") || features.includes("COMMUNITY") &&
      (features.includes("CREATOR_MONETIZABLE") || features.includes("CREATOR_MONETIZABLE_PROVISIONAL"));
    case ChannelType.GUILD_APP: return getGuildExperimentBucket(guild.id, appChannelExperiment) === 1;
    default: return false;
  }
}

export function canCreateAt(guildId: string, parentId?: string | null): boolean {
  const guild = getGuild(guildId), parent = getChannel(parentId);
  return !!guild && snowflake(guildId) && isJoinedGuild(guildId) && !guild.geo_restricted && !isUnavailable(guildId) && !getRolePreview(guildId) &&
    (parentId == null || snowflake(parentId) && parent?.guild_id === guildId && parent.type === ChannelType.GUILD_CATEGORY) &&
    can(MANAGE_CHANNEL, parent ?? guild);
}

export function canCloneChannel(channel: Channel): boolean {
  const source = getChannel(channel.id), guild = getGuild(channel.guild_id);
  if (!source || !guild || source.guild_id !== guild.id || source.type !== channel.type || !canEditChannel(source) ||
    !supportsCreation(guild, source.type) || !canCreateAt(guild.id, source.parent_id)) return false;
  if (source.type === ChannelType.GUILD_APP && (!snowflake(source.application_id) ||
    !canConfigureAppChannel({ guildId: guild.id, channelId: source.parent_id ?? null, editing: false }))) return false;
  return !source.permission_overwrites?.length || can(Permissions.MANAGE_ROLES, getChannel(source.parent_id) ?? guild);
}

export function navigateAfterCreation(type: NewChannelType) {
  return type === ChannelType.GUILD_TEXT || type === ChannelType.GUILD_ANNOUNCEMENT || type === ChannelType.GUILD_FORUM ||
    type === ChannelType.GUILD_MEDIA || type === ChannelType.GUILD_APP;
}

export function channelWebContent(guild: Guild, parent: Channel | undefined, type: NewChannelType, isPrivate: boolean) {
  if (!navigateAfterCreation(type) || type === ChannelType.GUILD_APP || getGuildExperimentBucket(guild.id, webAdmin) !== 1 ||
    getGuildExperimentBucket(guild.id, discoverable) !== 1) return;
  const server = (guild.features.includes("SWP_CHANNEL_SUMMARIES_DISABLED") ? excludeSummaries : 0) |
    (guild.features.includes("SWP_CHANNEL_MESSAGES_DISABLED") ? excludeMessages : 0);
  if (server === excludeBoth) return;
  const everyone = getEveryoneRole(guild.id);
  const rule = type !== ChannelType.GUILD_ANNOUNCEMENT && parent?.permission_overwrites?.find(entry => entry.id === guild.id);
  let mask = parsePermissions(everyone?.permissions);
  if (rule) mask = mask & ~parsePermissions(rule.deny) | parsePermissions(rule.allow);
  const hidden = isPrivate || !hasPermission(mask, Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY);
  const options = server ? [0, excludeBoth] : [0, excludeMessages, excludeSummaries, excludeBoth];
  return { hidden, writable: !hidden && can(Permissions.MANAGE_GUILD, guild), options, server };
}

export const channelWebLabels: Record<number, "QsbbMS" | "q21fUr" | "OIgYlQ" | "PoWNfe"> = {
  0: "QsbbMS", [excludeMessages]: "q21fUr", [excludeSummaries]: "OIgYlQ", [excludeBoth]: "PoWNfe",
};

export function canAddChannelTarget(guild: Guild, target: OverwriteTarget, stage: boolean) {
  if (target.id === guild.id || target.id === getCurrentUserId()) return false;
  if (target.type === 1) return target.id !== guild.owner_id && !!getMember(guild.id, target.id);
  const role = getRole(guild.id, target.id);
  if (!role) return false;
  const grants = parsePermissions(role.permissions);
  return !hasPermission(grants, Permissions.ADMINISTRATOR) && !(stage && hasPermission(grants, STAGE_MODERATOR));
}

export function canCreatePrivate(guild: Guild, parent: Channel | undefined, type: NewChannelType) {
  const access = privateAccess(type);
  return type !== ChannelType.GUILD_STAGE_VOICE && type !== ChannelType.GUILD_ANNOUNCEMENT &&
    can(Permissions.MANAGE_ROLES | access, parent ?? guild) && (!parent || can(access, guild));
}

export interface StoreChannelSelection {
  applicationId: string;
  skuId: string;
  branchId: string | null;
  assertCurrent(guildId: string, parentId: string | null): void;
}

export interface ChannelCreationOptions {
  clone?: Channel;
  targets?: readonly OverwriteTarget[];
  contentFlags?: number;
  gameId?: string;
  store?: StoreChannelSelection;
  mounted?: () => boolean;
}

export function channelCreationLifetime(mounted?: () => boolean) {
  const { currentUserId, authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  return () => {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    return !!currentUserId && currentUserId === user.currentUserId && authSession === user.authSession && gateway.connected &&
      gateway.generation === generation && gateway.sessionId === sessionId && (!mounted || mounted());
  };
}

function sameClone(original: Channel, current: Channel) {
  const expected = original.permission_overwrites ?? [], rules = current.permission_overwrites ?? [];
  return (original.parent_id ?? null) === (current.parent_id ?? null) && original.bitrate === current.bitrate && original.user_limit === current.user_limit &&
    original.application_id === current.application_id && ((original.flags ?? 0) & excludeBoth) === ((current.flags ?? 0) & excludeBoth) &&
    expected.length === rules.length && expected.every((rule, index) => sameOverwrite(rule, rules[index]));
}

export function prepareChannelCreation(guildId: string, name: string, type: NewChannelType, parentId: string | null,
  isPrivate: boolean, options: ChannelCreationOptions) {
  const { clone, targets = [], gameId, contentFlags = 0, store } = options;
  const stage = type === ChannelType.GUILD_STAGE_VOICE;
  const active = channelCreationLifetime(options.mounted);
  const userId = getCurrentUserId();
  const guild = getGuild(guildId);
  if (!guild || !userId || !active()) throw new Error(t("RW4lJz"));
  if (!name.trim() || name.length > 100) throw new Error(t("ONSqYd", { min: 1, max: 100 }));
  const category = getChannel(parentId);
  if ((parentId != null && (type === ChannelType.GUILD_CATEGORY || category?.type !== ChannelType.GUILD_CATEGORY ||
    category.guild_id !== guildId)) || (type === ChannelType.GUILD_STORE) !== !!store || (gameId != null && !snowflake(gameId)) ||
    (targets.length && !stage && !isPrivate) || (clone && (isPrivate || targets.length || gameId != null || contentFlags !== 0 ||
      clone.guild_id !== guildId || clone.type !== type || (clone.parent_id ?? null) !== parentId))) throw new Error(t("QwTRlN"));

  function needsSelf(current: Guild) {
    if (!isPrivate || current.owner_id === userId || can(Permissions.ADMINISTRATOR, current)) return false;
    const member = getMember(guildId, userId);
    return !targets.some(target => target.type === 0 && member?.roles.includes(target.id));
  }
  const addSelf = needsSelf(guild);
  function assertWritable() {
    const current = getGuild(guildId), parent = getChannel(parentId);
    if (!active() || !current || !canCreateAt(guildId, parentId)) throw new Error(t("RW4lJz"));
    if (!supportsCreation(current, type, gameId != null)) throw new Error(t("QwTRlN"));
    if (clone) {
      const source = getChannel(clone.id);
      if (!source || !canCloneChannel(clone) || !sameClone(clone, source)) throw new Error(t("RW4lJz"));
    }
    if (isPrivate && (!canCreatePrivate(current, parent, type) || addSelf !== needsSelf(current))) throw new Error(t("RW4lJz"));
    if (stage && targets.length && !can(STAGE_MODERATOR | Permissions.MANAGE_ROLES, parent ?? current)) throw new Error(t("RW4lJz"));
    if (targets.some(target => !canAddChannelTarget(current, target, stage))) throw new Error(t("RW4lJz"));
    if (contentFlags !== 0) {
      const web = channelWebContent(current, parent, type, isPrivate);
      if (!web?.writable || !web.options.includes(contentFlags)) throw new Error(t("RW4lJz"));
    }
    store?.assertCurrent(guildId, parentId);
  }
  assertWritable();
  const source = getChannel(clone?.id);
  const rules: PermissionOverwrite[] = [];
  if (source) {
    for (const { id, type, allow, deny } of source.permission_overwrites ?? []) rules.push({ id, type, allow, deny });
  } else if (type === ChannelType.GUILD_ANNOUNCEMENT) {
    rules.push({ id: guildId, type: 0, allow: "0", deny: String(Permissions.SEND_MESSAGES) });
  } else if (isPrivate || stage) {
    const access = String(stage ? STAGE_MODERATOR : privateAccess(type));
    if (isPrivate) rules.push({ id: guildId, type: 0, allow: "0", deny: access });
    const seen = new Set<string>();
    for (const target of targets) {
      if (seen.has(target.id)) throw new Error(t("RW4lJz"));
      seen.add(target.id);
      rules.push({ id: target.id, type: target.type, allow: access, deny: "0" });
    }
    if (addSelf) rules.push({ id: userId, type: 1, allow: access, deny: "0" });
  }
  const flags = ((source?.flags ?? 0) & excludeBoth) | contentFlags | (gameId ? GAME_INVITES : 0);
  const body: Partial<Channel> = {
    type, name, permission_overwrites: rules,
    ...(source?.bitrate != null && source.bitrate !== 64_000 && { bitrate: source.bitrate }),
    ...(source?.user_limit && source.user_limit > 0 && { user_limit: source.user_limit }),
    ...(parentId && { parent_id: parentId }), ...(flags && { flags }),
    ...(store && { sku_id: store.skuId, branch_id: store.branchId }),
  };
  return { body, assertWritable, active };
}
