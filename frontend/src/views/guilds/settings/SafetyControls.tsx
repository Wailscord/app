import { useId, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, Modal, RadioGroup, RadioIndicator, Spinner, Switch, Text, cx } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { t, tx } from "@/i18n";
import { ChevronSmallRightIcon, EnvelopeIcon, MobilePhoneIcon, TextIcon } from "@/icons";
import { canSendAlerts } from "@/stores/actions/guildSafety";
import { activityAlerts, alertsChannel } from "@/stores/actions/guildSafetyPolicy";
import { getGuildChannels } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { refreshed } from "@/stores/copyRefresh";
import { helpLink } from "@/views/settings/DataUsage";
import { Collapsible } from "./Collapsible";
import type { SafetyControls } from "./SafetySetup";

export function ActivityAlerts({ guild, busy, change }: SafetyControls) {
  const community = guild.features.includes("COMMUNITY");
  const [expanded, expand] = useState(!community);
  const allowed = useShallow((id: string) => getGuildChannels(id).filter((channel) => canSendAlerts(id, channel)));
  const channels = useAccess(() => allowed(guild.id));
  const selected = alertsChannel(guild);
  const name = channels.find((channel) => channel.id === selected)?.name;
  const enabled = activityAlerts(guild);
  const label = t("Qp98s9");
  const content = <>
    <Text tag="span" variant="body-md/semibold" color="text-strong">{label}</Text>
    <Text tag="span" variant="body-sm/medium">{t("Mg843t")}</Text>
    {!selected && <Text tag="span" variant="body-sm/medium" color="text-subtle">{t("lXJ+cv")}</Text>}
    {!expanded && name && <Text tag="span" variant="body-xs/medium" color="interactive-text-default" className="guildSafetyPill"><TextIcon size="xxs" />{name}</Text>}
  </>;
  const channel = <div className="guildAlertsChannel">
    <Text variant="body-md/medium" color="text-strong">{t("sMkYE8")}</Text>
    <SearchableSelect label={t("sMkYE8")} value={name ? selected ?? "" : ""} text={name ?? ""} disabled={busy || !channels.length} maxVisibleItems={5}
      options={(query) => channels.filter((item) => item.name?.toLowerCase().includes(query.trim().toLowerCase())).map((item) => ({ value: item.id, label: item.name }))}
      onChange={(value) => void change({ field: "safety_alerts_channel_id", value })} />
    <Text variant="body-xs/normal" color="text-subtle">{t("1QxN9N")}</Text>
  </div>;
  return <div className={cx("guildActivityAlerts", community && "guildSafetyCard")}>
    <div className="guildSafetyRow">
      {community ? <button className="guildSafetyDescription wc-focus-ring" type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
        <span className="guildSettingsMember">{content}</span>
      </button> : <div className="guildSettingsMember">{content}</div>}
      <Switch aria-label={label} disabled={busy || (!enabled && !selected)} checked={enabled} onChange={(value) => void change({ field: "raidAlerts", value })} />
    </div>
    {community ? <Collapsible open={expanded}>{channel}</Collapsible> : channel}
  </div>;
}

const tones = { green: "var(--status-positive)", yellow: "var(--status-warning)", orange: "var(--orange-360)", red: "var(--border-feedback-critical)" };

function levels() {
  return [
    { value: "1", label: t("SsCK8I"), description: t("8GCOX6"), tone: tones.green },
    { value: "2", label: t("WwNoR4"), description: t("VS14ga", { min: 5 }), tone: tones.yellow },
    { value: "3", label: t("I2jMUF"), description: t("r+b3I4", { min: 10 }), tone: tones.orange },
    { value: "4", label: t("cJY8w9"), description: t("PWaKme"), tone: tones.red },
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
      <ChevronSmallRightIcon size="md" />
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

function LevelText({ title, detail }: { title?: string; detail?: string }) {
  return <span>
    <Text tag="span" variant="body-sm/medium" color="interactive-text-active">{title}</Text>
    <Text tag="span" variant="body-sm/normal" color="interactive-text-default">{detail}</Text>
  </span>;
}

export function LevelPicker({ guild, busy, change, field }: SafetyControls & { field: "verification_level" | "explicit_content_filter" }) {
  const [open, expand] = useState(false);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const verification = field === "verification_level", community = guild.features.includes("COMMUNITY");
  const options = verification ? [{ value: "0", label: t("PEzffq"), description: t(community ? "j9WtHx" : "nDQy0p"), disabled: community, tone: undefined },
    ...levels().map((level) => ({ ...level, disabled: false }))] : [
    { value: "2", label: t("iHuPE6"), description: t("Z+yUWF"), disabled: false, tone: tones.red },
    { value: "1", label: t("ynfFaI"), description: t(community ? "j9WtHx" : "3fRIN4"), disabled: community, tone: tones.yellow },
    { value: "0", label: t("VbSyAx"), description: t(community ? "j9WtHx" : "M6GNsJ"), disabled: community, tone: undefined },
  ];
  const value = String(guild[field] ?? 0);
  const current = options.find((option) => option.value === value);
  const title = t(verification ? "TxESJG" : "eBd+Uv");
  async function save(choice: string) {
    setSaving(true);
    if (await change({ field, value: Number(choice) })) expand(false);
    setSaving(false);
  }
  return <section className="guildLevel" aria-labelledby={id}>
    <div><Text id={id} variant="body-md/semibold" color="text-strong">{t(verification ? refreshed("DpRdYK", "dNN9LL") : "bPgfJz")}</Text>
      <Text variant="body-sm/normal">{verification ? tx("iuRk2j") : tx("BI4ukC", { helpdeskArticle: "115000068672", $link: helpLink })}</Text></div>
    <div className="guildLevelPicker">
      <button type="button" className="guildLevelCard wc-focus-ring" aria-expanded={open} disabled={busy} style={{ borderInlineStart: open || !current?.tone ? undefined : `3px solid ${current.tone}` }}
        onClick={() => expand(!open)}>
        <LevelText title={open ? title : current?.label} detail={open ? `(${current?.label ?? t("PoWNfe")})` : current?.description} />
        {saving ? <Spinner type="pulsingEllipsis" /> : <Text tag="span" variant="body-sm/medium" color="text-brand" className="guildLevelChange">{t("GEgsA4")}</Text>}
      </button>
      <Collapsible open={open}><div className="guildLevelOptions" role="radiogroup" aria-label={title}>
        {options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={option.value === value} className="guildLevelCard wc-focus-ring"
          disabled={busy || option.disabled} style={{ borderInlineStart: option.tone && `3px solid ${option.tone}` }}
          onClick={() => { if (option.value !== value) void save(option.value); }}>
          <LevelText title={option.label} detail={option.description} /><RadioIndicator standalone selected={option.value === value} disabled={option.disabled} />
        </button>)}
      </div></Collapsible>
    </div>
  </section>;
}
