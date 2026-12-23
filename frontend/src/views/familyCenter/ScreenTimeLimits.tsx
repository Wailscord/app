import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Button, ContextMenu, MenuItem, Modal, Popout, Switch, Text } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { showToast } from "@/extensions/registry";
import { ChevronSmallDownIcon, MoreHorizontalIcon, ThemeDarkIcon } from "@/icons";
import { getLocale, t, tx } from "@/i18n";
import { useExperimentBucket } from "@/stores/experiments";
import { changeFamilySchedule, useFamilyCenter } from "@/stores/familyCenter";
import { useUserStore } from "@/stores/user";
import { minutes, scheduleChoices, scheduleConflicts, scheduleDays, scheduleLabels, scheduleTime } from "./schedule";
import { useMountedFamilyPanel } from "./shared";
import type { FamilyActivityResponse, FamilyScheduleRule } from "./types";
import "./screenTimeLimits.css";

type Labels = ReturnType<typeof scheduleLabels>;
type Change = Parameters<typeof changeFamilySchedule>[1];

function TimeField({ value, start, onChange, time, disabled }: {
  value: number; start?: number; onChange(value: number): void; time: Labels["time"]; disabled: boolean;
}) {
  const options = useCallback((query: string) => scheduleChoices(value, query, time, start).map(({ value, label, duration }) => ({
    value, label: duration == null ? label : <>{label}<Text tag="span" className="familyDuration" variant="body-sm/normal" color="text-subtle"><span aria-hidden>&bull;</span>{duration}</Text></>,
  })), [value, time, start]);
  return <SearchableSelect value={String(value)} text={time(value)} options={options} disabled={disabled}
    label={t(start === undefined ? "37z4a2" : "n2mCrR")} onChange={(v) => onChange(Number(v))} />;
}

interface EditorProps {
  rule?: FamilyScheduleRule;
  rules: FamilyScheduleRule[];
  labels: Labels;
  onClose(): void;
  onChange(change: Change): void;
  pending: Change["kind"] | null;
  busy: boolean;
}

function ScheduleEditor({ rule, rules, labels, onClose, onChange, busy, pending }: EditorProps) {
  const [start, setStart] = useState(rule?.start_time ? minutes(rule.start_time) : 22 * 60);
  const [end, setEnd] = useState(rule?.end_time ? minutes(rule.end_time) : 7 * 60);
  const [enabled, setEnabled] = useState(rule?.enabled ?? true), [selected, setSelected] = useState(rule?.days ?? []);
  const filters = useExperimentBucket("2026-08-web-filter-tag-group-migration") === 1;
  const conflicts = scheduleConflicts(selected, rules, rule?.rule_id);
  const save = () => onChange({ kind: "save", id: rule?.rule_id, rule: {
    label: "", enabled, days: selected, start_time: scheduleTime(start), end_time: scheduleTime(end),
  } });
  return <Modal title={t("w/ISB8")} subtitle={t("AcJ4ke")} className="familyScheduleEditor" onClose={onClose}
    onClosing={() => busy ? false : undefined} footer={<>
      {rule ? <Button variant="critical-secondary" disabled={busy} submitting={pending === "delete"}
        onClick={() => onChange({ kind: "delete", id: rule.rule_id })}>{t("d8pizZ")}</Button> :
        <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>}
      <Button disabled={busy || !selected.length || start === end} submitting={pending === "save"} onClick={save}>{t(rule ? "TDc9mW" : "pvcruO")}</Button>
    </>}>
    <div className="familyScheduleFields">
      {rule && <><div className="familyScheduleEnabled"><Text variant="body-md/medium">{t("30Owsd")}</Text>
        <Switch aria-label={t("30Owsd")} checked={enabled} onChange={setEnabled} disabled={busy} />
      </div><hr /></>}
      <div>
        <Text variant="body-sm/semibold">{t("37z4a2")}</Text>
        <div className="familyTimes">
          <TimeField value={start} time={labels.time} disabled={busy} onChange={(next) => { setStart(next); setEnd((next + 540) % 1440); }} />
          <Text variant="body-md/medium">{t("n2mCrR")}</Text>
          <TimeField value={end} start={start} time={labels.time} disabled={busy} onChange={setEnd} />
        </div>
      </div>
      <hr />
      <div>
        <Text variant="body-sm/semibold">{t("HaV0Sg")}</Text>
        <Text variant="body-sm/normal" color="text-muted" className="familyScheduleSummary">{tx(start > end ? "R87Y2K" : "vX7xid", {
          startTime: labels.time(start), endTime: labels.time(end), timeHook: (content) => <Text tag="span" variant="body-sm/medium">{content}</Text>,
        })}</Text>
        <div role="group" aria-label={t("HaV0Sg")} className={filters ? "familyDays familyDayFilters" : "familyDays"}>
          {scheduleDays.map((day, i) => <button key={day} type="button" disabled={busy} aria-pressed={selected.includes(day)}
            onClick={() => setSelected((days) => days.includes(day) ? days.filter((d) => d !== day) : [...days, day])}>
            <Text variant="body-sm/semibold" color="currentColor">{labels.days[i]}</Text>
          </button>)}
        </div>
        {conflicts.length > 0 && <div role="status" className="familyOverlap">
          <Text variant="body-sm/medium">{t("26A0Df")}</Text>
          <ul>{conflicts.map(({ index, rule }) => <li key={index}><Text variant="body-sm/normal">{labels.days[index]}&nbsp; {labels.range(rule)}</Text></li>)}</ul>
        </div>}
      </div>
    </div>
  </Modal>;
}

