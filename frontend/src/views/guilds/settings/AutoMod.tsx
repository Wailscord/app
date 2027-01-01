import { Collapsible } from "./Collapsible";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Anchor, Button, ConfirmModal, ContextMenu, Heading, Spinner, Switch, Text, TextInput, openContextMenu, type MenuEntry, Tooltip } from "@/components/common";
import { SaveBar } from "./SaveBar";
import type { Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey } from "@/i18n";
import { AtIcon, ChannelListPlusIcon, CirclePlusIcon, MenuIcon, MoreVerticalIcon, RobotIcon, } from "@/icons";
import { isDeveloperMode, useCan, useCurrentUser, useGuildStore, useUserSetting } from "@/stores";
import { appRulesEnabled, autoModFailure, deleteAutoModRule, fetchAutoModRules, saveAutoModRule } from "@/stores/actions/autoMod";
import { Trigger, newRule, ruleFilters, type AutoModRule, type Filter, type RuleInput } from "@/stores/actions/autoModRules";
import { fetchGuildIntegrations, type InstalledApplication } from "@/stores/actions/guildIntegrations";
import { useExperimentStore } from "@/stores/experiments";
import { applicationIconURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { copyText, openModal } from "@/views/menus/shared";
import { ActionPills } from "./AutoModActions";
import { RuleFields } from "./AutoModFields";
import { LevelPicker } from "./SafetyControls";
import type { SafetyControls } from "./SafetySetup";
import { takeKeywordRule } from "./autoModDraft";
import "./autoMod.css";

const help = "https://support.discord.com/hc/articles/4421269296535";

interface Editing {
  key: string;
  filter: Filter;
  draft: RuleInput;
  original?: AutoModRule;
  changed: boolean;
}

function SpamIcon() {
  return <svg aria-hidden width={24} height={24} viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" clipRule="evenodd" d="M0 10C0 4.47716 4.47716 0 10 0C15.5229 0 20 4.47716 20 10C20 15.5229 15.5229 20 10 20C4.47716 20 0 15.5229 0 10ZM10 2C5.58172 2 2 5.58172 2 10C2 14.4183 5.58172 18 10 18C14.4183 18 18 14.4183 18 10C18 5.58172 14.4183 2 10 2Z" />
    <path fillRule="evenodd" clipRule="evenodd" d="M7 11.25C7.30378 11.25 7.5911 11.3881 7.78087 11.6253L8.5 12.5242L9.21913 11.6253C9.4089 11.3881 9.69622 11.25 10 11.25C10.3038 11.25 10.5911 11.3881 10.7809 11.6253L11.5 12.5242L12.2191 11.6253C12.4089 11.3881 12.6962 11.25 13 11.25C13.3038 11.25 13.5911 11.3881 13.7809 11.6253L15.2809 13.5003C15.6259 13.9316 15.556 14.5609 15.1247 14.9059C14.6934 15.2509 14.0641 15.181 13.7191 14.7497L13 13.8508L12.2809 14.7497C12.0911 14.9869 11.8038 15.125 11.5 15.125C11.1962 15.125 10.9089 14.9869 10.7191 14.7497L10 13.8508L9.28087 14.7497C9.0911 14.9869 8.80378 15.125 8.5 15.125C8.19622 15.125 7.9089 14.9869 7.71913 14.7497L7 13.8508L6.28087 14.7497C5.93586 15.181 5.30657 15.2509 4.87531 14.9059C4.44404 14.5609 4.37412 13.9316 4.71913 13.5003L6.21913 11.6253C6.4089 11.3881 6.69622 11.25 7 11.25Z" />
    <circle cx="6.625" cy="8.125" r="1.125" /><circle cx="13.375" cy="8.125" r="1.125" />
  </svg>;
}

const icons = {
  [Trigger.Keyword]: ChannelListPlusIcon, [Trigger.Spam]: SpamIcon, [Trigger.Profile]: SpamIcon,
  [Trigger.Preset]: MenuIcon, [Trigger.Mention]: AtIcon, [Trigger.App]: RobotIcon,
};

export function UnsavedRule({ name, close, leave }: { name: string; close: () => void; leave: () => void }) {
  return <ConfirmModal title={t("kknTmH")} onClose={close} onConfirm={leave}>{t("ff/gx7", { ruleName: name })}</ConfirmModal>;
}

function wordCount({ trigger_type: type, trigger_metadata: meta }: AutoModRule) {
  if (type !== Trigger.Keyword) return;
  const keywordCount = meta.keyword_filter?.length ?? 0, regexPatternCount = meta.regex_patterns?.length ?? 0;
  return regexPatternCount ? t("xZUvxR", { keywordCount, regexPatternCount }) : t("dJN7Lk", { keywordCount });
}

function useRules(guild: Guild, wantsApps: boolean) {
  const [rules, setRules] = useState<AutoModRule[]>();
  const [apps, setApps] = useState<InstalledApplication[]>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    fetchAutoModRules(guild.id).then((value) => { if (current) setRules(value); },
      (e: unknown) => { if (current) setError(e instanceof Error ? e.message : t("4sILBU")); });
    return () => { current = false; };
  }, [guild.id, attempt]);
  useEffect(() => {
    if (!wantsApps) return;
    let current = true;
    fetchGuildIntegrations(guild.id, () => current).then((value) => {
      if (current) setApps(Array.from(value.apps.values(), (row) => row.application));
    }, () => { if (current) setApps([]); });
    return () => { current = false; };
  }, [guild.id, wantsApps, attempt]);
  return { rules, setRules, apps, error, retry: () => { setError(""); setAttempt(attempt + 1); } };
}

