import { useEffect, useLayoutEffect, useState } from "react";
import { Anchor, Button, Heading, Modal, RadioGroup, Spinner, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { PlaystationNeutralIcon, XboxNeutralIcon } from "@/icons";
import { t } from "@/i18n";
import { openAlert } from "./alert";
import { loadConsoleDevices, selectConsoleDevice, transferToPlayStation, useConsole } from "@/stores/gameConsole";
import { DiscoveryContent, dismissDiscoveryContent, isDiscoveryContentDismissed } from "@/stores/discovery";
import { getGuild } from "@/stores/guild";
import { assetURL } from "@/utils/cdn";
import { QRCode } from "@/screens/Login/QRCode";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { useAudio } from "@/views/audio/media";
import "./consoleTransfer.css";

export function warnPushToTalk(platform: string) {
  const id = DiscoveryContent.CONSOLE_PTT_DISABLE_ALERT;
  if (!useAudio.getState().pushToTalk || isDiscoveryContentDismissed(id)) return;
  void dismissDiscoveryContent(id).catch((error: unknown) => console.error("[console] dismissal failed", error));
  openAlert({ title: t(platform === "xbox" ? "bVZ7vy" : "6iqUsf"), body: t("bL21zs") });
}

function handoffURL(channel: Channel, muted: boolean, deafened: boolean) {
  const query = new URLSearchParams({
    channelid: channel.id, guildid: channel.guild_id ?? "0", channelname: channel.name ?? "",
    guildname: getGuild(channel.guild_id)?.name ?? t("LJpTRF"), muted: String(muted || deafened), deafened: String(deafened),
  });
  return `https://discord.com/api/v9/consoles/xbox-handoff?${query}`;
}

function Step({ number, text }: { number: number; text: string }) {
  return <div className="consoleTransferStep">
    <Text className="consoleTransferStepNumber" variant="body-xs/medium">{number}</Text>
    <Text variant="body-sm/medium">{text}</Text>
  </div>;
}

export function XboxTransfer({ channel, close }: { channel: Channel; close(): void }) {
  const muted = useAudio((state) => state.muted), deafened = useAudio((state) => state.deafened);
  const connected = useConsole((state) => !!state.remote);
  useLayoutEffect(() => { if (connected) close(); }, [connected, close]);
  return <Modal title={t("f+Aijq")} subtitle={t("mYFmDY")} onClose={close}>
    <div className="consoleCard">
      <div className="consoleCardText">
        <div className="consoleCardTitle"><XboxNeutralIcon size="sm" color="var(--white)" className="consoleCardIcon" />
          <Heading level={3} variant="heading-md/semibold">{t("ZNlYbK")}</Heading></div>
        <Step number={1} text={t("dDtkl9")} />
        <Step number={2} text={t("IWuXjC")} />
        <Text variant="body-xs/normal"><Anchor className="consoleLearnMore" href="https://support.discord.com/hc/articles/360003953831">{t("hvVgAZ")}</Anchor></Text>
      </div>
      <div className="consoleCode"><QRCode url={handoffURL(channel, muted, deafened)} size={120} overlay={false} /></div>
    </div>
  </Modal>;
}

export function PlayStationTransfer({ channel, close }: { channel: Channel; close(): void }) {
  const devices = useConsole((state) => state.devices), last = useConsole((state) => state.lastDevice);
  const waiting = useConsole((state) => !!state.awaiting), connected = useConsole((state) => !!state.remote);
  const [loading, setLoading] = useState(true), [sending, setSending] = useState(false);
  const [choice, setChoice] = useState<string>();
  useEffect(() => {
    let live = true;
    loadConsoleDevices().catch((error: unknown) => console.error("[console] devices failed", error)).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);
  useLayoutEffect(() => { if (connected) close(); }, [connected, close]);
  const selected = choice ?? (devices?.length === 1 ? devices[0].id : last);
  async function transfer() {
    const device = devices?.find(({ id }) => id === selected);
    if (!device) return;
    setSending(true);
    try { await transferToPlayStation(channel, device.id, useLiveVoice.getState().call?.channelId === channel.id); }
    catch { openAlert({ title: t("QL1y93"), body: t("6ZyNH/", { deviceName: device.name }) }); }
    setSending(false);
  }
  if (loading) return <Modal title={t("+d9SH8")} onClose={close}><div className="consoleLoading"><Spinner /></div></Modal>;
  if (!devices?.length) return <Modal title={t("OkJf1e")} subtitle={t("of/l5Z")} onClose={close}>
    <div className="consoleEmpty"><img src={assetURL("2a4eb770bd5005dd.svg")} width={189} height={177} alt="" /></div>
  </Modal>;
  return <Modal title={t("+d9SH8")} subtitle={t("5DtaWg")} onClose={close}
    footer={<Button submitting={sending || waiting} disabled={!selected} onClick={() => void transfer()}>{t("FJR4bD")}</Button>}>
    <RadioGroup aria-label={t("5DtaWg")} value={selected ?? null} onChange={(id) => { setChoice(id); selectConsoleDevice(id); }}
      options={devices.map(({ id, name }) => ({ value: id, label: name, icon: PlaystationNeutralIcon }))} />
    <Text variant="body-sm/normal" color="text-subtle" className="consoleHelp">{t("dI4HFq")}</Text>
  </Modal>;
}
