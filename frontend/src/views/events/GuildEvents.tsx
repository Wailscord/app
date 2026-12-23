import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Avatar, Button, Clickable, Heading, Modal, Spinner, TabBar, Text, Tooltip, cx } from "@/components/common";
import type { VoiceState } from "@/discord/types";
import { ArrowSmallLeftIcon, CalendarIcon, CalendarPlusIcon, GroupIcon, LocationIcon, MicrophoneIcon, StageIcon, VoiceNormalIcon } from "@/icons";
import { S, t, tx } from "@/i18n";
import { Markdown, parseGuildEvent } from "@/markdown";
import { proxied } from "@/platform/native";
import { channelPath, navigate, navigateToGuild } from "@/router";
import { can, useChannel, useCurrentUser, useGuild, useGuildChannels, useMember, useUser, useVoiceStatesForChannel } from "@/stores";
import { canEditEvent, canReviseEvent, canViewEvent, eventLocations, loadEventCounts, loadEvents } from "@/stores/actions/events";
import { requestMembers } from "@/stores/actions/members";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { currentOccurrenceId, occurrenceFor, upcomingDates, type Occurrence } from "@/stores/eventRecurrence";
import { eventAttendance, eventImage, External, Stage, useGuildEvents, type ScheduledEvent } from "@/stores/events";
import { useMemberColor } from "@/stores/member";
import { stageRole } from "@/stores/stage";
import { displayAvatarURL, displayName, Permissions } from "@/utils";
import { ChannelIcon, hasPrivateOverwrite } from "@/views/guilds/ChannelIcon";
import { channelIconName } from "@/views/guilds/channelNames";
import { GuildBadge } from "@/views/guilds/GuildBadge";
import { openGuildSettings } from "@/views/guilds/settings";
import { canOpenGuildTab } from "@/views/guilds/settings/access";
import { openUserProfileModal } from "@/views/profile";
import { ServerIcon } from "@/views/settings/ServerIcon";
import { Interest, MoreOptions, openEventMenu, type EventControls, type EventPage, type OpenEvent } from "./EventActions";
import { CancelEvent, EventEditor } from "./EventEditor";
import { EventConfirmation } from "./EventSession";
import { eventDateLabel, EventTime } from "./EventTime";
import { InterestedMembers } from "./InterestedMembers";
import "./events.css";

export function EventsRow({ guildId }: { guildId: string }) {
  const [open, setOpen] = useState(false);
  const me = useCurrentUser();
  const events = useGuildEvents(guildId);
  const count = useAccess(() => events.reduce((n, event) => n + Number(canViewEvent(event)), 0));
  return <li className="vc_containerDefault events-row">
    <div className={cx("ch_wrapper", open && "ch_modeSelected")}>
      <Clickable className="ch_link" role="treeitem" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <div className="ch_linkTop"><CalendarIcon className="ch_icon" /><div className="ch_name">{count ? t("IBdqSu", { number: count }) : t("tlopTM")}</div></div>
      </Clickable>
    </div>
    {open && me && <GuildEvents guildId={guildId} account={me.id} onClose={() => setOpen(false)} />}
  </li>;
}

function EventLocation({ event, close }: { event: ScheduledEvent; close?(): void }) {
  const channel = useChannel(event.channel_id);
  const voice = event.entity_type !== External;
  const canConnect = useAccess(() => !channel || !voice || can(Permissions.CONNECT, channel));
  const restricted = useAccess(() => !!channel && canConnect && can(Permissions.MANAGE_EVENTS, channel) && hasPrivateOverwrite(channel));
  const Icon = event.entity_type === Stage ? StageIcon : VoiceNormalIcon;
  const icon = channel ? <ChannelIcon channel={channel} label={channelIconName(channel)} className="events-placeIcon" /> : voice
    ? <Icon size="custom" width={20} height={20} /> : <LocationIcon size="custom" width={20} height={20} aria-label={t("gwSn4I")} />;
  const place = <>{close && restricted ? <Tooltip text={t("48WXaW")} labelChild={false}><span className="events-place">{icon}</span></Tooltip> : icon}<Text tag="span" variant="body-sm/normal">{event.entity_metadata?.location ?? channel?.name}</Text></>;
  if (!close || !channel) return <div className="events-line events-selectable">{place}</div>;
  const row = <Clickable role="link" className="events-line events-link" aria-disabled={!canConnect} onClick={() => { navigate(channelPath(event.guild_id, channel.id)); close(); }}>{place}</Clickable>;
  return canConnect ? row : <Tooltip text={t("nHjY9C")} labelChild={false}><div>{row}</div></Tooltip>;
}

