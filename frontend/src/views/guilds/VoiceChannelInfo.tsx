import { useSyncExternalStore, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { Text, TextBadge, cx } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { ChannelType, type Channel, type VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { VideoIcon } from "@/icons";
import { getChannel, getCurrentUserId, getGuild, getMember, getRelationship, getUser, getVoiceStatesForChannel,
  isBlockedOrIgnored, isVoiceChannel, setting, useCan, useChannelStore, useGuildStore, useMemberStore, usePresenceStore,
  useRelationshipStore, useUserSettingsStore, useUserStore, useVoiceStateStore } from "@/stores";
import { subscribeCachedGames } from "@/stores/actions/statusGames";
import { useApplications } from "@/stores/applications";
import { channelBarrier, subscribeAgreements } from "@/stores/channelAccess";
import type { ChannelRoom } from "@/stores/channelRooms";
import { createMemo } from "@/stores/core";
import { useLurkingStore } from "@/stores/lurking";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { stageRole } from "@/stores/stage";
import { isChannelOrParentOptedIn, isOptInEnabled } from "@/stores/userGuildSettings";
import { currentVoiceParticipant } from "@/stores/voiceInvites";
import { displayName } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { Elapsed } from "@/views/members/activity/ActivityBadges";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { useChannelScreenShare, voiceDuration } from "./VoiceStatus";
import { visibleVoiceActivity, voiceActivities, voicePresence } from "./voiceUserActivities";

const empty: readonly VoiceState[] = [];
const ordered = createMemo<readonly VoiceState[]>();
const inactive = () => undefined;
const skip = () => inactive;

function subscribeVoiceStates(update: () => void) {
  const off = [useVoiceStateStore.subscribe(update), useUserStore.subscribe(update), useMemberStore.subscribe(update),
    useChannelStore.subscribe(update), useGuildStore.subscribe(update), useRolePreviewStore.subscribe(update), subscribeAgreements(update)];
  return () => { for (const stop of off) stop(); };
}

function participantName(state: VoiceState) {
  return displayName(getUser(state.user_id) ?? state.member?.user, getMember(state.guild_id, state.user_id) ?? state.member);
}

function visibleStates(channel: Channel) {
  const current = getChannel(channel.id);
  if (!current?.guild_id || current.guild_id !== channel.guild_id || current.type !== channel.type ||
    channelBarrier(current, current.guild_id)) return;
  const states = getVoiceStatesForChannel(channel.id);
  if (!states.length) return empty;
  return ordered(channel.id, [useVoiceStateStore.getState().v, useUserStore.getState().v, useMemberStore.getState().v], () => {
    const users = states.filter((v) => v.guild_id === channel.guild_id && (getUser(v.user_id) ?? v.member?.user)?.username);
    return users.sort((a, b) => {
      if (!!a.self_stream !== !!b.self_stream) return a.self_stream ? -1 : 1;
      const x = participantName(a).toLowerCase(), y = participantName(b).toLowerCase();
      if (x !== y) return x < y ? -1 : 1;
      return a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0;
    });
  });
}

function useVisibleStates(channel: Channel | undefined) {
  const read = channel ? () => visibleStates(channel) : inactive;
  return useSyncExternalStore(channel ? subscribeVoiceStates : skip, read, read);
}

export function useSidebarVoiceStates(channel: Channel): readonly VoiceState[] {
  return useVisibleStates(isVoiceChannel(channel) ? channel : undefined) ?? empty;
}

export function useCategoryVoiceStates(guildId: string, channels: readonly Channel[], selected?: string | null, connected?: string | null) {
  const select = useShallow(() => {
    const users: VoiceState[] = [];
    const optIn = isOptInEnabled(guildId);
    for (const channel of channels) {
      if (channel.guild_id !== guildId || !isVoiceChannel(channel) || channel.id === selected || channel.id === connected ||
          (optIn && !isChannelOrParentOptedIn(channel))) continue;
      const states = visibleStates(channel);
      if (!states) continue;
      for (const state of states) {
        if (channel.type !== ChannelType.GUILD_STAGE_VOICE || stageRole(state) === "speaker") users.push(state);
      }
    }
    return users;
  });
  const read = () => select(undefined);
  return useSyncExternalStore(subscribeVoiceStates, read, read);
}

function subscribeActivities(update: () => void) {
  const off = [usePresenceStore.subscribe(update), useRelationshipStore.subscribe(update), useUserSettingsStore.subscribe(update),
    useUserStore.subscribe(update), useLurkingStore.subscribe(update), useStreamerMode.subscribe(update),
    useApplications.subscribe(update), subscribeCachedGames(update)];
  return () => { for (const stop of off) stop(); };
}

function describe(channel: Channel, states: readonly VoiceState[], rooms: readonly ChannelRoom[], now: number) {
  const privacy = useStreamerMode.getState();
  const parts: string[] = [];
  const activities = new Set<string>();
  let expires = Infinity;
  if (!hidePersonalInformation(privacy) && channel.guild_id) {
    for (const { app } of rooms) activities.add(app.name);
    let visible = 0;
    for (const state of states) {
      const id = state.user_id;
      if (isBlockedOrIgnored(id) || getRelationship(id)?.is_spam_request) continue;
      if (++visible <= 3) parts.push(participantName(state));
      if (privacy.enabled || !currentVoiceParticipant(state) ||
        id === getCurrentUserId() && setting("status", "showCurrentGame") === false) continue;
      const presence = voicePresence(id, channel.guild_id);
      if (!presence?.length) continue;
      const entries = voiceActivities(presence, false, now);
      expires = Math.min(expires, entries.expires);
      for (const activity of entries.cards.values()) {
        if (activity.name && visibleVoiceActivity(activity)) activities.add(activity.name);
      }
    }
    if (visible > 3) parts.push(t("sfgpgr", { overflow: visible - 3 }));
  }
  if (states.length && (channel.user_limit ?? 0) > 0) {
    parts.push(t("6qgTOF", { userCount: states.length, limit: channel.user_limit }));
  }
  if (channel.voice_start_time != null) parts.push(voiceDuration(channel.voice_start_time, now));
  if (activities.size) parts.push(t("LmYuHT", { activeActivities: [...activities].join(", ") }));
  if (!parts.length) return;
  const text = parts.join(", ");
  return { text: hideInstantInvites(privacy) ? redactInvites(text) : text, expires };
}

export function useVoiceDescription(channel: Channel, rooms: readonly ChannelRoom[]): string | undefined {
  const states = useVisibleStates(channel.type === ChannelType.GUILD_VOICE ? channel : undefined);
  const active = states && (states.length > 0 || rooms.length > 0 || channel.voice_start_time != null);
  const now = active ? Date.now() : 0;
  const select = useShallow(() => states && describe(channel, states, rooms, now));
  const read = active ? () => select(undefined) : inactive;
  const subscribe = !active ? skip : states.length ? subscribeActivities : useStreamerMode.subscribe;
  const description = useSyncExternalStore(subscribe, read, read);
  useDeadline(description?.expires ?? Infinity);
  return description?.text;
}

function VoiceLimit({ count, limit, video }: { count: number; limit: number; video: boolean }) {
  return <span className="voiceLimit body-xs/medium" role="img" aria-label={t("6qgTOF", { userCount: count, limit })}>
    <span className={cx("voiceLimitCount", video && "voiceLimitVideo", count >= 100 && "voiceLimitLong")}>
      {video && <VideoIcon size="xs" />}{String(count).padStart(2, "0")}
    </span>
    <span className={cx("voiceLimitTotal", limit >= 100 && "voiceLimitLong")}>{String(limit).padStart(2, "0")}</span>
  </span>;
}

interface VoiceChannelInfoProps {
  channel: Channel;
  selected: boolean;
  collapsed: boolean;
  children: ReactNode;
}

export function VoiceChannelInfo({ channel, selected, collapsed, children }: VoiceChannelInfoProps) {
  const states = useVisibleStates(isVoiceChannel(channel) ? channel : undefined);
  const guild = useGuildStore(() => getGuild(channel.guild_id));
  const connect = useCan(Permissions.CONNECT, channel);
  const live = useChannelScreenShare(channel, !!states && collapsed && !!guild?.features.includes("COMMUNITY"));
  if (!states || !guild) return null;
  const stage = channel.type === ChannelType.GUILD_STAGE_VOICE;
  const start = stage ? null : channel.voice_start_time;
  let info: ReactNode;
  if (connect && (stage || !selected)) {
    const limit = channel.user_limit ?? 0;
    const videoLimit = (stage ? guild.max_stage_video_channel_users : guild.max_video_channel_users) ?? 0;
    const video = videoLimit > 0 && (limit <= 0 || videoLimit < limit) &&
      states.some((v) => v.self_video || stage && !v.suppress && v.self_stream);
    const total = video ? videoLimit : limit;
    if (total > 0 && total !== 10_000 && (limit > 0 || start == null)) {
      info = <VoiceLimit count={states.length} limit={total} video={video} />;
    }
  }
  if (!info && live) info = <span className="voiceLive"><TextBadge>{t("dI3q4h")}</TextBadge></span>;
  if (!info && start != null) info = <Text className="voiceElapsed" variant="body-xs/normal" color="text-feedback-positive" tabularNumbers>
    <Elapsed start={Number(start) * 1000} />
  </Text>;
  info ??= children;
  return info ? <div className="vc_channelInfo">{info}</div> : null;
}
