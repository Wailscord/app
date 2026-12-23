import { isGreetingMessage, ROLE_SUBSCRIPTION_STICKERS, WELCOME_STICKERS } from "@/discord/greet";
import { canMemberInteract } from "@/discord/polls";
import type { Attachment, Emoji, Message, Reaction, User } from "@/discord/types";
import { isArchivedThread, isMessageRequest, isThread } from "@/stores/channel";
import { emptyReaction, sameEmoji, type ClientReaction } from "@/stores/messageList";
import { computeFromInputs } from "@/stores/permission";
import { hasPermission, Permissions } from "@/utils/permissions";
import { compareIds, snowflake } from "@/utils/snowflake";
import { AttachmentFlags, MessageFlags, MessageType } from "@/views/chat/constants";
import { publishPermissions, publishState } from "@/views/chat/message/publishing";
import { dispatch } from "../emitter";
import { messageMentions, postGreeting, postMessage, resolveUploads } from "../discord";
import { channelPermissions } from "../permissions";
import { messageMember } from "../fixtures/kit";
import { ALL_USERS, ME } from "../fixtures/users";
import type { MockState } from "../state";
import { iso } from "../util";
import { updateThreadMessageCount } from "../threadMessages";
import { type Req, type Route, fail, findMessage, isRecord, noContent, notFound, ok, paginate, q1, toRest } from "./core";

const C = "(\\d+)";

function parseEmoji(segment: string): Emoji {
  const raw = decodeURIComponent(segment);
  const m = /^(?:a:)?([^:]+):(\d+)$/.exec(raw);
  return m != null ? { id: m[2], name: m[1] } : { id: null, name: raw };
}

const rosters = new WeakMap<Reaction, { normal?: User[]; burst?: User[] }>();

function reactors(s: MockState, channelId: string, reaction: Reaction, burst: boolean) {
  const type = burst ? "burst" : "normal";
  let lists = rosters.get(reaction);
  if (!lists) rosters.set(reaction, lists = {});
  if (lists[type]) return lists[type];
  const count = reaction.count_details[type];
  const users: User[] = (burst ? reaction.me_burst : reaction.me) ? [ME] : [];
  if (users.length < count) {
    const guild = s.guildOf.get(channelId);
    const members = new Set(guild?.members.map((m) => m.user_id) ?? s.channels.get(channelId)?.recipient_ids);
    for (const user of ALL_USERS) {
      if (user.id !== ME.id && members.has(user.id)) users.push(user);
      if (users.length === count) break;
    }
  }
  return lists[type] = users.sort((a, b) => compareIds(a.id, b.id));
}

export function react(s: MockState, channelId: string, messageId: string, emoji: Emoji, burst: boolean, add: boolean, userId = ME.id): boolean {
  const msg = findMessage(s, channelId, messageId);
  if (!msg) return false;
  const reactions = msg.reactions ?? [];
  let r: ClientReaction | undefined = reactions.find((x) => sameEmoji(x.emoji, emoji));
  if (!r) {
    if (!add) return true;
    r = emptyReaction(emoji);
    reactions.push(r);
    msg.reactions = reactions;
  }
  const users = reactors(s, channelId, r, burst);
  const index = users.findIndex((u) => u.id === userId);
  if (add) {
    if (index >= 0) return true;
    users.push(ME);
    users.sort((a, b) => compareIds(a.id, b.id));
    if (burst && !r.burst_colors.length) r.burst_colors = ["#ffd166", "#ef476f"];
  } else {
    if (index < 0) return true;
    users.splice(index, 1);
  }
  r.count_details[burst ? "burst" : "normal"] += add ? 1 : -1;
  if (userId === ME.id) r[burst ? "me_burst" : "me"] = add;
  r.count = r.count_details.normal;
  r.burst_count = r.count_details.burst;
  Object.assign(r, { burst_me: r.me_burst });
  if (!r.count && !r.burst_count && !r.count_details.vote) reactions.splice(reactions.indexOf(r), 1);
  const guild = s.guildOf.get(channelId);
  dispatch(add ? "MESSAGE_REACTION_ADD" : "MESSAGE_REACTION_REMOVE", {
    user_id: userId,
    type: burst ? 1 : 0,
    message_id: messageId,
    message_author_id: msg.author.id,
    member: add && guild ? { ...messageMember(guild, ME.id), user: ME } : undefined,
    emoji: r.emoji,
    channel_id: channelId,
    burst,
    guild_id: guild?.id,
    burst_colors: burst ? r.burst_colors : [],
  });
  return true;
}

