import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, Switch, Text, useEscapeLayer } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { ArrowSmallLeftIcon } from "@/icons";
import type { GuildSettingsTab } from "@/markdown/guildLinks";
import { usePhone } from "@/platform/phone";
import { saveSafetySetting, type SafetyChange } from "@/stores/actions/guildSafety";
import { memberListFeature, reportingPilot } from "@/stores/actions/guildSafetyPolicy";
import { assetURL } from "@/utils/cdn";
import { ToggleSetting } from "@/views/settings/ui";
import { AutoMod } from "./AutoMod";
import { ActivityAlerts, LevelPicker, VerificationLevel } from "./SafetyControls";
import { useChecklist } from "./safetyChecklist";
import { VerificationRole } from "./VerificationRole";
import "./safetySetup.css";

export type SafetyPage = Extract<GuildSettingsTab, "moderation" | "safety" | `safety-${string}`>;
type Navigate = (page: SafetyPage) => void;
export interface SafetyControls {
  guild: Guild;
  busy: boolean;
  change: (change: SafetyChange) => Promise<boolean>;
}
interface Props {
  guild: Guild;
  page: SafetyPage;
  busy: boolean;
  navigate: Navigate;
  onRule: (name?: string) => void;
  permissions: (controls: SafetyControls) => ReactNode;
}

function Checklist({ guild, navigate }: Pick<Props, "guild" | "navigate">) {
  const steps = useChecklist(guild);
  return <div className="guildSafetyChecklist">
    {steps.map(({ page, icon, title, detail }) => <div key={page} className="guildSafetyStep" role="group" aria-label={title}>
      <img width={40} height={40} alt="" src={assetURL(icon)} />
      <div className="guildSettingsMember">
        <Heading variant="heading-sm/semibold" color="text-strong">{title}</Heading>
        <Text variant="body-xs/medium">{detail}</Text>
      </div>
      <Button variant="secondary" size="small" aria-label={`${t("bt75uw")} ${title}`} onClick={() => navigate(page)}>{t("bt75uw")}</Button>
    </div>)}
  </div>;
}

function Automatic({ title, detail }: { title: string; detail?: string }) {
  return <div className="guildSafetyCard guildSafetyRow">
    <div className="guildSettingsMember">
      <Text variant="body-md/semibold" color="text-strong">{title}</Text>
      {detail && <Text variant="body-sm/medium">{detail}</Text>}
    </div>
    <div title={t("NQ4nCp")}><Switch aria-label={title} checked disabled /></div>
  </div>;
}

function SafetyContent({ controls, page, navigate, onRule, permissions }: Pick<Props, "page" | "navigate" | "onRule" | "permissions"> & { controls: SafetyControls }) {
  const { guild, busy, change } = controls;
  switch (page) {
    case "safety-permissions": return permissions(controls);
    case "safety-automod": return <AutoMod {...controls} onRule={onRule} />;
    case "safety-raid": return <>
      <Heading variant="heading-lg/semibold">{t("53eF5o")}</Heading>
      <ActivityAlerts {...controls} />
      <Automatic title={t("gOkFfI")} />
      <Automatic title={t("r3esyC")} />
    </>;
    case "safety-spam": return <>
      <Heading variant="heading-lg/semibold">{t("O0SfFy")}</Heading>
      <VerificationLevel {...controls} key={guild.verification_level} />
      <Automatic title={t("QiONL5")} detail={t("dSRTMB")} />
      <Automatic title={t("f+8F8F")} detail={t("qChrI2")} />
      <Automatic title={t("EkSAHZ")} />
      <Automatic title={t("7cAQmj")} />
    </>;
  }
  return <>
    <Heading variant="heading-lg/semibold">{t("suhY+Y")}</Heading>
    {guild.features.includes(reportingPilot) && <ToggleSetting title={t("/xIz7G")} subtitle={t("uUMXyu")} disabled={busy}
      value={guild.moderator_reporting?.moderator_reporting_enabled ?? false}
      onChange={(value) => void change({ field: "moderator_reporting_enabled", value })} />}
    {page === "safety" ? <Checklist guild={guild} navigate={navigate} /> : <>
      <ToggleSetting title={t("jDarmy")} subtitle={t("/ee7yK")} disabled={busy} value={guild.features.includes(memberListFeature)}
        onChange={(value) => void change({ field: "memberList", value })} />
      <Text variant="body-sm/normal" color="text-subtle">{t("JxO63z")}</Text>
      <LevelPicker {...controls} field="verification_level" />
      {permissions(controls)}
      <LevelPicker {...controls} field="explicit_content_filter" />
    </>}
    <VerificationRole guild={guild} disabled={busy} />
    {page === "moderation" && <ActivityAlerts {...controls} />}
  </>;
}

export function useSafetyControls(guild: Guild, busy: boolean) {
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function change(next: SafetyChange) {
    if (busy || saving) return false;
    setSaving(true);
    setError("");
    try {
      await saveSafetySetting(guild, next, () => active.current);
      return active.current;
    } catch {
      if (active.current) setError(t(next.field === "raidAlerts" || next.field === "safety_alerts_channel_id" ? "46Rs3v" : "iLdiqY"));
      return false;
    } finally { if (active.current) setSaving(false); }
  }
  return { controls: { guild, busy: busy || saving, change }, error };
}

export function SafetySetup({ guild, page, busy, navigate, onRule, permissions }: Props) {
  const { controls, error } = useSafetyControls(guild, busy);
  const nested = page !== "safety" && page !== "moderation";
  useEscapeLayer(() => navigate("safety"), usePhone() && nested);
  return <div className="guildSafetySetup">
    {nested && <button type="button" className="guildSafetyBack wc-focus-ring" onClick={() => navigate("safety")}>
      <ArrowSmallLeftIcon size="sm" /><Text tag="span" variant="body-sm/semibold">{t("13/7kX")}</Text>
    </button>}
    <SafetyContent controls={controls} page={page} navigate={navigate} onRule={onRule} permissions={permissions} />
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </div>;
}
