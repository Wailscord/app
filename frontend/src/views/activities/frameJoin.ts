import { mainActivityEligible, mainActivitySupported, type MainActivityApplication } from "@/discord/mainActivity";
import { ChannelType, type Activity } from "@/discord/types";
import { t } from "@/i18n";
import { AppService } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { launchMainActivity, projectRoom } from "@/stores/actions/mainActivity";
import { api, DiscordAPIError, responseInSession } from "@/stores/actions/messages";
import { getPublicActivity, isProjectApplication } from "@/stores/applications";
import { getChannel } from "@/stores/channel";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { getDiscoverableVoiceState } from "@/stores/voiceState";
import { snowflake } from "@/utils/snowflake";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { activityFailed } from "./joinProblem";
import { launchErrorText } from "./launchError";

const UNKNOWN_SESSION = 10020;

export function frameSurfaces(app: MainActivityApplication) {
  const allowed = getCurrentUser()?.nsfw_allowed, project = isProjectApplication(app);
  return {
    main: mainActivityEligible(app, allowed),
    room: project && mainActivitySupported(app, allowed, 1),
    voice: project && mainActivitySupported(app, allowed, 2),
  };
}

export function hostVoiceRoom(app: MainActivityApplication, userId: string) {
  const channel = getChannel(getDiscoverableVoiceState(userId)?.channel_id);
  return channel?.type === ChannelType.GUILD_VOICE && channel.application_id === app.id ? channel : undefined;
}

async function hostChannel(activity: Activity, app: string, userId: string) {
  const { session_id: session } = activity;
  if (typeof session !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(session)) return;
  const metadata = await api<{ channel_id?: unknown } | null>("GET", `/users/${userId}/sessions/${session}/activities/${app}/metadata`).catch(() => undefined);
  return snowflake(metadata?.channel_id) ? metadata.channel_id : undefined;
}

export interface FrameJoin {
  app: MainActivityApplication;
  userId: string;
  activity: Activity;
  party: boolean;
  invite?: { channelId: string; messageId: string };
  current(): boolean;
}

async function prepareParty({ app, userId, activity, invite }: FrameJoin, account: string, session: string) {
  if (typeof activity.session_id !== "string") return false;
  const { call } = useLiveVoice.getState();
  const channelId = invite?.channelId ?? (call?.phase === "connected" ? call.channelId : undefined);
  const target = { userId, applicationId: app.id, activitySessionId: activity.session_id, partyId: activity.party?.id ?? "" };
  try {
    await responseInSession(AppService.prepareActivityJoin(account, session, { target, channelId, messageId: invite?.messageId }));
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return false;
    activityFailed(error instanceof DiscordAPIError && error.code === UNKNOWN_SESSION ? t("7XR9+7") : launchErrorText(error));
    return false;
  }
}

export async function joinFrame(join: FrameJoin) {
  const { app, userId, activity } = join;
  const { accountId, sessionId, epoch } = useEmbeddedActivitiesStore.getState();
  const owner = useUserStore.getState().authSession;
  const current = () => join.current() && !!owner && owner === useUserStore.getState().authSession && !isBlockedOrIgnored(userId) &&
    epoch === useEmbeddedActivitiesStore.getState().epoch && getPublicActivity(app.id) === app;
  if (!accountId || !sessionId || !current()) return;
  const surfaces = frameSurfaces(app), onlyRooms = !surfaces.main && surfaces.room;
  const preferred = await hostChannel(activity, app.id, userId);
  let room = preferred ? await projectRoom(app, preferred, onlyRooms) : undefined;
  const voice = room ? undefined : hostVoiceRoom(app, userId);
  if (!room && !voice && !surfaces.main) {
    if (!onlyRooms) return activityFailed(t("7XR9+7"));
    if (!preferred) room = await projectRoom(app);
  }
  if (!current()) return;
  if (voice) {
    const request = voiceJoinRequest(voice.id);
    if (!request) return activityFailed(t("7XR9+7"));
    if (join.party && !await prepareParty(join, accountId, sessionId)) return;
    if (current()) joinVoiceShortcut(() => current() ? request() : undefined);
    return;
  }
  if (join.party && !await prepareParty(join, accountId, sessionId) || !current()) return;
  if (!room) return launchMainActivity(app.id);
  navigate(channelPath(room.guildId ?? null, room.channelId));
  launchMainActivity(app.id, {}, room);
}
