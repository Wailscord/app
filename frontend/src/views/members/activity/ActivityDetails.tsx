import { Children, type ReactNode } from "react";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { Activity, Channel, User } from "@/discord/types";
import { Button } from "@/components/common";
import { t } from "@/i18n";
import { AppsIcon, DoorEnterIcon, UserPlayIcon } from "@/icons";
import { launchChannelPlay } from "@/stores/actions/mainActivity";
import { getPublicActivity, isApplicationRestricted } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { channelActivityTarget, useChannelActivity } from "@/stores/channelActivity";
import { getCurrentUser } from "@/stores/user";
import { CloudPlayButton, useGameOffer } from "@/views/activities/CloudPlay";
import { launcherAllowed, useAppLauncher } from "@/views/composer/appLauncher";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { desktopJoinable, SUPPORTS_JOIN_URL } from "@/views/profile/gameJoin";
import { useProfileJoinAction } from "@/views/profile/ProfileGameActions";
import { useSpotifyActions } from "@/views/profile/Spotify";
import { ActivityHero } from "./ActivityArt";
import { ActivityReply } from "./ActivityReply";
import { useActivityRoom } from "./ActivityRoom";

interface Props {
  entry: MemberActivityEntry;
  stat?: import("@/views/profile/GameActivityWidget").GameStat;
  channel: Channel;
  author: User;
  activity?: Activity;
  close(): void;
  current(): boolean;
}

type Room = ReturnType<typeof useActivityRoom>;

function Interactions({ card, room, actions }: { card: Props; room: Room; actions: ReactNode[] }) {
  return <div className="maInteractions">
    {room.header}
    <ActivityReply {...card} hasHeader={!!room.header} actions={Children.toArray(actions.length || !room.action ? actions : [room.action])} />
  </div>;
}

function GameControls({ card, room, id }: { card: Props & { activity: Activity }; room: Room; id: string }) {
  const { activity, author, close, current } = card;
  const { play, local } = useGameOffer(id, "popout", close, !((activity.flags ?? 0) & SUPPORTS_JOIN_URL));
  const join = useProfileJoinAction({ userId: author.id, applicationId: id, activity, surface: "popout", current, onClose: close, local });
  const actions = play ? [<CloudPlayButton play={{ ...play, start: () => { if (current()) play.start(); } }} surface="popout" />] : join ? [join] : [];
  return <Interactions card={card} room={room} actions={actions} />;
}

function AppControls({ card, room, id }: { card: Props; room: Room; id: string }) {
  const { channel, close, current, entry } = card;
  const embedded = entry.content_type === 8;
  const app = usePublicActivity(id);
  const { play } = useGameOffer(id, "popout", close);
  const launcher = useAppLauncher(channel.id);
  const allowed = useAccess(() => embedded && !!app?.embedded_surfaces?.includes(0) && !isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed) && launcherAllowed(channel));
  const { target, instance, joined } = useChannelActivity(embedded ? app : undefined, room.app?.location.channel_id);
  const actions: ReactNode[] = [];
  if (play) actions.push(<CloudPlayButton key="cloud" surface="popout" play={{ ...play, start: () => { if (current()) play.start(); } }} />);
  if (app && instance && instance === room.app && target?.instanceId) {
    actions.push(<Button key="join" fullWidth icon={DoorEnterIcon} disabled={joined} onClick={() => {
      if (!current() || getPublicActivity(id) !== app || channelActivityTarget(app, target.channelId)?.instanceId !== target.instanceId) return;
      close();
      launchChannelPlay(app, target);
    }}>{t(joined ? "DPfdsq" : "VJlc0S")}</Button>);
  } else if (!play && app && allowed && launcher) {
    actions.push(<Button key="view" fullWidth icon={AppsIcon} onClick={() => {
      if (!current() || !launcherAllowed(channel) || getPublicActivity(id) !== app || isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed)) return;
      close();
      launcher({ ...app, description: app.description ?? undefined });
    }}>{t("GDWYR8")}</Button>);
  }
  return <Interactions card={card} room={room} actions={actions} />;
}

function ListenControls({ card, room }: { card: Props; room: Room }) {
  const spotify = useSpotifyActions(card.author.id, card.activity, card.current);
  const actions = spotify && !spotify.syncDisabled ? [<Button key="listen" icon={UserPlayIcon} fullWidth
    onClick={spotify.sync}>{t("eU3inB")}</Button>] : [];
  return <Interactions card={card} room={room} actions={actions} />;
}

export function ActivityDetails(card: Props) {
  const { entry, activity } = card;
  const room = useActivityRoom(entry, card.channel, card.current, card.close);
  const { streamPreview, streaming, streamAction } = room;
  const appId = entry.content_type === 1 || entry.content_type === 8 ? entry.extra.application_id : undefined;
  return <>
    <ActivityHero {...card} streamPreview={streamPreview} streaming={entry.content_type === 1 && streaming} streamAction={streamAction} />
    {entry.content_type === 5 && entry.extra.entries[0]?.media.provider === 1 ? <ListenControls card={card} room={room} /> :
      appId && entry.content_type === 1 && activity && desktopJoinable(activity) ?
      <GameControls card={{ ...card, activity }} room={room} id={appId} /> : appId ?
      <AppControls card={card} room={room} id={appId} /> : <Interactions card={card} room={room} actions={[]} />}
  </>;
}
