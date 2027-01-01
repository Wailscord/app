import { useEffect, useState } from "react";
import { Text, Tooltip, NewBadge } from "@/components/common";
import { CalendarIcon, ClockIcon } from "@/icons";
import { getLocale, t, tx } from "@/i18n";
import { currentOccurrenceId, repeatFor, type Occurrence } from "@/stores/eventRecurrence";
import { Active, Completed, External, Scheduled, type ScheduledEvent } from "@/stores/events";
import { calendarFormat, formatDate, fullTimestamp, isSameDay } from "@/utils/dates";
import { repeatDescription } from "./EventSchedule";

export function eventDateLabel(value: string) {
  const date = new Date(value), now = new Date();
  const days = (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000;
  const day = date.getDate();
  const ordinal = getLocale().startsWith("en") ? `${day}${day % 100 >= 11 && day % 100 <= 13 ? "th" : day % 10 === 1 ? "st" : day % 10 === 2 ? "nd" : day % 10 === 3 ? "rd" : "th"}` : String(day);
  return days >= 0 && days <= 1 ? calendarFormat(value) : formatDate(value, date.getFullYear() === now.getFullYear() ? `ddd MMM [${ordinal}] \u00b7 LT` : `ddd MMM [${ordinal}], YYYY \u00b7 LT`);
}

export function useEventClock(start: string, enabled: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setNow(Date.now());
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    const remaining = Date.parse(start) - now;
    const delay = remaining > 61 * 60_000 ? Math.min(remaining - 61 * 60_000, +midnight - now) : 60_000 - now % 60_000;
    const timer = document.hidden ? undefined : setTimeout(refresh, Math.max(1, delay));
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [start, enabled, now]);
  return now;
}

const endLabel = (start: string, end: string) =>
  isSameDay(Date.parse(start), Date.parse(end)) ? formatDate(end, "LT") : eventDateLabel(end);

export function eventRange(start: string, end?: string | null) {
  const from = eventDateLabel(start);
  return end ? t("tXbu7I", { start: from, end: endLabel(start, end) }) : from;
}

type Props = { event: ScheduledEvent; date?: Occurrence; repeats?: boolean; isNew?: boolean };

export function useEventTime({ event, date }: Props) {
  const start = date?.start ?? event.scheduled_start_time, end = date?.end ?? event.scheduled_end_time;
  const canceled = date?.canceled === true || event.status === 4;
  const past = !!date && Date.parse(date.start) < Date.parse(event.scheduled_start_time);
  const ended = !canceled && (past || event.status === Completed);
  const live = !canceled && !ended && event.status === Active && date?.id === currentOccurrenceId(event);
  const now = useEventClock(start, !canceled && !ended && !live);
  const minutes = Math.trunc((Date.parse(start) - now) / 60000);
  const soon = !canceled && !ended && !live && minutes <= 60;
  return { start, end, canceled, ended, live, soon, minutes };
}

export function EventTime({ event, date, repeats = false, isNew = false }: Props) {
  const { start, end, canceled, ended, live, soon, minutes } = useEventTime({ event, date });
  const repeat = repeats && repeatDescription(repeatFor(event.recurrence_rule), event.scheduled_start_time);
  const liveText = t(event.entity_type === External ? "IyZxjH" : "X2K3/4");
  const label = live ? end ? tx("vHYgJW", {
    start: liveText, startHook: (text, key) => <span key={key} className="events-live">{text}</span>, end: endLabel(start, end),
  }) : liveText : soon ? minutes > 0 ? t("PQlCWk", { minutes }) : t("WINqKV") : eventRange(start, end);
  const Icon = ended ? ClockIcon : CalendarIcon;
  const color = canceled ? "var(--text-feedback-critical)" : live ? "var(--text-feedback-positive)" : "var(--text-brand)";
  const line = <time className={repeat ? "events-time repeats" : "events-time"} dateTime={start} title={soon ? undefined : fullTimestamp(start)}>
    {isNew && event.status === Scheduled ? <NewBadge /> : <Icon size="custom" width={20} height={20} color={color} />}
    <span className="events-timeText">
      <Text tag="span" variant="body-sm/semibold" color={live && !end ? "text-feedback-positive" : soon ? "text-brand" : "text-default"}>{label}</Text>
      {repeat && <Text tag="span" color="text-default" variant="body-xs/normal">{repeat}</Text>}
    </span>
  </time>;
  return soon ? <Tooltip position="right" text={eventDateLabel(start)}>{line}</Tooltip> : line;
}
