import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { Button, cx, Text } from "@/components/common";
import { gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import { activityLaunchLink, type ActivityBookmark } from "@/discord/mainActivity";
import type { Channel, Message } from "@/discord/types";
import { t, useLocale } from "@/i18n";
import { CompassIcon, EnvelopeIcon, FireIcon, SpotifyNeutralIcon, UserIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { openAppDirectory } from "@/router";
import { isAgeRestrictedChannel, isPrivateChannel, isThread, renderEmbeds, useCan, useCurrentUser, useSelectedGuildId, useUserSetting, useUserStore } from "@/stores";
import { hasProjectRoom, launchChannelPlay } from "@/stores/actions/mainActivity";
import { activityJoinProblem, useChannelActivity } from "@/stores/channelActivity";
import { useAppInstallState } from "@/stores/actions/appInstall";
import { useActivityHistory } from "@/stores/activityInventory";
import { useActivityLink, type ActivityLinkCard } from "@/stores/activityLinks";
import { useDirectoryGuildIds } from "@/stores/appDirectory";
import { getDirectoryEmbed, useDirectoryEmbed, type EmbeddedDirectoryApplication as App } from "@/stores/appDirectoryEmbed";
import { getApplication, getPublicActivity, loadApplication, useApplications } from "@/stores/applications";
import { useLurkingStore } from "@/stores/lurking";
import { useRelationshipStore } from "@/stores/relationship";
import { applicationIconURL, assetURL, userAvatarURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { useAppLauncher } from "@/views/composer/appLauncher";
import { openAppInstall, useActivityPlay } from "@/views/discoverApps/actions";
import { BannerMedia, useBannerMedia } from "@/views/discoverApps/AppBanner";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import type { AppMessageLink } from "../message/markup";
import { ActivityPlayers, PlayerPile } from "./ActivityPlayers";
import { AppStoreEmbed } from "./AppStoreEmbed";
import { ObscuredMedia } from "./attachments";
import "./appDirectoryEmbeds.css";

interface PendingProps {
  invalid: boolean;
  invite?: "pending" | "expired" | "banned";
  own?: boolean;
  template?: boolean;
  organization?: boolean;
}

function pendingCopy({ invalid, invite, own, template, organization }: PendingProps) {
  if (organization) return { title: invalid ? "jKi+kc" : "N/g9Z4", problem: "2/aTr2", detail: "L/fHgw" } as const;
  if (template) return { title: invalid ? "C7ZRNw" : "Xj87Yf", problem: "A6MwXE" } as const;
  if (!invite) return { title: invalid ? "j4KtLa" : "m9hXGR", problem: "NaQLEx", detail: "0H5OT2" } as const;
  return { title: !invalid ? "N/g9Z4" : own ? "HfUzlI" : "OMfs8i", problem: "Jhx/ud", detail: own ? "y7uT5j" : invite === "banned" ? "57nBty" : "p/zTYn" } as const;
}

export function PendingCard(props: PendingProps) {
  const { invalid } = props;
  const invite = !!props.invite || !!props.organization;
  const { title, problem, detail } = pendingCopy(props);
  const values = { displayNoun: "GUILD" };
  return <div className={cx("appEmbedPending", invite && invalid && "inviteInvalid")} aria-busy={!invalid}>
    <Text variant={invite && invalid ? "body-sm/medium" : "heading-sm/semibold"} lineClamp={1} color={invite && invalid ? "text-muted" : "interactive-text-default"}>
      {t(title, values)}
    </Text>
    {invalid ? <div className="appEmbedInvalid">
      <span><EnvelopeIcon size="custom" width={26} height={26} /></span>
      <div><Text variant={invite ? "heading-sm/medium" : "heading-sm/semibold"} color="text-feedback-critical">{t(problem)}</Text>
        {detail && <Text variant="body-sm/normal" color="interactive-text-default">{t(detail, values)}</Text>}</div>
    </div> : <div className="appEmbedSkeleton" aria-hidden><span /><span /><span /></div>}
  </div>;
}

function backgroundColor(color: number) {
  let r = color >> 16, g = (color >> 8) & 255, b = color & 255;
  while (0.299 * r + 0.587 * g + 0.114 * b > 255 * 0.275) {
    const min = Math.min(r, g, b), sum = Math.max(r, g, b) + min;
    if (sum > 255 && sum < 510) {
      const scale = sum / (2 * (510 - sum));
      const offset = sum - 255;
      r = (r - offset) * scale;
      g = (g - offset) * scale;
      b = (b - offset) * scale;
    } else { r /= 2; g /= 2; b /= 2; }
  }
  return `rgb(${r} ${g} ${b})`;
}

function ActivitySummary({ app }: { app: App }) {
  const guildId = useSelectedGuildId();
  const { friends, trending } = useActivityHistory(app.id);
  if (friends.length) return <>
    <PlayerPile users={friends} guildId={guildId} />
    {t("IJa+46", { count: friends.length })}
  </>;
  if (trending) return <><FireIcon size="xxs" />{t("TsWCdW")}</>;
  return <><UserIcon size="xxs" />{app.max_participants ? t("z8EAJW", { count: app.max_participants }) : t("RjceQU")}</>;
}

function AppInfo({ app, activity, installable }: { app: App; activity: boolean; installable: boolean }) {
  const locale = useLocale();
  if (activity) return <>
    {!!app.tags?.length && <Text tag="span" className="appEmbedCategory" variant="body-xs/medium" color="none" lineClamp={1}>
      {app.tags.map((tag, index) => <span key={index}>{tag}</span>)}
    </Text>}
    <Text tag="span" className="appEmbedCount" variant="body-xs/normal" color="none" lineClamp={1}>
      <ActivitySummary app={app} />
    </Text>
  </>;
  const category = app.categories?.[0]?.name;
  const count = app.directory_entry?.guild_count;
  return <>
    {category && <Text tag="span" className="appEmbedCategory" variant="body-xs/medium" color="none">{category}</Text>}
    {installable && app.integration_types_config?.[0] && !!count &&
      <Text tag="span" className="appEmbedCount" variant="body-xs/normal" color="none" lineClamp={1}>
        <CompassIcon size="xxs" />{t("6IW6Wi", { guildCount: new Intl.NumberFormat(locale, { notation: "compact" }).format(count) })}
      </Text>}
  </>;
}

interface CardProps {
  app: App;
  channel: Channel;
  record: App;
  metadata?: App;
  bookmark?: ActivityBookmark;
  authorId?: string;
}

function InvitationCard({ app, channel }: { app: App; channel: Channel }) {
  const owner = useUserStore((s) => s.authSession);
  const channelId = isThread(channel) ? channel.parent_id : channel.id;
  const { target, joined, instance } = useChannelActivity(app, channelId);
  const current = () => owner && owner === useUserStore.getState().authSession && getApplication(app.id) === app;
  const view = app.is_discoverable ? (event: MouseEvent) => {
    event.stopPropagation();
    if (current()) openAppDirectory(null, app.id);
  } : undefined;
  const button = <Button variant="overlay-primary" fullWidth disabled={!target || joined} title={target ? undefined : t(instance && channelId ? activityJoinProblem(app, channelId) : "f41E1g")}
    onClick={(event) => {
      event.stopPropagation();
      if (current() && target && !joined) launchChannelPlay(app, target);
    }}>{t(joined ? "DPfdsq" : instance ? "sqe0hj" : "RscU7I")}</Button>;
  return <AppEmbed app={app} header={t("pkq6Vq")} title={app.name} action={view} button={button} hideBanner className="activityInvitation">
    {instance ? <ActivityPlayers instance={instance} /> :
      <Text tag="span" className="appEmbedCategory" variant="body-xs/medium" color="none">{t(target ? "cX9uLZ" : "JBnc7N")}</Text>}
  </AppEmbed>;
}

export function ActivityInvitation({ message, channel }: { message: Message; channel: Channel }) {
  const visible = useUserSetting(renderEmbeds);
  const id = message.application?.id;
  if (!visible || !snowflake(id) || message.channel_id !== channel.id || message.application_id != null && message.application_id !== id) return null;
  return <ProfileCard id={id} channel={channel} invitation />;
}

function Card({ app, channel, record, bookmark, authorId, metadata }: CardProps) {
  const activity = !!app.embedded_surfaces?.includes(0);
  const installable = useAppInstallState(app) === "available";
  const owner = useUserStore((s) => s.authSession);
  const guildId = useSelectedGuildId();
  const installed = useDirectoryGuildIds(app.id);
  const launch = useAppLauncher(channel.id);
  const canSend = useCan(Permissions.SEND_MESSAGES, channel) || isPrivateChannel(channel);
  const available = (installable && app.integration_types_config?.[1] != null) || (guildId && installed.includes(guildId));
  const launcher = canSend && available ? launch : undefined;
  const custom = useActivityLink(app.id, bookmark?.linkId);
  const link = bookmark && { ...activityLaunchLink(bookmark, custom?.customId, authorId), channelId: bookmark.channelId };
  const surface = bookmark || record.embedded_surfaces?.includes(1) || record.embedded_surfaces?.includes(2) ? record : app;
  const play = useActivityPlay(surface, undefined, { from: "embed", link, channelId: channel.id });
  const current = () => getApplication(app.id) === record && (app === record || getDirectoryEmbed(app.id) === app) &&
    owner === useUserStore.getState().authSession;
  const view = launcher != null || app.is_discoverable;
  const action = view || (installable && owner && !activity) ? (event: MouseEvent) => {
    event.stopPropagation();
    if (!current()) return;
    if (launcher) launcher(app);
    else if (app.is_discoverable) openAppDirectory(null, app.id);
    else openAppInstall(app, guildId);
  } : undefined;
  const button = play ? <Button variant="overlay-primary" fullWidth disabled={play.disabled} onClick={(event) => {
    event.stopPropagation();
    if (current()) play.start();
  }}>{play.label}</Button> : action && <Button variant="overlay-primary" fullWidth onClick={action}>{t(view ? "hvVgAZ" : "NgXl3C")}</Button>;
  return <AppEmbed app={app} custom={custom} header={custom && app.name} title={custom?.title ?? app.name} action={action} button={button}>
    {custom ? <Text tag="span" variant="body-xs/normal" className="appEmbedCategory" color="none" lineClamp={2}>
      {custom.description}
    </Text> : <AppInfo app={metadata ?? app} activity={activity} installable={installable} />}
  </AppEmbed>;
}

interface EmbedProps {
  app: App;
  custom?: ActivityLinkCard;
  game?: { compact: boolean; cover?: string; icon?: string };
  spotify?: boolean;
  header?: string;
  title: string;
  className?: string;
  hideBanner?: boolean;
  action?: (event: MouseEvent) => void;
  button: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export function AppEmbed({ app, header, title, action, custom, game, hideBanner, spotify, className = "", children, button, footer }: EmbedProps) {
  const compact = game?.compact;
  const media = useBannerMedia(hideBanner || custom || game ? undefined : app, "embed");
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const bot = app.bot;
  const icon = game?.icon ?? (spotify ? undefined : app.icon ? applicationIconURL(app.id, app.icon) : bot && (bot.avatar || bot.discriminator === "0000")
    ? userAvatarURL({ ...bot, bot: true, avatar: bot.avatar ?? null }) : assetURL("aa9bb230adf0286f.png"));
  const [first, second] = useAvatarPalette(icon);
  const banner = hideBanner || compact ? undefined : game ? game.cover : custom ? proxied(custom.banner) : undefined;
  const interactive = media.animated || media.video;
  const Target = action ? "button" : "div";
  return <div className={cx("appDirectoryEmbed", className, compact && "gameInviteCompact")} style={{ background: `linear-gradient(45deg, ${backgroundColor(first)}, ${backgroundColor(second)})` }}>
    {header && <Text variant="body-xs/semibold" className="appEmbedHeader" lineClamp={1} color="none">{header}</Text>}
    {(banner || media.image || media.video) && <Target className={`appEmbedBanner wc-focus-ring${media.artwork || media.video || custom ? " activity" : ""}`} type={action && "button"}
      onMouseEnter={interactive ? () => setHovered(true) : undefined} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} aria-label={action && app.name} onClick={action}>
      {banner ? <img alt="" draggable={false} src={banner} /> : <BannerMedia media={media} active={hovered || focused} />}
    </Target>}
    <div className="appEmbedBody">
      <Target type={action && "button"} className="appEmbedContent wc-focus-ring" onClick={action}>
        {icon ? <img className="appEmbedIcon" alt="" draggable={false} src={icon} width={compact ? 32 : 64} height={compact ? 32 : 64} /> :
          <SpotifyNeutralIcon className="appEmbedIcon" size="custom" width={64} height={64} color="currentColor" />}
        <span className="appEmbedInfo">
          <Text tag="span" variant={compact ? "body-sm/semibold" : "body-md/semibold"} className="appEmbedName" color="none" lineClamp={spotify ? 2 : 1}>{title}</Text>
          {children}
        </span>
      </Target>
      {button}
      {footer}
    </div>
  </div>;
}

export function useMessageApplication(id: string, direct = false) {
  const user = useCurrentUser();
  const session = useLurkingStore((s) => s.connected ? s.generation : null);
  const record = useApplications(() => direct ? getPublicActivity(id) : getApplication(id)) as (App & ApplicationRecord) | undefined;
  const account = user?.id;
  useEffect(() => {
    if (!account || session == null || session !== useLurkingStore.getState().generation || record) return;
    void loadApplication(id, direct).catch(() => undefined);
  }, [account, id, session, record, direct]);
  return user && session != null ? record : undefined;
}

export function RestrictedApp({ invitation, adult }: { invitation?: boolean; adult: boolean }) {
  const reason = invitation ? adult ? "B99UMJ" : "GhU4yl" : adult ? "NIZyKq" : "LPOzxB";
  return <div className="appEmbedRestricted">
    <Text variant="body-xs/semibold">{t(invitation ? "pkq6Vq" : "bZBN64")}</Text>
    <Text variant="body-sm/normal" color="text-muted">{t(reason)}</Text>
  </div>;
}

function ProfileCard({ id, bookmark, store, install, channel, authorId, invitation }: AppMessageLink & { channel: Channel; authorId?: string; invitation?: boolean }) {
  const record = useMessageApplication(id, !!store || !!install);
  const installable = useAppInstallState(install ? record : undefined) === "available";
  const user = useCurrentUser();
  const blocked = user?.nsfw_allowed !== true || (!isPrivateChannel(channel) && !isAgeRestrictedChannel(channel));
  const restricted = blocked && record && gameIsRestricted(record, false);
  const room = useRelationshipStore(() => !!bookmark && !!record && hasProjectRoom(record));
  const supported = !bookmark && !invitation || record?.embedded_surfaces?.includes(0) || room;
  const lookup = !store && !invitation && supported && (!install || installable) && (!(bookmark || install) || record?.is_discoverable !== false);
  const { application: app, invalid } = useDirectoryEmbed(record && !restricted && lookup ? id : undefined);
  if (!user || !record || !supported) return null;
  if (restricted || (blocked && app && gameIsRestricted(app, false))) return <RestrictedApp invitation={invitation} adult={user.nsfw_allowed === true} />;
  if (store) return record.storefront_available === true ? <AppStoreEmbed app={record} guildId={channel.guild_id}
    skuId={store.skuId} allowAdult={!blocked} /> : null;
  if (install) {
    if (!installable || app?.conjure_project_id != null) return null;
    return <Card app={record} record={record} metadata={app} authorId={authorId} channel={channel} />;
  }
  if (invitation) return <InvitationCard app={record} channel={channel} />;
  if (!bookmark && !app) return <PendingCard invalid={invalid} />;
  return <Card app={app ?? record} record={record} bookmark={bookmark} authorId={authorId} channel={channel} />;
}

interface Props {
  links: AppMessageLink[];
  channel: Channel;
  authorId?: string;
  spoiler: boolean;
  edited: string | null;
}

export function AppDirectoryEmbeds({ links, channel, authorId, spoiler, edited }: Props) {
  const visible = useUserSetting(renderEmbeds);
  if (!visible) return null;
  return links.map((link) => {
    const key = link.store ? `${link.id}:store:${link.store.skuId ?? ""}` : link.id;
    return spoiler ? <ObscuredMedia key={`${key}:${edited}`} spoiler><ProfileCard {...link} authorId={authorId} channel={channel} /></ObscuredMedia> :
      <ProfileCard key={key} {...link} authorId={authorId} channel={channel} />;
  });
}
