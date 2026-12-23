import { hasNitroPerk, messageLengthLimit } from "@/discord/nitroPerk";
import { ChannelType, type Channel, type StickerItem } from "@/discord/types";
import { THREAD_ARCHIVE_OPTIONS } from "@/stores/actions/channelSettings";
import { forumTagError, GAME_DESCRIPTION_LIMIT, gameForum, validForumAttachments } from "@/stores/actions/forumCreate";
import { isForumLike, isModeratorReportChannel } from "@/stores/channel";
import { MessageFlags } from "@/views/chat/constants";
import { murmurhash3 } from "@/utils/murmurhash";
import { hasPermission, Permissions } from "@/utils/permissions";
import { compareIds, createNonce } from "@/utils/snowflake";
import type { APIResponse, SendMessageInput } from "../../types";
import { messageMentions, resolveUploads } from "../discord";
import { dispatch } from "../emitter";
import { findSticker, GIFS } from "../fixtures/expression";
import { G, GUILDS, voiceAppBot } from "../fixtures/guilds";
import { Writer } from "../fixtures/kit";
import { thread } from "../fixtures/lounge";
import { ALL_USERS, ME, U } from "../fixtures/users";
import { channelPermissions } from "../permissions";
import { desktopSession } from "../snapshot";
import { SESSION_ID } from "../session";
import type { MockState } from "../state";
import { changeThreadMembership, inviteThreadMembers, threadAccess } from "../threadMembers";
import { DAY, MINUTE, NOW, iso, sf } from "../util";
import { type Req, type Route, fail, isRecord, notFound, ok, q1 } from "./core";
import { forumTagRoutes } from "./forumTags";
import { commitChannelOverwrites, overwriteRoutes, validateChannelOverwriteReplacement } from "./overwrites";

const archivedParents = new WeakMap<MockState, Set<string>>();

function bulk(r: Req, s: MockState): APIResponse {
  const ids = isRecord(r.body) ? r.body.thread_ids : undefined;
  if (!Array.isArray(ids) || ids.length > 200) return fail(400, 50035, "Invalid Form Body");
  return ok({ items: ids.flatMap((id: string) => {
    const channel = s.channels.get(id);
    return channel?.thread_metadata && threadAccess(s, channel) ? [channel] : [];
  }) });
}

function ensureArchived(s: MockState, parent: Channel): void {
  const g = s.guildOf.get(parent.id);
  if (g == null || g.key.startsWith("created-")) return;
  const parentKey = Object.keys(g.ch).find((key) => g.ch[key] === parent.id);
  if (parentKey == null) return;
  const seeded = archivedParents.get(s) ?? new Set<string>();
  if (seeded.has(parent.id)) return;
  seeded.add(parent.id);
  archivedParents.set(s, seeded);
  for (let i = 0; i < 3; i++) {
    const created = NOW - (10 + i * 5) * DAY;
    const id = sf(created, murmurhash3(parent.id));
    if (s.channels.has(id)) continue;
    const c = thread(g, id, parentKey, ["Old build feedback", "Resolved login issue", "Question about themes"][i], "milo", { messageCount: parent.type === 15 || parent.type === 16 ? 1 : 2, memberCount: 3 });
    if (c.thread_metadata != null) c.thread_metadata = { ...c.thread_metadata, archived: true, archive_timestamp: iso(created + DAY) };
    const w = new Writer(id, g);
    w.say((NOW - created) / MINUTE, "milo", ["Feedback for 0.3.1", "Login is fixed on the latest build.", "Is there a way to use the midnight theme?"][i], { id });
    w.say((NOW - created) / MINUTE - 20, "nova", "This is resolved, closing the thread.");
    c.last_message_id = w.out.at(-1)?.id;
    s.messages.set(id, w.out);
    s.channels.set(id, c);
    s.guildOf.set(id, g);
  }
}

