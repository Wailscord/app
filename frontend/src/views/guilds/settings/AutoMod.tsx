import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Anchor, Button, ConfirmModal, ContextMenu, Heading, Spinner, Switch, Text, TextInput, openContextMenu, type MenuEntry } from "@/components/common";
import type { Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey } from "@/i18n";
import { AtIcon, ChannelListPlusIcon, ChatShieldIcon, CirclePlusIcon, MenuIcon, MoreVerticalIcon, RobotIcon, ShieldUserIcon } from "@/icons";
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

const icons = {
  [Trigger.Keyword]: ChannelListPlusIcon, [Trigger.Spam]: ChatShieldIcon, [Trigger.Profile]: ShieldUserIcon,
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
  return <Button variant="icon-only" size="small" icon={MoreVerticalIcon} title={t("UKOtz+")} aria-label={t("PdRCRg")} aria-haspopup="menu" onClick={open} />;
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
      {filter.type === Trigger.App ? <Heading level={3} variant="heading-md/semibold" color="text-strong">{draft.name}</Heading>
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
        <Heading level={3} variant="heading-md/semibold" color="text-strong" lineClamp={1}>{name}</Heading>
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
    {active ? <><EditingHeader {...props} /><RuleFields guild={guild} filter={filter} draft={editing.draft} busy={busy} change={change} apps={apps} /></>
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
  const message = error || (editing.original && !editing.changed ? t("nula34", { ruleName: name }) : t("GP7JLE"));
  return <div className="serverEditorNotice">
    <Text role={error ? "alert" : "status"} color={error ? "text-feedback-critical" : undefined}>{message}</Text>
    <Button variant="secondary" disabled={busy} onClick={() => open()}>{t("ETE/oC")}</Button>
    <Button submitting={busy} onClick={() => void save()}>{t("XYBEaV")}</Button>
  </div>;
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
    <LevelPicker {...controls} field="explicit_content_filter" />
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
