import { Button, FormItem, Select, TextInput, type SelectOption } from "@/components/common";
import { getLocale, t } from "@/i18n";
import type { EventDraft } from "@/stores/actions/events";
import type { Repeat } from "@/stores/eventRecurrence";
import { useCurrentUser } from "@/stores/user";
import { formatDate, localTime } from "@/utils/dates";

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
  return <>
    <div className="events-times">
      <TextInput type="datetime-local" required label={t("6dGmCD")} disabled={busy || startLocked} value={draft.start} onChange={changeStart} />
      {(endRequired || draft.end) && <TextInput type="datetime-local" required={endRequired} label={t("j2RuXF")} disabled={busy}
        value={draft.end} onChange={(end) => update({ end })} />}
    </div>
    {!singleDate && !endRequired && <Button variant="link" size="small" disabled={busy || !valid}
      onClick={() => update({ end: draft.end ? "" : localTime(+date + hour) })}>
      {t(draft.end ? "petdfk" : "ncdPcn")}
    </Button>}
    {!singleDate && valid && <FormItem title={t("59TVxL")} required>
      <Select aria-label={t("59TVxL")} disabled={busy} value={repeat} options={frequencyOptions(date, staff, repeat)}
        onChange={(value) => update({ repeat: value })} />
    </FormItem>}
  </>;
}
