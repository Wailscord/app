import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Avatar, Button, ContextMenu, MenuGroup, MenuItem, MenuSeparator, NewBadge, Popout, Text, cx } from "@/components/common";
import { canOpenGameProfile, type GameRecord } from "@/discord/games";
import { activityIsLive, type MemberActivityEntry } from "@/discord/memberActivity";
import type { Activity, Channel, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey } from "@/i18n";
import { ChevronSmallDownIcon, CloudIcon, IdIcon, MoreHorizontalIcon, ScreenArrowIcon, SteamNeutralIcon, XboxNeutralIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { fetchConnections } from "@/stores/actions/connections";
import { getCachedGame } from "@/stores/actions/statusGames";
import { getPublicActivity, isApplicationRestricted } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { cloudPlayTarget } from "@/stores/cloudPlay";
import { DiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useMember, useMemberColor } from "@/stores/member";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUser, getUser, useUserStore } from "@/stores/user";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { displayAvatarURL, displayName, roleGradientCSS } from "@/utils";
import { applicationWebURL } from "@/utils/externalURL";
import { launcherAllowed, useAppLauncher } from "@/views/composer/appLauncher";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { openGameProfile } from "@/views/gameProfile/open";
import { copyText } from "@/views/menus/shared";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { GameStatPreview, type GameStat } from "@/views/profile/GameActivityWidget";
import { StyledName } from "@/views/profile/StyledName";
import { useSpotifyResource } from "@/views/profile/SpotifyResource";
import { useLocalPrefs } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ActivityBadges, ListeningTimeline } from "./ActivityBadges";
import { ActivityProviderIcon, Artwork, Thumbnail, activityProvider, spotifyLink, useActivityGradient, useActivityLink, type Art } from "./ActivityMedia";
import "./activityArt.css";

export { ActivityBadges } from "./ActivityBadges";
export { ActivityProviderIcon, ActivityThumbnail, spotifyLink, useActivityGradient, useActivityLink } from "./ActivityMedia";

interface Props {
  entry: MemberActivityEntry;
  stat?: GameStat;
  channel: Channel;
  author: User;
  activity?: Activity;
  close: () => void;
  current: () => boolean;
}
interface HeroProps extends Props {
  streamPreview?: string;
  streaming: boolean;
  streamAction?: { label: string; description: string; blocked: boolean; onClick(add: boolean): void };
}
interface RowProps extends Props { selected: boolean; hovered: boolean; firstApplication: boolean }

function sessionLabels(entry: Extract<MemberActivityEntry, { content_type: 5 }>, activity?: Activity) {
  const media = entry.extra.entries[0]?.media;
  const podcast = media?.media_type === 2;
  const artist = podcast ? media.parent_title : activity?.state ?? media?.artists?.[0]?.name ?? media?.title;
  return { media, podcast, artist: artist ?? "", title: (podcast ? media.title : activity?.details ?? media?.title) ?? "" };
}

function rowTitle(entry: MemberActivityEntry, activity?: Activity) {
  switch (entry.content_type) {
    case 1: case 3: return entry.extra.game_name;
    case 2: return entry.extra.media_title;
    case 5: return sessionLabels(entry, activity).artist.replaceAll("; ", ", ");
    case 6: return entry.extra.artist.name;
    case 8: return entry.extra.activity_name;
  }
}

function Face({ user, size, guildId }: { user: User; size: 16 | 24; guildId?: string }) {
  const member = useMember(guildId, user.id);
  return <Avatar size={size} src={displayAvatarURL(user, member, guildId, false, 80)} aria-hidden />;
}

function RowName({ user, guildId, name }: { user: User; guildId?: string; name: string }) {
  const member = useMember(guildId, user.id);
  const role = useMemberColor(guildId, user.id);
  const style = useLocalPrefs(s => s.roleStyle);
  const desaturate = useLocalPrefs(s => s.desaturateUserColors);
  const paint: CSSProperties = style !== "username" ? {} : {
    ...role?.colors ? { backgroundImage: roleGradientCSS(role.colors), backgroundClip: "text", color: "transparent" } : { color: role?.color },
    filter: desaturate ? "saturate(0)" : undefined,
  };
  return <span aria-hidden className="ma-name" style={paint}><StyledName name={name} styles={member?.display_name_styles ?? user.display_name_styles} effects={false} /></span>;
}

