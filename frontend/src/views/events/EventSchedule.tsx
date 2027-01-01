import { Select, type SelectOption } from "@/components/common";
import { getLocale, t } from "@/i18n";
import type { EventDraft } from "@/stores/actions/events";
import type { Repeat } from "@/stores/eventRecurrence";
import { useCurrentUser } from "@/stores/user";
import { formatDate, localTime } from "@/utils/dates";
import { ControlField } from "@/views/guilds/settings/fields";
import { DateField, TimeField } from "./DateTimeFields";

const hour = 3600000;

function repeatLabel(repeat: Repeat, date: Date, summary = false) {
  const weekday = formatDate(date, "dddd");
  switch (repeat) {
    case "weekly": return t(summary ? "xQM9X0" : "B8/yfp", { weekday });
    case "biweekly": return t(summary ? "RYscac" : "z+aIuX", { weekday });
    case "monthly": return t(summary ? "4ZN9Ap" : "mjOEBk", { weekday, nth: Math.ceil(date.getDate() / 7) });
    case "yearly": return t(summary ? "rXUS+j" : "5DFcVl", { date: date.toLocaleString(getLocale(), { month: "short", day: "2-digit" }) });
    case "daily": return t(summary ? "/i8N++" : "JX8E1E");
    case "weekdays": return t(summary ? "2BX6bC" : "jYR/MY");
    case "weekends": return t(summary ? "IEi+Rw" : "hRpynV");
    case "none": return t("0bK0B1");
  }
}

export function repeatDescription(repeat: Repeat, start: string) {
  if (repeat !== "none") return repeatLabel(repeat, new Date(start), true);
}

function frequencyOptions(date: Date, staff: boolean, selected: Repeat) {
  const choices: Repeat[] = ["none", "weekly", "biweekly", "monthly", "yearly", "daily"];
  if (date.getDay() % 6 !== 0) choices.push("weekdays");
  else if (staff || selected === "weekends") choices.push("weekends");
  return choices.map((value): SelectOption<Repeat> => ({ value, label: repeatLabel(value, date) }));
}

type DraftTime = Pick<EventDraft, "start" | "end" | "repeat">;
type Props = {
  draft: DraftTime;
  busy: boolean;
  endRequired: boolean;
  singleDate?: boolean;
  startLocked?: boolean;
  update(patch: Partial<DraftTime>): void;
};

export function EventSchedule({ draft, busy, endRequired, singleDate, startLocked, update }: Props) {
  const me = useCurrentUser();
  const staff = ((me?.flags ?? me?.public_flags ?? 0) & 1) !== 0;
  const date = new Date(draft.start);
  const valid = Number.isFinite(date.getTime());
  const repeat = draft.repeat ?? "none";
  function changeStart(start: string) {
    const next = new Date(start);
    const patch: Partial<DraftTime> = { start };
    if (Date.parse(draft.end) < +next) patch.end = localTime(+next + hour);
    if (Number.isFinite(+next)) {
      const weekend = next.getDay() % 6 === 0;
      if ((repeat === "weekdays" && weekend) || (repeat === "weekends" && !weekend)) patch.repeat = "none";
    }
    update(patch);
  }
  const [startDay, startTime] = draft.start.split("T"), [endDay = startDay, endTime = startTime] = draft.end ? draft.end.split("T") : [];
  const limit = (days: number) => localTime(Date.now() + (days + (repeat === "none" ? 0 : 4 * 365)) * 24 * hour).slice(0, 10);
  const startLockedOrBusy = busy || startLocked;
  return <div>
    <div className="events-times">
      <DateField required label={t("kKOIwJ")} disabled={startLockedOrBusy} value={startDay} min={localTime(Date.now()).slice(0, 10)} max={limit(365)}
        onChange={(day) => changeStart(`${day}T${startTime}`)} />
      <TimeField required label={t("6dGmCD")} disabled={startLockedOrBusy} value={startTime} onChange={(time) => changeStart(`${startDay}T${time}`)} />
    </div>
    {endRequired && <div className="events-times">
      <DateField required label={t("CTLgZJ")} disabled={busy} value={endDay} min={startDay} max={limit(366)} onChange={(day) => update({ end: `${day}T${endTime}` })} />
      <TimeField required label={t("j2RuXF")} disabled={busy} value={endTime} onChange={(time) => update({ end: `${endDay}T${time}` })} />
    </div>}
    {!singleDate && valid && <ControlField label={t("59TVxL")} required disabled={busy}>
      <Select aria-label={t("59TVxL")} disabled={busy} value={repeat} options={frequencyOptions(date, staff, repeat)}
        onChange={(value) => update({ repeat: value })} />
    </ControlField>}
  </div>;
}