function canModerateReactions(s: MockState, channelId: string) {
  const channel = s.channels.get(channelId);
  const member = s.guildOf.get(channelId)?.members.find((m) => m.user_id === ME.id);
  if (!channel || !member || !canMemberInteract(member) || isArchivedThread(channel)) return false;
  const thread = isThread(channel) ? channel : undefined;
  const parent = thread ? s.channels.get(thread.parent_id ?? "") : channel;
  return !!parent && hasPermission(channelPermissions(s)(parent, thread),
    Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY | Permissions.MANAGE_MESSAGES);
}

function removeReactor(req: Req, s: MockState) {
  const [channelId, messageId, segment, type, target] = req.params;
  const userId = target === "@me" ? ME.id : target;
  if (!snowflake(userId)) return fail(400, 50035, "Invalid user");
  if (userId !== ME.id && !canModerateReactions(s, channelId)) return fail(403, 50013, "Missing Permissions");
  const burst = type == null ? q1(req, "burst") === "true" || q1(req, "type") === "1" : type === "1";
  return react(s, channelId, messageId, parseEmoji(segment), burst, false, userId) ? noContent() : notFound("Message");
}

function clearReactions(req: Req, s: MockState) {
  const [channelId, messageId, segment] = req.params;
  const message = findMessage(s, channelId, messageId);
  if (!message) return notFound("Message");
  if (!canModerateReactions(s, channelId)) return fail(403, 50013, "Missing Permissions");
  const target = { channel_id: channelId, message_id: messageId, guild_id: s.guildOf.get(channelId)?.id };
  if (segment == null) {
    message.reactions = [];
    dispatch("MESSAGE_REACTION_REMOVE_ALL", target);
  } else {
    const emoji = parseEmoji(segment);
    const index = message.reactions?.findIndex((r) => sameEmoji(r.emoji, emoji)) ?? -1;
    if (message.reactions && index !== -1) {
      const [removed] = message.reactions.splice(index, 1);
      dispatch("MESSAGE_REACTION_REMOVE_EMOJI", { ...target, emoji: removed.emoji });
    }
  }
  return noContent();
}

function list(req: Req, s: MockState) {
  const msgs = s.messages.get(req.params[0]);
  if (msgs == null) return s.channels.has(req.params[0]) ? ok([]) : notFound("Channel");
  const limit = Number(q1(req, "limit") ?? 50);
  return ok(paginate(msgs, { before: q1(req, "before"), after: q1(req, "after"), around: q1(req, "around"), limit }).map(toRest));
}

function officialMessages(req: Req, s: MockState) {
  const [guildId] = req.params;
  const before = q1(req, "before");
  const permissions = channelPermissions(s);
  const messages: Message[] = [];
  for (const [channelId, history] of s.messages) {
    if (s.guildOf.get(channelId)?.id !== guildId) continue;
    const channel = s.channels.get(channelId);
    if (!channel) continue;
    const thread = isThread(channel) ? channel : undefined;
    const parent = thread ? s.channels.get(thread.parent_id ?? "") : channel;
    if (!parent || !hasPermission(permissions(parent, thread), Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY)) continue;
    for (const message of history) {
      if (((message.flags ?? 0) & MessageFlags.IS_GUILD_OFFICIAL) && (!before || compareIds(message.id, before) < 0)) messages.push(message);
    }
  }
  messages.sort((a, b) => compareIds(b.id, a.id));
  const pageSize = 8;
  return ok({ messages: messages.slice(0, pageSize).map(toRest), has_more: messages.length > pageSize });
}

