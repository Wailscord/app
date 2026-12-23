import { ChannelType, type Channel, type PermissionOverwrite } from "@/discord/types";
import { t } from "@/i18n";
import { murmurhash3 } from "@/utils/murmurhash";
import { hasPermission, parsePermissions, Permissions as P, STAGE_MODERATOR, type PermissionName } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getApplication } from "../applications";
import { getChannel, isThread, isThreadParent } from "../channel";
import { canViewGuildContent } from "../channelAccess";
import { emit } from "../dispatcher";
import { getGuildExperimentBucket, getUserExperimentBucket } from "../experiments";
import { getGuild, getRole, getRoles, isJoinedGuild } from "../guild";
import { getMember } from "../member";
import { getOfficialGuild } from "../officialMessages";
import { can, computeFromInputs, computePermissions } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUser } from "../user";
import { guideChannelBlock } from "./channelProtection";
import { requestInSession } from "./messages";
import { accessGrant, APP_REQUIRED, canEditTarget, canRemoveOverwrite, categoryOverwrites, channelPermissionGroups, emptyOverwrite,
  explicitManagement, grantOverwrite, MANAGE_PERMISSIONS, overwriteDifference, replaceOverwrite, sameOverwrite, sameOverwrites,
  supportsPermissionEditor, syncedWithCategory, withoutStageModerator, type OverwriteTarget } from "./overwritePolicy";
import type { PrivatePanelSession } from "./privatePanelSession";
import { channelAccessMask } from "./serverOnboardingPromptsChannels";

export type OverwriteChoice = "allow" | "deny" | "neutral";
export type OverwriteDraft = Partial<Record<PermissionName, OverwriteChoice>>;
export type PermissionChannel = Channel & { guild_id: string };
export interface OverwriteReview {
  session: PrivatePanelSession;
  sourceId: string;
  channel: PermissionChannel;
}

const voiceInThreads = murmurhash3("2022-07_voice_in_threads");
const soundmoji = murmurhash3("2026-03-soundmoji-rendering");

export function overwritePermissions(channel: PermissionChannel) {
  const guildId = channel.guild_id;
  return channelPermissionGroups(channel, getGuild(guildId), {
    officialMessages: !!getOfficialGuild(guildId),
    voiceInThreads: getGuildExperimentBucket(guildId, voiceInThreads) === 1,
    soundmoji: getUserExperimentBucket(soundmoji) === 1,
  });
}

export function overwriteChannel(channelId: string): PermissionChannel | undefined {
  const source = getChannel(channelId);
  if (!source?.guild_id || !isJoinedGuild(source.guild_id) || !canViewGuildContent(source.guild_id) ||
    getRolePreview(source.guild_id) || !can(P.VIEW_CHANNEL, source)) return;
  const channel = isThread(source) ? getChannel(source.parent_id) : source;
  if (channel?.guild_id !== source.guild_id || !supportsPermissionEditor(channel) || !can(MANAGE_PERMISSIONS, channel) ||
    (channel !== source && !isThreadParent(channel))) return;
  return channel;
}

export function editableTarget(guildId: string, target: OverwriteTarget): boolean {
  const guild = getGuild(guildId);
  const me = getCurrentUser();
  return guild != null && me != null && canEditTarget(guild, getRoles(guildId), me.id, getMember(guildId, me.id), target, getMember(guildId, target.id));
}

export function overwriteChoice(entry: PermissionOverwrite | undefined, flag: bigint): OverwriteChoice {
  if (hasPermission(parsePermissions(entry?.allow), flag)) return "allow";
  if (hasPermission(parsePermissions(entry?.deny), flag)) return "deny";
  return "neutral";
}

export function appBot(channel: Channel) {
  if (channel.type === ChannelType.GUILD_APP && channel.application_id) return getApplication(channel.application_id)?.bot?.id ?? channel.application_id;
}

