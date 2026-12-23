import { useState, type ReactNode } from "react";
import { create } from "zustand";
import { Button, Checkbox, Modal } from "@/components/common";
import { Notice } from "@/components/common/Notice";
import { t, tx } from "@/i18n";
import { isTalkBinding, useKeybinds } from "@/keybinds";
import { on } from "@/stores/dispatcher";
import { useExperimentBucket } from "@/stores/experiments";
import { useUserStore } from "@/stores/user";
import { openSettings } from "../settings/store";
import { useHardwareMute } from "./certifiedDevices";
import { useMissingInput } from "./inputDevices";
import { useSilentInput } from "./inputSignal";
import { pictureConnection, useLiveVoice } from "./liveVoice";
import { useAudio } from "./media";
import "./inputNotice.css";

const errors = "https://support.discord.com/hc/articles/30952914470807";
const useDismissed = create<{ missing?: boolean; silence?: boolean; camera?: object }>(() => ({}));
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => useDismissed.setState({}, true));

function DismissWarning({ close }: { close(): void }) {
  const [disable, setDisable] = useState(false);
  return <Modal title={t("zQ1+Jw")} subtitle={t("K1gWXn")} className="silenceWarningDialog" onClose={close} footer={<>
    <Checkbox checked={disable} labelType="secondary" onChange={setDisable}>{t("XAiAgD")}</Checkbox>
    <Button onClick={() => {
      if (disable) useAudio.setState({ silenceWarning: false });
      close();
    }}>{t("BddRzS")}</Button>
  </>} />;
}

interface BannerProps {
  message: string;
  code?: string;
  fragment?: string;
  action?: string;
  section?: string;
  dismiss?(): void;
}

function Banner({ message, code, fragment, action, section, dismiss }: BannerProps) {
  const modern = useExperimentBucket("2026-11-mana-global-banner") === 1;
  const href = modern && fragment ? `${errors}#${fragment}` : errors;
  return <Notice kind="critical" message={message} link={code ? { text: t("ejOT95", { errorCode: code }), href } : undefined}
    action={action ? { text: action, onClick: () => openSettings(section) } : undefined}
    legacyLink={action ? undefined : { text: t("RYKKox"), href: "https://support.discord.com/hc/articles/214925018" }} onDismiss={dismiss} />;
}

function CallNotice({ children, confirm }: { children: ReactNode; confirm(): void }) {
  const dismissed = useDismissed();
  const missing = useMissingInput(s => s.source);
  const silence = useSilentInput(s => s.source);
  const call = useLiveVoice(s => s.call);
  const failure = useLiveVoice(s => s.backgroundFailure);
  const pushToTalk = useAudio(s => s.pushToTalk);
  const binding = useKeybinds(bindings => bindings.some(isTalkBinding));
  const enabled = useAudio(s => s.silenceWarning && !s.deafened && !(call?.stageMuted ?? s.muted));
  const hardware = useHardwareMute();
  useUserStore(s => s.authSession);
  if (!call || !pictureConnection(call.channelId)) return children;
  if (!dismissed.missing && missing?.channelId === call.channelId && (!call.stageId || call.canSpeak)) {
    return <Banner key="missing" message={t("o3zuYz")} code="3001" fragment="h_01JQCD37F21MP7SMR3KWHXY16F"
      dismiss={() => useDismissed.setState({ missing: true })} />;
  }
  if (!dismissed.silence && enabled && silence?.channelId === call.channelId && !pushToTalk && call.canSpeak && call.canHear && !call.requiresPTT) {
    return <Banner key="silent" message={t("dNAJ18")} code="3002" fragment="h_01JQCD37F2V8QN86M99QSF9RGN"
      action={t("I6YlB4")} section="voice-video" dismiss={() => { useDismissed.setState({ silence: true }); confirm(); }} />;
  }
  if (failure && dismissed.camera !== failure) {
    return <Banner key="background" message={t("Up0ApK")} code="2016" action={t("kRwxfi")} section="camera"
      dismiss={() => useDismissed.setState({ camera: failure })} />;
  }
  if (pushToTalk && !binding) return <Banner key="keybind" message={t("lQiCJ6")} action={t("UgQN+9")} section="input-mode" />;
  if (hardware) return <Notice key="hardware" kind="critical" message={tx("qoDex7", { vendorName: hardware.vendor.name, modelName: hardware.model.name })}
    link={hardware.model.url ? { text: t("Yl/Riu"), href: hardware.model.url } : undefined} onDismiss={() => useAudio.setState({ hardwareMuteNotice: false })} />;
  return children;
}

export function InputNotice({ children }: { children: ReactNode }) {
  const [confirm, setConfirm] = useState(false);
  return <>
    <CallNotice confirm={() => setConfirm(true)}>{children}</CallNotice>
    {confirm && <DismissWarning close={() => setConfirm(false)} />}
  </>;
}