function refreshAttachments({ body }: Req) {
  const urls = body.attachment_urls;
  if (!Array.isArray(urls) || !urls.length || urls.length > 50) return fail(400, 50035, "Expected 1 to 50 attachments");
  const expires = Math.floor(Date.now() / 1000 + 86_400).toString(16);
  return ok({ refreshed_urls: urls.map((original: string) => ({ original, refreshed: `${original.split("?")[0]}?ex=${expires}&is=0&hm=mock` })) });
}

function greet(req: Req, s: MockState) {
  const [channelId] = req.params;
  const channel = s.channels.get(channelId);
  const guild = s.guildOf.get(channelId);
  const { message_reference: ref, sticker_ids: ids } = req.body;
  if (channel && !guild && ref === undefined && s.privateChannels.includes(channel)) {
    return Array.isArray(ids) && ids.length === 1 && WELCOME_STICKERS.some((item) => item.id === ids[0])
      ? postMessage(channelId, { content: "", sticker_ids: ids }) : fail(400, 50035, "Invalid greeting");
  }
  if (!channel || !guild) return notFound("Channel");
  if (!isRecord(ref) || ref.guild_id !== guild.id || ref.channel_id !== channelId || typeof ref.message_id !== "string" ||
      !Array.isArray(ids) || ids.length !== 1) return fail(400, 50035, "Invalid greeting");
  const target = findMessage(s, channelId, ref.message_id);
  if (!target) return fail(404, 10008, "Unknown Message");
  const stickers = target.type === MessageType.ROLE_SUBSCRIPTION_PURCHASE ? ROLE_SUBSCRIPTION_STICKERS : WELCOME_STICKERS;
  const sticker = stickers.find((item) => item.id === ids[0]);
  if (!sticker || !isGreetingMessage(target, guild.properties)) return fail(400, 50035, "Invalid greeting");
  const thread = isThread(channel) ? channel : undefined;
  const parent = thread ? s.channels.get(thread.parent_id ?? "") : channel;
  if (!parent || !hasPermission(channelPermissions(s)(parent, thread), Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES)) {
    return fail(403, 50013, "Missing Permissions");
  }
  return ok(toRest(postGreeting(target, sticker)));
}

function crosspost(req: Req, s: MockState) {
  const [channelId, messageId] = req.params;
  const channel = s.channels.get(channelId);
  if (!channel) return notFound("Channel");
  const message = findMessage(s, channelId, messageId);
  if (!message) return notFound("Message");
  const guild = s.guildOf.get(channelId);
  const state = publishState(message, channel);
  if (!guild || !state) return fail(400, 50024, "Cannot publish this message");
  const permissions = computeFromInputs({
    guild: guild.properties, member: guild.members.find((member) => member.user_id === ME.id),
    userId: ME.id, roles: new Map(guild.roles.map((role) => [role.id, role])), overwrites: channel.permission_overwrites ?? [],
    currentUserId: ME.id, currentUserMfa: ME.mfa_enabled === true, currentUserIsGuest: false,
  });
  if (!hasPermission(permissions, publishPermissions(message.author.id === ME.id))) return fail(403, 50013, "Missing Permissions");
  if (state === "published") return fail(400, 40033, "This message has already been crossposted");
  message.flags = (message.flags ?? 0) | MessageFlags.CROSSPOSTED;
  dispatch("MESSAGE_UPDATE", message);
  return ok(toRest(message));
}

