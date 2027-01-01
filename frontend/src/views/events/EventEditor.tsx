import { useId, useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { cancelEvent, changeOccurrence, eventLocations } from "@/stores/actions/events";
import type { Occurrence } from "@/stores/eventRecurrence";
import type { ScheduledEvent } from "@/stores/events";
import { localTime } from "@/utils/dates";
import { openModal } from "@/views/menus/shared";
import { InlineNotice } from "@/views/settings/ui";
import { EventSchedule } from "./EventSchedule";
import { EventWizard } from "./EventWizard";

type EditorProps = {
  guildId: string; event?: ScheduledEvent; date?: Occurrence; locations: (Channel | null)[]; onClose: () => void; onSave: (id: string) => void;
};

export function EventEditor({ event, date, ...props }: EditorProps) {
  return event && date ? <DateEditor event={event} date={date} {...props} /> : <EventWizard event={event} {...props} />;
}

export function openEventCreator(guildId: string) {
  openModal((close) => <EventWizard guildId={guildId} locations={eventLocations(guildId)} onClose={close} onSave={close} />);
}

function DateEditor({ guildId, event, date, onClose, onSave }: EditorProps & { event: ScheduledEvent; date: Occurrence }) {
  const formId = useId();
  const [draft, setDraft] = useState(() => ({ start: localTime(date.start), end: date.end ? localTime(date.end) : "" }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unchanged = draft.start === localTime(date.start) && draft.end === (date.end ? localTime(date.end) : "");
  const disabled = busy || !draft.start || unchanged;
  async function submit() {
    if (disabled) return;
    setBusy(true);
    try {
      await changeOccurrence(guildId, event.id, date.id, draft);
      onSave(event.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("+gWbn7"));
      setBusy(false);
    }
  }
  return <Modal title={t("wmVmXN")} onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button form={formId} type="submit" disabled={disabled} submitting={busy}>{t("e5VEcE")}</Button>
  </>}>
    <form id={formId} className="events-stack" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <EventSchedule draft={draft} busy={busy} singleDate endRequired={!!date.end} update={({ start, end }) => {
        setError("");
        setDraft((current) => ({ start: start ?? current.start, end: end ?? current.end }));
      }} />
      {error && <Text role="alert" variant="body-xs/normal" color="text-feedback-critical">{error}</Text>}
    </form>
  </Modal>;
}

export function CancelEvent({ event, date, onClose, onCanceled }: {
  event: ScheduledEvent; date?: Occurrence; onClose: () => void; onCanceled: () => void;
}) {
  const series = event.recurrence_rule && !date;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function cancel() {
    setBusy(true);
    setError("");
    try {
      if (date) await changeOccurrence(event.guild_id, event.id, date.id, "cancel");
      else await cancelEvent(event.guild_id, event.id);
      onCanceled();
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : t("+gWbn7"));
    }
  }
  return <Modal size="small" title={t("R5bpin")} subtitle={t("v2GWNQ")} onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("oEAioF")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void cancel()}>{t(series ? "8ZsNv5" : "B9sJLX")}</Button>
  </>}>
    {error && <InlineNotice type="critical" role="alert">{error}</InlineNotice>}
    {series && <Text>{tx("ZcpcyO")}</Text>}
  </Modal>;
}
