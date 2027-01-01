import { useEffect, useRef, useState, type RefObject } from "react";
import { Anchor, Avatar, Button, ConfirmModal, DiscoveryCoachmark, Modal, Text } from "@/components/common";
import { ChannelType, type Channel, type VoiceState } from "@/discord/types";
import { LinkExternalSmallIcon, PhoneCallIcon, PhoneHangUpIcon, PhoneIcon, VideoIcon } from "@/icons";
import { S, t, tx } from "@/i18n";
import { showToast } from "@/extensions/registry";
import { useHeaderShortcut } from "@/keybinds";
import { getUser, isPrivateChannel, useCall, useCurrentUser, useRelationship, useUser, useUserStore, useVoiceStatesForChannel, useVoiceStateStore } from "@/stores";
import { DiscordAPIError } from "@/stores/actions/messages";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { addFriend } from "@/stores/actions/relationships";
import { isRingable } from "@/stores/actions/ringing";
import { openModal } from "@/views/menus/shared";
import { useVideoBlocked } from "@/views/audio/videoGuard";
import { ringingChannel } from "@/views/audio/privateTarget";
import { handleRingAction } from "@/views/audio/ringing";
import type { CallState } from "@/stores/normalize";
import { defaultAvatarURL, displayName, privateChannelName, userAvatarURL } from "@/utils";
import { useCallURL, watchPrivateCall } from "@/views/audio/calls";
import { answerWithVideo } from "@/views/audio/IncomingCalls";
import { CameraReview, shouldPreviewVideo } from "@/views/audio/CameraReview";
import { cameraRequest, type CameraRequest } from "@/views/audio/callVideo";
import { leaveVoice, privateCallRequest, useLiveVoice } from "@/views/audio/liveVoice";
import { LocalMuteIcon, participantMenuProps } from "@/views/audio/ParticipantMenu";
import { useSpeakingProps } from "@/views/audio/speaking";
import { useVoiceSession, voiceStatus } from "@/views/audio/VoicePanel";
import { HeaderIcon } from "./HeaderIcon";
import "./callActions.css";

export function useActiveCall(channelId: string) {
  const call = useCall(channelId);
  return call?.region != null && !call.unavailable ? call : undefined;
}

function Participant({ channel, state, self }: { channel: Channel; state: VoiceState; self: boolean }) {
  const user = useUser(state.user_id) ?? state.member?.user ?? channel.recipients?.find((u) => u.id === state.user_id);
  const relationship = useRelationship(state.user_id);
  const name = displayName(user, null, relationship) || t(S.UNKNOWN_USER);
  const speech = useSpeakingProps(state.user_id, channel.id);
  return <li className="callParticipant wc-focus-ring" {...participantMenuProps(channel, state)} {...speech}>
    <Avatar size={24} aria-hidden src={user == null ? defaultAvatarURL(state.user_id) : userAvatarURL(user, false, 48)} />
    <Text variant="body-sm/medium" lineClamp={1}>{name}</Text>
    {self ? <Text variant="body-sm/normal" color="text-subtle">({t("LuZzxn")})</Text> : <LocalMuteIcon userId={state.user_id} name={name} />}
  </li>;
}

const PROVISIONAL = 1 << 23;
type CallMode = "voice" | "video";
type CallStatus = "incoming" | "ongoing" | "joined";

interface CallModalProps {
  channel: Channel;
  mode: CallMode;
  silent?: boolean;
  onClose: () => void;
}

function useCallDetails(channelId: string, call?: CallState) {
  const me = useCurrentUser();
  const states = useVoiceStatesForChannel(channelId);
  const joined = states.some((state) => state.user_id === me?.id);
  const status: CallStatus | undefined = joined ? "joined" : call?.incoming ? "incoming" : call || states.length ? "ongoing" : undefined;
  return { status, states, me };
}

function actionLabel(mode: CallMode, status?: CallStatus) {
  if (status === "joined") return t("7hwn2A");
  if (mode === "video") return t(status ? "W68MhH" : "oCqlGG");
  if (status === "incoming") return t("d6UIii");
  return t(status ? "fdEeb5" : "focH1t");
}

function statusLabel(status: CallStatus) {
  return t(status === "joined" ? "3xHUJ+" : status === "incoming" ? "fk1/bX" : "NGg/fm");
}

type CallRequest = NonNullable<ReturnType<typeof privateCallRequest>>;

