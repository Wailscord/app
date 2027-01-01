import { useEffect, useState, type ReactNode } from "react";
import { Avatar, Clickable, Heading, OverflowCount, Popout, Text, TextBadge, Tooltip, cx } from "@/components/common";
import { canonicalGameId } from "@/discord/games";
import { spotifyArtwork } from "@/discord/spotify";
import type { Activity, User } from "@/discord/types";
import { t } from "@/i18n";
import { GameControllerIcon, SpotifyNeutralIcon, TwitchNeutralIcon, UnknownGameIcon, VoiceNormalIcon, XboxNeutralIcon } from "@/icons";
import { watchMemberStream } from "@/markdown/voiceInvite";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { channelPath, navigate, navigateToGuild } from "@/router";
import { useGameRecord } from "@/stores/actions/statusGames";
import { useChannel } from "@/stores/channel";
import { useStageStore } from "@/stores/stage";
import { displayName, guildIconURL, userAvatarURL } from "@/utils";
import { applicationAssetURL, applicationIconURL } from "@/utils/cdn";
import { discordMediaURL } from "@/utils/externalURL";
import { snowflake } from "@/utils/snowflake";
import { CloudPlayRow, useLocalGameTarget } from "@/views/activities/CloudPlay";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { guildAcronym } from "@/views/guilds/ordering";
import { ActivityType, isSpotify } from "@/views/members/activity";
import { useStreamPreview } from "@/views/members/activity/ActivityRoom";
import { WordedTime } from "@/views/profile/activities";
import { useActivityGame } from "@/views/profile/activity/ActivityMenu";
import { boardGameAsset } from "@/views/profile/boardMedia";
import { useProfileJoinAction } from "@/views/profile/ProfileGameActions";
import { UserPopout } from "@/views/profile/UserPopout";
import type { Party, PartyActivity, PartyStream } from "./activeParties";

export function useAppIcon(id: string | undefined) {
  const app = usePublicActivity(snowflake(id) ? id : undefined);
  const gameId = app && canonicalGameId(app);
  const game = useGameRecord(snowflake(gameId) ? gameId : undefined);
  return (game && boardGameAsset(game.id, game.media?.icon, 64)) ?? (app?.icon && /^[\w-]+$/.test(app.icon) ? applicationIconURL(app.id, app.icon, 64) : undefined);
}

function Art({ src, size, className, alt = "" }: { src?: string; size: number; className?: string; alt?: string }) {
  const [failed, setFailed] = useState<string>();
  return src && failed !== src ? <img className={className} src={src} alt={alt} width={size} height={size} onError={() => setFailed(src)} />
    : <UnknownGameIcon size="custom" width={size} height={size} className={className} color="currentColor" />;
}

const inner = (open?: () => void) => open && ((event: React.MouseEvent) => { event.stopPropagation(); open(); });

function Linked({ open, children }: { open?: () => void; children: ReactNode }) {
  return open ? <Clickable className="an-clickable" onClick={inner(open)}>{children}</Clickable> : children;
}

const Title = ({ children }: { children: ReactNode }) => <Text variant="body-sm/semibold" className="an-text">{children}</Text>;
const Detail = ({ children }: { children: ReactNode }) => <Text variant="body-xs/normal" color="text-muted" className="an-text">{children}</Text>;

function PartyMember({ user }: { user: User }) {
  return <Popout position="left" renderPopout={({ closePopout }) => <UserPopout userId={user.id} onClose={closePopout} />}>
    <Clickable className="an-member" onClick={(event) => event.stopPropagation()}>
      <Tooltip text={displayName(user)}><Avatar size={24} src={userAvatarURL(user, false, 48)} aria-label={user.username} /></Tooltip>
    </Clickable>
  </Popout>;
}

function PartyMembers({ users, min = 1 }: { users: readonly User[]; min?: number }) {
  if (users.length < min) return null;
  const shown = users.length === 3 ? 3 : 2;
  return <div className="an-members">
    {users.slice(0, shown).map((user) => <PartyMember key={user.id} user={user} />)}
    {users.length > shown && <Text variant="body-sm/semibold" color="none" className="an-overflow"><OverflowCount count={users.length - shown} /></Text>}
  </div>;
}

