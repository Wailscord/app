import { useEffect, useState, type ReactElement } from "react";
import { OverflowCount, Button, Tooltip } from "@/components/common";
import { isDiscordActivityMedia } from "@/discord/embeddedActivities";
import { activityIsLive, type MemberActivityEntry } from "@/discord/memberActivity";
import { ChannelType, type Channel, type User, type VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallRightIcon, ScreenIcon, TextIcon, VoiceNormalIcon, WarningIcon } from "@/icons";
import { watchAfterVoiceJoin } from "@/markdown/voiceInvite";
import { channelPath, getRoute, navigate } from "@/router";
import { DiscordAPIError, requestInSession } from "@/stores/actions/messages";
import { getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel, isThread, isVoiceChannel } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { on } from "@/stores/dispatcher";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { getGuild, useGuild } from "@/stores/guild";
import { getMember } from "@/stores/member";
import { activitySource, mutedActivityPeer } from "@/stores/memberActivity";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, getUser, useUserStore } from "@/stores/user";
import { useUserGuildSettingsStore } from "@/stores/userGuildSettings";
import { currentVoiceParticipant, liveInviteStream, useVoiceInviteState, voiceInviteChannel, type VoiceInviteTarget } from "@/stores/voiceInvites";
import { getDiscoverableVoiceState, getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { displayAvatarURL, displayName, guildIconURL } from "@/utils";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { canJoinCall } from "@/views/audio/calls";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { useWatchLabels } from "@/views/audio/watchLabels";
import { watchStream } from "@/views/audio/watchStream";
import { guildAcronym } from "@/views/guilds/ordering";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useUIState } from "@/views/uiState";

export function activityVoice(entry: MemberActivityEntry) {
  if (!activityIsLive(entry) || isBlockedOrIgnored(entry.author_id)) return;
  const state = getDiscoverableVoiceState(entry.author_id);
  if (!state?.channel_id || !state.guild_id || !currentVoiceParticipant(state) || (entry.channel_id != null && state.channel_id !== entry.channel_id)) return;
  const channel = getChannel(state.channel_id);
  if (channel?.guild_id !== state.guild_id || !isVoiceChannel(channel) || !canJoinCall(channel) || !getMember(state.guild_id, entry.author_id)) return;
  return state;
}

export function activityWarning(channelId: string) {
  return getVoiceStatesForChannel(channelId).some((state) => currentVoiceParticipant(state) &&
    (isBlockedOrIgnored(state.user_id) || mutedActivityPeer(state.user_id)));
}

function embeddedRoom(entry: MemberActivityEntry, voiceChannel?: string) {
  if (!activityIsLive(entry) || !("application_id" in entry.extra)) return;
  for (const app of useEmbeddedActivitiesStore.getState().instances.values()) {
    if (app.application_id !== entry.extra.application_id || !app.participants.some((p) => p.user_id === entry.author_id)) continue;
    const { guild_id, channel_id } = app.location;
    if (!guild_id || !channel_id || entry.channel_id && channel_id !== entry.channel_id) continue;
    const channel = getChannel(channel_id);
    if (channel?.guild_id !== guild_id || !getGuild(guild_id) || channelBarrier(channel, guild_id)) continue;
    if (channel_id === voiceChannel || channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT ||
      channel.type === ChannelType.GUILD_APP || isThread(channel)) return app;
  }
}

function warn(button: ReactElement, warning: boolean, text?: string) {
  if (warning) return <Tooltip key="warning" labelChild={false} text={<><WarningIcon size="custom" width={13} height={13} className="maWarning" />{t("d6DpXI")}</>}>
    <span className="maGuard" aria-label={t("d6DpXI")}>{button}</span></Tooltip>;
  return text ? <Tooltip text={text}>{button}</Tooltip> : button;
}

