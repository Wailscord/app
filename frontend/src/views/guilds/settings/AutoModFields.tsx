import { useMemo, useState, type ReactNode } from "react";
import { Button, Checkbox, Heading, Select, Text, TextArea, TextInput } from "@/components/common";
import { ChannelType, type Guild } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { ArrowSmallDownIcon, AtIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, MinusIcon, PlusSmallIcon, ShieldAtIcon, XSmallIcon } from "@/icons";
import { can, useGuildChannels, useSortedRoles } from "@/stores";
import { Trigger, joinWords, splitWords, wordError, type Filter, type RuleInput, type TriggerMetadata } from "@/stores/actions/autoModRules";
import type { InstalledApplication } from "@/stores/actions/guildIntegrations";
import { Permissions } from "@/utils/permissions";
import { AssignmentPicker, channelAssignment, roleAssignment, type AssignmentOption } from "./AssignmentPicker";
import { Responses } from "./AutoModActions";
import { RegexPatterns } from "./AutoModRegex";

const presets: { value: number; label: MessageKey; detail: MessageKey }[] = [
  { value: 1, label: "I+BDrH", detail: "hISCms" },
  { value: 3, label: "xjK2M/", detail: "oJYXBG" },
  { value: 2, label: "URSMet", detail: "oRQDBs" },
];

interface FieldProps {
  guild: Guild;
  filter: Filter;
  draft: RuleInput;
  busy: boolean;
  change: (patch: Partial<RuleInput>) => void;
}

function Step({ step, title, children }: { step: number; title: MessageKey; children?: ReactNode }) {
  return <section className="autoModStep">
    <Text tag="span" variant="body-sm/semibold" className="autoModStepNumber">{step}</Text>
    <div className="autoModStepBody">
      <Heading level={3} variant="heading-md/medium" className="autoModStepTitle">{t(title)}</Heading>
      {children && <div className="autoModStepContent">{children}</div>}
    </div>
  </section>;
}

function Words({ initial, limit, label, hint, disabled, onChange }: {
  initial?: string[]; limit: number; label: MessageKey; hint: string; disabled: boolean; onChange: (words: string[]) => void;
}) {
  const [text, setText] = useState(() => joinWords(initial ?? []));
  const words = initial ?? [];
  const error = wordError(words, limit);
  return <div className="autoModStack">
    <div className="autoModWords">
    <TextArea spellCheck={false} value={text} disabled={disabled} aria-label={t(label)} placeholder={t("UyaxJy")} aria-invalid={!!error}
      onChange={(value) => { setText(value); onChange(splitWords(value)); }}
      onPaste={(event) => {
        const field = event.currentTarget, pasted = event.clipboardData.getData("text");
        if (!/[\n,]/.test(pasted)) return;
        event.preventDefault();
        const entries = splitWords(field.value.slice(0, field.selectionStart) + pasted + field.value.slice(field.selectionEnd));
        setText(joinWords(entries));
        onChange(entries);
      }} />
    <Text variant="body-xs/normal" color="text-muted" className="autoModCount">{words.length} / {limit}</Text>
    </div>
    <Text variant={error ? "body-xs/medium" : "body-xs/normal"} color={error ? "text-feedback-critical" : "text-default"} role={error ? "alert" : undefined}>{error ?? hint}</Text>
  </div>;
}

function Optional({ label, open, children }: { label: MessageKey; open: boolean; children: ReactNode }) {
  const [expanded, expand] = useState(open);
  const Arrow = expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  return <div className="autoModOptional">
    <button type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
      <Text tag="span" variant="body-sm/medium">{t(label)}</Text><Arrow size="md" />
    </button>
    {expanded && children}
  </div>;
}

function AllowList({ draft, busy, limit, update }: { draft: RuleInput; busy: boolean; limit: number; update: (patch: TriggerMetadata) => void }) {
  const words = draft.trigger_metadata.allow_list;
  return <Optional label="lbE2Nm" open={!!words?.length}>
    <Words label="lbE2Nm" initial={words} limit={limit} hint={t("qm7UZ8")} disabled={busy} onChange={(allow_list) => update({ allow_list })} />
  </Optional>;
}

