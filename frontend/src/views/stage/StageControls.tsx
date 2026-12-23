import { useRef, useState, type ComponentType } from "react";
import { Button, cx, DiscoveryCoachmark, Modal, Text, Tooltip } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { t, tx } from "@/i18n";
import {
    GroupArrowDownIcon, HandRequestDenyIcon, HandRequestSpeakIcon, MicrophoneArrowRightIcon, MicrophoneDenyIcon, MusicIcon, MusicSlashIcon, StageIcon, type IconProps
} from "@/icons";
import { proxied } from "@/platform/native";
import { useCan, useChannel, useVoiceStatesForChannel } from "@/stores";
import { changeStageVoice, useStageAge } from "@/stores/actions/stage";
import { readJSON, writeJSON } from "@/stores/core";
import { stageRole, type StageInstance } from "@/stores/stage";
import { Permissions } from "@/utils/permissions";
import { AudioButton } from "@/views/guilds/AccountPanel";
import { CameraControl } from "@/views/audio/CallCamera";
import { useCallWindow } from "@/views/audio/detached/Controls";
import { returnToAudience, useLiveVoice, type LiveCall } from "@/views/audio/liveVoice";
import { ScreenShare } from "@/views/audio/ScreenShare";
import { useSpeakingProps } from "@/views/audio/speaking";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { openModal } from "@/views/menus/shared";
import { stageFailure } from "./stageFailure";
import { muteStageMusic, useStageMusic, useWaitingMusic } from "./stageMusic";

const ageArtwork = "https://cdn.discordapp.com/assets/content/971d3a140aa11a3830346a83266ea28b2f4e586e9b4f02eed4315538f6a9ebbe.svg";
const ageDismissed = "age-verification-stage-popover-dismissed";
export const verifyAge = () => { openModal((close) => <AgeVerification speaking onClose={close} />); };

export function TrayButton({ label, icon: Icon, active, disabled, run, ref }: {
  label: string; icon: ComponentType<IconProps>; active?: boolean; disabled?: boolean; run(): void; ref?: React.Ref<HTMLButtonElement>;
}) {
  return <Tooltip text={label}>
    <button ref={ref} type="button" className={cx("stageTrayButton wc-focus-ring", active && "active")} aria-label={label} aria-pressed={active}
      aria-disabled={disabled} onClick={() => { if (!disabled) run(); }}>
      <Icon size="refresh_sm" />
    </button>
  </Tooltip>;
}

export function MusicControl({ channelId, connected }: { channelId: string; connected: boolean }) {
  const waiting = useWaitingMusic(channelId, connected);
  const { muted, play } = useStageMusic();
  const on = waiting ? !muted : play;
  return <TrayButton label={t(on ? "zqxfrf" : "ScHlfl")} icon={on ? MusicIcon : MusicSlashIcon} active={on}
    run={() => waiting ? muteStageMusic(!muted) : useStageMusic.setState({ play: !play })} />;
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
    <TrayButton ref={target} label={label} icon={gated ? HandRequestDenyIcon : HandRequestSpeakIcon} active={raised}
      disabled={!allowed && !raised} run={toggle} />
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

function MediaControls({ call, state }: { call: LiveCall; state: VoiceState }) {
  const speech = useSpeakingProps(state.user_id, call.channelId);
  const camera = useLiveVoice((s) => s.camera !== "unavailable");
  const others = useVoiceStatesForChannel(call.channelId).some((peer) => peer.user_id !== state.user_id && peer.self_stream && stageRole(peer) === "speaker");
  const popped = useCallWindow(call.channelId);
  return <div className="callAudioControls">
    <AudioButton tray speaking={!!speech} />
    {camera && <CameraControl channelId={call.channelId} />}
    {!others && !popped && <ScreenShare call={call} />}
  </div>;
}

export function StageControls({ channel, stage, state, call, moderator }: {
  channel: Channel; stage: StageInstance; state: VoiceState; call: LiveCall; moderator: boolean;
}) {
  const canRequest = useCan(Permissions.REQUEST_TO_SPEAK, channel);
  const { restricted } = useStageAge();
  const [pending, setPending] = useState(false);
  const role = stageRole(state);
  function change(action: "return" | "switch") {
    if (pending) return;
    if (action === "switch" && restricted) return verifyAge();
    setPending(true);
    const update = action === "return" ? returnToAudience(stage, state) : changeStageVoice(stage, state, "switch");
    void update.catch(stageFailure).finally(() => setPending(false));
  }
  return <>
    {role === "invited" && <Invitation stage={stage} state={state} />}
    {role === "speaker" && call.canSpeak && <MediaControls call={call} state={state} />}
    <MusicControl channelId={channel.id} connected={call.phase === "connected"} />
    {role !== "speaker" && <RaiseHand stage={stage} state={state} allowed={canRequest} />}
    {role === "audience" && moderator && <TrayButton label={t(restricted ? "NzITVo" : "8Joh+p")}
      icon={restricted ? MicrophoneDenyIcon : MicrophoneArrowRightIcon} run={() => change("switch")} />}
    {role === "speaker" && <TrayButton label={t("ezLpY6")} icon={GroupArrowDownIcon} run={() => change("return")} />}
  </>;
}
