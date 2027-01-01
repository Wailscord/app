import { Button, Heading, Text, Tooltip, cx } from "@/components/common";
import type { Channel, Guild } from "@/discord/types";
import { t } from "@/i18n";
import { BellIcon, CalendarIcon, CheckmarkLargeIcon, ClockIcon, GroupIcon, LocationIcon, StageIcon, VoiceNormalIcon } from "@/icons";
import { Markdown, parseGuildEvent, type MarkdownNode } from "@/markdown";
import { proxied } from "@/platform/native";
import { currentOccurrenceId, repeatFor, type Occurrence } from "@/stores/eventRecurrence";
import { Active, Completed, External, Stage, type ScheduledEvent } from "@/stores/events";
import { guildIconURL, userAvatarURL } from "@/utils/cdn";
import { fullTimestamp } from "@/utils/dates";
import { userName } from "@/utils/names";
import { repeatDescription } from "@/views/events/EventSchedule";
import { eventDateLabel, useEventClock } from "@/views/events/EventTime";
import { CommunityBadge } from "@/views/guilds/Community";
import "./eventInviteCard.css";

export interface EventInviteCardProps {
  event: ScheduledEvent;
  date?: Occurrence;
  guild?: Pick<Guild, "id" | "name" | "icon"> & { features?: Guild["features"] };
  channel?: Pick<Channel, "id" | "type" | "name">;
  member: boolean;
  interested: boolean;
  connected: boolean;
  busy?: boolean;
  disabled?: boolean;
  actionTitle?: string;
  onOpen(): void;
  onGuild(): void;
  onLocation(): void;
  onAction(): void;
}

function descriptionNodes(nodes: MarkdownNode[], member: boolean): MarkdownNode[] {
  return nodes.map((node): MarkdownNode => {
    if (node.type === "emoji") return { type: "text", content: node.surrogate };
    if (node.type === "customEmoji") return { type: "text", content: `:${node.name}:` };
    if (!member) {
      switch (node.type) {
        case "mention": return { type: "text", content: `<@${node.userId}>` };
        case "roleMention": return { type: "text", content: `<@&${node.roleId}>` };
        case "channelMention": return { type: "text", content: `<#${node.channelId}>` };
        case "staticRouteLink": return { type: "text", content: `<id:${node.id}${node.itemId ? `:${node.itemId}` : ""}>` };
        case "commandMention": return { type: "text", content: `/${node.commandName}` };
      }
    }
    if (node.type === "list") return { ...node, items: node.items.map((item) => descriptionNodes(item, member)) };
    switch (node.type) {
      case "strong": case "em": case "u": case "s": case "spoiler": case "blockQuote": case "subtext": case "heading": case "link": case "paragraph":
        return { ...node, content: descriptionNodes(node.content, member) };
    }
    return node;
  });
}

