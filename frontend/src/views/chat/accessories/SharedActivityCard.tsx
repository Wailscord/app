import { useCallback, useEffect, useId, type ReactNode } from "react";
import { Popout, Scroller, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { canonicalGameId, canOpenGameProfile, gameIsRestricted } from "@/discord/games";
import { activityIsLive, type MemberActivityEntry } from "@/discord/memberActivity";
import type { Channel, Message, User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { requestMembers } from "@/stores/actions/members";
import { getCachedGame, useGameRecord } from "@/stores/actions/statusGames";
import { getPublicActivity } from "@/stores/applications";
import { getChannel, isAgeRestrictedChannel, isPrivateChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { getMember, useMemberStore } from "@/stores/member";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { getRelationship, isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUser, getUser, useCurrentUser, useUserStore } from "@/stores/user";
import { inlineEmbedMedia, useUserSetting } from "@/stores/userSettings";
import { displayName } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { launcherAllowed, useAppLauncher } from "@/views/composer/appLauncher";
import { openGameProfile } from "@/views/gameProfile/open";
import { ActivityBadges, ActivityProviderIcon, ActivityThumbnail, spotifyLink, useActivityGradient, useActivityLink } from "@/views/members/activity/ActivityArt";
import { watchProfileLink } from "@/views/profile/profileStore";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { containsInvite, hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { hasFlag, MessageFlags, sensitiveMedia } from "../constants";
import { PlayerAvatar } from "./ActivityPlayers";
import { RestrictedApp, useMessageApplication } from "./AppDirectoryEmbeds";
import { ObscuredMedia } from "./attachments";
import { ACTIVITY_EMBED } from "./sharedActivity";
import { usePrivateShareSource } from "./useShopSource";
import "./sharedActivity.css";

interface CardProps { entry: MemberActivityEntry; channel: Channel; current(): boolean }
interface Action { label: string; open(): void }

function Participants({ users, channel, current }: Pick<CardProps, "channel" | "current"> & { users: User[] }) {
  const guildId = channel.guild_id;
  useMemberStore((s) => s.v);
  const name = (user: User) => displayName(user, getMember(guildId, user.id), guildId ? undefined : getRelationship(user.id));
  const profile = (user: User, children: ReactNode, key?: string) => <button key={key} type="button" className="wc-focus-ring" onClick={(event) => {
    event.stopPropagation();
    if (current() && !isBlockedOrIgnored(user.id)) openUserProfileModal(user.id, guildId);
  }}>{children}</button>;
  const list = (children: ReactNode, key?: string) => <Popout key={key} position="right" renderPopout={() => current() ?
    <Scroller className="sharedActivityPeople" fade aria-label={t("9Oq93m")}>
      {users.map((user) => <div key={user.id}>{profile(user, <><PlayerAvatar user={user} guildId={guildId ?? null} size={24} />{name(user)}</>)}</div>)}
    </Scroller> : null}>
    <button type="button" className="wc-focus-ring" aria-label={t("9Oq93m")} onClick={(event) => event.stopPropagation()}>{children}</button>
  </Popout>;
  const author = users.at(-1), other = users.at(-2);
  if (!author) return null;
  return <div className="sharedActivityParticipants body-sm/semibold">
    {list(<span className="sharedActivityPile">{users.slice(-3).map((user) =>
      <PlayerAvatar key={user.id} user={user} guildId={guildId ?? null} size={20} />)}</span>)}
    <span>{tx("rH95Gu", { user0: name(author), user1: other && name(other), countOthers: users.length - 1,
      name0Hook: (text, key) => profile(author, text, key), name1Hook: (text, key) => other && profile(other, text, key), countOthersHook: list })}</span>
  </div>;
}

function Caption({ text, action, primary }: { text: string; action?: Action; primary?: boolean }) {
  const label = <Text tag="span" variant={primary ? "heading-sm/medium" : "body-sm/normal"} color="none" lineClamp={1}>{text}</Text>;
  return action ? <button type="button" className="wc-focus-ring" aria-label={action.label} onClick={(event) => {
    event.stopPropagation();
    action.open();
  }}>{label}</button> : label;
}

interface Presentation { title: string; subtitle?: string; main?: Action; secondary?: Action; album?: Action }

function Card({ entry, channel, current, users, content }: CardProps & { users: User[]; content: Presentation }) {
  const heading = useId();
  const inline = useUserSetting(inlineEmbedMedia);
  const { background, onLoad } = useActivityGradient();
  const hideInvites = useStreamerMode(hideInstantInvites);
  const deadline = entry.expires_at ? Date.parse(entry.expires_at) : Infinity;
  const live = activityIsLive(entry) && deadline > Date.now();
  useDeadline(live ? deadline : Infinity);
  const activity = usePresenceStore(() => {
    if (!live || (entry.content_type !== 1 && entry.content_type !== 8)) return;
    return getActivities(entry.author_id).find((row) => row.type === 0 && row.application_id === entry.extra.application_id);
  });
  if (hideInvites && (containsInvite(content.title) || content.subtitle && containsInvite(content.subtitle))) return null;
  const thumbnail = entry.content_type === 6 ? content.album : content.main;
  return <figure className="sharedActivity" aria-roledescription={t("zFfUhF")} aria-labelledby={heading} style={{ background }}>
    {inline && <ActivityThumbnail entry={entry} activity={activity} size={64} showCover={false} onLoad={onLoad}
      ariaLabel={thumbnail?.label} onClick={thumbnail?.open} />}
    <div className="sharedActivityInfo">
      <Participants users={users} channel={channel} current={current} />
      <div id={heading} className="sharedActivityTitle"><Caption primary text={content.title} action={content.main} /></div>
      {content.subtitle && <div><Caption text={content.subtitle} action={content.secondary} /></div>}
      <ActivityBadges entry={entry} activity={activity} location="embed" />
    </div>
    <div className="sharedActivityProvider"><ActivityProviderIcon entry={entry} /></div>
  </figure>;
}

type Resolved = CardProps & { users: User[] };

function GameCard({ gameId, title, ...props }: Resolved & { gameId: string; title: string }) {
  const game = useGameRecord(gameId);
  const user = useCurrentUser();
  const main = game && canOpenGameProfile(game, user?.nsfw_allowed === true) ? {
    label: t("9sZWVp", { gameName: title }),
    open() {
      if (props.current() && getCachedGame(gameId) === game && getCurrentUser() === user) openGameProfile(gameId, { game });
    },
  } : undefined;
  return <Card {...props} content={{ title, main }} />;
}

function ApplicationCard({ id, title, ...props }: Resolved & { id: string; title: string }) {
  const { current, channel, entry } = props;
  const app = useMessageApplication(id, true);
  const user = useCurrentUser();
  const launch = useAppLauncher(channel.id);
  const allowed = useAccess(() => entry.content_type === 8 && !!launch && launcherAllowed(channel));
  if (!user) return null;
  if (app && (user.nsfw_allowed !== true || !isPrivateChannel(channel) && !isAgeRestrictedChannel(channel)) && gameIsRestricted(app, false)) {
    return <RestrictedApp adult={user.nsfw_allowed === true} />;
  }
  const game = app && canonicalGameId(app);
  if (entry.content_type !== 8 && snowflake(game)) return <GameCard {...props} gameId={game} title={title} />;
  const main = allowed && launch && app?.embedded_surfaces?.includes(0) ? {
    label: t("NTHttN", { title }),
    open() {
      if (current() && getPublicActivity(id) === app && getCurrentUser() === user && launcherAllowed(channel)) launch(app);
    },
  } : undefined;
  return <Card {...props} content={{ title, main }} />;
}

function Content(props: Resolved) {
  const { entry, current } = props;
  const follow = useActivityLink(current);
  function spotify(kind: Parameters<typeof spotifyLink>[0], id: unknown, name?: string): Action | undefined {
    const href = spotifyLink(kind, id);
    if (href && name) return { label: t("xTsar2", { itemName: name }), open: () => follow(href) };
  }
  switch (entry.content_type) {
    case 1: case 3: return <ApplicationCard {...props} id={entry.extra.application_id} title={entry.extra.game_name} />;
    case 8: return <ApplicationCard {...props} id={entry.extra.application_id} title={entry.extra.activity_name} />;
    case 2: {
      const { media_title: title, media_subtitle: subtitle, url } = entry.extra;
      const main = url && /^https:\/\/(?:www\.)?crunchyroll\.com\//i.test(url) && !url.includes("\\")
        ? { label: t("aFFQ3g", { title }), open: () => follow(url) } : undefined;
      return <Card {...props} content={{ title, subtitle, main }} />;
    }
    case 5: {
      const { media } = entry.extra.entries[0];
      if (!media.title) return null;
      const artist = media.artists?.[0], podcast = media.media_type === 2;
      const subtitle = podcast ? media.parent_title : artist?.name;
      const main = media.provider === 1 ? spotify(podcast ? "episode" : "track", media.external_id, media.title) : undefined;
      const secondary = media.provider === 1 ? spotify(podcast ? "show" : "artist", podcast ? media.external_parent_id : artist?.external_id, subtitle) : undefined;
      return <Card {...props} content={{ title: media.title, subtitle, main, secondary }} />;
    }
    case 6: {
      const { artist, media } = entry.extra;
      const main = media.provider === 1 ? spotify("artist", artist.external_id, artist.name) : undefined;
      const album = media.provider === 1 ? spotify("album", media.external_parent_id, media.parent_title) : undefined;
      return <Card {...props} content={{ title: artist.name, main, album }} />;
    }
  }
}

function VisibleCard(props: CardProps) {
  const { entry, channel, current } = props;
  useUserStore((s) => s.v);
  useRelationshipStore((s) => s.v);
  useEffect(() => {
    if (!current()) return;
    const missing = entry.participants.filter((id) => !getUser(id) && !isBlockedOrIgnored(id));
    if (!missing.length) return;
    if (channel.guild_id) return requestMembers(channel.guild_id, missing);
    const release = missing.map((id) => watchProfileLink(id, undefined, () => current() && !isBlockedOrIgnored(id)));
    return () => { for (const stop of release) stop?.(); };
  }, [entry, channel, current]);
  const author = getUser(entry.author_id);
  if (!author) return null;
  const users: User[] = [];
  for (const id of entry.participants) {
    if (id === author.id || isBlockedOrIgnored(id)) continue;
    const user = getUser(id);
    if (user) users.push(user);
  }
  users.push(author);
  return <Content {...props} users={users} />;
}

export function SharedActivity({ entry, channel, message, spoiler }: Omit<CardProps, "current"> & { message: Message; spoiler: boolean }) {
  const source = usePrivateShareSource(message, channel);
  const blocked = useRelationshipStore(() => isBlockedOrIgnored(entry.author_id));
  const current = useCallback(() => !!source?.() && getChannel(channel.id) === channel && !isBlockedOrIgnored(entry.author_id),
    [source, channel, entry.author_id]);
  if (blocked || !current() || !snowflake(message.id) || !snowflake(message.author.id) || message.webhook_id ||
    message.guild_id != null && message.guild_id !== channel.guild_id || hasFlag(message.flags, MessageFlags.SUPPRESS_EMBEDS)) return null;
  const sensitive = message.embeds.some((embed) => hasFlag(embed.flags, ACTIVITY_EMBED) && sensitiveMedia(embed.flags));
  const key = `${message.id}:${message.edited_timestamp}:${entry.id}`;
  const card = <VisibleCard key={key} entry={entry} channel={channel} current={current} />;
  return spoiler || sensitive ? <ObscuredMedia key={key} sensitive={sensitive} spoiler={spoiler}>{card}</ObscuredMedia> : card;
}
