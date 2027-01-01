import { useEffect, useMemo, useState, type ReactNode } from "react";
import { canonicalGameId } from "@/discord/games";
import { activityIsLive, type MemberActivityEntry } from "@/discord/memberActivity";
import { spotifyArtwork, spotifyEpisode, spotifyParty } from "@/discord/spotify";
import { streamGame } from "@/discord/streamRequest";
import type { Activity, User } from "@/discord/types";
import { Button, Text, Tooltip } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { UnknownGameIcon } from "@/icons";
import { t } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { useGameRecord } from "@/stores/actions/statusGames";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { can } from "@/stores/permission";
import { getActivities } from "@/stores/presence";
import { useRecentActivity } from "@/stores/recentActivity";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { useCurrentUser } from "@/stores/user";
import { getDiscoverableVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { CloudPlay } from "@/views/activities/CloudPlay";
import { ActivityType, displayActivities } from "@/views/members/activity";
import { ActivityBadges, ListeningTimeline } from "@/views/members/activity/ActivityBadges";
import { ActivityThumbnail, spotifyLink } from "@/views/members/activity/ActivityMedia";
import { providers } from "@/views/settings/connectionProviders";
import { ActivityMenu, useActivityGame, useOpenApp } from "./activity/ActivityMenu";
import { CardLine, CardShell, type CardSurface } from "./activity/CardShell";
import { activityHeading, activityProvider, CRUNCHYROLL_APP, STAGE_APP } from "./activity/heading";
import { LiveActions } from "./activity/LiveActions";
import { openActivityButton } from "./activityLinks";
import { canAddBoardGame, inRotation, readBoard } from "./boardDraft";
import { GameActivityWidget, GameStatPreview } from "./GameActivityWidget";
import { EMBEDDED } from "./gameJoin";
import { useUserProfile } from "./profileStore";
import type { OpenProfile } from "./ProfileUpdates";
import { reviewSpotifyLink, SpotifyButtons } from "./Spotify";
import { useSpotifyResource } from "./SpotifyResource";
import { openUserProfileModal } from "./UserProfileModal";
import { VoiceLine } from "./VoiceCard";
import "./spotify.css";

function AddToRotation({ id, owner, open }: { id: string; owner: string; open: OpenProfile }) {
  const game = useGameRecord(id);
  const { profile, loading, failed } = useUserProfile(owner, null);
  const widgets = useMemo(() => profile && readBoard(profile.widgets), [profile]);
  if (!game || !canAddBoardGame(game) || !widgets || failed || loading || inRotation(widgets, game.id)) return null;
  return <Button size="small" variant="secondary" fullWidth onClick={(event) => {
    event.stopPropagation();
    if (widgets.length >= 10 && !widgets.some(({ data }) => data.type === "current_games")) {
      showToast(t("PnKwcR", { maxWidgets: 10 }), { kind: "error" });
      return;
    }
    open("widgets", { currentGame: game });
  }}>{t("BjYzmC")}</Button>;
}

function PlayingAction({ applicationId, open }: { applicationId: string; open: OpenProfile }) {
  const owner = useCurrentUser();
  const app = useApplications(() => getApplication(applicationId));
  useEffect(() => { void loadApplication(applicationId).catch(() => undefined); }, [applicationId]);
  const gameId = app && canonicalGameId(app);
  return owner && snowflake(gameId) ? <AddToRotation id={gameId} owner={owner.id} open={open} /> : null;
}

function CardHeading({ activity }: { activity: Activity }) {
  const provider = activityProvider(activity);
  const details = provider && providers[provider];
  const Icon = details?.[1];
  return <>{activityHeading(activity)}{Icon && <Icon size="custom" width={12} height={12} color="var(--icon-muted)" aria-label={details[0]} />}</>;
}

interface Line { text?: string | null; href?: unknown }

export function activityLines(a: Activity): Line[] {
  const { type, name, details, state, party, assets, application_id: id, details_url, state_url } = a;
  const [count, max] = party?.size ?? [];
  if (id === STAGE_APP) {
    return [{ text: name }, { text: assets?.small_text }, { text: count != null && max != null ? t("JC/3xw", { numSpeakers: count, numListeners: max - count }) : undefined }];
  }
  const detail = { text: details, href: details_url }, line = { text: state, href: state_url };
  if (type !== ActivityType.PLAYING) {
    const href = assets && "large_url" in assets && typeof assets.large_url === "string" ? assets.large_url : undefined;
    return [details != null ? detail : { text: name }, line, { text: type === ActivityType.WATCHING ? undefined : assets?.large_text, href }];
  }
  if (!((a.flags ?? 0) & EMBEDDED) || count == null) return [{ text: name }, detail, party == null ? line : {}];
  return [{ text: name }, detail, line, { text: max ? t("u//9By", { count, max }) : t("IM4J4e", { count }) }];
}

function Lines({ lines, modal, open }: { lines: Line[]; modal: boolean; open?(): void }) {
  const text = lines.map(({ text, href }, index) => text?.trim() && <CardLine key={index} title={!index} modal={modal}>
    {typeof href === "string" ? <a className="up-textLink" {...contentLink(href)}>{text.trim()}</a> : text.trim()}</CardLine>);
  return open ? <button type="button" className="pa-link wc-focus-ring" onClick={open}>{text}</button> : <div>{text}</div>;
}

export function WordedTime({ start, end, now }: { start?: number; end?: number; now: number }) {
  if (start == null && end == null) return null;
  const seconds = Math.max(0, Math.floor((end != null ? end - now : now - Number(start)) / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600) % 24;
  const duration = `${hours ? `${pad(hours)}:` : ""}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  return <Text variant="body-xs/normal" color="text-muted">{t(end != null ? "I/J7vI" : "M9Fexd", { duration })}</Text>;
}

function useLiveEntry(activity: Activity, userId: string): MemberActivityEntry {
  const { entries } = useRecentActivity(userId);
  const { application_id: id, name, details, type } = activity;
  const found = entries?.find((entry) => activityIsLive(entry) && "application_id" in entry.extra && entry.extra.application_id === id &&
    (entry.content_type !== 2 || entry.extra.media_title === details));
  if (found) return found;
  const base = { id: userId, author_type: 1 as const, author_id: userId, participants: [], traits: [] };
  if (type === ActivityType.WATCHING) return { ...base, content_type: 2, extra: { application_id: id ?? "", media_title: details ?? name, media_assets_large_text: activity.assets?.large_text } };
  if (type === ActivityType.LISTENING) return { ...base, content_type: 5, extra: { entries: [] } };
  if ((activity.flags ?? 0) & EMBEDDED) return { ...base, content_type: 8, extra: { application_id: id ?? "", activity_name: name } };
  return { ...base, content_type: 1, extra: { application_id: id ?? "", game_name: name } };
}

function LiveBadges({ activity, entry }: { activity: Activity; entry: MemberActivityEntry }) {
  const { type, application_id: id, timestamps, created_at: created } = activity;
  const finite = (type === ActivityType.LISTENING || type === ActivityType.WATCHING) && timestamps?.start != null && timestamps.end != null;
  if (type === ActivityType.STREAMING || id === STAGE_APP || finite || (timestamps?.start ?? created) == null) return null;
  const shown = (activity.flags ?? 0) & EMBEDDED ? { ...activity, party: undefined, state: undefined } : activity.party ? activity : { ...activity, state: undefined };
  return <div className="pa-badges"><ActivityBadges entry={entry} activity={shown} location={entry.content_type === 5 ? "card" : "hero"} /></div>;
}

function useOpenActivity(activity: Activity, userId: string, onClose?: () => void) {
  const frame = !!((activity.flags ?? 0) & EMBEDDED), me = useCurrentUser();
  const openApp = useOpenApp(frame ? activity.application_id : undefined, onClose);
  const openGame = useActivityGame(!frame && activity.type === ActivityType.PLAYING ? activity.application_id : undefined);
  if (frame) return openApp;
  if (openGame) return openGame;
  if (activity.application_id === CRUNCHYROLL_APP && me?.id !== userId && activity.buttons?.length) return () => void openActivityButton(activity, userId, 0).catch(() => undefined);
}

function useActivityVoice(activity: Activity, userId: string) {
  const voice = useVoiceStateStore(() => (activity.flags ?? 0) & EMBEDDED ? getDiscoverableVoiceState(userId) : undefined);
  return useAccess(() => {
    const channel = voice?.session_id === activity.session_id ? getChannel(voice?.channel_id) : undefined;
    return channel?.guild_id && can(Permissions.VIEW_CHANNEL, channel) ? channel : undefined;
  });
}

interface CardProps { user: User; activity: Activity; surface: CardSurface; menu?: ReactNode; onClose?(): void; actions?: ReactNode; children?: ReactNode }

function ActivityCard({ user, activity, surface, menu, onClose, actions, children }: CardProps) {
  const modal = surface === "modal";
  const entry = useLiveEntry(activity, user.id), room = useActivityVoice(activity, user.id);
  const open = useOpenActivity(activity, user.id, modal ? undefined : onClose);
  const lines = activityLines(activity);
  const { start, end } = activity.timestamps ?? {};
  const timed = (activity.type === ActivityType.LISTENING || activity.type === ActivityType.WATCHING) && start != null && end != null && end > start;
  const row = actions && <div className="pa-actions" data-modal={modal || undefined}>{actions}</div>;
  return <CardShell userId={user.id} surface={surface} menu={menu} onClose={onClose} heading={<CardHeading activity={activity} />} name={lines[0].text ?? undefined}>
    <div className="up-activityContent">
      {!user.bot && <ActivityThumbnail className={activity.application_id === CRUNCHYROLL_APP ? "pa-image is-poster" : "pa-image"} entry={entry} activity={activity}
        size={modal ? 100 : 60} showCover={false} onClick={open} ariaLabel={activity.name} />}
      <div className="pa-details">
        <Lines lines={lines} modal={modal} open={open} />
        {!user.bot && <LiveBadges activity={activity} entry={entry} />}
        {timed && <ListeningTimeline start={start} end={end} />}
        {modal && row}
      </div>
    </div>
    {room && <VoiceLine channel={room} onClose={onClose} />}
    {!modal && row}
    {children}
  </CardShell>;
}

export function SpotifyCard({ userId, activity, surface = "popout", menu, voice, onClose }: {
  userId: string; activity: Activity; surface?: CardSurface; menu?: ReactNode; voice?: { current(): boolean; close(): void }; onClose?(): void;
}) {
  const modal = surface === "modal";
  const current = () => !isBlockedOrIgnored(userId) && getActivities(userId).includes(activity) && voice?.current() !== false;
  const link = (href: string) => void reviewSpotifyLink(href, current);
  const resource = useSpotifyResource(userId, activity, current, link);
  const track = spotifyLink(spotifyEpisode(activity) ? "episode" : "track", activity.sync_id);
  const image = proxied(spotifyArtwork(activity));
  const album = resource();
  const { start, end } = activity.timestamps ?? {};
  const actions = <SpotifyButtons userId={userId} activity={activity} modal={modal} current={voice?.current} onAction={voice?.close} />;
  const timeline = typeof start === "number" && typeof end === "number" && end > start && <ListeningTimeline start={start} end={end} />;
  const body = <><div className="up-activityContent">
    {image ? <button className="up-spotifyCover wc-focus-ring" type="button" disabled={!album} onClick={album}>
      <Tooltip text={activity.assets?.large_text}><img className="up-activityImage" src={image} alt={activity.assets?.large_text ?? activity.name} /></Tooltip>
    </button> : <div className="up-activityImage up-activityFallback"><UnknownGameIcon size="custom" width="100%" height="100%" color="currentColor" /></div>}
    <div className="pa-details">
      <div>
        <CardLine title modal={modal} onClick={track ? () => link(track) : undefined}>{activity.details ?? activity.name}</CardLine>
        <CardLine modal={modal} className="up-songLine">{activity.state?.split("; ").map((name, i) => {
          const open = track && resource(i);
          return <span key={i}>{i > 0 && ", "}{open ? <button type="button" onClick={open}>{name}</button> : name}</span>;
        })}</CardLine>
      </div>
      {!voice && timeline}
      {modal && actions}
    </div>
  </div>
  {voice && timeline}
  {!modal && actions}</>;
  if (voice) return <section className="up-spotify vu-listening"><Text variant="body-xs/medium" color="text-muted">{t("ep6av7")}</Text>{body}</section>;
  return <CardShell className="up-spotify" userId={userId} surface={surface} menu={menu} onClose={onClose} heading={<CardHeading activity={activity} />}
    name={activity.details ?? activity.name}>{body}</CardShell>;
}

export function ActivityButtons({ userId, activity, modal, current, onAction }: {
  userId: string; activity: Activity; modal: boolean; current?: () => boolean; onAction?(): void;
}) {
  const me = useCurrentUser();
  const [pending, setPending] = useState<number>();
  if (!me || me.id === userId || !Array.isArray(activity.buttons)) return null;
  const crunchyroll = activity.application_id === "981509069309354054";
  return <div className={modal ? "up-activityButtons modal" : "up-activityButtons"}>
    {activity.buttons.map((label, index) => index < 2 && typeof label === "string" && label.trim() &&
      <Button key={index} size="small" variant="secondary" disabled={pending != null} submitting={pending === index}
        onClick={async (event) => {
          event.stopPropagation();
          if (pending != null || current?.() === false) return;
          setPending(index);
          onAction?.();
          try { await openActivityButton(activity, userId, index, current); }
          catch (error) {
            if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("beHwVL"), { kind: "error" });
          } finally { setPending(undefined); }
        }}>{crunchyroll ? t("I6JG46") : label}</Button>)}
  </div>;
}

export function ActivityCards({ activities, user, surface, hidden, openOwnBoard, onClose, streamRequest }: {
  activities: readonly Activity[]; user: User; surface: CardSurface; hidden?: boolean; openOwnBoard?: OpenProfile; onClose?: () => void; streamRequest?: ReactNode;
}) {
  const shown = displayActivities(activities);
  const game = streamRequest && shown.find(streamGame);
  const self = useCurrentUser()?.id === user.id, modal = surface === "modal";
  const viewAll = surface === "popout" ? () => { onClose?.(); openUserProfileModal(user.id, undefined, "activity"); } : undefined;
  return <>{shown.map((activity) => {
    const id = snowflake(activity.application_id) ? activity.application_id : undefined, playing = activity.type === ActivityType.PLAYING;
    const card = { activity, surface, onClose, menu: hidden ? undefined : <ActivityMenu user={user} activity={activity} onClose={onClose} viewAll={viewAll} /> };
    if (spotifyParty(activity)) return <SpotifyCard key={activity.party?.id} {...card} userId={user.id} />;
    const actions = hidden ? undefined : self ? openOwnBoard && playing && id && <PlayingAction applicationId={id} open={openOwnBoard} /> :
      <>{activity === game && streamRequest}<LiveActions user={user} activity={activity} surface={surface} onClose={onClose} /></>;
    return <ActivityCard key={id ?? `${activity.type}:${activity.name}`} {...card} user={user} actions={actions}>
      {!modal && playing && id && <GameActivityWidget applicationId={id} userId={user.id}>{(stat) => stat && <GameStatPreview stat={stat} close={onClose} />}</GameActivityWidget>}
      {modal && !self && !hidden && playing && id && <CloudPlay source={id} surface="modal" onClose={onClose} />}
    </ActivityCard>;
  })}{!game && streamRequest}</>;
}
