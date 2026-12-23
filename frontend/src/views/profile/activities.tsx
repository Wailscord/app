import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { canonicalGameId } from "@/discord/games";
import { spotifyArtwork, spotifyEpisode, spotifyParty } from "@/discord/spotify";
import { streamGame } from "@/discord/streamRequest";
import type { Activity } from "@/discord/types";
import { Button, Text, Tooltip } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { GameControllerIcon, MusicIcon, TvIcon, type IconProps } from "@/icons";
import { t } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { useGameRecord } from "@/stores/actions/statusGames";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { useCurrentUser, useUser } from "@/stores/user";
import { getActivities } from "@/stores/presence";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { snowflake } from "@/utils/snowflake";
import { canAddBoardGame, inRotation, readBoard } from "./boardDraft";
import { useUserProfile } from "./profileStore";
import type { OpenProfile } from "./ProfileUpdates";
import { ActivityType, displayActivities, isSpotify } from "@/views/members/activity";
import { providers } from "@/views/settings/connectionProviders";
import { ListeningTimeline } from "@/views/members/activity/ActivityBadges";
import { spotifyLink } from "@/views/members/activity/ActivityMedia";
import { reviewSpotifyLink, SpotifyButtons } from "./Spotify";
import { useSpotifyResource } from "./SpotifyResource";
import "./spotify.css";
import { ActivityMenu } from "./activity/ActivityMenu";
import { activityHeading, activityProvider, STAGE_APP } from "./activity/heading";
import { ProfileGameActions } from "./ProfileGameActions";
import { GameActivityWidget, GameStatPreview } from "./GameActivityWidget";
import { openUserProfileModal } from "./UserProfileModal";
import { openActivityButton } from "./activityLinks";

function activityAsset(a: Activity): string | undefined {
  const image = a.assets?.large_image;
  if (image == null) return undefined;
  if (image.startsWith("spotify:")) return proxied(spotifyArtwork(a));
  if (image.startsWith("mp:")) return proxied(`https://media.discordapp.net/${image.slice(3)}`);
  if (a.application_id != null) return proxied(`https://cdn.discordapp.com/app-assets/${a.application_id}/${image}.png`);
  return undefined;
}

function Elapsed({ start, end, now }: { start?: number; end?: number; now: number }) {
  if (start == null) return null;
  const seconds = Math.max(0, Math.floor(((end ?? now) - start) / 1000));
  const text = `${Math.floor(seconds / 3600) > 0 ? `${Math.floor(seconds / 3600)}:` : ""}${Math.floor(seconds / 60) % 60}:${String(seconds % 60).padStart(2, "0")}`;
  return <Text variant="body-xs/normal" color="text-subtle">{text}</Text>;
}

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

function CardHeading({ activity, fallback, menu }: { activity: Activity; fallback: ComponentType<IconProps>; menu?: ReactNode }) {
  const provider = activityProvider(activity);
  const Icon = provider && providers[provider][1] || fallback;
  return <div className="up-activityHeading">
    <Text variant="body-xs/semibold" color="text-strong" className="up-activityPlatform">{activityHeading(activity)}
      <Icon size="custom" width={12} height={12} color="var(--icon-muted)" aria-label={provider && providers[provider][0]} />
    </Text>
    {menu}
  </div>;
}

function activityLines(a: Activity) {
  const { type, name, details, state, party, assets, application_id: id } = a;
  const artists = isSpotify(a) ? state?.split("; ").join(", ") : state;
  if (id === STAGE_APP) {
    const [speakers, size] = party?.size ?? [];
    return [name, assets?.small_text, speakers != null && size != null ? t("JC/3xw", { numSpeakers: speakers, numListeners: size - speakers }) : undefined];
  }
  if (type !== ActivityType.PLAYING) return [details ?? name, artists, type === ActivityType.WATCHING || type === ActivityType.LISTENING ? undefined : assets?.large_text];
  const [count, max] = party?.size ?? [];
  const size = count ? max ? t("u//9By", { count, max }) : t("IM4J4e", { count }) : undefined;
  return [name, details, [artists, size].filter(Boolean).join(" ")];
}

