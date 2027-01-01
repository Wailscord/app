import { Fragment, useContext, useEffect, useRef, useState } from "react";
import { Anchor, Text } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { refreshed } from "@/stores/copyRefresh";
import { t, tx, type MessageKey, type TagHandler } from "@/i18n";
import { BellIcon, MicrophoneIcon } from "@/icons";
import {
  getNotificationSettings, MESSAGE_SOUND, RING_SOUND, SELECTED_CHANNEL_SOUND, setNotificationSettings, soundURL,
  useNotificationSettingsStore, type AlertSound,
} from "@/stores/notifications";
import { setWinterSounds, useSoundPack } from "@/stores/soundPack";
import { useUserStore } from "@/stores/user";
import { isQuietMode, useUserSetting } from "@/stores/userSettings";
import { collapsedSubtitle } from "./collapsed";
import { useSettingsNavigation } from "./navigation";
import { RowQuery } from "./search";
import { useStreamerMode } from "./streamerMode";
import { Accordion, Category, Divider, NavigatorSetting, RelatedSettings, ToggleSetting } from "./ui";

type SoundRow = readonly [AlertSound, MessageKey];
const messages: SoundRow[] = [[MESSAGE_SOUND, "jD1qzM"], [SELECTED_CHANNEL_SOUND, "TzjwV9"], [RING_SOUND, "XBrJT6"]];
const calls: SoundRow[] = [
  ["deafen", "hK51Yg"],
  ["undeafen", "XiejaJ"],
  ["mute", "w4m945"],
  ["unmute", "YqAjXy"],
  ["camera_on", "JoTq8n"],
  ["camera_off", "8P6tQ6"],
  ["disconnect", "juL9/L"],
  ["ptt_start", "x98vQq"],
  ["ptt_stop", "1HjRqC"],
  ["user_join", "9JB1Ck"],
  ["user_leave", "KUBBNt"],
  ["user_moved", "EZjqUT"],
  ["call_calling", "LnNlQh"],
  ["stream_started", "Nd8P5y"],
  ["stream_ended", "9bYj+G"],
  ["stream_user_joined", "KccUI1"],
  ["stream_user_left", "dsjkiN"],
  ["activity_launch", "nFOcf9"],
  ["activity_end", "a6lw/u"],
  ["activity_user_join", "KaFxrY"],
  ["activity_user_left", "S14z9n"],
  ["reconnect", "CP3DC3"],
];
const visible = 4;

export function soundTitles(voice: boolean) {
  const titles = (voice ? calls : messages).map(([, key]) => t(key));
  if (!voice) titles.push(t("2ZhCOd"));
  return titles;
}

function usePreview() {
  const playing = useRef<HTMLAudioElement | null>(null);
  const session = useUserStore(s => s.authSession);
  const quiet = useStreamerMode(s => s.enabled && s.disableSounds);
  const pack = useSoundPack(s => s.enabled);
  const disabled = useNotificationSettingsStore(s => s.settings.disableAllSounds);
  function stop() {
    playing.current?.pause();
    playing.current = null;
  }
  useEffect(() => stop, [session, quiet, pack, disabled]);
  return (name: AlertSound) => {
    stop();
    const mode = useStreamerMode.getState();
    if (getNotificationSettings().disableAllSounds || mode.enabled && mode.disableSounds ||
      session !== useUserStore.getState().authSession || name === MESSAGE_SOUND && isQuietMode()) return;
    const audio = new Audio(soundURL(name));
    playing.current = audio;
    void audio.play().catch((error: unknown) => {
      if (playing.current === audio) console.warn("[sounds] Could not preview the sound", error);
    });
  };
}

function change(name: AlertSound, enabled: boolean) {
  if (name === SELECTED_CHANNEL_SOUND) return setNotificationSettings({ notifyMessagesInSelectedChannel: enabled });
  const disabledSounds = getNotificationSettings().disabledSounds.filter(sound => sound !== name);
  if (!enabled) disabledSounds.push(name);
  setNotificationSettings({ disabledSounds });
}