function edit(req: Req, s: MockState) {
  const msg = findMessage(s, req.params[0], req.params[1]);
  if (msg == null) return notFound("Message");
  if (req.body.attachments != null) {
    if (msg.author.id !== ME.id) return fail(403, 50005, "Cannot edit a message authored by another user");
    if (!Array.isArray(req.body.attachments)) return fail(400, 50035, "Invalid attachments");
    const remaining = new Map(msg.attachments.map((file) => [file.id, file]));
    const files: Attachment[] = [];
    for (const patch of req.body.attachments) {
      const file = isRecord(patch) && typeof patch.id === "string" && remaining.get(patch.id);
      if (!file && isRecord(patch) && typeof patch.uploaded_filename === "string") {
        files.push(...resolveUploads([{
          uploaded_filename: patch.uploaded_filename,
          waveform: typeof patch.waveform === "string" ? patch.waveform : undefined,
          duration_secs: typeof patch.duration_secs === "number" ? patch.duration_secs : undefined,
        }]));
        continue;
      }
      if (!file) return fail(400, 50035, "Unknown attachment");
      remaining.delete(file.id);
      const next = { ...file };
      if (typeof patch.description === "string") {
        if (patch.description.length > 1024) return fail(400, 50035, "Description too long");
        next.description = patch.description;
      }
      if (typeof patch.is_spoiler === "boolean") {
        const flags = file.flags ?? 0;
        next.flags = patch.is_spoiler ? flags | AttachmentFlags.IS_SPOILER : flags & ~AttachmentFlags.IS_SPOILER;
      }
      files.push(next);
    }
    if (!files.length && !(req.body.content ?? msg.content)) return fail(400, 50006, "Cannot send an empty message");
    msg.attachments = files;
  }
  if (typeof req.body.content === "string") {
    const muted = isRecord(req.body.allowed_mentions) && req.body.allowed_mentions.replied_user === false;
    msg.content = req.body.content;
    Object.assign(msg, messageMentions(msg.content, muted ? undefined : msg.referenced_message?.author));
  }
  if (Array.isArray(req.body.components)) msg.components = req.body.components;
  if (typeof req.body.flags === "number") {
    msg.flags = req.body.flags;
    if ((msg.flags & MessageFlags.SUPPRESS_EMBEDS) !== 0) msg.embeds = [];
  }
  if (typeof req.body.content === "string" || Array.isArray(req.body.components) || req.body.attachments != null) msg.edited_timestamp = iso(Date.now());
  dispatch("MESSAGE_UPDATE", msg);
  return ok(toRest(msg));
}

function remove(req: Req, s: MockState) {
  const msgs = s.messages.get(req.params[0]);
  const i = msgs?.findIndex((m) => m.id === req.params[1]) ?? -1;
  if (msgs == null || i === -1) return notFound("Message");
  updateThreadMessageCount(s, msgs[i], -1);
  msgs.splice(i, 1);
  const channel = s.channels.get(req.params[0]);
  if (channel?.last_message_id === req.params[1]) channel.last_message_id = msgs.at(-1)?.id ?? null;
  dispatch("MESSAGE_DELETE", { id: req.params[1], channel_id: req.params[0], guild_id: s.guildOf.get(req.params[0])?.id });
  return noContent();
}

function pins(req: Req, s: MockState) {
  const before = q1(req, "before");
  const limit = Number(q1(req, "limit") ?? 25);
  const pinned = (s.messages.get(req.params[0]) ?? []).filter((m) => m.pinned).toReversed();
  const items = pinned
    .map((m) => ({ pinned_at: m.timestamp, message: toRest(m) }))
    .filter((p) => before == null || p.pinned_at < before);
  return ok({ items: items.slice(0, limit), has_more: items.length > limit });
}

function setPinned(s: MockState, channelId: string, messageId: string, pinned: boolean) {
  const msg = findMessage(s, channelId, messageId);
  if (msg == null) return notFound("Message");
  msg.pinned = pinned;
  const channel = s.channels.get(channelId);
  const timestamp = iso(Date.now());
  if (channel != null && pinned) channel.last_pin_timestamp = timestamp;
  dispatch("MESSAGE_UPDATE", msg);
  dispatch("CHANNEL_PINS_UPDATE", { channel_id: channelId, guild_id: s.guildOf.get(channelId)?.id, last_pin_timestamp: channel?.last_pin_timestamp ?? null });
  return noContent();
}

