import { useRef, useState, type ReactNode } from "react";
import { Button, DiscoveryCoachmark, Modal, Text, Tooltip } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { t, tx } from "@/i18n";
import {
    GroupArrowDownIcon, HandRequestDenyIcon, HandRequestSpeakIcon, MicrophoneArrowRightIcon, MicrophoneDenyIcon, MusicIcon, MusicSlashIcon, StageIcon
} from "@/icons";
import { proxied } from "@/platform/native";
import { useCan, useChannel, useVoiceStatesForChannel } from "@/stores";
import { changeStageVoice, useStageAge } from "@/stores/actions/stage";
import { readJSON, writeJSON } from "@/stores/core";
import { stageRole, type StageInstance } from "@/stores/stage";
import { Permissions } from "@/utils/permissions";
import { CameraControl } from "@/views/audio/CallCamera";
import { useCallWindow } from "@/views/audio/detached/Controls";
import { returnToAudience, useLiveVoice, type LiveCall } from "@/views/audio/liveVoice";
import { ScreenShare } from "@/views/audio/ScreenShare";
import { TrayAudio } from "@/views/audio/TrayAudio";
import { TrayButton } from "@/views/audio/TrayButton";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { openModal } from "@/views/menus/shared";
import { stageFailure } from "./stageFailure";
import { muteStageMusic, useStageMusic, useWaitingMusic } from "./stageMusic";

const ageArtwork = "https://cdn.discordapp.com/assets/content/971d3a140aa11a3830346a83266ea28b2f4e586e9b4f02eed4315538f6a9ebbe.svg";
const ageDismissed = "age-verification-stage-popover-dismissed";
export const verifyAge = () => { openModal((close) => <AgeVerification speaking onClose={close} />); };

export function MusicControl({ channelId, connected, sidebar }: { channelId: string; connected: boolean; sidebar?: boolean }) {
  const waiting = useWaitingMusic(channelId, connected);
  const { muted, play } = useStageMusic();
  const on = waiting ? !muted : play;
  const label = t(on ? "zqxfrf" : "ScHlfl"), Icon = on ? MusicIcon : MusicSlashIcon;
  const toggle = () => waiting ? muteStageMusic(!muted) : useStageMusic.setState({ play: !play });
  if (sidebar) return <Tooltip text={label}>
    <button type="button" className="pbtn_button pbtn_enabled voiceNoise wc-focus-ring" aria-label={label} onClick={toggle}><Icon size="refresh_sm" /></button>
  </Tooltip>;
  return <TrayButton label={label} icon={Icon} aria-pressed={on} color={on ? "green" : undefined} onClick={toggle} />;
}

function RaiseHand({ stage, state, allowed }: { stage: StageInstance; state: VoiceState; allowed: boolean }) {
  const role = stageRole(state);
  const raised = role === "requested" || role === "invited";
  const { restricted, unconfirmed } = useStageAge();
  const gated = restricted && allowed;
  const [pending, setPending] = useState(false);
  const [dismissed, setDismissed] = useState(() => readJSON<unknown>(ageDismissed, false) === true);
  const target = useRef<HTMLButtonElement>(null);
  function dismiss() {
    writeJSON(ageDismissed, true);
    setDismissed(true);
  }
  function toggle() {
    if (pending) return;
    dismiss();
    if (gated) return verifyAge();
    setPending(true);
    void changeStageVoice(stage, state, role === "invited" ? "decline" : role === "requested" ? "cancel" : "request")
      .catch(stageFailure).finally(() => setPending(false));
  }
  const label = t(gated ? "NzITVo" : raised ? "GCimTk" : allowed ? "hLbG5N" : "e4WMvx");
  return <>
    <TrayButton ref={target} label={label} icon={gated ? HandRequestDenyIcon : HandRequestSpeakIcon} aria-pressed={raised}
      color={raised ? "green" : undefined} aria-disabled={!allowed && !raised} onClick={() => { if (allowed || raised) toggle(); }} />
    <DiscoveryCoachmark shown={unconfirmed && allowed && !dismissed} target={target} position="top" title={t("zvubnM")} body={null} gradient="blue"
      graphic={<img alt="" src={proxied(ageArtwork)} />} onClose={dismiss}
      actions={<Button size="small" onClick={() => { verifyAge(); dismiss(); }}>{t("KXVgjt")}</Button>} />
  </>;
}

