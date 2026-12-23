import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Anchor, Button, Modal, RadioGroup, Select, Switch, TabBar, Text, Tooltip, openContextMenu } from "@/components/common";
import type { Channel } from "@/discord/types";
import { Slot } from "@/extensions/Slot";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey } from "@/i18n";
import { NitroWheelIcon, PauseIcon, PlayIcon, ScreenArrowIcon, ScreenDenyIcon, ScreenStreamIcon, ScreenXIcon, VoiceNormalIcon, VoiceXIcon } from "@/icons";
import type { ScreenProfile, ScreenQuality } from "@/platform/types";
import { getCurrentUserId, getFriendNickname, getUser, useChannel, useGuild } from "@/stores";
import { DiscoveryContent } from "@/stores/discovery";
import { setting, useUserSetting } from "@/stores/userSettings";
import { TrialTip } from "@/views/nitroSubscription/TrialTip";
import { privateChannelName } from "@/utils";
import { ClipControl } from "@/views/clips/ClipControl";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { saveSetting } from "@/views/settings/prefs";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useCallControl } from "./callShortcuts";
import { useCallWindow } from "./detached/Controls";
import { useLiveVoice, type LiveCall } from "./liveVoice";
import { playCamera, useAudio } from "./media";
import { setStreamDrawing } from "./drawing/preferences";
import { DrawingEducation } from "./drawing/Education";
import { ScreenPerk, allowedQuality, frameRates, lastScreenChoice, resolutions, screenQuality, standardQuality, type CustomQuality, type ScreenChoice, type ScreenPreset } from "./screenQuality";
import { chooseScreenSource, goLive, previewsAllowed, screenShareHidden, screenShareSupported, selectScreen, stopSharing, toggleShareControl, useScreenShare } from "./shareScreen";
import { explainScreenGuard, useVideoBlocked } from "./videoGuard";
import { CaptureDeviceFields, type CaptureDevice } from "./CaptureDevice";
import { StreamsMenu } from "./WatchedStreams";
import { useWatching } from "./watchStream";
import { StreamViewers } from "./StreamViewers";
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

function resolutionLabel(value: number) {
  return value === 0 ? t("XjXqzh") : t("TEOC0I", { resolution: value });
}

function qualityLabel({ resolution, fps }: ScreenQuality) {
  return t("7y2ina", { resolution: resolutionLabel(resolution), framerate: fps });
}

const presetLabel = (key: MessageKey, { resolution, fps }: ScreenQuality) => t(key, { resolution: resolutionLabel(resolution), frameRate: fps });

function qualityOption(value: number, label: string, disabled: boolean) {
  return {
    value: String(value), disabled,
    label: disabled ? <span className="screenQualityLocked">{label}
      <NitroWheelIcon size="xs" color="var(--guild-boosting-pink)" aria-label={t("ZCsqqJ")} />
    </span> : label,
  };
}

function CustomFields({ quality, perks, change }: { quality: CustomQuality; perks: number; change(value: CustomQuality): void }) {
  const { resolution, fps } = quality;
  return <div className="screenQualityFields body-sm/medium">
    <div>{t("IG5n0X")}
      <Select aria-label={t("IG5n0X")} value={String(resolution)}
        options={resolutions.map((r) => qualityOption(r, resolutionLabel(r), !allowedQuality({ resolution: r, fps }, perks)))}
        onChange={(value) => {
          const next = resolutions.find((r) => String(r) === value);
          if (next != null) change({ resolution: next, fps });
        }} />
    </div>
    <div>{t("SkkeIt")}
      <Select aria-label={t("SkkeIt")} value={String(fps)}
        options={frameRates.map((rate) => qualityOption(rate, t("bW+JCW", { value: rate }), !allowedQuality({ resolution, fps: rate }, perks)))}
        onChange={(value) => {
          const next = frameRates.find((rate) => String(rate) === value);
          if (next != null) change({ resolution, fps: next });
        }} />
    </div>
  </div>;
}

const notifyPath = ["notifications", "notifyFriendsOnGoLive"];
const notifySaved = () => setting(...notifyPath) === true;

function useNotifyChoice(guildId: string | undefined): boolean {
  const members = useGuild(guildId)?.member_count;
  return members == null || (members > 30 && members <= 50);
}

