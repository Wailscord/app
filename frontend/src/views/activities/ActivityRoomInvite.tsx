import { useLayoutEffect, useRef } from "react";
import { ConfirmModal, type MenuEntry } from "@/components/common";
import type { EmbeddedActivityInstance } from "@/discord/embeddedActivities";
import { ChannelType, type Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { AppService } from "@/platform/native";
import type { ActivityMenuTarget } from "@/platform/types";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { getPublicActivity, useApplications } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { joinedActivityRoom, menuActivityInstance, sameMenuChannel } from "@/stores/channelActivity";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useExperimentStore } from "@/stores/experiments";
import { getGuild } from "@/stores/guild";
import { can } from "@/stores/permission";
import { getSelectedChannelId, useSelectedChannelStore } from "@/stores/selected";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { Permissions } from "@/utils/permissions";
import { ActivityInviteForm } from "@/views/menus/InviteFriends";
import { openModal } from "@/views/menus/shared";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { gameAudience } from "./activityInvite";

function reviewRoom(channel: Channel, row: EmbeddedActivityInstance) {
  const { launch, ready, room, roomHost } = useMainActivityStore.getState();
  if (!ready || !roomHost || !launch || !room?.guildId || launch.applicationId !== row.application_id || !channel.guild_id) return;
  const app = getPublicActivity(launch.applicationId);
  const guild = getGuild(room.guildId), destination = getGuild(channel.guild_id);
  const source = app && joinedActivityRoom(app, room);
  const { authSession } = useUserStore.getState();
  const selected = getSelectedChannelId();
  if (!app || !guild || !destination || !source || !authSession) return;
  const voice = channel.type === ChannelType.GUILD_VOICE;
  const post = voice ? undefined : gameAudience(channel, launch.accountId);
  if (!voice && (!post || channel.type !== ChannelType.GUILD_TEXT && channel.type !== ChannelType.GUILD_SPACE)) return;
  const target: ActivityMenuTarget = { applicationId: app.id, sourceChannelId: room.channelId, sourceInstanceId: room.instanceId,
    channelId: channel.id, instanceId: row.composite_instance_id, audience: post?.audience ?? { type: channel.type, guildId: channel.guild_id } };
  const current = () => {
    const state = useMainActivityStore.getState(), session = useEmbeddedActivitiesStore.getState();
    return state.launch === launch && state.ready && state.room === room && state.roomHost === roomHost &&
      session.accountId === launch.accountId && session.sessionId === launch.sessionId && session.epoch === launch.epoch &&
      useUserStore.getState().authSession === authSession && getSelectedChannelId() === selected &&
      !hidePersonalInformation(useStreamerMode.getState()) && !isApplicationInTestMode(app.id) && getPublicActivity(app.id) === app &&
      getGuild(guild.id)?.name === guild.name && getGuild(destination.id)?.name === destination.name &&
      sameMenuChannel(joinedActivityRoom(app, room), source) && can(Permissions.CREATE_INSTANT_INVITE, source) &&
      can(Permissions.CREATE_INSTANT_INVITE, channel) && !!menuActivityInstance(app, channel, row) && (voice || !!post?.current());
  };
  if (current()) return { name: app.name, guild, source, roomHost, target, current, destination: destination.name, post };
}

type Review = NonNullable<ReturnType<typeof reviewRoom>>;
const failed = () => showToast(t("I9hCsP"), { kind: "error" });

export function roomInvitation(channel: Channel, row: EmbeddedActivityInstance): MenuEntry | undefined {
  const review = reviewRoom(channel, row);
  if (!review) return;
  return { type: "item", id: "invite-to-join-embedded", label: t("3fRySx"), subtext: review.name, action: () => {
    if (!review.current()) { failed(); return; }
    openModal(close => <RoomApproval review={review} close={close} />);
  } };
}

function RoomApproval({ review, close }: { review: Review; close(): void }) {
  const { name, guild, source, target, post, current, roomHost } = review;
  const request = useRef<AbortController | null>(null);
  useMainActivityStore(current);
  useSelectedChannelStore(current);
  useEmbeddedActivitiesStore(current);
  useVoiceStateStore(current);
  useApplicationTestMode(current);
  useApplications(current);
  useExperimentStore(current);
  useStreamerMode(current);
  const valid = useAccess(current);
  useLayoutEffect(() => {
    if (!valid) close();
    return () => request.current?.abort();
  }, [valid, close]);
  if (!valid) return null;
  const cancel = () => { request.current?.abort(); close(); };
  if (!post) return <ActivityInviteForm name={name} guild={guild} channel={source} onClose={cancel} create={async options => {
    if (!current() || document.hidden || request.current) throw new Error(t("RiiKV0"));
    const controller = request.current = new AbortController();
    try {
      const code = await AppService.createActivityRoomLink(roomHost, target, options, controller.signal);
      if (!current() || controller.signal.aborted) throw new Error(t("RiiKV0"));
      return code;
    } finally { request.current = null; }
  }} />;
  async function share() {
    if (request.current) return;
    if (!current() || document.hidden) { failed(); return; }
    const controller = request.current = new AbortController();
    try { await AppService.shareActivityRoomLink(roomHost, target, controller.signal); }
    catch { if (!controller.signal.aborted && current()) failed(); }
  }
  return <ConfirmModal title={t("iKbEZx", { name })} confirmText={t("BcAABv")} onConfirm={share} onClose={cancel}>
    Send an invite link to <bdi>{review.destination} / {post.label}</bdi>?<br />
    Anyone with this link can join <bdi>{guild.name}</bdi> and open the activity in <bdi>#{source.name ?? source.id}</bdi>.
  </ConfirmModal>;
}
