import { useEffect, useRef, useState } from "react";
import { Button, ContextMenu, Modal, Popout, RadioGroup, Select, Text, Tooltip, type MenuEntry } from "@/components/common";
import { t, tx } from "@/i18n";
import { BellSlashIcon, HeadphonesIcon, HeadphonesSlashIcon, MicrophoneIcon, MicrophoneSlashIcon, MoreHorizontalIcon, XSmallIcon } from "@/icons";
import { useChannel } from "@/stores";
import { useExperimentBucket } from "@/stores/experiments";
import { getRolePreview, useRolePreview } from "@/stores/rolePreview";
import { useUserStore } from "@/stores/user";
import { refreshed } from "@/stores/copyRefresh";
import { hidePersonalInformation, useStreamerMode } from "../settings/streamerMode";
import { setDeviceSuggestions, useDeviceSuggestions, watchDeviceSuggestions, type DeviceOffer, type SwitchMode } from "./deviceSuggestions";
import { pictureConnection } from "./liveVoice";

function mode(device: DeviceOffer["devices"][number]): SwitchMode {
  return device.audioinput ? device.audiooutput ? "both" : "audioinput" : "audiooutput";
}

function DeviceDialog({ offer }: { offer: DeviceOffer }) {
  const [device] = offer.devices;
  const kind = mode(device);
  const [choice, setChoice] = useState(kind);
  const subtitle = tx(kind === "both" ? "Z7XQcr" : device.audioinput ? "stSaRi" : "jyhYp1", { name: device.name });
  return <Modal title={t("AbnGI5")} subtitle={subtitle} className="deviceDialog" onClose={offer.dismiss}
    footer={<>
      <button type="button" className="deviceDialogIgnore wc-focus-ring body-sm/medium" onClick={() => offer.ignore(device)}>{t("cwS3E6", { device: device.name })}</button>
      <div className="deviceDialogActions">
        <Button variant="secondary" onClick={offer.dismiss}>{t("vPBgq7")}</Button>
        <Button onClick={e => { if (e.isTrusted) void offer.select(device, choice); }}>{t("ydkoDT")}</Button>
      </div>
    </>}>
    {kind === "both" && <RadioGroup aria-label={t("ydkoDT")} value={choice} onChange={(v: SwitchMode) => setChoice(v)} options={[
      { value: "both", label: t("vhxqwT") }, { value: "audioinput", label: t(refreshed("Kqs9+J", "QEdfps")) }, { value: "audiooutput", label: t(refreshed("GGlM3e", "N3MRN+")) },
    ]} />}
  </Modal>;
}

function DevicePanel({ offer }: { offer: DeviceOffer }) {
  const [selected, setSelected] = useState<string>();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [menu, setMenu] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const countdown = useRef<Animation | undefined>(undefined);
  useEffect(() => {
    if (!bar.current) return;
    const timer = bar.current.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: 60_000, fill: "forwards" });
    countdown.current = timer;
    timer.onfinish = offer.dismiss;
    return () => { timer.onfinish = null; timer.cancel(); };
  }, [offer]);
  useEffect(() => {
    if (hover || focus || menu) countdown.current?.pause();
    else countdown.current?.play();
  }, [hover, focus, menu, offer]);

  const { devices } = offer;
  const device = devices.find(d => d.name === selected) ?? devices[0];
  const kind = mode(device);
  const prompt = devices.length > 1 ? t("okaenw") : tx(kind === "both" ? "EUsbHW" : device.audioinput ? "PAYExK" : "aljl4r", { deviceName: device.name });
  const items: MenuEntry[] = [];
  if (kind === "both") items.push(
    { type: "item", id: "input", label: t(refreshed("Kqs9+J", "QEdfps")), icon: MicrophoneIcon, action: e => { if (e?.isTrusted) void offer.select(device, "audioinput"); } },
    { type: "item", id: "output", label: t(refreshed("GGlM3e", "N3MRN+")), icon: HeadphonesIcon, action: e => { if (e?.isTrusted) void offer.select(device, "audiooutput"); } },
    { type: "separator" },
  );
  items.push(
    { type: "item", id: "ignore", color: "danger", label: t("cwS3E6", { device: device.name }), icon: device.audioinput ? MicrophoneSlashIcon : HeadphonesSlashIcon, action: () => offer.ignore(device) },
    { type: "item", id: "never-show", color: "danger", label: t("5E9SB9"), icon: BellSlashIcon, action: () => setDeviceSuggestions(false) },
  );
  return <section className="devicePrompt" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}>
    <div className="devicePromptHeader">
      <Text role="status" variant="body-sm/medium" color="text-strong" lineClamp={2}>{prompt}</Text>
      <button className="wc-focus-ring" type="button" aria-label={t("I9iaw+")} onClick={offer.dismiss}><XSmallIcon size="xs" /></button>
    </div>
    {devices.length > 1 && <Select className="deviceSelect" position="top" aria-label={t("a60/Fx")} value={device.name}
      options={devices.map(d => ({ value: d.name, label: d.name }))} onChange={setSelected} />}
    <div className="devicePromptButtons">
      <Button size="small" onClick={e => { if (e.isTrusted) void offer.select(device, kind); }}>{t(kind === "both" ? "RJttRt" : device.audioinput ? "VLKyL8" : "Jat8cd")}</Button>
      <Popout position="top" align="right" onRequestOpen={() => setMenu(true)} onRequestClose={() => setMenu(false)}
        renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("DEoVWZ")} onClose={closePopout} items={items} />}>
        <div><Tooltip text={t("PdRCRg")}><Button variant="secondary" size="small" icon={MoreHorizontalIcon} aria-haspopup="menu" aria-label={t("PdRCRg")} /></Tooltip></div>
      </Popout>
    </div>
    <div ref={bar} className="devicePromptTime" />
  </section>;
}

function hidden(s: ReturnType<typeof useStreamerMode.getState>) {
  return hidePersonalInformation(s) || (s.enabled && s.disableNotifications);
}

export function DeviceSuggestions({ channelId }: { channelId: string }) {
  const guildId = useChannel(channelId)?.guild_id;
  const preview = useRolePreview(guildId);
  const disabled = useDeviceSuggestions(s => s.neverShowModal);
  const privateMode = useStreamerMode(hidden);
  useUserStore(s => s.authSession);
  const connection = pictureConnection(channelId);
  const inline = useExperimentBucket("2026-07-unobtrusive-device-suggestions") === 1;
  if (disabled || privateMode || preview || !connection || !navigator.mediaDevices?.enumerateDevices) return null;
  return <ConnectedSuggestion key={`${connection}:${inline}`} {...{ connection, channelId, guildId, inline }} />;
}

function ConnectedSuggestion({ connection, channelId, guildId, inline }: { connection: string; channelId: string; guildId?: string | null; inline: boolean }) {
  const [offer, setOffer] = useState<DeviceOffer>();
  useEffect(() => watchDeviceSuggestions(navigator.mediaDevices, inline,
    () => connection === pictureConnection(channelId) && !getRolePreview(guildId) && !hidden(useStreamerMode.getState()), setOffer),
  [connection, channelId, guildId, inline]);
  if (!offer) return null;
  const device = offer.devices[0];
  return inline ? <DevicePanel offer={offer} /> : <DeviceDialog key={`${device.audioinput}:${device.audiooutput}`} offer={offer} />;
}
