import { Avatar, Heading, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { InviteCounts, inviteHeadline } from "@/markdown/InviteSummary";
import type { Invite } from "@/stores/actions/guilds";
import { applicationIconURL, channelIconURL, guildIconURL, userAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { inviteEvent } from "@/stores/eventInvites";
import { eventImage, type ScheduledEvent } from "@/stores/events";
import { EventTime } from "@/views/events/EventTime";
import { GuildBadge } from "@/views/guilds/GuildBadge";
import "./inviteHeader.css";

function smallServer({ guild, inviter, approximate_member_count: members = 0 }: Invite) {
  return !!inviter && members <= 100 && !guild?.features?.includes("COMMUNITY");
}

function Artwork({ invite, personal }: { invite: Invite; personal: boolean }) {
  const { guild, inviter, target_application: app } = invite;
  if (app?.icon) return <img className="inviteHeaderIcon" width={100} height={100} src={applicationIconURL(app.id, app.icon)} alt="" />;
  if (inviter && (personal || !guild)) return <Avatar size={80} src={userAvatarURL(inviter, false, 160)} />;
  return guild?.icon ? <img className="inviteHeaderIcon" width={64} height={64} src={guildIconURL(guild, 128)} alt="" /> : null;
}

function EventHeader({ event }: { event: ScheduledEvent }) {
  const image = eventImage(event, 512);
  return <div className="inviteHeader eventHeader">
    {image && <img className="inviteHeaderEvent" src={image} alt="" />}
    <EventTime event={event} />
    <Heading variant="heading-xl/semibold" level={1} className="inviteHeaderTitle"><bdi>{event.name}</bdi></Heading>
    {event.description && <Text variant="body-sm/normal">{event.description}</Text>}
  </div>;
}

export function InvitePresenter({ invite }: { invite: Invite }) {
  const { guild, approximate_presence_count: online } = invite;
  if (!guild) return null;
  const icon = guildIconURL(guild, 80);
  return <div className="invitePresenter">
    <Heading variant="heading-sm/medium" color="text-muted">{t("Eabu1z")}</Heading>
    <div>
      {icon && <img width={40} height={40} src={icon} alt="" />}
      <div><Heading variant="heading-xs/semibold">{guild.name}</Heading>
        {!!online && <Text variant="body-sm/normal">{t("LC+S+m", { membersOnline: online })}</Text>}</div>
    </div>
    {guild.description && <Text variant="body-sm/normal">{guild.description}</Text>}
  </div>;
}

export function InviteHeader({ invite, register }: { invite: Invite; register?: boolean }) {
  const event = register && inviteEvent(invite);
  if (event) return <EventHeader event={event.event} />;
  const { guild, channel, inviter, target_application: app } = invite;
  const personal = smallServer(invite), friend = !guild && !channel && !!inviter;
  const username = inviter ? displayName(inviter) : "";
  const icon = guild ? personal && !app && guild.icon && guildIconURL(guild, 64) : channel?.icon && channelIconURL(channel, 64);
  const name = app ? app.name : guild ? guild.name : channel?.name || username;
  return <div className="inviteHeader">
    <Artwork invite={invite} personal={personal} />
    {!friend && <Text variant="body-md/normal">{inviteHeadline(invite)}</Text>}
    <Heading variant="heading-xl/semibold" level={1} className="inviteHeaderTitle">
      {guild && !app && <GuildBadge guild={{ ...guild, features: guild.features ?? [] }} />}
      {icon && <img width={32} height={32} src={icon} alt="" />}
      <bdi>{friend ? t("4aF92R", { username }) : name}</bdi>
    </Heading>
    {friend && <Text variant="body-md/normal">{tx(register ? "6r4JiR" : "Quj7HX", { username })}</Text>}
    {app && guild && <Text variant="body-md/normal">{t("3gg9fF")} <strong>{guild.name}</strong></Text>}
    {!app && !friend && <InviteCounts invite={invite} />}
  </div>;
}
