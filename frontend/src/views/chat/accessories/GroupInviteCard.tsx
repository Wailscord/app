import type { ComponentProps, MouseEvent } from "react";
import { Button, Popout, Text } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { t } from "@/i18n";
import { canOpenInvitedGroup, type Invite } from "@/stores/actions/guilds";
import { useChannel } from "@/stores/channel";
import { getFriendNickname, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUser, getUser, useUserStore } from "@/stores/user";
import { channelIconURL } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { ParticipantList, ParticipantStack } from "../ParticipantStack";
import "./groupInviteCard.css";

function participants(local: Channel | undefined, supplied: User[] | undefined) {
  if (!local) {
    const unique = new Map<string, User>();
    for (const user of supplied ?? []) unique.set(user.id, user);
    return Array.from(unique.values());
  }
  const me = getCurrentUser();
  if (!me || !snowflake(me.id)) return;
  const users: User[] = [];
  for (const id of dmRecipientIds(local)) {
    const user = getUser(id) ?? local.recipients?.find((peer) => peer.id === id);
    if (user) users.push(user);
  }
  users.push(me);
  return users;
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function participantName(user: User, joined: boolean) {
  return (joined && text(getFriendNickname(user.id))) || text(user.global_name) || text(user.username);
}

function groupTitle(users: User[], joined: boolean) {
  const names: string[] = [];
  for (const user of users) {
    const name = participantName(user, joined);
    if (name) names.push(name);
    if (names.length === 4) break;
  }
  const [first, second, third] = names;
  switch (names.length) {
    case 0: return t("LJpTRF");
    case 1: return first;
    case 2: return t("gwRP0Y", { first, second });
    case 3: return t("/KSOKY", { first, second, third });
    default: return t("m5uYso", { first, second });
  }
}

function imageHash(value: unknown) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]+$/.test(value) ? value : null;
}

function cleanUser(user: User): User {
  const discriminator = typeof user.discriminator === "string" && /^\d{1,4}$/.test(user.discriminator) ? user.discriminator : "0";
  return { ...user, avatar: imageHash(user.avatar), discriminator };
}

function MemberCount(props: ComponentProps<typeof ParticipantList>) {
  const count = t("zRl6XR", { count: props.users.length });
  if (!props.users.length) return <Text variant="body-sm/medium" color="text-muted">{count}</Text>;
  return <Popout renderPopout={() => <ParticipantList {...props} />}>
    <button type="button" className="groupInviteCount body-sm/medium" onClick={(event) => event.stopPropagation()}>{count}</button>
  </Popout>;
}

export function GroupInviteCard({ invite, own, activate }: { invite: Invite; own: boolean; activate: () => void }) {
  const wire = invite.channel;
  const local = useChannel(wire?.id);
  useRelationshipStore((state) => state.v);
  useUserStore((state) => local ? state.v : 0);
  if (!wire || !canOpenInvitedGroup(wire) || (local && !canOpenInvitedGroup(local))) return null;
  const users = participants(local, wire.recipients)?.map(cleanUser);
  if (!users) return null;
  const joined = local != null;
  const channel = local ?? wire;
  const name = text(channel.name) || groupTitle(users, joined);
  const icon = imageHash(channel.icon);
  const image = icon && <img width={48} height={48} alt="" draggable={false} src={channelIconURL({ id: channel.id, icon }, 48)} />;
  const people = { users, channel: { id: channel.id }, name: (user: User) => participantName(user, joined) || t("30mdIx") };
  const title = <Text variant="heading-sm/medium" color="text-strong" tag="span" lineClamp={1}>{name}</Text>;
  function open(event: MouseEvent) {
    event.stopPropagation();
    activate();
  }
  return <div className="groupInviteCard">
    <Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{t(own ? "Fyamu8" : "2tr5Qz")}</Text>
    <div className="groupInviteRow">
      {image && (joined ? <button type="button" className="groupInviteIcon" aria-label={name} onClick={open}>{image}</button> : image)}
      <div className="groupInviteInfo">
        {joined ? <button type="button" className="groupInviteTitle" onClick={open}>{title}</button> : title}
        <MemberCount {...people} />
      </div>
      <ParticipantStack {...people} className="groupInviteAvatars" max={3} />
    </div>
    <Button fullWidth variant={joined ? "secondary" : "success"} disabled={joined} onClick={joined ? undefined : open}>
      {t(joined ? "cEnaWx" : "gVDdRn")}
    </Button>
  </div>;
}