function mentions(req: Req, s: MockState) {
  const limit = Number(q1(req, "limit") ?? 25);
  const guildId = q1(req, "guild_id");
  const before = q1(req, "before");
  const everyone = q1(req, "everyone") !== "false";
  const roles = q1(req, "roles") !== "false";
  const hits: Message[] = [];
  for (const [channelId, msgs] of s.messages) {
    const guild = s.guildOf.get(channelId);
    if (guild == null || (guildId != null && guild.id !== guildId)) continue;
    const myRoles = guild.members.find((m) => m.user_id === ME.id)?.roles ?? [];
    for (const m of msgs) {
      if (s.dismissedMentions.has(m.id) || m.author.id === ME.id || (before != null && BigInt(m.id) >= BigInt(before))) continue;
      const hit = m.mentions.some((u) => u.id === ME.id) || (everyone && m.mention_everyone) || (roles && m.mention_roles.some((r) => myRoles.includes(r)));
      if (hit) hits.push(m);
    }
  }
  hits.sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1));
  return ok(hits.slice(0, limit));
}

function reactionUsers(r: Req, s: MockState) {
  const message = findMessage(s, r.params[0], r.params[1]);
  if (message == null) return notFound("Message");
  const emoji = parseEmoji(r.params[2]);
  const reaction = message.reactions?.find((x) => sameEmoji(x.emoji, emoji));
  if (reaction == null) return ok([]);
  const burst = q1(r, "type") === "1";
  const users = reactors(s, message.channel_id, reaction, burst);
  const after = q1(r, "after");
  const limit = Number(q1(r, "limit") ?? 25);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (after != null && !snowflake(after))) return fail(400, 50035, "Invalid page");
  const start = after == null ? 0 : users.findIndex((u) => compareIds(u.id, after) > 0);
  return ok(start < 0 ? [] : users.slice(start, start + limit));
}

function resolveRequest(r: Req, s: MockState) {
  const channel = s.channels.get(r.params[0]);
  if (!channel || !isMessageRequest(channel)) return notFound("Message Request");
  if (r.method === "DELETE") {
    s.channels.delete(channel.id);
    s.privateChannels = s.privateChannels.filter((c) => c.id !== channel.id);
    dispatch("CHANNEL_DELETE", channel);
  } else {
    if (r.body.consent_status !== 2) return fail(400, 50035, "Expected accepted consent status.");
    const flags = channel.flags ?? 0;
    const accepted = { ...channel, is_message_request: false, is_message_request_timestamp: null, is_spam: false, flags: flags - (flags & (1 << 5)) };
    s.channels.set(channel.id, accepted);
    s.privateChannels = s.privateChannels.map((c) => c.id === channel.id ? accepted : c);
    dispatch("CHANNEL_UPDATE", accepted);
  }
  return noContent();
}

