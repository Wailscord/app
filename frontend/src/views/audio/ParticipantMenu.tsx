import { useEffect, type KeyboardEvent, type MouseEvent } from "react";
import { ContextMenu, openContextMenu, Tooltip, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel, type VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { SoundboardSlashIcon, VoiceXIcon, WindowLaunchIcon } from "@/icons";
import { getCurrentUserId, getVoiceState, isPrivateChannel, useChannel, useCurrentUser, useUser, useVoiceStateStore } from "@/stores";
import { useChannelBarrier } from "@/stores/channelAccess";
import { setParticipantVolume, toggleParticipantMute, toggleSoundboardMute, useParticipantAudio } from "@/stores/participantAudio";
import { useCan } from "@/stores/permission";
import { changeStageVoice, useStageAge } from "@/stores/actions/stage";
import { idleStage, stageRole, stageSession, useStage, useStageStore } from "@/stores/stage";
import { STAGE_MODERATOR } from "@/utils/permissions";
import { volumePercent } from "@/utils/volume";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { UserContextMenu } from "@/views/profile/UserContextMenu";
import { stageFailure } from "@/views/stage/stageFailure";
import { useAskToStreamItem } from "./AskToStream";
import { useCallURL } from "./calls";
import { MenuVolume } from "./Devices";
import { returnToAudience, toggleVoiceMute, useLiveVoice } from "./liveVoice";
import { toggleDeafen, useAudio } from "./media";
import { useVideoItems } from "./VideoMenu";
import { useVerificationItem } from "./VoiceVerification";
import { detached } from "./detached/target";
import { detachCall, participant, tileTarget, useDetached, useWindowAccess } from "./detached/windows";
import "./audio.css";

interface Target {
  accountId: string;
  userId: string;
}

function ParticipantVolume({ accountId, userId, focused }: Target & { focused: boolean }) {
  const volume = useParticipantAudio((s) => s.users.get(userId)?.volume ?? 100);
  const percent = Math.round(volumePercent(volume));
  return <MenuVolume focused={focused} label={t("m7TNdF")} value={percent} max={200}
    onChange={(value) => setParticipantVolume(accountId, userId, value)} />;
}

function useMediaItems({ accountId, userId }: Target): MenuEntry[] {
  const self = accountId === userId;
  const call = useLiveVoice((s) => self ? s.call : null);
  const deafened = useAudio((s) => self && s.deafened);
  const muted = useAudio((s) => self && (call?.stageMuted ?? s.muted));
  const local = useParticipantAudio((s) => s.users.get(userId));
  if (self) return [
    { type: "checkbox", id: "mute", label: t("sWmtI6"), checked: deafened || muted, disabled: !!call?.stageId && !call.canSpeak, action: toggleVoiceMute },
    { type: "checkbox", id: "deafen", label: t("wjcRFX"), checked: deafened, action: toggleDeafen },
  ];
  return [
    { type: "control", id: "user-volume", control: ({ focused }) => <ParticipantVolume accountId={accountId} userId={userId} focused={focused} /> },
    { type: "checkbox", id: "mute", label: t("sWmtI6"), checked: !!local?.muted, action: () => toggleParticipantMute(accountId, userId) },
    { type: "checkbox", id: "soundboard-sound-mute", label: t("LxhEuG"), checked: !!local?.soundboardMuted, action: () => toggleSoundboardMute(accountId, userId) },
  ];
}

interface ParticipantMenuProps extends Target {
  channel: Channel;
  sessionId: string;
  stageId?: string;
  focus?: TileFocus;
  close: () => void;
}

interface TileFocus {
  focused: boolean;
  toggle(): void;
}

function useStageItem(channel: Channel, state: VoiceState | undefined, self: boolean): MenuEntry | undefined {
  const moderator = useCan(STAGE_MODERATOR, channel);
  const { restricted } = useStageAge();
  const stage = useStage(channel.id) ?? idleStage(channel);
  if (channel.type !== ChannelType.GUILD_STAGE_VOICE || !stage || !state) return;
  const role = stageRole(state);
  const run = (change: () => Promise<void>) => () => void change().catch(stageFailure);
  if (role === "speaker") {
    if (self) return { type: "item", id: "audience", label: t("6C6PJx"), action: run(() => returnToAudience(stage, state)) };
    return moderator ? { type: "item", id: "audience", label: t("VK3vQy"), action: run(() => changeStageVoice(stage, state, "move")) } : undefined;
  }
  if (self) {
    if (restricted || role !== "invited" && (!moderator || role !== "audience")) return;
    return { type: "item", id: "invite-speaker", label: t("W6c/Vf"), action: run(() => changeStageVoice(stage, state, role === "invited" ? "accept" : "switch")) };
  }
  return moderator && role !== "invited" ? { type: "item", id: "invite-speaker", label: t("VUCWcO"), action: run(() => changeStageVoice(stage, state, "invite")) } : undefined;
}

function ParticipantMenu({ accountId, userId, channel, sessionId, stageId, focus, close }: ParticipantMenuProps) {
  const me = useCurrentUser();
  const current = useChannel(channel.id);
  const url = useCallURL(channel.guild_id ? undefined : channel);
  const barrier = useChannelBarrier(current, channel.guild_id ?? null);
  const stage = useStageStore(() => stageSession(channel.id));
  const state = useVoiceStateStore(() => getVoiceState(channel.guild_id, userId));
  const user = useUser(userId) ?? state?.member?.user ?? current?.recipients?.find((u) => u.id === userId);
  const mediaItems = useMediaItems({ accountId, userId });
  const windows = useDetached();
  const access = useWindowAccess(channel.id);
  if (state && access && !detached(windows, channel.id, state)) {
    const target = tileTarget(channel.id, state);
    if (participant(channel, target)) mediaItems.push({ type: "item", id: "call-tile-popout", icon: WindowLaunchIcon,
      label: t(state.self_video ? "8Xyas9" : "ifpl2s"), action: () => detachCall(target) });
  }
  if (focus && state?.self_video) mediaItems.push({ type: "item", id: "focus-video", label: t(focus.focused ? "KJPKUT" : "77cRN4"), action: focus.toggle });
  const request = useAskToStreamItem(channel, userId);
  if (request) mediaItems.unshift(request);
  const move = useStageItem(channel, state, userId === accountId);
  if (move) mediaItems.push(move);
  const verification = useVerificationItem(channel, userId);
  if (verification) mediaItems.push(verification);
  const videoItems = useVideoItems(accountId, userId, channel.id, close);
  if (channel.type !== ChannelType.GUILD_STAGE_VOICE) mediaItems.push(...videoItems);
  else if (state && stageRole(state) === "speaker") {
    for (const item of videoItems) if (item.id !== "no-video-hide") mediaItems.push(item);
  }
  const stale = me?.id !== accountId || !!barrier || (!channel.guild_id && !url) ||
    current?.type !== channel.type || current.guild_id !== channel.guild_id ||
    state?.channel_id !== channel.id || state.session_id !== sessionId ||
    (channel.type === ChannelType.GUILD_STAGE_VOICE && stage !== stageId) ||
    (isPrivateChannel(current) && userId !== accountId && !dmRecipientIds(current).has(userId));
  useEffect(() => { if (stale) close(); }, [stale, close]);
  if (stale) return null;
  if (!user) return <ContextMenu className="up-userContextMenu" items={mediaItems} aria-label={t("liqwPJ")} onClose={close} />;
  return <UserContextMenu user={user} guildId={channel.guild_id} channelId={channel.id} mediaItems={mediaItems} onClose={close} />;
}

export function participantMenuProps(channel: Channel, state: VoiceState, focus?: TileFocus) {
  return {
    "data-voice-user": state.user_id,
    "aria-haspopup": "menu" as const,
    tabIndex: 0,
    onContextMenu(event: MouseEvent<HTMLElement>) {
      const accountId = getCurrentUserId();
      if (!accountId) return;
      const stageId = stageSession(channel.id);
      openContextMenu(event, (close) => <ParticipantMenu accountId={accountId} userId={state.user_id} channel={channel}
        sessionId={state.session_id} stageId={stageId} focus={focus} close={close} />);
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (event.target !== event.currentTarget || (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey))) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) openParticipantMenuAt(event.currentTarget);
    },
  };
}

export function openParticipantMenuAt(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  element.dispatchEvent(new globalThis.MouseEvent("contextmenu", {
    bubbles: true, cancelable: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
  }));
}

export function LocalMuteIcon({ userId, name }: { userId: string; name: string }) {
  const audio = useParticipantAudio((s) => s.users.get(userId));
  if (!audio?.muted && !audio?.soundboardMuted) return null;
  return <>
    {audio.muted && <Tooltip text={t("raALhx", { username: name })}>
      <span role="img" className="participantLocalMute"><VoiceXIcon size="xs" /></span>
    </Tooltip>}
    {audio.soundboardMuted && <Tooltip text={t("9bJYWN")}>
      <span role="img" className="participantLocalMute"><SoundboardSlashIcon size="xs" /></span>
    </Tooltip>}
  </>;
}
