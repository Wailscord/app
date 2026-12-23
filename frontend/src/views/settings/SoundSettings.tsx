import { useContext, useEffect, useRef, useState } from "react";
import { Anchor, Text } from "@/components/common";
import { refreshed } from "@/stores/copyRefresh";
import { t, tx, type MessageKey } from "@/i18n";
import { BellIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, MicrophoneIcon } from "@/icons";
import {
  getNotificationSettings, MESSAGE_SOUND, RING_SOUND, SELECTED_CHANNEL_SOUND, setNotificationSettings, soundURL,
  useNotificationSettingsStore, type AlertSound,
} from "@/stores/notifications";
import { setWinterSounds, useSoundPack } from "@/stores/soundPack";
import { useUserStore } from "@/stores/user";
import { isQuietMode, useUserSetting } from "@/stores/userSettings";
import { useSettingsNavigation } from "./navigation";
import { RowQuery } from "./search";
import { useStreamerMode } from "./streamerMode";
import { Category, ControlItem, FieldSet, NavigatorSetting, ToggleSetting } from "./ui";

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
  const rows = voice ? calls : messages;
  const Chevron = expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  const title = t(expanded ? "0JYT98" : "ji1uNt", { count: calls.length - visible });
  return <>
    {rows.map(([name, key], index) => {
      if (voice && !expanded && !search && index >= visible) return null;
      const locked = focus && name === MESSAGE_SOUND;
      const disabled = disableAllSounds || (name === SELECTED_CHANNEL_SOUND ? focus || disabledSounds.includes(MESSAGE_SOUND) : locked);
      const selected = name === SELECTED_CHANNEL_SOUND ? notifyMessagesInSelectedChannel : !disabledSounds.includes(name);
      const subtitle = locked ? t("cIRG0s") : tx("OOiGCM", { $link: (children, key) => disabled || muted ? children :
        <Anchor key={key} href="#preview-sound" onClick={event => { event.preventDefault(); preview(name); }}>{children}</Anchor> });
      return <ToggleSetting key={name} title={t(key === "jD1qzM" ? refreshed("jD1qzM", "rerEAw") : key)} subtitle={subtitle} disabled={disabled}
        value={selected && !disabled} onChange={enabled => change(name, enabled)} />;
    })}
    {voice && !search && <ControlItem title={title} aria-label={title} aria-expanded={expanded} trailing={<Chevron size="sm" />}
      onClick={() => setExpanded(!expanded)} description={!expanded && tx("5+ldWc", {
        settingOneHook: () => t(calls[visible][1]), settingTwoHook: () => t(calls[visible + 1][1]), settingThreeHook: () => t(calls[visible + 2][1]),
      })} />}
    {!voice && <ToggleSetting title={t("2ZhCOd")} subtitle={t("EAKdPr")} value={disableAllSounds}
      onChange={disableAllSounds => setNotificationSettings({ disableAllSounds })} />}
  </>;
}

function RelatedSounds({ voice }: { voice: boolean }) {
  const { navigate } = useSettingsNavigation();
  if (useContext(RowQuery)) return null;
  return <FieldSet title={t("rPREPG")}>
    <NavigatorSetting icon={voice ? BellIcon : MicrophoneIcon} title={t(voice ? "HcoRu0" : refreshed("B1fFpf", "+1fmVi"))}
      subtitle={t(voice ? "eyGEE4" : "MMy+lm")} onClick={() => navigate(voice ? "notifications" : "voice-video", "sounds")} />
  </FieldSet>;
}

function NotificationLink({ message }: { message: "Eup6Wv" | "fRvixS" }) {
  const { navigate } = useSettingsNavigation();
  return <Text variant="body-sm/normal" color="text-subtle">{tx(message, { $link: (label, key) =>
    <Anchor key={key} href="#notifications-sounds" onClick={event => { event.preventDefault(); navigate("notifications", "sounds"); }}>{label}</Anchor>,
  })}</Text>;
}

export function SoundSettings({ voice = false }: { voice?: boolean }) {
  const disabled = useNotificationSettingsStore(s => s.settings.disableAllSounds);
  const { available, enabled } = useSoundPack();
  return <Category title={t(voice ? "MKWyKc" : "LweOYy")} id="sounds">
    {voice && disabled && <div role="note" className="settingsNotice"><NotificationLink message="fRvixS" /></div>}
    {!voice && available && <ToggleSetting title={tx("E/OyBr", { soundpack: t("Z5OQNp") })} value={enabled} onChange={setWinterSounds} />}
    <SoundList voice={voice} />
    {voice && available && <NotificationLink message="Eup6Wv" />}
    <RelatedSounds voice={voice} />
  </Category>;
}
