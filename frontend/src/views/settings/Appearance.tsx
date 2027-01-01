import { lazy, Suspense, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AccessibilityIcon, PaintPaletteIcon, PauseIcon, PlayIcon } from "@/icons";
import { Button, Field, Slider, TextBadge, useFieldIds } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t, tx } from "@/i18n";
import { useUserSetting, setting } from "@/stores";
import { useExperimentBucket } from "@/stores/experiments";
import { favoritesVisible } from "@/stores/favorites";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { toggleFavoritesServer } from "@/views/favorites/actions";
import { animateEmoji, animateStickers, displayCompactAvatars, gifAutoPlay, isCompact } from "@/stores/userSettings";
import { isMotionOverridden, pausedByGame, type MotionSetting } from "@/stores/motionOverrides";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { setMediaSettings, useMediaSettings, useStickyMediaAvailable } from "@/views/chat/mediaPip/settings";
import { typingExperiment } from "@/discord/typingStyle";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { TypingStyleEditor } from "./TypingStyleEditor";
import { useHasLibrary } from "@/stores/library";
import { previewAvailable, previewSpeech, setSpeechRate, speechSupported, stopPreview, subscribePreview, useSpeechStore } from "@/stores/speech";
import { ProtoToggle, ProtoSelect } from "./controls";
import { useSettingsRuntime } from "./runtime";
import { useSettingsNavigation } from "./navigation";
import { setStreamerMode, useStreamerMode } from "./streamerMode";
import { AccessibilityPreview } from "./AccessibilityPreview";
import { AppIconCategory } from "./AppIcon";
import { ApplicationTestModeSetting } from "./ApplicationTestMode";
import { ColorThemes, CustomThemeBanner, DefaultThemes, DeviceThemes, PreviewThemesButton, useThemeSelection } from "./ThemeGallery";
import { loadSavedTheme } from "./themeEditor";
import {
  useProto, useLocalPrefs, setLocalPrefs, FONT_SIZES, GROUP_SPACINGS, SATURATION_INCREMENTS, ZOOM_SCALES,
  canSyncForcedColors, getDarkSidebar, getEffectiveTheme, getForcedColors, setDarkSidebar, setSameAsDevice, setThemeSync, settingError, subscribeAppearance,
  followComputerMotion, saveMotionSetting, saveSetting, setReducedMotion,
  useThemesUnlocked,
} from "./prefs";
import { collapsedSubtitle } from "./collapsed";
import { cursorExperiment } from "./shopCursor";
import { settingTitle } from "./renamed";
import { RowQuery } from "./search";
import { Accordion, Category, NavigatorSetting, Panel, RelatedSettings, ToggleSetting, SliderSetting, RadioSetting, SelectSetting, SettingRow, FieldSet } from "./ui";
import "./appearance.css";

export function MessagesCategory() {
  const available = useStickyMediaAvailable();
  const sticky = useMediaSettings(s => s.enabled);
  const compact = useUserSetting(isCompact);
  const avatars = useUserSetting(() => !isCompact() || displayCompactAvatars());
  const favorites = useUserSetting(favoritesVisible);
  const { navigate } = useSettingsNavigation();
  return (
    <Category id="messages" title={t("OIgYlQ")}>
      <FieldSet title={t("9nyle0")}>
        <ProtoToggle path={["textAndImages", "inlineEmbedMedia"]} title={t("U47N1p")} />
        <ProtoToggle path={["textAndImages", "inlineAttachmentMedia"]} title={t("VP11No")} />
      </FieldSet>
      <ProtoToggle path={["textAndImages", "renderEmbeds"]} title={t("5bK9vw")} />
      {available && <ToggleSetting title={t("U+euTf")} subtitle={t("+WyIeu")} value={sticky} onChange={enabled => setMediaSettings({ enabled })} />}
      <ProtoToggle path={["textAndImages", "renderReactions"]} title={t("zge/fP")} />
      <ProtoSelect path={["textAndImages", "renderSpoilers"]} title={t("QgwmVz")} fallback="ON_CLICK" options={[{ value: "ON_CLICK", label: t("KFH/me") }, { value: "ALWAYS", label: t("Pe1RbL") }, { value: "IF_MODERATOR", label: t("K5VTBE") }]} />
      <ProtoToggle path={["textAndImages", "useThreadSidebar"]} title={t("AInv5m")} />
      <ToggleSetting title={t("JgjNG3")} value={avatars} disabled={!compact} onChange={(v) => saveSetting(["textAndImages", "displayCompactAvatars"], v)}
        subtitle={compact ? undefined : tx("31PRaj", { a11yHook: (children, key) =>
          <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => navigate("accessibility", "visual-density")}>{children}</button> })} />
      <ToggleSetting title={t("OT1NK5")} badge={<TextBadge>{t("oW0eUd")}</TextBadge>} value={favorites} onChange={toggleFavoritesServer}
        subtitle={tx("GR2KOG", { helpCenterLink: "https://support.discord.com/hc/articles/38810584460439" })} />
      <RelatedSettings><NavigatorSetting icon={AccessibilityIcon} title={t("G0neg7")} subtitle={t("UDr3Iy")} onClick={() => navigate("accessibility")} /></RelatedSettings>
    </Category>
  );
}