function WordedTime({ start, end, now }: { start?: number; end?: number; now: number }) {
  if (start == null && end == null) return null;
  const seconds = Math.max(0, Math.floor((end != null ? end - now : now - Number(start)) / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600) % 24;
  const duration = `${hours ? `${pad(hours)}:` : ""}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  return <Text variant="body-xs/normal" color="text-muted">{t(end != null ? "I/J7vI" : "M9Fexd", { duration })}</Text>;
}

export function ActivityCard({ activity: a, menu, worded, children }: { activity: Activity; menu?: ReactNode; worded?: boolean; children?: ReactNode }) {
  const [now, setNow] = useState(Date.now());
  const start = a.timestamps?.start, timed = start != null || !!worded && a.timestamps?.end != null;
  useEffect(() => {
    if (!timed) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [timed]);
  const spotify = isSpotify(a);
  const image = activityAsset(a);
  const Icon = spotify || a.type === ActivityType.LISTENING ? MusicIcon : a.type === ActivityType.STREAMING || a.type === ActivityType.WATCHING ? TvIcon : GameControllerIcon;
  const [title, ...lines] = activityLines(a);
  const timestamps = a.timestamps;
  const duration = timestamps?.start != null && timestamps.end != null ? timestamps.end - timestamps.start : 0;
  return <section className="up-overlay up-card up-activityCard">
    <CardHeading activity={a} fallback={Icon} menu={menu} />
    <div className="up-activityContent">{image != null ? <Tooltip text={a.assets?.large_text ?? a.name}><img className="up-activityImage" src={image} alt="" /></Tooltip> : <div className="up-activityImage up-activityFallback"><Icon size="md" color="currentColor" /></div>}
      <div className="up-activityText"><Text variant="heading-xs/semibold" color="text-strong">{title}</Text>
        {lines.map((line, index) => line && <Text key={index} variant="body-xs/normal">{line}</Text>)}
        {worded ? <WordedTime {...timestamps} now={now} /> : <Elapsed start={timestamps?.start} now={now} />}
      </div>
    </div>
    {spotify && duration > 0 && <div className="up-spotifyProgress"><div style={{ width: `${Math.min(100, Math.max(0, ((now - (timestamps?.start ?? 0)) / duration) * 100))}%` }} /></div>}
    {a.type === ActivityType.STREAMING && a.url != null && <a className="up-streamLink" {...contentLink(a.url)}>{t("GDWYR8")}</a>}
    {children}
  </section>;
}

export function SpotifyCard({ userId, activity, modal, menu, voice }: {
  userId: string; activity: Activity; modal: boolean; menu?: ReactNode; voice?: { current(): boolean; close(): void };
}) {
  const current = () => !isBlockedOrIgnored(userId) && getActivities(userId).includes(activity) && voice?.current() !== false;
  const link = (href: string) => void reviewSpotifyLink(href, current);
  const resource = useSpotifyResource(userId, activity, current, link);
  const track = spotifyLink(spotifyEpisode(activity) ? "episode" : "track", activity.sync_id);
  const image = activityAsset(activity);
  const album = resource();
  const { start, end } = activity.timestamps ?? {};
  const actions = <SpotifyButtons userId={userId} activity={activity} modal={modal} current={voice?.current} onAction={voice?.close} />;
  const timeline = typeof start === "number" && typeof end === "number" && end > start && <ListeningTimeline start={start} end={end} />;
  return <section className={voice ? "up-spotify vu-listening" : `up-overlay up-card up-activityCard up-spotify${modal ? " modal" : ""}`}>
    {voice ? <Text variant="body-xs/medium" color="text-muted">{t("ep6av7")}</Text> :
      <CardHeading activity={activity} fallback={MusicIcon} menu={menu} />}
    <div className="up-activityContent">
      {image ? <button className="up-spotifyCover wc-focus-ring" type="button" disabled={!album} onClick={album}>
        <img className="up-activityImage" src={image} alt={activity.assets?.large_text ?? activity.name} />
      </button> : <div className="up-activityImage up-activityFallback"><MusicIcon size="md" color="currentColor" /></div>}
      <div className="up-activityText">
        <Text variant="heading-xs/semibold" color="text-strong" className="up-songLine">{track ?
          <button type="button" onClick={() => link(track)}>{activity.details ?? activity.name}</button> : activity.details ?? activity.name}</Text>
        <Text variant="body-xs/normal" className="up-songLine">{activity.state?.split("; ").map((name, i) => {
          const open = track && resource(i);
          return <span key={i}>{i > 0 && ", "}{open ? <button type="button" onClick={open}>{name}</button> : name}</span>;
        })}</Text>
        {!voice && timeline}
        {modal && actions}
      </div>
    </div>
    {voice && timeline}
    {!modal && actions}
  </section>;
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
      <Button key={index} size="small" variant={modal ? "secondary" : "brand"} disabled={pending != null} submitting={pending === index}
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

export function ActivityCards({ activities, userId, openOwnBoard, cloudSurface, onClose, streamRequest, worded }: {
  activities: readonly Activity[]; userId?: string; openOwnBoard?: OpenProfile; cloudSurface?: "modal" | "popout"; onClose?: () => void;
  streamRequest?: ReactNode; worded?: boolean;
}) {
  const shown = displayActivities(activities);
  const game = streamRequest && shown.find(streamGame);
  const user = useUser(userId);
  const menu = (a: Activity) => user && cloudSurface && <ActivityMenu user={user} activity={a} onClose={onClose} viewAll={cloudSurface === "popout" ? () => {
    onClose?.();
    openUserProfileModal(user.id, undefined, "activity");
  } : undefined} />;
  return <>{shown.map((a) => userId && spotifyParty(a) ?
    <SpotifyCard key={a.party?.id} activity={a} userId={userId} menu={menu(a)} modal={cloudSurface === "modal"} /> :
    <ActivityCard key={a.application_id ?? `${a.type}:${a.name}`} activity={a} menu={menu(a)} worded={worded && a.type === ActivityType.PLAYING}>
    {openOwnBoard && a.type === ActivityType.PLAYING && snowflake(a.application_id) && <PlayingAction applicationId={a.application_id} open={openOwnBoard} />}
    {a === game && streamRequest}
    {cloudSurface && userId && !!a.buttons?.length && <ActivityButtons userId={userId} activity={a} modal={cloudSurface === "modal"} />}
    {cloudSurface && userId && (cloudSurface === "modal" || !a.buttons?.length) && a.type === ActivityType.PLAYING && snowflake(a.application_id) &&
      <ProfileGameActions userId={userId} activity={a} applicationId={a.application_id} surface={cloudSurface} onClose={onClose} />}
    {userId && (cloudSurface === "popout" || openOwnBoard) && a.type === ActivityType.PLAYING && snowflake(a.application_id) &&
      <GameActivityWidget applicationId={a.application_id} userId={userId}>
        {stat => stat && <GameStatPreview stat={stat} close={onClose} />}
      </GameActivityWidget>}
  </ActivityCard>)}{!game && streamRequest}</>;
}
