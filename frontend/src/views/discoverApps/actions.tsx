import { lazy, Suspense, useEffect, useState } from "react";
import type { AppInstallLink } from "@/discord/appInstallLink";
import { mainActivitySupported, type ActivityBookmark, type MainActivityApplication } from "@/discord/mainActivity";
import { showToast } from "@/extensions/registry";
import { cloudPlayApplication, type CloudPlaySource } from "@/stores/cloudPlay";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { canInstallApp } from "@/stores/actions/appInstall";
import { canLaunchMainActivity, hasProjectRoom, launchChannelPlay, launchMainActivity, launchOrFocusActivity, openActivityBookmark } from "@/stores/actions/mainActivity";
import { getPublicActivity, loadApplication, useApplications } from "@/stores/applications";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { snowflake } from "@/utils/snowflake";
import { useCommandRevision, type ApplicationCommand } from "@/stores/actions/composer";
import { useLurkingStore } from "@/stores/lurking";
import { activityBotAllowed, canSupplyActivitySource, supportsActivityDM, useChannelActivity, usesProjectFrame } from "@/stores/channelActivity";
import { isApplicationInTestMode } from "@/stores/testMode";
import { useRelationshipStore } from "@/stores/relationship";
import type { DirectoryApplication } from "@/stores/appDirectory";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import type { StoreTarget } from "./AppStore";

const Install = lazy(() => import("./Install"));
const StoreModal = lazy(() => import("./AppStore").then(({ StoreModal }) => ({ default: StoreModal })));

export function useActivityDM(id: string | undefined, botId: string | undefined, selected?: ApplicationCommand) {
  const revision = useCommandRevision();
  const allowed = () => !!botId && activityBotAllowed(botId);
  const unblocked = useRelationshipStore(allowed);
  const eligible = useUserStore(allowed) && unblocked;
  const [verified, setVerified] = useState<{ id: string; botId: string; revision: number; selected?: ApplicationCommand }>();
  useEffect(() => {
    if (!id || !botId || !eligible) return;
    let live = true;
    void supportsActivityDM(id, botId, selected).then((supported) => {
      if (live) setVerified(supported ? { id, botId, revision, selected } : undefined);
    });
    return () => { live = false; };
  }, [id, botId, revision, eligible, selected]);
  return eligible && verified && verified.id === id && verified.botId === botId && verified.revision === revision && verified.selected === selected;
}

export function usePublicActivity(id: string | undefined) {
  const app = useApplications(() => id ? getPublicActivity(id) : undefined);
  const epoch = useEmbeddedActivitiesStore((s) => s.epoch);
  useEffect(() => {
    if (!app && snowflake(id)) void loadApplication(id, true).catch(() => undefined);
  }, [id, app, epoch]);
  return app;
}

function launchProject(app: MainActivityApplication, close?: () => void, link?: ActivityBookmark) {
  const account = getCurrentUser()?.id;
  const owner = useUserStore.getState().authSession;
  if (!owner || !account || !hasProjectRoom(app)) return;
  close?.();
  void openActivityBookmark(app.id, link ?? {}, account, app).then((opened) => {
    if (!opened && owner === useUserStore.getState().authSession) showToast(t("GZa4J0"), { kind: "error" });
  });
}

export function useActivityLaunch(app: MainActivityApplication | undefined, close?: () => void) {
  const owner = useUserStore((s) => s.authSession);
  const allowed = useUserStore(() => getCurrentUser()?.nsfw_allowed);
  const supported = owner && app?.bot?.id && mainActivitySupported(app, allowed);
  const direct = supported && canLaunchMainActivity(app);
  const assigned = useApplications(() => !!app && !direct && usesProjectFrame(app));
  const room = useRelationshipStore(() => assigned && !!app && hasProjectRoom(app));
  const botId = supported && !direct && (!assigned || room) ? app.bot?.id : undefined;
  const dm = useActivityDM(app?.id, botId);
  if (!owner || !app || !direct && !dm) return;
  return () => {
    if (owner !== useUserStore.getState().authSession) return;
    if (room) launchProject(app, close);
    else launchOrFocusActivity(app, botId, close);
  };
}