function EventSpeakers({ event }: { event: ScheduledEvent }) {
  const states = useVoiceStatesForChannel(event.channel_id ?? "").filter((state) => stageRole(state) === "speaker");
  const hidden = states.length - 5;
  return <div className="events-speakers">
    {states.slice(0, 5).map((state) => <Speaker key={state.user_id} state={state} guildId={event.guild_id} />)}
    {hidden > 0 && <span className="events-speaker"><MicrophoneIcon size="custom" width={12} height={12} /><Text tag="span" variant="body-sm/normal">{t("185ggO", { count: hidden })}</Text></span>}
  </div>;
}

function Speaker({ state, guildId }: { state: VoiceState; guildId: string }) {
  const user = useUser(state.user_id) ?? state.member?.user;
  const member = useMember(guildId, state.user_id) ?? state.member;
  if (!user) return null;
  return <span className="events-speaker"><Avatar size={20} aria-hidden src={displayAvatarURL(user, member, guildId)} />
    <Text tag="span" variant="body-sm/normal">{displayName(user, member)}</Text></span>;
}

function EventCreator({ event }: { event: ScheduledEvent }) {
  const { guild_id: guildId } = event;
  const id = event.creator_id ?? event.creator?.id ?? "";
  const creator = useUser(id) ?? event.creator;
  const member = useMember(guildId, id);
  const color = useMemberColor(guildId, id)?.color;
  useEffect(() => { if (id && !creator) requestMembers(guildId, [id]); }, [guildId, id, creator]);
  if (!creator) return null;
  const name = displayName(creator, member);
  return <div className="events-line">
    <Avatar size={20} src={displayAvatarURL(creator, member, guildId)} aria-label={name} />
    <Text variant="body-sm/normal">{tx("66DLFs", { usernameHook: (_, key) => <button key={key} type="button" className="events-textLink"
      style={{ color }} onClick={() => openUserProfileModal(creator.id, guildId)}>{name}</button> })}</Text>
  </div>;
}

function EventDetails({ event, date, close, openPeople }: { event: ScheduledEvent; date?: Occurrence; close?(): void; openPeople?(): void }) {
  const guild = useGuild(event.guild_id);
  const { count } = eventAttendance(event, date?.id);
  return <>
    {guild && <Clickable role="link" className="events-line events-link" onClick={() => { navigateToGuild(guild.id); close?.(); }}>
      <ServerIcon id={guild.id} size={20} /><GuildBadge guild={guild} /><Text tag="span" variant="body-sm/normal">{guild.name}</Text>
    </Clickable>}
    <EventLocation event={event} close={close} />
    {count != null && openPeople && <div className="events-line"><GroupIcon size="custom" width={20} height={20} aria-label={t("9Oq93m")} />
      <Clickable className="events-link" onClick={openPeople}><Text tag="span" variant="body-sm/normal">{tx("+DLsD8", { count })}</Text></Clickable></div>}
    <EventCreator event={event} />
    {event.description && <Text selectable className="events-description"><Markdown nodes={parseGuildEvent(event.description)} guildId={event.guild_id} channelId={event.channel_id ?? undefined} /></Text>}
  </>;
}

type InfoProps = { event: ScheduledEvent; date?: Occurrence; details: boolean; close?(): void; openPeople?(): void };

export function EventInfo({ event, date, details, close, openPeople }: InfoProps) {
  const image = eventImage(event);
  return <>
    {image && <img className="events-cover" data-type="event-image" alt="" src={proxied(image)} />}
    <EventTime event={event} date={date} repeats />
    {date?.canceled && <Text color="text-feedback-critical" variant="body-sm/semibold">{t("fyBVRm")}</Text>}
    {details ? <EventDetails event={event} date={date} close={close} openPeople={openPeople} /> : <>
      <Heading level={3} variant="heading-md/semibold">{event.name}</Heading>
      {event.description && <Text lineClamp={2} color="text-subtle" variant="body-sm/normal">{event.description}</Text>}
      {event.status === 2 && event.entity_type === Stage && <EventSpeakers event={event} />}
      <EventLocation event={event} />
    </>}
  </>;
}