function useEditor(guild: Guild, onRule: (name?: string) => void, setRules: (update: (rules?: AutoModRule[]) => AutoModRule[]) => void) {
  const [editing, setEditing] = useState<Editing>();
  const [leaving, setLeaving] = useState<Editing>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const name = editing && (editing.original?.name ?? t(editing.filter.name));
  useEffect(() => { onRule(name); return () => onRule(undefined); }, [onRule, name]);
  const open = (next?: Editing) => { setEditing(next); setLeaving(undefined); setError(""); };
  const store = (saved: AutoModRule) => setRules((rules = []) => rules.some(({ id }) => id === saved.id)
    ? rules.map((rule) => rule.id === saved.id ? saved : rule) : [...rules, saved]);
  return {
    editing, leaving, busy, error, name, open, setLeaving,
    select(next: Editing) {
      if (busy) return;
      if (editing?.key === next.key) { if (!editing.changed) open(); }
      else if (editing?.changed) setLeaving(next);
      else open(next);
    },
    change(patch: Partial<RuleInput>) {
      if (busy) return;
      setError("");
      setEditing((current) => current && { ...current, changed: true, draft: { ...current.draft, ...patch } });
    },
    async save() {
      if (!editing || busy) return;
      if (editing.original && !editing.changed) return open();
      setBusy(true);
      setError("");
      try {
        const saved = await saveAutoModRule(guild.id, editing.draft, editing.original);
        if (!mounted.current) return;
        store(saved);
        open();
      } catch (e) { if (mounted.current) setError(autoModFailure(e)); }
      finally { if (mounted.current) setBusy(false); }
    },
    async toggle(rule: AutoModRule) {
      if (busy) return;
      setBusy(true);
      try {
        const saved = await saveAutoModRule(guild.id, { ...rule, enabled: !rule.enabled }, rule);
        if (mounted.current) store(saved);
      } catch (e) { if (mounted.current) showToast(autoModFailure(e), { kind: "error" }); }
      finally { if (mounted.current) setBusy(false); }
    },
    async remove(rule: AutoModRule) {
      try {
        await deleteAutoModRule(guild.id, rule);
        if (!mounted.current) return;
        setRules((rules = []) => rules.filter(({ id }) => id !== rule.id));
        open();
      } catch (e) { if (mounted.current) showToast(autoModFailure(e), { kind: "error" }); }
    },
  };
}

type Editor = ReturnType<typeof useEditor>;

function openDelete(guild: Guild, rule: AutoModRule, remove: (rule: AutoModRule) => Promise<void>) {
  const locked = rule.trigger_type === Trigger.Mention && guild.features.includes("COMMUNITY");
  openModal((close) => locked ? <ConfirmModal title={t("MmpqMC")} onClose={close} onConfirm={() => undefined}>{t("XMdBLw")}</ConfirmModal>
    : <ConfirmModal title={t("Hy8XgL")} onClose={close} onConfirm={() => remove(rule)}>{t("hO7PgW", { ruleName: rule.name })}</ConfirmModal>);
}

interface CardProps {
  guild: Guild;
  filter: Filter;
  rule?: AutoModRule;
  target: Editing;
  editor: Editor;
  apps?: InstalledApplication[];
}

function RuleIcon({ filter, rule, apps }: Pick<CardProps, "filter" | "rule" | "apps">) {
  const app = filter.type === Trigger.App ? apps?.find(({ id }) => id === rule?.trigger_metadata.application_id) : undefined;
  if (app?.icon) return <img className="autoModAppIcon" src={applicationIconURL(app.id, app.icon, 40)} alt="" width={40} height={40} />;
  const Icon = icons[filter.type];
  return <span className="autoModIcon"><Icon size="md" /></span>;
}