function SendButtonSetting() {
  const enabled = useLocalPrefs((s) => s.submitButtonEnabled);
  return <ToggleSetting title={t("I/5LyL")} value={enabled} onChange={(submitButtonEnabled) => setLocalPrefs({ submitButtonEnabled })} />;
}

function ChatBarSettings() {
  const [expanded, setExpanded] = useState(false);
  const matching = useContext(RowQuery) !== "";
  const s = useLocalPrefs();
  const settings = <>
    <SendButtonSetting />
    <ToggleSetting title={t("ZTH4j4")} value={s.appsButtonEnabled} onChange={(appsButtonEnabled) => setLocalPrefs({ appsButtonEnabled })} />
    <FieldSet compact>
      <RadioSetting title={t("AxRAWt")} value={s.expressionPickerFormat} onChange={(expressionPickerFormat) => setLocalPrefs({ expressionPickerFormat })}
        options={[
          { value: "flexible", label: t("k86Soy"), description: t("bSGTTZ") },
          { value: "condensed", label: t("bjwSOn"), description: t("We36HX") },
          { value: "hidden", label: t("FDIKss"), description: t("rclZL/") },
        ]} />
      {s.expressionPickerFormat === "flexible" && <>
        <ToggleSetting title={t("WggFoO")} subtitle={t("XpErGj")} value={s.condensePickerWhenNarrow}
          onChange={(condensePickerWhenNarrow) => setLocalPrefs({ condensePickerWhenNarrow })} />
        <ToggleSetting title={t("YErWkD")} value={s.emojiButtonEnabled} onChange={(emojiButtonEnabled) => setLocalPrefs({ emojiButtonEnabled })} />
        <ToggleSetting title={t("k7oNEz")} value={s.gifButtonEnabled} onChange={(gifButtonEnabled) => setLocalPrefs({ gifButtonEnabled })} />
        <ToggleSetting title={t("Ar0krj")} value={s.stickerButtonEnabled} onChange={(stickerButtonEnabled) => setLocalPrefs({ stickerButtonEnabled })} />
      </>}
    </FieldSet>
  </>;
  return matching ? settings : <Accordion title={t(expanded ? "IwVGQs" : "cFNDh5")} subtitle={collapsedSubtitle([t("I/5LyL"), t("ZTH4j4"), t("V9/cNN")])}
    expanded={expanded} onToggle={setExpanded}>{settings}</Accordion>;
}

export function ChatBoxCategory() {
  const customize = useExperimentBucket("2026-06-chat-bar-customization") === 1;
  return (
    <Category id="chat-box" title={t("Ob7VMB")}>
      <ProtoToggle path={["textAndImages", "useRichChatInput"]} title={t("AqGrEI")} />
      <ProtoToggle path={["textAndImages", "convertEmoticons"]} title={t("79qal8")} subtitle={tx("GejoQK", { emojiHook: (children, key) => <AccessoryEmoji key={key} emoji={{ id: null, name: String(children) }} /> })} />
      <ProtoToggle path={["textAndImages", "includeStickersInAutocomplete"]} title={t("d+It2U")} />
      <ProtoToggle path={["textAndImages", "includeGameMentionsInAutocomplete"]} title={t("c0oFDw")} />
      {customize ? <ChatBarSettings /> : <SendButtonSetting />}
    </Category>
  );
}