export const messageRoutes: Route[] = [
  { method: "GET", pattern: new RegExp(`^/guilds/${C}/messages/official$`), handler: officialMessages },
  { method: "GET", pattern: /^\/users\/@me\/message-requests\/supplemental-data$/, handler: (r, s) => {
    const ids = r.query.channel_ids;
    if (!ids?.length || ids.length > 25) return fail(400, 50035, "Expected 1 to 25 request channels.");
    return ok(ids.flatMap((id) => {
      const channel = s.channels.get(id);
      if (!channel || !isMessageRequest(channel)) return [];
      const message = s.messages.get(id)?.at(-1);
      return [{ channel_id: id, message_preview: message ? toRest(message) : null }];
    }));
  } },
  { method: "PUT", pattern: /^\/channels\/(\d+)\/recipients\/@me$/, handler: resolveRequest },
  { method: "DELETE", pattern: /^\/channels\/(\d+)\/recipients\/@me$/, handler: resolveRequest },
  { method: "GET", pattern: new RegExp(`^/channels/${C}/messages$`), handler: list },
  { method: "POST", pattern: new RegExp(`^/channels/${C}/messages$`), handler: (r) => postMessage(r.params[0], { ...r.body, content: String(r.body.content ?? "") }) },
  { method: "POST", pattern: new RegExp(`^/channels/${C}/greet$`), handler: greet },
  { method: "POST", pattern: /^\/attachments\/refresh-urls$/, handler: refreshAttachments },
  { method: "GET", pattern: new RegExp(`^/channels/${C}/messages/${C}/reactions/([^/]+)$`), handler: reactionUsers },
  { method: "GET", pattern: new RegExp(`^/channels/${C}/messages/pins$`), handler: pins },
  { method: "PUT", pattern: new RegExp(`^/channels/${C}/messages/pins/${C}$`), handler: (r, s) => setPinned(s, r.params[0], r.params[1], true) },
  { method: "DELETE", pattern: new RegExp(`^/channels/${C}/messages/pins/${C}$`), handler: (r, s) => setPinned(s, r.params[0], r.params[1], false) },
  { method: "PUT", pattern: new RegExp(`^/channels/${C}/pins/${C}$`), handler: (r, s) => setPinned(s, r.params[0], r.params[1], true) },
  { method: "DELETE", pattern: new RegExp(`^/channels/${C}/pins/${C}$`), handler: (r, s) => setPinned(s, r.params[0], r.params[1], false) },
  { method: "GET", pattern: new RegExp(`^/channels/${C}/messages/${C}/interaction-data$`), handler: (r, s) => {
    const name = findMessage(s, r.params[0], r.params[1])?.interaction?.name;
    return name ? ok({ type: 1, name, options: [{ type: 6, name: "member", value: ME.id }, { type: 3, name: "region", value: "eu" }, { type: 11, name: "log", value: "0" }],
      application_command: { name, options: [{ name: "member" }, { name: "region", choices: [{ name: "Europe", value: "eu" }] }, { name: "log" }] } }) : notFound("Message");
  } },
  { method: "GET", pattern: new RegExp(`^/channels/${C}/messages/${C}$`), handler: (r, s) => { const m = findMessage(s, r.params[0], r.params[1]); return m != null ? ok(toRest(m)) : notFound("Message"); } },
  { method: "POST", pattern: new RegExp(`^/channels/${C}/messages/${C}/crosspost$`), handler: crosspost },
  { method: "PATCH", pattern: new RegExp(`^/channels/${C}/messages/${C}$`), handler: edit },
  { method: "DELETE", pattern: new RegExp(`^/channels/${C}/messages/${C}$`), handler: remove },
  {
    method: "PUT",
    pattern: new RegExp(`^/channels/${C}/messages/${C}/reactions/([^/]+)/@me$`),
    handler: (r, s) => (react(s, r.params[0], r.params[1], parseEmoji(r.params[2]), q1(r, "type") === "1", true) ? noContent() : notFound("Message")),
  },
  {
    method: "DELETE",
    pattern: new RegExp(`^/channels/${C}/messages/${C}/reactions/([^/]+)/(?:([01])/)?(@me|\\d+)$`),
    handler: removeReactor,
  },
  {
    method: "DELETE",
    pattern: new RegExp(`^/channels/${C}/messages/${C}/reactions(?:/([^/]+))?$`),
    handler: clearReactions,
  },
  { method: "POST", pattern: new RegExp(`^/channels/${C}/typing$`), handler: () => noContent() },
  { method: "GET", pattern: /^\/users\/@me\/mentions$/, handler: mentions },
  { method: "DELETE", pattern: /^\/users\/@me\/mentions\/(\d+)$/, handler: (r, s) => {
    s.dismissedMentions.add(r.params[0]);
    return noContent();
  } },
];