export function editablePermissions(channel: PermissionChannel) {
  const grants = computePermissions(channel), me = getCurrentUser();
  if (hasPermission(grants, P.ADMINISTRATOR) || me && explicitManagement(channel.guild_id, channel.permission_overwrites ?? [],
    getMember(channel.guild_id, me.id), me.id)) return grants;
  return grants & ~P.MANAGE_ROLES;
}

function guard(ok: unknown): asserts ok {
  if (!ok) throw new Error(t("RW4lJz"));
}

function reviewedChannel(sourceId: string, reviewed: PermissionChannel) {
  const channel = overwriteChannel(sourceId);
  guard(channel && channel.id === reviewed.id && channel.guild_id === reviewed.guild_id && channel.type === reviewed.type &&
    channel.parent_id === reviewed.parent_id && channel.application_id === reviewed.application_id && snowflake(channel.id));
  return channel;
}

export function projectOverwrite(entry: PermissionOverwrite, draft: OverwriteDraft): PermissionOverwrite {
  let allow = BigInt(entry.allow), deny = BigInt(entry.deny);
  for (const name of Object.keys(draft) as PermissionName[]) {
    guard(Object.hasOwn(P, name));
    const flag = P[name];
    allow = draft[name] === "allow" ? allow | flag : allow & ~flag;
    deny = draft[name] === "deny" ? deny | flag : deny & ~flag;
  }
  return { ...entry, allow: String(allow), deny: String(deny) };
}

function permissionsAfter(channel: PermissionChannel, overwrites: PermissionOverwrite[]) {
  const guild = getGuild(channel.guild_id), me = getCurrentUser();
  guard(guild && me);
  return computeFromInputs({ guild, member: getMember(guild.id, me.id), userId: me.id, currentUserId: me.id,
    currentUserMfa: !!me.mfa_enabled, currentUserIsGuest: false, roles: getRoles(guild.id), overwrites });
}

export function losesPermission(channel: PermissionChannel, next: PermissionOverwrite, mask: bigint) {
  const me = getCurrentUser();
  if (!me || (next.id !== channel.guild_id && !getMember(channel.guild_id, me.id)?.roles.includes(next.id))) return false;
  return !hasPermission(permissionsAfter(channel, replaceOverwrite(channel.permission_overwrites ?? [], next.id, next)), mask);
}

export class GuideChannelError extends Error {}

export async function checkPrivateChannel(review: OverwriteReview) {
  review.session.assertCurrent();
  const channel = reviewedChannel(review.sourceId, review.channel);
  const blocked = await guideChannelBlock(channel.guild_id, channel.id);
  review.session.assertCurrent();
  reviewedChannel(review.sourceId, channel);
  if (blocked) throw new GuideChannelError(t("ZzdgUm"));
}

interface Change {
  sourceId: string;
  channel: PermissionChannel;
  session?: PrivatePanelSession;
  before?: PermissionOverwrite;
  next: PermissionOverwrite | null;
  kind?: "moderator" | "access" | "retain";
}