function MentionLimit({ value, disabled, onChange }: { value?: number; disabled: boolean; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value ?? ""));
  const current = Number(text) || 0;
  const set = (next: number) => { const limit = Math.min(50, Math.max(1, next)); setText(String(limit)); onChange(limit); };
  return <div className="autoModStepper">
    <Button variant="icon-only" size="small" icon={MinusIcon} aria-label={t("k+ohJm")} disabled={disabled || current <= 1} onClick={() => set(current - 1)} />
    <TextInput aria-label={t("s/26oQ")} inputMode="numeric" value={text} disabled={disabled} onChange={(next) => {
      const number = Number.parseInt(next, 10);
      if (!next) { setText(""); onChange(1); } else if (!Number.isNaN(number)) set(number);
    }} />
    <Button variant="icon-only" size="small" icon={PlusSmallIcon} aria-label={t("w8Sc4B")} disabled={disabled || current >= 50} onClick={() => set(current + 1)} />
  </div>;
}

function MentionFields({ guild, draft, busy, update }: Pick<FieldProps, "guild" | "draft" | "busy"> & { update: (patch: TriggerMetadata) => void }) {
  const { mention_total_limit: limit, mention_raid_protection_enabled: raid } = draft.trigger_metadata;
  return <>
    <div className="autoModOption">
      <AtIcon size="md" color="var(--text-muted)" />
      <div className="autoModOptionText">
        <Heading level={4} variant="heading-xs/semibold">{t("s/26oQ")}</Heading>
        <Text variant="body-xs/medium" color="interactive-text-default">{t("8uW4/N")}</Text>
      </div>
      <MentionLimit value={limit} disabled={busy} onChange={(mention_total_limit) => update({ mention_total_limit })} />
    </div>
    {guild.features.includes("COMMUNITY") && <div className="autoModOption">
      <ShieldAtIcon size="md" color="var(--text-muted)" />
      <div className="autoModOptionText">
        <Heading level={4} variant="heading-xs/semibold">{t("XnuC9g")}</Heading>
        <Text variant="body-xs/medium" color="interactive-text-default">{t("EDBe5m")}</Text>
      </div>
      <Checkbox checked={!!raid} disabled={busy} aria-label={t("XnuC9g")} onChange={(mention_raid_protection_enabled) => update({ mention_raid_protection_enabled })} />
    </div>}
  </>;
}

function AppFields({ draft, busy, apps, change }: Pick<FieldProps, "draft" | "busy" | "change"> & { apps?: InstalledApplication[] }) {
  if (apps && !apps.length) return <Text variant="body-sm/normal" color="text-muted">{t("7/h5vj")}</Text>;
  return <div className="autoModStack">
    <Text variant="body-sm/normal" color="text-subtle">{t("kHNeDa")}</Text>
    <Select aria-label={t("tWkvsa")} placeholder={t("V+Iv+U")} disabled={busy || !apps} value={draft.trigger_metadata.application_id}
      options={(apps ?? []).map(({ id, name }) => ({ value: id, label: name }))}
      onChange={(id) => change({ name: apps?.find((app) => app.id === id)?.name ?? draft.name, trigger_metadata: { application_id: id } })} />
  </div>;
}

