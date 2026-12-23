import { ChannelType, type Channel, type Emoji, type Role } from "@/discord/types";
import { surrogateToName } from "@/markdown/emoji";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { validBoostImage } from "./serverBoostPerksPolicy";
import type { GuideDraft, GuideEmoji, GuideResource } from "./serverOnboardingGuide";

export const guideManagement = Permissions.MANAGE_GUILD | Permissions.MANAGE_ROLES;
export const maxGuideTasks = 5, maxGuideResources = 7;

export function allowsGuideTarget(channel: Channel, everyone: Role | undefined, target: "resource" | 0 | 1) {
  if (!everyone || channel.guild_id !== everyone.id) return false;
  const overwrite = channel.permission_overwrites?.find((row) => row.id === everyone.id);
  const permissions = (parsePermissions(everyone.permissions) & ~parsePermissions(overwrite?.deny)) | parsePermissions(overwrite?.allow);
  if (!hasPermission(permissions, Permissions.VIEW_CHANNEL)) return false;
  const send = hasPermission(permissions, Permissions.SEND_MESSAGES);
  if (target === "resource") return channel.type === ChannelType.GUILD_TEXT && !send;
  const forum = channel.type === ChannelType.GUILD_FORUM || channel.type === ChannelType.GUILD_MEDIA;
  if (!forum && channel.type !== ChannelType.GUILD_TEXT && channel.type !== ChannelType.GUILD_ANNOUNCEMENT) return false;
  return target === 0 || target === 1 && (send || forum && hasPermission(permissions, Permissions.SEND_MESSAGES_IN_THREADS));
}

export function validGuideEmoji(emoji: GuideEmoji | null | undefined, emojis: Emoji[]) {
  if (emoji == null) return true;
  if (typeof emoji !== "object" || Array.isArray(emoji) || emoji.animated != null && typeof emoji.animated !== "boolean") return false;
  if (emoji.id == null) return emoji.name == null || typeof emoji.name === "string" && !!surrogateToName(emoji.name);
  return snowflake(emoji.id) && emojis.some((item) => item.id === emoji.id && item.available !== false && item.name === emoji.name);
}

export function guideImage(value: unknown): value is string | null {
  return value === null || typeof value === "string" && /^data:image\/(?:png|jpeg);base64,/.test(value) && validBoostImage(value);
}

export function guideHash(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]{1,128}$/.test(value);
}

export function hasGuideContent({ welcome_message, new_member_actions, resource_channels }: GuideDraft) {
  return !!(welcome_message.message || welcome_message.author_ids.length || new_member_actions.length || resource_channels.length);
}

export function validGuide(draft: GuideDraft, emojis: Emoji[], author: (id: string) => boolean,
  target: (id: string, type: "resource" | 0 | 1) => boolean) {
  const { guild_id, enabled, welcome_message: sign, new_member_actions: tasks, resource_channels: resources } = draft;
  if (!snowflake(guild_id) || typeof enabled !== "boolean" || !Array.isArray(sign?.author_ids) || typeof sign.message !== "string" ||
    !Array.isArray(tasks) || tasks.length > maxGuideTasks || !Array.isArray(resources) || resources.length > maxGuideResources) return false;
  if (hasGuideContent(draft) && (sign.message.length < 7 || sign.message.length > 300 || sign.author_ids.length !== 1 ||
    !snowflake(sign.author_ids[0]) || !author(sign.author_ids[0]))) return false;
  function validRow(row: GuideResource, index: number, rows: GuideResource[]) {
    return snowflake(row?.channel_id) && rows.findIndex((other) => other.channel_id === row.channel_id) === index &&
      typeof row.title === "string" && typeof row.description === "string" && (row.icon == null || guideHash(row.icon)) &&
      validGuideEmoji(row.emoji, emojis);
  }
  return tasks.every((row, i) => validRow(row, i, tasks) && row.title.length >= 7 && row.title.length <= 60 &&
    (row.action_type === 0 || row.action_type === 1) && target(row.channel_id, row.action_type)) &&
    resources.every((row, i) => validRow(row, i, resources) && row.title.length >= 1 && row.title.length <= 30 &&
      row.description.length <= 200 && target(row.channel_id, "resource"));
}