function search(r: Req, s: MockState) {
  const parent = s.channels.get(r.params[0]);
  if (parent == null) return notFound("Channel");
  const archived = q1(r, "archived");
  if (archived !== "false") ensureArchived(s, parent);
  const name = q1(r, "name")?.toLowerCase();
  const tags = (r.query.tag ?? []).flatMap((t) => t.split(",")).filter(Boolean);
  let hits = [...s.channels.values()].filter((c) => c.thread_metadata != null && c.parent_id === parent.id && (archived == null || c.thread_metadata.archived === (archived === "true")) && (name == null || c.name?.toLowerCase().includes(name)));
  if (tags.length > 0) hits = hits.filter((c) => q1(r, "tag_setting") === "match_all" ? tags.every((tag) => c.applied_tags?.includes(tag)) : tags.some((tag) => c.applied_tags?.includes(tag)));
  const creation = q1(r, "sort_by") === "creation_time";
  const direction = q1(r, "sort_order") === "asc" ? 1 : -1;
  hits.sort((a, b) => {
    const activity = creation ? 0 : compareIds(a.last_message_id ?? a.id, b.last_message_id ?? b.id);
    return direction * (activity || compareIds(a.id, b.id));
  });
  const offset = Number(q1(r, "offset") ?? 0);
  const limit = Number(q1(r, "limit") ?? 25);
  const threads = hits.slice(offset, offset + limit);
  return ok({ threads, members: threads.filter((c) => c.member != null).map((c) => ({ id: c.id, user_id: ME.id, ...c.member })), has_more: hits.length > offset + limit, first_messages: threads.flatMap((c) => s.messages.get(c.id)?.find((message) => message.id === c.id) ?? []), total_results: hits.length });
}

function postData(r: Req, s: MockState) {
  const ids = r.body.thread_ids as string[];
  const threads: Record<string, unknown> = {};
  for (const id of ids) {
    const c = s.channels.get(id);
    if (c == null) continue;
    threads[id] = { first_message: s.messages.get(id)?.find((message) => message.id === id) ?? null, most_recent_message: s.messages.get(id)?.at(-1) ?? null, owner: ALL_USERS.find((u) => u.id === c.owner_id) ?? U.me };
  }
  return ok({ threads });
}

function forumStarter(r: Req, s: MockState, parent: Channel): APIResponse | StickerItem | undefined {
  const permissions = channelPermissions(s)(parent);
  if (isModeratorReportChannel(parent) || !hasPermission(permissions, Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES)) {
    return fail(403, 50013, "Missing Permissions");
  }
  const { name, type, message, applied_tags = [], auto_archive_duration: duration } = r.body;
  if (r.params[1] != null || (type !== undefined && type !== ChannelType.PUBLIC_THREAD) ||
      typeof name !== "string" || !name.trim() || name.length > 100 || !isRecord(message) ||
      (duration !== undefined && !THREAD_ARCHIVE_OPTIONS.some(({ minutes }) => minutes === duration)) ||
      (message.content !== undefined && (typeof message.content !== "string" || message.content.length > messageLengthLimit(ME.premium_type))) ||
      (message.flags !== undefined && message.flags !== 0 && message.flags !== MessageFlags.SUPPRESS_NOTIFICATIONS)) {
    return fail(400, 50035, "Invalid forum post");
  }
  if (forumTagError(parent, applied_tags, hasPermission(permissions, Permissions.MANAGE_THREADS))) return fail(400, 50035, "Invalid tags");
  if (gameForum(parent) && (typeof message.content !== "string" || message.content.length > GAME_DESCRIPTION_LIMIT ||
      message.attachments || message.sticker_ids || message.activity || message.application_id)) return fail(400, 50035, "Invalid game post");
  if (message.attachments !== undefined) {
    if (!validForumAttachments(parent, message.attachments)) return fail(400, 50035, "Invalid attachment");
    if (message.attachments.length && !hasPermission(permissions, Permissions.ATTACH_FILES)) return fail(403, 50013, "Missing Permissions");
  }
  if (message.sticker_ids === undefined) return;
  if (!Array.isArray(message.sticker_ids) || message.sticker_ids.length !== 1) return fail(400, 50035, "Invalid stickers");
  const item = findSticker(message.sticker_ids[0]);
  if (!item || item.available === false) return fail(400, 10060, "Unknown Sticker");
  if (item.guild_id && item.guild_id !== parent.guild_id &&
      (!hasPermission(permissions, Permissions.USE_EXTERNAL_STICKERS) || !hasNitroPerk(ME, 3))) return fail(403, 50013, "Missing Permissions");
  return { id: item.id, name: item.name, format_type: item.format_type };
}