function TriggerFields({ guild, filter, draft, busy, change, apps }: FieldProps & { apps?: InstalledApplication[] }) {
  const meta = draft.trigger_metadata;
  const update = (patch: TriggerMetadata) => change({ trigger_metadata: { ...meta, ...patch } });
  switch (filter.type) {
    case Trigger.Spam: return null;
    case Trigger.App: return <AppFields draft={draft} busy={busy} change={change} apps={apps} />;
    case Trigger.Mention: return <MentionFields guild={guild} draft={draft} busy={busy} update={update} />;
    case Trigger.Preset: {
      const selected = meta.presets ?? [];
      return <>
        {presets.map(({ value, label, detail }) => <Checkbox key={value} checked={selected.includes(value)} description={t(detail)} disabled={busy}
          onChange={(checked) => update({ presets: checked ? [...selected, value] : selected.filter((item) => item !== value) })}>{t(label)}</Checkbox>)}
        <AllowList draft={draft} busy={busy} limit={1000} update={update} />
      </>;
    }
  }
  return <>
    <Words label="ue+tnb" initial={meta.keyword_filter} limit={1000} hint={t("Gm6G5x")} disabled={busy} onChange={(keyword_filter) => update({ keyword_filter })} />
    <Optional label="dnunm+" open={!!meta.regex_patterns?.length}>
      <RegexPatterns guildId={guild.id} draft={draft} disabled={busy} onChange={(regex_patterns) => update({ regex_patterns })} />
    </Optional>
    <AllowList draft={draft} busy={busy} limit={100} update={update} />
  </>;
}

function Exemptions({ guild, draft, busy, change, onlyRoles }: Omit<FieldProps, "filter"> & { onlyRoles: boolean }) {
  const roles = useSortedRoles(guild.id);
  const channels = useGuildChannels(guild.id);
  const options = useMemo(() => {
    const list: AssignmentOption[] = [];
    if (!onlyRoles) for (const channel of channels) {
      if (channel.type !== ChannelType.GUILD_STAGE_VOICE && can(Permissions.VIEW_CHANNEL, channel)) list.push({ ...channelAssignment(channel, guild), group: t("OGiMXJ") });
    }
    for (const role of roles) if (role.id !== guild.id) list.push({ ...roleAssignment(role), group: onlyRoles ? undefined : t("LPJmL/") });
    return list;
  }, [guild, roles, channels, onlyRoles]);
  const selected = onlyRoles ? draft.exempt_roles : [...draft.exempt_channels, ...draft.exempt_roles];
  const roleIds = new Set(roles.map(({ id }) => id));
  return <>
    <AssignmentPicker placeholder={t(onlyRoles ? "aFO1I6" : "uqHLzW")} selected={selected} options={options} busy={busy} change={(ids) => {
      const exempt_roles = ids.filter((id) => roleIds.has(id) || draft.exempt_roles.includes(id));
      change(onlyRoles ? { exempt_roles } : { exempt_roles, exempt_channels: ids.filter((id) => !exempt_roles.includes(id)) });
    }} />
    <Text variant="body-xs/normal">{t("GKlYaS")}</Text>
  </>;
}

const firstStep: Record<Filter["type"], MessageKey> = {
  [Trigger.Keyword]: "ue+tnb", [Trigger.Profile]: "ue+tnb", [Trigger.Spam]: "1YgPj/", [Trigger.Preset]: "CX5Yfc",
  [Trigger.Mention]: "IGfuTa", [Trigger.App]: "FKSiso",
};

export function RuleFields(props: FieldProps & { apps?: InstalledApplication[] }) {
  const { filter, guild, draft, busy, change } = props;
  const app = filter.type === Trigger.App, profile = filter.type === Trigger.Profile;
  return <div className="autoModFields">
    <Step step={1} title={firstStep[filter.type]}>{filter.type !== Trigger.Spam && <TriggerFields {...props} />}</Step>
    {!app && <>
      <ArrowSmallDownIcon className="autoModDivider" size="md" />
      <Step step={2} title="18TOiQ"><Responses guild={guild} filter={filter} draft={draft} busy={busy} change={change} /></Step>
    </>}
    <XSmallIcon className="autoModDivider" size="md" />
    <Step step={app ? 2 : 3} title={profile ? "u5xPPW" : "eq3gjh"}>
      <Exemptions guild={guild} draft={draft} busy={busy} change={change} onlyRoles={profile} />
    </Step>
  </div>;
}
