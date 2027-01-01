import { useContext, useEffect, useRef, useState } from "react";
import { Field, Slider, Text, useFieldIds } from "@/components/common";
import { t, tx } from "@/i18n";
import { showToast } from "@/extensions/registry";
import { DiscordService, errorText } from "@/platform/native";
import { isTalkBinding, saveKeybinds, useKeybinds } from "@/keybinds";
import { BuiltInConflict, Recorder } from "../settings/Keybinds";
import { useSettingsNavigation } from "../settings/navigation";
import { setLocalPrefs, useLocalPrefs } from "../settings/prefs";
import { RowQuery, useSettingVisible } from "../settings/search";
import { collapsedSubtitle } from "../settings/collapsed";
import { settingTitle } from "../settings/renamed";
import { Accordion, RadioSetting, SelectSetting, SettingRow, ToggleSetting } from "../settings/ui";
import { setDeviceSuggestions, useDeviceSuggestions } from "./deviceSuggestions";
import { useCurrentUser } from "@/stores/user";
import { AudioSlider } from "./AudioSlider";
import { watchInputLevel } from "./inputLevel";
import { useSpeakingProps } from "./speaking";
import { microphoneSupport, setInputProfile, setPushToTalk, useAudio, type InputProfile } from "./media";

interface ProfileOption {
  value: InputProfile;
  label: string;
  description: string;
  disabled: boolean;
}

export function inputProfiles(pushToTalk: boolean): ProfileOption[] {
  const support = microphoneSupport();
  return [
    { value: "isolation", label: t("cjPbpT"), description: t("CzhvnE"), disabled: !support.voiceIsolation && !support.noiseSuppression },
    { value: "studio", label: t("VZPR0R"), description: t("ZaJksS"), disabled: pushToTalk },
    { value: "custom", label: t("N/PQjv"), description: t("SnBmuY"), disabled: false },
  ];
}

function setPriority(packetPriority: boolean) {
  useAudio.setState({ packetPriority });
  void DiscordService.setVoicePriority(packetPriority).catch((error: unknown) => showToast(errorText(error), { kind: "error" }));
}

function AdvancedVoice() {
  const [expanded, setExpanded] = useState(false);
  const searching = useContext(RowQuery) !== "";
  const suggest = useDeviceSuggestions((s) => !s.neverShowModal);
  const gain = useAudio((s) => s.processing.autoGainControl);
  const priority = useAudio((s) => s.packetPriority);
  const silenceWarning = useAudio(s => s.silenceWarning);
  const warn = useLocalPrefs((s) => !s.disableVoiceChannelChangeAlert);
  const custom = useAudio((s) => s.inputProfile === "custom");
  const showGain = custom && microphoneSupport().autoGainControl;
  const settings = <>
      {showGain && <ToggleSetting title={t("cUMdH0")} subtitle={t("6EjbvA")} value={gain}
        onChange={(autoGainControl) => useAudio.setState(({ processing }) => ({ processing: { ...processing, autoGainControl } }))} />}
      <ToggleSetting title={t("uancuJ")} subtitle={t("I1Eoqq")} value={priority} onChange={setPriority} />
      <ToggleSetting title={t("gF8HJo")} subtitle={t("cfrfyZ")} value={suggest} onChange={setDeviceSuggestions} />
      <ToggleSetting title={t("4rsOPQ")} subtitle={t("jtiiCw")} value={silenceWarning}
        onChange={(silenceWarning) => useAudio.setState({ silenceWarning })} />
      <ToggleSetting title={t("jrWHD3")} subtitle={t("YCCMkJ")} value={warn}
        onChange={(value) => setLocalPrefs({ disableVoiceChannelChangeAlert: !value })} />
    </>;
  return searching ? settings : <Accordion title={t(expanded ? "KHsSWK" : "PPDo5V")} expanded={expanded} onToggle={setExpanded}
    subtitle={collapsedSubtitle([...(showGain ? [t("cUMdH0")] : []), t("uancuJ"), t("gF8HJo"), t("4rsOPQ"), t("jrWHD3")], custom ? 3 : 2)}>{settings}</Accordion>;
}

function SpeakingMeter({ disabled }: { disabled: boolean }) {
  const speaking = useSpeakingProps(useCurrentUser()?.id ?? "") != null && !disabled;
  return <div role="meter" className="audioSpeakingMeter" data-speaking={speaking || undefined} aria-label={t("GByLar")} aria-disabled={disabled || undefined}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={speaking ? 100 : 0} aria-valuetext={t(speaking ? "haLKZ0" : "X2hJL7")} />;
}

