import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Anchor, Button, DiscoveryCoachmark, Text, Tooltip } from "@/components/common";
import type { ApplicationRecord } from "@/discord/games";
import type { Activity } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { DoorExitIcon, ExperimentalGameControllerLinkIcon, GroupPlusIcon, NitroWheelIcon, ScreenArrowIcon, ScreenDenyIcon, ScreenStreamIcon, ScreenXIcon, ShopIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { useChannel } from "@/stores";
import { closeMainActivity, setActivityPIP, setActivityPopOut, useMainActivityStore, type MainActivityLaunch } from "@/stores/actions/mainActivity";
import { api } from "@/stores/actions/messages";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { useConnectedGames } from "@/stores/connectedGames";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useGameApplicationCommands, type GameApplicationCommands } from "@/stores/gameApplications";
import { dismissLinkOffer, useLinkOffer } from "@/stores/gameUpsells";
import { useActivities } from "@/stores/presence";
import { useUserStore } from "@/stores/user";
import { openGameInvite, openParty } from "@/views/activities/inviteToGame";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { useCallName } from "@/views/audio/ScreenShare";
import { screenShareHidden, selectScreen, stopSharing, useScreenShare } from "@/views/audio/shareScreen";
import { explainScreenGuard, useVideoBlocked } from "@/views/audio/videoGuard";
import { Runtime } from "@/views/chat/accessories/ActivityPlayers";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { useStorefrontConfig } from "@/views/gameProfile/commerce/store";
import { openGameProfile } from "@/views/gameProfile/open";
import { useQuestBarEmpty } from "@/views/quests/QuestBar";
import { settingError } from "@/views/settings/prefs";
import { NotSharing } from "./SharingPopout";
import "./activityPanel.css";

const CONNECTING = 90_000;
const gameFeatures = "https://support.discord.com/hc/articles/27893392334359";
const rewards: Record<string, string> = {
  "1443033465766281327": "https://www.riotgames.com/en/riot-games-discord-account-linking",
  "1356665549089800303": "https://discord.com/blog/link-world-of-warcraft-with-discord",
};
type Anchorage = RefObject<HTMLButtonElement | null>;

function useLoadedApplication(id: string) {
  useEffect(() => { if (id) void loadApplication(id).catch(() => undefined); }, [id]);
  return useApplications(() => getApplication(id));
}

interface ActionProps { icon: typeof ScreenXIcon; label: string; disabled?: boolean; onClick(): void; buttonRef?: Anchorage }
function PanelAction({ icon: Icon, label, disabled, onClick, buttonRef }: ActionProps) {
  return <Tooltip text={label}><button ref={buttonRef} type="button" className="pbtn_button pbtn_enabled gp-action wc-focus-ring" aria-label={label}
    aria-disabled={disabled} onClick={() => { if (!disabled) onClick(); }}><Icon size="refresh_sm" /></button></Tooltip>;
}

function useStreaming() {
  return useScreenShare(({ phase, share }) => share != null && phase !== "idle");
}

const StopStreaming = () => <PanelAction icon={ScreenXIcon} label={t("S5anIc")} onClick={stopSharing} />;

function StreamActivity({ name }: { name: string }) {
  const blocked = useVideoBlocked();
  const call = useLiveVoice((state) => state.call);
  if (useStreaming()) return <StopStreaming />;
  if (screenShareHidden()) return null;
  if (blocked) return <PanelAction icon={ScreenDenyIcon} label={t("GFr0GR")} onClick={explainScreenGuard} />;
  const label = !call ? t("2JQX8q") : !call.canShare ? t("uQn9B8") : t("AB5gTy", { game: name });
  return <PanelAction icon={ScreenArrowIcon} label={label} disabled={!call?.canShare} onClick={() => { if (call) selectScreen(call.channelId); }} />;
}

function Card({ target, icon, children, actions }: { target?: RefObject<HTMLDivElement | null>; icon: ReactNode; children: ReactNode; actions: ReactNode }) {
  return <section ref={target} className="gp-panel"><div className="gp-icon">{icon}</div><div className="gp-info">{children}</div><div className="gp-actions">{actions}</div></section>;
}