function create(r: Req, s: MockState) {
  const parent = s.channels.get(r.params[0]);
  const g = s.guildOf.get(r.params[0]);
  if (parent == null || g == null) return notFound("Channel");
  const fromMessage = r.params[1];
  const parentKey = Object.keys(g.ch).find((k) => g.ch[k] === parent.id);
  if (parentKey == null) return notFound("Channel");
  const input = r.body.message as Partial<SendMessageInput> | undefined;
  const forum = isForumLike(parent);
  const sticker = forum ? forumStarter(r, s, parent) : undefined;
  if (sticker && "status" in sticker) return sticker;
  const invite = r.gameInvite;
  let application;
  if (invite) {
    if (!gameForum(parent) || invite.channel !== parent.id || invite.guild !== g.id || invite.game !== parent.game_id ||
        invite.account !== ME.id || invite.session !== SESSION_ID) return fail(403, 50013, "Game invitation unavailable");
    const activity = desktopSession(s).activities.find(a => a.application_id === invite.applicationId);
    const size = activity?.party?.size;
    if (!activity || !invite.partyId || invite.partyId !== activity.party?.id || invite.activitySessionId !== (activity.session_id ?? "") ||
        activity.type !== 0 || ((activity.flags ?? 0) & (2 | 256)) !== 2 || !size || size[0] < 0 || size[1] !== 0 && size[0] >= size[1]) {
      return fail(400, 10020, "Unknown session");
    }
    application = { id: invite.applicationId, name: activity.name };
  }
  let id = fromMessage ?? createNonce();
  while (fromMessage == null && (s.channels.has(id) || id === g.id)) id = createNonce();
  const type = r.body.type === 12 ? 12 : 11;
  const c = thread(g, id, parentKey, String(r.body.name), "me", { type, joined: true, memberCount: 1, tags: r.body.applied_tags as string[] | undefined });
  c.member_ids_preview = [ME.id];
  if (c.thread_metadata != null) {
    c.thread_metadata.auto_archive_duration = Number(r.body.auto_archive_duration ?? 4320);
    if (type === ChannelType.PRIVATE_THREAD && typeof r.body.invitable === "boolean") c.thread_metadata.invitable = r.body.invitable;
  }
  c.rate_limit_per_user = Number(r.body.rate_limit_per_user ?? parent.default_thread_rate_limit_per_user ?? 0);
  if (fromMessage == null) {
    const w = new Writer(id, g);
    if (input != null) {
      const attachments = resolveUploads(input.attachments, forum ? parent.id : undefined);
      if (attachments.length !== (input.attachments?.length ?? 0)) return fail(400, 50035, "Invalid attachment");
      if (!input.content?.trim() && !attachments.length && !sticker) return fail(400, 50006, "Cannot send an empty message");
      const content = input.content ?? "";
      w.say(0, "me", content, {
        ...messageMentions(content, undefined, input.allowed_mentions), attachments, id, timestamp: iso(Date.now()),
        ...(forum && { flags: input.flags ?? 0 }), ...(sticker && { sticker_items: [sticker] }),
        ...(invite && application && { application, activity: { type: 1, party_id: invite.partyId } }),
      });
      c.last_message_id = id;
      c.message_count = forum ? 0 : 1;
      c.total_message_sent = 1;
    } else c.last_message_id = null;
    s.messages.set(id, w.out);
  } else {
    const starter = s.messages.get(parent.id)?.find((m) => m.id === fromMessage);
    if (starter != null) { starter.thread = c; starter.flags = (starter.flags ?? 0) | 32; dispatch("MESSAGE_UPDATE", starter); }
    s.messages.set(id, []);
  }
  g.threads.push(c);
  s.channels.set(id, c);
  s.guildOf.set(id, g);
  dispatch("THREAD_CREATE", { ...c, newly_created: true });
  if (parent.type === ChannelType.GUILD_MEDIA && fromMessage == null) {
    const starter = s.messages.get(id)?.[0];
    if (starter?.id === id) dispatch("MESSAGE_CREATE", starter);
  }
  if (type === ChannelType.PRIVATE_THREAD && fromMessage == null) {
    const access = threadAccess(s, c);
    if (input && access) inviteThreadMembers(s, access, messageMentions(input.content ?? "", undefined, input.allowed_mentions).mentions.map((user) => user.id));
  }
  return ok(c, 201);
}