function SeriesDate({ event, date, open, selected }: EventControls & { date: Occurrence; selected: boolean }) {
  const label = eventDateLabel(date.start);
  const controls = { event, date, open, series: true };
  return <div className={cx("events-date", selected && "selected", date.canceled && "canceled")} onContextMenu={(e) => openEventMenu(e, controls)}>
    <button type="button" className="wc-focus-ring" disabled={date.canceled} aria-current={selected ? "date" : undefined} onClick={() => open(date.id)}>
      <EventTime event={event} date={date} />
      {date.canceled && <Text tag="span" color="text-feedback-critical" variant="body-sm/semibold">{t("fyBVRm")}</Text>}
    </button>
    <MoreOptions {...controls} label={t("aNAh3u", { eventTime: label })} />
  </div>;
}

function SeriesDates({ event, date, open, compact }: EventControls & { compact?: boolean }) {
  const [limit, setLimit] = useState(4);
  const { dates, more } = useMemo(() => upcomingDates(event, limit), [event, limit]);
  useEffect(() => {
    const ids = dates.map((item) => item.id);
    if (date && !ids.includes(date.id)) ids.push(date.id);
    void loadEventCounts(event, ids).catch((error) => console.error("Could not load event attendance", error));
  }, [event, dates, date?.id]);
  if (!dates.length) return null;
  return <section className="events-series">
    <Heading level={4} variant="heading-xs/medium">{t("D/jjoa")}</Heading>
    <div className={cx("events-dates", compact && "events-scroll scroller-base scroller-thin")}>
      {dates.map((item) => <SeriesDate key={item.id} event={event} date={item} open={open} selected={!compact && date?.id === item.id} />)}
      {more && <Button variant="link" size="small" onClick={() => setLimit((n) => n + 4)}>{t("8O7Hpy")}</Button>}
    </div>
  </section>;
}

type EventTarget = { id: string; occurrenceId?: string; page: EventPage; fromList?: boolean };
type View = { page: "list" | "create" } | EventTarget;

export function EventCard({ event, open, close }: { event: ScheduledEvent; open: OpenEvent; close(): void }) {
  const id = currentOccurrenceId(event);
  const date = id ? occurrenceFor(event, id) : undefined;
  const controls = { event, date, open };
  return <article className="events-card" onContextMenu={(e) => openEventMenu(e, controls)}>
    <Clickable className="events-summary" onClick={() => open(id)} aria-label={event.name}>
      <EventInfo event={event} date={date} details={false} />
    </Clickable>
    {event.recurrence_rule && <SeriesDates {...controls} compact />}
    <Interest {...controls} close={close} />
  </article>;
}

type EventsProps = { guildId: string; account: string; eventId?: string; occurrenceId?: string; page?: EventPage; onClose(): void };

function SelectedEvent({ event, view, setView, onClose }: {
  event?: ScheduledEvent; view: EventTarget; setView(view: View): void; onClose(): void;
}) {
  const list = () => setView({ page: "list" });
  const back = <Button variant="link" icon={ArrowSmallLeftIcon} onClick={list}>{t("13/7kX")}</Button>;
  const { id, page, occurrenceId } = view;
  const selected = occurrenceId ?? (event && (page === "detail" || page === "members") ? currentOccurrenceId(event) : undefined);
  const date = selected && event ? occurrenceFor(event, selected) : undefined;
  if (!event || (selected && !date) || (date?.canceled && page !== "detail" && page !== "members") ||
      (page === "edit" && !(date ? canEditEvent : canReviseEvent)(event)) || (page === "cancel" && !canEditEvent(event))) {
    return <Modal title={t("iW6Xuo")} onClose={onClose} footer={back}><Text>{t(S.NO_ACCESS)}</Text></Modal>;
  }
  const open: OpenEvent = (occurrenceId, page = "detail") => setView({ page, id, occurrenceId });
  const goBack = view.fromList ? list : () => open(occurrenceId);
  if (page === "start" || page === "end") {
    if (date?.id !== currentOccurrenceId(event)) return <Modal title={event.name} onClose={onClose} footer={back}><Text>{t(S.NO_ACCESS)}</Text></Modal>;
    return <EventConfirmation event={event} action={page} onClose={goBack} onSuccess={page === "start" ? onClose : list}>
      <EventInfo event={event} date={date} details={false} />
    </EventConfirmation>;
  }
  if (page === "edit") return <EventEditor guildId={event.guild_id} event={event} date={date} locations={eventLocations(event.guild_id, event)}
    onClose={goBack} onSave={() => open(occurrenceId)} />;
  if (page === "cancel") return <CancelEvent event={event} date={date} onClose={goBack} onCanceled={date ? goBack : list} />;
  return <EventDialog key={id} event={event} date={date} open={open} tab={page === "members" ? "members" : "info"} footer={back} onClose={onClose} />;
}

