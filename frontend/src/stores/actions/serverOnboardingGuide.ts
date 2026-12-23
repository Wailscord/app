import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { hasPermission } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { channelBarrier } from "../channelAccess";
import { emit } from "../dispatcher";
import { getEmojis, getEveryoneRole, getGuild } from "../guild";
import { canUseMemberPages } from "../guildPages";
import { isMember } from "../member";
import { can, computePermissions } from "../permission";
import { getCurrentUserId, getUser } from "../user";
import { DiscordAPIError } from "./messages";
import type { PrivatePanelSession } from "./privatePanelSession";
import { allowsGuideTarget, guideHash, guideImage, guideManagement, hasGuideContent, validGuide } from "./serverOnboardingGuidePolicy";

export interface GuideEmoji {
  id?: string | null;
  name: string;
  animated?: boolean;
}

export interface GuideResource {
  channel_id: string;
  title: string;
  description: string;
  emoji?: GuideEmoji | null;
  icon?: string | null;
  pendingIcon?: string | null;
}

export interface GuideTask extends GuideResource {
  action_type: 0 | 1;
}

export interface GuideDraft {
  guild_id: string;
  enabled: boolean;
  welcome_message: { author_ids: string[]; message: string };
  new_member_actions: GuideTask[];
  resource_channels: GuideResource[];
  pendingHeader?: string | null;
}

export function guideAuthor(guild: Guild, id: string) {
  return isMember(guild.id, id) && !!getUser(id) && (guild.owner_id === id || hasPermission(computePermissions(guild, id), guideManagement));
}

export function guideTarget(guildId: string, id: string, kind: "resource" | 0 | 1) {
  const channel = getChannel(id);
  return channel?.guild_id === guildId && channelBarrier(channel, guildId) !== "denied" &&
    allowsGuideTarget(channel, getEveryoneRole(guildId), kind) ? channel : undefined;
}

export function guideStarted(draft: GuideDraft) {
  return hasGuideContent(draft);
}

export function guideReady(draft: GuideDraft): boolean {
  const guild = getGuild(draft.guild_id);
  return !!guild && (draft.pendingHeader === undefined || guild.features.includes("BANNER")) &&
    validGuide(draft, getEmojis(guild.id), (id) => guideAuthor(guild, id), (id, kind) => !!guideTarget(guild.id, id, kind));
}

export function setGuideEnabled(draft: GuideDraft, enabled: boolean): GuideDraft {
  if (draft.enabled === enabled || enabled && (!guideStarted(draft) || !guideReady(draft))) return draft;
  return { ...draft, enabled };
}

export class GuideSaveError extends Error {}

function guard(ok: unknown): asserts ok {
  if (!ok) throw new Error(t("JuhUTS"));
}

function parseRow(row: GuideResource): GuideResource {
  guard(snowflake(row?.channel_id) && typeof row.title === "string" && (row.description == null || typeof row.description === "string"));
  guard(row.icon == null || guideHash(row.icon));
  const emoji = row.emoji?.name || row.emoji?.id ? row.emoji : null;
  guard(!emoji || typeof emoji.name === "string" && (emoji.id == null || snowflake(emoji.id)));
  return { channel_id: row.channel_id, title: row.title, description: row.description ?? "", icon: row.icon ?? null, emoji };
}

function parseGuide(id: string, guide: GuideDraft): GuideDraft {
  guard(guide?.guild_id === id && typeof guide.enabled === "boolean");
  const { author_ids, message } = guide.welcome_message ?? { author_ids: [], message: "" };
  const tasks = guide.new_member_actions ?? [], resources = guide.resource_channels ?? [];
  guard(Array.isArray(author_ids) && author_ids.every(snowflake) && typeof message === "string" && Array.isArray(tasks) && Array.isArray(resources));
  guard(tasks.every((row) => row?.action_type === 0 || row?.action_type === 1));
  for (const list of [tasks, resources]) guard(new Set(list.map((row) => row?.channel_id)).size === list.length);
  return {
    guild_id: id, enabled: guide.enabled, welcome_message: { author_ids, message },
    new_member_actions: tasks.map((row) => ({ ...parseRow(row), action_type: row.action_type })),
    resource_channels: resources.map(parseRow),
  };
}