function StreamerModeCategory() {
  const s = useStreamerMode();
  const canDetect = useSettingsRuntime(({ boot }) => Boolean(boot?.streamTools.revision));
  return (
    <Category id="streamer-mode" title={t("S5GfOW")}>
      <ToggleSetting title={t("TGNg6T")} subtitle={t("4nXLnE")} value={s.enabled} onChange={(enabled) => setStreamerMode({ enabled })} />
      {canDetect && <ToggleSetting title={t("IxjaoF")} value={s.autoToggle} onChange={(autoToggle) => setStreamerMode({ autoToggle })} />}
      <FieldSet title={t("xYhOEh")} compact>
        <ToggleSetting title={t("LSBUGR")} value={s.hidePersonalInformation} onChange={(hidePersonalInformation) => setStreamerMode({ hidePersonalInformation })} />
        <ToggleSetting title={t("uWBOri")} value={s.hideInstantInvites} onChange={(hideInstantInvites) => setStreamerMode({ hideInstantInvites })} />
        <ToggleSetting title={t("OrqYDP")} value={s.disableSounds} onChange={(disableSounds) => setStreamerMode({ disableSounds })} />
        <ToggleSetting title={t("sUAbLd")} value={s.disableNotifications} onChange={(disableNotifications) => setStreamerMode({ disableNotifications })} />
      </FieldSet>
    </Category>
  );
}

export function AppearancePage() {
  const hasLibrary = useHasLibrary();
  const typingIndicator = useExperimentBucket(typingExperiment) === 1;
  const account = useAccountSecurityGeneration();
  const { navigate } = useSettingsNavigation();
  const forced = useSyncExternalStore(subscribeAppearance, getForcedColors) === "enabled";
  const theme = useSyncExternalStore(subscribeAppearance, getEffectiveTheme);
  const darkSidebar = useSyncExternalStore(subscribeAppearance, getDarkSidebar);
  const synced = useLocalPrefs((s) => s.deviceTheme == null);
  const byMode = useLocalPrefs((s) => s.deviceModes?.enabled === true);
  const syncProfiles = useLocalPrefs((s) => s.syncProfileThemeWithUserTheme);
  const selection = useThemeSelection();
  const premium = useThemesUnlocked();
  useEffect(() => { void loadSavedTheme().catch(settingError); }, []);
  const [acrossDMs, setAcrossDMs] = useProto(["textAndImages", "isCrossDmSearchEnabled"], false);
  return (
    <Panel>
      <Category id="theme" title={t("Ksh3ik")} decoration={!forced && !byMode && <PreviewThemesButton />}>
        {forced && <InlineNotice>{canSyncForcedColors() ? tx("Jae48E", {
          $link: (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => navigate("accessibility", "color-contrast")}>{children}</button>,
        }) : t("AUMSZP")}</InlineNotice>}
        <FieldSet>
          <ToggleSetting title={t("c445ix")} subtitle={t("+tBsvs")} value={byMode} onChange={setSameAsDevice} />
          {byMode ? <DeviceThemes /> : <>
            <DefaultThemes selection={selection} />
            {theme === "light" && (forced || selection === "light" || selection === "system") && <ToggleSetting title={t("EpSHAQ")} value={darkSidebar} disabled={forced} onChange={setDarkSidebar} />}
          </>}
          {!byMode && <CustomThemeBanner />}
          {(!byMode || !premium) && <ColorThemes selection={selection} />}
        </FieldSet>
        <ToggleSetting title={t("/B+kEV")} value={synced} disabled={byMode} onChange={setThemeSync} />
        <ToggleSetting title={t("C00w4l")} value={syncProfiles} onChange={(syncProfileThemeWithUserTheme) => setLocalPrefs({ syncProfileThemeWithUserTheme })} />
        <RelatedSettings><NavigatorSetting icon={AccessibilityIcon} title={t("G0neg7")} subtitle={t("nhVQDJ")} onClick={() => navigate("accessibility")} /></RelatedSettings>
      </Category>
      <AppIconCategory />
      <MessagesCategory />
      <ChatBoxCategory />
      {typingIndicator && <TypingStyleEditor key={account} />}
      <Category id="search" title={t("5h0QOP")}>
        <RadioSetting title={t("VkoLsy")} value={acrossDMs ? "allDMs" : "dm"} onChange={(scope) => setAcrossDMs(scope === "allDMs")}
          options={[{ value: "dm", label: t("E9JM4J") }, { value: "allDMs", label: t("Kr+lPi") }]} />
      </Category>
      <StreamerModeCategory />
      {hasLibrary && <Category id="appearance-advanced" title={t("8/udY0")}>
        <ProtoToggle path={["gameLibrary", "disableGamesTab"]} title={t("fi3UQN")} subtitle={t("8mYp37")} fallback={false} invert />
      </Category>}
    </Panel>
  );
}