function Invitation({ stage, state }: { stage: StageInstance; state: VoiceState }) {
  const { restricted } = useStageAge();
  const [pending, setPending] = useState(false);
  const [later, setLater] = useState(false);
  const channel = useChannel(stage.channel_id);
  function answer(action: "accept" | "decline") {
    setPending(true);
    void changeStageVoice(stage, state, action).catch(stageFailure).finally(() => setPending(false));
  }
  if (!later) return <Modal size="small" title={t("Ul1RJQ")} onClose={() => answer("decline")} footer={<>
    <Button variant="secondary" onClick={() => setLater(true)}>{t("L5eIZ2")}</Button>
    <Button variant="success" disabled={pending} onClick={() => restricted ? verifyAge() : answer("accept")}>{t("MMlhsr")}</Button>
  </>}>
    <Text className="stageInvitationRoom">{tx("Z+3bWy", { stageChannelHook: (_text, key) =>
      <span key={key}><StageIcon size="custom" width={14} height={14} color="currentColor" /> {channel?.name}</span> })}</Text>
  </Modal>;
  return <div className="stageInvitation">
    <Text role="status" variant="body-sm/medium">{t("Ul1RJQ")}</Text>
    <Button size="small" disabled={pending} onClick={() => restricted ? verifyAge() : answer("accept")}>{t("MMlhsr")}</Button>
    <Button size="small" variant="secondary" disabled={pending} onClick={() => answer("decline")}>{t("BVN4pL")}</Button>
  </div>;
}

export function StageControls({ channel, stage, state, call, moderator, children }: {
  channel: Channel; stage: StageInstance; state?: VoiceState; call: LiveCall; moderator: boolean; children?: ReactNode;
}) {
  const canRequest = useCan(Permissions.REQUEST_TO_SPEAK, channel);
  const camera = useLiveVoice((s) => s.camera !== "unavailable");
  const others = useVoiceStatesForChannel(channel.id).some((peer) => peer.user_id !== state?.user_id && peer.self_stream && stageRole(peer) === "speaker");
  const popped = useCallWindow(channel.id);
  const { restricted } = useStageAge();
  const [pending, setPending] = useState(false);
  const role = state && stageRole(state);
  const speaking = role === "speaker" && call.canSpeak;
  function change(action: "return" | "switch") {
    if (pending || !state) return;
    if (action === "switch" && restricted) return verifyAge();
    setPending(true);
    const update = action === "return" ? returnToAudience(stage, state) : changeStageVoice(stage, state, "switch");
    void update.catch(stageFailure).finally(() => setPending(false));
  }
  return <>
    {state && role === "invited" && <Invitation stage={stage} state={state} />}
    {speaking && <div className="traySection">
      <TrayAudio call={call} />
      {camera && <CameraControl tray channelId={call.channelId} />}
    </div>}
    <div className="traySection">
      {speaking && !others && !popped && <ScreenShare call={call} />}
      <MusicControl channelId={channel.id} connected={call.phase === "connected"} />
      {state && role !== "speaker" && <RaiseHand stage={stage} state={state} allowed={canRequest} />}
      {role === "audience" && moderator && <TrayButton label={t(restricted ? "NzITVo" : "8Joh+p")}
        icon={restricted ? MicrophoneDenyIcon : MicrophoneArrowRightIcon} onClick={() => change("switch")} />}
      {role === "speaker" && <TrayButton label={t("ezLpY6")} icon={GroupArrowDownIcon} onClick={() => change("return")} />}
      {children}
    </div>
  </>;
}