const guidePath = (id: string) => `/guilds/${id}/new-member-welcome`;

export async function loadGuideDraft(guild: Guild, session: PrivatePanelSession): Promise<GuideDraft> {
  guard(snowflake(guild.id));
  let guide: GuideDraft | null = null;
  try {
    guide = await session.request<GuideDraft | null>("GET", guidePath(guild.id));
  } catch (error) {
    if (!(error instanceof DiscordAPIError && error.status === 404)) throw error;
  }
  session.assertCurrent();
  return guide == null ? { guild_id: guild.id, enabled: false, welcome_message: { author_ids: [], message: "" },
    new_member_actions: [], resource_channels: [] } : parseGuide(guild.id, guide);
}

function wireRow({ channel_id, title, description, emoji, icon }: GuideResource) {
  return { channel_id, title, description, emoji: emoji ? { id: emoji.id ?? undefined, name: emoji.name, animated: emoji.animated } : {},
    icon: icon ?? undefined };
}

export async function saveGuideDraft(guild: Guild, draft: GuideDraft, session: PrivatePanelSession): Promise<GuideDraft> {
  const { guild_id: id, enabled, welcome_message, new_member_actions: tasks, resource_channels: resources, pendingHeader } = draft;
  const check = () => {
    session.assertCurrent();
    const current = getGuild(id);
    guard(current && id === guild.id && current.features.includes("COMMUNITY") && session.account === getCurrentUserId() &&
      isMember(id, session.account) && canUseMemberPages(id) && can(guideManagement, current) && guideReady(draft));
    if (pendingHeader !== undefined) guard(current.home_header === guild.home_header);
  };
  check();
  for (const list of [tasks, resources]) for (const row of list) {
    if (row.pendingIcon !== undefined) guard(guideImage(row.pendingIcon) && (!row.emoji || row.pendingIcon === null));
  }
  if (pendingHeader !== undefined) guard(guideImage(pendingHeader));
  const body = {
    guild_id: id, enabled, welcome_message: { author_ids: welcome_message.author_ids, message: welcome_message.message },
    new_member_actions: tasks.map((row) => ({ ...wireRow(row), action_type: row.action_type })),
    resource_channels: resources.map(wireRow),
  };
  const saved = parseGuide(id, await session.request<GuideDraft>("PUT", guidePath(id), body, undefined, check).catch((error: unknown) => {
    throw error instanceof DiscordAPIError ? new GuideSaveError(error.message, { cause: error }) : error;
  }));
  guard(saved.enabled === enabled && saved.new_member_actions.length === tasks.length && saved.resource_channels.length === resources.length &&
    tasks.every((row, i) => row.channel_id === saved.new_member_actions[i].channel_id) &&
    resources.every((row, i) => row.channel_id === saved.resource_channels[i].channel_id));
  for (const list of [tasks, resources]) for (const row of list) {
    if (row.pendingIcon === undefined) continue;
    check();
    const task = list === tasks, channelId = row.channel_id;
    const target = (task ? saved.new_member_actions : saved.resource_channels).find((entry) => entry.channel_id === channelId);
    guard(target);
    const path = `/guilds/${id}/${task ? "new-member-actions" : "resource-channels"}/${channelId}`;
    const data = task && row.emoji ? { emoji: wireRow(row).emoji } : { icon: row.pendingIcon };
    const result = await session.request<GuideResource>(task ? "PATCH" : "PUT", path, data, undefined, check);
    guard(result?.channel_id === channelId && (row.pendingIcon === null ? result.icon == null : guideHash(result.icon)));
    Object.assign(target, parseRow(result));
  }
  if (pendingHeader !== undefined) {
    check();
    const result = await session.request<Guild>("PATCH", `/guilds/${id}`, { home_header: pendingHeader }, undefined, check);
    session.assertCurrent();
    guard(result?.id === id && (pendingHeader === null ? result.home_header === null : guideHash(result.home_header)));
    if (getGuild(id)?.home_header === guild.home_header) emit("GUILD_UPDATE", { id, home_header: result.home_header });
  }
  session.assertCurrent();
  return saved;
}
