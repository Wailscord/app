import { useEffect, useState } from "react";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { channelPath, getRoute, navigate, navigateToGuild } from "@/router";
import { eventStage } from "@/stores/actions/eventLifecycle";
import { loadEvents, setEventInterest, useVisibleEvent } from "@/stores/actions/events";
import { getLocalVoiceState, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useChannel } from "@/stores/channel";
import { currentOccurrenceId, occurrenceFor } from "@/stores/eventRecurrence";
import { Active, eventAttendance, External, Scheduled, Stage, useEventResponsesLoaded, type ScheduledEvent } from "@/stores/events";
import { useGuild } from "@/stores/guild";
import { useStageStore } from "@/stores/stage";
import { getCurrentUserId, getUser, useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { ScopePicker } from "@/views/events/EventActions";
import { GuildEvents } from "@/views/events/GuildEvents";
import { openModal } from "@/views/menus/shared";
import type { EventLink } from "../message/markup";
import { EventInviteCard } from "./EventInviteCard";

interface Props { link: EventLink; current: () => boolean }

function useResponses(event: ScheduledEvent | undefined, current: () => boolean) {
  const guildId = event?.status === Scheduled ? event.guild_id : undefined;
  const loaded = useEventResponsesLoaded(guildId);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!guildId || loaded || !current()) return;
    let visible = true;
    setError(undefined);
    void loadEvents(guildId).catch((reason: unknown) => {
      if (visible) setError(reason instanceof Error ? reason.message : t("+gWbn7"));
    });
    return () => { visible = false; };
  }, [guildId, loaded, current]);
  return { waiting: !!guildId && !loaded, error };
}

function useConnected(event: ScheduledEvent | undefined) {
  const call = useLiveVoice((state) => state.call);
  const session = useVoiceSessionId();
  return useVoiceStateStore(() => !!event?.channel_id && call?.phase === "connected" && call.channelId === event.channel_id &&
    getLocalVoiceState(event.guild_id)?.session_id === session);
}

function visit(event: ScheduledEvent) {
  if (event.status === Active && event.channel_id) navigate(channelPath(event.guild_id, event.channel_id));
  else navigateToGuild(event.guild_id);
}

function joinRoom(event: ScheduledEvent, connected: boolean, current: () => boolean) {
  if (!event.channel_id) return;
  const request = connected ? undefined : voiceJoinRequest(event.channel_id);
  navigate(channelPath(event.guild_id, event.channel_id));
  const origin = getRoute();
  if (request) joinVoiceShortcut(() => getRoute() === origin && current() ? request() : undefined);
}

export function EventLinkEmbed({ link, current }: Props) {
  const { guildId, eventId, occurrenceId } = link;
  const event = useVisibleEvent(guildId, eventId);
  const guild = useGuild(guildId);
  const channel = useChannel(event?.channel_id);
  const creator = useUserStore(() => getUser(event?.creator_id));
  const stage = useStageStore(() => event?.entity_type === Stage ? eventStage(event) : undefined);
  const connected = useConnected(event);
  const { waiting, error } = useResponses(event, current);
  const [busy, setBusy] = useState(false);
  const id = event?.recurrence_rule ? occurrenceId ?? currentOccurrenceId(event) : undefined;
  const date = event && id ? occurrenceFor(event, id) : undefined;
  if (!event || !guild || event.recurrence_rule && !date) return null;
  const { interested, override } = eventAttendance(event, date?.id);
  const live = event.status === Active && event.entity_type !== External;
  const closed = live && event.entity_type === Stage && !stage && !connected;
  async function respond(occurrence?: string) {
    setBusy(true);
    try { await setEventInterest(guildId, eventId, !interested, occurrence); }
    catch (reason) { showToast(reason instanceof Error ? reason.message : t("+gWbn7"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  function open() {
    const account = getCurrentUserId();
    if (account && current()) openModal((close) => <GuildEvents guildId={guildId} eventId={eventId} occurrenceId={date?.id} account={account} onClose={close} />);
  }
  function act() {
    if (!event || !current()) return;
    if (live) joinRoom(event, connected, current);
    else if (date && override == null) openModal((close) => <ScopePicker interested={interested} busy={false} onClose={close}
      choose={(single) => { close(); if (current()) void respond(single ? date.id : undefined); }} />);
    else void respond(date?.id);
  }
  return <EventInviteCard event={creator && !event.creator ? { ...event, creator } : event} date={date} guild={guild} channel={channel} member
    interested={interested} connected={connected} busy={busy || waiting && !error} disabled={waiting || closed} actionTitle={error || (closed ? t("TVBCKZ") : undefined)}
    onOpen={open} onGuild={() => { if (current()) visit(event); }} onLocation={() => { if (current()) joinRoom(event, connected, current); }} onAction={act} />;
}