function JoinedActivity({ launch }: { launch: MainActivityLaunch }) {
  const app = useLoadedApplication(launch.applicationId);
  const { room, popOut } = useMainActivityStore();
  const channel = useChannel(room?.channelId);
  const place = useCallName(channel);
  const target = useRef<HTMLDivElement>(null);
  const [started] = useState(Date.now);
  const name = app?.name ?? t("UQMV/E");
  const visit = () => { if (channel) navigate(channelPath(channel.guild_id ?? null, channel.id)); };
  function show() {
    visit();
    if (popOut) setActivityPopOut(launch, false);
    else setActivityPIP(launch, false);
  }
  const inVoice = useLiveVoice((state) => !!channel && state.call?.channelId === channel.id);
  return <Card target={target} icon={<AppIcon app={{ id: launch.applicationId, name, icon: app?.icon ?? null }} size={32} />} actions={<>
    <StreamActivity name={name} />
    <PanelAction icon={DoorExitIcon} label={t("R/FK4A")} onClick={() => closeMainActivity(launch)} />
  </>}>
    <button type="button" className="gp-name body-sm/medium wc-focus-ring" onClick={show}><bdi>{name}</bdi></button>
    <NotSharing target={target} tip={!!room}>{inVoice
      ? <button type="button" className="gp-detail body-xs/medium wc-focus-ring" onClick={visit}><bdi>{place}</bdi></button>
      : <Text variant="body-xs/medium" color="text-subtle"><Runtime start={started} /></Text>}</NotSharing>
  </Card>;
}

function OwnStream() {
  const { profile, preview, share } = useScreenShare();
  const [title, setTitle] = useState("");
  useEffect(() => { if (preview) setTitle(preview.getVideoTracks()[0]?.label ?? ""); }, [preview, share]);
  const better = profile && (profile.resolution !== 720 || profile.fps === 60);
  return <Card icon={<ScreenStreamIcon size="lg" />} actions={<StopStreaming />}>
    <Text variant="body-sm/medium" color="text-strong" lineClamp={1}>{title || t("FeUKeA")}</Text>
    {better && <span className="gp-quality"><NitroWheelIcon size="xxs" color="var(--premium-tier-2-purple)" />
      <Text tag="span" variant="body-xs/semibold">{profile.resolution ? `${profile.resolution}p` : t("XjXqzh")} {t("bW+JCW", { value: profile.fps })}</Text></span>}
  </Card>;
}

function useGameLink(app: ApplicationRecord | undefined, commands: GameApplicationCommands) {
  const [startedFor, setStartedFor] = useState<string>();
  const [waiting, setWaiting] = useState(false);
  const linked = commands.hasAlreadyLinked;
  useEffect(() => {
    if (!waiting || linked) return;
    const timer = setTimeout(() => setWaiting(false), CONNECTING);
    return () => clearTimeout(timer);
  }, [waiting, linked]);
  async function connect() {
    if (!app) return;
    setStartedFor(app.id);
    setWaiting(true);
    try { await commands.startAuthorization(); }
    catch (error) {
      setWaiting(false);
      setStartedFor(undefined);
      if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("+XstB0"), { kind: "error" });
    }
  }
  return { started: !!app && startedFor === app.id, waiting: waiting && !linked, connect,
    stopWaiting: () => setWaiting(false), finish: () => setStartedFor(undefined) };
}

function useLinkReward(app: ApplicationRecord | undefined, ready: boolean) {
  const [rewarded, setRewarded] = useState<string>();
  const id = app?.parent_id ?? app?.id ?? "";
  useEffect(() => {
    if (!ready || !(id in rewards)) return;
    const request = new AbortController();
    api<{ status?: string }>("POST", "/oauth2/account-linking-achievement", { application_id: id }, undefined, undefined, request.signal)
      .then((result) => { if (!request.signal.aborted && result?.status !== "already_awarded") setRewarded(id); })
      .catch((error: unknown) => { if (!request.signal.aborted) console.error("[games] claiming the link reward failed", error); });
    return () => request.abort();
  }, [id, ready]);
  return !!id && rewarded === id;
}

interface PromptProps {
  app: ApplicationRecord;
  party?: Activity;
  commands: GameApplicationCommands;
  link: ReturnType<typeof useGameLink>;
  connected: boolean;
  offered: boolean;
  card: RefObject<HTMLDivElement | null>;
  linkButton: Anchorage;
  inviteButton: Anchorage;
}