interface LimitsProps { activity: FamilyActivityResponse; readOnly: boolean }
const noRules: FamilyScheduleRule[] = [];

export function ScreenTimeLimits({ activity, readOnly }: LimitsProps) {
  const rules = activity.restricted_schedule?.rules ?? noRules;
  const ordered = useMemo(() => rules.toSorted((a, b) => (a.start_time ? minutes(a.start_time) : 0) - (b.start_time ? minutes(b.start_time) : 0)), [rules]);
  const locale = getLocale(), labels = useMemo(() => scheduleLabels(locale), [locale]);
  const [expanded, setExpanded] = useState(true);
  const [editing, edit] = useState<FamilyScheduleRule | "new" | null>(null);
  const [pending, setPending] = useState<Change["kind"] | null>(null);
  const auth = useUserStore((s) => s.authSession), busy = useFamilyCenter((s) => s.busy != null);
  const mounted = useMountedFamilyPanel();
  useEffect(() => { if (rules.length) setExpanded(true); }, [rules.length]);
  useLayoutEffect(() => { edit(null); }, [auth, activity.restricted_schedule, readOnly]);
  const change = async (input: Change) => {
    setPending(input.kind);
    try { await changeFamilySchedule(activity, input, mounted); }
    catch (error) {
      if (mounted() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("Wu8BK2"), { kind: "error" });
    } finally { if (mounted()) setPending(null); }
  };
  const create = <Button size="small" variant="secondary" disabled={readOnly || busy} onClick={() => edit("new")}>{t("OwFF4o")}</Button>;
  const title = <Text variant="body-md/medium">{t("1Op+NP")}</Text>;
  return <section className="familyLimits">
    {rules.length === 0 ? <div className="familyControl">{title}{create}</div> : <>
      <button type="button" className="familyLimitsHeader" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <div>{title}<Text variant="body-sm/normal" color="text-muted">{t("XfwcpX", { count: rules.length })}</Text></div>
        <span><ChevronSmallDownIcon size="sm" /></span>
      </button>
      {expanded && <>
        <div className="familyLimitRules">{ordered.map((rule) => <div key={rule.rule_id} className="familyScheduleRow">
          <div className="familyScheduleMoon"><ThemeDarkIcon size="md" /></div>
          <div><Text variant="body-md/medium">{labels.range(rule)}</Text><Text variant="body-sm/normal" color="text-muted">{labels.repeat(rule.days)}</Text></div>
          <div className="familyActions">
            {!readOnly && <Popout align="right" spacing={4} renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout} aria-label={t("UKOtz+")}>
              <MenuItem id="edit" label={t("b3DPqg")} action={() => edit(rule)} disabled={busy} />
              <MenuItem id="delete" label={t("d8pizZ")} color="danger" action={() => void change({ kind: "delete", id: rule.rule_id })} disabled={busy} />
            </ContextMenu>}>
              <Button variant="icon-only" size="small" aria-haspopup="menu" icon={MoreHorizontalIcon} aria-label={t("UKOtz+")} disabled={busy} />
            </Popout>}
            <Switch aria-label={t("30Owsd")} checked={rule.enabled} disabled={readOnly || busy}
              onChange={(enabled) => void change({ kind: "toggle", id: rule.rule_id, enabled })} />
          </div>
        </div>)}</div>
        {create}
      </>}
    </>}
    {editing && !readOnly && <ScheduleEditor labels={labels} rules={rules} rule={editing === "new" ? undefined : editing}
      onClose={() => edit(null)} onChange={change} busy={busy} pending={pending} />}
  </section>;
}
