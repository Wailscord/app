import { useEffect, useState } from "react";
import { CopyButton, Modal, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { joinInvitedEvent, prepareEventInvite, type PreparedEventInvite } from "@/markdown/eventInvite";
import type { Invite } from "@/stores/actions/guilds";
import type { EventInviteTarget } from "@/stores/eventInvites";
import { currentOccurrenceId, occurrenceFor } from "@/stores/eventRecurrence";
import type { ScheduledEvent } from "@/stores/events";
import { setEventInterest } from "@/stores/actions/events";
import { useAccess } from "@/stores/channelAccess";
import { eventLink, useEventVersion } from "@/stores/events";
import { useLurkingStore } from "@/stores/lurking";
import { openModal } from "@/views/menus/shared";
import { ScopePicker } from "./EventActions";
import { EventInfo, GuildEvents } from "./GuildEvents";

function usePreparedEvent(prepared: PreparedEventInvite, close: () => void) {
  useLurkingStore();
  useEventVersion();
  const valid = useAccess(prepared.current);
  useEffect(() => { if (!valid) close(); }, [valid, close]);
  return valid;
}

function InvitedEventDetails({ prepared, close }: { prepared: PreparedEventInvite; close(): void }) {
  if (!usePreparedEvent(prepared, close)) return null;
  const { event, date } = prepared;
  return <Modal title={event.name} onClose={close} footer={<CopyButton variant="secondary" text={eventLink(event.guild_id, event.id, date?.id)} label={t("9o+VKx")} />}>
    <div className="events-stack">
      <Text color="muted">{t(date?.canceled || event.status === 4 ? "fyBVRm" : "Pj7Xrv")}</Text>
      <EventInfo event={event} date={date} details />
    </div>
  </Modal>;
}

export function openInvitedEventDetails(prepared: PreparedEventInvite, account: string) {
  prepared.assertCurrent();
  const { event, date } = prepared;
  if (prepared.canonical && event.status < 3) {
    openModal((close) => <GuildEvents guildId={event.guild_id} eventId={event.id} occurrenceId={date?.id} account={account} onClose={close} />);
  } else openModal((close) => <InvitedEventDetails prepared={prepared} close={close} />);
}

function InviteRSVPScope({ prepared, desired, close }: { prepared: PreparedEventInvite; desired: boolean; close(): void }) {
  const [busy, setBusy] = useState(false);
  const valid = usePreparedEvent(prepared, close);
  if (!valid) return null;
  async function choose(single: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      prepared.assertCurrent();
      await setEventInterest(prepared.event.guild_id, prepared.event.id, desired, single ? prepared.date?.id : undefined);
      if (prepared.current()) close();
    } catch (error) {
      if (prepared.current()) showToast(error instanceof Error ? error.message : t("+gWbn7"), { kind: "error" });
    } finally { setBusy(false); }
  }
  return <ScopePicker interested={!desired} busy={busy} onClose={close} choose={(single) => void choose(single)} />;
}

export function chooseInvitedEventRSVP(prepared: PreparedEventInvite, desired: boolean) {
  prepared.assertCurrent();
  openModal((close) => <InviteRSVPScope prepared={prepared} desired={desired} close={close} />);
}

export async function openAcceptedEventDetails(invite: Invite, source: { target: EventInviteTarget; event: ScheduledEvent },
  account: string, signal: AbortSignal, join: boolean) {
  const id = currentOccurrenceId(source.event);
  const date = id ? occurrenceFor(source.event, id) : undefined;
  const prepared = await prepareEventInvite({ invite, ...source, date, account, signal }, true);
  if (!prepared) return;
  if (join) joinInvitedEvent(prepared, true);
  else openInvitedEventDetails(prepared, account);
}
