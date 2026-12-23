import { useId, useState, useSyncExternalStore } from "react";
import { Avatar, Button, Modal, Switch, Text, Tooltip } from "@/components/common";
import { groupLinks, linkKey, type LinkRules, type RoleRequirement } from "@/discord/roleConnections";
import { comparison, displayThreshold, linkFields, linkProviders, threshold, type LinkField } from "@/discord/roleLinkFields";
import { t, tx } from "@/i18n";
import { LinkIcon, XSmallIcon } from "@/icons";
import type { LinkApplication } from "@/stores/actions/roleLinks";
import { userAvatarURL } from "@/utils";
import { hasProviderMark, ProviderMark } from "@/views/connections/ProviderMark";
import { providers } from "@/views/settings/connectionProviders";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";

function providerName(type: string) {
  if (type === "twitter") return "X";
  return Object.hasOwn(providers, type) ? providers[type][0] : type;
}

function Mark({ type, app }: { type: string; app?: LinkApplication }) {
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  if (app?.bot) return <Avatar size={24} src={userAvatarURL(app.bot, false, 32)} />;
  return hasProviderMark(type) ? <ProviderMark provider={type} light={light} size={24} /> : <LinkIcon size="md" />;
}

interface PickerProps {
  apps: Map<string, LinkApplication>;
  rules: LinkRules;
  choose: (rule: RoleRequirement) => void;
  close: () => void;
}
export function RoleConnectionPicker({ apps, rules, choose, close }: PickerProps) {
  const used = new Set(rules.flat().map(linkKey));
  const available = [...apps.values()].filter((item) => !used.has(linkKey(item.rule)));
  return <Modal title={t("syl6HS")} onClose={close} className="guildRoleConnectionPicker">
    <div className="guildRoleProviders">
      {linkProviders.map((type) => {
        const rule = { connection_type: type };
        if (used.has(linkKey(rule))) return null;
        const name = providerName(type);
        return <Tooltip key={type} text={name} labelChild={false}><button type="button" className="wc-focus-ring" aria-label={name}
          onClick={() => choose(rule)}><Mark type={type} /><span>{name}</span></button></Tooltip>;
      })}
    </div>
    {(["application", "application_identity"] as const).map((type) => {
      const entries = available.filter((item) => item.rule.connection_type === type);
      if (!entries.length) return null;
      return <div key={type} className="guildRoleAppOptions">
        <Text variant="body-sm/medium">{t(type === "application" ? "PHjkRE" : "y3ZnnU")}</Text>
        {entries.map((app) => <button key={app.rule.application_id} type="button" className="wc-focus-ring" onClick={() => choose(app.rule)}>
          <Mark type={type} app={app} /><span><Text variant="body-sm/semibold">{app.name}</Text>
            {app.description && <Text variant="body-xs/normal" color="text-subtle" lineClamp={2}>{app.description}</Text>}</span>
        </button>)}
      </div>;
    })}
  </Modal>;
}

interface CheckProps {
  provider: RoleRequirement;
  field: LinkField;
  current?: RoleRequirement;
  disabled: boolean;
  update: (next?: RoleRequirement) => void;
}
function Condition({ provider, field, current, disabled, update }: CheckProps) {
  const id = useId();
  const { labels, operator, toggle } = field;
  const min = operator === comparison.greater ? 1 : operator === comparison.less ? 0 : undefined;
  const count = displayThreshold(operator, current?.value);
  const [input, setInput] = useState<string>();
  const name = "type" in labels ? labels.name : t(labels.name, { gameName: labels.game && t(labels.game) });
  const text = "type" in labels ? labels.description : tx(labels.description, { count, metadataHook: () => count });
  return <div className="guildRoleCondition">
    <div><Text tag="span" variant="body-md/semibold" id={id}>{name}</Text>
      {text && <Text variant="body-sm/normal" color="text-subtle">{text}</Text>}</div>
    {!toggle && <input type="number" min={min} step={1} value={input ?? count} disabled={!current || disabled}
      aria-label={`${name} ${t("FTmi9y")}`} onBlur={() => setInput(undefined)} onChange={(event) => {
        const { value, valueAsNumber: n } = event.currentTarget;
        setInput(value);
        if (Number.isSafeInteger(n) && Math.abs(n) < Number.MAX_SAFE_INTEGER && (min == null || n >= min)) update(threshold(provider, field, n));
      }} />}
    <Switch aria-labelledby={id} disabled={disabled} checked={!!current}
      onChange={(checked) => update(checked ? threshold(provider, field, toggle ? 1 : count) : undefined)} />
  </div>;
}

interface ConditionsProps {
  group: RoleRequirement[];
  apps: Map<string, LinkApplication>;
  disabled: boolean;
  change: (group: RoleRequirement[]) => void;
}
export function RoleConditions({ group, apps, disabled, change }: ConditionsProps) {
  return groupLinks([group], "any").map((rules) => {
    const first = rules[0];
    const key = linkKey(first);
    const app = apps.get(key);
    const name = app?.name ?? (first.application_id ? `${t("cgPbaZ")} (${first.application_id})` : providerName(first.connection_type));
    const fields = app?.fields ?? linkFields(first.connection_type);
    const provider = rules.find((r) => !r.connection_metadata_field) ?? { connection_type: first.connection_type,
      ...(first.application_id && { application_id: first.application_id }) };
    const remove = () => change(group.filter((r) => linkKey(r) !== key));
    const matches = (rule: RoleRequirement, field: LinkField) => rule.connection_metadata_field === field.key &&
      rule.operator === field.operator && (field.toggle ? rule.value === "1" : Number.isSafeInteger(Number(rule.value)));
    return <section className="guildRoleConditionCard" key={key} aria-label={name}>
      <div className="guildRoleConditionHeader">
        <Mark type={first.connection_type} app={app} />
        <Text variant="body-md/medium">{t("Nj0a3j", { platformName: name })}</Text>
        <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={`${t("N86XcP")} ${name}`} disabled={disabled} onClick={remove} />
      </div>
      {fields.length > 0 && <div className="guildRoleCondition guildRoleConditionLabels">
        {(["TwDLVr", "qDWJwX", "5IF76e"] as const).map((key) => <Text key={key} tag="span" variant="body-xs/semibold" color="text-muted">{t(key)}</Text>)}
      </div>}
      {fields.map((field) => {
        const current = rules.find((r) => r.connection_metadata_field === field.key);
        if (current && !matches(current, field)) return null;
        return <Condition key={field.key} provider={provider} field={field} current={current} disabled={disabled} update={(next) => {
          if (!current && next) change([...group, next]);
          else if (next) change(group.map((r) => r === current ? next : r));
          else change(rules.length > 1 ? group.filter((r) => r !== current) : group.map((r) => r === current ? provider : r));
        }} />;
      })}
      {rules.map((r, i) => r.connection_metadata_field && !fields.some((field) => matches(r, field)) &&
        <Text key={i} className="guildRoleUnknownCheck" variant="body-sm/normal">{r.connection_metadata_field} {r.operator === 3 ? "<" : r.operator === 4 ? ">" :
          r.operator === 2 ? "!=" : r.operator === 1 ? "=" : `(${r.operator})`} {r.value}</Text>)}
    </section>;
  });
}
