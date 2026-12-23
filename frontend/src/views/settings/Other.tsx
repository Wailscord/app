import { KeyCombo, Text } from "@/components/common";
import { t, useLocale, type MessageKey } from "@/i18n";
import { availablePresets, tabShortcuts } from "@/keybinds";
import { useChannelTabs } from "@/router/channelTabs";
import { assetURL } from "@/utils";
import { refreshed } from "@/stores/copyRefresh";
import { setGameMode, useGameMode, useGameModeSetting } from "@/stores/gameMode";
import { DiscordLabs, useDiscordLabs } from "./DiscordLabs";
import { CustomKeybinds } from "./Keybinds";
import { Category, Panel, ControlItem, FieldSet, ToggleSetting } from "./ui";
import { ProtoRadio } from "./controls";
import { saveSetting } from "./prefs";
import locales from "./locales.json";
import "./other.css";
import { useDevices, DeviceField, Volume } from "../audio/Devices";
import { InputMode } from "../audio/InputMode";
import { MicTest, CameraTest } from "../audio/Previews";
import { SoundboardVolume, SoundmojiVolume } from "../audio/SoundboardVolume";
import { useSoundmojiRendering } from "../expression/soundmoji";
import { EntranceSounds } from "../audio/EntranceSounds.tsx";
import { AdvancedStreaming, DrawingSetting, StreamPreviewSetting } from "../audio/StreamAudioSettings";
import { changeRoomView, useLivingRooms, useRoomView } from "../audio/living/layout";
import { VoiceAdvanced } from "../audio/VoiceAdvanced";
import { SoundSettings } from "./SoundSettings";
import { StartupSettings } from "./StartupSettings";

export function LanguagePage() {
  const locale = useLocale();
  return <Panel><Category>
    <FieldSet title={t("mx+sp7")} subtitle={t("rTPlcq")}>
      <div className="settingsLocaleList" role="radiogroup" aria-label={t("IHMsPn")}>
        {locales.map(({ code, name, label, flag }) => <label key={code} className="settingsLocaleRow">
          <input className="hiddenVisually" type="radio" name="locale" value={code}
            checked={locale === code} onChange={() => saveSetting(["localization", "locale"], code)} />
          <img src={assetURL(flag)} className="settingsFlagImage" alt="" />
          <Text tag="span" lang={code} variant="body-md/normal" color="text-strong">{name}</Text>
          <Text tag="span" variant="body-sm/normal" color="text-muted" className="settingsLocaleName">{t(label as MessageKey)}</Text>
          <span className="settingsLocaleRadio" />
        </label>)}
      </div>
    </FieldSet>
    <ProtoRadio path={["appearance", "timestampHourCycle"]} title={t("dyamEI")} fallback="AUTO" options={[{ value: "AUTO", label: t("FMWYvb") }, { value: "H12", label: t("p8NOwi") }, { value: "H23", label: t("+o/sOo") }]} />
  </Category></Panel>;
}

export function SystemPage() {
  const tabs = useChannelTabs((s) => !!s.treatment);
  const gameMode = useGameModeSetting();
  const gameModeOn = useGameMode((state) => state.enabled !== false);
  const labs = useDiscordLabs();
  return <Panel>
    <StartupSettings />
    <CustomKeybinds />
    <Category title={t("Lz5KHI")} id="default-keybinds">
      {availablePresets(tabs).map(({ value, label, shortcut }) => <ControlItem key={value} title={label} trailing={<KeyCombo shortcut={shortcut} />} />)}
      {tabs && tabShortcuts.map((item) => <ControlItem key={item.value} title={t(item.label)}
        trailing={<><KeyCombo shortcut={item.shortcut} />{"reverse" in item && <KeyCombo shortcut={item.reverse} />}</>} />)}
    </Category>
    {gameMode && <Category title={t("QG0axY")} id="game-mode">
      <ToggleSetting title={t("rea2Ar")} subtitle={t("DwBO0x")} value={gameModeOn} onChange={setGameMode} />
    </Category>}
    {labs && <DiscordLabs />}
  </Panel>;
}

export function VoicePage() {
  const inventory = useDevices();
  const soundmoji = useSoundmojiRendering();
  const rooms = useLivingRooms();
  const { account, remember } = useRoomView();
  return <Panel>
    <Category title={t("K3lovD")} id="voice">
      <div className="settingsSplit audioColumns">
        <DeviceField kind="audioinput" inventory={inventory} />
        <DeviceField kind="audiooutput" inventory={inventory} />
      </div>
      <div className="settingsSplit audioColumns">
        <Volume kind="audioinput" />
        <Volume kind="audiooutput" />
      </div>
      <MicTest refresh={inventory.refresh} />
    </Category>
    <Category title={t(refreshed("pS+K2L", "oAzgfO"))} id="input-mode">
      <InputMode />
    </Category>
    <Category title={t("uje3P9")} id="camera">
      <CameraTest inventory={inventory} />
    </Category>
    <Category title={t("KDdjou")} id="streaming">
      <StreamPreviewSetting />
      <DrawingSetting />
      {typeof AudioWorkletNode !== "undefined" && <AdvancedStreaming />}
    </Category>
    <SoundSettings voice />
    <Category title={t("ABjMWI")} id="soundboard">
      <SoundboardVolume />
      {soundmoji && <SoundmojiVolume />}
      <EntranceSounds />
    </Category>
    {rooms && <Category title={t("wRLmM0")} id="living-room">
      <ToggleSetting title={t("qYzpsI")} subtitle={t("+vMoL1")} value={remember}
        onChange={remember => changeRoomView(account, { remember })} />
    </Category>}
    <VoiceAdvanced />
  </Panel>;
}