const playLabels = { start: "RscU7I", join: "sqe0hj", joined: "DPfdsq", dm: "JeK1Wg", room: "PPYvuv" } as const;

type PlayEntry =
  | { from: "launcher"; channelId: string }
  | { from: "embed"; channelId: string; link?: ActivityBookmark }
  | { from: "cloud"; source: CloudPlaySource };

export function useActivityPlay(app: MainActivityApplication | null | undefined, close?: () => void, entry?: PlayEntry) {
  const link = entry?.from === "embed" ? entry.link : undefined;
  const cloudPlay = entry?.from === "cloud" ? entry.source : undefined;
  const channelId = entry?.from !== "cloud" ? entry?.channelId : undefined;
  const owner = useUserStore((s) => s.authSession);
  const allowed = useUserStore(() => getCurrentUser()?.nsfw_allowed);
  const supported = app && mainActivitySupported(app, allowed);
  const contextless = supported && canLaunchMainActivity(app);
  const preferRoom = () => !!owner && !!app && cloudPlay === undefined && (!!link || !contextless) && hasProjectRoom(app);
  useRelationshipStore(preferRoom);
  const room = useApplications(preferRoom);
  const directLauncher = contextless && entry?.from === "launcher" && !isApplicationInTestMode(app.id);
  const legacy = useApplications(() => !!app && !contextless && !usesProjectFrame(app));
  const candidate = owner && supported && (legacy || directLauncher) && !room && app || undefined;
  const { target, joined } = useChannelActivity(candidate, channelId);
  const botId = !target && !contextless ? candidate?.bot?.id : undefined;
  const dm = useActivityDM(candidate?.id, botId);
  if (!owner || !app) return;
  if (room) return { action: "room" as const, label: t(playLabels.room), disabled: false, start() {
    if (owner === useUserStore.getState().authSession && preferRoom()) launchProject(app, close, link);
  } };
  if (!contextless && !target && !dm) return;
  const destination = target ?? (botId && dm ? { botId } : undefined);
  const action: keyof typeof playLabels = target?.instanceId ? joined ? "joined" : "join" : dm ? "dm" : "start";
  const disabled = joined || !!directLauncher && (!target || !!target.guildId && !target.instanceId && !canSupplyActivitySource(app, target.channelId, target.guildId));
  return { action, label: t(playLabels[action]), disabled, channelTarget: contextless ? undefined : target, start() {
    if (disabled || owner !== useUserStore.getState().authSession || !canLaunchMainActivity(app, directLauncher ? undefined : destination)) return;
    if (cloudPlay !== undefined && cloudPlayApplication(cloudPlay) !== app) return;
    close?.();
    if (directLauncher && target) launchChannelPlay(app, target);
    else launchMainActivity(app.id, link, destination, cloudPlay);
  } };
}

export function openAppStore(app: DirectoryApplication, target?: StoreTarget) {
  const owner = useUserStore.getState().authSession;
  const { connected, generation } = useLurkingStore.getState();
  if (!owner || !connected || !app.storefront_available) return;
  openModal((close) => <Suspense fallback={null}><StoreModal app={app} owner={owner} generation={generation} close={close} target={target} /></Suspense>);
}

export function openAppInstall(app: DirectoryApplication | AppInstallLink, guildId?: string | null) {
  const owner = useUserStore.getState().authSession;
  const { connected, generation } = useLurkingStore.getState();
  if (!owner || !connected) return;
  if ("name" in app) {
    if (!canInstallApp(app)) return;
    if (app.custom_install_url) return openContentLink(app.custom_install_url);
  }
  openModal((close) => <Suspense fallback={null}>
    <Install app={app} owner={owner} generation={generation} close={close} preferredGuildId={guildId} />
  </Suspense>);
}
