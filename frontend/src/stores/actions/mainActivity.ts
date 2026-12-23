import {
  activityLaunchLink, mainActivityEligible, mainActivitySupported, validFrameHash, type ActivityBookmark, type ChannelActivityTarget,
  type MainActivityApplication, type MainActivityLink, type MainActivityRoom,
} from "@/discord/mainActivity";
import { t, tx } from "@/i18n";
import { channelPath, getRoute, navigate, onRouteChange } from "@/router";
import { privateChannelName } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { loadActivityLink } from "../activityLinks";
import { getApplication, isProjectApplication, loadApplication } from "../applications";
import { getChannel } from "../channel";
import { activityBotAllowed, appChannelTarget, canSupplyActivitySource, channelActivityTarget, joinedActivityRoom, supportsActivityDM, usesProjectFrame, voiceAppTarget } from "../channelActivity";
import { cloudPlayApplication, type CloudPlaySource } from "../cloudPlay";
import { defineStore } from "../core";
import { on } from "../dispatcher";
import { useEmbeddedActivitiesStore } from "../embeddedActivities";
import { isBlockedOrIgnored } from "../relationship";
import { getSelectedChannelId } from "../selected";
import { isApplicationInTestMode } from "../testMode";
import { getCurrentUser, getUser, useUserStore } from "../user";
import { api } from "./messages";

type Destination = ChannelActivityTarget | { botId: string; channelId?: never; guildId?: never; instanceId?: never; appChannel?: never; voiceCallId?: never; guildSource?: never };

export function assignedFrame(target?: Destination) {
  return target?.appChannel || target?.voiceCallId != null;
}

export interface MainActivityLaunch {
  requestId: number;
  frameRefresh?: boolean;
  link: MainActivityLink;
  destination?: Destination;
  cloudPlay?: CloudPlaySource;
  applicationId: string;
  accountId: string;
  sessionId: string;
  epoch: number;
}

const closed = { launch: null, room: null, roomHost: "", ready: false, pip: false, interactivePip: false, popOut: false, frameBaseline: null as number | null, updateAvailable: false };
export const useMainActivityStore = defineStore(() => ({
  v: 0, ...closed, launch: null as MainActivityLaunch | null, room: null as MainActivityRoom | null,
}));

const frameGrace = 5000;
const deployments = new Map<string, number>();
on(["READY", "LOGOUT"], () => deployments.clear());
on<{ application_id: string; updated_at?: string }>("APPLICATION_FRAME_UPDATE", ({ application_id: id, updated_at }) => {
  const session = useEmbeddedActivitiesStore.getState();
  if (!snowflake(id) || !session.sessionId || !session.accountId) return;
  const now = Date.now();
  for (const [key, time] of deployments) {
    if (time > now - frameGrace) break;
    deployments.delete(key);
  }
  deployments.delete(id);
  deployments.set(id, now);
  const { launch, frameBaseline, updateAvailable } = useMainActivityStore.getState();
  if (launch?.applicationId !== id || launch.epoch !== session.epoch || frameBaseline == null || updateAvailable ||
    updated_at && Date.parse(updated_at) <= frameBaseline) return;
  useMainActivityStore.setState({ updateAvailable: true });
});

export function beginActivityFrame(launch: MainActivityLaunch): boolean {
  const target = launch.destination;
  if (useMainActivityStore.getState().launch !== launch || target && !target.guildSource && !assignedFrame(target)) return false;
  const now = Date.now();
  const recent = deployments.get(launch.applicationId);
  const refresh = launch.frameRefresh === true || recent != null && now - recent < frameGrace;
  useMainActivityStore.setState({ frameBaseline: refresh ? now : now - frameGrace });
  return refresh;
}

export function registerActivityReady(launch: MainActivityLaunch, room?: MainActivityRoom, host = "") {
  const target = launch.destination;
  const current = useMainActivityStore.getState();
  if (current.launch !== launch || current.ready) return false;
  if (target && !target.guildSource && !assignedFrame(target)) {
    if (!room?.instanceId || target.guildId !== room.guildId || target.instanceId && target.instanceId !== room.instanceId ||
      (target.channelId ? target.channelId !== room.channelId : getChannel(room.channelId)?.recipient_ids?.[0] !== target.botId)) return false;
  } else if (room) return false;
  useMainActivityStore.setState({ ready: true, room: room ?? null, roomHost: room?.guildId ? host : "" });
  return true;
}

