import { useMemo, useState } from "react";
import { Button, Field, Modal, Select, Text, useFieldIds } from "@/components/common";
import { getLocale, t } from "@/i18n";
import { localInstant, localTime, TIMESTAMP_STYLES } from "@/utils/dates";
import { useExperimentBucket } from "@/stores/experiments";
import { DateField, TimeField } from "@/views/events/DateTimeFields";
import { openModal } from "@/views/menus/shared";
import "./schedule.css";

const formats = ["F", "f", "D", "S", "s", "d", "T", "t", "R"];
export const useTimestampEditor = () => useExperimentBucket("2026-10-timestamp-editor") === 1;

interface EditorOptions {
  timestamp: string;
  format?: string;
  inserting: boolean;
  onSave(text: string): void;
}

function zoneName(date: Date) {
  const parts = new Intl.DateTimeFormat(getLocale(), { timeZoneName: "longGeneric" }).formatToParts(date);
  return parts.find((part) => part.type === "timeZoneName")?.value ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function offset(date: Date) {
  const minutes = -date.getTimezoneOffset(), size = Math.abs(minutes);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${minutes < 0 ? "-" : "+"}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
}

function TimestampDialog({ timestamp, format: initial, inserting, onSave, close }: EditorOptions & { close(): void }) {
  const start = Number(timestamp) * 1000;
  const [day, setDay] = useState(() => localTime(start).slice(0, 10));
  const [time, setTime] = useState(() => localTime(start).slice(11));
  const [seconds, setSeconds] = useState(() => new Date(start).getSeconds());
  const [format, setFormat] = useState(initial ?? "f");
  const field = useFieldIds();
  const exact = format === "S" || format === "T";
  const instant = localInstant(`${day}T${time}`);
  const ms = instant == null ? NaN : Date.parse(instant) + seconds * 1000;
  const valid = Number.isFinite(ms);
  const shown = new Date(valid ? ms : start);
  const options = useMemo(() => formats.map((value) => ({ value, label: TIMESTAMP_STYLES[value](shown) })), [shown.getTime()]);
  return <Modal title={t(inserting ? "KC3qmW" : "y2BeR8")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!valid} onClick={() => { onSave(`<t:${Math.floor(ms / 1000)}:${format}>`); close(); }}>{t("R3BPH+")}</Button>
  </>}>
    <div className="scheduleFields">
      <DateField label={t("pSZKvM")} required value={day} onChange={setDay} />
      <TimeField label={t("GOmEb8")} required interval={30} seconds={exact}
        value={exact ? `${time}:${String(seconds).padStart(2, "0")}` : time}
        onChange={(next) => { setTime(next.slice(0, 5)); if (exact) setSeconds(Number(next.slice(6, 8)) || 0); }} />
    </div>
    <Text variant="body-sm/normal" color="text-muted">{t("IamGW0", { zone: zoneName(shown), offset: offset(shown) })}</Text>
    <Field ids={field} label={t("BuFOwE")}><Select aria-label={t("BuFOwE")} options={options} value={format} onChange={setFormat} /></Field>
  </Modal>;
}

export function openTimestampEditor(options: EditorOptions) {
  openModal((close) => <TimestampDialog {...options} close={close} />);
}