export function PartyIcon({ activities }: Pick<Party, "activities">) {
  const activity = activities.length === 1 ? activities[0].activity : undefined;
  const src = useAppIcon(activity?.application_id ?? undefined);
  if (activities.length > 1) return <span className="an-headerIcon an-multiple"><GameControllerIcon size="custom" width={18} height={18} color="var(--primary-300)" /></span>;
  if (!activity) return null;
  if (activity.platform === "xbox") return <XboxNeutralIcon size="md" className="an-headerIcon" color="var(--primary-300)" />;
  if (isSpotify(activity)) return <SpotifyNeutralIcon size="md" className="an-headerIcon" color="var(--platform-spotify)" />;
  if (!src && activity.type !== ActivityType.PLAYING && activity.type !== ActivityType.LISTENING) return null;
  return <Art src={src} size={24} className="an-headerIcon" />;
}

export function joinParty({ voice }: Party) {
  if (!voice) return;
  const request = voiceJoinRequest(voice.channel.id);
  navigate(channelPath(voice.guild.id, voice.channel.id));
  if (request) joinVoiceShortcut(request);
}

export function VoiceSection({ party }: { party: Party }) {
  const { voice } = party;
  if (!voice) return null;
  const { guild, channel } = voice;
  const acronym = guildAcronym(guild.name);
  return <section className="an-section an-row an-withMembers">
    <Clickable aria-hidden tabIndex={-1} className="an-guild" onClick={inner(() => navigateToGuild(guild.id))}>
      {guild.icon ? <img className="an-guildIcon" alt="" src={guildIconURL(guild, 64)} />
        : <span className="an-guildIcon" style={{ fontSize: [14, 14, 12, 12, 10, 8][acronym.length] ?? 6 }}>{acronym}</span>}
      <span className="an-voiceIcon"><VoiceNormalIcon size="custom" width={10} height={10} color="currentColor" /></span>
    </Clickable>
    <Clickable className="an-clickable" onClick={inner(() => joinParty(party))}><Title>{guild.name}</Title><Detail>{channel.name}</Detail></Clickable>
    <PartyMembers users={voice.members} />
  </section>;
}

export function StreamSection({ party, stream }: { party: Party; stream: PartyStream }) {
  const { user, state, activity } = stream;
  const channel = party.voice?.channel;
  const preview = useStreamPreview(channel?.guild_id ? { guildId: channel.guild_id, channelId: channel.id, channelType: channel.type, streamUserId: user.id } : undefined, state);
  return <section className="an-section">
    <div className="an-row an-withMembers">
      <Avatar size={32} src={userAvatarURL(user, false, 64)} aria-label={user.username} />
      <div><Title>{displayName(user)}</Title><Detail>{activity?.name ?? t("eXan7B")}</Detail></div>
      <span className="an-live"><TextBadge>{t("dI3q4h")}</TextBadge></span>
    </div>
    <Clickable className="an-preview" aria-label={t("7Xq/nV")} onClick={inner(() => { if (channel) watchMemberStream(channel, state); })}>
      {preview && <img src={proxied(preview)} alt="" draggable={false} />}
      <Text variant="body-sm/medium" color="text-overlay-light" className="an-previewText">{t("7Xq/nV")}</Text>
    </Clickable>
  </section>;
}

export function stageRoomId({ application_id, party }: Activity, stageApp: string, exists: (id: string) => boolean) {
  const [, id] = application_id === stageApp && /^stage:\d+:(\d+):/.exec(party?.id ?? "") || [];
  return id && exists(id) ? id : undefined;
}

export function StageSection({ id, name }: { id: string; name: string }) {
  const channel = useChannel(id), topic = useStageStore((s) => s.byChannel.get(id)?.topic);
  if (!channel) return null;
  return <section className="an-section"><Clickable onClick={inner(() => {
    const request = voiceJoinRequest(id);
    navigate(channelPath(channel.guild_id ?? null, id));
    if (request) joinVoiceShortcut(request);
  })}><Heading variant="heading-xs/semibold">{t("T+DNAA", { channel: topic ?? name })}</Heading></Clickable></section>;
}

function GameSection({ activity: { activity, players } }: { activity: PartyActivity }) {
  const id = activity.application_id ?? undefined;
  const src = useAppIcon(id), open = useActivityGame(id);
  return <section className="an-section">
    <div className="an-row an-withMembers">
      <Linked open={open}><Art src={src} size={32} /></Linked>
      <div><Linked open={open}><Title>{activity.name}</Title></Linked><Detail>{t("C4WXvc", { memberCount: players.length })}</Detail></div>
      <PartyMembers users={players} />
    </div>
    {id && <CloudPlayRow source={id} name={activity.name ?? ""} />}
  </section>;
}

