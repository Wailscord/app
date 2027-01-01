import { useLayoutEffect, useMemo, useRef, useState, type ComponentPropsWithRef } from "react";
import { Button, Modal, Popout, Switch, Tooltip } from "@/components/common";
import type { Channel } from "@/discord/types";
import { Slot } from "@/extensions/Slot";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { PauseIcon, PlayIcon, ScreenArrowIcon, ScreenDenyIcon, ScreenStreamIcon, ScreenXIcon, VoiceNormalIcon, VoiceXIcon } from "@/icons";
import type { ScreenProfile, ScreenQuality } from "@/platform/types";
import { getCurrentUserId, getFriendNickname, getUser, useChannel, useGuild } from "@/stores";
import { DiscoveryContent } from "@/stores/discovery";
import { useUserSetting } from "@/stores/userSettings";
import { TrialTip } from "@/views/nitroSubscription/TrialTip";
import { privateChannelName } from "@/utils";
import { ClipControl } from "@/views/clips/ClipControl";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useCallControl } from "./callShortcuts";
import { useCallWindow } from "./detached/Controls";
import { useLiveVoice, type LiveCall } from "./liveVoice";
import { playCamera, useAudio } from "./media";
import { setStreamDrawing } from "./drawing/preferences";
import { DrawingEducation } from "./drawing/Education";
import { goLive, previewsAllowed, screenShareHidden, screenShareSupported, selectScreen, stopSharing, toggleShareControl, useScreenShare } from "./shareScreen";
import { explainScreenGuard, useVideoBlocked } from "./videoGuard";
import { ShareSetup, resolutionLabel } from "./ShareSetup";
import { StreamsMenu } from "./WatchedStreams";
import { useWatching } from "./watchStream";
import { StreamViewers } from "./StreamViewers";
import { TrayButton } from "./TrayButton";
import "./screenShare.css";

export function useCallName(channel: Channel | undefined) {
  const guild = useGuild(channel?.guild_id);
  const hidden = useStreamerMode(hidePersonalInformation);
  if (!channel || hidden) return t("EZgS+9");
  if (channel.guild_id) {
    const name = channel.name || t("xLWnFD");
    return guild ? `${name} / ${guild.name}` : name;
  }
  return channel.name || privateChannelName(channel, [...dmRecipientIds(channel)].flatMap((id) => getUser(id) ?? []), getFriendNickname);
}

function qualityLabel({ resolution, fps }: ScreenQuality) {
  return t("7y2ina", { resolution: resolutionLabel(resolution), framerate: fps });
}