export function watchActivityRoute(launch: MainActivityLaunch, invalidate: () => void, reviewing: () => boolean) {
  return onRouteChange((route) => {
    const { launch: owner, room, ready, pip, popOut } = useMainActivityStore.getState();
    if (popOut && owner === launch && !reviewing()) return;
    if (owner !== launch || !ready || assignedFrame(launch.destination) || reviewing()) { invalidate(); return; }
    if (!pip && (!room || route.name !== "channel" || route.channelId !== room.channelId)) setActivityPIP(launch, true);
  });
}

export function setActivityPIP(launch: MainActivityLaunch, pip: boolean) {
  const state = useMainActivityStore.getState();
  const room = state.room;
  if (state.launch !== launch || !state.ready || state.pip === pip || assignedFrame(launch.destination)) return;
  const { epoch, sessionId, accountId } = useEmbeddedActivitiesStore.getState();
  if (epoch !== launch.epoch || sessionId !== launch.sessionId || accountId !== launch.accountId || getCurrentUser()?.id !== accountId) return;
  if (!pip) {
    const app = getApplication(launch.applicationId);
    if (!app) return;
    if (room) {
      if (!joinedActivityRoom(app, room)) return;
      const route = getRoute();
      if (route.name !== "channel" || route.channelId !== room.channelId) navigate(channelPath(room.guildId ?? null, room.channelId));
    } else if (!canLaunchMainActivity(app, launch.destination)) return;
  }
  if (useMainActivityStore.getState().launch === launch) useMainActivityStore.setState({ pip });
}

export function setActivityPopOut(launch: MainActivityLaunch, popOut: boolean) {
  const state = useMainActivityStore.getState(), target = launch.destination;
  if (state.launch !== launch || !state.ready || state.popOut === popOut || !target?.appChannel && !state.room) return;
  if (!popOut && target?.appChannel && getSelectedChannelId() !== target.channelId) navigate(channelPath(target.guildId ?? null, target.channelId));
  const pip = !popOut && !!state.room && getSelectedChannelId() !== state.room.channelId;
  useMainActivityStore.setState({ popOut, pip });
}

export function canLaunchMainActivity(app: MainActivityApplication, destination?: Destination) {
  const user = getCurrentUser();
  if (!user || destination?.botId && (app.bot?.id !== destination.botId || !activityBotAllowed(destination.botId))) return false;
  if (destination?.guildSource) {
    return !!destination.guildId && !destination.botId && !destination.instanceId && !assignedFrame(destination) &&
      canSupplyActivitySource(app, destination.channelId, destination.guildId);
  }
  if (destination?.voiceCallId != null) {
    return !!destination.guildId && !destination.appChannel && !destination.botId && !destination.instanceId &&
      voiceAppTarget(app, destination.channelId, destination.voiceCallId)?.guildId === destination.guildId;
  }
  if (destination?.appChannel) {
    return !!destination.guildId && !destination.botId && !destination.instanceId &&
      appChannelTarget(app, destination.channelId)?.guildId === destination.guildId;
  }
  if (!destination) return mainActivityEligible(app, user.nsfw_allowed);
  if ((!destination.instanceId || destination.botId) && (usesProjectFrame(app) || mainActivityEligible(app, user.nsfw_allowed))) return false;
  return mainActivitySupported(app, user.nsfw_allowed);
}

let nextRequest = 0;

export function reloadActivityFrame(launch: MainActivityLaunch, app: MainActivityApplication, source: "user" | "sdk" = "user") {
  const state = useMainActivityStore.getState();
  const { accountId, sessionId, epoch } = useEmbeddedActivitiesStore.getState();
  const allowed = source === "sdk" ? assignedFrame(launch.destination) : state.updateAvailable || launch.destination?.appChannel;
  if (!allowed || state.launch !== launch || !state.ready || state.pip || state.room || state.frameBaseline == null ||
    launch.epoch !== epoch || launch.sessionId !== sessionId || launch.accountId !== accountId || accountId !== getCurrentUser()?.id ||
    launch.applicationId !== app.id || launch.cloudPlay !== undefined && cloudPlayApplication(launch.cloudPlay) !== app ||
    !canLaunchMainActivity(app, launch.destination)) return;
  useMainActivityStore.setState({ ...closed, launch: { ...launch, requestId: ++nextRequest, frameRefresh: source === "user", link: {} } });
}

export function launchOrFocusActivity(app: MainActivityApplication, botId?: string, close?: () => void) {
  const destination = botId ? { botId } : undefined;
  if (!app.bot?.id || !canLaunchMainActivity(app, destination)) return;
  close?.();
  const { launch, pip } = useMainActivityStore.getState();
  if (pip && launch?.applicationId === app.id) {
    nextRequest++;
    setActivityPIP(launch, false);
    return;
  }
  launchMainActivity(app.id, {}, destination);
}