async function startDirectCall(channel: Channel, request: CallRequest, camera?: CameraRequest, silent = false) {
  try {
    const ringable = silent || await isRingable(channel.id);
    const target = ringable ? request : privateCallRequest(channel, "startSilent");
    target?.connect({ camera });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) return showToast(t("M7LDmE"), { kind: "error" });
    const id = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
    const user = getUser(id);
    if (!id) return;
    openModal((close) => <ConfirmModal title={t("My50nf")} confirmText={t("PMsq/b")} cancelText={t("BddRzS")} onClose={close}
      onConfirm={() => addFriend(id, "Call")}>
      <Text>{tx("IdKo2z", { username: user?.username ?? "", $b: (children, key) => <strong key={key}>{children}</strong> })}</Text>
    </ConfirmModal>);
  }
}

function CallDialog({ channel, mode, silent, onClose, call, url }: CallModalProps & { call?: CallState; url?: string }) {
  const { status: remote, states, me } = useCallDetails(channel.id, call);
  const { active, busy } = useVoiceSession(channel.id);
  const status = active ? "joined" : remote;
  const ring = useVoiceStateStore((s) => status === "incoming" ? s.rings.find((r) =>
    r.channelId === channel.id && r.messageId === (call?.message_id ?? null) && !r.handled) : undefined);
  const auth = useUserStore(s => s.authSession);
  const [target] = useState(() => ({
    id: channel.id, account: me?.id, auth, status, message: call?.message_id, ring,
    preview: mode === "video" && shouldPreviewVideo(), busy, unavailable: call?.unavailable,
    request: status === "joined" ? undefined : privateCallRequest(channel,
      status === "incoming" ? "accept" : status ? "join" : silent ? "startSilent" : "start", ring),
  }));
  const { request } = target;
  const stale = !url || !isPrivateChannel(channel) || channel.id !== target.id || me?.id !== target.account || auth !== target.auth ||
    status !== target.status || call?.message_id !== target.message || ring !== target.ring || busy !== target.busy ||
    call?.unavailable !== target.unavailable || (request && !request.available());
  useEffect(() => {
    if (stale) onClose();
  }, [stale, onClose]);
  if (stale) return null;
  const recipients = channel.recipients ?? channel.recipient_ids?.flatMap((id) => getUser(id) ?? []) ?? [];
  const voice = mode === "voice";
  const canAnswer = status !== "incoming" || (ring != null && ringingChannel(ring) != null);
  const canStart = status !== "joined" && !call?.unavailable && canAnswer;
  const joinLabel = voice ? (status === "incoming" ? "MMlhsr" : status ? "0D/6Rz" : "rimG2R") : (status ? "YbjQQ/" : "oCqlGG");
  function connect(camera?: CameraRequest) {
    if (!request) return;
    if (!status && channel.type === ChannelType.DM) void startDirectCall(channel, request, voice ? undefined : camera ?? cameraRequest(), silent);
    else if (voice) request.connect();
    else if (ring) answerWithVideo(request, channel.id, camera ?? cameraRequest());
    else request.connect({ camera: camera ?? cameraRequest() });
  }
  const recipient = privateChannelName(channel, recipients);
  const notice = request?.switching ? t("Rs+Vk1") : undefined;
  if (target.preview && canStart && request) {
    return <CameraReview label={t(joinLabel)} subtitle={notice ? `${recipient}: ${notice}` : recipient} confirm={connect} close={onClose} />;
  }
  return <Modal className="callModal" size="small" onClose={onClose}
    title={actionLabel(mode, status)} subtitle={recipient}
    footerInput={<Anchor className="callBrowserLink" href={url} onClick={(event) => {
        if (ring && ringingChannel(ring)) {
          event.preventDefault();
          handleRingAction(ring, "browser");
        }
        onClose();
      }}>{t("q5jLJB")}<LinkExternalSmallIcon size="xs" /></Anchor>}
    footer={<>
      {voice && active ? <Button variant="danger" icon={PhoneHangUpIcon} onClick={() => { leaveVoice(); onClose(); }}>{t("ppppRJ")}</Button>
        : canStart ? <Button variant="success" icon={voice ? PhoneIcon : VideoIcon} disabled={!request}
          onClick={(e) => { if (e.isTrusted) { connect(); onClose(); } }}>{t(joinLabel)}</Button>
        : <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>}
    </>}>
    {active ? <Text variant="body-sm/semibold" color="none" className="voiceConnectionStatus" data-phase={active.phase} role="status">{voiceStatus(active)}</Text>
      : call?.unavailable ? <Text role="status">{t("rF7lN5")}</Text>
      : status ? <Text variant="body-sm/semibold" role="status" color="text-feedback-positive">{statusLabel(status)}</Text>
      : silent ? <Text>Start this call without ringing anyone?</Text> : <><Text variant="body-md/semibold">{t("HlAPoq")}</Text><Text>{t("cRW4D/")}</Text></>}
    {canStart && (notice || busy) && <Text role="status">{notice ?? t("91WuJ9")}</Text>}
    {status && states.length > 0 && <ul className="callParticipants" aria-label={t("jNqDh/")}>
      {states.map((state) => <Participant key={state.user_id} state={state} channel={channel} self={state.user_id === me?.id} />)}
    </ul>}
  </Modal>;
}

