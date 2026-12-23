import { useEffect, useRef, useState } from "react";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { InvitePreview } from "@/markdown/InvitePreview";
import { joinEventVenue, joinInvitedEvent, prepareEventInvite, visitEventGuild } from "@/markdown/eventInvite";
import type { Invite } from "@/stores/actions/guilds";
import { canViewEvent, loadEvents, setEventInterest } from "@/stores/actions/events";
import { getLocalVoiceState, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useChannel } from "@/stores/channel";
import { useChannelBarrier } from "@/stores/channelAccess";
import { useInviteEvent } from "@/stores/eventInvites";
import { Active, eventAttendance, External, getGuildEvent, Scheduled, useEventResponsesLoaded } from "@/stores/events";
import { isCurrentMessageInvite } from "@/stores/messageInvites";
import { getCurrentUserId, getUser, useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { chooseInvitedEventRSVP, openInvitedEventDetails } from "@/views/events/InvitedEventDetails";
import { openModal } from "@/views/menus/shared";
import { EventInviteCard } from "./EventInviteCard";

type Intent = "view" | "guild" | "location" | "join" | "rsvp";

export function EventInvitation({ invite, account }: { invite: Invite; account: string }) {
  const { event, target, date, member } = useInviteEvent(invite);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const responsesLoaded = useEventResponsesLoaded(member ? event?.guild_id : undefined);
  const canRead = member && !!event && canViewEvent(event);
  const needsRSVP = canRead && event?.status === Scheduled && !date?.canceled;
  const guildId = event?.guild_id;
  useEffect(() => {
    if (!needsRSVP || responsesLoaded || !guildId || account !== getCurrentUserId() || !isCurrentMessageInvite(invite)) return;
    let visible = true;
    setLoadError(undefined);
    void loadEvents(guildId).catch((error: unknown) => {
      if (visible) setLoadError(error instanceof Error ? error.message : t("+gWbn7"));
    });
    return () => { visible = false; };
  }, [invite, account, guildId, needsRSVP, responsesLoaded]);
  const working = useRef(false);
  const channel = useChannel(event?.channel_id);
  const creator = useUserStore(() => getUser(event?.creator_id ?? event?.creator?.id));
  const barrier = useChannelBarrier(channel, event?.guild_id ?? null);
  const call = useLiveVoice((state) => state.call);
  const sessionId = useVoiceSessionId();
  const connected = useVoiceStateStore(() => !!event && call?.phase === "connected" && call.channelId === event.channel_id &&
    getLocalVoiceState(event.guild_id)?.session_id === sessionId);
  if (!event || !target || !invite.guild) return null;
  const cached = member ? getGuildEvent(target.guildId, target.eventId) : undefined;
  const interested = cached ? eventAttendance(cached, date?.id).interested : false;
  const current = () => account === getCurrentUserId() && isCurrentMessageInvite(invite);
  async function run(intent: Intent) {
    if (working.current || !current() || !event || !target) return;
    if (!member) {
      openModal((close) => <InvitePreview code={invite.code} account={account} expectedInvite={invite} fromMessage
        eventIntent={intent === "join" ? "join" : "view"} close={close} />);
      return;
    }
    const desired = !interested;
    working.current = true;
    setBusy(true);
    try {
      const prepared = await prepareEventInvite({ invite, target, event, date, account, signal: new AbortController().signal, fromMessage: true });
      if (!prepared) return;
      if (intent === "view") openInvitedEventDetails(prepared, account);
      else if (intent === "guild") visitEventGuild(prepared);
      else if (intent === "location") joinEventVenue(prepared);
      else if (intent === "join") joinInvitedEvent(prepared, true);
      else {
        prepared.assertCurrent();
        const attendance = eventAttendance(prepared.event, prepared.date?.id);
        if (attendance.interested === desired) return;
        if (prepared.date && attendance.override == null) chooseInvitedEventRSVP(prepared, desired);
        else await setEventInterest(prepared.event.guild_id, prepared.event.id, desired, prepared.date?.id);
      }
    } catch (error) {
      if (current() && !(error instanceof DOMException && error.name === "AbortError")) {
        showToast(error instanceof Error ? error.message : t("+gWbn7"), { kind: "error" });
      }
    } finally { working.current = false; setBusy(false); }
  }
  const action = event.status === Active && event.entity_type !== External ? "join" : event.status === Scheduled ? "rsvp" : "view";
  const displayEvent = canRead && creator && !event.creator ? { ...event, creator } : event;
  return <EventInviteCard event={displayEvent} date={date} guild={invite.guild} channel={member && !barrier ? channel : undefined}
    member={member} interested={interested} connected={connected} busy={busy || needsRSVP && !responsesLoaded && !loadError}
    disabled={member && !canRead || needsRSVP && !responsesLoaded}
    actionTitle={loadError || (member && !canRead ? t("TVBCKZ") : undefined)} onOpen={() => void run("view")}
    onGuild={() => void run("guild")} onLocation={() => void run("location")} onAction={() => void run(action)} />;
}
