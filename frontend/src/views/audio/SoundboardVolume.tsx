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
  const changed = useRef(false);
  const revision = useRef(0);
  const value = draft ?? Math.round(stored);
  const save = () => {
    if (!changed.current) return;
    changed.current = false;
    const request = ++revision.current;
    const volume = volumeSetting(value);
    void editUserSettings({ voiceAndVideo: soundmoji ? { soundmojiVolume: volume } : { soundboardSettings: { volume } } })
      .catch(settingError).finally(() => {
        if (request === revision.current && !changed.current) setDraft(undefined);
      });
  };
  return <div className="audioVolume" onKeyUp={save} onPointerUp={save} onPointerCancel={save} onBlur={save}>
    <div className="audioVolumeLabel">
      <Text variant="body-md/medium" color="text-strong">{label}</Text>
      <Text variant="body-sm/medium" tabularNumbers>{value}%</Text>
    </div>
    {!compact && <Text variant="body-sm/normal" color="text-subtle">{soundmoji ? t("INenzY") : tx("BPbGq7", {
      helpCenterArticle: help, $link: (children, key) => <a key={key} {...contentLink(help)}>{children}</a>,
    })}</Text>}
    <Slider value={value} aria-label={label} onChange={(v) => { changed.current = true; setDraft(v); }} />
  </div>;
}