export function CallModal(props: CallModalProps) {
  const url = useCallURL(props.channel);
  const call = useCall(props.channel.id);
  return <CallDialog {...props} call={call} url={url} />;
}

export function CallJoinLink({ channel, url }: { channel: Channel; url: string }) {
  const [open, setOpen] = useState(false);
  const call = useCall(channel.id);
  return <>
    <button type="button" className="callJoinLink anchor anchorUnderlineOnHover wc-focus-ring" aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("oa9mvZ")}</button>
    {open && call && <CallDialog channel={channel} mode="voice" onClose={() => setOpen(false)} call={call} url={url} />}
  </>;
}

const callTip = DiscoveryContent.ACTIVITY_GDM_CALL_TOOLTIP;
const dismissCallTip = () => void dismissDiscoveryContent(callTip).catch(() => { });

function CallTip({ target }: { target: RefObject<HTMLElement | null> }) {
  const shown = useDiscoveryContent(callTip);
  return <DiscoveryCoachmark shown={shown} target={target} position="bottom" title={t("HOPqzR")} onClose={dismissCallTip}
    body={tx("xAW71b", { helpdeskUrl: "https://discord.com/blog/server-activities-games-voice-watch-together", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })} />;
}

function CallButtons({ channel, status: remote }: { channel: Channel; status?: CallStatus }) {
  const [dialog, setDialog] = useState<Pick<CallModalProps, "mode" | "silent">>();
  const joined = useLiveVoice((s) => s.call?.channelId === channel.id);
  useHeaderShortcut((action) => {
    if (!joined && (action === "startCall" || action === "startSilent")) {
      setDialog({ mode: "voice", silent: action === "startSilent" });
    }
  });
  const recipient = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id ?? "";
  const provisional = ((useUser(recipient)?.public_flags ?? 0) & PROVISIONAL) !== 0;
  const blocked = useRelationship(recipient)?.type === 2;
  const refused = channel.type !== ChannelType.DM ? undefined : provisional ? t("izMR7o") : blocked ? t("PHzjvX") : undefined;
  const noVideo = useVideoBlocked();
  const voice = useRef<HTMLDivElement>(null);
  if (joined) return null;
  if (refused) return <div className="callActions" role="group">
    <HeaderIcon icon={PhoneCallIcon} label={refused} disabled />
    <HeaderIcon icon={VideoIcon} label={refused} disabled />
  </div>;
  return <>
    <div className="callActions" role="group" aria-label={remote && statusLabel(remote)} data-status={remote}>
      <CallTip target={voice} />
      <HeaderIcon ref={voice} icon={remote && remote !== "incoming" ? PhoneIcon : PhoneCallIcon} label={actionLabel("voice", remote)} badge={remote === "incoming"}
        selected={dialog?.mode === "voice"} onClick={(event) => { dismissCallTip(); setDialog({ mode: "voice", silent: event.shiftKey }); }} />
      {remote !== "joined" && <HeaderIcon icon={VideoIcon} label={noVideo ? t("UoW002") : actionLabel("video", remote)} disabled={noVideo} selected={dialog?.mode === "video"}
        onClick={(event) => setDialog({ mode: "video", silent: event.shiftKey })} />}
    </div>
    {dialog && <CallModal channel={channel} {...dialog} onClose={() => setDialog(undefined)} />}
  </>;
}

function ActiveCallButtons({ channel, call }: { channel: Channel; call: CallState }) {
  const { status } = useCallDetails(channel.id, call);
  return <CallButtons channel={channel} status={status} />;
}

export function CallActions({ channel }: { channel: Channel }) {
  const url = useCallURL(channel);
  const call = useActiveCall(channel.id);
  useEffect(() => {
    if (url) watchPrivateCall(channel.id);
  }, [channel.id, url]);
  if (!url) return null;
  return call ? <ActiveCallButtons key={call.message_id} channel={channel} call={call} /> : <CallButtons channel={channel} />;
}
