import { Browser } from "@wailsio/runtime";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { AppService } from "@/platform/native";
import { getChannel, getGuild } from "@/stores";
import { recurrenceText, type Occurrence } from "@/stores/eventRecurrence";
import { External, type ScheduledEvent } from "@/stores/events";
import { useLurkingStore } from "@/stores/lurking";
import { unparseContent } from "@/stores/notifications";
import { getCurrentUserId } from "@/stores/user";
import { formatDate } from "@/utils/dates";

const compact = "YYYYMMDD[T]HHmmss", extended = "YYYY-MM-DD[T]HH:mm:ss";
export type CalendarSite = "google" | "yahoo" | "outlook";

function eventText(event: ScheduledEvent) {
  const guild = getGuild(event.guild_id), channel = getChannel(event.channel_id);
  return {
    details: event.description ? unparseContent(event.description, event.guild_id) : "",
    location: event.entity_type === External ? event.entity_metadata?.location
      : guild && channel ? t("2t8L04", { guildName: guild.name, channelName: channel.name ?? "" }) : t("VSgOVg"),
  };
}

function link(base: string, values: Record<string, string | undefined>) {
  const url = new URL(base);
  for (const [name, value] of Object.entries(values)) if (value != null) url.searchParams.set(name, value);
  return url.href;
}

export function calendarLink(site: CalendarSite, event: ScheduledEvent, date?: Occurrence): string {
  const { details, location } = eventText(event);
  const first = event.scheduled_start_time;
  const start = date?.start ?? first, end = date?.end ?? (date ? start : event.scheduled_end_time ?? start);
  switch (site) {
    case "google": return link("https://calendar.google.com/calendar/render", {
      text: event.name, dates: `${formatDate(first, compact)}/${formatDate(event.scheduled_end_time ?? first, compact)}`,
      details, action: "TEMPLATE", location, recur: /RRULE:.*/.exec(recurrenceText(event.recurrence_rule) ?? "")?.[0],
    });
    case "yahoo": return link("https://calendar.yahoo.com/", {
      v: "60", title: event.name, st: formatDate(start, compact), et: formatDate(end, compact), desc: details, in_loc: location,
    });
    case "outlook": return link("https://outlook.live.com/calendar/0/deeplink/compose", {
      path: "/calendar/action/compose", rru: "addevent", startdt: formatDate(start, extended), enddt: formatDate(end, extended),
      subject: event.name, body: details, location, allday: "false",
    });
  }
}

const escaped = (text: string) => text.replaceAll(/[\\;,"]/g, "\\$&").replaceAll(/\r\n|\r|\n/g, "\\n");
const utc = (time: string | Date) => new Date(time).toISOString().replaceAll(/[-:]|\.\d+/g, "");

function fold(line: string) {
  const encoder = new TextEncoder();
  let text = "", size = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    size += bytes;
    if (size > 74) { text += "\r\n "; size = bytes; }
    text += character;
  }
  return text;
}

export function calendarFile(event: ScheduledEvent): string {
  const { details, location } = eventText(event);
  const start = event.scheduled_start_time;
  const rule = recurrenceText(event.recurrence_rule)?.split("\n").filter((line) => line && !line.startsWith("DTSTART:")) ?? [];
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//sebbo.net//ical-generator//EN", "BEGIN:VEVENT",
    `UID:${crypto.randomUUID()}`, "SEQUENCE:0", `DTSTAMP:${utc(new Date())}`,
    `DTSTART:${utc(start)}`, `DTEND:${utc(event.scheduled_end_time ?? start)}`, ...rule,
    `SUMMARY:${escaped(event.name)}`, ...(location ? [`LOCATION:${escaped(location)}`] : []), `DESCRIPTION:${escaped(details)}`,
    "END:VEVENT", "END:VCALENDAR",
  ].map(fold).join("\r\n");
}

const report = (error: unknown) => showToast(error instanceof Error ? error.message : String(error), { kind: "error" });

export function saveCalendarFile(event: ScheduledEvent) {
  const account = getCurrentUserId(), { sessionId } = useLurkingStore.getState();
  if (account && sessionId) void AppService.saveCalendarEvent(account, sessionId, calendarFile(event)).catch(report);
}

export function openCalendar(site: CalendarSite, event: ScheduledEvent, date?: Occurrence) {
  void Browser.OpenURL(calendarLink(site, event, date)).catch(report);
}
