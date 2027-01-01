import { useRef, useState } from "react";
import { Slider, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { useUserSetting } from "@/stores";
import { settingTitle } from "../settings/renamed";
import { editUserSettings } from "@/stores/actions/settingsDraft";
import { volumeSetting } from "@/utils/volume";
import { settingError } from "@/views/settings/prefs";
import { useCurrentUser } from "@/stores/user";
import { AudioSlider } from "./AudioSlider";
import { soundboardVolume, soundmojiVolume } from "./soundPreview";
import "./audio.css";

const help = "https://support.discord.com/hc/articles/12612888127767";

export function SoundboardVolume({ compact }: { compact?: boolean }) {
  return <Volume key={useCurrentUser()?.id} compact={compact} />;
}

export function SoundmojiVolume({ compact }: { compact?: boolean }) {
  return <Volume key={useCurrentUser()?.id} soundmoji compact={compact} />;
}

function Volume({ soundmoji, compact }: { soundmoji?: boolean; compact?: boolean }) {
  const label = soundmoji ? t("2JbvKw") : settingTitle("wQKOBb");
  const stored = useUserSetting(soundmoji ? soundmojiVolume : soundboardVolume);
  const [draft, setDraft] = useState<number>();
  const revision = useRef(0);
  const value = draft ?? Math.round(stored);
  const change = (next: number) => {
    revision.current++;
    setDraft(next);
  };
  const save = (next: number) => {
    const request = ++revision.current;
    const volume = volumeSetting(next);
    void editUserSettings({ voiceAndVideo: soundmoji ? { soundmojiVolume: volume } : { soundboardSettings: { volume } } })
      .catch(settingError).finally(() => {
        if (request === revision.current) setDraft(undefined);
      });
  };
  if (!compact) return <AudioSlider title={label} value={value} onChange={change} onChangeEnd={save} subtitle={soundmoji ? t("INenzY") : tx("BPbGq7", {
    helpCenterArticle: help, $link: (children, key) => <a key={key} {...contentLink(help)}>{children}</a>,
  })} />;
  return <div className="audioVolume">
    <div className="audioVolumeLabel">
      <Text variant="body-md/medium" color="text-strong">{label}</Text>
      <Text variant="body-sm/medium" tabularNumbers>{value}%</Text>
    </div>
    <Slider value={value} aria-label={label} formatValue={(percent) => `${percent.toFixed(0)}%`} onChange={change} onChangeEnd={save} />
  </div>;
}