function ScreenOptions({ channelId }: { channelId: string }) {
  const channel = useChannel(channelId);
  const destination = useCallName(channel);
  const canNotify = useNotifyChoice(channel?.guild_id);
  const [notify, setNotify] = useState(notifySaved);
  const canSpeak = useLiveVoice((s) => s.call?.canSpeak);
  const perks = useLiveVoice((s) => s.call?.screenPerks ?? 0);
  const [sound, setSound] = useState(false);
  const [device, setDevice] = useState<CaptureDevice>();
  const action = t(device ? "5AyH/p" : "FiBjwU");
  const [choice, setChoice] = useState<ScreenChoice>(() => {
    const account = getCurrentUserId();
    return account ? lastScreenChoice(account) : "gaming";
  });
  const custom = typeof choice === "object" && allowedQuality(choice, perks) ? choice : standardQuality;
  return <Modal title={t("XyYoFc")} subtitle={<>{t("MR7/kg")}: <bdi>{destination}</bdi></>}
    onClosing={() => { stopSharing(); return false; }} onClose={stopSharing} footer={<>
      <Button variant="secondary" onClick={stopSharing}>{t("4gTnU0")}</Button>
      <Button icon={ScreenArrowIcon} onClick={(event) => {
        if (!event.isTrusted || document.hidden) return;
        if (notify !== notifySaved()) saveSetting(notifyPath, notify);
        chooseScreenSource(!!canSpeak && sound, choice, device);
      }}>{action}</Button>
    </>}>
    <TabBar aria-label={t("XyYoFc")} selected={device ? "camera" : "window"} onSelect={(id) => setDevice(id === "camera" ? { video: "", audio: "" } : undefined)}
      items={[{ id: "window", label: t("tHoi7u") }, { id: "camera", label: t("MhJ43A") }]} />
    {device ? <CaptureDeviceFields device={device} change={setDevice} /> :
      <Text variant="body-sm/medium" color="text-subtle">{t("sbbPhW", { buttonName: action })}</Text>}
    <div className="screenShareOptions">
      <div className="screenQualityTitle body-md/medium">{t("P2pjmy")}</div>
      <RadioGroup aria-label={t("P2pjmy")} value={typeof choice === "string" ? choice : "custom"}
        onChange={(value: ScreenPreset | "custom") => setChoice(value === "custom" ? custom : value)}
        options={[
          { value: "gaming", label: t("G+k1q2"), description: presetLabel("G5O1Mz", screenQuality("gaming", perks)) },
          { value: "documents", label: t("rCa/jL"), description: presetLabel("8tcFL5", screenQuality("documents", perks)) },
          { value: "custom", label: t("+eOtrD") },
        ]} />
      {typeof choice === "object" && <CustomFields quality={custom} perks={perks} change={setChoice} />}
      <div className="screenShareOption body-md/medium">
        <label htmlFor="share-audio">{t("ZJEHt7")}</label>
        <Switch id="share-audio" checked={!!canSpeak && sound} disabled={!canSpeak} onChange={setSound} aria-describedby="share-audio-info" />
      </div>
      <div id="share-audio-info" className="body-sm/normal">
        {canSpeak ? `${device ? "" : "Your device may include sound from other apps. "}Muting your mic leaves stream audio on.` : t("etJjgW")}
      </div>
      {!(perks & ScreenPerk.HD) && <Text variant="body-xs/normal" color="text-subtle">{tx("sLJ3EV", {
        $link: (children, key) => <Anchor key={key} onClick={() => { stopSharing(); openNitroPurchase(); }}>{children}</Anchor> })}</Text>}
      {canNotify && <div className="screenShareOption body-md/medium">
        <label htmlFor="share-notify">{t("SiHtXy")}</label>
        <Switch id="share-notify" checked={notify} onChange={setNotify} />
      </div>}
    </div>
  </Modal>;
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
  if (!channelId || phase === "picking") return null;
  if (phase === "options") return <ScreenOptions channelId={channelId} />;
  if (preview && profile) return <ScreenPreview channelId={channelId} stream={preview} profile={profile} />;
  return <><ShareControls sidebar /><StreamSlot channelId={channelId} /></>;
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
  function openMenu(event: MouseEvent) {
    const account = getCurrentUserId();
    if (account && channel && (active || watching)) openContextMenu(event, (close) => <StreamsMenu channel={channel} account={account} close={close} />);
  }
  if (active) return sidebar ? <StopButton openMenu={openMenu} /> : <ShareControls />;
  if (disabled && !sidebar || screenShareHidden()) return null;
  const Icon = blocked ? ScreenDenyIcon : picking ? ScreenXIcon : ScreenArrowIcon;
  const label = t(!supported || blocked ? "GFr0GR" : disabled ? "uQn9B8" : picking ? "4gTnU0" : "fjBNo1");
  return <><TrialTip target={button} content={DiscoveryContent.TRIAL_NUX_STREAM_COACH_MARK} enabled={!sidebar && !disabled && !picking} />
    <Tooltip text={label}><button ref={button} type="button" className="pbtn_button pbtn_enabled wc-focus-ring" aria-haspopup="dialog" aria-busy={picking}
      aria-label={label} aria-disabled={disabled} onContextMenu={openMenu} onClick={(event) => { if (event.isTrusted) toggle(); }}>
      <Icon size="refresh_sm" />{labelled && t("r0/+v7")}
    </button></Tooltip></>;
}

function StopButton({ openMenu }: { openMenu?(event: MouseEvent): void }) {
  return <Tooltip text={t("S5anIc")}>
    <button type="button" className="pbtn_button screenShareStop wc-focus-ring" onContextMenu={openMenu} onClick={stopSharing}>
      <ScreenXIcon size="refresh_sm" />
    </button>
  </Tooltip>;
}

function ShareControls({ sidebar = false }: { sidebar?: boolean }) {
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
    {phase === "connected" && channel && viewers && <StreamViewers viewers={viewers} channel={channel} compact={sidebar} />}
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
    {!sidebar && <StopButton />}
  </div>;
}
