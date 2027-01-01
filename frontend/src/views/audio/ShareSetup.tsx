import { useState } from "react";
import { Anchor, Button, ContextMenu, Heading, Modal, Popout, TabBar, Text, type MenuEntry } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { LockIcon, NitroWheelIcon, SettingsIcon, VoiceXIcon } from "@/icons";
import type { ScreenQuality } from "@/platform/types";
import type { Channel } from "@/discord/types";
import { getCurrentUserId, useGuild } from "@/stores";
import { setting } from "@/stores/userSettings";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openStreamQualityUpsell } from "@/views/nitroSubscription/upsells";
import { saveSetting } from "@/views/settings/prefs";
import { CaptureDeviceFields, type CaptureDevice } from "./CaptureDevice";
import { useLiveVoice } from "./liveVoice";
import { ScreenPerk, allowedQuality, frameRates, lastScreenChoice, resolutions, screenQuality, standardQuality, type CustomQuality, type ScreenChoice, type ScreenPreset } from "./screenQuality";
import guide from "./pickerGuide.svg";
import { chooseScreenSource, stopSharing } from "./shareScreen";
import "./shareSetup.css";

const notifyPath = ["notifications", "notifyFriendsOnGoLive"];
const notifySaved = () => setting(...notifyPath) === true;

const presets: Record<ScreenPreset, { name: MessageKey; summary: MessageKey; detail: MessageKey }> = {
  gaming: { name: "G+k1q2", summary: "MuHUFe", detail: "G5O1Mz" },
  documents: { name: "rCa/jL", summary: "y0JuYR", detail: "8tcFL5" },
};

export function resolutionLabel(value: number) {
  return value === 0 ? t("XjXqzh") : t("TEOC0I", { resolution: value });
}

function useNotifyChoice(guildId: string | undefined): boolean {
  const members = useGuild(guildId)?.member_count;
  return members == null || (members > 30 && members <= 50);
}

function nitroLabel(label: string, marked: boolean) {
  return marked ? <span className="shareNitroOption">{label}<NitroWheelIcon size="xs" color="var(--guild-boosting-pink)" aria-label={t("ZCsqqJ")} /></span> : label;
}

interface Options {
  choice: ScreenChoice;
  setChoice(choice: ScreenChoice): void;
  sound: boolean;
  setSound(sound: boolean): void;
  notify: boolean;
  setNotify(notify: boolean): void;
  canNotify: boolean;
  device: boolean;
}

function customItems({ resolution, fps }: CustomQuality, perks: number, setChoice: Options["setChoice"]): MenuEntry[] {
  const pick = (quality: CustomQuality) => () => {
    if (allowedQuality(quality, perks)) setChoice(quality);
    else openStreamQualityUpsell();
  };
  return [{ type: "separator" },
    { type: "item", id: "resolution", label: t("IG5n0X"), children: resolutions.map((value) => ({ type: "radio", id: `stream-option-resolution-${value}`,
      label: nitroLabel(resolutionLabel(value), value !== 720), checked: resolution === value, action: pick({ resolution: value, fps }) })) },
    { type: "item", id: "frame-rate", label: t("SkkeIt"), children: frameRates.map((value) => ({ type: "radio", id: `stream-option-frame-rate-${value}`,
      label: nitroLabel(t("bW+JCW", { value }), value === 60), checked: fps === value, action: pick({ resolution, fps: value }) })) }];
}

function ShareMenu({ choice, setChoice, sound, setSound, notify, setNotify, canNotify, device, close }: Options & { close(): void }) {
  const canSpeak = useLiveVoice((s) => s.call?.canSpeak);
  const perks = useLiveVoice((s) => s.call?.screenPerks ?? 0);
  const custom = typeof choice === "object" && allowedQuality(choice, perks) ? choice : standardQuality;
  const modes = (device ? ["gaming"] : ["gaming", "documents"]) as ScreenPreset[];
  const items: MenuEntry[] = [{ type: "group", label: t("P2pjmy"), items: [
    ...modes.map((mode): MenuEntry => {
      const { resolution, fps } = screenQuality(mode, perks);
      return { type: "radio", id: `stream-preset-${mode}`, label: t(presets[mode].name), checked: choice === mode, action: () => setChoice(mode),
        subtext: t(presets[mode].detail, { resolution: resolutionLabel(resolution), frameRate: fps }) };
    }),
    { type: "radio", id: "stream-preset-custom", label: t("+eOtrD"), checked: typeof choice === "object", action: () => setChoice(custom) },
  ] }];
  if (typeof choice === "object") items.push(...customItems(custom, perks, setChoice));
  items.push({ type: "separator" }, { type: "checkbox", id: "stream-option-mute", label: t("b0+Irf"), checked: !sound, disabled: !canSpeak,
    subtext: canSpeak ? `${device ? "" : "Your device may include sound from other apps. "}Muting your mic leaves stream audio on.` : t("etJjgW"),
    action: () => setSound(!sound) });
  if (canNotify) items.push({ type: "item", id: "advanced-items", label: t("eYyK1v"), children: [
    { type: "checkbox", id: "stream-option-notify", label: t("SiHtXy"), checked: notify, action: () => setNotify(!notify) }] });
  return <ContextMenu inline aria-label={t("+1H47t")} items={items} onClose={close} />;
}

