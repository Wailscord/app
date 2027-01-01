import { useEffect, useState } from "react";
import { Button, ContextMenu, Modal, Tooltip, type MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { PhoneHangUpIcon } from "@/icons";
import { useAccess } from "@/stores/channelAccess";
import { useGuildEvents } from "@/stores/events";
import { useVoiceStatesForChannel } from "@/stores/voiceState";
import { useCallControl } from "./callShortcuts";
import type { LiveCall } from "./liveVoice";
import { TrayButton } from "./TrayButton";
import { canConfirmDisconnect, confirmDisconnect, requestDisconnect, type DisconnectPrompt } from "./voiceDisconnect";
import { useStage } from "@/stores/stage";

function DisconnectModal({ prompt, close }: { prompt: DisconnectPrompt; close(): void }) {
  const [busy, setBusy] = useState(false);
  const stage = "stage" in prompt;
  useGuildEvents(stage ? prompt.stage.guild_id : prompt.event.guild_id);
  useStage(prompt.call.channelId);
  useVoiceStatesForChannel(prompt.call.channelId);
  const valid = useAccess(() => canConfirmDisconnect(prompt));
  useEffect(() => { if (!valid) close(); }, [valid, close]);
  if (!valid) return null;

  async function choose(end: boolean) {
    setBusy(true);
    try {
      await confirmDisconnect(prompt, end);
      close();
    } catch (error) {
      if (canConfirmDisconnect(prompt)) showToast(error instanceof Error ? error.message : t("+gWbn7"), { kind: "error" });
      setBusy(false);
    }
  }

  return <Modal title={t(stage ? "pADdJu" : "4Ao8LC")} subtitle={t(stage ? "mT7jwN" : "0I0B8f")}
    size="small" onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => void choose(false)}>{t(stage ? "xTwqz2" : "P60OAX")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void choose(true)}>{t(stage ? "sBP/1s" : "mjB9pd")}</Button>
  </>} />;
}

interface HangupMenu {
  label: string;
  items: MenuEntry[];
}

export function hangupMenu({ label, items }: HangupMenu) {
  return { label, render: (close: () => void) => <ContextMenu inline aria-label={label} onClose={close} items={items} /> };
}

export function DisconnectControl({ call, sidebar = false, menu }: { call: LiveCall; sidebar?: boolean; menu?: HangupMenu }) {
  const [prompt, setPrompt] = useState<DisconnectPrompt>();
  const disconnect = () => setPrompt(requestDisconnect(call));
  useCallControl("disconnectVoice", disconnect);
  const label = t(call.stageId ? "SMKyih" : "6vrfgt");
  return <>
    {sidebar ? <Tooltip text={label}>
      <button type="button" className="pbtn_button pbtn_enabled voiceDisconnect wc-focus-ring" aria-label={label} onClick={disconnect}>
        <PhoneHangUpIcon size="refresh_sm" />
      </button>
    </Tooltip> : <TrayButton icon={PhoneHangUpIcon} color="disconnect" label={label} onClick={disconnect} menu={menu && hangupMenu(menu)} />}
    {prompt && <DisconnectModal prompt={prompt} close={() => setPrompt((current) => current === prompt ? undefined : current)} />}
  </>;
}
