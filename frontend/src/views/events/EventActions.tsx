import { useEffect, useState, type MouseEvent } from "react";
import { Button, ContextMenu, Modal, openContextMenu, Popout, RadioGroup, Tooltip, type MenuEntry } from "@/components/common";
import { menuItems, showToast, useContributions } from "@/extensions/registry";
import { BellIcon, CheckmarkLargeIcon, FlagIcon, GroupIcon, IdIcon, LinkIcon, MoreHorizontalIcon } from "@/icons";
import { t } from "@/i18n";
import { isDeveloperMode, useUserSetting } from "@/stores";
import { canEndEvent, canStartEvent } from "@/stores/actions/eventLifecycle";
import { canEditEvent, canReviseEvent, changeOccurrence, setEventInterest, useVisibleEvent } from "@/stores/actions/events";
import { useAccess } from "@/stores/channelAccess";
import { occurrenceFor, type Occurrence } from "@/stores/eventRecurrence";
import { Active, eventAttendance, eventImage, eventLink, External, type ScheduledEvent } from "@/stores/events";
import { useStageStore } from "@/stores/stage";
import { useUserStore } from "@/stores/user";
import { copyText, openModal } from "@/views/menus/shared";
import { openCalendar, saveCalendarFile, type CalendarSite } from "./calendar";
import { EventShare } from "./EventShare";
import { ReportEvent } from "./ReportEvent";
import { EventButtons } from "./EventSession";

export type EventPage = "detail" | "edit" | "cancel" | "members" | "start" | "end";
export type OpenEvent = (occurrenceId?: string, page?: EventPage) => void;
export type EventControls = { event: ScheduledEvent; date?: Occurrence; open: OpenEvent };

function report(error: unknown) {
  showToast(error instanceof Error ? error.message : t("+gWbn7"), { kind: "error" });
}

function editItem({ event, date, open }: EventControls, single: boolean): MenuEntry {
  const past = Date.parse(event.scheduled_start_time) <= Date.now();
  if (!date || single) return { type: "item", id: "edit", label: t("Rgy2dU"), action: () => open(date?.id, "edit") };
  return { type: "item", id: "edit", label: t("Rgy2dU"), children: [
    { type: "item", id: "edit-date", label: t("wmVmXN"), disabled: date.canceled || Date.parse(date.start) <= Date.now(), action: () => open(date.id, "edit") },
    { type: "item", id: "edit-series", label: t("BW1Qoh"), disabled: past, action: () => open(undefined, "edit") },
  ] };
}

function cancelItem({ event, date, open }: EventControls): MenuEntry[] {
  if (event.status === Active && (!date || Date.parse(date.start) <= Date.now())) return [];
  if (!date) return [{ type: "item", id: "cancel", label: t("B9sJLX"), color: "danger", action: () => open(undefined, "cancel") }];
  return [{ type: "item", id: "cancel", label: t("B9sJLX"), color: "danger", children: [
    { type: "item", id: "cancel-date", label: t("tqClly"), disabled: date.canceled, color: "danger", action: () => open(date.id, "cancel") },
    { type: "item", id: "cancel-series", label: t("wr33rW"), color: "danger", action: () => open(undefined, "cancel") },
  ] }];
}

function calendarItem(event: ScheduledEvent, date?: Occurrence): MenuEntry[] {
  if (event.status === Active) return [];
  const save = () => saveCalendarFile(event);
  const site = (id: CalendarSite, label: string): MenuEntry => ({ type: "item", id: `calendar-${id}`, label, action: () => openCalendar(id, event, date) });
  return [{ type: "item", id: "calendar", label: t("k5pvjo"), action: save, children: [
    site("google", t("JKSLRH")),
    { type: "item", id: "calendar-file", label: t("nrBYSe"), action: save },
    site("yahoo", t("odzaCd")), site("outlook", t("rQe8EE")),
  ] }];
}

function interestItem(event: ScheduledEvent, date: Occurrence): MenuEntry[] {
  if (event.status === Active || date.canceled || Date.parse(date.start) <= Date.now()) return [];
  const { interested, override } = eventAttendance(event, date.id);
  const select = (id?: string) => void setEventInterest(event.guild_id, event.id, !interested, id).catch(report);
  return [{ type: "item", id: "rsvp", label: t(interested ? "7M5gaN" : "FXixvH"), children: [
    { type: "item", id: "rsvp-date", label: t("lwZCFT"), action: () => select(date.id) },
    { type: "item", id: "rsvp-series", label: t("uoorxi"), disabled: override != null, action: () => select() },
  ] }];
}

function restoreItem(event: ScheduledEvent, date?: Occurrence): MenuEntry[] {
  if (!date?.canceled || Date.parse(date.start) <= Date.now()) return [];
  return [{ type: "item", id: "restore", label: t("b8606G"),
    action: () => void changeOccurrence(event.guild_id, event.id, date.id, "restore").catch(report) }];
}

function reportEvent(event: ScheduledEvent) {
  const owner = useUserStore.getState().authSession;
  if (owner) openModal((close) => <ReportEvent event={event} owner={owner} onClose={close} />);
}

type MenuProps = EventControls & { series?: boolean; inline?: boolean; imageLink?: string; onClose(): void };