export function EventInviteCard({ event, date, guild, channel, member, interested, connected, busy = false, disabled = false, actionTitle, onOpen, onGuild, onLocation, onAction }: EventInviteCardProps) {
  const start = date?.start ?? event.scheduled_start_time;
  const canceled = date?.canceled === true || event.status === 4;
  const pastOccurrence = !!date && Date.parse(date.originalStart) < Date.parse(event.scheduled_start_time);
  const ended = canceled || pastOccurrence || event.status === Completed;
  const live = !ended && event.status === Active && (!date || date.id === currentOccurrenceId(event));
  const external = event.entity_type === External;
  const now = useEventClock(start, !ended && !live);
  const minutes = Math.trunc((Date.parse(start) - now) / 60000);
  const soon = !ended && !live && minutes <= 60;
  const status = canceled ? t("fyBVRm") : live ? t(external ? "IyZxjH" : "X2K3/4") : soon ? minutes > 0 ? t("PQlCWk", { minutes }) : t("WINqKV") : eventDateLabel(start);
  const repeat = repeatDescription(repeatFor(event.recurrence_rule), start);
  const StatusIcon = ended && !canceled ? ClockIcon : CalendarIcon;
  const Location = external ? LocationIcon : event.entity_type === Stage ? StageIcon : VoiceNormalIcon;
  const location = external ? event.entity_metadata?.location : channel?.id === event.channel_id ? channel.name : undefined;
  const creator = event.creator;
  const creatorName = userName(creator);
  const icon = guild && guildIconURL(guild, 48);
  const time = <Text variant="body-sm/semibold" color={live ? "text-feedback-positive" : soon ? "text-brand" : "text-default"}><time dateTime={start} title={soon ? undefined : fullTimestamp(start)}>{status}</time></Text>;
  const label = !member ? "XpeFYr" : live ? external ? "GoCQxU" : connected ? "aW2YlJ" : "XpeFYr" : ended ? "Pj7Xrv" : "DlcqlU";
  const details = member && live && external;
  const actionIcon = member && !live && !ended ? interested ? CheckmarkLargeIcon : BellIcon : undefined;
  const active = !details && (!member || live || !ended && interested);
  return <div className={cx("eventInviteCard", member && "eventInviteClickable")} onClick={(click) => { click.stopPropagation(); if (member) onOpen(); }}>
    {event.image && <div className="eventInviteBanner" data-type="event-image" style={{ backgroundImage: `url(${proxied(`https://cdn.discordapp.com/guild-events/${event.id}/${encodeURIComponent(event.image)}.webp?size=1024`)})` }} />}
    <div className="eventInviteStatusRow">
      <div className={cx("eventInviteStatus", repeat && "eventInviteRecurring")}>
        <StatusIcon size="custom" width={20} height={20} color={canceled ? "var(--text-feedback-critical)" : live ? "var(--text-feedback-positive)" : "var(--text-brand)"} />
        <div className="eventInviteStatusLabel">
          {soon ? <Tooltip position="right" text={eventDateLabel(start)}>{time}</Tooltip> : time}
          {repeat && <Text variant="body-xs/normal">{repeat}</Text>}
        </div>
      </div>
      <div className="eventInviteSpacer" />
      {creator && creatorName && <Tooltip text={t("+3iypQ", { username: creatorName })}><img className="eventInviteCreator" src={userAvatarURL(creator, false, 20)} width={20} height={20} alt={creatorName} /></Tooltip>}
      {event.user_count != null && <Tooltip text={t("+DLsD8", { count: event.user_count })}><div className="eventInviteCount" role="group" aria-label={t("+DLsD8", { count: event.user_count })}><GroupIcon size="xxs" color="currentColor" /><Text variant="body-sm/normal">{event.user_count}</Text></div></Tooltip>}
    </div>
    <Heading level={3} variant="heading-lg/medium" className="eventInviteName">{member ? <button type="button" className="eventInviteTextButton" onClick={(click) => { click.stopPropagation(); onOpen(); }}>{event.name}</button> : event.name}</Heading>
    {event.description && <div className="eventInviteDescription markup"><Markdown nodes={descriptionNodes(parseGuildEvent(event.description), member)} guildId={member ? event.guild_id : undefined} animateEmoji={false} /></div>}
    <div className="eventInviteFooter">
      {guild && <div className="eventInviteGuild">
        <button type="button" className="eventInviteGuildIcon" disabled={!member} aria-label={guild.name} onClick={(click) => { click.stopPropagation(); onGuild(); }}>{icon ? <img src={icon} width={48} height={48} alt="" /> : <Text variant="body-md/medium">{guild.name.split(/\s+/).map((word) => word[0]).join("").slice(0, 3)}</Text>}</button>
        <div className="eventInviteGuildDetails">
          <div className="eventInviteGuildNameRow"><CommunityBadge guild={guild} /><Text variant="body-sm/medium" className="eventInviteGuildName">{member ? <button type="button" className="eventInviteTextButton" onClick={(click) => { click.stopPropagation(); onGuild(); }}>{guild.name}</button> : guild.name}</Text></div>
          {location && <div className="eventInviteLocation">{member && !external ? <button type="button" className="eventInviteLocationLink" onClick={(click) => { click.stopPropagation(); onLocation(); }}><Location size="xs" /><Text variant="body-xs/normal" className="eventInviteLocationText">{location}</Text></button> : <><Location size="xs" /><Text variant="body-xs/normal" className="eventInviteLocationText">{location}</Text></>}</div>}
        </div>
      </div>}
      <Button className="eventInviteAction" title={actionTitle} variant={active ? "success" : "secondary"} disabled={disabled || busy || member && ended} submitting={busy} icon={actionIcon} onClick={details ? undefined : (click) => { click.stopPropagation(); onAction(); }}>{t(label)}</Button>
    </div>
  </div>;
}