function checkChange({ sourceId, channel: reviewed, before, next, kind, session }: Change, retaining = 0n) {
  session?.assertCurrent();
  const channel = reviewedChannel(sourceId, reviewed);
  const target = next ?? before;
  guard(target && snowflake(target.id) && (!before || before.type === target.type));
  const entries = channel.permission_overwrites ?? [];
  guard(sameOverwrite(before, entries.find((entry) => entry.id === target.id)));
  const grants = computePermissions(channel);
  if (kind === "retain") {
    const mask = channelAccessMask(channel);
    guard(sameOverwrite(entries.find((entry) => entry.id === channel.guild_id), reviewed.permission_overwrites?.find((entry) => entry.id === channel.guild_id)));
    guard(target.type === 1 && session?.account === target.id && hasPermission(grants, mask) && next &&
      sameOverwrite(grantOverwrite(before ?? emptyOverwrite(target.id, 1), mask), next));
  } else guard(editableTarget(channel.guild_id, target));
  if (kind === "moderator") guard(channel.type === ChannelType.GUILD_STAGE_VOICE && hasPermission(grants, STAGE_MODERATOR));
  if (kind === "access" || kind === "moderator") {
    const role = target.type === 0 && getRole(channel.guild_id, target.id);
    guard(target.id !== channel.guild_id && !(role && (hasPermission(BigInt(role.permissions), P.ADMINISTRATOR) ||
      kind === "moderator" && hasPermission(BigInt(role.permissions), STAGE_MODERATOR))));
  }
  const changed = overwriteDifference(before, next ?? undefined);
  if (target.id === appBot(channel)) guard(next && !(changed & APP_REQUIRED));
  if (next) {
    guard(hasPermission(grants & overwritePermissions(channel).available, changed));
    if (losesPermission(channel, next, (changed | MANAGE_PERMISSIONS) & ~retaining)) throw new Error(t("NkZp7j"));
    guard(hasPermission(editablePermissions(channel), changed));
  } else {
    guard(before && canRemoveOverwrite(grants, before));
    if (!hasPermission(permissionsAfter(channel, replaceOverwrite(entries, target.id, null)), MANAGE_PERMISSIONS)) throw new Error(t("NkZp7j"));
  }
  return target;
}

async function writeChange(change: Change) {
  const { channel, session, before, next } = change;
  const target = checkChange(change);
  if (next && sameOverwrite(before, next)) return;
  const method = next ? "PUT" : "DELETE";
  const path = `/channels/${channel.id}/permissions/${target.id}`;
  const body = next ? { type: next.type, allow: next.allow, deny: next.deny } : undefined;
  if (session) {
    await session.request(method, path, body, undefined, () => checkChange(change));
    session.assertCurrent();
  } else {
    await requestInSession(method, path, body, undefined, undefined, undefined, () => checkChange(change));
  }
  const latest = getChannel(channel.id);
  if (latest?.guild_id !== channel.guild_id || latest.type !== channel.type || latest.application_id !== channel.application_id ||
    latest.parent_id !== channel.parent_id || !canViewGuildContent(channel.guild_id)) return;
  const updated = latest.permission_overwrites ?? [];
  if (sameOverwrite(before, updated.find((entry) => entry.id === target.id))) {
    emit("CHANNEL_UPDATE", { id: latest.id, permission_overwrites: replaceOverwrite(updated, target.id, next) });
  }
}

export async function saveOverwrite(channelId: string, target: OverwriteTarget, draft: OverwriteDraft | null, review?: OverwriteReview): Promise<void> {
  const channel = review?.channel ?? overwriteChannel(channelId);
  guard(channel && (!review || channelId === review.sourceId));
  const before = channel.permission_overwrites?.find((entry) => entry.id === target.id);
  guard(!before || before.type === target.type);
  const next = draft === null ? null : projectOverwrite(before ?? emptyOverwrite(target.id, target.type), draft);
  const change = { sourceId: channelId, channel, session: review?.session, before, next };
  if (next && !before && next.allow === "0" && next.deny === "0") {
    checkChange(change);
    return;
  }
  if (review && next && target.id === channel.guild_id && hasPermission(BigInt(next.deny), channelAccessMask(channel)) &&
    !hasPermission(parsePermissions(before?.deny), channelAccessMask(channel))) {
    checkChange(change, channelAccessMask(channel));
    await retainPrivateAccess(review);
  }
  await writeChange(change);
}

async function retainPrivateAccess(review: OverwriteReview) {
  await checkPrivateChannel(review);
  const channel = reviewedChannel(review.sourceId, review.channel);
  const id = review.session.account;
  const mask = channelAccessMask(channel);
  const current = channel.permission_overwrites?.find((entry) => entry.id === id);
  if (can(P.ADMINISTRATOR, channel) || hasPermission(parsePermissions(current?.allow), mask)) return;
  const before = review.channel.permission_overwrites?.find((entry) => entry.id === id);
  await writeChange({ ...review, before, next: grantOverwrite(before ?? emptyOverwrite(id, 1), mask), kind: "retain" });
}