function EventMenu({ event: original, date: selected, open, series = false, inline, imageLink, onClose }: MenuProps) {
  const event = useVisibleEvent(original.guild_id, original.id);
  const date = event && selected && occurrenceFor(event, selected.id);
  const menus = useContributions((s) => s.menus);
  const developer = useUserSetting(isDeveloperMode);
  const canEnd = () => !series && !!event && event.entity_type !== External && canEndEvent(event);
  const canStart = () => !series && !!event && canStartEvent(event, true);
  useStageStore((s) => (canEnd(), canStart(), s));
  const start = useAccess(canStart), end = useAccess(canEnd);
  const missing = !event || (selected != null && !date);
  useEffect(() => { if (missing) onClose(); }, [missing, onClose]);
  if (missing) return null;
  const copy = (id?: string) => copyText(eventLink(event.guild_id, event.id, id), t("L/PwZf"));
  const controls = { event, date, open }, manage = canEditEvent(event), occurrence = date?.id;
  const items: MenuEntry[] = [
    ...calendarItem(event, date),
    ...(start ? [{ type: "item", id: "start", label: t("cK1GGY"), action: () => open(occurrence, "start") } satisfies MenuEntry] : []),
    ...(manage || !date && canReviseEvent(event) ? [editItem(controls, series)] : []),
    ...(end ? [{ type: "item", id: "end", label: t("qaYzPA"), color: "danger", action: () => open(occurrence, "end") } satisfies MenuEntry] : []),
    ...(manage ? [...cancelItem(controls), ...restoreItem(event, date)] : []),
    { type: "item", id: "copy-event-link", label: t("9o+VKx"), action: () => copy(), children: date ? [
      { type: "item", id: "copy-date", label: t("QLtDqP"), action: () => copy(date.id) },
      { type: "item", id: "copy-series", label: t("AYnhB7"), action: () => copy() },
    ] : undefined },
    ...(series && date ? interestItem(event, date) : []),
    ...menuItems(menus, "event", { event }),
  ];
  if (!series) items.push({ type: "separator" }, { type: "item", id: "report-event", label: t("IBA5wX"), icon: FlagIcon, color: "danger", action: () => reportEvent(event) });
  if (developer && imageLink) items.push({ type: "separator" }, { type: "item", id: "copy-event-image-link", label: t("8xHmxo"), icon: LinkIcon, action: () => copyText(imageLink) });
  if (developer) {
    items.push({ type: "separator" }, { type: "item", id: "copy-event-id", label: t("WZwPO4"), icon: IdIcon, action: () => copyText(event.id) });
    if (date) items.push({ type: "item", id: "copy-recurrence-id", label: t("NZRGQo"), icon: IdIcon, action: () => copyText(date.id) });
  }
  return <ContextMenu inline={inline} items={items} aria-label={event.name} onClose={onClose} />;
}

export function openEventMenu(e: MouseEvent, controls: EventControls & { series?: boolean }) {
  e.stopPropagation();
  const image = e.target instanceof HTMLElement && e.target.dataset.type === "event-image" ? eventImage(controls.event) : undefined;
  openContextMenu(e, (close) => <EventMenu {...controls} imageLink={image} onClose={close} />);
}

export function MoreOptions({ label, ...controls }: EventControls & { label?: string; series?: boolean }) {
  return <Popout align="right" spacing={4} renderPopout={({ closePopout }) => (
    <EventMenu {...controls} onClose={closePopout} inline />
  )}>
    <Button size="small" variant="icon-only" icon={MoreHorizontalIcon} aria-haspopup="menu" aria-label={label ?? t("x8Nn4M")} title={t("x8Nn4M")} />
  </Popout>;
}

export function ScopePicker({ interested, busy, onClose, choose }: {
  interested: boolean; busy: boolean; onClose(): void; choose(single: boolean): void;
}) {
  const [scope, setScope] = useState("series");
  const title = t(interested ? "8MPCVr" : "WtORed");
  return <Modal title={title} size="small" onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button submitting={busy} onClick={() => choose(scope === "single")}>{t("TyCVIq")}</Button>
  </>}>
    <RadioGroup aria-label={title} value={scope} onChange={setScope} disabled={busy} options={[
      { value: "series", label: t("uoorxi") }, { value: "single", label: t("lwZCFT") },
    ]} />
  </Modal>;
}

export function Interest({ event, date, open, close }: EventControls & { close(): void }) {
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const { interested, override, count } = eventAttendance(event, date?.id);
  const available = event.status !== Active && !date?.canceled && (!date || Date.parse(date.start) > Date.now());
  async function toggle(single: boolean) {
    setBusy(true);
    try {
      await setEventInterest(event.guild_id, event.id, !interested, single ? date?.id : undefined);
      setPicking(false);
    } catch (error) {
      report(error);
    } finally { setBusy(false); }
  }
  return <div className="events-actions">
    {count != null && !date?.canceled && <Button variant="link" size="small" icon={GroupIcon} aria-haspopup="dialog" aria-live="polite"
      onClick={() => open(date?.id, "members")}>{t("NywdIj", { count })}</Button>}
    <div className="events-line events-controls">
      <EventShare event={event} occurrenceId={date?.id} />
      {available && <Tooltip text={t(interested ? "7M5gaN" : "osvXlf")}>
        <Button size="small" variant={interested ? "success" : "secondary"} icon={interested ? CheckmarkLargeIcon : BellIcon}
          aria-pressed={interested} submitting={busy} onClick={() => date && override == null ? setPicking(true) : void toggle(!!date)}>{t("DlcqlU")}</Button>
      </Tooltip>}
      <EventButtons event={event} date={date} open={open} close={close} />
      <MoreOptions event={event} date={date} open={open} />
    </div>
    {picking && available && date && override == null && <ScopePicker interested={interested} busy={busy} onClose={() => setPicking(false)} choose={toggle} />}
  </div>;
}
