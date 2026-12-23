import { ChannelType, type Channel, type ChannelSafetyWarning } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { isHistoryMessage } from "@/views/chat/constants";
import { getChannel, isMessageRequest, isSystemDM, putChannel } from "../channel";
import { getUserExperimentBucket, useExperimentStore } from "../experiments";
import { useLurkingStore } from "../lurking";
import { getChannelMessages } from "../message";
import { isBlocked, isIgnored } from "../relationship";
import { getSelectedChannelId, getSelectedGuildId } from "../selected";
import { getCurrentUser, getUser, useUserStore } from "../user";
import { queueGuildSettings } from "../userGuildSettings";
import { setting } from "../userSettings";
import { ignoreUser, unignoreUser } from "./people";
import { privatePanelSession } from "./privatePanelSession";
import { blockUser, removeRelationship } from "./relationships";

const prescan = murmurhash3("2026-04-inappropriate-conversations-prescan");
const defaultOn = murmurhash3("2026-04-inappropriate-conversations-default-on");
const Stranger = 1, Takeover = 2, Conversation = 3, StolenAccount = 4;
export const hintDuration = 5000;

export function showSafetySetting() {
  return getCurrentUser()?.nsfw_allowed === false && getUserExperimentBucket(prescan) === 1 && getUserExperimentBucket(defaultOn) !== 1;
}

export function useSafetySetting() {
  useUserStore(showSafetySetting);
  return useExperimentStore(showSafetySetting);
}

export type Warning = ChannelSafetyWarning & { id: string };
export type SafetySurface = "takeover" | "banner" | "tools" | "nudge";
export interface Alerts {
  takeover?: Warning;
  banner?: Warning;
  tools?: Warning;
  nudge?: Warning;
  initial?: boolean;
  next: number;
}

function identified(row: ChannelSafetyWarning): row is Warning {
  return typeof row.id === "string" && row.id !== "";
}

export function safetyAlerts(channel: Channel, now = Date.now(), pinnedTool?: string): Alerts {
  const alerts: Alerts = { next: Infinity };
  const rows = channel.safety_warnings;
  const user = getCurrentUser();
  if (!user || channel.type !== ChannelType.DM || channel.guild_id != null || isMessageRequest(channel) || !Array.isArray(rows)) return alerts;
  const teen = user.nsfw_allowed === false;
  const eligible = teen || !!(((user.flags ?? 0) | (user.public_flags ?? 0)) & 1);
  let stranger: Warning | undefined, stolen: Warning | undefined;
  let lastFirst: Warning | undefined, second: Warning | undefined, lastSecond: Warning | undefined;
  let tierOne = 0, tierTwo = 0;
  let dismissedFirst = false, dismissedSecond = false, lastDismissed = 0, firstDismissed = Infinity, toolDismissed = 0;
  for (const row of rows) {
    if (!row) continue;
    if (row.type === Takeover) tierOne++;
    if (row.type === Conversation) tierTwo++;
    if (!identified(row)) continue;
    const alert = row;
    if (alert.dismiss_timestamp != null) {
      if (row.type !== Takeover && row.type !== Conversation) continue;
      if (row.type === Takeover) dismissedFirst = true;
      else dismissedSecond = true;
      const at = Date.parse(alert.dismiss_timestamp);
      if (!Number.isFinite(at) || at > now) continue;
      lastDismissed = Math.max(lastDismissed, at);
      firstDismissed = Math.min(firstDismissed, at);
      if (!alerts.tools || alert.id === pinnedTool || alerts.tools.id !== pinnedTool &&
          (alert.type < alerts.tools.type || alert.type === alerts.tools.type && at > toolDismissed)) {
        toolDismissed = at;
        alerts.tools = alert;
      }
      continue;
    }
    const expiry = alert.expiry == null ? Infinity : Date.parse(alert.expiry);
    if (!(expiry > now)) continue;
    alerts.next = Math.min(alerts.next, expiry);
    if (alert.type === Stranger) stranger ??= alert;
    if (alert.type === StolenAccount) stolen ??= alert;
    if (alert.type === Takeover) lastFirst = alert;
    if (alert.type === Conversation) { second ??= alert; lastSecond = alert; }
  }
  if (!tierOne && !tierTwo) {
    alerts.banner = eligible ? stranger ?? stolen : stolen;
    return alerts;
  }
  const enabled = setting("privacy", "inappropriateConversationWarnings") !== false;
  if (getUserExperimentBucket(prescan) !== 1 || !(eligible && enabled || teen && getUserExperimentBucket(defaultOn) === 1)) {
    alerts.tools = undefined;
    return alerts;
  }
  if (enabled && tierOne === 1) alerts.takeover = lastFirst;
  if (!tierOne && !dismissedSecond) alerts.banner = second;
  if (!alerts.tools) return alerts;
  const initialUntil = firstDismissed + hintDuration;
  if (now < initialUntil) {
    alerts.initial = true;
    alerts.next = Math.min(alerts.next, initialUntil);
  } else if (!tierOne || dismissedFirst) {
    const repeatAt = lastDismissed + (tierOne ? 1 : 12) * 3_600_000;
    if (now >= repeatAt) alerts.nudge = lastFirst ?? lastSecond;
    else if (lastFirst || lastSecond) alerts.next = Math.min(alerts.next, repeatAt);
  }
  return alerts;
}

