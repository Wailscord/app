import { createContext, useContext, useState, type ReactNode } from "react";
import { Avatar, Button, Text, Tooltip, springAnimation } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { LinkExternalSmallIcon, PhoneCallIcon, XSmallIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { channelPath, getRoute, navigate } from "@/router";
import { switchToOpenChannelTab } from "@/router/channelTabs";
import {
  getFriendNickname, getSelectedChannelId, getUser, useChannelStore, useMessageStore, useRelationshipStore, useSelectedChannelId,
  useUserGuildSettingsStore, useUserSettingsStore, useUserStore, useVoiceStatesForChannel, useVoiceStateStore, type IncomingRing,
} from "@/stores";
import { channelIconURL, privateChannelName, userAvatarURL } from "@/utils";
import { inVoice } from "@/stores/voiceState";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { useCallURL } from "./calls";
import { privateCallRequest, switchSource, useLiveVoice } from "./liveVoice";
import { useDevices } from "./Devices";
import { IncomingCamera, VideoAnswer } from "./IncomingCamera";
import { cameraRequest, type CameraRequest } from "./callVideo";
import { cameraAvailability, useAudio } from "./media";
import { cameraPlaying } from "./Previews";
import { CameraReview, shouldPreviewVideo } from "./CameraReview";
import { RingAlerts } from "./RingAlerts";
import { hideIncoming, ringingChannel } from "./privateTarget";
import { handleRingAction } from "./ringing";
import { useRingPosition } from "./ringPosition";
import "./incomingCalls.css";

interface Alert {
  ring: IncomingRing;
  channel: Channel;
}

const InlineCall = createContext<Alert | undefined>(undefined);

type CallRequest = NonNullable<ReturnType<typeof privateCallRequest>>;

export function incomingCallShortcut(action: "answer" | "decline") {
  if (hideIncoming(useStreamerMode.getState())) return false;
  const { rings } = useVoiceStateStore.getState();
  const focused = document.activeElement?.closest<HTMLElement>("[data-ringing-channel]")?.dataset.ringingChannel;
  if (action === "answer") {
    let target: IncomingRing | undefined;
    for (const ring of rings) {
      if ((focused && ring.channelId !== focused) || !ringingChannel(ring)) continue;
      if (target) return false;
      target = ring;
    }
    const alert = target && ringingChannel(target);
    if (!alert) return false;
    const request = privateCallRequest(alert.channel, "accept", target);
    if (!request) return false;
    request.connect();
    return true;
  }
  const selected = getSelectedChannelId();
  const ring = focused
    ? rings.find((item) => item.channelId === focused && ringingChannel(item))
    : rings.findLast((item) => item.channelId !== selected && ringingChannel(item))
      ?? rings.find((item) => item.channelId === selected && ringingChannel(item));
  if (!ring) return false;
  handleRingAction(ring, "decline");
  return true;
}

export function answerWithVideo(request: CallRequest, channelId: string, camera: CameraRequest) {
  const route = getRoute();
  request.connect({ camera, accepted() {
    if (getRoute() === route && getSelectedChannelId() !== channelId && !switchToOpenChannelTab(channelId)) {
      navigate(channelPath(null, channelId));
    }
  } });
}

interface VideoOptions {
  inventory: ReturnType<typeof useDevices>;
  selected: string;
  picker: boolean;
  missing: boolean;
}

interface Preview {
  request: CallRequest;
  selected: string;
  ready?: { video: HTMLVideoElement; camera: CameraRequest };
}

function CallControls({ channel, ring, cameras, preview, stop }: Alert & {
  cameras?: VideoOptions; preview?: Preview; stop?(): void;
}) {
  const url = useCallURL(channel);
  const phase = useLiveVoice(s => s.call?.phase);
  useUserStore(s => s.authSession);
  const busy = useVoiceStateStore(() => !!phase || inVoice());
  const switching = useVoiceStateStore(() => busy && !!switchSource());
  const blocked = busy && !switching;
  const [review, setReview] = useState<{ request: CallRequest; join: boolean }>();
  const reviewing = cameras && url && review?.request.available();
  if (review && !reviewing) setReview(undefined);
  const managed = channel.type === ChannelType.GROUP_DM && !!channel.application_id;
  const answer = t(managed ? "S0W8Z5" : "0D/6Rz");
  const videoLabel = t(managed ? "clqrYm" : "W68MhH");
  const hint = blocked ? t("91WuJ9") : switching ? t("Rs+Vk1") : undefined;
  function acceptVideo(e: React.MouseEvent) {
    if (!e.isTrusted || blocked || !cameras || cameras.missing || cameras.selected !== useAudio.getState().videoinput) return;
    if (preview) {
      if (!preview.ready || !cameraPlaying(preview.ready.video)) return;
      answerWithVideo(preview.request, channel.id, preview.ready.camera);
      stop?.();
      return;
    }
    const request = privateCallRequest(channel, "accept", ring);
    if (!request) return;
    if (shouldPreviewVideo()) setReview({ request, join: true });
    else answerWithVideo(request, channel.id, cameraRequest());
  }
  if (!url) return null;
  return <div className="incomingActions">
    <Tooltip text={t("WAI6xu")}>
      <button type="button" className="incomingDecline wc-focus-ring" aria-label={t("WAI6xu")} onClick={() => handleRingAction(ring, "decline")}>
        <XSmallIcon size="refresh_sm" />
      </button>
    </Tooltip>
    {cameras && <VideoAnswer inventory={cameras.inventory} picker={cameras.picker} label={videoLabel}
      hint={cameras.missing ? t("bhqSWl") : hint} disabled={blocked || cameras.missing || !!(preview && !preview.ready)}
      answer={acceptVideo} review={() => {
        const request = privateCallRequest(channel, "accept", ring);
        if (!request) return;
        stop?.();
        setReview({ request, join: false });
      }} />}
    <Tooltip text={hint ?? answer}>
      <button type="button" className="incomingAccept incomingVoice wc-focus-ring" aria-label={answer} aria-description={hint}
        aria-disabled={blocked} aria-keyshortcuts="Meta+Enter Control+Enter" onClick={e => {
          if (e.isTrusted && !blocked) privateCallRequest(channel, "accept", ring)?.connect();
        }}>
        <PhoneCallIcon size="refresh_sm" />
      </button>
    </Tooltip>
    <Tooltip text={t("q5jLJB")}>
      <button type="button" className="incomingOpen wc-focus-ring" aria-label={t("q5jLJB")} onClick={() => handleRingAction(ring, "browser")}>
        <LinkExternalSmallIcon size="xs" />
      </button>
    </Tooltip>
    {review && reviewing && <CameraReview label={review.join ? videoLabel : t("KQENhq")} subtitle={review.join ? hint : undefined}
      close={() => setReview(undefined)} confirm={camera => {
        if (review.join) answerWithVideo(review.request, channel.id, camera);
      }} />}
  </div>;
}

function Caller({ channel, compact, video }: { channel: Channel; compact: boolean; video: boolean }) {
  const recipients = [...dmRecipientIds(channel)].flatMap((id) => getUser(id) ?? []);
  const name = privateChannelName(channel, recipients, getFriendNickname);
  const avatar = channel.type === ChannelType.DM ? userAvatarURL(recipients[0], false, 128) : channelIconURL(channel, 128);
  return <div className="incomingCaller">
    <Avatar className="incomingAvatar" src={avatar} size={compact ? 40 : 80} aria-hidden />
    <div className="incomingTitles" role="status">
      <Text variant={compact ? "body-md/semibold" : "body-lg/semibold"} color="text-strong" lineClamp={compact ? 1 : 2}>{name}</Text>
      <Text variant={compact ? "body-sm/normal" : "body-md/normal"}>{t(video ? "KcnWCO" : "Js8cK3")}</Text>
    </div>
  </div>;
}

interface RingProps extends Alert {
  index?: number;
}

function FloatingCall({ channel, ring, index, cameras, video }: Alert & { index: number; cameras?: VideoOptions; video: boolean }) {
  const [camera, setCamera] = useState<Preview>();
  const preview = camera && cameras && !cameras.missing && cameras.selected === camera.selected && camera.request.available() ? camera : undefined;
  if (camera && !preview) setCamera(undefined);
  const position = useRingPosition(index);
  const stop = () => setCamera(undefined);
  return <div className="incomingPosition" data-ringing-channel={channel.id} {...position}>
    <div className={`incomingCard${preview ? " incomingPreview theme-dark" : ""}`} role="group" aria-label={t("fk1/bX")}
      style={{ animation: springAnimation("incomingEnter", { tension: 500, friction: 18 }) }}>
      {preview && cameras && <IncomingCamera refresh={cameras.inventory.refresh} onClose={stop}
        onPlaying={(video, camera) => setCamera({ ...preview, ready: { video, camera } })} />}
      <Caller channel={channel} compact={!!preview} video={video} />
      <CallControls channel={channel} ring={ring} cameras={cameras} preview={preview} stop={stop} />
      {preview ? <Tooltip text={t("ItuPbp")}>
        <button type="button" className="incomingStop wc-focus-ring" aria-label={t("ItuPbp")} onClick={stop}><XSmallIcon size="xs" /></button>
      </Tooltip> : cameras && <Button variant="secondary" size="small" fullWidth disabled={cameras.missing} onClick={e => {
        if (!e.isTrusted || document.hidden) return;
        const request = privateCallRequest(channel, "accept", ring);
        if (request) setCamera({ request, selected: cameras.selected });
      }}>{t("8B0UDr")}</Button>}
    </div>
  </div>;
}

function RingView({ channel, ring, index, video, cameras }: RingProps & { video: boolean; cameras?: VideoOptions }) {
  if (index != null) return <FloatingCall channel={channel} ring={ring} index={index} cameras={cameras} video={video} />;
  return <div className="incomingBar" data-ringing-channel={channel.id}>
    <Caller channel={channel} compact video={video} />
    <CallControls channel={channel} ring={ring} cameras={cameras} />
  </div>;
}

function VideoRing(props: RingProps) {
  const inventory = useDevices();
  const selected = useAudio(s => s.videoinput);
  const { available, multiple, missing } = cameraAvailability(inventory.devices, selected);
  const supported = isMock ? !!HTMLCanvasElement.prototype.captureStream : !!navigator.mediaDevices?.getUserMedia && available;
  const cameras = supported ? { inventory, selected, picker: multiple || missing, missing } : undefined;
  return <RingView {...props} video cameras={cameras} />;
}

function CallBar(props: RingProps) {
  const video = useVoiceStatesForChannel(props.channel.id).some(state => state.self_video);
  return video ? <VideoRing {...props} /> : <RingView {...props} video={false} />;
}

export function IncomingCallBar() {
  const alert = useContext(InlineCall);
  return alert && <CallBar {...alert} />;
}

export function IncomingCalls({ children }: { children: ReactNode }) {
  const rings = useVoiceStateStore((s) => s.rings);
  const selected = useSelectedChannelId();
  const privateMode = useStreamerMode(hideIncoming);
  const version = (s: { v: number }) => rings.length ? s.v : 0;
  useUserStore(version);
  useChannelStore(version);
  useRelationshipStore(version);
  useUserSettingsStore(version);
  useUserGuildSettingsStore(version);
  useMessageStore(version);
  const floating: Alert[] = [];
  let inline: Alert | undefined;
  for (const ring of rings) {
    const target = ringingChannel(ring);
    if (!target) continue;
    const alert = { channel: target.channel, ring };
    if (ring.channelId === selected) inline = alert;
    else floating.push(alert);
  }
  const first = floating[0] ?? inline;
  return <InlineCall value={privateMode ? undefined : inline}>
    {children}
    {first && <RingAlerts ring={first.ring} />}
    {!privateMode && floating.map((alert, index) => <CallBar key={`${alert.ring.accountId}:${alert.channel.id}:${alert.ring.messageId}`} {...alert} index={index} />)}
  </InlineCall>;
}