export type AccessMode = "access" | "moderator" | "advanced";

export async function addPermissionTarget(review: OverwriteReview, target: OverwriteTarget, mode: AccessMode) {
  const { channel } = review;
  const before = channel.permission_overwrites?.find((entry) => entry.id === target.id);
  guard(!before || (mode !== "advanced" && target.type === before.type));
  const base = before ?? emptyOverwrite(target.id, target.type);
  const next = mode === "advanced" ? base : grantOverwrite(base, accessGrant(channel, mode === "moderator"));
  guard(target.id !== channel.guild_id && target.id !== appBot(channel));
  await writeChange({ ...review, before, next, kind: mode === "advanced" ? undefined : mode });
}

export async function removePermissionTarget(review: OverwriteReview, before: PermissionOverwrite, mode: AccessMode) {
  guard(before.id !== review.channel.guild_id && before.id !== appBot(review.channel));
  const next = mode === "moderator" ? withoutStageModerator(before) : null;
  await writeChange({ ...review, before, next, kind: mode === "advanced" ? undefined : mode });
}

export function permissionCategory(channel: PermissionChannel) {
  const parent = getChannel(channel.parent_id);
  if (parent?.type === ChannelType.GUILD_CATEGORY && parent.guild_id === channel.guild_id && can(MANAGE_PERMISSIONS, parent)) return parent;
}

export async function syncCategoryPermissions(review: OverwriteReview, category: Channel) {
  const { channel, session, sourceId } = review;
  const bot = appBot(channel);
  const entries = categoryOverwrites(category, bot);
  const original = channel.permission_overwrites ?? [];
  const check = () => {
    session.assertCurrent();
    const current = reviewedChannel(sourceId, channel);
    const parent = permissionCategory(current);
    guard(parent && parent.id === category.id && category.guild_id === current.guild_id && appBot(current) === bot &&
      sameOverwrites(current.permission_overwrites ?? [], original) && sameOverwrites(categoryOverwrites(parent, bot), entries));
    const remaining = new Map(original.map((entry) => [entry.id, entry]));
    const permissions = computePermissions(current);
    const available = overwritePermissions(current).available | overwritePermissions({ ...parent, guild_id: current.guild_id }).available;
    for (const entry of entries) {
      const previous = remaining.get(entry.id);
      remaining.delete(entry.id);
      if (sameOverwrite(previous, entry)) continue;
      guard((!previous || previous.type === entry.type) && editableTarget(current.guild_id, entry) &&
        hasPermission(permissions & available, overwriteDifference(previous, entry)));
    }
    for (const removed of remaining.values()) guard(editableTarget(current.guild_id, removed) && canRemoveOverwrite(permissions, removed));
    if (!hasPermission(permissionsAfter(current, entries), MANAGE_PERMISSIONS)) throw new Error(t("NkZp7j"));
  };
  check();
  if (syncedWithCategory(channel, category, bot)) return;
  const newlyDenied = parsePermissions(entries.find((entry) => entry.id === channel.guild_id)?.deny) &
    ~parsePermissions(original.find((entry) => entry.id === channel.guild_id)?.deny);
  if (newlyDenied & P.VIEW_CHANNEL) await checkPrivateChannel(review);
  const saved = await session.request<Channel>("PATCH", `/channels/${channel.id}`, { permission_overwrites: entries }, undefined, check);
  session.assertCurrent();
  guard(saved?.id === channel.id && saved.guild_id === channel.guild_id && saved.type === channel.type && syncedWithCategory(saved, category, bot));
  const latest = getChannel(channel.id);
  if (latest?.guild_id === channel.guild_id && latest.parent_id === category.id && latest.type === channel.type &&
    latest.application_id === channel.application_id && appBot(latest) === bot && sameOverwrites(original, latest.permission_overwrites ?? [])) {
    emit("CHANNEL_UPDATE", { id: channel.id, permission_overwrites: saved.permission_overwrites ?? [] });
  }
}
