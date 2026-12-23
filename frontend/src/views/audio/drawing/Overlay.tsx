import { useLayoutEffect, useMemo, useState, useSyncExternalStore, type RefObject } from "react";
import { t } from "@/i18n";
import { getCurrentUserId, useChannel, useCurrentUser, useMember, useUser } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { playSound } from "@/stores/notifications";
import { displayName, userAvatarURL } from "@/utils";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { canJoinCall, voiceEntryAllowed } from "../calls";
import { useLiveVoice } from "../liveVoice";
import { useAudio } from "../media";
import { useScreenShare } from "../shareScreen";
import { useWatching } from "../watchStream";
import { DrawingCanvas } from "./Canvas";
import type { DrawingPipe } from "./channel";
import { useDrawingTools } from "./preferences";
import { Toolbar } from "./Toolbar";

type Surface = RefObject<HTMLVideoElement | HTMLCanvasElement | null>;
interface Target { surface: Surface; focused?: boolean; zoomed?: boolean }
interface Props extends Target { pipe: DrawingPipe; channelId: string; owner: string; viewer?: boolean; host?: boolean }

export function WatchDrawing({ watch, ...target }: Target & { watch: number }) {
  const playback = useWatching(s => s.streams.find(w => w.watch === watch));
  if (!playback?.drawing || playback.phase !== "connected" || playback.paused || playback.reconnecting) return null;
  return <Gate {...target} pipe={playback.drawing} owner={playback.ownerId} channelId={playback.channelId}
    viewer={playback.viewers?.has(playback.account)} />;
}

export function ShareDrawing({ share, ...target }: Target & { share: number }) {
  const screen = useScreenShare(s => s.share === share ? s : undefined);
  const owner = getCurrentUserId();
  const enabled = useAudio(s => s.streamDrawingEnabled);
  if (!enabled || !screen?.drawing || !owner || !screen.channelId || screen.hidden || screen.paused || screen.phase !== "connected") return null;
  return <Gate {...target} pipe={screen.drawing} owner={owner} channelId={screen.channelId} host />;
}

function Gate(props: Props) {
  const channel = useChannel(props.channelId);
  const active = useLiveVoice(s => s.call?.channelId === props.channelId && s.call.drawingAvailable);
  const hidden = useStreamerMode(hidePersonalInformation);
  const permitted = useAccess(() => channel?.guild_id && voiceEntryAllowed(channel.guild_id) && canJoinCall(channel));
  return !hidden && active && permitted ? <Lease {...props} /> : null;
}

let lastPing = -Infinity;
function ping() {
  const now = performance.now();
  if (now - lastPing < 150 || useAudio.getState().deafened || !useLiveVoice.getState().call?.canHear) return;
  lastPing = now;
  playSound("mention2", .14);
}

function Lease(props: Props) {
  const { pipe, focused, zoomed, surface } = props;
  const status = useSyncExternalStore(pipe.observe, pipe.status);
  const epoch = useSyncExternalStore(pipe.observe, pipe.epoch);
  if (focused) return <Editor key={epoch ?? status} {...props} />;
  return !zoomed && status === "ready" ? <DrawingCanvas key={epoch} channel={pipe} surface={surface} ping={ping} /> : null;
}

function Editor({ pipe, surface, zoomed, channelId, owner, viewer }: Props) {
  const [identity] = useState<object>(() => ({}));
  const [stamps, setStamps] = useState(0);
  const current = useCurrentUser();
  const guild = useChannel(channelId)?.guild_id;
  const member = useMember(guild, owner);
  const user = useUser(owner);
  const selection = useDrawingTools();
  const status = pipe.status();
  const ready = !zoomed && status === "ready";
  const active = ready && selection.active === identity;
  const palette = useAvatarPalette(current && ready ? userAvatarURL(current, false, 80) : undefined);
  const color = selection.color ?? palette[0];
  const tool = useMemo(() => ({ color, tool: selection.tool, emoji: selection.emoji }), [color, selection.tool, selection.emoji]);
  useLayoutEffect(() => {
    if (!active) return;
    const release = pipe.activate();
    return () => {
      release();
      if (useDrawingTools.getState().active === identity) useDrawingTools.setState({ active: undefined });
    };
  }, [identity, active, pipe]);
  if (!guild) return null;
  const disabled = zoomed ? t("98MNI1") : status === "blocked" ? t("MNzZ94", { username: displayName(user, member) || t("EZgS+9") }) :
    status === "connecting" ? t("MzW9sN") : undefined;
  return <>
    {ready && <DrawingCanvas channel={pipe} surface={surface} tool={active ? tool : undefined} ping={ping} openStamps={() => setStamps(n => n + 1)} />}
    <Toolbar active={active} disabled={disabled} failed={status === "failed"} channelId={channelId} guildId={guild} tool={tool}
      stamps={stamps} educate={!!viewer} toggle={() => {
        if (status === "failed") pipe.retry();
        else if (ready) useDrawingTools.setState({ active: active ? undefined : identity });
      }} />
  </>;
}
