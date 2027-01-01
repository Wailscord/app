import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/common";
import { Notice } from "@/components/common/Notice";
import { useDeadline } from "@/components/common/useDeadline";
import { t, tx, type MessageKey } from "@/i18n";
import { ArrowSmallLeftIcon, NitroWheelIcon, XSmallIcon } from "@/icons";
import { showToast } from "@/extensions/registry";
import { readJSON, writeJSON } from "@/stores/core";
import { DiscoveryContent, dismissDiscoveryContent, dismissDiscoveryObject, isDiscoveryObjectDismissed, useDiscoveryContent } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { getGuild, useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { clearMentionRaid, dismissMentionRaid, useMentionRaids } from "@/stores/mentionRaid";
import { useNoticeDismissal } from "@/stores/noticeDismissal";
import { giftWindow, loadGiftEnding, loadPremiumReminders, premiumReminders, usePremiumReminders, type Reminder, type ReminderKind } from "@/stores/premiumReminders";
import { dismissReturnNotice, useReturnNotice } from "@/stores/returnNotice";
import { acknowledgeMaintenance, activeMaintenance, useStartupFacts } from "@/stores/startupFacts";
import { useCurrentUser } from "@/stores/user";
import { openGuildSettings } from "@/views/guilds/settings";
import { openGiftEnding, openUncancelWinback } from "@/views/nitroSubscription/Winback";
import { useSettingsRuntime } from "@/views/settings/runtime";
import { openSettings } from "@/views/settings/store";
import { setStreamerMode, useStreamerMode } from "@/views/settings/streamerMode";

const HOUR = 3_600_000;
const GIFT_ENDING_NOTICE = 911;
const article = (id: string) => `https://support.discord.com/hc/articles/${id}`;
const reportFailure = (error: unknown) => {
  if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("F8FvUy"), { kind: "error" });
};

export function ReturnNotice({ children }: { children: ReactNode }) {
  const notice = useReturnNotice();
  if (!notice) return children;
  return <div role="status" className="notice_notice backNotice">
    <button className="notice_closeButton wc-focus-ring" aria-label={t("WAI6xu")} onClick={dismissReturnNotice}><XSmallIcon size="sm" className="notice_closeIcon" /></button>
    <Button variant="overlay-secondary" size="small" icon={ArrowSmallLeftIcon} onClick={() => { dismissReturnNotice(); notice.back(); }}>{t(notice.label)}</Button>
  </div>;
}

export function SystemNotice({ children }: { children: ReactNode }) {
  const release = useSettingsRuntime((s) => s.boot?.build.osRelease);
  const { dismissed, dismiss } = useNoticeDismissal("hideMacOSDeprecationMessageNotice");
  const kernel = Number.parseInt(release ?? "", 10);
  if (!(kernel < 22)) return children;
  if (dismissed) return null;
  const help = kernel === 21 ? "42846930613783" : kernel === 20 ? "41117240080151" : "20900540446231";
  return <Notice kind="warning" message={tx("q8VPLo", { helpCenterLink: article(help) })} onDismiss={() => dismiss(Date.now() + 5 * 24 * HOUR)} />;
}

export function MentionRaidNotice({ guildId, account, children }: { guildId: string; account: string; children: ReactNode }) {
  const detected = useMentionRaids((s) => s.guilds.has(guildId));
  const guild = useGuild(guildId);
  const { dismissed, dismiss } = useNoticeDismissal(`hideAutoModerationMentionRaidDetectionNotice:${account}`);
  if (!detected || dismissed || !guild?.features.includes("COMMUNITY")) return children;
  const until = () => Date.now() + 2 * HOUR;
  return <Notice kind="warning" message={t("B8ruyY")}
    action={{ text: t("oX14El"), onClick: () => {
      clearMentionRaid(guildId).then(() => { if (!useMentionRaids.getState().guilds.has(guildId)) dismiss(until()); }).catch(reportFailure);
    } }}
    secondary={{ text: t("1R7QIx"), onClick: () => { if (getGuild(guildId)) openGuildSettings(guildId, "automod"); } }}
    onDismiss={() => { dismissMentionRaid(guildId); dismiss(until()); }} />;
}

export function StreamerModeNotice({ children }: { children: ReactNode }) {
  const enabled = useStreamerMode((s) => s.enabled);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => { if (!enabled) setDismissed(false); }, [enabled]);
  if (!enabled) return children;
  if (dismissed) return null;
  return <Notice kind="info" color="StreamerMode" message={t("iEgBXp")} onDismiss={() => setDismissed(true)}
    action={{ text: t("R9GHya"), onClick: () => setStreamerMode({ enabled: false }) }} />;
}

export function MaintenanceNotice({ children }: { children: ReactNode }) {
  useStartupFacts((s) => s.v);
  const maintenance = activeMaintenance();
  useDeadline(maintenance?.end ?? Infinity);
  if (!maintenance) return children;
  const { id, start } = maintenance;
  return <Notice kind="info" message={tx("yb96S+", { start })} link={{ text: t("hvVgAZ"), href: `https://discordstatus.com/incidents/${id}` }}
    onDismiss={() => acknowledgeMaintenance(id)} />;
}