export function dmSafetyRecipient(channel: Channel) {
  const id = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  if (!snowflake(id) || !snowflake(channel.id) || id === getCurrentUser()?.id || channel.type !== ChannelType.DM ||
    channel.guild_id != null || channel.application_id || isMessageRequest(channel) || isSystemDM(channel) ||
    (channel.recipient_ids && channel.recipient_ids.length !== 1) || (channel.recipients?.length &&
      (channel.recipients.length !== 1 || channel.recipients[0].id !== id))) return;
  const user = getUser(id) ?? channel.recipients?.[0];
  if (user && !user.bot) return user;
}

export function safetyMessage(channelId: string, sender: string) {
  const page = getChannelMessages(channelId);
  if (page.ready && !page.cached && !page.error && !page.hasMoreAfter) return page.messages.findLast(message =>
    message.channel_id === channelId && !message.guild_id && !message.webhook_id && message.author.id === sender &&
    snowflake(message.id) && isHistoryMessage(message));
}

export function reviewDMAlert(channelId: string, sender: string, surface: SafetySurface, alert: Warning, mounted: () => boolean) {
  const { currentUserId, authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  function current() {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    const channel = getChannel(channelId);
    if (!mounted() || !currentUserId || !authSession || user.currentUserId !== currentUserId || user.authSession !== authSession ||
      !gateway.connected || gateway.generation !== generation || gateway.sessionId !== sessionId ||
      getSelectedGuildId() != null || getSelectedChannelId() !== channelId || !channel || dmSafetyRecipient(channel)?.id !== sender) return false;
    const target = safetyAlerts(channel, Date.now(), surface === "tools" ? alert.id : undefined)[surface];
    return target?.id === alert.id && target.type === alert.type && target.expiry === alert.expiry && target.dismiss_timestamp === alert.dismiss_timestamp;
  }
  function check() {
    if (!current()) throw new DOMException("The selected safety alert changed", "AbortError");
  }
  function update(patch: Partial<Warning>) {
    if (!current()) return;
    const channel = getChannel(channelId);
    if (channel?.safety_warnings) putChannel({ ...channel, safety_warnings: channel.safety_warnings.map(w => w?.id === alert.id ? { ...w, ...patch } : w) });
  }
  const session = privatePanelSession(() => mounted() && getSelectedChannelId() === channelId && getSelectedGuildId() == null);
  let acknowledging = false;
  async function dismiss() {
    if (acknowledging || surface === "tools") return;
    check();
    acknowledging = true;
    try {
      await session.request("POST", `/channels/${channelId}/safety-warnings/ack`, { warning_ids: [alert.id] }, undefined, check);
      update({ dismiss_timestamp: new Date().toISOString() });
    } finally { acknowledging = false; }
  }
  function vote(value: 0 | 1) {
    check();
    update({ feedback_type: value });
  }
  async function falsePositive() {
    if (alert.type !== Conversation && alert.type !== Takeover) return;
    await session.request("POST", `/channels/${channelId}/safety-warning/report-false-positive`, undefined, undefined, check);
  }
  async function mute() {
    if (alert.type !== StolenAccount) return;
    check();
    await queueGuildSettings(null, () => ({ channel_overrides: { [channelId]: { muted: true } } }), patch =>
      session.request("PATCH", "/users/@me/guilds/@me/settings", patch, undefined, check));
  }
  function block(value: boolean) {
    check();
    if (value === isBlocked(sender)) throw new DOMException("The relationship changed", "AbortError");
    if (!value) return removeRelationship(sender, "InappropriateConversationModal-web", check);
    return blockUser(sender, surface === "takeover" ? "InappropriateConversationModal-web" : "SAFETY_WARNING_BANNER_WEB", check);
  }
  function ignore(value: boolean) {
    const verify = () => {
      check();
      if (isBlocked(sender) || value === isIgnored(sender)) throw new DOMException("The relationship changed", "AbortError");
    };
    verify();
    const location = alert.type === Stranger ? "web_stranger_danger_more" : "SafetyToolsActionSheet-web";
    return (value ? ignoreUser : unignoreUser)(sender, location, verify);
  }
  return { current, dismiss, vote, falsePositive, mute, block, ignore };
}