const StandaloneNameEditor = lazy(async () => ({ default: (await import("./NameStyleEditor")).StandaloneNameEditor }));

function ReadabilityCategory() {
  const s = useLocalPrefs();
  const [editing, setEditing] = useState(false);
  return (
    <Category id="text-readability" title={t("bxh/R7")}>
      <SliderSetting title={t("rT3Pq5")} subtitle={t("LXUhen")} value={s.fontSize} defaultValue={16} markers={FONT_SIZES} onChange={(v) => setLocalPrefs({ fontSize: v })} format={(v) => `${v}px`} />
      <ToggleSetting title={t("OLZFB8")} subtitle={t("DIX3ke")} value={s.alwaysShowLinkDecorations} onChange={(v) => setLocalPrefs({ alwaysShowLinkDecorations: v })} />
      <ToggleSetting title={settingTitle("2gFUEw")} subtitle={tx("aEax6P", { $link: (children, key) =>
        <button key={key} type="button" className="anchor anchorUnderlineOnHover wc-focus-ring" onClick={() => setEditing(true)}>{children}</button> })}
        value={s.displayNameStylesEnabled} onChange={(displayNameStylesEnabled) => setLocalPrefs({ displayNameStylesEnabled })} />
      {editing && <Suspense fallback={null}><StandaloneNameEditor close={() => setEditing(false)} /></Suspense>}
    </Category>
  );
}

function DensityCategory() {
  const s = useLocalPrefs();
  const [compact, setCompact] = useProto(["textAndImages", "messageDisplayCompact"], false);
  const [density, setDensity] = useProto(["appearance", "uiDensity"], "DEFAULT");
  return (
    <Category id="visual-density" title={t("VKYWk8")}>
      <RadioSetting title={settingTitle("C/5V0A")} subtitle={t("QLZhYk")} value={density} options={[{ value: "COMPACT", label: t("7iegX4") }, { value: "DEFAULT", label: t("bBvAEH") }, { value: "COZY", label: t("4cuYHx") }]} onChange={setDensity} />
      <RadioSetting title={settingTitle("nKRoPv")} subtitle={t("QntEEG")} value={compact ? "compact" : "cozy"} options={[{ value: "cozy", label: t("Jqj4cZ") }, { value: "compact", label: t("1JNcPS") }]} onChange={(v) => { setCompact(v === "compact"); setLocalPrefs({ messageGroupSpacing: null }); }} />
      <SliderSetting title={t("Q6lKkg")} subtitle={t("p7eUrb")} value={s.messageGroupSpacing ?? (compact ? 0 : 16)} defaultValue={compact ? 0 : 16} markers={GROUP_SPACINGS} onChange={(v) => setLocalPrefs({ messageGroupSpacing: v })} format={(v) => `${v}px`} />
      <SliderSetting title={t("i19n5L")} subtitle={tx("x9PK/3", { modKey: document.documentElement.classList.contains("platform-osx") ? "⌘" : "Ctrl" })} value={s.zoom} defaultValue={100} markers={ZOOM_SCALES} settle={Infinity} onChange={(v) => setLocalPrefs({ zoom: v })} format={(v) => `${v}%`} />
    </Category>
  );
}

export const hdrExperiment = "2025-12-hdr-accessibility-setting";

let contrastUpdate: ReturnType<typeof setTimeout> | undefined;
function ContrastSync() {
  const [sync, setSync] = useState(() => {
    const saved = useLocalPrefs.getState().syncForcedColors;
    return contrastUpdate == null ? saved : !saved;
  });
  function change(syncForcedColors: boolean) {
    setSync(syncForcedColors);
    clearTimeout(contrastUpdate);
    contrastUpdate = undefined;
    if (syncForcedColors !== useLocalPrefs.getState().syncForcedColors) {
      contrastUpdate = setTimeout(() => {
        contrastUpdate = undefined;
        setLocalPrefs({ syncForcedColors });
      }, 150);
    }
  }
  return <ToggleSetting title={t("cguiec")} subtitle={tx("GwEVE2", { learnMoreLink: "https://support.discord.com/hc/articles/1500010454681" })} value={sync} onChange={change} />;
}

