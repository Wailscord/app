import { useCallback, useLayoutEffect, useState } from "react";
import { Button, ConfirmModal, Heading, Modal, SearchBar, Text } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Guild } from "@/discord/types";
import { CircleInformationIcon, PaperIcon, SlashBoxIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { changedPermissions, COMMAND_PERMISSION_LIMIT, Target, type CommandPermission } from "@/stores/actions/integrationCommandPolicy";
import { canManageCommands, editableCommandTarget, hasCommandAccess, loadIntegrationCommands, saveIntegrationPermissions,
  type CommandSettings, type IntegrationCommand } from "@/stores/actions/integrationCommands";
import { useChannelStore } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { onDispatch } from "@/stores/dispatcher";
import { getRole, useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useMemberStore } from "@/stores/member";
import { useUserStore } from "@/stores/user";
import { fuzzy } from "@/utils/fuzzy";
import { openContentLink } from "@/markdown/links";
import type { AppIntegration } from "@/stores/actions/guildIntegrations";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { AppPermissionList } from "../AppPermissionList";
import { Guarded, SaveBar } from "./SaveBar";
import type { ServerEditorProps } from "./ServerEditor";
import { CommandCard, CommandTargetPicker, copyIdMenu, PermissionSections, type TargetGroup } from "./integrationCommandTargets";
import "./integrationCommands.css";

const lockoutHelp = "https://support.discord.com/hc/articles/10952702911639";

interface Props {
  guild: Guild;
  application: AppIntegration["application"];
  hasCommandsScope: boolean;
  onState: ServerEditorProps["onState"];
  closeSettings(): void;
}

interface Lockout { previous: CommandPermission[]; next: CommandPermission[] }

function commandName(command: IntegrationCommand) {
  return command.type === 1 ? `/${command.name}` : command.name;
}

function RequiredPermissions({ mask, close }: { mask: bigint; close(): void }) {
  return <Modal title={t("4gMlpQ")} aria-label={t("vusPtq")} onClose={close} footer={<Button onClick={close}>{t("i4jeWR")}</Button>}>
    <AppPermissionList mask={mask} kind="command" />
  </Modal>;
}

function CommandRow({ command, open }: { command: IntegrationCommand; open(): void }) {
  const Icon = command.type === 1 ? SlashBoxIcon : PaperIcon;
  return <button type="button" className="integrationCommand-row" onClick={open}
    onContextMenu={(event) => copyIdMenu(event, command.id)}>
    <Icon size="md" /><Text tag="span" lineClamp={1}>{commandName(command)}</Text>
    {command.permissions.length > 0 && <Text tag="span" className="integrationCommand-overrides">{t("jH4B9O")}<CircleInformationIcon size="sm" /></Text>}
  </button>;
}

function CommandList({ commands, open }: { commands?: IntegrationCommand[]; open(command: IntegrationCommand): void }) {
  const [query, setQuery] = useState("");
  if (!commands?.length) return <Text className="integrationCommand-empty" role="status" color="text-muted" variant="body-sm/normal">{t(commands ? "x78c+J" : "NyYbcx")}</Text>;
  const search = query.trim().toLowerCase();
  const slash = search.startsWith("/");
  const term = slash ? search.slice(1) : search;
  const visible = search ? commands.filter((command) => (!slash || command.type === 1) &&
    (fuzzy(term, command.name.toLowerCase()) || command.id === term)) : commands;
  return <CommandCard title={t("0hKkS+")} bar={<SearchBar query={query} onChange={setQuery} />}>
    <div className="integrationCommand-rows">{visible.map((command) => <CommandRow key={command.id} command={command} open={() => open(command)} />)}</div>
  </CommandCard>;
}

export function IntegrationCommands(props: Props) {
  const generation = useLurkingStore((state) => state.generation);
  const connected = useLurkingStore((state) => state.connected);
  const auth = useUserStore((state) => state.authSession);
  const allowed = useAccess(() => canManageCommands(props.guild.id));
  if (!auth || !connected || !allowed) return null;
  return <CommandPanel {...props} key={`${props.guild.id}:${props.application.id}:${generation}`} />;
}

function usePermissionVersions() {
  useMemberStore((state) => state.v);
  useUserStore((state) => state.v);
  useChannelStore((state) => state.v);
  useGuildStore((state) => state.v);
}

function useCommandSettings(guildId: string, applicationId: string) {
  const auth = useUserStore((state) => state.authSession);
  const gateway = useLurkingStore((state) => state.sessionId);
  const [settings, setSettings] = useState<CommandSettings>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [stale, setStale] = useState(false);
  useLayoutEffect(() => {
    let mounted = true;
    let current = true;
    setFailed(false);
    setStale(false);
    const off = onDispatch(({ t: type, d }) => {
      if (type !== "APPLICATION_COMMAND_PERMISSIONS_UPDATE" && type !== "GUILD_APPLICATION_COMMAND_INDEX_UPDATE") return;
      const event = d as { guild_id?: string; application_id?: string };
      if (event?.guild_id !== guildId || (event.application_id && event.application_id !== applicationId)) return;
      current = false;
      setStale(true);
    });
    loadIntegrationCommands(guildId, applicationId, () => mounted && current).then((value) => {
      if (mounted) setSettings(value);
    }, () => { if (mounted) setFailed(true); });
    return () => { mounted = false; off(); };
  }, [guildId, applicationId, revision, auth, gateway]);
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  return { settings, setSettings, failed, stale, reload };
}

interface DraftProps { settings: CommandSettings; command?: IntegrationCommand; stale: boolean; saved(settings: CommandSettings): void }

function usePermissionDraft({ settings, command, stale, saved }: DraftProps) {
  const { guildId, applicationId } = settings;
  const original = command?.permissions ?? settings.permissions;
  const [draft, setDraft] = useState<CommandPermission[]>();
  const [lockout, setLockout] = useState<Lockout>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const entries = draft ?? original;
  const changes = changedPermissions(original, entries);
  const canEdit = hasCommandAccess(settings, command);
  const canSave = !busy && !stale && changes.length > 0 && canEdit && entries.length <= COMMAND_PERMISSION_LIMIT &&
    hasCommandAccess(settings, command, entries) && changes.every((entry) => editableCommandTarget(guildId, entry));
  function reset() {
    setError("");
    setDraft(undefined);
  }
  function edit(next: CommandPermission[]) {
    if (busy || stale || !canEdit) return;
    if (!hasCommandAccess(settings, command, next)) return setLockout({ previous: entries, next });
    setError("");
    setDraft(next);
  }
  async function save() {
    if (!canSave) return;
    setBusy(true);
    setError("");
    try {
      const value = await saveIntegrationPermissions(settings, command?.id ?? applicationId, entries);
      setDraft(undefined);
      saved(value);
    } catch (reason) {
      setError(reason instanceof DOMException && reason.name === "AbortError" ? t("RW4lJz") : t("iLdiqY"));
    } finally { setBusy(false); }
  }
  return { entries, dirty: changes.length > 0, canEdit, canSave, busy, error: stale ? t("PD09Sl") : error, edit, save, reset,
    dialog: lockout && <LockoutDialog guildId={guildId} {...lockout} close={() => setLockout(undefined)} /> };
}

function CommandPanel({ guild, application, hasCommandsScope, onState, closeSettings }: Props) {
  usePermissionVersions();
  const { settings, setSettings, failed, stale, reload } = useCommandSettings(guild.id, application.id);
  const [editing, setEditing] = useState<IntegrationCommand>();
  const [dirty, setDirty] = useState(false);
  useLayoutEffect(() => { if (stale && !editing && !dirty) reload(); }, [stale, editing, dirty, reload]);
  const report = useCallback((state: { dirty: boolean; busy: boolean }) => { setDirty(state.dirty); onState(state); }, [onState]);
  if (!hasCommandsScope && !settings) return null;
  return <div className="integrationCommand-panel">
    <div className="integrationCommand-heading"><SlashBoxIcon size="md" /><Heading variant="heading-sm/semibold">{t("RGoJNN")}</Heading></div>
    <Text variant="body-sm/normal" color="text-muted">{t("sCkD3Z")}</Text>
    {failed ? <div className="integrationCommand-failed">
      <Text role="alert" color="text-muted" variant="body-sm/normal">{t("O1iRT8")}</Text>
      <Button size="small" variant="secondary" onClick={reload}>{t("w3ND8L")}</Button>
    </div> : <>
      <div className="integrationCommand-sections">{settings && <ApplicationPermissions settings={settings} stale={stale} saved={setSettings} onState={report} closeSettings={closeSettings} />}</div>
      <Guarded when={dirty}><CommandList commands={settings?.commands} open={setEditing} /></Guarded>
      {editing && settings && <CommandEditor settings={settings} command={editing} application={application} stale={stale} saved={setSettings} closeSettings={closeSettings}
        close={() => setEditing(undefined)} />}
    </>}
  </div>;
}

function ApplicationPermissions({ onState, closeSettings, ...props }: DraftProps & Pick<Props, "onState" | "closeSettings">) {
  const { settings, stale } = props;
  const draft = usePermissionDraft(props);
  const [picker, setPicker] = useState<TargetGroup>();
  const { dirty, busy } = draft;
  useLayoutEffect(() => { onState({ dirty, busy }); }, [dirty, busy, onState]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  return <>
    <PermissionSections guildId={settings.guildId} command={false} locked={!draft.canEdit} busy={busy || stale} entries={draft.entries} edit={draft.edit} pick={setPicker}
      closeSettings={dirty ? undefined : closeSettings} />
    {picker && <CommandTargetPicker guildId={settings.guildId} entries={draft.entries} group={picker} add={draft.edit} close={() => setPicker(undefined)} />}
    <SaveBar open={dirty || !!draft.error} error={draft.error} submitting={busy} disabled={!draft.canSave} onReset={draft.reset} onSave={() => void draft.save()} />
    {draft.dialog}
  </>;
}

function LockoutDialog({ guildId, previous, next, close }: Lockout & { guildId: string; close(): void }) {
  const change = changedPermissions(previous, next)[0];
  const removing = next.length < previous.length;
  const name = getRole(guildId, change?.id)?.name ?? "role";
  return <Modal title={t("vElC9b")} size="small" onClose={close} footer={<>
    <Button variant="secondary" onClick={() => openContentLink(lockoutHelp)}>{t("psXQHP")}</Button><Button onClick={close}>{t("BddRzS")}</Button>
  </>}>
    <Text>{removing && change?.type === Target.Member ? tx("/S6f5y") : tx(removing ? "EBhv4R" : "59Dbw0", { name })}</Text>
  </Modal>;
}

function CommandEditor({ application, close, closeSettings, ...props }: Omit<DraftProps, "command"> & {
  command: IntegrationCommand; application: Props["application"]; close(): void; closeSettings(): void;
}) {
  const { settings, command, stale } = props;
  const draft = usePermissionDraft({ ...props, saved: (value) => { props.saved(value); close(); } });
  const [picker, setPicker] = useState<TargetGroup>();
  const [discard, setDiscard] = useState(false);
  const [required, setRequired] = useState(false);
  const { busy, dirty } = draft;
  return <>
    <Modal title={t("N+InBa")} onClose={close} onClosing={() => {
      if (busy) return false;
      if (dirty) { setDiscard(true); return false; }
    }} footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
      <Button submitting={busy} disabled={!draft.canSave && !busy} onClick={() => void draft.save()}>{t("R3BPH+")}</Button>
    </>}>
      <div className="integrationCommand-editor">
        {draft.error && <InlineNotice type="critical" role="alert">{draft.error}</InlineNotice>}
        {command.required != null && <div className="integrationCommand-notice">
          <CircleInformationIcon size="sm" color="var(--icon-feedback-info)" /><Text color="interactive-text-default">{tx("2889Gq")}</Text>
          <Button variant="secondary" size="small" onClick={() => setRequired(true)}>{t("HO/oXl")}</Button>
        </div>}
        <PermissionSections guildId={settings.guildId} command locked={!draft.canEdit} busy={busy || stale} entries={draft.entries} edit={draft.edit} pick={setPicker}
          closeSettings={dirty ? undefined : closeSettings} />
        <div className="integrationCommand-preview">
          <AppIcon app={application} size={40} />
          <div><Text variant="body-md/semibold">{commandName(command)}</Text>
            {command.description && <Text color="text-muted" variant="body-sm/normal">{command.description}</Text>}</div>
        </div>
      </div>
    </Modal>
    {picker && <CommandTargetPicker guildId={settings.guildId} entries={draft.entries} group={picker} add={draft.edit} close={() => setPicker(undefined)} />}
    {required && command.required != null && <RequiredPermissions mask={command.required} close={() => setRequired(false)} />}
    {draft.dialog}
    {discard && <ConfirmModal title={t("MrfQ43")} confirmText={t("6GQDFu")} variant="danger" onConfirm={close} onClose={() => setDiscard(false)}>
      {t("DRi46S")}
    </ConfirmModal>}
  </>;
}