function CardMenu({ guild, target, editor }: Pick<CardProps, "guild" | "target" | "editor">) {
  const open = useRuleMenu({ guild, target, editor });
  return <Tooltip text={t("UKOtz+")} labelChild={false}><button type="button" className="autoModMenu wc-focus-ring" aria-label={t("PdRCRg")} aria-haspopup="menu" onClick={open}>
    <MoreVerticalIcon size="md" /></button></Tooltip>;
}

function useRuleMenu({ guild, target, editor }: Pick<CardProps, "guild" | "target" | "editor">) {
  const developer = useUserSetting(isDeveloperMode);
  const rule = target.original;
  return (event: MouseEvent) => {
    const items: MenuEntry[] = [{ type: "item", id: "edit-automod-rule", label: t("uQq6Px"), disabled: !!editor.editing, action: () => editor.open(target) }];
    if (rule) {
      items.push({ type: "item", id: "delete-automod-rule", label: t("92m/01"), action: () => openDelete(guild, rule, editor.remove) });
      if (developer) items.push({ type: "separator" }, { type: "item", id: "copy-rule-id", label: t("F64hjn"), action: () => copyText(rule.id) });
    }
    openContextMenu(event, (close) => <ContextMenu items={items} onClose={close} aria-label={t("uT36So")} />);
  };
}

function EditingHeader({ guild, filter, target, editor }: CardProps) {
  const { editing, busy, change } = editor;
  if (!editing) return null;
  const { draft } = editing;
  return <div className="autoModHeader" onClick={(event) => { if (event.target === event.currentTarget) editor.select(target); }}>
    <div className="autoModHeaderText">
      {filter.type === Trigger.App ? <Text tag="h3" variant="body-md/semibold" color="text-strong">{draft.name}</Text>
        : <TextInput label={t("WVAHxF")} placeholder={t("5AO43K")} maxLength={100} value={draft.name} disabled={busy} onChange={(name) => change({ name })} />}
    </div>
    <Switch aria-label={t("WrleYK")} checked={draft.enabled} disabled={busy} onChange={(enabled) => change({ enabled })} />
    <CardMenu guild={guild} target={target} editor={editor} />
  </div>;
}

function RuleHeader(props: CardProps) {
  const { guild, filter, rule, target, editor, apps } = props;
  const name = rule?.name ?? t(filter.name), count = rule && wordCount(rule);
  const menu = useRuleMenu({ guild, target, editor });
  return <div className="autoModHeader" onContextMenu={menu}>
    <button type="button" className="autoModExpand wc-focus-ring" aria-label={`${t("dcl9MQ")} ${name}`} aria-expanded={false} onClick={() => editor.select(target)} />
    <RuleIcon filter={filter} rule={rule} apps={apps} />
    <div className="autoModHeaderText">
      <div className="autoModTitle">
        <Text tag="h3" variant="body-md/semibold" color="text-strong" lineClamp={1}>{name}</Text>
        {count && <Text variant="body-sm/normal" color="interactive-text-default">{count}</Text>}
      </div>
      {!rule && <Text variant="body-sm/normal">{t(filter.hint)}</Text>}
      <ActionPills filter={filter} actions={rule?.actions} />
    </div>
    {rule ? <>
      <Switch aria-label={`${t("WrleYK")} ${name}`} checked={rule.enabled} disabled={editor.busy} onChange={() => void editor.toggle(rule)} />
      <CardMenu guild={guild} target={target} editor={editor} />
    </> : <Button size="small" aria-label={`${t(filter.type === Trigger.Keyword ? "CumH4u" : "oRs6mG")} ${name}`} onClick={() => editor.select(target)}>
      {t(filter.type === Trigger.Keyword ? "CumH4u" : "oRs6mG")}
    </Button>}
  </div>;
}

function RuleCard(props: CardProps) {
  const { guild, filter, target, editor, apps } = props;
  const { editing, busy, change } = editor;
  const active = editing?.key === target.key;
  return <div className="autoModCard" data-editing={active || undefined}>
    {active ? <><EditingHeader {...props} /><Collapsible open appear>
      <RuleFields guild={guild} filter={filter} draft={editing.draft} busy={busy} change={change} apps={apps} /></Collapsible></>
      : <RuleHeader {...props} />}
  </div>;
}

