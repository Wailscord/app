import { useEffect, useState } from "react";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { openInaccessibleLink } from "@/markdown/inaccessibleLink";
import { channelPath, getRoute, navigate, navigateToGuild } from "@/router";
import { eventStage } from "@/stores/actions/eventLifecycle";
import { setEventInterest } from "@/stores/actions/events";
import { loadLinkedCounts, loadLinkedResponses, useLinkedEvent, watchLinkedEvent } from "@/stores/actions/linkedEvents";
import { joinEventGuild } from "@/stores/actions/lurking";
import { DiscordAPIError } from "@/stores/actions/messages";
import { getLocalVoiceState, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { currentOccurrenceId, occurrenceFor } from "@/stores/eventRecurrence";
import { Active, eventAttendance, External, Stage, type ScheduledEvent } from "@/stores/events";
import { isJoinedGuild, useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useStageStore } from "@/stores/stage";
import { getCurrentUserId, getUser, useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { ScopePicker } from "@/views/events/EventActions";
import { GuildEvents } from "@/views/events/GuildEvents";
import { showJoinFailure } from "@/views/guilds/joinFailure";
import { openModal } from "@/views/menus/shared";
import type { EventLink } from "../message/markup";
import { EventInviteCard } from "./EventInviteCard";

const UNKNOWN_GUILD = 10004;

interface Props { link: EventLink; current: () => boolean }

function useEventDetails({ guildId, eventId, occurrenceId }: EventLink, loaded: boolean, member: boolean, current: () => boolean) {
  useEffect(() => loaded ? undefined : watchLinkedEvent(guildId, eventId, current), [guildId, eventId, loaded, current]);
  useEffect(() => {
    if (!loaded || !current()) return;
    void loadLinkedCounts(guildId, eventId, occurrenceId);
    if (member) loadLinkedResponses(guildId);
  }, [guildId, eventId, occurrenceId, loaded, member, current]);
}

function joinServer(guildId: string) {
  const { generation } = useLurkingStore.getState();
  void joinEventGuild(guildId).then(() => navigateToGuild(guildId)).catch((error: unknown) => {
    if (generation !== useLurkingStore.getState().generation || error instanceof DOMException && error.name === "AbortError") return;
    if (error instanceof DiscordAPIError && error.code === UNKNOWN_GUILD) openInaccessibleLink("channel");
    else if (!showJoinFailure(error)) showToast(t("+XstB0"), { kind: "error" });
  });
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
  const event = useLinkedEvent(guildId, eventId);
  const member = useAccess(() => isJoinedGuild(guildId));
  const guild = useGuild(guildId);
  const channel = useChannel(event?.channel_id);
  const creator = useUserStore(() => getUser(event?.creator_id));
  const stage = useStageStore(() => event?.entity_type === Stage ? eventStage(event) : undefined);
  const connected = useConnected(event);
  const joining = useLurkingStore((state) => state.pending.has(guildId));
  useEventDetails(link, !!event, member, current);
  const [busy, setBusy] = useState(false);
  const id = event?.recurrence_rule ? occurrenceId ?? currentOccurrenceId(event) : undefined;
  const date = event && id ? occurrenceFor(event, id) : undefined;
  if (!event || event.recurrence_rule && !date) return null;
  const { interested, override } = eventAttendance(event, date?.id);
  const live = event.status === Active && event.entity_type !== External;
  const closed = member && live && event.entity_type === Stage && !stage && !connected;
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
    if (!member) joinServer(guildId);
    else if (live) joinRoom(event, connected, current);
    else if (date && override == null) openModal((close) => <ScopePicker interested={interested} busy={false} onClose={close}
      choose={(single) => { close(); if (current()) void respond(single ? date.id : undefined); }} />);
    else void respond(date?.id);
  }
  return <EventInviteCard event={creator && !event.creator ? { ...event, creator } : event} date={date} guild={guild} channel={member ? channel : undefined} member={member}
    interested={interested} connected={connected} busy={busy || joining} disabled={closed} actionTitle={closed ? t("TVBCKZ") : undefined}
    onOpen={open} onGuild={() => { if (current()) visit(event); }} onLocation={() => { if (current()) joinRoom(event, connected, current); }} onAction={act} />;
}