function LevelBar() {
  const fill = useRef<HTMLDivElement>(null);
  useEffect(() => watchInputLevel((db) => {
    if (fill.current) fill.current.style.width = `${db + 100}%`;
  }), []);
  return <div className="audioLevel" aria-hidden><div ref={fill} /></div>;
}

function Sensitivity({ disabled }: { disabled: boolean }) {
  const autoThreshold = useAudio((s) => s.autoThreshold);
  const threshold = useAudio((s) => s.threshold);
  if (!useSettingVisible(t("lY6j47"))) return null;
  return <div className="audioSensitivity">
    {autoThreshold ? <SpeakingMeter disabled={disabled} /> : <>
      <Slider aria-label={t("GByLar")} disabled={disabled} min={-100} max={0} value={threshold}
        formatValue={(amount) => `${amount.toFixed(0)}dB`} onChange={(threshold) => useAudio.setState({ threshold })} />
      {!disabled && <LevelBar />}
    </>}
  </div>;
}

function CustomProcessing() {
  const support = microphoneSupport();
  const processing = useAudio((s) => s.processing);
  const autoThreshold = useAudio((s) => s.autoThreshold);
  const pushToTalk = useAudio((s) => s.pushToTalk);
  return <>
    <ToggleSetting title={t("lY6j47")} subtitle={t(autoThreshold ? "JsbzjA" : "MLmyMY")} value={autoThreshold} disabled={pushToTalk}
      onChange={(autoThreshold) => useAudio.setState({ autoThreshold })} />
    <Sensitivity disabled={pushToTalk} />
    {support.noiseSuppression && <SelectSetting title={t("t8Qhib")} subtitle={t("OWKjw5")}
      value={processing.noiseSuppression ? "standard" : "none"}
      options={[{ value: "standard", label: t("qXeYHw") }, { value: "none", label: t("wkYAlz") }]}
      onChange={(choice) => useAudio.setState({ processing: { ...processing, noiseSuppression: choice === "standard" } })} />}
    {support.echoCancellation && <ToggleSetting title={t("iWTwu6")} value={processing.echoCancellation}
      onChange={(echoCancellation) => useAudio.setState({ processing: { ...processing, echoCancellation } })} />}
  </>;
}

function TalkKeybind() {
  const bindings = useKeybinds();
  const index = bindings.findIndex(isTalkBinding);
  const binding = bindings[index];
  const { navigate } = useSettingsNavigation();
  const ids = useFieldIds();
  function record(shortcut: string) {
    if (binding) saveKeybinds(bindings.with(index, { ...binding, shortcut }));
    else saveKeybinds([...bindings, { action: "pushToTalk", shortcut, enabled: true }]);
  }
  return <SettingRow title={t("o+BJQR")}>
    <Field ids={ids} layout="horizontal-responsive" label={t("o+BJQR")} error={binding ? undefined : t("lQiCJ6")}
      description={tx("HVvn5T", { $link: (children, key) => <button key={key} type="button" className="settingsKeybindLink" onClick={() => navigate("system", "keybinds")}>{children}</button> })}>
      <div className="audioDevices talkKeybind">
        <Recorder binding={binding} onRecord={record} />
        <BuiltInConflict shortcut={binding?.shortcut} />
      </div>
    </Field>
  </SettingRow>;
}

function ReleaseDelay() {
  const value = useAudio((s) => s.releaseDelay);
  return <AudioSlider title={t("GCNMM8")} max={2000} value={value} onChange={(releaseDelay) => useAudio.setState({ releaseDelay })}
    format={(amount) => amount >= 1000 ? `${(amount / 1000).toFixed(2)}s` : `${amount.toFixed(0)}\xA0ms`} />;
}

export function InputMode() {
  const profile = useAudio((s) => s.inputProfile);
  const pushToTalk = useAudio((s) => s.pushToTalk);
  return <>
    <RadioSetting title={settingTitle("LM3U3k")} options={inputProfiles(pushToTalk)} value={profile} onChange={setInputProfile} />
    {profile === "custom" && <CustomProcessing />}
    {profile !== "studio" && <ToggleSetting title={t("tG4Np5")} subtitle={t("yept4k")} value={pushToTalk} onChange={setPushToTalk} />}
    {pushToTalk && <>
      <Text variant="body-sm/normal" color="text-subtle">Keep Wailscord focused and close any menus or dialogs to use your shortcut.</Text>
      <TalkKeybind />
      <ReleaseDelay />
    </>}
    <AdvancedVoice />
  </>;
}
