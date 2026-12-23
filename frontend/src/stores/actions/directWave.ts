import { WELCOME_STICKERS } from "@/discord/greet";
import { ChannelType, RelationshipType, type Channel, type User } from "@/discord/types";
import { compareIds, createNonce, snowflake, timestampFromId } from "@/utils/snowflake";
import { isSystemMessage, MessageType } from "@/views/chat/constants";
import { directFriendCandidate } from "@/views/chat/message/system/friendAcceptedCopy";
import { getChannel, HAS_ONLY_SYSTEM_MESSAGES } from "../channel";
import { codedLinkSession } from "../codedLinks";
import { useLurkingStore } from "../lurking";
import { getMessage, useMessageStore, type ClientMessage } from "../message";
import { useReadStateStore } from "../readState";
import { getRelationship } from "../relationship";
import { currentUserInRestrictedHours, useRestrictedHours } from "../restrictedHours";
import { getCurrentUser, useUserStore } from "../user";
import { DiscordAPIError, sendMessage } from "./messages";

const waveAge = 21 * 86_400_000;
const unavailableFlags = (1 << 8) | (1 << 9) | (1 << 17) | (1 << 22);

export function directWaveWindow(channel: Channel) {
  if (channel.type !== ChannelType.DM || !snowflake(channel.id)) return;
  const created = timestampFromId(channel.id);
  const end = created + waveAge;
  const now = Date.now();
  if (now >= end) return;
  let start = created - waveAge + 1;
  const warnings = channel.safety_warnings;
  if (warnings != null) {
    if (!Array.isArray(warnings)) return;
    for (const warning of warnings) {
      if (typeof warning?.dismiss_timestamp === "string" && Date.parse(warning.dismiss_timestamp) <= now) continue;
      if (typeof warning?.expiry !== "string") return;
      start = Math.max(start, Date.parse(warning.expiry));
    }
  }
  if (start < end) return { start, end };
}

function historyAllowsWave(channel: Channel, account: string, recipient: string, retry?: ClientMessage) {
  const list = useMessageStore.getState().channels.get(channel.id);
  const read = useReadStateStore.getState().states.get(channel.id)?.lastMessageId;
  const last = compareIds(read, channel.last_message_id) > 0 ? read : channel.last_message_id;
  if ((last != null && !snowflake(last)) || list?.hasMoreAfter) return false;
  const needsAcceptance = last != null && !((channel.flags ?? 0) & HAS_ONLY_SYSTEM_MESSAGES);
  if (needsAcceptance && (list?.messages.length !== (retry ? 2 : 1) || list.hasMoreBefore)) return false;
  if (!list) return true;
  for (const message of list.messages) {
    if (message === retry) continue;
    if (message.channel_id !== channel.id || message.guild_id != null || message.webhook_id != null || message.state != null ||
      (message.author?.id !== account && message.author?.id !== recipient)) return false;
    if (message.type === MessageType.FRIEND_REQUEST_ACCEPTED) {
      if (needsAcceptance && message.id !== last) return false;
    } else if (needsAcceptance || message.author.id === account || !isSystemMessage(message.type)) return false;
  }
  return true;
}

interface Target {
  channelId: string;
  recipient: string;
  login: AbortSignal;
  sessionId: string;
}

const attempts = new WeakMap<NonNullable<ClientMessage["pendingSend"]>, Target>();
const sending = new Set<string>();

function current(target: Target) {
  const gateway = useLurkingStore.getState();
  return !target.login.aborted && gateway.connected && !!gateway.sessionId && gateway.sessionId === target.sessionId;
}

function eligible(target: Target, channel: Channel, retry?: ClientMessage) {
  if (!current(target) || getChannel(target.channelId) !== channel || channel.application_id != null ||
    ((channel.flags ?? 0) & unavailableFlags) || channel.recipients?.[0]?.bot || channel.recipients?.[0]?.system) return false;
  const me = getCurrentUser();
  if (!me || me.bot || me.system || !useUserStore.getState().authSession || useRestrictedHours.getState().active ||
    (me.restricted_schedule && currentUserInRestrictedHours())) return false;
  const user = directFriendCandidate(channel);
  if (!user || user.id !== target.recipient || !snowflake(user.id) || !user.username || /^deleted_user_[0-9a-f]{12}$/.test(user.username)) return false;
  const friend = getRelationship(user.id);
  if (friend?.type !== RelationshipType.FRIEND || friend.user_ignored || friend.is_spam_request ||
    (friend.user && (friend.user.id !== user.id || friend.user.bot || friend.user.system))) return false;
  const window = directWaveWindow(channel);
  return !!window && window.start <= Date.now() && historyAllowsWave(channel, me.id, user.id, retry);
}

export function canRetryDirectWave(message: ClientMessage) {
  const body = message.pendingSend;
  const target = body && attempts.get(body);
  const channel = getChannel(message.channel_id);
  return !!target && !!channel && message.state === "SEND_FAILED" && getMessage(message.channel_id, message.id) === message &&
    body.account_id === getCurrentUser()?.id && eligible(target, channel, message);
}

export function directWave(channel: Channel, user: User) {
  const id = channel.id;
  const target = { channelId: id, recipient: user.id, login: codedLinkSession(), sessionId: useLurkingStore.getState().sessionId };
  if (user.bot || user.system || !eligible(target, channel)) return;
  return async (open: (channelId: string) => void) => {
    if (sending.has(id) || !eligible(target, channel)) return;
    sending.add(id);
    try {
      open(id);
      if (!eligible(target, channel)) return;
      const nonce = createNonce();
      const result = sendMessage(id, "", { nonce, stickers: [WELCOME_STICKERS[0]], location: "send_wave" });
      const body = getMessage(id, nonce)?.pendingSend;
      if (body) attempts.set(body, target);
      await result;
    } catch (error) {
      if (current(target)) return error instanceof DiscordAPIError && error.status === 429 ? "Whhv4w" as const : "LdlH2M" as const;
    } finally {
      sending.delete(id);
    }
  };
}