function assetURL(activity: Activity, image: string | undefined, size: number) {
  if (image?.startsWith("spotify:")) return proxied(spotifyArtwork(activity));
  if (image?.startsWith("mp:")) return proxied(discordMediaURL(`https://media.discordapp.net/${image.slice(3)}`));
  return applicationAssetURL(activity.application_id ?? undefined, image, size);
}

function ActivityArt({ activity, children }: { activity: Activity; children?: ReactNode }) {
  const icon = useAppIcon(activity.application_id ?? undefined);
  const { assets } = activity;
  const small = assetURL(activity, assets?.small_image, 64);
  return <div className={cx("an-art", !!(small ?? children) && "an-masked")}>
    <Art src={assetURL(activity, assets?.large_image, 160) ?? icon} size={32} className="an-large" alt={assets?.large_text ?? ""} />
    {children ?? (small && <img className="an-small" src={small} alt={assets?.small_text ?? ""} />)}
  </div>;
}

function JoinButton({ id, activity, userId }: { id: string; activity: Activity; userId: string }) {
  const local = useLocalGameTarget(id);
  return useProfileJoinAction({ userId, applicationId: id, activity, surface: "modal", local });
}

function PlayTime({ timestamps }: { timestamps: NonNullable<Activity["timestamps"]> }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <WordedTime {...timestamps} now={now} />;
}

function RichSection({ activity: { activity, host } }: { activity: PartyActivity }) {
  const id = activity.application_id ?? undefined;
  const open = useActivityGame(id);
  return <section className="an-section">
    <div className="an-row an-rich">
      <Linked open={open}><ActivityArt activity={activity} /></Linked>
      <div className="an-details">
        <Linked open={open}><Title>{activity.details || activity.name}</Title></Linked>
        {activity.state && <Detail>{activity.state}</Detail>}
        {activity.type === ActivityType.PLAYING && activity.timestamps && <PlayTime timestamps={activity.timestamps} />}
      </div>
      {id && <JoinButton id={id} activity={activity} userId={host.user.id} />}
    </div>
    {id && <CloudPlayRow source={id} name={activity.name ?? ""} />}
  </section>;
}

function SpotifySection({ activity: { activity, players }, solo }: { activity: PartyActivity; solo: boolean }) {
  return <section className="an-section an-row an-withMembers">
    <ActivityArt activity={activity}>{solo ? undefined : <SpotifyNeutralIcon size="custom" width={16} height={16} className="an-small" color="var(--platform-spotify)" />}</ActivityArt>
    <div>{activity.details && <Title>{activity.details}</Title>}{activity.state && <Detail>{activity.state.replaceAll("; ", ", ")}</Detail>}</div>
    <PartyMembers users={players} min={solo ? 2 : 1} />
  </section>;
}

function TwitchSection({ activity: { activity, host: { user } }, shared }: { activity: PartyActivity; shared: boolean }) {
  const name = <Title>{activity.name}</Title>;
  return <section className="an-section an-row an-withMembers">
    <TwitchNeutralIcon size="lg" color="var(--platform-twitch)" />
    <div>{activity.url ? <a className="an-clickable an-stream" {...contentLink(activity.url)}>{name}</a> : name}{activity.details && <Detail>{activity.details}</Detail>}</div>
    {shared && <Avatar size={24} src={userAvatarURL(user, false, 48)} aria-label={user.username} />}
  </section>;
}

const rich = ({ details, state, party, assets }: Activity) => details != null || state != null || party != null || assets?.large_image != null || assets?.small_text != null;

export function ActivitySection({ item, party }: { item: PartyActivity; party: Party }) {
  const { activity, players } = item;
  if (activity.type === ActivityType.PLAYING) {
    const plain = !rich(activity) && (party.activities.length > 1 || activity.assets == null);
    return plain ? <GameSection activity={item} /> : <RichSection activity={item} />;
  }
  if (activity.type === ActivityType.STREAMING) return <TwitchSection activity={item} shared={(party.voice?.members.length ?? 0) > 1 || players.length > 1} />;
  if (activity.type !== ActivityType.LISTENING) return null;
  if (isSpotify(activity)) return <SpotifySection activity={item} solo={party.members.length === 1} />;
  return activity.assets != null || rich(activity) ? <RichSection activity={item} /> : null;
}
