import { useId, useState } from "react";
import { Button, Clickable, Modal, Text, type MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { CalendarPlusIcon, CircleXIcon } from "@/icons";
import { t } from "@/i18n";
import { scheduleError, scheduleRange, setDraftTime, useScheduledMessages } from "@/stores/scheduledMessages";
import { useUserStore } from "@/stores/user";
import { localInstant, localTime } from "@/utils/dates";
import { DateField, TimeField } from "@/views/events/DateTimeFields";
import { openModal } from "@/views/menus/shared";
import "./schedule.css";

interface ScheduleOptions {
  value?: string;
  messageId?: string;
  onSubmit(timestamp: string): void | Promise<void>;
  onClear?(): void;
  onCancel?(): void;
}

export function scheduledToast(timestamp: string) {
  showToast(t("CvHu/j", { timestamp: Date.parse(timestamp) }), { kind: "success" });
}

function nextHour() {
  const { min } = scheduleRange();
  const date = new Date(min);
  date.setMinutes(0, 0, 0);
  if (date.getTime() < min) date.setHours(date.getHours() + 1);
  return date;
}

function ScheduleDialog({ value, messageId, onClear, onCancel, onSubmit, close }: ScheduleOptions & { close(): void }) {
  const formId = useId();
  const [initial] = useState(() => localTime(value ?? nextHour()));
  const [day, setDay] = useState(initial.slice(0, 10));
  const [time, setTime] = useState(initial.slice(11));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const range = scheduleRange(messageId);
  const instant = localInstant(`${day}T${time}`, value);
  const problem = scheduleError(instant, range);
  const cancel = () => {
    close();
    onCancel?.();
  };
  const submit = async () => {
    if (busy || !instant) return;
    const invalid = scheduleError(instant, scheduleRange(messageId));
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    const { records } = useScheduledMessages.getState();
    try {
      await onSubmit(instant);
      if (records === useScheduledMessages.getState().records && messageId) showToast(t("MXsMRk"), { kind: "success" });
      close();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(messageId ? t("slM6In", { error: message }) : message);
      setBusy(false);
    }
  };
  return <Modal title={t(messageId ? "jbdHj3" : "3+ii4F")} onClose={cancel} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClear ? () => { onClear(); close(); } : cancel}>{t(onClear ? "VkKicb" : "ETE/oC")}</Button>
    <Button type="submit" form={formId} submitting={busy} disabled={busy || !!problem}>{t(messageId ? "VZANAD" : "iQ1SwX")}</Button>
  </>}>
    <form id={formId} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="scheduleFields">
        <DateField label={t("pSZKvM")} required disabled={busy} min={localTime(range.min).slice(0, 10)} max={localTime(range.max).slice(0, 10)} value={day} onChange={(next) => { setDay(next); setError(""); }} />
        <TimeField label={t("GOmEb8")} required disabled={busy} value={time} onChange={(next) => { setTime(next); setError(""); }} error={problem} />
      </div>
      {error && !problem && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    </form>
  </Modal>;
}

export function openSchedule(options: ScheduleOptions) {
  const { users } = useUserStore.getState();
  openModal((close) => <ScheduleDialog {...options} close={close} onSubmit={(timestamp) => {
    if (users === useUserStore.getState().users) return options.onSubmit(timestamp);
  }} />);
}

function editTime(channelId: string, value?: string) {
  openSchedule({ value, onSubmit: (timestamp) => setDraftTime(channelId, timestamp) });
}

export function scheduleMenu(channelId: string): MenuEntry {
  const now = Date.now();
  const { min } = scheduleRange(undefined, now);
  const choice = (hour: number, monday = false): MenuEntry => {
    const date = new Date(now);
    date.setHours(hour, 0, 0, 0);
    const tomorrow = date.getTime() <= min;
    if (monday) date.setDate(date.getDate() + 8 - (date.getDay() || 7));
    else if (tomorrow) date.setDate(date.getDate() + 1);
    const label = monday ? "+P5MmK" : hour === 9 ? (tomorrow ? "tjIn9i" : "qINKo/") : (tomorrow ? "EMRZyS" : "qT6LjY");
    return { type: "item", id: label, label: t(label), action: () => setDraftTime(channelId, date.toISOString()) };
  };
  return {
    type: "item", id: "scheduled_message", icon: CalendarPlusIcon, label: t("3+ii4F"), action: () => editTime(channelId),
    children: [choice(9), choice(13), choice(9, true), { type: "separator" },
      { type: "item", id: "custom-time", label: t("stHooC"), action: () => editTime(channelId) }],
  };
}

export function ScheduleBar({ channelId, value }: { channelId: string; value: string }) {
  const description = useId();
  const timestamp = Date.parse(value);
  return <div className="replyBar scheduleBar">
    <Clickable className="replyText" aria-describedby={description} onClick={() => editTime(channelId, value)}>
      <Text tag="span" variant="body-sm/normal">
        {Number.isFinite(timestamp) ? t("MQcRX/", { timestamp }) : t("qNorwt")}
      </Text>
    </Clickable>
    <span id={description} className="hiddenVisually">{t("SBcdAN")}</span>
    <div className="replyActions">
      <Clickable className="replyClose" aria-label={t("cpT0Cq")} onClick={() => setDraftTime(channelId)}>
        <CircleXIcon size="md" color="currentColor" className="replyCloseIcon" />
      </Clickable>
    </div>
  </div>;
}
