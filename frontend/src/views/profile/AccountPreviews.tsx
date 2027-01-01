import { useEffect, useMemo, type ReactNode } from "react";
import { streamGame } from "@/discord/streamRequest";
import type { User } from "@/discord/types";
import { canonicalGameId, gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import { t, useLocale } from "@/i18n";
import { GameControllerIcon } from "@/icons";
import { useGameRecords } from "@/stores/actions/statusGames";
import { getApplication, isApplicationRestricted, loadApplication, useApplications } from "@/stores/applications";
import { useExperimentBucket } from "@/stores/experiments";
import { useActivities } from "@/stores/presence";
import { useCurrentUser } from "@/stores/user";
import { applicationIconURL } from "@/utils";
import { snowflake } from "@/utils/snowflake";
import { displayActivities } from "@/views/members/activity";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ActivityCards } from "./activities";
import { CardStack } from "./CardStack";
import { ActivityMenu } from "./activity/ActivityMenu";
import type { CardSurface } from "./activity/CardShell";
import { useBoardResource } from "./boardChoicesData";
import { boardGameAsset } from "./boardMedia";
import { miniProfileStat, useBoardIdentities, type WidgetConfig } from "./ProfileBoardApplication";
import { BoardClipPreview } from "./ProfileBoardClips";
import { profileWidgets } from "./profileContent";
import type { OpenProfile } from "./ProfileUpdates";
import type { ProfileData } from "./useProfileData";
import { StreamCard, useVoicePresence, VoiceCard } from "./VoiceCard";
import "@/views/guilds/accountPopout.css";

type Identities = NonNullable<ReturnType<typeof useBoardIdentities>>;
function MiniProfile({ app, profiles, open }: { app: ApplicationRecord; profiles?: Identities; open(): void }) {
  const locale = useLocale();
  const hideInvites = useStreamerMode(hideInstantInvites);
  const profile = profiles?.get(app.id);
  const result = useBoardResource<WidgetConfig[]>(`/applications/${app.id}/widget-configs`);
  const config = Array.isArray(result?.data) && result.data.find(row => row?.application_id === app.id && (row.status == null || row.status === "published"));
  const stat = profile && config && miniProfileStat(profile, config, app.id, locale, hideInvites);
  if (!stat) return null;
  return <button className="acp-mini up-overlay wc-focus-ring" type="button" onClick={open} aria-label={app.name}>
    <span><span>{app.icon && /^[\w-]+$/.test(app.icon) && <img alt="" src={applicationIconURL(app.id, app.icon, 16)} />}{app.name}</span>
      <strong>{stat.text}{stat.icon}</strong><span>View All Stats</span></span>
    {stat.art ?? <GameControllerIcon size="lg" />}
  </button>;
}

export function AccountWidgets({ data, open }: { data: ProfileData; open: OpenProfile }) {
  const clips = useExperimentBucket("2026-07-clips-on-profile-viewer") === 1;
  const widgets = useMemo(() => profileWidgets(data.profile?.widgets), [data.profile?.widgets]);
  const nsfw = useCurrentUser()?.nsfw_allowed;
  const apps = useMemo(() => widgets.flatMap(({ data }) => data.type === "application" ? [data.application_id] : []), [widgets]);
  const revision = useApplications(s => s.revision);
  useEffect(() => {
    for (const id of apps) if (!getApplication(id)) void loadApplication(id).catch(() => undefined);
  }, [apps]);
  const ids = useMemo(() => {
    const ids = new Set<string>();
    for (const { data } of widgets) {
      if ("games" in data) for (const item of data.games) ids.add(item.game_id);
      if (data.type !== "application") continue;
      const app = getApplication(data.application_id);
      const game = app && !isApplicationRestricted(app, nsfw) && canonicalGameId(app);
      if (snowflake(game)) ids.add(game);
    }
    return [...ids];
  }, [widgets, nsfw, revision]);
  const records = useGameRecords(ids);
  const icons: { id: string; name: string; src: string }[] = [];
  let visible = 0;
  for (const id of ids) {
    const game = records.get(id)?.game;
    if (!game || gameIsRestricted(game, nsfw)) continue;
    visible++;
    if (icons.length === 4) continue;
    const src = boardGameAsset(id, game.media?.icon, 48);
    if (src) icons.push({ id, name: game.name, src });
  }
  const eligible = widgets.filter(({ data }) => {
    if (data.type !== "application") return false;
    const app = getApplication(data.application_id);
    if (!app || isApplicationRestricted(app, nsfw)) return false;
    const gameId = canonicalGameId(app);
    const game = gameId && records.get(gameId)?.game;
    return !gameId || !!game && !gameIsRestricted(game, nsfw);
  });
  const profiles = useBoardIdentities(data.user?.id ?? "", eligible, false);
  const collection = widgets.find(widget => "games" in widget.data);
  const expand = () => open("widgets");
  return <CardStack label={t("Y55Tua")} expand={expand}>{widgets.map(widget => {
    const { id, data } = widget;
    if (data.type === "application") {
      const app = eligible.includes(widget) && getApplication(data.application_id);
      return app && <MiniProfile key={id} app={app} profiles={profiles} open={expand} />;
    }
    if (data.type === "clips_gallery") return clips && <BoardClipPreview key={id} clips={data.clips} open={() => open("widgets", id)} />;
    if (widget !== collection) return null;
    return <button key={id} type="button" className="up-overlay acp-games wc-focus-ring" aria-label={t("JjiwFx")} onClick={expand}>
      {t("JjiwFx")}<span>{icons.map(({ id, name, src }, index) => <span key={id}><img alt={name} src={src} />
        {index === icons.length - 1 && visible > 4 && <strong>+{visible - icons.length}</strong>}</span>)}</span>
    </button>;
  })}</CardStack>;
}

export function ProfileActivity({ user, guildId, isPrivate, surface = "popout", open, expand, close, streamRequest }: {
  user: User; guildId?: string | null; isPrivate?: boolean; surface?: CardSurface; open?: OpenProfile; expand(): void; close?(): void; streamRequest?: ReactNode;
}) {
  const activities = useActivities(user.id);
  const { stream, voice } = useVoicePresence(user.id, guildId);
  const live = displayActivities(activities), room = isPrivate ? undefined : voice;
  if (!live.length && !stream && !room) return null;
  const card = { userId: user.id, surface, onClose: close, menu: <ActivityMenu user={user} onClose={close} viewAll={surface === "popout" ? expand : undefined} /> };
  return <CardStack label={t("J6STd9")} expand={expand} more={live.length + Number(!!stream) + Number(!!room) > 1}>
    {stream ? <StreamCard {...card} channel={stream.channel} stream={stream.voice} /> :
      live.length ? <ActivityCards activities={live.slice(0, 1)} user={user} surface={surface} openOwnBoard={surface === "popout" ? open : undefined}
        streamRequest={streamGame(live[0]) && streamRequest} onClose={close} /> :
      room && <VoiceCard {...card} channel={room} />}
  </CardStack>;
}

export function AccountActivity({ id, open, expand, close }: { id: string; open: OpenProfile; expand(): void; close(): void }) {
  const me = useCurrentUser();
  return me?.id === id ? <ProfileActivity user={me} open={open} expand={expand} close={close} /> : null;
}