function FilterRules({ guild, filter, rules, editor, apps }: Omit<CardProps, "rule" | "target"> & { rules: AutoModRule[] }) {
  const { editing } = editor;
  const draft = newRule(filter, rules.length, guild.features.includes("COMMUNITY"));
  const fresh: Editing = { key: `new-${filter.type}`, filter, draft, changed: false };
  const shared = { guild, filter, editor, apps };
  const creating = editing?.key === fresh.key;
  return <>
    {rules.map((rule) => <RuleCard key={rule.id} {...shared} rule={rule} target={{ key: rule.id, filter, draft: rule, original: rule, changed: false }} />)}
    {(!rules.length || creating) && <RuleCard {...shared} target={fresh} />}
    {!!rules.length && rules.length < filter.limit && !editing && <button type="button" className="autoModAdd wc-focus-ring" onClick={() => editor.select(fresh)}>
      <CirclePlusIcon size="custom" width={20} height={20} color="var(--blue-345)" />
      <Text tag="span" variant="body-md/semibold" color="text-link">{t("dNjRAf", { ruleName: t(filter.name) })}</Text>
    </button>}
  </>;
}

function SaveNotice({ editor }: { editor: Editor }) {
  const { editing, name, error, busy, open, save } = editor;
  if (!editing) return null;
  return <SaveBar open error={error} message={editing.original && !editing.changed ? t("nula34", { ruleName: name }) : undefined}
    submitting={busy} resetText={t("ETE/oC")} onReset={() => open()} onSave={() => void save()} />;
}

interface PageProps extends SafetyControls {
  onRule: (name?: string) => void;
}

function RulesPage({ onRule, ...controls }: PageProps) {
  const { guild } = controls;
  useExperimentStore((state) => state.v);
  const appRules = appRulesEnabled(guild.id);
  const { rules, setRules, apps, error, retry } = useRules(guild, appRules);
  const editor = useEditor(guild, onRule, setRules);
  const filters = ruleFilters(guild.features.includes("COMMUNITY"), appRules);
  const groups: { title: MessageKey; filters: Filter[] }[] = [
    { title: "sx4E5v", filters: filters.filter(({ type }) => type === Trigger.Profile) },
    { title: "fphZb0", filters: filters.filter(({ type }) => type !== Trigger.Profile) },
  ];
  const { leaving, name, open } = editor;
  useEffect(() => {
    if (!rules) return;
    const keyword = takeKeywordRule(guild.id);
    const filter = ruleFilters(false, false).find(({ type }) => type === Trigger.Keyword);
    const count = rules.filter(({ trigger_type: type }) => type === Trigger.Keyword).length;
    if (keyword == null || !filter || count >= filter.limit) return;
    const draft = newRule(filter, count, guild.features.includes("COMMUNITY"));
    open({ key: `new-${filter.type}`, filter, changed: true, draft: { ...draft, trigger_metadata: { ...draft.trigger_metadata, keyword_filter: [keyword] } } });
  }, [rules]);
  return <div className="autoModPage">
    <Heading variant="heading-lg/semibold" color="text-strong">{t("uRelgx")}</Heading>
    <div className="autoModIntro"><Text variant="body-sm/normal">{t("EwuSCR")}</Text>
      <Text variant="body-sm/medium">{tx("B+sgGt", { helpUrl: help, $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor> })}</Text></div>
    {error ? <div className="guildSettingsFilter"><Text className="guildSettingsName" role="alert" color="text-feedback-critical">{error}</Text>
      <Button size="small" variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div>
      : !rules ? <Spinner type="spinningCircle" />
        : groups.map(({ title, filters }) => filters.length > 0 && <section key={title} className="autoModGroup" aria-label={t(title)}>
          <Text variant="body-lg/normal" color="text-strong">{t(title)}</Text>
          {filters.map((filter) => <FilterRules key={filter.type} guild={guild} filter={filter} editor={editor} apps={apps}
            rules={rules.filter((rule) => rule.trigger_type === filter.type)} />)}
        </section>)}
    <div className="autoModFilter"><LevelPicker {...controls} field="explicit_content_filter" /></div>
    <SaveNotice editor={editor} />
    {leaving && name && <UnsavedRule name={name} close={() => editor.setLeaving(undefined)} leave={() => editor.open(leaving)} />}
  </div>;
}

export function AutoMod(props: PageProps) {
  const { guild } = props;
  const me = useCurrentUser();
  const manage = useCan(Permissions.MANAGE_GUILD, guild);
  const unavailable = useGuildStore((s) => s.unavailable.has(guild.id));
  if (!me || !manage || unavailable) return <Text role="alert">{t("RW4lJz")}</Text>;
  return <RulesPage key={`${me.id}:${guild.id}`} {...props} />;
}