const reminderText: Record<Exclude<ReminderKind, "pastDueOneTime">, [message: MessageKey[], action: MessageKey[]]> = {
  giftEnding: [["SD+D4u"], ["YScQSF"]],
  uncancel: [["fXv4wm", "ZOHZMr", "outyHh"], ["BkbUPM", "Px978X", "LW5tCE"]],
  missingPayment: [["b6QUvf", "tURZ/M", "AyC74I"], ["lboF5O", "4UPwOq", "P/VvGb"]],
  pastDueInvalid: [["LlZaoX"], ["Zpd+Yq"]],
  pastDueMissing: [["30YfCr"], ["U5pKWA"]],
  reactivate: [["0KFB2B"], ["pyYSiO"]],
};
const dismissKeys: Record<Exclude<ReminderKind, "giftEnding" | "reactivate">, string> = {
  uncancel: "hideUncancelReminder", missingPayment: "hideMissingPaymentReminder", pastDueInvalid: "hidePastDueInvalidPaymentReminder",
  pastDueMissing: "hidePastDueMissingPaymentReminder", pastDueOneTime: "hidePastDueOneTimePaymentReminder",
};

function ReminderNotice({ reminder, dismiss }: { reminder: Reminder; dismiss(): void }) {
  const { kind, premiumType, days } = reminder;
  const promotion = kind === "giftEnding" || kind === "uncancel" || kind === "reactivate";
  const color = !promotion ? undefined : kind === "uncancel" && premiumType === 1 ? "PremiumTier1" : kind === "uncancel" && premiumType === 3 ? "PremiumTier0" : undefined;
  const open = (section: string) => {
    dismiss();
    if (kind === "giftEnding") openGiftEnding(days);
    else if (kind === "uncancel") openUncancelWinback(days, premiumType);
    else openSettings(section);
  };
  if (kind === "pastDueOneTime") {
    return <Notice kind="warning" message={t("zxU0Kp", { daysPastDue: days })} action={{ text: t("q8rxeS"), onClick: () => open("subscriptions") }} onDismiss={dismiss} />;
  }
  const [messages, actions] = reminderText[kind];
  const variant = messages.length === 1 ? 0 : premiumType === 1 ? 0 : premiumType === 3 ? 1 : 2;
  return <Notice kind={promotion ? "nitro" : kind === "pastDueInvalid" ? "critical" : "warning"} color={color}
    icon={kind === "giftEnding" || kind === "uncancel" ? NitroWheelIcon : undefined} message={t(messages[variant], { daysLeft: days })} onDismiss={dismiss}
    action={{ text: t(actions[variant]), onClick: () => open(kind === "reactivate" ? "nitro" : "subscriptions") }} />;
}

export function PremiumNotice({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  const loaded = usePremiumReminders((s) => s.account === user?.id ? s.loaded : undefined);
  const { connected, generation } = useLurkingStore();
  const [, refresh] = useState(0);
  const reactivate = useDiscoveryContent(DiscoveryContent.NAGBAR_NOTICE_PREMIUM_REACTIVATE, loaded?.endedAt != null);
  useEffect(() => {
    if (connected) void loadPremiumReminders().catch(() => undefined);
  }, [connected, generation, user?.id, user?.premium_type]);
  const winback = useExperimentBucket("2026-12-gift-nitro-expiration-winback") === 1;
  const gift = user && loaded && giftWindow({ user, ...loaded });
  const ending = !!gift && gift.start <= Date.now() && Date.now() < gift.end;
  useDeadline(!gift ? Infinity : ending ? gift.end : gift.start);
  useEffect(() => {
    if (connected && ending) void loadGiftEnding().catch(() => undefined);
  }, [connected, generation, ending, gift?.end]);
  const invoice = loaded?.giftInvoice ?? "0";
  const shown = ({ kind }: Reminder) => {
    if (kind === "giftEnding") return winback && !isDiscoveryObjectDismissed(GIFT_ENDING_NOTICE, invoice);
    return kind === "reactivate" ? reactivate : readJSON<number>(`${dismissKeys[kind]}:${user?.id}`, 0) <= Date.now();
  };
  const reminder = user && loaded && premiumReminders({ user, ...loaded }).find(shown);
  if (!reminder) return children;
  const { kind, until } = reminder;
  return <ReminderNotice key={kind} reminder={reminder} dismiss={() => {
    if (kind === "reactivate") return void dismissDiscoveryContent(DiscoveryContent.NAGBAR_NOTICE_PREMIUM_REACTIVATE).catch(reportFailure);
    if (kind === "giftEnding") void dismissDiscoveryObject(GIFT_ENDING_NOTICE, invoice).catch(reportFailure);
    else writeJSON(`${dismissKeys[kind]}:${user?.id}`, until);
    refresh((n) => n + 1);
  }} />;
}
