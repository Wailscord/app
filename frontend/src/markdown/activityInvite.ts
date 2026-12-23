import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { channelPath, getPath, getRoute, navigate } from "@/router";
import { onboardingRequired } from "@/stores/guildOnboarding";
import { inviteActivity, type Invite, type InviteActivity } from "@/stores/actions/guilds";
import { openDiscoveryScreening } from "@/stores/actions/lurking";
import { launchChannelPlay, useMainActivityStore } from "@/stores/actions/mainActivity";
import { useScreeningStore } from "@/stores/actions/memberScreening";
import { getApplication, loadApplication } from "@/stores/applications";
import { getChannel } from "@/stores/channel";
import { channelBarrier } from "@/stores/channelAccess";
import { channelActivityTarget, usesProjectFrame } from "@/stores/channelActivity";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { getGuild, isJoinedGuild, useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getMember, useMemberStore } from "@/stores/member";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { getVoiceState } from "@/stores/voiceState";
import { showActivityProblem } from "@/views/activities/joinProblem";
import { waitForDestination } from "./inviteDestination";

export async function openAcceptedActivity(invite: Invite, target: InviteActivity, account: string, signal: AbortSignal) {
  const { applicationId, guildId, channelId, channelType } = target;
  const origin = getRoute();
  const { authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  const { epoch } = useEmbeddedActivitiesStore.getState();
  function current(path?: string) {
    const gateway = useLurkingStore.getState();
    const activities = useEmbeddedActivitiesStore.getState();
    return !signal.aborted && (path ? getPath() === path : getRoute() === origin) &&
      account === getCurrentUserId() && authSession && authSession === useUserStore.getState().authSession &&
      generation === gateway.generation && sessionId && sessionId === gateway.sessionId && account === activities.accountId &&
      sessionId === activities.sessionId && epoch === activities.epoch;
  }
  function screening() {
    return getMember(guildId, account)?.pending || invite.show_verification_form ||
      (!isJoinedGuild(guildId) && useScreeningStore.getState().requests.has(guildId));
  }
  function available() {
    return isJoinedGuild(guildId) && getChannel(channelId) && (getMember(guildId, account) || getGuild(guildId)?.owner_id === account);
  }
  function canOpen() {
    if (!current()) return false;
    if (!inviteActivity(invite, invite.code, target)) throw new Error(t("kux01N"));
    if (!invite.show_verification_form && onboardingRequired(guildId)) {
      navigate(channelPath(guildId, channelId));
      return false;
    }
    if (screening()) {
      openDiscoveryScreening(guildId, invite.code);
      return false;
    }
    const channel = getChannel(channelId);
    if (!available() || channel?.guild_id !== guildId || channel.type !== channelType || channelBarrier(channel, guildId)) throw new Error(t("Yrz9rv"));
    return true;
  }

  const ready = () => !current() || !!screening() || onboardingRequired(guildId) || !!available();
  if (!ready()) await waitForDestination(ready, signal, useGuildStore, useMemberStore, useScreeningStore);
  if (!canOpen()) return;
  const app = await loadApplication(applicationId);
  if (!canOpen() || app.id !== applicationId || getApplication(applicationId) !== app) return;
  const path = channelPath(guildId, channelId);
  navigate(path);
  if (!current(path) || screening() || !isJoinedGuild(guildId) || getChannel(channelId)?.type !== channelType ||
    getApplication(applicationId) !== app || useMainActivityStore.getState().launch) return;
  const running = [];
  for (const instance of useEmbeddedActivitiesStore.getState().instances.values()) {
    if (instance.application_id === applicationId && instance.location.channel_id === channelId) running.push(instance);
  }
  if (running.some(({ participants }) => participants.some((participant) => participant.user_id === account))) return;
  const destination = channelActivityTarget(app, channelId);
  if (!destination) {
    if (!usesProjectFrame(app) && (channelType !== ChannelType.GUILD_VOICE || getVoiceState(guildId, account)?.channel_id === channelId)) {
      showActivityProblem(app, channelId, running.some(({ participants }) => participants.length > 0));
    }
    return;
  }
  if (destination.guildId !== guildId || destination.channelId !== channelId) return;
  launchChannelPlay(app, destination);
}
