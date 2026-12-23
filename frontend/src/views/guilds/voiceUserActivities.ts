import { canonicalGameId, gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import { streamGame } from "@/discord/streamRequest";
import type { Activity, Channel, User, VoiceState } from "@/discord/types";
import { getCachedGame } from "@/stores/actions/statusGames";
import { getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getPublicActivity, isApplicationRestricted } from "@/stores/applications";
import { visibleInstance } from "@/stores/channelActivity";
import type { ChannelRoom } from "@/stores/channelRooms";
import { useLurkingStore } from "@/stores/lurking";
import { getMember } from "@/stores/member";
import { getActivities, getStatus, usePresenceStore } from "@/stores/presence";
import { getRelationship, isBlockedOrIgnored } from "@/stores/relationship";
import { getRolePreview } from "@/stores/rolePreview";
import { getCurrentUser, getCurrentUserId, getUser } from "@/stores/user";
import { currentVoiceParticipant, voiceInviteChannel } from "@/stores/voiceInvites";
import { getVoiceState } from "@/stores/voiceState";
import { snowflake } from "@/utils/snowflake";
import { canJoinCall } from "@/views/audio/calls";
import { ActivityType } from "@/views/members/activity";
import { useStreamerMode } from "@/views/settings/streamerMode";

export interface VoiceParticipant {
  channel: Channel;
  state: VoiceState;
  user: User;
  rooms: readonly ChannelRoom[];
}

export function currentVoiceUser({ channel, state, user }: VoiceParticipant) {
  const guildId = channel.guild_id;
  if (!guildId || state.guild_id !== guildId || state.channel_id !== channel.id || state.user_id !== user.id ||
    !state.session_id || getRolePreview(guildId) || useStreamerMode.getState().enabled || isBlockedOrIgnored(user.id) || getRelationship(user.id)?.is_spam_request ||
    getUser(user.id)?.username !== user.username || !getMember(guildId, user.id) ||
    user.id === getCurrentUserId() && state.session_id !== getVoiceSessionId()) return false;
  const live = getVoiceState(guildId, user.id);
  if (!live || live.channel_id !== channel.id || live.session_id !== state.session_id || !currentVoiceParticipant(live)) return false;
  const room = voiceInviteChannel({ guildId, channelId: channel.id, channelType: channel.type });
  return !!room && canJoinCall(room);
}

export function participantRoom({ channel, user }: VoiceParticipant, { app, instance }: ChannelRoom) {
  return instance.application_id === app.id && visibleInstance(channel, instance) &&
    instance.participants.some(p => p.user_id === user.id) && !isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed);
}

export function visibleVoiceGame(app: ApplicationRecord) {
  const allowed = getCurrentUser()?.nsfw_allowed === true;
  if (app.embedded_surfaces?.length || isApplicationRestricted(app, allowed)) return false;
  const id = canonicalGameId(app);
  const game = id && getCachedGame(id);
  return !game || !gameIsRestricted(game, allowed);
}

let activePreview: (() => void) | undefined;

export function voiceHover(show: (row?: VoiceParticipant) => void) {
  let timer: number | undefined;
  let profile = false;
  function close() {
    window.clearTimeout(timer);
    if (activePreview !== close) return;
    activePreview = undefined;
    show();
  }
  return {
    close,
    enter(row: VoiceParticipant) {
      window.clearTimeout(timer);
      if (profile || activePreview === close || !currentVoiceUser(row)) return;
      const { generation } = useLurkingStore.getState();
      timer = window.setTimeout(() => {
        if (profile || document.hidden || generation !== useLurkingStore.getState().generation || !currentVoiceUser(row)) return;
        activePreview?.();
        activePreview = close;
        show(row);
      }, 100 + 50);
    },
    leave() {
      window.clearTimeout(timer);
      if (activePreview === close) timer = window.setTimeout(close, 175);
    },
    setProfile(open: boolean) {
      profile = open;
      if (open) close();
    },
  };
}

export function voicePresence(userId: string, guildId?: string) {
  if (guildId && userId !== getCurrentUserId()) {
    const scoped = usePresenceStore.getState().presences.get(userId)?.get(guildId);
    if (scoped && (scoped.status === "online" || scoped.status === "idle" || scoped.status === "dnd")) return scoped.activities;
    return;
  }
  const status = getStatus(userId);
  if (status === "online" || status === "idle" || status === "dnd") return getActivities(userId);
}

export function firstDesktopGame(activities: readonly Activity[], now: number) {
  const first = activities.find(a => streamGame(a) && (a.platform == null || a.platform === "desktop") &&
    (a.timestamps?.end == null || a.timestamps.end > now));
  return typeof first?.session_id === "string" && first.session_id ? first : undefined;
}

export function voiceActivities(activities: readonly Activity[], streaming: boolean, now: number) {
  const cards = new Map<string, Activity>();
  let game: Activity | undefined;
  let expires = Infinity;
  for (const activity of activities) {
    const { type, name, application_id: id, flags, timestamps } = activity;
    if ((type !== ActivityType.PLAYING && type !== ActivityType.LISTENING && type !== ActivityType.WATCHING) ||
      ((flags ?? 0) & 256) || id != null && !snowflake(id) || !id && !name?.trim()) continue;
    if (timestamps?.end != null) {
      if (timestamps.end <= now) continue;
      expires = Math.min(expires, timestamps.end);
    }
    if (streaming && !game && type === ActivityType.PLAYING) game = activity;
    const key = id ?? name;
    if (!cards.has(key)) cards.set(key, activity);
  }
  if (game) {
    for (const [key, a] of cards) {
      if (game.application_id && game.application_id === a.application_id || game.name && game.name === a.name) cards.delete(key);
    }
  }
  return { cards, game, expires };
}

export function visibleVoiceActivity(activity: Activity) {
  const id = activity.application_id;
  if (id == null) return true;
  const app = getPublicActivity(id);
  return !!app && visibleVoiceGame(app);
}