function ColorCategory() {
  const s = useLocalPrefs();
  const hdr = useExperimentBucket(hdrExperiment) === 1;
  const cursor = useExperimentBucket(cursorExperiment) === 1;
  const { navigate } = useSettingsNavigation();
  return (
    <Category id="color-contrast" title={t("JqvyiY")}>
      <SliderSetting title={t("5PWWCY")} subtitle={t("xf5S6P")} value={s.saturation} markers={SATURATION_INCREMENTS} settle={150} onChange={(v) => setLocalPrefs({ saturation: v })} format={(v) => `${Math.round(v * 100)}%`}
        formatMarker={(v) => Math.round(v * 100) % 10 ? undefined : `${Math.round(v * 100)}%`} />
      <ToggleSetting title={t("OCJg5f")} subtitle={t("HEO0s3")} value={s.desaturateUserColors} onChange={(v) => setLocalPrefs({ desaturateUserColors: v })} />
      <ToggleSetting title={settingTitle("aZlePv")} subtitle={t("v2qF8+")} value={s.highContrastMode} onChange={(highContrastMode) => setLocalPrefs({ highContrastMode })} />
      {cursor && <ToggleSetting title={t("+Isihb")} subtitle={t("nNZ1Tz")} value={s.enableCustomCursor} onChange={(enableCustomCursor) => setLocalPrefs({ enableCustomCursor })} />}
      {canSyncForcedColors() && <ContrastSync />}
      {hdr && <RadioSetting title={settingTitle("nemtgW")} badge={<TextBadge>{t("oW0eUd")}</TextBadge>} subtitle={t("O/Gjvn")} value={s.hdrDynamicRange}
        onChange={(hdrDynamicRange) => setLocalPrefs({ hdrDynamicRange })} options={[
          { value: "no-limit", label: t("D5Fma9"), description: t("Qj75ck") }, { value: "standard", label: t("ldcGIH"), description: t("+V/bDk") },
        ]} />}
      <SelectSetting title={settingTitle("uSOPWm")} subtitle={t("u7fFKS")} value={s.roleStyle} onChange={(v) => setLocalPrefs({ roleStyle: v })} options={[{ value: "username", label: t("eDdMzJ") }, { value: "dot", label: t("rdmJp0") }, { value: "hidden", label: settingTitle("Ji2EVJ") }]} />
      <SelectSetting title={t("nC2XBl")} subtitle={t("a3IPrX")} value={s.officialMessageStyle ?? "default"}
        onChange={(officialMessageStyle) => setLocalPrefs({ officialMessageStyle })} options={[
          { value: "default", label: t("ERaS6f") }, { value: "no_text_color", label: t("JKfipk") },
          { value: "no_gradient", label: t("O2vBoY") }, { value: "hidden", label: t("+loyQl") },
        ]} />
      <ToggleSetting title={settingTitle("S3z+pV")} subtitle={t("3QuI9+")} value={s.switchIconsEnabled} hasIcon onChange={(switchIconsEnabled) => setLocalPrefs({ switchIconsEnabled })} />
      <RelatedSettings><NavigatorSetting icon={PaintPaletteIcon} title={t("iHH+ky")} subtitle={t("aTfeGK")} onClick={() => navigate("appearance")} /></RelatedSettings>
    </Category>
  );
}

const stickerChoices = [
  { value: "always", number: 0, label: "Xp+X2U" },
  { value: "interaction", number: 1, label: "IlLT7e", description: "bIW9Tl" },
  { value: "never", number: 2, label: "IGu8x3" },
] as const;

function useMotionNote(name: MotionSetting, reduced: ReactNode) {
  const covered = useUserSetting(() => isMotionOverridden(name));
  const disabled = useUserSetting(() => pausedByGame(name));
  return { disabled, subtitle: covered ? reduced : disabled ? t("VGcdxP") : undefined };
}

const toastSeconds = Array.from({ length: 18 }, (_, index) => index + 3);