function Summary({ choice, quality, sound }: { choice: ScreenChoice; quality: ScreenQuality; sound: boolean }) {
  const preset = typeof choice === "string" ? presets[choice] : undefined;
  const details = [preset && t(preset.summary), resolutionLabel(quality.resolution), `${quality.fps}fps`].filter((text) => text != null);
  return <div className="shareSummary">
    <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{t(preset?.name ?? "+eOtrD")}</Text>
    <Text className="shareSummaryDetail" variant="body-xs/medium" color="text-muted">
      {details.map((text) => <span key={text}>{text}</span>)}
      {!sound && <span className="shareMuted"><VoiceXIcon size="xxs" color="var(--red-400)" />{t("FzMGWR")}</span>}
    </Text>
  </div>;
}

function NitroRibbon({ open }: { open(): void }) {
  return <div className="shareNitro">
    <Text variant="body-xs/normal" color="text-overlay-light"><LockIcon size="xxs" /><span>{tx("sLJ3EV", {
      $link: (children, key) => <Anchor key={key} onClick={open}>{children}</Anchor> })}</span></Text>
    <button type="button" className="shareNitroButton body-sm/medium wc-focus-ring" onClick={open}><NitroWheelIcon size="xs" color="var(--premium-tier-2-purple-for-gradients)" />
      <span>{t("pj0XBN")}</span></button>
  </div>;
}

export function ShareSetup({ channel, destination }: { channel: Channel | undefined; destination: string }) {
  const canNotify = useNotifyChoice(channel?.guild_id);
  const canSpeak = !!useLiveVoice((s) => s.call?.canSpeak);
  const perks = useLiveVoice((s) => s.call?.screenPerks ?? 0);
  const [notify, setNotify] = useState(notifySaved);
  const [wanted, setSound] = useState(false);
  const [device, setDevice] = useState<CaptureDevice>();
  const [saved, setChoice] = useState<ScreenChoice>(() => {
    const account = getCurrentUserId();
    return account ? lastScreenChoice(account) : "gaming";
  });
  const choice = device && saved === "documents" ? "gaming" : saved;
  const quality = typeof choice === "string" ? screenQuality(choice, perks) : allowedQuality(choice, perks) ? choice : standardQuality;
  const sound = canSpeak && wanted;
  const action = t(device ? "5AyH/p" : "FiBjwU");
  const upgrade = () => { stopSharing(); openNitroPurchase(); };
  const free = !(perks & ScreenPerk.HD);
  return <Modal aria-label={t("XyYoFc")} size="dynamic" className="shareSetup" onClosing={() => { stopSharing(); return false; }} onClose={stopSharing}
    footerInput={<Summary choice={choice} quality={quality} sound={sound} />} footer={<>
      {free && <TabBar className="shareTabs shareQuality" aria-label={t("ytAD9d")} selected="sd" onSelect={(id) => { if (id === "hd") openStreamQualityUpsell(); }}
        items={[{ id: "sd", label: "SD" }, { id: "hd", label: "HD" }]} />}
      <Button onClick={(event) => {
        if (!event.isTrusted || document.hidden) return;
        if (notify !== notifySaved()) saveSetting(notifyPath, notify);
        chooseScreenSource(sound, choice, device);
      }}>{action}</Button>
      <Popout position="top" align="right" renderPopout={({ closePopout }) => <ShareMenu close={closePopout} choice={choice} setChoice={setChoice} sound={sound}
        setSound={setSound} notify={notify} setNotify={setNotify} canNotify={canNotify} device={!!device} />}>
        <Button variant="secondary" icon={SettingsIcon} aria-label={t("+1H47t")} aria-haspopup="menu" />
      </Popout>
      {free && <NitroRibbon open={upgrade} />}
    </>}>
    <TabBar className="shareTabs" aria-label={t("XyYoFc")} selected={device ? "camera" : "window"}
      onSelect={(id) => setDevice(id === "camera" ? { video: "", audio: "" } : undefined)}
      items={[{ id: "window", label: t("tHoi7u") }, { id: "camera", label: t("MhJ43A") }]} />
    <div className="shareSource">
      {device ? <CaptureDeviceFields device={device} change={setDevice} /> : <>
        <Heading variant="heading-lg/semibold" color="text-default">{t("XyYoFc")}</Heading>
        <Text variant="body-sm/medium" color="text-subtle">{t("sbbPhW", { buttonName: action })}</Text>
      </>}
      <Text variant="body-sm/normal" color="text-muted">{t("MR7/kg")}: <bdi>{destination}</bdi></Text>
      {!device && <img className="shareGuide" src={guide} width={392} height={254} alt="" draggable={false} />}
    </div>
  </Modal>;
}