export function launchChannelPlay(app: MainActivityApplication, target: ChannelActivityTarget) {
  const current = channelActivityTarget(app, target.channelId);
  if (!current || current.guildId !== target.guildId || current.instanceId !== target.instanceId) return;
  if (current.instanceId || !canLaunchMainActivity(app)) {
    if (canLaunchMainActivity(app, current)) launchMainActivity(app.id, {}, current);
    return;
  }
  if (!current.guildId || isApplicationInTestMode(app.id)) return launchMainActivity(app.id);
  if (getSelectedChannelId() !== current.channelId || !canSupplyActivitySource(app, current.channelId, current.guildId)) return;
  launchMainActivity(app.id, {}, { ...current, guildSource: true });
}

export function launchMainActivity(applicationId: string, context: MainActivityLink = {}, destination?: Destination, cloudPlay?: CloudPlaySource) {
  const { accountId, sessionId, epoch } = useEmbeddedActivitiesStore.getState();
  if (!snowflake(applicationId) || !accountId || !sessionId || getCurrentUser()?.id !== accountId) return;
  if (destination && (!snowflake(destination.channelId) && !snowflake(destination.botId) ||
    destination.guildId != null && !snowflake(destination.guildId) || destination.botId != null && !snowflake(destination.botId))) return;
  if (destination && (assignedFrame(destination) || destination.guildSource) &&
    (!destination.guildId || destination.botId || destination.instanceId || cloudPlay !== undefined)) return;
  if (destination?.guildSource && (assignedFrame(destination) || context.frameLink || context.customId || context.referrerId)) return;
  if (destination?.voiceCallId != null && (!destination.voiceCallId || destination.appChannel || context.frameLink || context.customId || context.referrerId)) return;
  if (cloudPlay !== undefined && cloudPlayApplication(cloudPlay)?.id !== applicationId) return;
  const { launch: active, room, ready } = useMainActivityStore.getState();
  const requestId = ++nextRequest;
  const link = activityLaunchLink(context);
  if (context.frameLink) {
    const { hash, expiresAt } = context.frameLink;
    if (!destination?.appChannel || link.customId || link.referrerId || !validFrameHash(hash) || !Number.isSafeInteger(expiresAt) ||
      expiresAt <= Date.now() || expiresAt > Date.now() + 120_000) return;
    link.frameLink = { hash, expiresAt };
  }
  if (active?.applicationId === applicationId && active.epoch === epoch && active.accountId === accountId && active.sessionId === sessionId &&
    !active.link.frameLink && !link.frameLink &&
    active.link.customId === link.customId && active.link.referrerId === link.referrerId && active.destination?.channelId === destination?.channelId &&
    active.destination?.guildId === destination?.guildId && active.destination?.botId === destination?.botId &&
    active.destination?.guildSource === destination?.guildSource &&
    (active.destination?.instanceId === destination?.instanceId || room && room.instanceId === destination?.instanceId) &&
    active.destination?.appChannel === destination?.appChannel && active.destination?.voiceCallId === destination?.voiceCallId && active.cloudPlay === cloudPlay) {
    setActivityPIP(active, false);
    return;
  }
  const start = () => useMainActivityStore.setState({ ...closed,
    launch: { requestId, applicationId, accountId, sessionId, epoch, link, cloudPlay, destination: destination && { ...destination } } });
  if (!active || !ready || !room || active.epoch !== epoch) return start();
  confirmSwitch(active, room, () => { if (nextRequest === requestId && useMainActivityStore.getState().launch === active) start(); });
}

function confirmSwitch(active: MainActivityLaunch, room: MainActivityRoom, confirmed: () => void) {
  const channel = getChannel(room.channelId);
  const name = channel && privateChannelName(channel, (channel.recipient_ids ?? []).map(getUser).filter((user) => user != null));
  void import("@/views/menus/alert").then(({ openAlert }) => openAlert({
    title: t("XkIWkk"), confirmText: t("cY+Oob"), cancelText: t("ETE/oC"), onConfirm: confirmed,
    body: tx("5/Xort", { currentApplicationName: getApplication(active.applicationId)?.name ?? t("G99XFs"), currentApplicationChannelName: name || t("OGUjmt") }),
  }));
}

function projectSurface(app: MainActivityApplication) {
  return app.embedded_surfaces?.includes(1) && isProjectApplication(app);
}

