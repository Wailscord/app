import { SearchableSelect } from "@/components/common/Select";
import { useState, type ReactNode } from "react";
import { Button, Checkbox, Heading, Modal, Select, Text, TextArea, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { ChatXIcon, CircleXIcon, ClockWarningIcon, TextIcon } from "@/icons";
import { useCan, useChannel, useGuildChannels } from "@/stores";
import { canAlert } from "@/stores/actions/autoMod";
import { Action, Trigger, type AutoModAction, type Filter, type RuleInput } from "@/stores/actions/autoModRules";
import { Permissions } from "@/utils/permissions";

const labels: Record<number, { title: MessageKey; detail: MessageKey; icon: typeof TextIcon }> = {
  [Action.Block]: { title: "d1ab8n", detail: "xAAoci", icon: CircleXIcon },
  [Action.Alert]: { title: "Y+VmvU", detail: "BHAXfa", icon: TextIcon },
  [Action.Timeout]: { title: "Xz2njA", detail: "bNK+gI", icon: ClockWarningIcon },
  [Action.Quarantine]: { title: "NPO8ee", detail: "/7nL5R", icon: ChatXIcon },
};
const blockDetails: Record<number, MessageKey> = { [Trigger.Mention]: "8hdId3", [Trigger.Spam]: "tLQYs5" };

const timeouts = [
  { value: 60, label: () => t("4zv/jq", { secs: 60 }) },
  { value: 300, label: () => t("opVZ9q", { mins: 5 }) },
  { value: 600, label: () => t("opVZ9q", { mins: 10 }) },
  { value: 3600, label: () => t("xCjYxK", { hours: 1 }) },
  { value: 86400, label: () => t("k2UNz+", { days: 1 }) },
  { value: 604800, label: () => t("EmoBD2", { weeks: 1 }) },
];

const timeoutLabel = (seconds?: number) => timeouts.find(({ value }) => value === seconds)?.label();

function ActionPill({ type, action }: { type: number; action?: AutoModAction }) {
  const channel = useChannel(action?.metadata?.channel_id ?? "");
  const duration = timeoutLabel(action?.metadata?.duration_seconds);
  const { icon: Icon, title } = labels[type];
  return <span className="autoModPill">
    <Icon size="custom" width={14} height={14} />
    <Text tag="span" variant="body-xs/medium" color="interactive-text-default">{t(title)}</Text>
    {channel && type === Action.Alert && <Text tag="span" variant="body-xs/medium" color="text-muted">{tx("xQXnkK", { channelName: channel.name })}</Text>}
    {duration && type === Action.Timeout && <Text tag="span" variant="body-xs/medium" color="text-muted">{tx("AFmbfS", { duration })}</Text>}
  </span>;
}

export function ActionPills({ filter, actions }: { filter: Filter; actions?: AutoModAction[] }) {
  const shown = filter.actions.map((type) => ({ type, action: actions?.find((entry) => entry.type === type) })).filter(({ action }) => !actions || action);
  if (!shown.length) return null;
  return <div className="autoModPills">{shown.map(({ type, action }) => <ActionPill key={type} type={type} action={action} />)}</div>;
}

interface DialogProps {
  guild: Guild;
  action: AutoModAction;
  editing: boolean;
  save: (metadata: NonNullable<AutoModAction["metadata"]>) => void;
  close: () => void;
}

function ActionDialog({ guild, action, editing, save, close }: DialogProps) {
  const channels = useGuildChannels(guild.id);
  const { type, metadata } = action;
  const [message, setMessage] = useState(metadata?.custom_message ?? "");
  const [channelId, setChannel] = useState(metadata?.channel_id);
  const [duration, setDuration] = useState(metadata?.duration_seconds || 60);
  const [missing, setMissing] = useState(false);
  const submit = () => {
    if (type === Action.Alert && !channelId) { setMissing(true); return; }
    save(type === Action.Block ? { custom_message: message } : type === Action.Alert ? { channel_id: channelId } : { duration_seconds: duration });
    close();
  };
  const block = type === Action.Block;
  return <Modal title={t(block ? "Df4aUN" : labels[type].title)} subtitle={t(block ? "eOWEmL" : type === Action.Alert ? "z/ZF2i" : "DWGBAh")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button onClick={submit}>{t(block || editing ? "bt75uw" : "R3BPH+")}</Button>
  </>}>
    {block && <TextArea autoFocus aria-label={t("Df4aUN")} placeholder={t("gDZw7A")} value={message} onChange={setMessage} maxLength={300} />}
    {type === Action.Alert && <div className="autoModStack">
      <SearchableSelect label={t("N+T69y")} placeholder={t("N+T69y")} value={channelId ?? ""} onChange={setChannel}
        text={channels.find((channel) => channel.id === channelId)?.name ?? ""}
        options={(query) => channels.filter((channel) => canAlert(guild.id, channel) && channel.name?.toLowerCase().includes(query.trim().toLowerCase()))
          .map((channel) => ({ value: channel.id, label: `#${channel.name}` }))} />
      {missing && !channelId ? <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{t("lM1NLh")}</Text>
        : <Text variant="body-sm/normal" color="text-muted">{t("ric+5q")}</Text>}
    </div>}
    {type === Action.Timeout && <Select aria-label={t("k7yo6p")} placeholder={t("k7yo6p")} value={String(duration)}
      options={timeouts.map(({ value, label }) => ({ value: String(value), label: label() }))} onChange={(value) => setDuration(Number(value))} />}
  </Modal>;
}

interface ResponseProps {
  type: number;
  trigger: number;
  action?: AutoModAction;
  allowed: boolean;
  busy: boolean;
  toggle: () => void;
  edit: () => void;
}

function ActionDetail({ type, trigger, action, allowed, edit }: Pick<ResponseProps, "type" | "trigger" | "allowed" | "edit"> & { action: AutoModAction }) {
  const channel = useChannel(action.metadata?.channel_id ?? "");
  const link = (label: MessageKey) => <button type="button" className="autoModEdit" onClick={edit}>{t(label)}</button>;
  let content: ReactNode;
  if (type === Action.Block) content = <>{t("Oa9oWJ")} {link("QupmYY")}</>;
  else if (type === Action.Alert) content = <>{channel && tx("8Sr/ar", { channelName: channel.name })} {link("3gUsJb")}</>;
  else if (type === Action.Timeout) {
    const friendlyDurationString = timeoutLabel(action.metadata?.duration_seconds);
    content = <>{friendlyDurationString && tx(trigger === Trigger.Mention ? "i3lsKD" : "mvHxze", { friendlyDurationString })} {allowed && link("0B95RJ")}</>;
  }
  return content ? <Text variant="body-xs/medium" color={type === Action.Timeout ? "interactive-text-default" : "text-muted"}>{content}</Text> : null;
}

function ResponseRow(props: ResponseProps) {
  const { type, trigger, action, allowed, busy, toggle } = props;
  const { icon: Icon, title, detail } = labels[type];
  const disabled = busy || !allowed || type === Action.Quarantine;
  return <div className="autoModOption">
    <Icon size="md" color="var(--text-muted)" />
    <div className="autoModOptionText">
      <Heading level={4} variant="heading-xs/semibold">{t(title)}</Heading>
      <Text variant="body-xs/medium" color="interactive-text-default">{t(type === Action.Block ? blockDetails[trigger] ?? detail : detail)}</Text>
      {action && <ActionDetail {...props} action={action} />}
    </div>
    <Tooltip text={tx("wx6Vb9")} shouldShow={!allowed}>
      <div><Checkbox checked={!!action} disabled={disabled} aria-label={t(title)} onChange={toggle} /></div>
    </Tooltip>
  </div>;
}

export function Responses({ guild, filter, draft, busy, change }: {
  guild: Guild; filter: Filter; draft: RuleInput; busy: boolean; change: (patch: Partial<RuleInput>) => void;
}) {
  const moderate = useCan(Permissions.MODERATE_MEMBERS, guild);
  const [dialog, setDialog] = useState<AutoModAction>();
  const find = (type: number) => draft.actions.find((entry) => entry.type === type);
  const put = (action: AutoModAction, patch: Partial<RuleInput> = {}) => change({ ...patch, actions: [...draft.actions.filter(({ type }) => type !== action.type), action] });
  const toggle = (type: number) => {
    if (find(type)) change({ actions: draft.actions.filter((entry) => entry.type !== type) });
    else setDialog({ type, metadata: type === Action.Timeout ? { duration_seconds: 60 } : {} });
  };
  return <>
    {filter.actions.map((type) => {
      const action = find(type);
      return <ResponseRow key={type} type={type} trigger={filter.type} action={action} busy={busy} allowed={type !== Action.Timeout || moderate}
        toggle={() => toggle(type)} edit={() => { if (action && !busy) setDialog(action); }} />;
    })}
    {dialog && <ActionDialog guild={guild} action={dialog} editing={!!find(dialog.type)} close={() => setDialog(undefined)} save={(metadata) => {
      const action = { ...dialog, metadata: { ...dialog.metadata, ...metadata } };
      const { channel_id: channel } = metadata;
      put(action, channel && !draft.exempt_channels.includes(channel) ? { exempt_channels: [...draft.exempt_channels, channel] } : {});
    }} />}
  </>;
}
