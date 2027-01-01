import { matchSorter } from "match-sorter";
import { Field, Text, useFieldIds } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { t, useLocale, type MessageKey } from "@/i18n";
import { assetURL } from "@/utils";
import { refreshed } from "@/stores/copyRefresh";
import { setGameMode, useGameMode, useGameModeSetting } from "@/stores/gameMode";
import { DiscordLabs, useDiscordLabs } from "./DiscordLabs";
import { DefaultKeybinds } from "./DefaultKeybinds";
import { CustomKeybinds } from "./Keybinds";
import { Category, Panel, SettingRow, ToggleSetting } from "./ui";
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

const flagIcon = (flag: string) => <img src={assetURL(flag)} className="settingsLocaleFlag" alt="" />;

const findLocales = (query: string) => matchSorter(locales, query, { keys: ["name"], ...(query ? {} : { sorter: (items) => items }) })
  .map(({ code, name, label, flag }) => ({
    value: code, label: <span lang={code}>{name}</span>, prefix: flagIcon(flag),
    suffix: <Text tag="span" variant="body-sm/normal">{t(label as MessageKey)}</Text>,
  }));

export function LanguagePage() {
  const locale = useLocale();
  const ids = useFieldIds();
  return <Panel><Category>
    <SettingRow title={t("mx+sp7")}>
      <Field ids={ids} label={t("mx+sp7")} description={t("rTPlcq")}>
        <SearchableSelect label={t("mx+sp7")} value={locale} text={locales.find(({ code }) => code === locale)?.name ?? ""} options={findLocales}
          onChange={(code) => saveSetting(["localization", "locale"], code)} />
      </Field>
    </SettingRow>
    <ProtoRadio path={["appearance", "timestampHourCycle"]} title={t("dyamEI")} fallback="AUTO" options={[{ value: "AUTO", label: t("FMWYvb") }, { value: "H12", label: t("p8NOwi") }, { value: "H23", label: t("+o/sOo") }]} />
  </Category></Panel>;
}

export function SystemPage() {
  const gameMode = useGameModeSetting();
  const gameModeOn = useGameMode((state) => state.enabled !== false);
  const labs = useDiscordLabs();
  return <Panel>
    <StartupSettings />
    <CustomKeybinds />
    <DefaultKeybinds />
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
