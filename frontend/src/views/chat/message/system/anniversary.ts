import type { Channel, Message } from "@/discord/types";
import { AppService } from "@/platform/native";
import { useDataConsents } from "@/stores/actions/consent";
import { api, sendMessage } from "@/stores/actions/messages";
import { getChannel } from "@/stores/channel";
import { codedLinkSession } from "@/stores/codedLinks";
import { num, readJSON, writeJSON } from "@/stores/core";
import { emit } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { getChannelMessages, getMessage, receiveMessage } from "@/stores/message";
import { getRelationship, isFriend } from "@/stores/relationship";
import { getSelectedChannelId } from "@/stores/selected";
import { getCurrentUser, getCurrentUserId } from "@/stores/user";
import { setting } from "@/stores/userSettings";
import { validGif } from "@/utils/gif";
import { createNonce, snowflake } from "@/utils/snowflake";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { MessageFlags, MessageType } from "../../constants";
import { canForwardTo } from "../forwarding";
import { directFriendCandidate } from "./friendAcceptedCopy";

const day = 86_400_000;
const cooldown = 14 * day;
const key = (account: string) => `PremiumGiftingIntentStore:${account}`;
const local = new WeakMap<Message, { recipient: string; login: AbortSignal }>();
export const anniversaryEnabled = () => setting("notifications", "enableFriendAnniversaryNotifications") !== false;
export const dismissalVersion = () => num(setting("userContent", "lastGiftIntentDismissedAtMs"));

export function anniversaryYears(since: string | null | undefined, now: Date) {
  if (!since) return 0;
  const start = new Date(since);
  if (!(start < now)) return 0;
  for (const year of [now.getFullYear(), now.getFullYear() - 1, now.getFullYear() + 1]) {
    if (year <= start.getFullYear()) continue;
    const date = new Date(start);
    date.setFullYear(year);
    const distance = now.getTime() - date.getTime() + (date.getTimezoneOffset() - now.getTimezoneOffset()) * 60_000;
    if (Math.abs(Math.trunc(distance / day)) <= 7) return year - start.getFullYear();
  }
  return 0;
}

export function anniversaryCandidate(channel: Channel) {
  const consents = useDataConsents.getState();
  if (!consents.values?.personalization || consents.saving || !anniversaryEnabled() || hidePersonalInformation(useStreamerMode.getState()) ||
    !useLurkingStore.getState().connected || !canForwardTo(channel)) return;
  const user = directFriendCandidate(channel);
  if (!user || !isFriend(user.id)) return;
  const years = anniversaryYears(getRelationship(user.id)?.since, new Date());
  if (years) return { user, years };
}

interface Dismissal { target_id: string; dismissed_at_ms: string | number }
interface History { version: number; shown: Record<string, number> }
function history(account: string) {
  const stored = readJSON<History | null>(key(account), null);
  const shown: Record<string, number> = Object.create(null);
  const limit = Date.now() - cooldown;
  for (const [id, at] of Object.entries(stored?.shown ?? {})) {
    if (snowflake(id) && typeof at === "number" && at >= limit) shown[id] = at;
  }
  return { shown, version: num(stored?.version) };
}

function existing(channelId: string, recipient: string) {
  return getChannelMessages(channelId).ephemeral?.find((m) => local.get(m)?.recipient === recipient);
}

export function clearAnniversary(channelId: string, recipient: string) {
  const message = existing(channelId, recipient);
  if (message) emit("MESSAGE_DELETE", { id: message.id, channel_id: channelId });
}

async function reconcile(account: string, version: number, current: () => boolean) {
  let cache = history(account);
  if (cache.version < version) {
    const body = await api<{ dismissals?: Dismissal[] }>("GET", "/users/@me/gift-intent-dismissals");
    if (!current() || !Array.isArray(body?.dismissals)) return;
    cache = history(account);
    for (const row of body.dismissals) {
      const at = num(row?.dismissed_at_ms);
      if (!snowflake(row?.target_id) || !Number.isSafeInteger(at) || at <= 0) return;
      if (at >= Date.now() - cooldown) cache.shown[row.target_id] = Math.max(at, cache.shown[row.target_id] ?? 0);
    }
    cache.version = version;
    writeJSON(key(account), cache);
  }
  return cache;
}

export async function showAnniversary(channel: Channel, recipient: string, cancelled: () => boolean) {
  const account = getCurrentUserId(), login = codedLinkSession(), version = dismissalVersion();
  const { sessionId } = useLurkingStore.getState();
  const current = () => !cancelled() && !login.aborted && getCurrentUserId() === account && getSelectedChannelId() === channel.id &&
    sessionId === useLurkingStore.getState().sessionId && dismissalVersion() === version && anniversaryCandidate(channel)?.user.id === recipient;
  if (!account || !sessionId || !current()) return;
  const cache = await reconcile(account, version, current);
  if (!cache || !current()) return;
  const previous = existing(channel.id, recipient);
  if (previous) {
    if (cache.shown[recipient] > Date.parse(previous.timestamp)) clearAnniversary(channel.id, recipient);
    return;
  }
  if (cache.shown[recipient] || !await AppService.hasDMAffinity(account, sessionId, recipient) || !current()) return;
  const state = history(account);
  const list = getChannelMessages(channel.id);
  if (!list.ready || list.hasMoreAfter || state.shown[recipient] || existing(channel.id, recipient)) return;
  const now = Date.now();
  const message: Message = {
    id: createNonce(now), type: MessageType.GIFTING_PROMPT, flags: MessageFlags.EPHEMERAL, channel_id: channel.id,
    author: { id: "1", bot: true, username: "Gifting Prompt", discriminator: "0000", global_name: null, avatar: "gifting_prompt" },
    gifting_prompt: { giftIntentType: 1, recipientUserId: recipient, giftIntentSecondaryAction: "send_message" },
    timestamp: new Date(now).toISOString(), content: "", edited_timestamp: null, mentions: [], mention_roles: [],
    mention_everyone: false, attachments: [], embeds: [], tts: false, pinned: false,
  };
  local.set(message, { recipient, login });
  receiveMessage(message);
  if (getMessage(channel.id, message.id) === message) {
    state.shown[recipient] = now;
    writeJSON(key(account), state);
  }
}

export function currentAnniversary(message: Message) {
  const origin = local.get(message), channel = getChannel(message.channel_id);
  if (!origin || origin.login.aborted || !channel || getSelectedChannelId() !== channel.id || getMessage(channel.id, message.id) !== message) return;
  const data = anniversaryCandidate(channel);
  if (data?.user.id === origin.recipient) return data;
}

export function dismissAnniversary(message: Message) {
  const data = currentAnniversary(message);
  if (!data) return;
  void api("POST", "/users/@me/gift-intents/dismiss", { intent_type: 1, target_id: data.user.id }).catch(() => {
  });
}

export async function celebrate(channelId: string, text: string, gif: string, sentText: () => void, current: () => boolean) {
  if (!current() || !validGif(gif) || text.length > messageLengthLimit(getCurrentUser()?.premium_type)) return false;
  const options = { location: "gifting", optimistic: false };
  if (text.trim()) {
    if (!await sendMessage(channelId, text, options)) return false;
    sentText();
    if (!current()) return false;
  }
  return !!await sendMessage(channelId, gif, options);
}

export function sendCelebration(message: Message, text: string, gif: string, sentText: () => void, cancelled: () => boolean) {
  return celebrate(message.channel_id, text, gif, sentText, () => !cancelled() && !!currentAnniversary(message));
}
