import { useLayoutEffect, useRef, useState } from "react";
import { Button, ConfirmModal, ContextMenu, Heading, Modal, openContextMenu, SearchBar, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { CircleInformationIcon, IdIcon, PaperIcon, SlashBoxIcon } from "@/icons";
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
import { copyText } from "@/views/menus/shared";
import { AppPermissionList } from "../AppPermissionList";
import { CommandTargetPicker, PermissionSections, type TargetGroup } from "./integrationCommandTargets";
import "./integrationCommands.css";

interface Props {
  guild: Guild;
  applicationId: string;
  applicationName: string;
  hasCommandsScope: boolean;
}

interface Editor {
  command?: IntegrationCommand;
  entries: CommandPermission[];
  picker?: TargetGroup;
}

function commandName(command: IntegrationCommand) {
  return command.type === 1 ? `/${command.name}` : command.name;
}

function RequiredPermissions({ mask, close }: { mask: bigint; close(): void }) {
  return <Modal title={t("4gMlpQ")} aria-label={t("vusPtq")} onClose={close} footer={<Button onClick={close}>{t("i4jeWR")}</Button>}>
    <AppPermissionList mask={mask} kind="command" />
  </Modal>;
}

function CommandList({ commands, open }: { commands: IntegrationCommand[]; open(command: IntegrationCommand): void }) {
  const [query, setQuery] = useState("");
  if (!commands.length) return <Text className="integrationCommand-empty" color="text-muted" variant="body-sm/normal">{t("x78c+J")}</Text>;
  const search = query.trim().toLowerCase();
  const slash = search.startsWith("/");
  const term = slash ? search.slice(1) : search;
  const visible = search ? commands.filter((command) => (!slash || command.type === 1) &&
    (fuzzy(term, command.name.toLowerCase()) || command.id === term)) : commands;
  return <section className="integrationCommand-section">
    <div className="integrationCommand-bar">
      <Heading variant="heading-sm/semibold">{t("0hKkS+")}</Heading>
      <SearchBar query={query} onChange={setQuery} />
    </div>
    <div className="integrationCommand-rows scroller-base scroller-thin">
      {!visible.length && <Text variant="body-sm/normal" color="text-muted" className="integrationCommand-empty">{t("fAW3z4")}</Text>}
      {visible.map((command) => {
        const Icon = command.type === 1 ? SlashBoxIcon : PaperIcon;
        return <button type="button" className="integrationCommand-row" key={command.id} onClick={() => open(command)}
          onContextMenu={(event) => openContextMenu(event, (close) => <ContextMenu aria-label={commandName(command)} onClose={close} items={[
            { type: "item", id: "copy-command-id", label: t("oJ1Muw"), icon: IdIcon, action: () => copyText(command.id) },
          ]} />)}>
          <Icon size="md" /><Text tag="span" lineClamp={1}>{commandName(command)}</Text>
          {command.permissions.length > 0 && <span className="integrationCommand-overrides">
            {t("jH4B9O")}<CircleInformationIcon size="sm" />
          </span>}
        </button>;
      })}
    </div>
  </section>;
}

export function IntegrationCommands(props: Props) {
  const generation = useLurkingStore((state) => state.generation);
  const connected = useLurkingStore((state) => state.connected);
  const auth = useUserStore((state) => state.authSession);
  const allowed = useAccess(() => canManageCommands(props.guild.id));
  if (!auth || !connected || !allowed) return null;
  return <CommandPanel {...props} key={`${props.guild.id}:${props.applicationId}:${generation}`} />;
}

function CommandPanel({ guild, applicationId, applicationName, hasCommandsScope }: Props) {
  const guildId = guild.id;
  const auth = useUserStore((state) => state.authSession);
  const gateway = useLurkingStore((state) => state.sessionId);
  useMemberStore((state) => state.v);
  useUserStore((state) => state.v);
  useChannelStore((state) => state.v);
  useGuildStore((state) => state.v);
  const [settings, setSettings] = useState<CommandSettings>();
  const [failed, setFailed] = useState(false);
  const [revision, retry] = useState(0);
  const [editor, setEditor] = useState<Editor>();
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  useLayoutEffect(() => {
    let mounted = true;
    let current = true;
    setSettings(undefined);
    setEditor(undefined);
    setFailed(false);
    setStale(false);
    setError("");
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

  useLayoutEffect(() => {
    if (stale && !editor) retry((n) => n + 1);
  }, [stale, editor]);
  if (!hasCommandsScope && !settings) return null;
  function edit(next: Editor) {
    if (!settings || stale) return;
    if (!hasCommandAccess(settings, undefined, next.entries)) {
      setError(lockoutMessage(guildId, settings.permissions, next.entries));
      return;
    }
    setError("");
    setEditor(next);
  }
  return <section className="integrationCommand-list">
    <div className="integrationCommand-heading"><SlashBoxIcon size="md" /><Heading variant="heading-sm/semibold">{t("RGoJNN")}</Heading></div>
    <Text variant="body-sm/normal" color="text-muted">{t("sCkD3Z")}</Text>
    {failed ? <div className="integrationCommand-bar">
      <Text role="alert" color="text-muted" variant="body-sm/normal">{t("O1iRT8")}</Text>
      <Button size="small" variant="secondary" onClick={() => retry((n) => n + 1)}>{t("w3ND8L")}</Button>
    </div> : !settings ? <Text role="status" variant="body-sm/normal" color="text-muted">{t("NyYbcx")}</Text> : <>
      {!editor && error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}
      <PermissionSections guildId={guildId} command={false} locked={!hasCommandAccess(settings)} entries={settings.permissions}
        edit={(entries) => edit({ entries })} pick={(picker) => edit({ entries: settings.permissions, picker })} />
      <CommandList commands={settings.commands} open={(item) => { setError(""); setEditor({ command: item, entries: item.permissions }); }} />
      {editor && <CommandEditor settings={settings} initial={editor} applicationName={applicationName} stale={stale}
        close={(saved) => {
          if (saved) setSettings(saved);
          setEditor(undefined);
        }} />}
    </>}
  </section>;
}

function lockoutMessage(guildId: string, previous: CommandPermission[], entries: CommandPermission[]) {
  const change = changedPermissions(previous, entries)[0];
  const removing = entries.length < previous.length;
  if (!change || change.type === Target.Member) return t(removing ? "/S6f5y" : "NkZp7j");
  const name = getRole(guildId, change.id)?.name;
  return name ? t(removing ? "EBhv4R" : "59Dbw0", { name }) : t("NkZp7j");
}

interface EditorProps {
  settings: CommandSettings;
  initial: Editor;
  applicationName: string;
  stale: boolean;
  close(saved?: CommandSettings): void;
}

function CommandEditor({ settings, initial, applicationName, stale, close }: EditorProps) {
  const { guildId, applicationId } = settings;
  const { command } = initial;
  const [entries, setEntries] = useState(initial.entries);
  const [picker, setPicker] = useState(initial.picker);
  const [discard, setDiscard] = useState(false);
  const [required, setRequired] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const changes = changedPermissions(command?.permissions ?? settings.permissions, entries);
  const dirty = changes.length > 0;
  const canEdit = hasCommandAccess(settings, command);
  const canSave = !stale && dirty && canEdit && entries.length <= COMMAND_PERMISSION_LIMIT &&
    hasCommandAccess(settings, command, entries) && changes.every((entry) => editableCommandTarget(guildId, entry));
  function edit(next: CommandPermission[]) {
    if (busy || stale || !canEdit) return;
    setPicker(undefined);
    if (!hasCommandAccess(settings, command, next)) {
      setError(lockoutMessage(guildId, entries, next));
      return;
    }
    setError("");
    setEntries(next);
  }
  async function save() {
    if (!canSave || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      close(await saveIntegrationPermissions(settings, command?.id ?? applicationId, entries));
    } catch (reason) {
      setError(reason instanceof DOMException && reason.name === "AbortError" ? t("RW4lJz") : t("iLdiqY"));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const warning = stale ? t("PD09Sl") : error;
  return <>
    <Modal title={t("N+InBa")} onClose={close} onClosing={() => {
      if (busy) return false;
      if (dirty) { setDiscard(true); return false; }
    }} footer={<>
      <Button variant="secondary" disabled={busy} onClick={() => close()}>{t("ETE/oC")}</Button>
      <Button submitting={busy} disabled={!canSave} onClick={() => void save()}>{t("R3BPH+")}</Button>
    </>}>
      <div className="integrationCommand-list">
        <div className="integrationCommand-preview">
          <Text variant="body-md/semibold">{command ? commandName(command) : applicationName}</Text>
          {command?.description && <Text color="text-muted" variant="body-sm/normal">{command.description}</Text>}
        </div>
        {warning && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{warning}</Text>}
        {command?.required != null && <div className="integrationCommand-notice">
          <CircleInformationIcon size="sm" /><Text variant="body-sm/normal">{tx("2889Gq")}</Text>
          <Button variant="secondary" size="small" onClick={() => setRequired(true)}>{t("HO/oXl")}</Button>
        </div>}
        <PermissionSections guildId={guildId} command={!!command} locked={!canEdit} busy={busy || stale} entries={entries}
          edit={edit} pick={setPicker} />
      </div>
    </Modal>
    {picker && !stale && canEdit && <CommandTargetPicker guildId={guildId} entries={entries} group={picker}
      add={edit} close={() => !command && !dirty ? close() : setPicker(undefined)} />}
    {required && command?.required != null && <RequiredPermissions mask={command.required} close={() => setRequired(false)} />}
    {discard && <ConfirmModal title={t("MrfQ43")} confirmText={t("6GQDFu")} variant="danger" onConfirm={() => close()} onClose={() => setDiscard(false)}>
      {t("DRi46S")}
    </ConfirmModal>}
  </>;
}