function ActivityRoom({ channel, users, voice, warning, preview }: {
  channel: Channel; users: User[]; voice: boolean; warning: boolean; preview(): void;
}) {
  const guild = useGuild(channel.guild_id);
  if (!guild) return null;
  const Icon = voice ? VoiceNormalIcon : TextIcon;
  const label = t(voice ? "WIVYqJ" : "W/A4Qp");
  return <div className="maRoom">
    {warn(<button type="button" className="maBreadcrumb" aria-label={label} onClick={preview}>
      <span className="maGuild" title={guild.name}>{guild.icon ? <img src={guildIconURL(guild, 32)} width={20} height={20} alt="" /> : guildAcronym(guild.name)}</span>
      <ChevronSmallRightIcon size="xxs" /><Icon size="xs" /><span className="maRoomName body-sm/medium">{channel.name}</span>
    </button>, warning, label)}
    <div className="maParticipants" aria-label={t("jNqDh/")} role="group">
      {users.slice(0, 3).map((user) => {
        const member = getMember(guild.id, user.id), name = displayName(user, member);
        return <Tooltip key={user.id} text={name}><img width={16} height={16} src={displayAvatarURL(user, member, guild.id, false, 16)} alt={name} /></Tooltip>;
      })}
      {users.length > 3 && <span className="footnote/semibold"><OverflowCount count={users.length - 3} /></span>}
    </div>
  </div>;
}

interface Preview { src?: string; expires: number; failures: number }
const previews = new Map<string, Preview>();
on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => previews.clear());

export function useStreamPreview(target: VoiceInviteTarget | undefined, stream: VoiceState | undefined) {
  const key = target && stream && `guild:${target.guildId}:${target.channelId}:${stream.user_id}`;
  const session = stream?.session_id;
  const [revision, tick] = useState(0);
  const id = key && session && `${key}:${session}`;
  const cached = id ? previews.get(id) : undefined;
  const { guildId, channelId, channelType, streamUserId } = target ?? {};
  useEffect(() => {
    if (!id || !key || !session || !guildId || !channelId || channelType == null || !streamUserId) return;
    const expected = { guildId, channelId, channelType, streamUserId };
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const current = () => !request.signal.aborted && liveInviteStream(expected)?.session_id === session &&
      !hidePersonalInformation(useStreamerMode.getState());
    async function read() {
      if (!current() || !id || !key) return;
      const previous = previews.get(id);
      if (previous && previous.expires > Date.now()) {
        timer = setTimeout(() => tick((n) => n + 1), previous.expires - Date.now());
        return;
      }
      if (previous && previous.failures >= 5) return;
      let src: string | undefined, retry = 0;
      try {
        const result = await requestInSession<{ url: string }>("GET", `/streams/${key}/preview`, undefined, { version: [String(Date.now())] }, undefined, request.signal);
        if (result.status === 200 && typeof result.body?.url === "string" && isDiscordActivityMedia(result.body.url)) src = result.body.url;
      } catch (error) {
        if (error instanceof DiscordAPIError && error.status === 429 && typeof error.body?.retry_after === "number") retry = error.body.retry_after * 1000;
      }
      if (!current()) return;
      const failures = src ? 0 : (previous?.failures ?? 0) + 1;
      const lifetime = src ? 120_000 : Math.min(2_147_483_647, retry || failures * 10_000);
      if (!previous && previews.size >= 32) {
        const oldest = previews.keys().next().value;
        if (oldest) previews.delete(oldest);
      }
      previews.set(id, { src, expires: Date.now() + lifetime, failures });
      tick((n) => n + 1);
    }
    queueMicrotask(() => { void read(); });
    return () => { request.abort(); clearTimeout(timer); };
  }, [id, key, session, guildId, channelId, channelType, streamUserId, revision]);
  return cached && cached.expires > Date.now() ? cached.src : undefined;
}

