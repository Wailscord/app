import { useState, type MouseEvent } from "react";
import { ContextMenu, openContextMenu, Slider, Text, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { expressionAccess } from "@/stores/actions/guildExpressions";
import { editUserSettings } from "@/stores/actions/settingsDraft";
import { useAccess } from "@/stores/channelAccess";
import { useUserSetting } from "@/stores/userSettings";
import { volumeSetting } from "@/utils/volume";
import { SoundboardVolume } from "@/views/audio/SoundboardVolume";
import { soundmojiVolume } from "@/views/audio/soundPreview";
import { openGuildSettings } from "@/views/guilds/settings";
import { settingError } from "@/views/settings/prefs";

function save(value: number) {
  void editUserSettings({ voiceAndVideo: { soundmojiVolume: volumeSetting(value) } }).catch(settingError);
}

export function SoundmojiVolumeCard() {
  const stored = useUserSetting(soundmojiVolume);
  const [value, setValue] = useState(() => Math.round(stored));
  return <div className="soundVolumeCard">
    <Text variant="body-sm/normal">{t("2JbvKw")}</Text>
    <Slider value={value} onChange={setValue} onChangeEnd={save} aria-label={t("2JbvKw")} formatValue={(percent) => `${percent.toFixed(0)}%`} />
  </div>;
}

function canManage(guildId: string) {
  const access = expressionAccess(guildId);
  return !!access?.canUpload && access.canEdit(undefined);
}

function SoundVolumeMenu({ guildId, close }: { guildId?: string | null; close(): void }) {
  const manage = useAccess(() => !!guildId && canManage(guildId));
  const items: MenuEntry[] = [{ type: "control", id: "user-volume", label: t("wQKOBb"), control: () => <SoundboardVolume compact /> }];
  if (guildId && manage) items.push({ type: "item", id: "server-settings", label: t("154/bL"), action: () => {
    if (canManage(guildId)) openGuildSettings(guildId, "soundboard");
  } });
  return <ContextMenu items={items} aria-label={t("liqwPJ")} onClose={close} />;
}

export function openSoundVolumeMenu(event: MouseEvent, guildId?: string | null) {
  openContextMenu(event, (close) => <SoundVolumeMenu guildId={guildId} close={close} />);
}