function GamePrompts({ app, party, link, connected, offered, card, linkButton, inviteButton }: PromptProps) {
  const inviteContent = DiscoveryContent.ACCOUNT_LINK_INVITE_FRIENDS;
  const inviting = useDiscoveryContent(inviteContent, connected && !!party);
  const parent = app.parent_id ?? app.id;
  const rewarded = useLinkReward(app, connected);
  const learnMore = rewards[parent];
  const account = useLoadedApplication(learnMore ? parent : app.id);
  function invite() {
    closeInvite();
    if (party) openGameInvite(party);
  }
  const closeInvite = () => { link.finish(); void dismissDiscoveryContent(inviteContent).catch(settingError); };
  return <>
    <DiscoveryCoachmark shown={offered && !!account} target={linkButton} position="top" align="end" gradient="purple" onClose={() => dismissLinkOffer(app.id)}
      title={learnMore ? t("dPuaZE", { applicationName: account?.name ?? "" }) : t("hUbQT2", { gameName: app.name })} body={t("2lfjU+")}
      graphic={account && <AppIcon app={{ id: account.id, name: account.name, icon: account.icon ?? null }} size={64} />}
      actions={<>{learnMore && <Anchor href={learnMore}>{t("hvVgAZ")}</Anchor>}
        <Button size="small" onClick={() => { dismissLinkOffer(app.id); void link.connect(); }}>{t(learnMore ? "2cOIOr" : "jynBQ5")}</Button></>} />
    <DiscoveryCoachmark shown={link.waiting} target={linkButton} position="top" align="end" onClose={link.stopWaiting} title={t("ULvRFd")} body={t("HJJDr+")} />
    <DiscoveryCoachmark shown={connected && !inviting} target={card} position="top" onClose={link.finish}
      title={t(rewarded ? "ublzTG" : "MxAlrB")} body={t(rewarded ? "JgM2xu" : "/UTTEg")} actions={<Anchor href={gameFeatures}>{t("aRIFWD")}</Anchor>} />
    <DiscoveryCoachmark shown={inviting} target={inviteButton} position="top" align="end" onClose={closeInvite}
      title={t("0l2pEt")} body={t("DSZUK/")} actions={<Button size="small" onClick={invite}>{t("YdkBCH")}</Button>} />
  </>;
}

function useOwnParty(app: ApplicationRecord | undefined) {
  const me = useUserStore((state) => state.currentUserId);
  const activities = useActivities(me ?? "");
  return app && activities.find((activity) => openParty(activity) &&
    (activity.application_id === app.id || app.linked_games?.some(({ id }) => id === activity.application_id)));
}

function GameCard({ id, running, fallback }: { id: string; running: boolean; fallback: ReactNode }) {
  const app = useLoadedApplication(id);
  const commands = useGameApplicationCommands(id);
  const link = useGameLink(app, commands);
  const party = useOwnParty(app);
  const shop = useStorefrontConfig()?.value?.storefronts.find((entry) => entry.application_id === id || entry.game_id === id);
  const streaming = useStreaming(), questless = useQuestBarEmpty(), due = useLinkOffer(id);
  const card = useRef<HTMLDivElement>(null), linkButton = useRef<HTMLButtonElement>(null), inviteButton = useRef<HTMLButtonElement>(null);
  const linkable = commands.canStartAuthorization && !commands.hasAlreadyLinked;
  const offered = questless && linkable && due && !link.started;
  const connected = questless && link.started && commands.hasAlreadyLinked;
  if (!app || (running ? !commands.canStartAuthorization : !offered && !connected)) return fallback;
  return <Card target={card} icon={<AppIcon app={{ id, name: app.name, icon: app.icon ?? null }} size={32} />} actions={<>
    {linkable ? <PanelAction buttonRef={linkButton} icon={ExperimentalGameControllerLinkIcon} label={t("sbdnpw")} onClick={() => void link.connect()} />
      : shop ? <PanelAction icon={ShopIcon} label={t("vyaWs7")} onClick={() => openGameProfile(shop.game_id ?? id, { initialTab: "commerce" })} />
      : party && <PanelAction buttonRef={inviteButton} icon={GroupPlusIcon} label={t("hC/Zey")} onClick={() => openGameInvite(party)} />}
    {streaming && <StopStreaming />}
  </>}>
    <button type="button" className="gp-name body-sm/medium wc-focus-ring" onClick={() => openGameProfile(id)}><bdi>{app.name}</bdi></button>
    {running ? <NotSharing target={card} tip={!offered && !connected} /> : <Text variant="body-xs/medium" color="text-subtle">{t("W4N1ru")}</Text>}
    <GamePrompts app={app} party={party} commands={commands} link={link} connected={connected} offered={offered}
      card={card} linkButton={linkButton} inviteButton={inviteButton} />
  </Card>;
}

export function ActivityPanel() {
  const { running, ended } = useConnectedGames();
  const { launch, ready } = useMainActivityStore();
  const streaming = useStreaming();
  const playing = useActivities(useUserStore((state) => state.currentUserId) ?? "");
  const current = running.find((id) => playing.some((activity) => activity.application_id === id)) ?? running[0];
  const recent = !current && !!ended;
  const rest = launch && ready ? <JoinedActivity key={launch.requestId} launch={launch} /> : streaming ? <OwnStream />
    : recent ? <GameCard key={ended.id} id={ended.id} running={false} fallback={null} /> : null;
  return current ? <GameCard key={current} id={current} running fallback={rest} /> : rest;
}