function SoundList({ voice }: { voice: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const preview = usePreview();
  const search = useContext(RowQuery);
  const { disabledSounds, disableAllSounds, notifyMessagesInSelectedChannel } = useNotificationSettingsStore(s => s.settings);
  const focus = useUserSetting(isQuietMode);
  const muted = useStreamerMode(s => s.enabled && s.disableSounds);
  function row([name, key]: SoundRow) {
    const locked = focus && name === MESSAGE_SOUND;
    const disabled = disableAllSounds || (name === SELECTED_CHANNEL_SOUND ? focus || disabledSounds.includes(MESSAGE_SOUND) : locked);
    const selected = name === SELECTED_CHANNEL_SOUND ? notifyMessagesInSelectedChannel : !disabledSounds.includes(name);
    const subtitle = tx("OOiGCM", { $link: (children, key) => disabled || muted ? children :
      <Anchor key={key} href="#preview-sound" onClick={event => { event.preventDefault(); preview(name); }}>{children}</Anchor> });
    return <ToggleSetting title={t(key === "jD1qzM" ? refreshed("jD1qzM", "rerEAw") : key)} subtitle={subtitle} disabled={disabled}
      value={selected && !disabled} notice={locked && <InlineNotice type="warning">{t("cIRG0s")}</InlineNotice>} onChange={enabled => change(name, enabled)} />;
  }
  if (!voice) return <>
    {messages.map((sound) => <Fragment key={sound[0]}>{row(sound)}{!search && <Divider />}</Fragment>)}
    <ToggleSetting title={t("2ZhCOd")} subtitle={t("EAKdPr")} value={disableAllSounds}
      onChange={disableAllSounds => setNotificationSettings({ disableAllSounds })} />
  </>;
  if (search) return calls.map((sound) => <Fragment key={sound[0]}>{row(sound)}</Fragment>);
  const more = calls.slice(visible);
  return <>
    {calls.slice(0, visible).map((sound, index) => <Fragment key={sound[0]}>{index > 0 && <Divider />}{row(sound)}</Fragment>)}
    <Accordion divider title={t(expanded ? "0JYT98" : "ji1uNt", { count: more.length })} subtitle={collapsedSubtitle(more.map(([, key]) => t(key)), 3)}
      expanded={expanded} onToggle={setExpanded}>
      <div className="settingsStack">{more.map((sound, index) => <Fragment key={sound[0]}>{index > 0 && <Divider />}{row(sound)}</Fragment>)}</div>
    </Accordion>
  </>;
}

function RelatedSounds({ voice }: { voice: boolean }) {
  const { navigate } = useSettingsNavigation();
  if (useContext(RowQuery)) return null;
  return <RelatedSettings>
    <NavigatorSetting icon={voice ? BellIcon : MicrophoneIcon} title={t(voice ? "HcoRu0" : refreshed("B1fFpf", "+1fmVi"))}
      subtitle={t(voice ? "eyGEE4" : "MMy+lm")} onClick={() => navigate(voice ? "notifications" : "voice-video", "sounds")} />
  </RelatedSettings>;
}

export function SoundSettings({ voice = false }: { voice?: boolean }) {
  const { navigate } = useSettingsNavigation();
  const disabled = useNotificationSettingsStore(s => s.settings.disableAllSounds);
  const { available, enabled } = useSoundPack();
  const notifications: TagHandler = (label, key) => <Anchor key={key} href="#notifications-sounds"
    onClick={event => { event.preventDefault(); navigate("notifications", "sounds"); }}>{label}</Anchor>;
  return <Category title={t(voice ? "MKWyKc" : "LweOYy")} id="sounds">
    {voice && disabled && <InlineNotice type="warning">{tx("fRvixS", { $link: notifications })}</InlineNotice>}
    {!voice && available && <ToggleSetting title={tx("E/OyBr", { soundpack: t("Z5OQNp") })} value={enabled} onChange={setWinterSounds} />}
    <SoundList voice={voice} />
    {voice && available && <Text variant="body-md/normal" color="text-subtle">{tx("Eup6Wv", { $link: notifications })}</Text>}
    <RelatedSounds voice={voice} />
  </Category>;
}
