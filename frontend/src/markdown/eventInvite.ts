import { t } from "@/i18n";
import { channelPath, getRoute, navigate, navigateToGuild } from "@/router";
import { canViewEvent, loadEvents } from "@/stores/actions/events";
import { eventStage, sameEventDetails } from "@/stores/actions/eventLifecycle";
import { previewInvite, usableInvite, type Invite } from "@/stores/actions/guilds";
import { getLocalVoiceState, getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { openDiscoveryScreening } from "@/stores/actions/lurking";
import { onboardingRequired } from "@/stores/guildOnboarding";
import { useScreeningStore } from "@/stores/actions/memberScreening";
import { useChannelStore } from "@/stores/channel";
import { inviteEvent, type EventInviteTarget } from "@/stores/eventInvites";
import { occurrenceFor, type Occurrence } from "@/stores/eventRecurrence";
import { Active, External, getGuildEvent, Stage, type ScheduledEvent } from "@/stores/events";
import { getGuild, isJoinedGuild, useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getMember, useMemberStore } from "@/stores/member";
import { isCurrentMessageInvite } from "@/stores/messageInvites";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { waitForDestination } from "./inviteDestination";

export interface EventInviteSelection {
  invite: Invite;
  target: EventInviteTarget;
  event: ScheduledEvent;
  date?: Occurrence;
  account: string;
  signal: AbortSignal;
  fromMessage?: boolean;
}

export interface PreparedEventInvite {
  event: ScheduledEvent;
  date?: Occurrence;
  canonical: boolean;
  current(): boolean;
  assertCurrent(): void;
  followNavigation(): void;
}

function actualMember(guildId: string, account: string) {
  return isJoinedGuild(guildId) && (getMember(guildId, account) != null || getGuild(guildId)?.owner_id === account);
}

function inviteSession(selection: EventInviteSelection) {
  const { account, signal, invite, fromMessage } = selection;
  const { authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  let origin = getRoute();
  function current() {
    const gateway = useLurkingStore.getState();
    return !signal.aborted && getRoute() === origin && account === getCurrentUserId() && authSession &&
      authSession === useUserStore.getState().authSession && gateway.connected && generation === gateway.generation &&
      sessionId && sessionId === gateway.sessionId && usableInvite(invite) && (!fromMessage || isCurrentMessageInvite(invite));
  }
  return {
    current,
    assertCurrent() { if (!current()) throw new DOMException("The event invite changed", "AbortError"); },
    followNavigation() { origin = getRoute(); },
  };
}

function selectedDate(event: ScheduledEvent, before?: Occurrence) {
  if (!before) return;
  const date = occurrenceFor(event, before.id);
  if (!date || date.canceled !== before.canceled || date.start !== before.start || date.end !== before.end) throw new Error(t("Pj7Xrv"));
  return date;
}

export async function prepareEventInvite(selection: EventInviteSelection, accepted = false): Promise<PreparedEventInvite | undefined> {
  const lease = inviteSession(selection);
  lease.assertCurrent();
  const { target, account, signal } = selection;
  const fresh = accepted ? selection.invite : await previewInvite(selection.invite.code, selection.target.eventId);
  lease.assertCurrent();
  const metadata = inviteEvent(fresh, target);
  if (!metadata || !usableInvite(fresh) || !sameEventDetails(selection.event, metadata.event)) throw new Error(t("kux01N"));
  const screening = () => fresh.show_verification_form || getMember(target.guildId, account)?.pending ||
    (!isJoinedGuild(target.guildId) && useScreeningStore.getState().requests.has(target.guildId));
  const ready = () => !lease.current() || screening() || onboardingRequired(target.guildId) || actualMember(target.guildId, account) && canViewEvent(metadata.event);
  if (accepted && !ready()) await waitForDestination(ready, signal, useGuildStore, useMemberStore, useScreeningStore, useChannelStore);
  lease.assertCurrent();
  if (!fresh.show_verification_form && onboardingRequired(target.guildId)) {
    navigate(channelPath(target.guildId, target.channelId));
    return;
  }
  if (screening()) { openDiscoveryScreening(target.guildId, fresh.code); return; }
  if (!actualMember(target.guildId, account)) throw new Error(t("RW4lJz"));
  await loadEvents(target.guildId);
  lease.assertCurrent();
  if (onboardingRequired(target.guildId)) { navigateToGuild(target.guildId); return; }
  const cached = getGuildEvent(target.guildId, target.eventId);
  const found = cached ?? (metadata.event.status >= 3 ? metadata.event : undefined);
  if (!found || !canViewEvent(found) || !inviteEvent({ ...fresh, guild_scheduled_event: found }, target) ||
    !sameEventDetails(selection.event, found)) throw new Error(t("Pj7Xrv"));
  const event: ScheduledEvent = found;
  const date = selectedDate(event, selection.date);
  function current() {
    if (!lease.current() || !actualMember(target.guildId, account) || onboardingRequired(target.guildId) || !canViewEvent(event)) return false;
    const latest = getGuildEvent(target.guildId, target.eventId);
    if (cached && !latest || latest && (latest.status !== event.status || latest.entity_id !== event.entity_id || !sameEventDetails(event, latest))) return false;
    const now = date ? occurrenceFor(latest ?? event, date.id) : undefined;
    return !date || (!!now && now.canceled === date.canceled && now.start === date.start && now.end === date.end);
  }
  function assertCurrent() {
    if (!current()) throw new DOMException("The event invite changed", "AbortError");
  }
  return { event, date, canonical: !!cached, current, assertCurrent, followNavigation: lease.followNavigation };
}

function joinEventChannel(prepared: PreparedEventInvite, channelId: string, visit: boolean, stageId?: string) {
  const { event } = prepared;
  const request = voiceJoinRequest(channelId);
  const call = useLiveVoice.getState().call;
  const connected = call?.channelId === channelId && call.phase === "connected" &&
    getLocalVoiceState(event.guild_id)?.session_id === getVoiceSessionId();
  if (!request && !connected) throw new Error(t("TVBCKZ"));
  if (visit) {
    navigate(channelPath(event.guild_id, channelId));
    prepared.followNavigation();
  }
  if (request) joinVoiceShortcut(() => {
    if (!prepared.current()) return;
    if (stageId && eventStage(getGuildEvent(event.guild_id, event.id) ?? event)?.id !== stageId) return;
    return request();
  });
}

export function joinInvitedEvent(prepared: PreparedEventInvite, visit = false) {
  prepared.assertCurrent();
  const { event, date } = prepared;
  if (!prepared.canonical || date?.canceled || event.status !== Active || event.entity_type === External || !event.channel_id) throw new Error(t("Pj7Xrv"));
  const stage = event.entity_type === Stage ? eventStage(event) : undefined;
  if (event.entity_type === Stage && !stage) throw new Error(t("TVBCKZ"));
  joinEventChannel(prepared, event.channel_id, visit, stage?.id);
}

export function joinEventVenue(prepared: PreparedEventInvite) {
  prepared.assertCurrent();
  const { event } = prepared;
  if (event.entity_type === External || !event.channel_id) throw new Error(t("TVBCKZ"));
  joinEventChannel(prepared, event.channel_id, false);
}

export function visitEventGuild(prepared: PreparedEventInvite) {
  prepared.assertCurrent();
  if (prepared.event.status === Active && prepared.event.channel_id) navigate(channelPath(prepared.event.guild_id, prepared.event.channel_id));
  else navigateToGuild(prepared.event.guild_id);
  prepared.followNavigation();
}
