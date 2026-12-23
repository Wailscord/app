import { useEffect, useState } from "react";
import { Button, ContextMenu, Modal, Popout, Tooltip, type MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, PhoneHangUpIcon } from "@/icons";
import { useAccess } from "@/stores/channelAccess";
import { useGuildEvents } from "@/stores/events";
import { useVoiceStatesForChannel } from "@/stores/voiceState";
import { useCallControl } from "./callShortcuts";
import type { LiveCall } from "./liveVoice";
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

interface EndMenu {
  label: string;
  item: MenuEntry;
}

function EndCallMenu({ label, item }: EndMenu) {
  return <Popout position="top" spacing={16} animation="fade" renderPopout={({ closePopout }) =>
    <ContextMenu inline aria-label={label} onClose={closePopout} items={[item]} />}>
    <button type="button" className="wc-focus-ring callHangup callHangupMenu" aria-label={label} aria-haspopup="menu"><ChevronSmallDownIcon size="xs" /></button>
  </Popout>;
}

export function DisconnectControl({ call, sidebar = false, audience, end }: {
  call: LiveCall; sidebar?: boolean; audience?: boolean; end?: EndMenu;
}) {
  const [prompt, setPrompt] = useState<DisconnectPrompt>();
  const disconnect = () => setPrompt(requestDisconnect(call));
  useCallControl("disconnectVoice", disconnect);
  const label = t(sidebar ? call.stageId ? "SMKyih" : "6vrfgt" : !call.stageId ? "ppppRJ" : audience ? "SMKyih" : "c6qKwr");
  return <>
    <Tooltip text={label}>
      <button type="button" className={sidebar ? "pbtn_button pbtn_enabled voiceDisconnect wc-focus-ring" : "wc-focus-ring callHangup"}
        aria-label={label} onClick={disconnect}>
        <PhoneHangUpIcon size="refresh_sm" />
      </button>
    </Tooltip>
    {end && <EndCallMenu {...end} />}
    {prompt && <DisconnectModal prompt={prompt} close={() => setPrompt((current) => current === prompt ? undefined : current)} />}
  </>;
}
