import { Button, Text } from "@/components/common";
import type { ChannelActivityTarget, MainActivityApplication } from "@/discord/mainActivity";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { PlayIcon } from "@/icons";
import { canLaunchMainActivity, type MainActivityLaunch } from "@/stores/actions/mainActivity";
import { openPrivateChannel } from "@/stores/actions/misc";
import { getChannel, useChannel } from "@/stores/channel";
import { appChannelTarget, channelActivityTarget, supportsActivityDM, useChannelActivity, voiceAppTarget } from "@/stores/channelActivity";
import { getGuild } from "@/stores/guild";
import { getSelectedChannelId } from "@/stores/selected";
import { getUser } from "@/stores/user";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { privateChannelName } from "@/utils/names";
import { useGuildVoiceJoin } from "@/views/audio/GuildVoiceJoin";
import { streamConnection } from "@/views/audio/liveVoice";

function voiceJoined(channel: Channel, launch: MainActivityLaunch) {
  const voice = getVoiceState(channel.guild_id, launch.accountId);
  return voice?.channel_id === channel.id && voice.session_id === launch.sessionId;
}

export async function resolveActivityTarget(launch: MainActivityLaunch, app: MainActivityApplication, check: () => void): Promise<ChannelActivityTarget | undefined> {
  const destination = launch.destination;
  if (!destination) return;
  const unavailable = new Error("This activity or channel has changed. Open the activity again.");
  const { botId } = destination;
  if (destination.guildSource) {
    const { guildId, channelId } = destination;
    const target = channelActivityTarget(app, channelId);
    if (!target || target.instanceId || getSelectedChannelId() !== channelId || !canLaunchMainActivity(app, destination)) throw unavailable;
    return { guildSource: true, guildId, channelId };
  }
  if (destination.appChannel || destination.voiceCallId != null) {
    const { channelId, voiceCallId } = destination;
    if (voiceCallId != null && (destination.appChannel || streamConnection(channelId)?.id !== voiceCallId)) throw unavailable;
    const room = voiceCallId != null ? voiceAppTarget(app, channelId, voiceCallId) : appChannelTarget(app, channelId);
    if (!room || room.guildId !== destination.guildId || botId || destination.instanceId) throw unavailable;
    return room;
  }
  if (!destination.channelId) {
    if (!botId || app.bot?.id !== botId || !await supportsActivityDM(app.id, botId)) throw unavailable;
    check();
    const id = await openPrivateChannel(botId, false);
    check();
    const channel = getChannel(id);
    const target = channelActivityTarget(app, id);
    if (!target || channel?.type !== ChannelType.DM || channel.recipient_ids?.[0] !== botId ||
      !(getUser(botId) ?? channel.recipients?.[0])?.bot) throw unavailable;
    return { ...target, botId };
  }
  const channel = getChannel(destination.channelId);
  const target = channelActivityTarget(app, destination.channelId);
  if (!channel || !target || target.instanceId !== destination.instanceId || target.guildId !== destination.guildId ||
    channel.type === ChannelType.GUILD_VOICE && !voiceJoined(channel, launch)) throw unavailable;
  return target;
}

export function ChannelDisclosure({ launch, app }: { launch: MainActivityLaunch; app: MainActivityApplication }) {
  const dest = launch.destination;
  const channel = useChannel(dest?.channelId);
  if (!dest) return null;
  const name = channel && (channel.guild_id ? `${getGuild(channel.guild_id)?.name ?? channel.guild_id} / ${channel.name}`
    : privateChannelName(channel, channel.recipients ?? []));
  if (dest.guildSource) return <Text>The app will receive the server ID ({dest.guildId}) and channel ID ({dest.channelId})
    for <bdi>{name}</bdi>. You won’t join a shared game.</Text>;
  if (dest.appChannel || dest.voiceCallId) return <Text>The app will receive the server and channel IDs for <bdi>{name}</bdi> ({dest.channelId}).</Text>;
  return <>
    <Text>{dest.channelId ? <>{dest.instanceId ? "Join" : "Start"} the activity in <bdi>{name}</bdi> ({dest.channelId}).</> :
      <>Open a direct message with the {app.name} bot ({dest.botId}) and play there.</>}</Text>
    <Text variant="body-sm/normal">Others in the channel can see you playing. The app receives the channel ID, server ID if applicable, and activity instance ID. Once authorized, it can see participants’ names, IDs and avatars.</Text>
  </>;
}

function JoinVoice({ channel }: { channel: Channel }) {
  return useGuildVoiceJoin(channel).button;
}

export function ActivityPlayButton({ launch, app, play }: { launch: MainActivityLaunch; app: MainActivityApplication; play(): void }) {
  const dest = launch.destination;
  const channel = useChannel(dest?.channelId);
  const voiceRequired = useVoiceStateStore(() => channel?.type === ChannelType.GUILD_VOICE && !voiceJoined(channel, launch));
  const frame = dest?.appChannel || dest?.voiceCallId;
  const { target, joined } = useChannelActivity(frame ? undefined : app, dest?.channelId);
  if (frame) return <Button icon={PlayIcon} onClick={play}>{t("PPYvuv")}</Button>;
  const unavailable = !!dest?.channelId && (!target || dest.guildId !== target.guildId || dest.instanceId !== target.instanceId);
  if (!dest?.guildSource && !unavailable && !joined && voiceRequired && channel) return <JoinVoice channel={channel} />;
  return <Button icon={PlayIcon} disabled={unavailable || joined} onClick={play}>
    {t(joined ? "DPfdsq" : dest?.instanceId ? "sqe0hj" : dest?.botId ? "JeK1Wg" : "RscU7I")}
  </Button>;
}
