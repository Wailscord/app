import { useState } from "react";
import { Button } from "@/components/common";
import { ChannelType, type Channel, type Message, type VoiceState } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { HandRequestSpeakIcon, MicrophoneArrowRightIcon, StageIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { canViewEvent } from "@/stores/actions/events";
import { changeStageVoice } from "@/stores/actions/stage";
import { getLocalVoiceState, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { emit } from "@/stores/dispatcher";
import { Active, getGuildEvent, Stage, useGuildEvents } from "@/stores/events";
import { isLurkingGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useMember } from "@/stores/member";
import { getMessage } from "@/stores/message";
import { can } from "@/stores/permission";
import { getStage, stageRole, useStage } from "@/stores/stage";
import { getCurrentUserId } from "@/stores/user";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { displayName } from "@/utils/names";
import { Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { snowflake, timestampFromId } from "@/utils/snowflake";
import { EventCard, GuildEvents } from "@/views/events/GuildEvents";
import { openModal } from "@/views/menus/shared";
import { MessageType } from "../../constants";
import { Username } from "../Header";
import { SystemRow } from "./SystemRow";
import "./StageSystemMessage.css";

type Props = { message: Message; channel: Channel; compact: boolean };
type AccessoryProps = { message: Message; guildId: string };

function StageEvent({ message, guildId }: AccessoryProps) {
  const event = useGuildEvents(guildId).find((item) => item.status === Active && item.entity_type === Stage && item.channel_id === message.channel_id);
  const account = useAccess(() => event && event.name === message.content && canViewEvent(event) ? getCurrentUserId() : null);
  if (!event || !account) return null;
  const current = () => account === getCurrentUserId() && getGuildEvent(guildId, event.id) === event && canViewEvent(event);
  return <EventCard event={event} open={(occurrenceId, page) => {
    if (current()) openModal((dismiss) => <GuildEvents guildId={guildId} account={account} eventId={event.id}
      occurrenceId={occurrenceId} page={page} onClose={dismiss} />);
  }} close={() => { if (current()) navigate(channelPath(guildId, message.channel_id)); }} />;
}

function canInvite(guildId: string, channelId: string) {
  const channel = getChannel(channelId);
  return channel?.type === ChannelType.GUILD_STAGE_VOICE && channel.guild_id === guildId && !isLurkingGuild(guildId)
    && !channelBarrier(channel, guildId) && can(Permissions.CONNECT | STAGE_MODERATOR, channel);
}

const pendingHands = new Set<string>();

function RaisedHand({ message, guildId }: AccessoryProps) {
  const voice = useVoiceStateStore(() => getVoiceState(guildId, message.author.id));
  if (voice?.channel_id !== message.channel_id || stageRole(voice) !== "requested" || !voice.request_to_speak_timestamp
    || !snowflake(message.id) || timestampFromId(message.id) !== Date.parse(voice.request_to_speak_timestamp)) return null;
  return <InviteToSpeak message={message} guildId={guildId} voice={voice} />;
}

function InviteToSpeak({ message, guildId, voice }: AccessoryProps & { voice: VoiceState }) {
  const { channel_id: channelId, author, id } = message;
  const stage = useStage(channelId);
  const generation = useLurkingStore(() => useLurkingStore.getState().generation);
  useVoiceSessionId();
  const local = useVoiceStateStore(() => getLocalVoiceState(guildId));
  const allowed = useAccess(() => canInvite(guildId, channelId));
  const [busy, setBusy] = useState(false);
  if (!allowed || !stage || stage.guild_id !== guildId || local?.channel_id !== channelId || local.user_id === author.id
    || getMessage(channelId, id) !== message) return null;

  const current = () => generation === useLurkingStore.getState().generation && local === getLocalVoiceState(guildId)
    && stage === getStage(channelId) && canInvite(guildId, channelId) && getMessage(channelId, id) === message;
  const invite = async () => {
    if (pendingHands.has(id) || !current() || voice !== getVoiceState(guildId, author.id)) return;
    pendingHands.add(id);
    setBusy(true);
    try {
      await changeStageVoice(stage, voice, "invite");
      const latest = getVoiceState(guildId, author.id);
      if (current() && latest?.channel_id === channelId && latest.session_id === voice.session_id
        && latest.request_to_speak_timestamp === voice.request_to_speak_timestamp) {
        emit("MESSAGE_DELETE", { channel_id: channelId, id, local: true });
      }
    } catch (error) {
      if (current() && voice === getVoiceState(guildId, author.id) && !(error instanceof DOMException && error.name === "AbortError")) {
        showToast(error instanceof Error ? error.message : t("+XstB0"), { kind: "error" });
      }
    } finally {
      pendingHands.delete(id);
      setBusy(false);
    }
  };
  return <Button variant="secondary" icon={MicrophoneArrowRightIcon} submitting={busy} disabled={busy} onClick={invite}>{t("f0T7hI")}</Button>;
}

const rows = {
  [MessageType.STAGE_START]: ["Rv+TSM", StageIcon],
  [MessageType.STAGE_END]: ["zla/ux", StageIcon],
  [MessageType.STAGE_SPEAKER]: ["dKW5C+", MicrophoneArrowRightIcon],
  [MessageType.STAGE_RAISE_HAND]: ["tv2DNy", HandRequestSpeakIcon],
  [MessageType.STAGE_TOPIC]: ["Yy6vLs", StageIcon],
} as const;

export function StageSystemMessage({ message, channel, compact }: Props) {
  const guildId = channel.guild_id;
  const member = useMember(guildId, message.author.id);
  const row = rows[message.type as keyof typeof rows];
  if (!row) return null;
  const [key, Icon] = row;
  const start = message.type === MessageType.STAGE_START;
  const Accessory = start ? StageEvent : message.type === MessageType.STAGE_RAISE_HAND ? RaisedHand : null;
  const accessory = Accessory && guildId && channel.id === message.channel_id && (!message.guild_id || message.guild_id === guildId)
    ? <Accessory message={message} guildId={guildId} /> : null;
  return <SystemRow message={message} compact={compact} icon={<Icon size="md" color={start ? "var(--green-360)" : "var(--text-muted)"} />} accessory={accessory}>
    <span className="stageSystemMessage">{tx(key, { username: displayName(message.author, member), topic: message.content,
      usernameHook: (_children, key) => <Username key={key} user={message.author} channel={channel} /> })}</span>
  </SystemRow>;
}
