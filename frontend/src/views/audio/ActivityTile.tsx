import { OverflowCount, Avatar, Button, Text, Tooltip } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { getUser, isBlockedOrIgnored, useMember, useUser } from "@/stores";
import { useApplicationCover } from "@/stores/applicationCovers";
import { roomJoin, type ChannelRoom } from "@/stores/channelRooms";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { useAccess } from "@/stores/channelAccess";
import { activityJoinProblem } from "@/stores/channelActivity";
import { displayAvatarURL, displayName } from "@/utils";
import { applicationAssetURL } from "@/utils/cdn";
import { canShowRooms } from "@/views/activities/ChannelActivityMenu";
import { showActivityProblem } from "@/views/activities/joinProblem";

const MOST_AVATARS = 4;

function Player({ id, channel, size }: { id: string; channel: Channel; size: 24 | 32 | 56 }) {
  const user = useUser(id), member = useMember(channel.guild_id ?? "", id);
  return user && <Tooltip text={displayName(user, member)}><span><Avatar src={displayAvatarURL(user, member, channel.guild_id)} size={size} /></span></Tooltip>;
}

export function ActivityTile({ channel, room, width }: { channel: Channel; room: ChannelRoom; width: number }) {
  const { app, instance } = room;
  useMainActivityStore();
  const background = applicationAssetURL(app.id, useApplicationCover(app.id, "background"), 1024, "webp");
  const players = instance.participants.filter((p) => !isBlockedOrIgnored(p.user_id) && getUser(p.user_id));
  const first = players[0]?.user_id;
  const user = useUser(first), member = useMember(channel.guild_id ?? "", first ?? "");
  const username = user ? displayName(user, member) : "";
  const join = roomJoin(channel, room, canShowRooms);
  const denied = useAccess(() => activityJoinProblem(app, channel.id) === "hHGrWz");
  return <div className="callExtraTile callActivityTile" role="group" aria-label={t("YCvOsO", { activityName: app.name })} data-size={width > 400 ? "large" : width > 300 ? "medium" : "small"}>
    {background && <img className="callActivityArt" src={background} alt="" />}
    {!join?.joined && user && <>
      <div className="callActivityPlayers">
        {players.slice(0, MOST_AVATARS).map((p) => <Player key={p.user_id} id={p.user_id} channel={channel} size={width > 400 ? 56 : width > 300 ? 32 : 24} />)}
        {players.length > MOST_AVATARS && <Text tag="span" variant="body-sm/semibold" color="none"><OverflowCount count={players.length - MOST_AVATARS} /></Text>}
      </div>
      <Text className="callActivitySummary" variant="body-sm/normal" color="none" lineClamp={1}>{players.length > 1 ? t("cpe6CK", { username, count: players.length - 1 }) : t("7Uuia2", { username })}</Text>
      <Text className="callActivityName" variant="body-sm/normal" color="none" lineClamp={1}>{app.name}</Text>
      {join && !join.self && <Button variant="overlay-primary" size={width > 400 ? "medium" : "small"} submitting={join.joining} onClick={join.join}>{t("4i2vj+")}</Button>}
      {!join && denied && <Button variant="overlay-primary" size={width > 400 ? "medium" : "small"}
        onClick={() => showActivityProblem(app, channel.id, true)}>{t("4i2vj+")}</Button>}
    </>}
  </div>;
}
