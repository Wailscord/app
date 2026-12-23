import { useEffect, useState } from "react";
import { Button, Modal, Text, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, CircleInformationIcon } from "@/icons";
import { saveGuildSettings } from "@/stores/actions/guildSettings";
import { updateUserSettings } from "@/stores/actions/misc";
import { getRoleRisks, removeRiskyPermissions } from "@/stores/actions/roles";
import { useAccess } from "@/stores/channelAccess";
import { useGuildExperimentBucket } from "@/stores/experiments";
import { getGuild, useGuild } from "@/stores/guild";
import { can } from "@/stores/permission";
import { getRolePreview } from "@/stores/rolePreview";
import { setting, useUserSetting } from "@/stores/userSettings";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { openModal } from "@/views/menus/shared";
import { RiskList } from "./settings/RiskyPermissions";
import "./communitySafetyPrompt.css";

const experiment = murmurhash3("2022-11_default_disable_mass_mention");

function dismissedBytes(guildId: string) {
  const saved = setting("guilds", "guilds", guildId, "dismissedGuildContent");
  return typeof saved === "string" && saved ? atob(saved) : "\0";
}

function dismissPrompt(guildId: string) {
  return updateUserSettings(() => {
    const bytes = dismissedBytes(guildId);
    if (bytes.charCodeAt(0) & 1) return null;
    return { guilds: { guilds: { [guildId]: { dismissedGuildContent: btoa(String.fromCharCode(bytes.charCodeAt(0) | 1) + bytes.slice(1)) } } } };
  });
}

type Step = "review" | "saving" | "done";

function SafetyPrompt({ guild, everyone, notifications, onClose }: { guild: Guild; everyone: boolean; notifications: boolean; onClose: () => void }) {
  const [risks] = useState(() => getRoleRisks(guild.id));
  const [step, setStep] = useState<Step>("review");
  const [error, setError] = useState("");
  const close = () => { void dismissPrompt(guild.id).catch(() => undefined); onClose(); };
  async function save() {
    if (step === "done") { close(); return; }
    if (step === "saving" || !risks) return;
    setStep("saving");
    setError("");
    try {
      if (everyone && getRoleRisks(guild.id)?.enabled) await removeRiskyPermissions(guild.id, risks.enabled);
      if (notifications) await saveGuildSettings(guild.id, { default_message_notifications: 1 });
      if (everyone) setStep("done");
      else close();
    } catch {
      setStep("review");
      setError(t("iLdiqY"));
    }
  }
  const info = t("3h2WyM");
  return <Modal title={t(everyone ? "7/ux15" : "sRcn4z")} subtitle={t(everyone ? "aliKPx" : "F4KDOH")} size="medium" dismissable={step !== "saving"} onClose={close} footer={<>
    {step === "review" && <Button variant="secondary" onClick={close}>{t("gWQZvr")}</Button>}
    <Button submitting={step === "saving"} disabled={!risks} onClick={() => void save()}>{t(step === "done" ? "mVuDq5" : everyone ? "R7GC7b" : "iOSdAW")}</Button>
  </>}>
    <div className="communitySafetyPrompt">
      {notifications && <div><CircleCheckIcon size="md" color="var(--icon-feedback-positive)" /><Text>{tx("K8Eg4P", { infoHook: (_, key) =>
        <Tooltip key={key} text={info}><span tabIndex={0} role="img" aria-label={info}><CircleInformationIcon size="xs" /></span></Tooltip> })}</Text></div>}
      {everyone && <div><CircleCheckIcon size="md" color="var(--icon-feedback-positive)" /><Text>{t("LfeFFr")} <strong>@everyone</strong></Text></div>}
      {risks && everyone && <div className="guildRoleReview">
        {step === "done" ? <RiskList mask={risks.visible} title="FgMS6i" />
          : <><RiskList mask={risks.enabled} enabled title={step === "saving" ? "xU8RDk" : "0WZKI4"} /><RiskList mask={risks.visible & ~risks.enabled} title="Yo5qlq" /></>}
      </div>}
      {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    </div>
  </Modal>;
}

export function CommunitySafetyPrompt({ guildId }: { guildId: string }) {
  const guild = useGuild(guildId);
  const enrolled = useGuildExperimentBucket(guildId, experiment) === 1;
  const manager = useAccess(() => can(Permissions.MANAGE_GUILD, getGuild(guildId)));
  const everyone = useAccess(() => !!getRoleRisks(guildId)?.enabled);
  const dismissed = useUserSetting(() => (dismissedBytes(guildId).charCodeAt(0) & 1) !== 0);
  const notifications = guild?.default_message_notifications === 0;
  const show = enrolled && manager && !dismissed && (everyone || notifications) && !!guild?.features.includes("COMMUNITY") && !getRolePreview(guildId);
  useEffect(() => {
    const target = getGuild(guildId);
    if (show && target) openModal((close) => <SafetyPrompt guild={target} everyone={everyone} notifications={notifications} onClose={close} />);
  }, [guildId, show]);
  return null;
}
