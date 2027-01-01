import { ControlField } from "@/views/guilds/settings/fields";
import { useEffect, useState } from "react";
import { Button, Modal, Text, Select } from "@/components/common";
import { t, tx } from "@/i18n";
import { contentLink } from "@/markdown/links";
import {
  GuildFlags, MessageNotifications, getCurrentUserId, getSettings, guildMessageNotifications, isMuteActive,
  setting, useGuild, useGuildSettings, useNewNotifications, useUserGuildSettingsStore, useUserSetting,
} from "@/stores";
import { MUTE_DURATIONS, muteSettings, updateGuildNotificationSettings } from "@/stores/actions/channels";
import { updateUserSettings } from "@/stores/actions/misc";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { refreshed } from "@/stores/copyRefresh";
import { settingError } from "@/views/settings/prefs";
import { RadioSetting, ToggleSetting } from "@/views/settings/ui";
import { NotificationOverrides } from "./NotificationOverrides";
import {
  NOTIFY_HIGHLIGHTS_DISABLED, NOTIFY_HIGHLIGHTS_ENABLED, activityPatch, canSetActivityAlerts, levelPatch,
  notificationLevels, selectedLevel, type AlertFlag,
} from "./notificationLevels";
import { openModal } from "./shared";
import "./guildNotifications.css";

function ActivityAlerts({ guildId }: { guildId: string }) {
  const allowed = useAccess(() => canSetActivityAlerts(guildId));
  const nag = useUserSetting(() => setting("guilds", "guilds", guildId, "disableRaidAlertNag") !== true);
  const push = useUserSetting(() => setting("guilds", "guilds", guildId, "disableRaidAlertPush") !== true);
  const [saving, setSaving] = useState(false);
  if (!allowed) return null;

  function save(key: AlertFlag, enabled: boolean) {
    setSaving(true);
    updateUserSettings(() => activityPatch(guildId, key, enabled)).catch(settingError).finally(() => setSaving(false));
  }
  return <section>
    <div>
      <Text variant="body-md/medium" color="text-strong">{t("D9yVAH")}</Text>
      <Text variant="body-sm/normal" color="text-subtle">{t("0PhAOH")}</Text>
    </div>
    <ToggleSetting title={t("u6dc5B")} subtitle={t("z8Td48")} value={nag} disabled={saving} onChange={(v) => save("disableRaidAlertNag", v)} />
    <ToggleSetting title={t("P8MG6q")} subtitle={t("PyxXs8")} value={push} disabled={saving} onChange={(v) => save("disableRaidAlertPush", v)} />
  </section>;
}

function GuildNotifications({ guildId, userId, close }: { guildId: string; userId: string; close(): void }) {
  const guild = useGuild(guildId);
  const allowed = useAccess(() => userId === getCurrentUserId() && canViewGuildContent(guildId));
  const settings = useGuildSettings(guildId) ?? getSettings(guildId);
  const modern = useUserGuildSettingsStore(useNewNotifications);
  useEffect(() => {
    if (!allowed) close();
  }, [allowed, close]);
  if (!guild || !allowed) return null;

  const muted = isMuteActive(settings);
  const levels = notificationLevels(modern);
  const current = selectedLevel(guildMessageNotifications(settings), modern, (settings.flags & GuildFlags.UNREADS_ALL_MESSAGES) !== 0);
  const update = (patch: Parameters<typeof updateGuildNotificationSettings>[1]) => updateGuildNotificationSettings(guildId, patch).catch(settingError);
  return <Modal title={t("h850Ss")} onClose={close} className="guildNotifications"
    footer={<Button onClick={close}>{t("i4jeWR")}</Button>}>
    <section>
      <ToggleSetting title={tx("J+7D9E", { name: guild.name })} subtitle={t("8wbTQ6")}
        value={muted} onChange={(on) => update(on ? muteSettings(-1) : { muted: false, mute_config: null })} />
      {muted && <ControlField label={t("Ztu2Yo")}><Select aria-label={t("Ztu2Yo")} value={String(settings.mute_config?.selected_time_window ?? -1)}
        options={MUTE_DURATIONS.map(({ key, value }) => ({ label: t(key), value: String(value) }))}
        onChange={(duration) => update(muteSettings(Number(duration)))} /></ControlField>}
    </section>
    <section>
      <RadioSetting title={t("lprV7V")} value={current ? String(levels.indexOf(current)) : ""} disabled={muted}
        options={levels.map((level, index) => ({
          label: level.label(), value: String(index),
          description: level.setting === MessageNotifications.ALL_MESSAGES && (guild.member_count ?? 0) >= 2500 ? t("Dh5p5j") : null,
        }))}
        onChange={(v) => update((flags) => levelPatch(flags, levels[Number(v)], modern, false))} />
    </section>
    <ActivityAlerts guildId={guildId} />
    <section className="guildAlertToggles">
      <ToggleSetting title={tx("OWiWAp")} value={settings.suppress_everyone} onChange={(v) => update({ suppress_everyone: v })} />
      <ToggleSetting title={t(refreshed("O/QdoD", "kCNWUf"))} value={settings.suppress_roles} onChange={(v) => update({ suppress_roles: v })} />
      <ToggleSetting title={t(refreshed("gPuteJ", "FMsZuY"))} value={muted || settings.notify_highlights === NOTIFY_HIGHLIGHTS_DISABLED} disabled={muted}
        subtitle={<>{t("Vw/Xn8")} <a {...contentLink("https://support.discord.com/hc/articles/5304469213079")}>{t("PRBn9K")}</a></>}
        onChange={(v) => update({ notify_highlights: v ? NOTIFY_HIGHLIGHTS_DISABLED : NOTIFY_HIGHLIGHTS_ENABLED })} />
      <ToggleSetting title={t(refreshed("ONG3Yz", "bs2iR4"))} value={settings.mute_scheduled_events} onChange={(v) => update({ mute_scheduled_events: v })} />
      <ToggleSetting title={t(refreshed("h1DL66", "A+F2ZF"))} value={!muted && settings.mobile_push} disabled={muted} onChange={(v) => update({ mobile_push: v })} />
    </section>
    <NotificationOverrides guildId={guildId} settings={settings} modern={modern} />
  </Modal>;
}

export function openGuildNotifications(guildId: string) {
  const userId = getCurrentUserId();
  if (userId && canViewGuildContent(guildId)) openModal((close) => <GuildNotifications guildId={guildId} userId={userId} close={close} />);
}
