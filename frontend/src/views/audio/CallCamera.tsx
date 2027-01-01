import { useLayoutEffect, useRef, useState, type ComponentPropsWithRef } from "react";
import { Popout, Tooltip } from "@/components/common";
import { ChannelType, type VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { CircleErrorIcon, VideoDenyIcon, VideoIcon, VideoSlashIcon } from "@/icons";
import { useCan, useChannel, useGuild, useVoiceStatesForChannel } from "@/stores";
import { getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getCurrentUserId } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { useCallControl } from "./callShortcuts";
import { getCallVideo, pictureConnection, useLiveVoice } from "./liveVoice";
import { CameraReview, shouldPreviewVideo } from "./CameraReview";
import { explainCameraGuard, useVideoBlocked } from "./videoGuard";
import { useDevices } from "./Devices";
import { CameraMenu } from "./IncomingCamera";
import { openCallCamera } from "./VideoMenu";
import { StreamInfo } from "./StreamInfo";
import type { CallVideo, CameraStatus } from "./callVideo";
import { TrayButton } from "./TrayButton";

function useCameraLabel(channelId: string, status: CameraStatus) {
  const channel = useChannel(channelId), guild = useGuild(channel?.guild_id);
  const allowed = useCan(Permissions.STREAM, channel);
  const count = useVoiceStatesForChannel(channelId).length;
  if (status === "on" || status === "pending") return t("4xAQ5w");
  if (status === "off") return t("kgIe9a");
  const stage = channel?.type === ChannelType.GUILD_STAGE_VOICE;
  const limit = (stage ? guild?.max_stage_video_channel_users : guild?.max_video_channel_users) ?? 0;
  if (guild && count > limit && (stage || limit > 0)) return stage ? t(limit >= 300 ? "j6h0/8" : "jlZ+0h") : t("x9mtl4", { limit });
  return t(guild && !allowed ? "uQn9B8" : "8jSzSe");
}

function DeviceMenu({ live, review, close }: { live: boolean; review(): void; close(): void }) {
  const inventory = useDevices();
  return <CameraMenu inventory={inventory} background={live} settings review={review} close={close} />;
}

export function CameraControl({ channelId, labelled, tray }: { channelId: string; labelled?: boolean; tray?: boolean }) {
  const status = useLiveVoice((s) => s.camera);
  const [menu, setMenu] = useState(false);
  const [review, setReview] = useState<CallVideo>();
  const sharing = status === "on" || status === "pending";
  const blocked = useVideoBlocked();
  const video = getCallVideo(channelId);
  const reviewing = review && review === video && status === "off";
  if (review && !reviewing) setReview(undefined);
  function toggle() {
    if (blocked) return explainCameraGuard();
    if (!video || status === "unavailable") return;
    if (!sharing && shouldPreviewVideo()) setReview(video);
    else video.toggle();
  }
  useCallControl("toggleCamera", toggle);
  const label = useCameraLabel(channelId, status);
  const Icon = blocked ? VideoDenyIcon : sharing ? VideoIcon : VideoSlashIcon;
  const unavailable = status === "unavailable";
  const state = { "aria-disabled": unavailable && !blocked, "aria-pressed": sharing, "aria-busy": status === "pending", onClick: toggle };
  const devices = (close: () => void) => <DeviceMenu live={sharing} close={close} review={() => openCallCamera(channelId)} />;
  return <>
    {tray ? <TrayButton icon={Icon} label={label} color={sharing ? "green" : undefined} {...state}
      menu={unavailable ? undefined : { label: t("jO7lgy"), color: sharing ? "green" : undefined, align: "right", render: devices }} /> :
      <Popout position="top" animation="fade" shouldShow={menu} onRequestClose={() => setMenu(false)} renderPopout={({ closePopout }) => devices(closePopout)}>
        <PanelCamera {...state} label={label} icon={Icon} menu={() => { if (!unavailable) setMenu(true); }}>{labelled && t("FlNoSV")}</PanelCamera>
      </Popout>}
    {reviewing && <CameraReview label={t("kgIe9a")} close={() => setReview(undefined)} confirm={camera => {
      if (getCallVideo(channelId) === review && useLiveVoice.getState().camera === "off") review.toggle(camera);
    }} />}
  </>;
}

interface PanelProps extends ComponentPropsWithRef<"button"> {
  label: string;
  icon: typeof VideoIcon;
  menu(): void;
}

function PanelCamera({ label, icon: Icon, menu, children, ...props }: PanelProps) {
  return <Tooltip text={label} shouldShow={!props["aria-expanded"]}>
    <button type="button" className="pbtn_button pbtn_enabled callCamera wc-focus-ring" aria-label={label} {...props}
      onContextMenu={(event) => { event.preventDefault(); menu(); }}>
      <Icon size="refresh_sm" />{children}
    </button>
  </Tooltip>;
}

export function BackgroundWarning({ state }: { state: VoiceState }) {
  const problem = useLiveVoice(s => (s.backgroundFailure || s.cameraSlow) && state.user_id === getCurrentUserId() &&
    state.session_id === getVoiceSessionId() && !!state.channel_id && !!pictureConnection(state.channel_id) ? s.backgroundFailure ? "background" : "slow" : undefined);
  if (!problem) return null;
  const text = problem === "background" ? t("8n9gj5") : `${t("1NyoVt")} ${t("ejOT95", { errorCode: "2013" })}`;
  return <Tooltip text={text} position="bottom">
    <span role="img" aria-label={text} className="cameraBackgroundWarning"><CircleErrorIcon size="xs" /></span>
  </Tooltip>;
}

function SelfPreview({ channelId }: { channelId: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const stream = useLiveVoice((s) => s.camera === "on" ? getCallVideo(channelId)?.preview : undefined);
  useLayoutEffect(() => {
    const video = ref.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    return () => {
      video.pause();
      video.srcObject = null;
    };
  }, [stream]);
  return stream && <>
    <video className="tileCamera" ref={ref} autoPlay muted playsInline aria-hidden />
    <StreamInfo surface={ref} />
  </>;
}

export function CameraTile({ channelId, userId, self }: { channelId: string; userId: string; self: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [visible, show] = useState(false);
  const connected = useLiveVoice((s) => s.call?.phase === "connected" && s.call.channelId === channelId);
  useLayoutEffect(() => {
    if (!connected || !ref.current) return;
    return getCallVideo(channelId)?.inbound.watch(userId, ref.current, show);
  }, [channelId, userId, connected]);
  if (self) return <SelfPreview channelId={channelId} />;
  return <>
    <canvas className="tileCamera" ref={ref} data-visible={visible} aria-hidden />
    {visible && <StreamInfo surface={ref} />}
  </>;
}