function memberSettings(r: Req, s: MockState) {
  const c = s.channels.get(r.params[0]);
  if (!c?.thread_metadata) return notFound("Channel");
  if (!c.member) return fail(403, 50001, "Missing Access");
  const member = { ...c.member };
  const { flags, muted, mute_config } = r.body;
  if (typeof flags === "number") {
    if (![2, 4, 8].includes(flags)) return fail(400, 50035, "Invalid notification setting");
    member.flags = ((member.flags ?? 0) & ~14) | flags;
  }
  if (typeof muted === "boolean") {
    member.muted = muted;
    member.mute_config = muted ? mute_config as typeof member.mute_config : null;
  }
  c.member = member;
  const update = { ...member, id: c.id, user_id: ME.id, guild_id: c.guild_id };
  dispatch("THREAD_MEMBER_UPDATE", update);
  return ok(update);
}

function patch(r: Req, s: MockState) {
  const c = s.channels.get(r.params[0]);
  if (c == null) return notFound("Channel");
  if (Object.hasOwn(r.body, "invitable")) {
    const access = threadAccess(s, c);
    if (c.type !== ChannelType.PRIVATE_THREAD || typeof r.body.invitable !== "boolean") return fail(400, 50035, "Invalid thread setting");
    if (!access?.canView || (!access.owner && !access.manager)) return fail(403, 50013, "Missing Permissions");
  }
  const overwritePatch = Object.hasOwn(r.body, "permission_overwrites") ? validateChannelOverwriteReplacement(c, s, r.body.permission_overwrites) : undefined;
  if (overwritePatch && "error" in overwritePatch) return overwritePatch.error;
  const reaction = r.body.default_reaction_emoji;
  if (reaction === null) c.default_reaction_emoji = null;
  else if (reaction !== undefined) {
    if (!isRecord(reaction)) return fail(400, 50035, "Invalid reaction");
    const { emoji_id, emoji_name } = reaction;
    if (typeof emoji_id === "string" && !emoji_name) c.default_reaction_emoji = { emoji_id, emoji_name: null };
    else if (typeof emoji_name === "string" && !emoji_id) c.default_reaction_emoji = { emoji_id: null, emoji_name };
    else return fail(400, 50035, "Invalid reaction");
  }
  if (c.thread_metadata != null) {
    if (typeof r.body.archived === "boolean" && r.body.archived !== c.thread_metadata.archived) {
      c.thread_metadata = { ...c.thread_metadata, archive_timestamp: iso(Date.now()) };
      if (!r.body.archived) {
        const guild = s.guildOf.get(c.id);
        if (guild && !guild.threads.includes(c)) guild.threads.push(c);
      }
    }
    for (const key of ["archived", "locked", "invitable"] as const) if (r.body[key] != null) c.thread_metadata[key] = Boolean(r.body[key]);
    if (r.body.auto_archive_duration != null) c.thread_metadata.auto_archive_duration = Number(r.body.auto_archive_duration);
  }
  const app = r.body.application_id;
  if (app !== undefined) {
    if (c.type === ChannelType.GUILD_VOICE && voiceAppBot && c.guild_id === G.lounge.id) {
      if (!hasPermission(channelPermissions(s)(c), Permissions.VIEW_CHANNEL | Permissions.MANAGE_CHANNELS)) return fail(403, 50013, "Missing Permissions");
      if (app !== null && (app !== voiceAppBot.id || !G.lounge.members.some(row => row.user_id === app))) return fail(400, 50035, "Unavailable app");
      c.application_id = app === null ? undefined : voiceAppBot.id;
    } else if (c.type === ChannelType.GUILD_APP && c.guild_id === G.lounge.id && app === U.pingu.id) {
      c.application_id = app;
    } else return fail(400, 50035, "Unavailable app");
  }
  const fields = [
    "name", "type", "topic", "template", "nsfw", "rate_limit_per_user", "default_thread_rate_limit_per_user", "flags", "applied_tags",
    "bitrate", "user_limit", "video_quality_mode", "rtc_region",
    "default_forum_layout", "default_sort_order", "default_tag_setting", "default_auto_archive_duration", "available_tags",
  ];
  for (const key of fields) if (Object.hasOwn(r.body, key)) c[key] = r.body[key];
  if (overwritePatch) commitChannelOverwrites(c, s, overwritePatch.overwrites);
  else dispatch(c.thread_metadata != null ? "THREAD_UPDATE" : "CHANNEL_UPDATE", c);
  return ok(c);
}