function ScreenPreview({ channelId, stream, profile }: { channelId: string; stream: MediaStream; profile: ScreenProfile }) {
  const destination = useCallName(useChannel(channelId));
  const sound = useScreenShare((s) => s.sound);
  const hidden = useStreamerMode(hidePersonalInformation);
  const allowed = useUserSetting(previewsAllowed) && !hidden;
  const [previews, setPreviews] = useState(false);
  const eligible = useLiveVoice(s => s.call?.channelId === channelId && s.call.drawingAvailable);
  const enabled = useAudio(s => s.streamDrawingEnabled);
  const [allow, setAllow] = useState<boolean>();
  const option = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => { if (!allowed) setPreviews(false); }, [allowed]);
  useLayoutEffect(() => {
    if (!video.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    function failed() {
      if (signal.aborted) return;
      stopSharing();
      showToast(t("0jrNET"), { kind: "error" });
    }
    void playCamera(video.current, stream, signal, failed).then(() => {
      if (!signal.aborted) setReady(true);
    }, failed);
    return () => controller.abort();
  }, [stream]);
  return <Modal title={t("fjBNo1")} subtitle={<>{t("MR7/kg")}: <bdi>{destination}</bdi></>}
    onClosing={() => { stopSharing(); return false; }} onClose={stopSharing} footer={<>
      <Button variant="secondary" onClick={stopSharing}>{t("4gTnU0")}</Button>
      <Button icon={ScreenStreamIcon} disabled={!ready} onClick={(event) => {
        const source = video.current;
        if (event.isTrusted && !document.hidden && source && !source.paused && source.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          if (eligible && allow != null) setStreamDrawing(allow);
          goLive(allowed && previews);
        }
      }}>{t("UE/rP/")}</Button>
    </>}>
    <video className="screenSharePreview" ref={video} muted playsInline aria-label={t("cxSpOM")} />
    <div className="screenShareDetails body-sm/medium">
      <span>{qualityLabel(profile)}{profile.resolution === 0 && ` (${profile.width} × ${profile.height})`}</span>
      {sound ? <span><VoiceNormalIcon size="xs" />{t("GnQui9")}</span> : <span><VoiceXIcon size="xs" />{t("of0VoB")}</span>}
    </div>
    {eligible && <div className="screenShareOptions" ref={option}>
      <div className="screenShareOption body-md/medium">
        <label htmlFor="share-drawing">{t("rvEHMm")}</label>
        <Switch id="share-drawing" checked={allow ?? enabled} onChange={setAllow} aria-describedby="share-drawing-info" />
      </div>
      <div id="share-drawing-info" className="body-sm/normal">{t("JwDlGy")}</div>
      <DrawingEducation target={option} show={!hidden && !!(allow ?? enabled)} host />
    </div>}
    {allowed && <div className="screenShareOptions">
      <div className="screenShareOption body-md/medium">
        <label htmlFor="share-previews">{t("e3Zz3F")}</label>
        <Switch id="share-previews" checked={previews} onChange={setPreviews} aria-describedby="share-preview-info" />
      </div>
      <div id="share-preview-info" className="body-sm/normal">
        {t("RztTjP")} Wailscord sends Discord a screenshot when you go live and every 5 minutes during this stream.
      </div>
    </div>}
  </Modal>;
}

function StreamSlot({ channelId }: { channelId: string }) {
  const channel = useChannel(channelId);
  const viewers = useScreenShare((s) => s.phase === "connected" ? s.viewers : undefined);
  const viewerIds = useMemo(() => [...viewers?.keys() ?? []], [viewers]);
  return channel && viewers ? <Slot name="voice.stream" props={{ channel, viewerIds }} /> : null;
}

export function ScreenSharePanel() {
  const { phase, channelId, preview, profile } = useScreenShare();
  const channel = useChannel(channelId);
  const destination = useCallName(channel);
  if (!channelId || phase === "picking") return null;
  if (phase === "options") return <ShareSetup channel={channel} destination={destination} />;
  if (preview && profile) return <ScreenPreview channelId={channelId} stream={preview} profile={profile} />;
  return <><ShareControls /><StreamSlot channelId={channelId} /></>;
}

function PanelShare({ label, icon: Icon, children, ...props }: ComponentPropsWithRef<"button"> & { label: string; icon: typeof ScreenArrowIcon }) {
  return <Tooltip text={label} shouldShow={!props["aria-expanded"]}>
    <button type="button" className="pbtn_button pbtn_enabled wc-focus-ring" aria-label={label} {...props}>
      <Icon size="refresh_sm" />{children}
    </button>
  </Tooltip>;
}

