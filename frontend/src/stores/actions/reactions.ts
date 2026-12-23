import { ChannelType, type Emoji, type Message, type Reaction, type User } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { getChannel, isArchivedThread, isSystemDM } from "../channel";
import { canInteractInThread } from "../channelAccess";
import { batch } from "../core";
import { emit, on } from "../dispatcher";
import { getMessage } from "../message";
import { sameEmoji } from "../messageList";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUser, getCurrentUserId, upsertUsers } from "../user";
import { archiveThread } from "./channels";
import { interactionAccess } from "./chat";
import { api, requestInSession } from "./messages";

export type ReactionLocation = "Message" | "Message Inline Button" | "Message Reaction Picker" | "Message Hover Bar" | "Message Context Menu" | "Forum Toolbar";

export class ReactionConflict extends Error {
  constructor() { super(t("psMorl")); }
}

export function burstColor(reaction: Reaction) {
  const color = reaction.burst_colors?.[0];
  return typeof color === "string" && /^#[a-f\d]{6}$/i.test(color) ? color : "#f0b232";
}

export function canSuperReact(user: User | undefined) {
  return user?.premium_type === 1 || user?.premium_type === 2 || user?.premium_type === 3;
}

export function reactionPath(message: Message, emoji: Emoji) {
  const name = emoji.name ?? (emoji.id ? "_" : "");
  if (!snowflake(message.channel_id) || !snowflake(message.id) || (emoji.id != null && !snowflake(emoji.id)) ||
      typeof name !== "string" || !name.trim() || name.length > 128 || /[./\\:\x00-\x1f]/.test(name)) throw new Error(t("/YzI63"));
  const segment = encodeURIComponent(name) + (emoji.id == null ? "" : `:${emoji.id}`);
  return `/channels/${message.channel_id}/messages/${message.id}/reactions/${segment}`;
}

let writes = new Set<string>();
const pages = new Map<string, { message: Message; promise: Promise<User[]> }>();
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  writes = new Set();
  pages.clear();
});

export function reactionAccess(message: Message) {
  const access = interactionAccess(message);
  if (access !== "interact") return access;
  const channel = getChannel(message.channel_id);
  if (!channel) return null;
  if (getRolePreview(channel.guild_id) || isSystemDM(channel) || channel.type === ChannelType.MEDIA_THREAD) return "read";
  if (!canInteractInThread(channel)) return "read";
  return !channel.guild_id || can(Permissions.ADD_REACTIONS, channel) ? "create" : "update";
}

export async function fetchReactionUsers(message: Message, emoji: Emoji, burst: boolean, limit: 3 | 100, after?: string) {
  if (!reactionAccess(message) || (after != null && !snowflake(after))) throw new Error(t("/YzI63"));
  const path = reactionPath(message, emoji);
  const key = `${path}:${burst}:${limit}:${after ?? ""}`;
  const pending = pages.get(key);
  if (pending?.message === message) return pending.promise;
  const promise = readPage(message, path, burst, limit, after);
  pages.set(key, { message, promise });
  try { return await promise; }
  finally { if (pages.get(key)?.promise === promise) pages.delete(key); }
}

async function readPage(message: Message, path: string, burst: boolean, limit: number, after?: string) {
  const session = writes;
  const users = await api<User[]>("GET", path, undefined, {
    limit: [String(limit)], type: [burst ? "1" : "0"], ...(after && { after: [after] }),
  });
  if (session !== writes || !reactionAccess(message)) throw new Error(t("/YzI63"));
  if (!Array.isArray(users) || users.length > limit || users.some((user) => !snowflake(user?.id))) throw new Error(t("eAn6z2"));
  batch(() => upsertUsers(users));
  return users;
}

export async function setReaction(message: Message, emoji: Emoji, active = true, burst = false, location: ReactionLocation = "Message") {
  const path = reactionPath(message, emoji);
  const { channel_id, id } = message;
  const pending = writes;
  const current = getMessage(channel_id, id);
  const match = (m: Message) => m.reactions?.find((r) => sameEmoji(r.emoji, emoji));
  const existing = match(current ?? message);
  const requireAccess = () => {
    if (pending !== writes) throw new DOMException("The Discord session changed", "AbortError");
    const latest = getMessage(channel_id, id);
    const access = reactionAccess(latest ?? message);
    if (!access || access === "read" || (access === "update" && !existing) || (current && !latest) ||
        (active && burst && !canSuperReact(getCurrentUser()))) throw new Error(t("/YzI63"));
    if (active) {
      const reaction = latest ? match(latest) : existing;
      if (burst ? reaction?.me : reaction?.me_burst) throw new ReactionConflict();
    }
  };
  requireAccess();
  const key = `${channel_id}:${id}:${emoji.id ?? emoji.name}`;
  if (pending.has(key) || active === Boolean(burst ? existing?.me_burst : existing?.me)) return;
  const type = burst ? 1 : 0;
  const event = { channel_id, message_id: id, user_id: getCurrentUserId(), emoji, type, burst_colors: existing?.burst_colors };
  pending.add(key);
  try {
    emit(active ? "MESSAGE_REACTION_ADD" : "MESSAGE_REACTION_REMOVE", event);
    const thread = getChannel(channel_id);
    if (thread && isArchivedThread(thread)) await archiveThread(thread, false);
    const query: Record<string, string[]> = active ? { location: [location], type: [String(type)] } : { location: [location], burst: [String(burst)] };
    await requestInSession(active ? "PUT" : "DELETE", active ? `${path}/@me` : `${path}/${type}/@me`, undefined,
      query, undefined, undefined, requireAccess);
    if (pending !== writes) throw new DOMException("The Discord session changed", "AbortError");
  } catch (error) {
    if (pending === writes) emit(active ? "MESSAGE_REACTION_REMOVE" : "MESSAGE_REACTION_ADD", event);
    throw error;
  } finally {
    pending.delete(key);
  }
}