function EventDialog({ event, date, open, tab: initial, footer, onClose }: EventControls & { tab: "info" | "members"; footer: ReactNode; onClose(): void }) {
  const [tab, setTab] = useState<string>(initial);
  const { count = 0 } = eventAttendance(event, date?.id);
  const controls = { event, date, open }, id = date?.id;
  return <Modal title={event.name} onClose={onClose} footer={footer}>
    <TabBar aria-label={t("+1H47t")} selected={tab} onSelect={setTab} items={[
      { id: "info", label: t("iW6Xuo") }, { id: "members", label: t("ZrTT/N", { userCount: count }) },
    ]} />
    {tab === "members" ? <InterestedMembers key={`${event.channel_id}:${id}:${count}`} event={event} occurrenceId={id} /> :
      <div className="events-stack events-panel" onContextMenu={(e) => openEventMenu(e, controls)}>
        <EventInfo event={event} date={date} details close={onClose} openPeople={() => setTab("members")} />
        <Interest key={id} {...controls} close={onClose} />
        {event.recurrence_rule && <SeriesDates {...controls} />}
      </div>}
  </Modal>;
}

export function GuildEvents({ guildId, account, eventId, occurrenceId, page = "detail", onClose }: EventsProps) {
  const guild = useGuild(guildId);
  const me = useCurrentUser();
  const allowed = useAccess(() => me?.id === account && canViewGuildContent(guildId));
  useMember(guildId, me?.id);
  useGuildChannels(guildId);
  const events = useGuildEvents(guildId).filter(canViewEvent);
  const [view, setView] = useState<View>(eventId ? { id: eventId, page, occurrenceId } : { page: "list" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!allowed || !loading) return;
    let closed = false;
    void loadEvents(guildId).catch((e: unknown) => {
      if (!closed) setError(e instanceof Error ? e.message : t("+gWbn7"));
    }).finally(() => { if (!closed) setLoading(false); });
    return () => { closed = true; };
  }, [allowed, guildId, loading]);

  if (!allowed) return <Modal title={t("iW6Xuo")} onClose={onClose}><Text>{t(S.NO_ACCESS)}</Text></Modal>;
  if (loading || error) return <Modal title={t(eventId ? "z4FcDs" : "tlopTM")} onClose={onClose}>
    <div className="events-empty">
      {loading ? <Spinner type="spinningCircle" /> : <>
        <Text role="alert" color="text-feedback-critical">{error}</Text>
        <Button variant="secondary" onClick={() => { setError(""); setLoading(true); }}>{t("w3ND8L")}</Button>
      </>}
    </div>
  </Modal>;
  const list = () => setView({ page: "list" });
  if (view.page === "create") return <EventEditor guildId={guildId} locations={eventLocations(guildId)} onClose={list}
    onSave={(id) => setView({ page: "detail", id })} />;
  if ("id" in view) return <SelectedEvent event={events.find((item) => item.id === view.id)} view={view} setView={setView} onClose={onClose} />;
  const create = eventLocations(guildId).length > 0;
  const roles = canOpenGuildTab(guildId, "roles");
  return <Modal key="list" size="large" className="events-list" title={t("tlopTM")} subtitle={guild?.name} onClose={onClose}
    footer={create && <Button icon={CalendarPlusIcon} onClick={() => setView({ page: "create" })}>{t("H81Zyy")}</Button>}>
    {!events.length ? <div className="events-empty">
      <CalendarIcon width={48} height={48} /><Heading variant="heading-md/semibold">{t("WgZ+3D")}</Heading>
      <Text color="text-subtle">{t("v/S/PG")}</Text>
      {roles && <Text color="text-subtle">{tx("K+DH2o", { onClick: "roles", $link: (children, key) =>
        <button key={key} type="button" className="guilds-inlineLink wc-focus-ring" onClick={() => { onClose(); openGuildSettings(guildId, "roles"); }}>{children}</button> })}</Text>}
    </div> : <div className="events-stack">{events.map((event) => <EventCard key={event.id} event={event} close={onClose}
      open={(occurrenceId, page = "detail") => setView({ page, id: event.id, occurrenceId, fromList: true })} />)}</div>}
  </Modal>;
}