export function ScreenShare({ call, sidebar = false, labelled }: { call: LiveCall; sidebar?: boolean; labelled?: boolean }) {
  const popped = useCallWindow(call.channelId), button = useRef<HTMLButtonElement>(null);
  const phase = useScreenShare((s) => s.phase);
  const picking = phase === "picking";
  const active = phase !== "idle" && !picking && phase !== "options" && phase !== "preview";
  const supported = screenShareSupported();
  const blocked = useVideoBlocked();
  const disabled = !supported || !call.canShare;
  function toggle() {
    if (picking || active) stopSharing();
    else if (blocked) explainScreenGuard();
    else if (!disabled && phase === "idle") {
      popped?.surface.focus(true);
      selectScreen(call.channelId);
    }
  }
  useCallControl("toggleScreen", toggle);
  const channel = useChannel(call.channelId), watching = useWatching((s) => s.streams.length > 0);
  const account = getCurrentUserId();
  if (!active && (disabled && !sidebar || screenShareHidden())) return null;
  const Icon = blocked && !active ? ScreenDenyIcon : picking || active && !sidebar ? ScreenXIcon : ScreenArrowIcon;
  const label = t(active && !sidebar ? "S5anIc" : !active && (!supported || blocked) ? "GFr0GR" : !active && disabled ? "uQn9B8" : picking ? "4gTnU0" : "fjBNo1");
  const menu = (close: () => void) => channel && account && <StreamsMenu own={!sidebar} channel={channel} account={account} close={close} />;
  const props = { label, icon: Icon, "aria-disabled": disabled && !active, "aria-busy": picking, "aria-pressed": active };
  const text = labelled && t("r0/+v7");
  if (!sidebar) return <>
    <TrialTip target={button} content={DiscoveryContent.TRIAL_NUX_STREAM_COACH_MARK} enabled={!disabled && !picking && !active} />
    <TrayButton ref={button} {...props} color={active ? "green" : undefined} onClick={(event) => { if (event.isTrusted) toggle(); }}
      menu={active ? { label: t("tmiYpF"), color: "green", render: menu } : undefined} />
  </>;
  if (active || watching && !picking) return <Popout position="top" animation="fade" renderPopout={({ closePopout }) => menu(closePopout)}>
    <PanelShare {...props} aria-haspopup="menu">{text}</PanelShare>
  </Popout>;
  return <PanelShare {...props} aria-haspopup="dialog" onClick={(event) => { if (event.isTrusted) toggle(); }}>{text}</PanelShare>;
}

function ShareControls() {
  const { phase, paused, sound, channelId, viewers, reconnecting } = useScreenShare();
  const channel = useChannel(channelId);
  const SoundIcon = sound === "on" ? VoiceNormalIcon : VoiceXIcon;
  const status = t(reconnecting ? "pdFFK+" : paused ? "6EKrh4" : phase === "connected" ? "dI3q4h" : "MzW9sN");
  const ToggleIcon = paused ? PlayIcon : PauseIcon;
  return <div className="screenShareControls" role="group" aria-label={t("NMCIf9")}>
    <Tooltip text={reconnecting ? `${status} ${t("+PuO2N")} ${t("ejOT95", { errorCode: "2007" })}` : `${t("NMCIf9")}: ${status}`}>
      <span role="status" className="screenShareStatus body-xs/semibold" data-live={!paused && phase === "connected"}>
        <ScreenStreamIcon size="xs" /><span>{status}</span>
      </span>
    </Tooltip>
    {phase === "connected" && channel && viewers && <StreamViewers viewers={viewers} channel={channel} compact />}
    <ClipControl />
    {sound && <Tooltip text={`${t("GnQui9")}: ${t(sound === "on" ? "HITUcR" : "l3z++I")}`}>
      <button type="button" className="pbtn_button pbtn_enabled screenShareAudio wc-focus-ring" aria-label={t("ZJEHt7")}
        aria-pressed={sound === "on"} disabled={phase !== "connected"} onClick={() => toggleShareControl("sound")}>
        <SoundIcon size="refresh_sm" />
      </button>
    </Tooltip>}
    <Tooltip text={t(paused ? "YGm6SZ" : "TVAd5J")}>
      <button type="button" className="pbtn_button pbtn_enabled wc-focus-ring" disabled={phase !== "connected"} onClick={() => toggleShareControl("pause")}>
        <ToggleIcon size="refresh_sm" />
      </button>
    </Tooltip>
  </div>;
}
