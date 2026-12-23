import { useLayoutEffect } from "react";
import { ConfirmModal, Text, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { activeChannelEvent, canEndEvent } from "@/stores/actions/eventLifecycle";
import { endStage, getVisibleStage } from "@/stores/actions/stage";
import { getLocalVoiceState, updateVoiceStatus, useVoiceStatusAction } from "@/stores/actions/voiceStatus";
import { getChannel, isVoiceChannel } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { useGuildEvents, type ScheduledEvent } from "@/stores/events";
import { useLurkingStore } from "@/stores/lurking";
import { can } from "@/stores/permission";
import { getRolePreview } from "@/stores/rolePreview";
import { getStage, useStage, type StageInstance } from "@/stores/stage";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { openVoiceChat } from "@/views/audio/callShortcuts";
import { useEntranceSound } from "@/views/audio/entranceSounds.ts";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { EventConfirmation } from "@/views/events/EventSession";
import { activateVoiceRow } from "@/views/guilds/voiceChannelEntry";
import { openVoiceStatus } from "@/views/guilds/VoiceStatus";
import { report } from "./notifications";
import { openModal } from "./shared";

function chatRoom(channel: Channel) {
  const room = getChannel(channel.id);
  if (room && room.type === channel.type && isVoiceChannel(room) && room.guild_id && room.guild_id === channel.guild_id &&
      !channelBarrier(room, room.guild_id) && can(Permissions.CONNECT, room)) return room;
}

type Ending = ScheduledEvent | StageInstance;

function ending(channel: Channel): Ending | undefined {
  if (!channel.guild_id || !isVoiceChannel(channel) || getRolePreview(channel.guild_id)) return;
  const event = activeChannelEvent(channel.id);
  if (event) return event.guild_id === channel.guild_id && canEndEvent(event) ? event : undefined;
  const stage = getStage(channel.id);
  if (stage?.guild_id === channel.guild_id && can(Permissions.CONNECT | STAGE_MODERATOR, channel)) {
    return getVisibleStage(channel.id, stage.id, getCurrentUserId() ?? undefined);
  }
}

function useEnding(channel?: Channel) {
  useGuildEvents(channel?.guild_id ?? "");
  useStage(channel?.id ?? "");
  return useAccess(() => channel && ending(channel));
}

function EndDialog({ channel, target, owner, close }: { channel: Channel; target: Ending; owner: object; close(): void }) {
  const active = useEnding(channel);
  const current = useUserStore((s) => s.authSession === owner);
  const connected = useLurkingStore((s) => s.connected);
  const valid = connected && current && active === target;
  useLayoutEffect(() => { if (!valid) close(); }, [valid, close]);
  if (!valid) return null;
  if ("entity_type" in target) return <EventConfirmation event={target} action="end" onClose={close} onSuccess={close}>
    <Text variant="body-md/semibold">{target.name}</Text>
  </EventConfirmation>;
  return <ConfirmModal title={t("gW9je1")} variant="danger" confirmText={t("saZaRb")} onClose={close}
    onConfirm={async () => {
      try {
        await endStage(target, () => {
          if (ending(channel) !== target) throw new Error(t("RW4lJz"));
        });
      } catch (error) { showToast(error instanceof Error ? error.message : t("+gWbn7"), { kind: "error" }); }
    }}>{t("mT7jwN")}</ConfirmModal>;
}

export function useChannelVoiceActions(channel?: Channel) {
  const owner = useUserStore((s) => s.authSession);
  const connected = useLurkingStore((s) => s.connected);
  const target = useEnding(channel);
  const chat = useAccess(() => channel && chatRoom(channel));
  const status = useVoiceStatusAction(channel?.id ?? "");
  const choice = useEntranceSound(channel?.guild_id ?? "0");
  const local = useVoiceStateStore(() => getLocalVoiceState(channel?.guild_id)?.channel_id);
  const active = useLiveVoice((s) => s.call?.channelId);
  const end: MenuEntry[] = [], items: MenuEntry[] = [];
  if (!owner || !connected || !channel || !isVoiceChannel(channel)) return { end, items };
  const current = () => owner === useUserStore.getState().authSession && useLurkingStore.getState().connected;
  if (target) {
    const event = "entity_type" in target;
    end.push({ type: "item", id: event ? "end-event" : "end-stage", label: t(event ? "qaYzPA" : "saZaRb"),
      color: event ? undefined : "danger", action: () => {
        if (current() && ending(channel) === target) openModal((close) => <EndDialog channel={channel} target={target} owner={owner} close={close} />);
      } });
  }
  if (choice && chat?.type === ChannelType.GUILD_VOICE && chat.id !== local && chat.id !== active) {
    items.push({ type: "item", id: "join-muted-custom-join-sound", label: t("saLMWc"), action: (event) => {
      if (event && current() && chatRoom(channel)) activateVoiceRow(chat, false, event.nativeEvent, true);
    } });
  }
  if (chat) items.push({ type: "item", id: "open-chat", label: t("ZXxLQg"), action: () => {
    const room = chatRoom(channel);
    if (room && current()) openVoiceChat(room);
  } });
  if (status === "set") items.push({ type: "item", id: "set-status", label: t("RBd5PW"), action: () => {
    if (current()) openVoiceStatus(channel.id);
  } });
  if (status === "clear") items.push({ type: "item", id: "clear-status", label: t("22CYiZ"), action: () => {
    if (current()) report(updateVoiceStatus(channel.id, { action: "clear" }));
  } });
  return { end, items };
}