export function useActivityRoom(entry: MemberActivityEntry, source: Channel, current: () => boolean, close: () => void) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const lookup = () => !hidden ? activityVoice(entry) : undefined;
  useVoiceStateStore(lookup);
  useRelationshipStore(lookup);
  const state = useAccess(lookup);
  const target = state?.guild_id && state.channel_id ? {
    channelId: state.channel_id, channelType: getChannel(state.channel_id)?.type ?? -1,
    guildId: state.guild_id, streamUserId: entry.author_id,
  } : undefined;
  const { channel, participants, stream, watching, connected, canJoin } = useVoiceInviteState(target);
  const preview = useStreamPreview(target, stream);
  const warned = () => !!channel && activityWarning(channel.id);
  useUserGuildSettingsStore(warned);
  const warning = useRelationshipStore(warned);
  const findApp = () => !hidden ? embeddedRoom(entry, channel?.id) : undefined;
  useEmbeddedActivitiesStore(findApp);
  const app = useAccess(findApp);
  const text = channel ? undefined : getChannel(app?.location.channel_id);
  const session = getVoiceSessionId(), auth = useUserStore.getState().authSession;
  const request = channel && canJoin && !connected && voiceJoinRequest(channel.id);
  function go() {
    if (!current() || hidePersonalInformation(useStreamerMode.getState())) return;
    if (text && app && embeddedRoom(entry) === app) {
      close();
      navigate(channelPath(text.guild_id ?? null, text.id));
    } else if (target && channel && activityVoice(entry) === state && voiceInviteChannel(target)) {
      const ui = useUIState.getState();
      if (!ui.voiceChats[channel.id]) ui.toggleVoiceChat(channel.id);
      close();
      navigate(channelPath(target.guildId, target.channelId));
    }
  }
  function join(watch: boolean, add = false) {
    if (!target || !current() || !session || !channel || !state || (!connected && (!request || !request()))) return;
    const valid = () => !!auth && auth === useUserStore.getState().authSession && getVoiceSessionId() === session &&
      !!source.guild_id && !!activitySource(source.guild_id, source.id) && !!voiceInviteChannel(target) &&
      !hidePersonalInformation(useStreamerMode.getState()) && activityVoice(entry)?.session_id === state.session_id && getDiscoverableVoiceState(entry.author_id)?.channel_id === channel.id &&
      (!entry.expires_at || Date.parse(entry.expires_at) > Date.now()) && !mutedActivityPeer(entry.author_id);
    if (!valid() || watch && (!stream || liveInviteStream(target)?.session_id !== state.session_id)) return;
    close();
    navigate(channelPath(target.guildId, target.channelId));
    const route = getRoute();
    const here = () => route === getRoute() && valid();
    if (connected) {
      if (watch && stream && !watching && here()) watchStream(channel.id, stream, add);
    } else if (request) {
      if (watch && stream) void watchAfterVoiceJoin(target, stream, session, here, new AbortController().signal,
        (check) => joinVoiceShortcut(() => check() ? request() : undefined));
      else joinVoiceShortcut(() => here() ? request() : undefined);
    }
  }
  const watch = !!stream && !!preview;
  const header = channel ? <ActivityRoom channel={channel} users={participants} voice warning={warning} preview={go} /> :
    text && app && <ActivityRoom channel={text} users={app.participants.flatMap(({ user_id }) => isBlockedOrIgnored(user_id) ? [] : getUser(user_id) ?? [])}
      voice={false} warning={false} preview={go} />;
  const action = channel && !connected && warn(<Button key="voice" variant="success" fullWidth icon={watch ? ScreenIcon : VoiceNormalIcon}
    disabled={!request} onClick={() => join(watch)}>{t(watch ? "I6JG46" : "VJlc0S")}</Button>, warning);
  const labels = useWatchLabels({ channel, own: stream?.user_id === getCurrentUserId(), watching, connected, canJoin: !!request });
  const streamAction = stream ? { ...labels, onClick: (add: boolean) => join(true, add) } : undefined;
  return { header, action, app, streamAction, streaming: !!stream, streamPreview: preview };
}