function Participants({ entry, author, channel, current, close, description }: Props & { description?: MessageKey }) {
  const guildId = channel.guild_id;
  const hide = useStreamerMode(hidePersonalInformation);
  const redact = useStreamerMode(hideInstantInvites);
  useRelationshipStore(state => state.v);
  useUserStore(state => state.v);
  const others: User[] = [];
  if (!hide) for (const id of entry.participants) {
    if (id === author.id || isBlockedOrIgnored(id)) continue;
    const user = getUser(id);
    if (user && !others.includes(user)) others.push(user);
  }
  const second = others.at(-1);
  const firstMember = useMember(guildId, author.id), secondMember = useMember(guildId, second?.id);
  const name = displayName(author, firstMember), next = displayName(second, secondMember);
  const values = { user0: redact ? redactInvites(name) : name, user1: redact ? redactInvites(next) : next, countOthers: others.length };
  function open(user: User) {
    if (!current() || isBlockedOrIgnored(user.id) || !getUser(user.id) || user !== author && hidePersonalInformation(useStreamerMode.getState())) return;
    close();
    openUserProfileModal(user.id, guildId);
  }
  const faces = <span className="ma-pile">{[...others.slice(-2), author].map(user => description
    ? <button type="button" className="ma-face wc-focus-ring" key={user.id} aria-label={redact ? redactInvites(displayName(user)) : displayName(user)} onClick={() => open(user)}><Face user={user} guildId={guildId} size={24} /></button>
    : <span className="ma-face" key={user.id}><Face user={user} guildId={guildId} size={16} /></span>)}</span>;
  if (!description) return <div className="ma-people" role="group" aria-label={t("rH95Gu", values)}>
    {faces}<RowName user={author} guildId={guildId} name={values.user0} />
    {others.length > 0 && <Text tag="span" variant="footnote/medium" aria-hidden className="ma-others">+{others.length}</Text>}
  </div>;
  return <div className="ma-people">{faces}<Text variant="heading-xs/medium" color="interactive-text-default" className="ma-description">
    {tx(description, { ...values,
      name0Hook: (_, key) => <button type="button" key={key} className="ma-person wc-focus-ring" onClick={() => open(author)}><StyledName name={values.user0} styles={firstMember?.display_name_styles ?? author.display_name_styles} /></button>,
      name1Hook: (_, key) => second && <button type="button" key={key} className="ma-person wc-focus-ring" onClick={() => open(second)}><StyledName name={values.user1} styles={secondMember?.display_name_styles ?? second.display_name_styles} /></button>,
      countOthersHook: (text, key) => <span className="ma-person" key={key}>{text}</span>,
    })}
  </Text></div>;
}

function gameAction(game: GameRecord | undefined, { close, current }: Pick<Props, "close" | "current">) {
  if (!game) return;
  return () => {
    if (!current() || getCachedGame(game.id) !== game || !canOpenGameProfile(game, getCurrentUser()?.nsfw_allowed === true)) return;
    close();
    openGameProfile(game.id, { game });
  };
}

function CloudRow({ applicationId }: { applicationId: string }) {
  const available = !!cloudPlayTarget(applicationId);
  const badge = useDiscoveryContent(DiscoveryContent.CLOUD_PLAY_NEW_BADGE, available);
  if (!available) return null;
  return <><div className="ma-rule" /><div className="ma-cloud"><CloudIcon size="xxs" color="var(--icon-subtle)" />
    <Text variant="body-xs/normal" color="text-subtle">{t("5HiF2i")}</Text>{badge && <NewBadge />}
  </div></>;
}

