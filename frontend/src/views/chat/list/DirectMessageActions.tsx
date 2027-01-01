import { useState } from "react";
import { Button, Text, cx } from "@/components/common";
import { RelationshipType, type Channel, type Message, type User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { getGuild, useRelationship } from "@/stores";
import { acceptFriendRequest, addFriend, blockUser, removeRelationship } from "@/stores/actions";
import { useMessageStore } from "@/stores/message";
import { useGameFriendship } from "@/stores/relationship";
import { useUserStore } from "@/stores/user";
import { displayName, guildIconURL } from "@/utils";
import { openModal } from "@/views/menus/shared";
import { guildAcronym } from "@/views/guilds";
import { openUserProfileModal, useUserProfile } from "@/views/profile";
import { ReportMessage } from "../message/ReportMessage";
import { AppActions } from "./AppActions";

const LOCATION = "DM Channel";

function MutualServers({ user }: { user: User }) {
  const { profile } = useUserProfile(user.id, null, { bot: user.bot });
  const guilds = profile?.mutual_guilds ?? [];
  if (!guilds.length) return <div className="mutualServers"><Text variant="body-sm/normal">{t("zjVh8h")}</Text></div>;
  return <button type="button" className="mutualServers wc-focus-ring" onClick={() => openUserProfileModal(user.id, undefined, "servers")}>
    <span className="guildIcons">{guilds.slice(0, 3).map(({ id }) => {
      const guild = getGuild(id);
      if (!guild) return null;
      const src = guildIconURL(guild, 24);
      return src ? <img key={id} className="guildIcon" src={src} alt="" /> : <span key={id} className="guildIcon">{guildAcronym(guild.name)}</span>;
    })}</span>
    <Text tag="span" variant="body-sm/normal" color="none">{t("eE3oep", { count: guilds.length })}</Text>
  </button>;
}

function spamEvidence(messages: readonly Message[], userId: string) {
  let found = messages.find(({ author }) => author.id === userId);
  for (const message of messages) {
    if (!found || message.author.id !== userId) break;
    if (message.content.length > found.content.length) found = message;
  }
  return found;
}

function ReportSpam({ channel, user }: { channel: Channel; user: User }) {
  const message = useMessageStore((s) => spamEvidence(s.channels.get(channel.id)?.messages ?? [], user.id));
  const owner = useUserStore((s) => s.authSession);
  if (!owner || !message) return null;
  return <Button size="small" variant="danger" onClick={() => openModal((close) =>
    <ReportMessage message={message} owner={owner} onClose={close} firstDM />)}>{t("HHZmDn")}</Button>;
}

function useRelationshipChange() {
  const [error, setError] = useState<string>();
  const run = (change: () => Promise<unknown>) => () => {
    setError(undefined);
    change().catch((reason: unknown) => {
      if (!(reason instanceof DOMException && reason.name === "AbortError")) setError(reason instanceof Error ? reason.message : String(reason));
    });
  };
  return { error, run };
}

function PersonActions({ channel, user }: { channel: Channel; user: User }) {
  const relationship = useRelationship(user.id);
  const gameFriend = useGameFriendship(user.id).friends.length > 0;
  const { error, run } = useRelationshipChange();
  const type = relationship?.type ?? 0;
  const remove = run(() => removeRelationship(user.id, LOCATION));
  const block = type !== RelationshipType.BLOCKED &&
    <Button size="small" variant="secondary" onClick={run(() => blockUser(user.id, LOCATION))}>{t("l4Emac")}</Button>;
  const report = (type === 0 || type === RelationshipType.BLOCKED || type === RelationshipType.INCOMING_REQUEST) && <ReportSpam channel={channel} user={user} />;
  const notice = error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>;
  if (relationship && type === RelationshipType.INCOMING_REQUEST) return <div className="dmRequest">
    <Text variant="body-sm/normal" color="text-default">{tx("uIomXw", { username: displayName(user, null, relationship) })}</Text>
    <div className="dmButtons">
      <Button size="small" onClick={run(() => acceptFriendRequest(relationship, LOCATION))}>{t("+WbSn5")}</Button>
      <Button size="small" variant="secondary" onClick={remove}>{t("rQSndv")}</Button>
      {block}{report}
    </div>
    {notice}
  </div>;
  return <>
    <div className="dmButtons">
      {type === 0 && <Button size="small" onClick={run(() => addFriend(user.id, LOCATION))}>{t(gameFriend ? "LAcY7m" : "w5uwoI")}</Button>}
      {type === RelationshipType.FRIEND && <Button size="small" variant="secondary" onClick={remove}>{t("cvSt1J")}</Button>}
      {type === RelationshipType.BLOCKED && <Button size="small" variant="secondary" onClick={remove}>{t("XyHpKH")}</Button>}
      {type === RelationshipType.OUTGOING_REQUEST && <Button size="small" disabled>{t("xMH6vD")}</Button>}
      {block}{report}
    </div>
    {notice}
  </>;
}

export function DirectMessageActions({ channel, user }: { channel: Channel; user: User }) {
  const stacked = useRelationship(user.id)?.type === RelationshipType.INCOMING_REQUEST;
  return <div className={cx("dmActions", stacked && "stacked")}>
    <MutualServers user={user} />
    {user.bot ? <div className="dmButtons"><AppActions channel={channel} user={user} /><ReportSpam channel={channel} user={user} /></div>
      : <PersonActions channel={channel} user={user} />}
  </div>;
}
