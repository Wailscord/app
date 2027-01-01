import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { Button, Checkbox, Popout, Text, Tooltip } from "@/components/common";
import { channelPath, navigate } from "@/router";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { ChannelType, type Channel } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { AppsIcon, ChevronSmallRightIcon, CircleXIcon, UserPlusIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useCan, useGuild } from "@/stores";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { isAgeRestrictedChannel } from "@/stores/channel";
import { DiscoveryContent, dismissDiscoveryContent, dismissVersion, useDiscoveryContent, useDiscoveryContentDismissed, VOICE_LAUNCHER_BADGE } from "@/stores/discovery";
import { refreshed } from "@/stores/copyRefresh";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useLauncherCatalog, useVoiceBanner } from "@/stores/launcherCatalog";
import { useLauncherBadge } from "@/stores/launcherNews";
import { useCurrentUser } from "@/stores/user";
import { Permissions } from "@/utils";
import { useAppLauncher } from "@/views/composer/appLauncher";
import { AppBanner } from "@/views/discoverApps/AppBanner";
import { useActivityPlay } from "@/views/discoverApps/actions";
import { openInviteModal } from "@/views/menus";
import { settingError } from "@/views/settings/prefs";
import { openVoiceChat } from "./callShortcuts";
import { CallWindowContext } from "./detached/Controls";
import { TrayButton } from "./TrayButton";
import "./callActivities.css";

interface CallChat { open: boolean; toggle(): void }
function useActivityProblem(channel: Channel): MessageKey | undefined {
  const guild = useGuild(channel.guild_id), user = useCurrentUser();
  const allowed = useCan(Permissions.USE_EMBEDDED_ACTIVITIES, channel), connect = useCan(Permissions.CONNECT, channel);
  const inside = useVoiceStateStore(() => !!user && getVoiceState(channel.guild_id, user.id)?.channel_id === channel.id);
  if (!channel.guild_id) return channel.type === ChannelType.DM || channel.type === ChannelType.GROUP_DM ? undefined : "j29zCr";
  if (channel.type !== ChannelType.GUILD_VOICE || !guild || guild.afk_channel_id === channel.id) return "j29zCr";
  if (!allowed) return "hHGrWz";
  if (isAgeRestrictedChannel(channel) && user?.nsfw_allowed !== true) return "pKLV22";
  return inside || connect ? undefined : "j29zCr";
}

function useCallLauncher(channel: Channel, chat?: CallChat): ((app?: DirectoryApplication) => void) | undefined {
  const launch = useAppLauncher(channel.id), [waiting, setWaiting] = useState<{ app?: DirectoryApplication }>();
  const child = useContext(CallWindowContext);
  useEffect(() => { if (waiting && launch) { setWaiting(undefined); launch(waiting.app, true); } }, [waiting, launch]);
  if (launch) return (app) => { child?.surface.focus(true); launch(app, true); };
  return chat && !chat.open ? (app) => { setWaiting({ app }); chat.toggle(); } : undefined;
}

function ActivityCard({ app, channelId, close }: { app: DirectoryApplication; channelId: string; close?: () => void }) {
  const child = useContext(CallWindowContext);
  const play = useActivityPlay(app, () => { child?.surface.focus(true); close?.(); }, { from: "launcher", channelId });
  return <Tooltip text={app.name}><button className="callActivity wc-focus-ring" aria-label={t("XjP/R+", { buttonText: play?.label ?? t("RscU7I"), applicationName: app.name })}
    disabled={!play || play.disabled} onClick={play?.start}><AppBanner app={app} mode="medium" /></button></Tooltip>;
}

function MiniShelf({ channel, seeAll, close, keep, leave }: { channel: Channel; seeAll?: (app?: DirectoryApplication) => void; close(): void; keep(): void; leave(): void }) {
  const { activities } = useLauncherCatalog(channel.guild_id ?? undefined, undefined);
  const banner = useVoiceBanner();
  return <section className="callShelf" aria-label={t("2lnYtB")} onMouseEnter={keep} onMouseLeave={leave}>
    <header><AppsIcon size="md" color="currentColor" aria-hidden /><Text variant="body-sm/medium">{t("f3Cz25")}</Text>
      {seeAll && <button className="wc-focus-ring" onClick={() => { close(); seeAll(); }}><Text tag="span" variant="body-sm/medium">{t("K8+z4S")}</Text><ChevronSmallRightIcon size="custom" width={12} height={12} aria-hidden /></button>}</header>
    {banner && seeAll && <button className="callShelfBanner wc-focus-ring" onClick={() => { close(); seeAll(banner.app); }}><img src={banner.image} alt={banner.description} /></button>}
    <div>{activities.slice(0, 5).map((app) => <ActivityCard key={app.id} app={app} channelId={channel.id} close={close} />)}</div>
  </section>;
}