export function hasProjectRoom(app: MainActivityApplication) {
  return !!projectSurface(app) && mainActivitySupported(app, getCurrentUser()?.nsfw_allowed, 1) &&
    !isBlockedOrIgnored(app.id) && !(app.bot && isBlockedOrIgnored(app.bot.id));
}

function runningMain(applicationId: string, epoch: number) {
  const { launch, ready, room } = useMainActivityStore.getState();
  return ready && !room && launch?.applicationId === applicationId && launch.epoch === epoch &&
    !assignedFrame(launch.destination) && launch.cloudPlay === undefined && !isApplicationInTestMode(applicationId);
}

export async function projectRoom(app: MainActivityApplication, preferred?: string | null, fallback = true) {
  const room = preferred && appChannelTarget(app, preferred);
  if (room) return room;
  if (!fallback && (!preferred || getChannel(preferred))) return;
  const choices = await api<{ guild_id: string; channel_id: string }[]>("GET", `/conjure/applications/${app.id}/channels`).catch(() => undefined);
  if (!Array.isArray(choices)) return;
  for (const choice of choices) {
    if (!snowflake(choice?.channel_id) || !snowflake(choice.guild_id) || !fallback && choice.channel_id !== preferred) continue;
    const target = appChannelTarget(app, choice.channel_id);
    if (target?.guildId === choice.guild_id) return target;
  }
}

export async function openActivityBookmark(applicationId: string, bookmark: ActivityBookmark, account: string, project?: MainActivityApplication) {
  const { epoch, sessionId, accountId } = useEmbeddedActivitiesStore.getState();
  const owner = useUserStore.getState().authSession;
  if (!owner || !sessionId || !snowflake(applicationId) || account !== accountId || account !== getCurrentUser()?.id) return false;
  const route = getRoute(), channelId = getSelectedChannelId();
  const requestId = ++nextRequest;
  const current = () => requestId === nextRequest && owner === useUserStore.getState().authSession && epoch === useEmbeddedActivitiesStore.getState().epoch &&
    account === getCurrentUser()?.id && sessionId === useEmbeddedActivitiesStore.getState().sessionId;
  const atSource = () => current() && route === getRoute() && channelId === getSelectedChannelId();
  const app = await loadApplication(applicationId, true).catch(() => undefined);
  if (!app || !atSource()) return false;
  const direct = projectSurface(app);
  if (project && (!direct || project.id !== app.id || project.bot?.id && app.bot?.id !== project.bot.id ||
    project.conjure_project_id != null && app.conjure_project_id !== project.conjure_project_id)) return false;
  let room: ChannelActivityTarget | undefined;
  if (direct) {
    if (!hasProjectRoom(app)) return false;
    if (!runningMain(applicationId, epoch)) {
      room = await projectRoom(app, bookmark.channelId ?? (route.name === "channel" ? channelId : null));
    }
    if (!atSource() || !room && !canLaunchMainActivity(app)) return false;
  } else {
    if (channelId && !canLaunchMainActivity(app)) room = appChannelTarget(app, channelId);
    if (!room && (!mainActivitySupported(app, getCurrentUser()?.nsfw_allowed) || usesProjectFrame(app) && !canLaunchMainActivity(app))) return false;
  }
  const card = bookmark.linkId && !bookmark.customId ? await loadActivityLink(applicationId, bookmark.linkId, "open") : undefined;
  if (!atSource()) return false;
  let destination: Destination | undefined = room;
  if (!room && !direct && !canLaunchMainActivity(app)) {
    if (channelId) destination = channelActivityTarget(app, channelId);
    if (!destination) {
      const botId = app.bot?.id;
      if (!botId || !await supportsActivityDM(app.id, botId)) return false;
      destination = { botId };
    }
  }
  if (!atSource() || getApplication(applicationId) !== app || direct && !hasProjectRoom(app) || !canLaunchMainActivity(app, destination)) return false;
  if (direct && room?.guildId) {
    if (route.name !== "channel" || route.channelId !== room.channelId || route.guildId !== room.guildId) {
      navigate(channelPath(room.guildId, room.channelId));
    }
    if (!current() || getSelectedChannelId() !== room.channelId || !canLaunchMainActivity(app, room)) return false;
  }
  launchMainActivity(applicationId, activityLaunchLink(bookmark, card?.customId), destination);
  return true;
}

export function closeMainActivity(launch: MainActivityLaunch) {
  if (useMainActivityStore.getState().launch !== launch) return;
  nextRequest++;
  useMainActivityStore.setState(closed);
}