function MotionCategory() {
  const s = useLocalPrefs();
  const reduced = useReducedMotion();
  const gifs = useUserSetting(gifAutoPlay);
  const emoji = useUserSetting(animateEmoji);
  const stickers = useUserSetting(animateStickers);
  const gifNote = useMotionNote("gifAutoPlay", tx("1dT9V4"));
  const emojiNote = useMotionNote("animateEmoji", tx("1dT9V4"));
  const stickerNote = useMotionNote("animateStickers", t("2ExvRu"));
  return (
    <Category id="motion" title={t("e3TR1b")}>
      <ToggleSetting title={settingTitle("b3XBzg")} subtitle={tx("XqvxJc", { helpdeskArticle: "https://support.discord.com/hc/articles/360040613412" })} value={reduced} onChange={setReducedMotion} />
      <ToggleSetting title={t("oL55A6")} value={s.syncReducedMotion} onChange={followComputerMotion} />
      <SliderSetting title={t("3oxlia")} subtitle={t("CZ3jxp")} value={s.minToastSeconds} defaultValue={3} markers={toastSeconds} format={(seconds) => t("pyvjRp", { seconds })}
        formatMarker={(seconds) => seconds % 5 && seconds !== 3 ? undefined : t("pyvjRp", { seconds })} onChange={(v) => setLocalPrefs({ minToastSeconds: v })} />
      <ToggleSetting title={t("wqsK7q")} {...gifNote} value={gifs} onChange={(v) => saveMotionSetting("gifAutoPlay", v)} />
      <ToggleSetting title={t("iIaOlc")} {...emojiNote} value={emoji} onChange={(v) => saveMotionSetting("animateEmoji", v)} />
      <RadioSetting title={t("sBHIh0")} {...stickerNote} value={stickers}
        options={stickerChoices.map((choice) => ({ value: choice.value, label: t(choice.label), description: "description" in choice ? t(choice.description) : undefined }))}
        onChange={(v) => saveMotionSetting("animateStickers", stickerChoices.find((choice) => choice.value === v)?.number ?? 0)} />
    </Category>
  );
}

const speechMarks = Array.from({ length: 41 }, (_, index) => index / 4);

function speechMark(rate: number) {
  if (rate === 0) return t("493lwX");
  if (rate === 10) return t("ZSZEdS");
  if (rate === 1) return "x1.0";
  return Number.isInteger(rate) ? "" : undefined;
}

function SpeechRate() {
  const ids = useFieldIds();
  const { speechRate, previewing } = useSpeechStore();
  const available = useSyncExternalStore(subscribePreview, previewAvailable);
  useEffect(() => stopPreview, []);
  return <SettingRow>
    <Field ids={ids} label={t("lsW5Ev")} description={t("Ci4wMS")}>
      <Slider id={ids.controlId} min={0} max={10} marks={speechMarks.map((value) => ({ value, label: speechMark(value) }))} snapToMarks defaultMark={1}
        value={speechRate} formatValue={(rate) => `x${rate.toFixed(2)}`} onChange={setSpeechRate} aria-labelledby={ids.labelId} aria-describedby={ids.descriptionId} />
    </Field>
    <div><Button size="small" icon={previewing ? PauseIcon : PlayIcon} aria-pressed={previewing}
      disabled={!available && !previewing} onClick={previewing ? stopPreview : previewSpeech}>
      {available || previewing ? t("SKNnqq") : t("LW2Ghr")}
    </Button></div>
  </SettingRow>;
}

export function AccessibilityPage() {
  return (
    <Panel sticky decoration={<AccessibilityPreview />}>
      <ReadabilityCategory />
      <DensityCategory />
      <ColorCategory />
      <MotionCategory />
      <Category id="audio-screen-reader" title={t("XVR0Rb")}>
        {speechSupported() && <SpeechRate />}
        <ProtoToggle path={["textAndImages", "viewImageDescriptions"]} title={t("XYvMIX")} subtitle={t("T0rbtM")} fallback={false} />
        <ProtoToggle path={["textAndImages", "useLegacyChatInput"]} title={t("TZ2hZH")} subtitle={t("Q7wgHc")} fallback={false} />
      </Category>
    </Panel>
  );
}

export function AdvancedPage() {
  const developer = useUserSetting(() => setting("appearance", "developerMode") === true);
  return (
    <Panel>
      <Category id="developer">
        <ProtoToggle path={["appearance", "developerMode"]} title={t("ObIb1Q")} subtitle={tx("CY6q/Q", { apiDocsUrl: "https://discord.com/developers/docs" })} fallback={false} />
        {developer && <ApplicationTestModeSetting />}
      </Category>
    </Panel>
  );
}