export function ActivityRowArt(props: RowProps) {
  const { entry, activity, selected, hovered, firstApplication } = props;
  const redact = useStreamerMode(hideInstantInvites);
  const title = rowTitle(entry, activity);
  const label = redact ? redactInvites(title) : title;
  if (entry.content_type === 5 && !activity) return <div className="ma-row" aria-hidden />;
  return <Artwork entry={entry} activity={activity} showCover={false}>{art => {
    const open = entry.content_type === 1 ? gameAction(art.game, props) : undefined;
    const text = <Text tag="span" variant="heading-xs/medium" color="none" className="ma-rowTitle" dir="auto">{label}</Text>;
    return <div className={cx("ma-row", selected && "is-selected", hovered && "is-hovered")}>
      <div className="ma-main">
        <div className="ma-info"><Participants {...props} />
          {open ? <button type="button" className="ma-rowLink wc-focus-ring" onKeyDown={event => event.stopPropagation()}
            onClick={event => { event.stopPropagation(); open(); }}>{text}</button> : text}
          <ActivityBadges entry={entry} activity={activity} location="card" hovered={hovered} />
        </div>
        <Thumbnail art={art} size={48} ariaLabel={open && t("9sZWVp", { gameName: label })} onClick={open} />
      </div>
      {entry.content_type === 1 && firstApplication && art.app && <CloudRow applicationId={entry.extra.application_id} />}
      {props.stat && art.app && <GameStatPreview stat={props.stat} close={props.close} compact />}
    </div>;
  }}</Artwork>;
}

function More({ entry, channel, current, close, game }: Props & { game?: GameRecord }) {
  const developer = useUserSetting(isDeveloperMode);
  const hide = useStreamerMode(hidePersonalInformation);
  const open = gameAction(game, { current, close });
  const appId = "application_id" in entry.extra ? entry.extra.application_id : undefined;
  function copy(id: string) {
    if (current() && !hidePersonalInformation(useStreamerMode.getState()) && isDeveloperMode()) copyText(id);
  }
  return <Popout position="right" align="top" renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout} aria-label={t("liqwPJ")}>
    <MenuGroup>
      <MenuItem id="user-profile" label={t("LYju5J")} action={() => {
        if (!current()) return;
        close(); openUserProfileModal(entry.author_id, channel.guild_id);
      }} />
      {open && <MenuItem id="game-profile" label={t("f7aVGn")} action={open} />}
    </MenuGroup>
    {developer && !hide && <MenuGroup>
      <MenuItem id="copy-user" label={t("/AXYnE")} icon={IdIcon} action={() => copy(entry.author_id)} />
      {appId && <MenuItem id="copy-app" label={t("FfCL+6")} icon={IdIcon} action={() => copy(appId)} />}
    </MenuGroup>}
  </ContextMenu>}><button type="button" className="ma-more wc-focus-ring" aria-label={t("UKOtz+")}><MoreHorizontalIcon size="xs" color="currentColor" /></button></Popout>;
}

function Provider({ entry, current, close, play }: Pick<Props, "entry" | "current" | "close"> & { play?: () => void }) {
  const provider = activityProvider(entry);
  const { connect, error, pending } = useProviderConnection();
  const hidden = useStreamerMode(hidePersonalInformation);
  const [reading, setReading] = useState(false);
  const active = useRef(true);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function activate() {
    if (!provider || pending || reading || !current() || hidePersonalInformation(useStreamerMode.getState())) return;
    setReading(true);
    try {
      const links = await fetchConnections();
      if (!active.current || !current() || hidePersonalInformation(useStreamerMode.getState())) return;
      const connected = links.some(link => link.type === provider && !link.revoked);
      if (connected && play) play();
      else if (connected) { close(); openSettings("connections"); }
      else await connect(provider);
    } catch { if (active.current && current()) showToast(t("RW4lJz"), { kind: "error" }); }
    finally { if (active.current) setReading(false); }
  }
  return <><ActivityProviderIcon entry={entry} onClick={hidden || entry.content_type === 3 ? undefined : activate} />
    {error && <Text role="alert" variant="body-xs/normal" color="text-feedback-critical">{error}</Text>}
  </>;
}

