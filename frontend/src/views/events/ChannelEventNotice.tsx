import { useEffect, useState } from "react";
import { Button, Clickable, cx, Heading, Text } from "@/components/common";
import { CalendarIcon, ChevronSmallRightIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import type { Channel } from "@/discord/types";
import { startWindow } from "@/stores/actions/eventLifecycle";
import { canControlEvent, useVisibleEvent } from "@/stores/actions/events";
import { dismissEventBanner, useDismissedEvents } from "@/stores/eventBanners";
import { currentOccurrenceId, eventStartAt } from "@/stores/eventRecurrence";
import { Active, eventAttendance, Scheduled, useGuildEvents, type ScheduledEvent } from "@/stores/events";
import { useAccess } from "@/stores/channelAccess";
import { getCurrentUserId } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { eventDateLabel } from "./EventTime";
import { GuildEvents } from "./GuildEvents";
import "./channelEventNotice.css";

function Notice({ event: { guild_id, id }, dismissable }: { event: ScheduledEvent; dismissable: boolean }) {
  const event = useVisibleEvent(guild_id, id);
  const manage = useAccess(() => !!event && canControlEvent(event));
  if (!event) return null;
  const occurrence = currentOccurrenceId(event);
  const { count } = eventAttendance(event, occurrence);
  const open = () => {
    const account = getCurrentUserId();
    if (account) openModal((close) => <GuildEvents guildId={guild_id} eventId={id} account={account} occurrenceId={occurrence}
      page={manage ? "start" : "detail"} onClose={close} />);
  };
  return <div className="eventNotice">
    <Clickable className="eventNoticeOpen wc-focus-ring" onClick={open}>
      <span className="eventNoticeIcon"><CalendarIcon size="custom" width={20} height={20} color="currentColor" /></span>
      <span className="eventNoticeText">
        <Heading variant="heading-sm/semibold" color="text-strong">{t(manage ? "1vGXqM" : "xMJyla", { eventName: event.name })}</Heading>
        <Text variant="body-xs/normal" color="text-strong">
          {t("PTebCR", { startTime: eventDateLabel(event.scheduled_start_time) })}
          {!!count && <span className="eventNoticeCount">{t("NywdIj", { count })}</span>}
        </Text>
      </span>
      {!dismissable && <ChevronSmallRightIcon size="xs" color="currentColor" />}
    </Clickable>
    {dismissable && <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={t("WAI6xu")} onClick={() => dismissEventBanner(id)} />}
  </div>;
}

export function ChannelEventNotice({ channel, dismissable = true, className }: { channel: Channel; dismissable?: boolean; className?: string }) {
  const [now, setNow] = useState(Date.now);
  const dismissed = useDismissedEvents();
  const events = useGuildEvents(channel.guild_id ?? "").filter((event) => event.channel_id === channel.id);
  const next = events.reduce((time, event) => {
    const wake = (eventStartAt(event) ?? 0) - startWindow;
    return event.status === Scheduled && wake > now ? Math.min(time, wake) : time;
  }, Infinity);
  useEffect(() => {
    if (next === Infinity) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(next - Date.now(), 2_147_483_647));
    return () => clearTimeout(timer);
  }, [next, now]);
  if (events.some((event) => event.status === Active)) return null;
  const soon = events.filter((event) => {
    const start = eventStartAt(event);
    return event.status === Scheduled && start != null && start - now <= startWindow && !dismissed.has(event.id);
  });
  if (!soon.length) return null;
  return <div className={cx("eventNotices", className)}>{soon.map((event) => <Notice key={event.id} event={event} dismissable={dismissable} />)}</div>;
}