const OPEN_DELAY = 200, CLOSE_DELAY = 300;
export function CallActivityButton({ channel, chat }: { channel: Channel; chat?: CallChat }) {
  const problem = useActivityProblem(channel), open = useCallLauncher(channel, chat), [shown, show] = useState(false);
  const timer = useRef<number>(undefined), label = t(problem ?? "qJvTKQ");
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const taught = useDiscoveryContent(DiscoveryContent.VOICE_PANEL_ACTIVITIES_SHAPES_BUTTON_EDUCATION_TOOLTIP, !problem && !!open);
  const badge = useLauncherBadge();
  const later = (value: boolean) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => show(value), value ? OPEN_DELAY : CLOSE_DELAY); };
  const close = () => { window.clearTimeout(timer.current); show(false); };
  const active = useMainActivityStore((state) => state.room?.channelId === channel.id);
  const button = <TrayButton icon={AppsIcon} label={label} tip={problem ? label : null} color={active ? "green" : undefined} aria-disabled={!!problem || !open}
    onClick={() => {
      if (problem) return;
      close();
      if (taught) void dismissDiscoveryContent(DiscoveryContent.VOICE_PANEL_ACTIVITIES_SHAPES_BUTTON_EDUCATION_TOOLTIP).catch(settingError);
      if (badge) void dismissVersion(VOICE_LAUNCHER_BADGE, badge).catch(settingError);
      open?.();
    }} onMouseEnter={problem ? undefined : () => later(true)} onMouseLeave={() => later(false)}>
    {badge > 0 && !problem && <span className="callActivityNews" aria-hidden />}
  </TrayButton>;
  if (problem) return button;
  return <Tooltip text={t("P8vmUv")} forceOpen={taught} shouldShow={taught && !shown} labelChild={false}><span><Popout position="top" spacing={16} animation="fade" shouldShow={shown} onRequestClose={close}
    renderPopout={() => <MiniShelf channel={channel} seeAll={open} close={close} keep={() => window.clearTimeout(timer.current)} leave={() => later(false)} />}>{button}</Popout></span></Tooltip>;
}

export function SidebarActivities({ channel }: { channel: Channel }) {
  const problem = useActivityProblem(channel), badge = useLauncherBadge();
  const active = useMainActivityStore((state) => state.room?.channelId === channel.id);
  const open = useCallLauncher(channel, { open: false, toggle() {
    if (channel.guild_id) openVoiceChat(channel);
    else navigate(channelPath(null, channel.id));
  } });
  const label = t(problem ?? "qJvTKQ");
  return <Tooltip text={label}>
    <button type="button" className="pbtn_button pbtn_enabled voiceActivities wc-focus-ring" aria-label={label} aria-disabled={!!problem} aria-pressed={active} onClick={() => {
      if (problem) return;
      if (badge) void dismissVersion(VOICE_LAUNCHER_BADGE, badge).catch(settingError);
      open?.();
    }}>
      <AppsIcon size="refresh_sm" />{badge > 0 && !problem && <span className="callActivityNews" aria-hidden />}
    </button>
  </Tooltip>;
}

const useClosedTile = create<{ channelId: string | null }>(() => ({ channelId: null }));

export function useCallActivityTile(channel: Channel, people: number, chat?: CallChat): ((width: number) => ReactNode) | undefined {
  const guild = useGuild(channel.guild_id), problem = useActivityProblem(channel), open = useCallLauncher(channel, chat);
  const invite = useCan(Permissions.CREATE_INSTANT_INVITE, channel), closed = useClosedTile((state) => state.channelId), never = useDiscoveryContentDismissed(DiscoveryContent.VC_TILE_ACTIVITIES_ENTRY_POINT);
  const playing = useEmbeddedActivitiesStore((state) => [...state.instances.values()].some((instance) => instance.location.channel_id === channel.id));
  useEffect(() => { if (closed && closed !== channel.id) useClosedTile.setState({ channelId: null }); }, [closed, channel.id]);
  const child = useContext(CallWindowContext);
  if (!guild || guild.afk_channel_id === channel.id || channel.type === ChannelType.GUILD_STAGE_VOICE) return;
  const activities = !problem && !playing, close = () => useClosedTile.setState({ channelId: channel.id });
  if (people >= 2) {
    if (!activities || never || closed === channel.id) return;
    return (width) => width < 250 ? <SmallTile open={open} close={close} /> : <SuggestionTile channel={channel} width={width} close={close} />;
  }
  if (people !== 1 || !invite || channel.user_limit === 1) return;
  return (width) => width < 250 ? <SmallTile open={activities ? open : undefined} close={close} /> : <div className="callExtraTile callInviteTile">
    <img src={proxied("https://discord.com/assets/664390de11a80444.svg")} alt="" />
    <div><Button variant="secondary" icon={UserPlusIcon} onClick={() => { child?.surface.focus(true); openInviteModal(guild, channel); }}>{t("EE+P0H")}</Button>
      {activities && open && <Button variant="secondary" icon={AppsIcon} onClick={() => open()}>{t("qnFavR")}</Button>}</div>
  </div>;
}

function SmallTile({ open, close }: { open?: () => void; close(): void }) {
  if (!open) return null;
  return <div className="callExtraTile"><Tooltip text={t("qJvTKQ")}><button className="callTileLaunch wc-focus-ring" aria-label={t("qJvTKQ")} onClick={() => open()}><AppsIcon size="custom" width={40} height={40} /></button></Tooltip>
    <button className="callTileClose wc-focus-ring" aria-label={t("cpT0Cq")} onClick={close}><CircleXIcon size="md" /></button></div>;
}
function SuggestionTile({ channel, width, close }: { channel: Channel; width: number; close(): void }) {
  const { activities } = useLauncherCatalog(channel.guild_id ?? undefined, undefined), wide = width > 300;
  return <div className="callExtraTile">
    {wide && <Text className="callTileHeading" variant={width > 550 ? "body-md/semibold" : "body-sm/semibold"}>{t("7BKMcG")}</Text>}
    <div className="callTileActivities" data-small={!wide || undefined}>{activities.slice(0, 3).map((app) => <ActivityCard key={app.id} app={app} channelId={channel.id} />)}</div>
    <Checkbox checked={false} onChange={() => void dismissDiscoveryContent(DiscoveryContent.VC_TILE_ACTIVITIES_ENTRY_POINT).catch(settingError)}>{t(refreshed("5E9SB9", "2gSvVx"))}</Checkbox>
    <button className="callTileClose wc-focus-ring" aria-label={t("cpT0Cq")} onClick={close}><XSmallIcon size="md" /></button>
  </div>;
}
