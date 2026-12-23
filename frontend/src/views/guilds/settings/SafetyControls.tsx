import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, FormItem, Modal, RadioGroup, Select, Switch, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallRightIcon, EnvelopeIcon, MobilePhoneIcon } from "@/icons";
import { canSendAlerts } from "@/stores/actions/guildSafety";
import { activityAlerts, alertsChannel } from "@/stores/actions/guildSafetyPolicy";
import { getGuildChannels } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { refreshed } from "@/stores/copyRefresh";
import { helpLink } from "@/views/settings/DataUsage";
import type { SafetyControls } from "./SafetySetup";

export function ActivityAlerts({ guild, busy, change }: SafetyControls) {
  const community = guild.features.includes("COMMUNITY");
  const [expanded, expand] = useState(!community);
  const allowed = useShallow((id: string) => getGuildChannels(id).filter((channel) => canSendAlerts(id, channel)));
  const channels = useAccess(() => allowed(guild.id));
  const selected = alertsChannel(guild);
  const name = channels.find((c) => c.id === selected)?.name;
  const enabled = activityAlerts(guild);
  const Arrow = expanded ? ChevronSmallDownIcon : ChevronSmallRightIcon;
  const label = t("Qp98s9");
  const content = <>
    <Text tag="span" variant="body-md/semibold" color="text-strong">{label}</Text>
    <Text tag="span" variant="body-sm/medium">{t("Mg843t")}</Text>
    {!selected && <Text tag="span" variant="body-sm/medium" color="text-subtle">{t("lXJ+cv")}</Text>}
    {!expanded && name && <Text tag="span" variant="body-xs/medium" className="guildSafetyPill">#{name}</Text>}
  </>;
  return <div className="guildSafetyCard guildActivityAlerts">
    <div className="guildSafetyRow">
      {community ? <button className="guildSafetyDescription wc-focus-ring" type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
        <span className="guildSettingsMember">{content}</span><Arrow size="sm" />
      </button> : <div className="guildSettingsMember">{content}</div>}
      <Switch aria-label={label} disabled={busy || (!enabled && !selected)} checked={enabled} onChange={(value) => void change({ field: "raidAlerts", value })} />
    </div>
    {expanded && <div className="guildAlertsChannel">
      <FormItem title={t("sMkYE8")}>
        <Select aria-label={t("sMkYE8")} value={name ? selected : null} disabled={busy || !channels.length} placeholder={t("N+T69y")}
          options={channels.map(({ id, name }) => ({ value: id, label: `#${name}` }))}
          onChange={(value) => void change({ field: "safety_alerts_channel_id", value })} />
        <Text variant="body-sm/normal" color="text-subtle">{t("1QxN9N")}</Text>
      </FormItem>
    </div>}
  </div>;
}

function levels() {
  return [
    { value: "1", label: t("SsCK8I"), description: t("8GCOX6") },
    { value: "2", label: t("WwNoR4"), description: t("VS14ga", { min: 5 }) },
    { value: "3", label: t("I2jMUF"), description: t("r+b3I4", { min: 10 }) },
    { value: "4", label: t("cJY8w9"), description: t("PWaKme") },
  ];
}

export function VerificationLevel({ guild, busy, change }: SafetyControls) {
  const [choice, setChoice] = useState<string>();
  const [failed, setFailed] = useState(false);
  const options = levels();
  const current = options.find((option) => Number(option.value) === guild.verification_level);
  const Icon = guild.verification_level === 4 ? MobilePhoneIcon : EnvelopeIcon;
  async function save(value: string) {
    setFailed(false);
    if (await change({ field: "verification_level", value: Number(value) })) setChoice(undefined);
    else setFailed(true);
  }
  return <>
    <button className="guildSafetyCard guildSafetyRow wc-focus-ring" type="button" disabled={busy}
      onClick={() => { setChoice(current?.value ?? ""); setFailed(false); }}>
      <span className="guildSettingsMember">
        <Text tag="span" variant="body-md/semibold" color="text-strong">{t(refreshed("DpRdYK", "dNN9LL"))}</Text>
        <Text tag="span" variant="body-sm/medium">{t("mA17eD")}</Text>
        {current && <Text variant="body-xs/medium" tag="span" className="guildSafetyPill"><Icon size="xs" />{current.label}</Text>}
      </span>
      <ChevronSmallRightIcon size="sm" />
    </button>
    {choice !== undefined && <Modal title={t("DpRdYK")} subtitle={tx("iuRk2j")} onClose={() => setChoice(undefined)} dismissable={!busy} footer={<>
      <Button variant="secondary" disabled={busy} onClick={() => setChoice(undefined)}>{t("ETE/oC")}</Button>
      <Button submitting={busy} disabled={!choice} onClick={() => void save(choice)}>{t("R3BPH+")}</Button>
    </>}>
      <RadioGroup aria-label={t("DpRdYK")} options={options} disabled={busy} value={choice} onChange={setChoice} />
      {failed && <Text role="alert" color="text-feedback-critical">{t("iLdiqY")}</Text>}
    </Modal>}
  </>;
}

export function LevelPicker({ guild, busy, change, field }: SafetyControls & { field: "verification_level" | "explicit_content_filter" }) {
  const [open, expand] = useState(false);
  const verification = field === "verification_level", community = guild.features.includes("COMMUNITY");
  const options = verification ? [{ value: "0", label: t("PEzffq"), description: t("nDQy0p") }, ...levels()] : [
    { value: "2", label: t("iHuPE6"), description: t("Z+yUWF") },
    { value: "1", label: t("ynfFaI"), description: t(community ? "j9WtHx" : "3fRIN4"), disabled: community },
    { value: "0", label: t("VbSyAx"), description: t(community ? "j9WtHx" : "M6GNsJ"), disabled: community },
  ];
  const value = String(guild[field] ?? 0);
  const current = options.find((option) => option.value === value);
  const title = t(verification ? "TxESJG" : "eBd+Uv");
  return <FormItem title={t(verification ? refreshed("DpRdYK", "dNN9LL") : "bPgfJz")}>
    <Text variant="body-sm/normal">{verification ? tx("iuRk2j") : tx("BI4ukC", { helpdeskArticle: "115000068672", $link: helpLink })}</Text>
    <button type="button" className="guildSafetyCard guildSafetyRow wc-focus-ring" aria-expanded={open} disabled={busy} onClick={() => expand(!open)}>
      <span className="guildSettingsMember">
        <Text tag="span" variant="body-md/semibold">{open ? title : current?.label}</Text>
        <Text tag="span" variant="body-sm/normal">{open ? current?.label : current?.description}</Text>
      </span>
      <Text tag="span" variant="body-sm/medium">{t("GEgsA4")}</Text>
    </button>
    {open && <RadioGroup aria-label={title} options={options} disabled={busy} value={value}
      onChange={async (selection) => { if (await change({ field, value: Number(selection) })) expand(false); }} />}
  </FormItem>;
}
