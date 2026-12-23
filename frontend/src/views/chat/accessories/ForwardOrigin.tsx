import { useCallback, useEffect } from "react";
import { Text } from "@/components/common";
import { originalMessage } from "@/extensions/useDisplayedMessage";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";
import { channelPath, getRoute, navigate } from "@/router";
import { previewForwardedMessage } from "@/stores/actions/lurking";
import { useBasicGuilds, watchBasicGuild } from "@/stores/basicGuilds";
import { getChannel, isInterviewChannel, isListedConversation, isModeratorReportChannel, isThread, useChannel } from "@/stores/channel";
import { canReadHistory, canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { getGuild, isUnavailable, useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getMember } from "@/stores/member";
import { getMessage, useMessage } from "@/stores/message";
import { getFriendNickname, isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, getUser, useUserStore } from "@/stores/user";
import { guildIconURL } from "@/utils/cdn";
import { shortCalendarTimestamp } from "@/utils/dates";
import { privateChannelName } from "@/utils/names";
import { snowflake, timestampFromId } from "@/utils/snowflake";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { messageRestriction } from "../restrictions";

function readable(channel: Channel) {
  if (!canReadHistory(channel) || isInterviewChannel(channel) || isModeratorReportChannel(channel)) return false;
  if (channel.guild_id) return !getMember(channel.guild_id, getCurrentUserId())?.pending;
  if (!isListedConversation(channel)) return false;
  for (const id of dmRecipientIds(channel)) if (isBlockedOrIgnored(id)) return false;
  return true;
}

function channelLabel(channel: Channel) {
  if (!channel.guild_id) {
    const users = Array.from(dmRecipientIds(channel)).flatMap((id) => getUser(id) ?? channel.recipients?.find((user) => user.id === id) ?? []);
    const name = privateChannelName(channel, users, getFriendNickname);
    return name && channel.type === ChannelType.DM ? `@${name}` : name;
  }
  if (!channel.name) return;
  if (isThread(channel)) return `"${channel.name}"`;
  switch (channel.type) {
    case ChannelType.GUILD_TEXT: case ChannelType.GUILD_ANNOUNCEMENT: case ChannelType.GUILD_FORUM:
    case ChannelType.GUILD_MEDIA: case ChannelType.GUILD_APP: return `#${channel.name}`;
    default: return channel.name;
  }
}

export function ForwardOrigin({ message }: { message: Message }) {
  const ref = message.message_reference;
  if (ref?.type !== 1 || !snowflake(ref.message_id) || !snowflake(ref.channel_id) ||
    ref.guild_id != null && !snowflake(ref.guild_id)) return null;
  return <Origin message={message} guildId={ref.guild_id} channelId={ref.channel_id} messageId={ref.message_id} />;
}

interface Props { message: Message; guildId?: string; channelId: string; messageId: string }
function Origin({ message, guildId, channelId, messageId }: Props) {
  const auth = useUserStore((s) => s.authSession);
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const busy = useLurkingStore((s) => !!guildId && (s.pending.has(guildId) || s.leaving.has(guildId)));
  const hidden = useStreamerMode(hidePersonalInformation);
  const parent = useMessage(message.channel_id, message.id);
  const target = useChannel(channelId);
  const guild = useGuild(guildId);
  const basic = useBasicGuilds((s) => guildId && !guild ? s.guilds.get(guildId) : undefined);
  const eligible = useCallback(() => {
    const gateway = useLurkingStore.getState();
    if (!auth || auth !== useUserStore.getState().authSession || !gateway.connected || generation !== gateway.generation ||
      messageRestriction(message) || hidePersonalInformation(useStreamerMode.getState())) return false;
    const receiving = getChannel(message.channel_id);
    if (!receiving || !readable(receiving) || (message.guild_id != null && receiving.guild_id !== message.guild_id)) return false;
    const source = getChannel(channelId);
    if (source && ((source.guild_id ?? null) !== (guildId ?? null) || !readable(source))) return false;
    if (!guildId) return !receiving.guild_id && !!source;
    return !isUnavailable(guildId) && (getGuild(guildId) ? canViewGuildContent(guildId) : !source);
  }, [auth, generation, message, guildId, channelId]);
  const current = useCallback(() => eligible() && getMessage(message.channel_id, message.id) === originalMessage(message), [eligible, message]);
  const allowed = useAccess(eligible);
  const unblocked = useRelationshipStore(eligible);
  const visible = allowed && unblocked && !hidden && parent === message;
  useEffect(() => {
    if (visible && guildId && !guild && basic === undefined) return watchBasicGuild(guildId, current);
  }, [visible, guildId, guild, basic, current]);
  const local = target && (getChannel(message.channel_id)?.guild_id ?? null) === (guildId ?? null);
  const label = () => visible && local ? channelLabel(target) : undefined;
  useRelationshipStore(label);
  const name = useUserStore(label);
  if (!visible) return null;
  const server = local ? undefined : guild ?? basic;
  const origin = name || server?.name;
  if (!origin) return null;
  const timestamp = shortCalendarTimestamp(timestampFromId(messageId));
  const route = getRoute();
  function jump() {
    if (busy || !current() || getRoute() !== route) return;
    if (guildId && !getGuild(guildId)) {
      if (!basic || useBasicGuilds.getState().guilds.get(guildId) !== basic) return;
      const valid = () => getRoute() === route && current();
      void previewForwardedMessage(guildId, channelId, messageId, valid).catch((error: unknown) => {
        if (valid() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("/YzI63"), { kind: "error" });
      });
    } else navigate(channelPath(guildId ?? null, channelId, messageId), { direct: true });
  }
  return <button className="forwardedOrigin wc-focus-ring" type="button" disabled={busy} onClick={jump}
    aria-label={t("+l04BN", { origin, timestamp })}>
    {server?.icon && <img width={16} height={16} src={guildIconURL(server, 16)} alt="" />}
    <Text tag="span" variant="body-sm/medium" color="none">{origin}{"  \u2022  "}{timestamp}</Text>
    <ChevronSmallRightIcon size="xxs" color="var(--text-muted)" />
  </button>;
}