export function deleteMockChannel(s: MockState, c: Channel) {
  const guild = s.guildOf.get(c.id);
  if (guild && !c.thread_metadata) {
    guild.channels = guild.channels.filter((channel) => channel.id !== c.id);
    for (const key of Object.keys(guild.ch)) if (guild.ch[key] === c.id) delete guild.ch[key];
    for (const channel of guild.channels) if (channel.parent_id === c.id) channel.parent_id = null;
    if (guild.properties.system_channel_id === c.id) guild.properties.system_channel_id = null;
  }
  if (guild || c.thread_metadata) {
    if (guild) guild.threads = guild.threads.filter((channel) => channel.id !== c.id);
    s.guildOf.delete(c.id);
    s.messages.delete(c.id);
    s.readStates.delete(c.id);
    s.threadParticipants.delete(c.id);
  }
  s.channels.delete(c.id);
  s.privateChannels = s.privateChannels.filter((p) => p.id !== c.id);
  dispatch(c.thread_metadata != null ? "THREAD_DELETE" : "CHANNEL_DELETE", c);
  return ok(c);
}

function mediaPost({ params: [id] }: Req, state: MockState) {
  const post = state.channels.get(id), author = state.messages.get(id)?.[0];
  if (post?.type !== ChannelType.MEDIA_THREAD || !author || state.channels.get(post.parent_id ?? "")?.type !== ChannelType.GUILD_MEDIA) return notFound("Channel");
  return ok({ media: { guild_id: post.guild_id, parent_channel_id: post.parent_id, channel_id: post.id, message_id: author.id,
    author_id: author.author.id, title: post.name, description: author.content, has_media_attachment: true,
    thumbnail: { url: "https://cdn.discordapp.com/attachments/42/43/member-list.png", width: 900, height: 600 } } });
}

export const threadRoutes: Route[] = [
  { method: "POST", pattern: /^\/unfurler\/embed-urls$/, handler: ({ body: { urls } }) => {
    if (!Array.isArray(urls) || urls.length > 4 || urls.some((url) => typeof url !== "string")) return fail(400, 50035, "Invalid URLs");
    const embeds = urls.flatMap((url) => {
      const gif = GIFS.find((item) => item.url === url);
      if (!gif) return [];
      return [{ url, type: "gifv", thumbnail: { proxy_url: gif.src, url: gif.src, width: gif.width, height: gif.height } }];
    });
    return ok({ embeds });
  } },
  ...forumTagRoutes,
  ...overwriteRoutes,
  { method: "GET", pattern: /^\/channels\/(\d+)\/threads\/search$/, handler: search },
  { method: "GET", pattern: /^\/channels\/(\d+)\/threads\/archived\/(?:public|private)$/, handler: (r, s) => search({ ...r, query: { ...r.query, archived: ["true"] } }, s) },
  { method: "POST", pattern: /^\/threads\/bulk$/, handler: bulk },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/threads\/active$/, handler: (r) => ok({ threads: GUILDS.find((g) => g.id === r.params[0])?.threads.filter((c) => !c.thread_metadata?.archived) ?? [], members: [], has_more: false }) },
  { method: "GET", pattern: /^\/channels\/(\d+)\/media-post-preview$/, handler: mediaPost },
  { method: "POST", pattern: /^\/channels\/(\d+)\/post-data$/, handler: postData },
  { method: "POST", pattern: /^\/channels\/(\d+)(?:\/messages\/(\d+))?\/threads$/, handler: create },
  ...["PUT", "POST", "DELETE"].map((method): Route => ({
    method, pattern: /^\/channels\/(\d+)\/thread-members\/(@me|\d+)$/,
    handler: (r, s) => changeThreadMembership(s, r.params[0], r.params[1], method !== "DELETE"),
  })),
  { method: "PATCH", pattern: /^\/channels\/(\d+)\/thread-members\/@me\/settings$/, handler: memberSettings },
  { method: "PATCH", pattern: /^\/channels\/(\d+)$/, handler: patch },
  { method: "GET", pattern: /^\/channels\/(\d+)$/, handler: (r, s) => { const c = s.channels.get(r.params[0]); return c != null ? ok(c) : notFound("Channel"); } },
  { method: "DELETE", pattern: /^\/channels\/(\d+)$/, handler: (r, s) => {
    const c = s.channels.get(r.params[0]);
    if (c == null) return notFound("Channel");
    return deleteMockChannel(s, c);
  } },
];
