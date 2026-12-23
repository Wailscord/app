import { useEffect } from "react";
import { Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, type MessageKey } from "@/i18n";
import {
  fetchEmailSettings, unsubscribeMarketingEmails, updateEmailCategory, useEmailSettings,
  type EmailCategory,
} from "@/stores/emailSettings";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { ButtonSetting, Category, ToggleSetting } from "./ui";

const preferences: { category: EmailCategory; label: MessageKey; description: MessageKey }[] = [
  { category: "communication", label: "B75+xe", description: "ZHg9Tc" },
  { category: "social", label: "sxn7lR", description: "l7sdzF" },
  { category: "updates_and_announcements", label: "EkxXhe", description: "8ba9Q7" },
  { category: "tips", label: "jNrkrM", description: "FF6/+B" },
  { category: "recommendations_and_events", label: "E8g1l8", description: "X4JMt1" },
];

function reportUpdateFailure(error: unknown): void {
  if (error instanceof DOMException && error.name === "AbortError") return;
  showToast(t("F8FvUy"), { kind: "error" });
}

export function EmailNotificationsPage() {
  const account = useUserStore((state) => state.currentUserId);
  const connected = useLurkingStore((state) => state.connected);
  const { settings, isFetching, isUpdating, error, epoch } = useEmailSettings();
  const showTrackingNotice = useExperimentBucket("2026-09-update-email-settings-copy-subtext") === 1;
  const load = () => { void fetchEmailSettings().catch(() => undefined); };
  useEffect(() => {
    if (account && connected && !useEmailSettings.getState().settings?.initialized) load();
  }, [account, connected, epoch]);
  const disabled = !account || !connected || !settings || isFetching || isUpdating;
  const unsubscribed = preferences.every(({ category }) => !settings?.categories[category]);
  return <Category id="email" title={t("w/qqKK")} subtitle={showTrackingNotice ? t("WViBDk") : undefined}>
    {!settings && (error === "fetch"
      ? <ButtonSetting title={t("F8FvUy")} label={t("7NqTJn")} disabled={!account || !connected || isFetching} onClick={load} />
      : <Text role="status">{t("MKDeyL")}</Text>)}
    {preferences.map(({ category, label, description }) => <ToggleSetting key={category}
      title={t(label)} subtitle={t(description)} value={!!settings?.categories[category]} disabled={disabled}
      onChange={(enabled) => { void updateEmailCategory(category, enabled).catch(reportUpdateFailure); }} />)}
    <ButtonSetting title={t("Ra9Pwk")} label={t("KT1pBA")} variant="critical-secondary"
      disabled={disabled || unsubscribed} onClick={() => { void unsubscribeMarketingEmails().catch(reportUpdateFailure); }} />
  </Category>;
}