function Distributor({ game, current }: { game: GameRecord; current: () => boolean }) {
  const link = useActivityLink(() => current() && getCachedGame(game.id) === game && canOpenGameProfile(game, getCurrentUser()?.nsfw_allowed === true));
  if (!("third_party_skus" in game) || !Array.isArray(game.third_party_skus)) return null;
  const list = game.third_party_skus;
  const xbox = list.find(sku => sku?.distributor === "xbox_game_pass")?.id;
  const steam = list.find(sku => sku?.distributor === "steam")?.id;
  const offers = [];
  if (typeof xbox === "string" && /^[A-Za-z0-9]{1,64}$/.test(xbox)) offers.push({ id: "xbox", icon: XboxNeutralIcon,
    label: t("s7+3um"), store: t("QpN/Iz"), url: `https://www.xbox.com/games/store/title/${xbox}` });
  if (typeof steam === "string" && /^\d{1,20}$/.test(steam)) offers.push({ id: "steam", icon: SteamNeutralIcon,
    label: t("L1N2gh"), store: t("FsANs4"), url: `https://store.steampowered.com/app/${steam}` });
  if (!offers.length) return null;
  const [first, second] = offers;
  if (!second) return <Button variant="overlay-primary" size="small" fullWidth icon={first.icon} onClick={() => link(first.url)}>{first.label}</Button>;
  return <Popout position="bottom" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("3XhYOS")} onClose={closePopout}>
    <MenuItem id={first.id} label={first.store} icon={first.icon} action={() => link(first.url)} />
    <MenuSeparator />
    <MenuItem id={second.id} label={second.store} icon={second.icon} action={() => link(second.url)} />
  </ContextMenu>}><Button variant="overlay-primary" size="small" fullWidth icon={ChevronSmallDownIcon} iconPosition="end">{t("nSHoxC")}</Button></Popout>;
}

function LinkText({ children, action }: { children: ReactNode; action?: () => void }) {
  return action ? <button type="button" className="ma-link wc-focus-ring" onClick={action}>{children}</button> : children;
}

function StreamPreview({ streamAction, streamPreview, current }: HeroProps) {
  const [failed, setFailed] = useState<string>();
  const hide = useStreamerMode(hidePersonalInformation);
  const preview = !hide && streamPreview && failed !== streamPreview && <img alt="" src={proxied(streamPreview)} onError={() => setFailed(streamPreview)} />;
  const content = preview || <ScreenArrowIcon size="lg" color="currentColor" />;
  return streamAction ? <button type="button" className="ma-preview wc-focus-ring" aria-label={streamAction.description} disabled={streamAction.blocked}
    onClick={event => { if (current()) streamAction.onClick(event.shiftKey); }}>
    {content}<Text variant="body-md/normal" color="text-overlay-light">{streamAction.label}</Text>
  </button> : <div className="ma-preview">{content}</div>;
}

function useHeroDetails(art: Art, props: HeroProps) {
  const { entry, activity, current, close } = props;
  const stream = entry.content_type === 1 && props.streaming;
  const live = activityIsLive(entry);
  const link = useActivityLink(current);
  const resource = useSpotifyResource(entry.author_id, activity, current, link, entry.content_type === 5 ? entry.extra.entries[0]?.media : undefined);
  const launcher = useAppLauncher(props.channel.id);
  const canLaunch = useAccess(() => entry.content_type === 8 && !!launcher && launcherAllowed(props.channel));
  const redact = useStreamerMode(hideInstantInvites);
  const text = (value: string) => redact ? redactInvites(value) : value;
  const game = entry.content_type === 1 || entry.content_type === 3 ? art.game : undefined;
  let description: MessageKey = stream ? "6oWFUN" : live ? "vPg1JT" : "rPqqts";
  let title = rowTitle(entry, activity), subtitle: ReactNode;
  let openTitle: (() => void) | undefined, openSubtitle: (() => void) | undefined, openImage: (() => void) | undefined;
  const action = (href?: string) => href ? () => link(href) : undefined;
  switch (entry.content_type) {
    case 1: case 3:
      if (!stream && activity?.name) title = activity.name;
      subtitle = activity?.details;
      openImage = openTitle = openSubtitle = gameAction(game, props);
      break;
    case 8: {
      subtitle = activity?.details;
      const app = art.app;
      if (app?.embedded_surfaces?.includes(0) && launcher && canLaunch) openImage = openTitle = openSubtitle = () => {
        if (!current() || getPublicActivity(app.id) !== app || isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed) || !launcherAllowed(props.channel)) return;
        close();
        launcher({ ...app, description: app.description ?? undefined });
      };
      break;
    }
    case 2:
      description = live ? "LH+Z3y" : "YuKgml";
      subtitle = entry.extra.media_subtitle;
      if (entry.extra.url && /^https:\/\/(?:www\.)?crunchyroll\.com\//i.test(entry.extra.url)) openImage = openTitle = action(applicationWebURL(entry.extra.url));
      break;
    case 6:
      description = "CcVI1T";
      title = entry.extra.media.parent_title || entry.extra.artist.name;
      subtitle = entry.extra.artist.name;
      if (entry.extra.media.provider === 1) {
        openImage = openTitle = action(spotifyLink("album", entry.extra.media.external_parent_id));
        openSubtitle = action(spotifyLink("artist", entry.extra.artist.external_id));
      }
      break;
    case 5: {
      description = live ? "Tzx5D2" : "CcVI1T";
      const session = sessionLabels(entry, activity);
      title = session.title;
      subtitle = session.artist;
      const { media, podcast } = session;
      if (media?.provider !== 1) break;
      openTitle = action(spotifyLink(podcast ? "episode" : "track", podcast ? media.external_id : activity?.sync_id ?? media.external_id));
      if (podcast) {
        openImage = openSubtitle = action(spotifyLink("show", media.external_parent_id));
        break;
      }
      openImage = resource();
      subtitle = session.artist.split("; ").map((name, i) => <Fragment key={i}>{i > 0 && ", "}<LinkText action={resource(i)}>{text(name)}</LinkText></Fragment>);
      break;
    }
  }
  const assets = activity?.assets;
  const largeURL = assets && "large_url" in assets && typeof assets.large_url === "string" ? applicationWebURL(assets.large_url) : undefined;
  const smallURL = assets && "small_url" in assets && typeof assets.small_url === "string" ? applicationWebURL(assets.small_url) : undefined;
  if (assets?.large_image && largeURL) openImage = action(largeURL);
  return { stream, description, game, title: text(title), subtitle: typeof subtitle === "string" ? text(subtitle) : subtitle,
    openImage, openSmall: action(smallURL), openTitle, openSubtitle };
}

function HeroContent({ art, ...props }: HeroProps & { art: Art }) {
  const { entry, activity, current } = props;
  const { stream, description, game, title, subtitle, openTitle, openSubtitle, openImage, openSmall } = useHeroDetails(art, props);
  const gradient = useActivityGradient();
  const provider = !stream && activityProvider(entry);
  const { start, end } = activity?.timestamps ?? {};
  return <div className="ma-heroWrap">
    <div className="ma-header"><Participants {...props} description={description} />
      {stream && props.streamPreview && <Text variant="footnote/semibold" className="ma-live" color="none">{t("dI3q4h")}</Text>}
      <More {...props} game={game} />
    </div>
    <div className={cx("ma-hero theme-dark", stream && "is-stream")} style={{ background: gradient.background }}>
      {stream && <StreamPreview {...props} />}
      <div className="ma-heroContent">
        {(!stream || art.image) && <Thumbnail art={art} size={72} showCover={!stream && entry.content_type !== 8}
          onClick={openImage} onSmallClick={openSmall} onLoad={gradient.onLoad} />}
        <div className="ma-heroBody">
          <LinkText action={openTitle}><Text variant={stream ? "heading-sm/semibold" : "heading-sm/medium"} tag="span" color="none" lineClamp={3}
            className={cx("ma-heading", !!provider && "short")} dir="auto">{title}</Text></LinkText>
          {subtitle && <LinkText action={openSubtitle}><Text variant="body-sm/normal" color="none" tag="span" className="ma-subtitle" dir="auto">
            {subtitle}
          </Text></LinkText>}
          <div className="ma-spacer" />
          <ActivityBadges location={stream ? "stream" : "hero"} entry={entry} activity={activity} stat={art.app ? props.stat : undefined} />
        </div>
        {provider && <div className="ma-providerPosition"><Provider {...props} play={entry.content_type === 5 ? openTitle : undefined} /></div>}
      </div>
      {entry.content_type === 5 && typeof start === "number" && typeof end === "number" && end > start && <ListeningTimeline start={start} end={end} />}
      {entry.content_type === 1 && game && <Distributor game={game} current={current} />}
    </div>
  </div>;
}

export function ActivityHero(props: HeroProps) {
  const { entry, activity } = props;
  if (entry.content_type === 5 && (!activity || !entry.extra.entries.length)) return null;
  return <Artwork entry={entry} activity={activity} showCover={entry.content_type !== 8}>
    {art => <HeroContent {...props} key={entry.id} art={art} />}
  </Artwork>;
}
