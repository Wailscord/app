import { openContentLink } from "@/markdown/links";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, ConfirmModal, EmptyState, Field, FormDivider, Heading, Modal, SearchBar, Text, TextButton, useFieldIds } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { ChannelType, type Channel, type PermissionOverwrite } from "@/discord/types";
import { CheckmarkLargeIcon, ChevronSmallDownIcon, CircleErrorIcon, DenyIcon, RefreshIcon, SlashIcon, XSmallIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { computePermissions, isForumLike, useCan, useChannel, useGuild, useGuildStore, useMemberStore, useUserStore } from "@/stores";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { readJSON, writeJSON } from "@/stores/core";
import { requestMembers } from "@/stores/actions/members";
import { APP_REQUIRED, canRemoveOverwrite, emptyOverwrite, sameOverwrite, syncedWithCategory, type OverwriteTarget } from "@/stores/actions/overwritePolicy";
import { addPermissionTarget, appBot, checkPrivateChannel, editablePermissions, editableTarget, GuideChannelError, losesPermission, overwriteChannel,
  overwriteChoice, overwritePermissions, permissionCategory, projectOverwrite, removePermissionTarget, saveOverwrite,
  syncCategoryPermissions, type AccessMode, type OverwriteChoice, type OverwriteDraft, type OverwriteReview, type PermissionChannel } from "@/stores/actions/overwrites";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { channelAccessMask } from "@/stores/actions/serverOnboardingPromptsChannels";
import { useExperimentStore } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { hasPermission, Permissions, type PermissionName } from "@/utils/permissions";
import { AccessCard, AdvancedTargets, permissionsHelp, targetLabel, TargetPicker, type AddTargets, type TargetProps } from "./ChannelPermissionTargets";
import type { ChannelSettingsPanelProps } from "./ChannelSettingsPanel";
import { usePermissionHelp, channelDescription } from "./permissionDescriptions";
import { permissionLabel } from "./permissionLabels";
import { openGuildSettings } from "./settings";
import { Fieldset } from "./settings/fields";
import { SaveBar } from "./settings/SaveBar";
import "./channelPermissions.css";

export function useOverwriteChannel(channelId: string) {
  return useAccess(() => overwriteChannel(channelId));
}

const choices = [
  { value: "deny", label: "6639O5", Icon: XSmallIcon },
  { value: "neutral", label: "ujC3ZS", Icon: SlashIcon },
  { value: "allow", label: "RzDfSk", Icon: CheckmarkLargeIcon },
] as const;

function channelLabel(channel: Channel, name: PermissionName) {
  const forum = isForumLike(channel);
  if (name === "MANAGE_ROLES") return t("ICb6am");
  if (name === "USE_EXTERNAL_APPS") return t("3TzAk0");
  if (name === "READ_MESSAGE_HISTORY" && forum) return t("0RQwtn");
  if (name === "MENTION_EVERYONE" && channel.type === ChannelType.GUILD_STAGE_VOICE) return t("VDUAHO");
  if (channel.type !== ChannelType.GUILD_CATEGORY) {
    if (name === "VIEW_CHANNEL") return t("W/A4Qp");
    if (name === "MANAGE_CHANNELS") return t("nAw15L");
    if (name === "SEND_MESSAGES") return t(forum ? "nJwAHX" : "T32rkC");
    if (name === "SEND_MESSAGES_IN_THREADS") return t(forum ? "fqhqWm" : "fTE74g");
    if (name === "MANAGE_THREADS") return t(forum ? "ossiZD" : "kEqgr7");
  }
  return permissionLabel(name);
}

function autoModHint(group: MessageKey): MessageKey | undefined {
  if (group === "iqlsnD") return "4Z9Fbb";
  if (group === "TS7Cnb") return "1MTnqY";
  if (group === "aSjPgw") return "YjJTtH";
}

function PermissionRow({ label, description, reason, disabled, value, onChange }: {
  label: string; description: ReactNode; reason?: string; disabled: boolean; value: OverwriteChoice; onChange(value: OverwriteChoice): void;
}) {
  const ids = useFieldIds();
  return <div className="channelPerm-row">
    <Field ids={ids} layout="horizontal" label={<>{label}{reason && <DenyIcon size="sm" />}</>} description={description} disabled={disabled}>
      <div id={ids.controlId} className="channelPerm-switch" role="radiogroup" aria-labelledby={ids.labelId} aria-describedby={ids.descriptionId} aria-disabled={disabled}>
        {choices.map(({ Icon, value: choice, label: title }) => <label key={choice} data-choice={choice}>
          <input type="radio" name={ids.controlId} value={choice} aria-label={t("KgPfJx", { permissionName: label, action: t(title) })} disabled={disabled}
            checked={value === choice} onChange={() => onChange(choice)} />
          <Icon size="xs" />
        </label>)}
      </div>
    </Field>
    {reason && <Text variant="body-xs/medium" color="text-feedback-critical">{reason}</Text>}
  </div>;
}

interface ControlsProps {
  channel: Channel & { guild_id: string };
  everyone: boolean;
  current: PermissionOverwrite;
  disabled: boolean;
  onChange: (name: PermissionName, value: OverwriteChoice) => void;
}

function PermissionControls({ channel, everyone, current, disabled, onChange }: ControlsProps) {
  const spec = overwritePermissions(channel);
  const [query, setQuery] = useState("");
  const help = usePermissionHelp(channel.guild_id, query);
  const permissions = editablePermissions(channel);
  const app = current.id === appBot(channel);
  const canSetUp = useCan(Permissions.MANAGE_GUILD, useGuild(channel.guild_id));
  const sections = [];
  let count = 0;
  for (const [group, names] of spec.groups) {
    const rows = [];
    for (const key of names) {
      const label = channelLabel(channel, key);
      const bit = Permissions[key];
      const value = overwriteChoice(current, bit);
      const description = help(key, label, channelDescription(channel, key, everyone, value === "deny"));
      if (description === null) continue;
      const reason = !hasPermission(spec.available, bit) ? t("bTS5lf") : app && (bit & APP_REQUIRED) ? t("yXmgpP") :
        !hasPermission(permissions, bit) ? t("nOtPMM") : undefined;
      const locked = disabled || !!reason;
      count++;
      rows.push(<Fragment key={key}>
        {rows.length > 0 && <FormDivider />}
        <PermissionRow label={label} description={description} reason={reason} disabled={locked} value={value} onChange={(choice) => onChange(key, choice)} />
      </Fragment>);
    }
    const hint = canSetUp ? autoModHint(group) : undefined;
    if (rows.length) sections.push(<Fieldset key={group} title={t(group)} description={hint && tx(hint, { setUpAutomod: "automod", $link: (children, key) =>
      <TextButton key={key} textVariant="body-sm/normal" onClick={() => openGuildSettings(channel.guild_id, "automod")}>{children}</TextButton> })}>{rows}</Fieldset>);
  }
  return <>
    <SearchBar className="channelPerm-find" query={query} onChange={setQuery} placeholder={t("OLJAk3")} />
    <span className="hiddenVisually" role="status">{query.trimStart() && t("I+eHql", { count })}</span>
    {sections.length ? sections : <EmptyState title={t("FVJt+8")} />}
  </>;
}

const advancedKey = "channelPermissionSettingsAdvancedModeOn";

interface Pending {
  channel: PermissionChannel;
  target: OverwriteTarget;
  draft: OverwriteDraft;
}

type Dialog =
  | { kind: "remove"; review: OverwriteReview; entry: PermissionOverwrite; mode: AccessMode }
  | { kind: "sync"; review: OverwriteReview; category: Channel }
  | { kind: "pick"; review: OverwriteReview; mode: "access" | "moderator" }
  | { kind: "lockout"; name: string }
  | { kind: "guide" };

type EditorProps = ChannelSettingsPanelProps & { channel: PermissionChannel; sourceId: string };

function usePermissionSession({ guild, channel, sourceId, onState }: EditorProps, dirty: boolean) {
  const mounted = useRef(false);
  const writing = useRef(false);
  const [session] = useState(() => privatePanelSession(() => mounted.current));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useGuildStore((s) => s.v);
  useMemberStore((s) => s.v);
  useUserStore((s) => s.v);
  useExperimentStore((s) => s.v);
  useApplications((s) => s.revision);
  useChannel(channel.parent_id);
  const parent = permissionCategory(channel);
  const app = channel.type === ChannelType.GUILD_APP ? channel.application_id : undefined;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; onState({ dirty: false, busy: false }); };
  }, [onState]);
  useLayoutEffect(() => { onState({ dirty, busy }); }, [dirty, busy, onState]);
  useEffect(() => {
    const ids = new Set([session.account, guild.owner_id]);
    for (const source of [channel.permission_overwrites, parent?.permission_overwrites]) {
      for (const entry of source ?? []) if (entry.type === 1) ids.add(entry.id);
    }
    requestMembers(guild.id, ids);
  }, [session, guild.id, guild.owner_id, channel.permission_overwrites, parent?.permission_overwrites]);
  useEffect(() => {
    if (app) void loadApplication(app, true).catch(() => { if (mounted.current) setError(t("Sd9D/R")); });
  }, [app]);

  async function run(operation: () => Promise<void>) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      session.assertCurrent();
      await operation();
    } catch (e) {
      if (mounted.current) {
        if (e instanceof GuideChannelError) setDialog({ kind: "guide" });
        else setError(e instanceof Error && (e.message === t("NkZp7j") || e.message === t("RW4lJz")) ? e.message : t("iLdiqY"));
      }
    } finally {
      writing.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return { review: { session, channel, sourceId }, run, parent, app, dialog, setDialog, busy, error, setError };
}

function permissionEntries(channel: PermissionChannel, pending: Map<string, Pending>) {
  const entries = new Map((channel.permission_overwrites ?? []).map((entry) => [entry.id, entry]));
  const original = entries.get(channel.guild_id) ?? emptyOverwrite(channel.guild_id);
  entries.set(channel.guild_id, original);
  let conflict = false;
  for (const [id, edit] of pending) {
    const before = edit.channel.permission_overwrites?.find((entry) => entry.id === id);
    const latest = channel.permission_overwrites?.find((entry) => entry.id === id);
    if (!sameOverwrite(before, latest) || !editableTarget(channel.guild_id, edit.target)) conflict = true;
    entries.set(id, projectOverwrite(before ?? emptyOverwrite(id, edit.target.type), edit.draft));
  }
  const everyone = entries.get(channel.guild_id) ?? original;
  const mask = channelAccessMask(channel);
  return { entries, everyone, mask, conflict };
}

function usePermissionDraft(props: EditorProps) {
  const { channel, guild, sourceId } = props;
  const [selected, select] = useState(guild.id);
  const [pending, setPending] = useState(() => new Map<string, Pending>());
  const dirty = pending.size > 0;
  const state = usePermissionSession(props, dirty);
  const { review, run, dialog, setDialog, busy, setError } = state;
  const { entries, everyone, mask, conflict } = permissionEntries(channel, pending);
  const current = entries.get(selected) ?? everyone;

  function change(target: PermissionOverwrite, patch: OverwriteDraft) {
    const previous = pending.get(target.id);
    const baseline = previous?.channel ?? channel;
    const before = baseline.permission_overwrites?.find((entry) => entry.id === target.id);
    const draft = { ...previous?.draft, ...patch };
    for (const key of Object.keys(patch) as PermissionName[]) {
      if (patch[key] === overwriteChoice(before, Permissions[key])) delete draft[key];
    }
    const next = new Map(pending);
    if (Object.keys(draft).length) next.set(target.id, { target, channel: baseline, draft });
    else next.delete(target.id);
    setPending(next);
    setError("");
  }

  function toggle() {
    const makingPrivate = !hasPermission(BigInt(everyone.deny), mask);
    const value = makingPrivate ? "deny" : "neutral";
    const patch: OverwriteDraft = { VIEW_CHANNEL: value };
    if (mask & Permissions.CONNECT) patch.CONNECT = value;
    if (!makingPrivate) change(everyone, patch);
    else void run(async () => { await checkPrivateChannel(review); change(everyone, patch); });
  }

  function save() {
    if (conflict || !dirty) return;
    void run(async () => {
      const edits = [...pending.values()].sort((a, b) => Number(a.target.id === guild.id) - Number(b.target.id === guild.id));
      for (const edit of edits) {
        const snapshot = { ...review, channel: edit.channel };
        await saveOverwrite(sourceId, edit.target, edit.draft, snapshot);
        setPending((map) => {
          const rest = new Map(map);
          rest.delete(edit.target.id);
          return rest;
        });
      }
    });
  }

  const add: AddTargets = (mode, targets, added) => {
    const snapshot = dialog?.kind === "pick" ? dialog.review : review;
    void run(async () => {
      for (const target of targets) {
        await addPermissionTarget(snapshot, target, mode);
        added?.(target.id);
        if (mode === "advanced") select(target.id);
      }
      setDialog(null);
    });
  };
  function remove(entry: PermissionOverwrite, mode: AccessMode) {
    setDialog({ kind: "remove", entry, mode, review });
  }
  const targets = { guild, channel, entries, pending, busy, remove };
  function reset() { setPending(new Map()); setError(""); }
  return { ...state, targets, change, toggle, save, add, select, current, reset, dirty, conflict };
}

interface PermissionState {
  targets: TargetProps;
  current: PermissionOverwrite;
  app?: string;
  busy: boolean;
  error: string;
  dialog: Dialog | null;
  setDialog(dialog: Dialog | null): void;
  add: AddTargets;
  select(id: string): void;
  change(target: PermissionOverwrite, patch: OverwriteDraft): void;
  run(operation: () => Promise<void>): Promise<void>;
}

function Advanced({ state }: { state: PermissionState }) {
  const { targets, current, app, select, add, change, setDialog } = state;
  const { guild, channel, busy, pending, remove } = targets;
  const bot = appBot(channel);
  const name = targetLabel(guild.id, current);
  const editable = editableTarget(guild.id, current);
  return <div className="channelPerm-layout">
    <AdvancedTargets {...targets} selected={current.id} select={select} add={add} />
    <div className="channelPerm-fields">
      {current.id === bot && app && <div className="channelPerm-appNotice"><InlineNotice>{t("Xq++FA", { appName: getApplication(app)?.name ?? name })}</InlineNotice></div>}
      {!editable && <Text color="text-muted" variant="body-sm/normal">{t("RW4lJz")}</Text>}
      <PermissionControls channel={channel} everyone={current.id === guild.id} current={current}
        disabled={busy || !editable} onChange={(key, choice) => {
          const patch = { [key]: choice };
          if (losesPermission(channel, projectOverwrite(current, patch), Permissions[key])) setDialog({ kind: "lockout", name });
          else change(current, patch);
        }} />
      {current.id !== guild.id && current.id !== bot && <Button variant="critical-secondary"
        disabled={busy || !editable || pending.has(current.id) || !canRemoveOverwrite(computePermissions(channel), current)}
        onClick={() => remove(current, "advanced")}>{t("txPV7k", { name })}</Button>}
    </div>
  </div>;
}

function Editor(props: EditorProps) {
  const { channel, sourceId } = props;
  const [advanced, expand] = useState(() => readJSON(advancedKey, false));
  const state = usePermissionDraft(props);
  const { targets, toggle, parent, review, setDialog, busy, dirty, error, conflict, save, reset } = state;
  const category = channel.type === ChannelType.GUILD_CATEGORY;
  const synced = parent && syncedWithCategory(channel, parent, appBot(channel));
  return <section className="channelPerm">
    <div>
      <Heading variant="heading-lg/semibold">{t(category ? "/uELTj" : "BAZMBn")}</Heading>
      <Text variant="body-sm/normal">{t(category ? "8iAg3Q" : "XLrZyp")}</Text>
      {sourceId !== channel.id && <Text variant="body-sm/medium">{t("BjYvHO", { channelName: channel.name })}</Text>}
    </div>
    {parent && <div className="channelPerm-bar channelPerm-sync">
      {synced ? <RefreshIcon size="custom" width={20} height={20} color="var(--yellow-300)" /> : <CircleErrorIcon size="custom" width={20} height={20} color="var(--yellow-300)" />}
      <Text variant="body-md/normal">{tx(synced ? "ETJqLl" : "OIhm0M", { categoryName: parent.name })}</Text>
      {!synced && <Button variant="secondary" size="small" disabled={busy || dirty}
        onClick={() => setDialog({ kind: "sync", review, category: parent })}>{t("NVwuHq")}</Button>}
    </div>}
    {channel.type === ChannelType.GUILD_STAGE_VOICE && <AccessCard {...targets} mode="moderator"
      openPicker={(mode) => setDialog({ kind: "pick", review, mode })} />}
    <AccessCard {...targets} mode="access" toggle={toggle} openPicker={(mode) => setDialog({ kind: "pick", review, mode })} />
    <FormDivider className="channelPerm-divider" />
    <button type="button" className="channelPerm-advanced wc-focus-ring" aria-expanded={advanced}
      onClick={() => { expand(!advanced); writeJSON(advancedKey, !advanced); }}>
      <Text tag="span" variant="body-lg/semibold">{t("dYRsrm")}</Text><ChevronSmallDownIcon size="custom" width={20} height={20} />
    </button>
    {advanced && <Advanced state={state} />}
    <SaveBar open={dirty || !!error} error={error || (conflict ? t("RW4lJz") : "")} submitting={busy} disabled={busy || !dirty || conflict}
      onReset={reset} onSave={save} />
    <PermissionDialog state={state} />
  </section>;
}

function PermissionDialog({ state }: { state: PermissionState }) {
  const { dialog, setDialog, targets, add, error, run } = state;
  const { guild, channel } = targets;
  function close() { setDialog(null); }
  return <>
    {dialog?.kind === "pick" && <TargetPicker {...targets} mode={dialog.mode} add={add} close={close} error={error} />}
    {dialog?.kind === "remove" && <ConfirmModal title={t("GuPYQB")} variant="danger" cancelText={t("ETE/oC")} confirmText={t("N86XcP")}
      onClose={close} onConfirm={() => run(() => removePermissionTarget(dialog.review, dialog.entry, dialog.mode))}>
      {tx("xERCnZ", { name: targetLabel(guild.id, dialog.entry) })}
    </ConfirmModal>}
    {dialog?.kind === "sync" && <ConfirmModal title={t("YWMtRe")} confirmText={t("eW8Gy4")} cancelText={t("s4uM3b")}
      onClose={close} onConfirm={() => run(() => syncCategoryPermissions(dialog.review, dialog.category))}>
      {tx("iKW+jY", { channelName: `#${channel.name}`, categoryName: dialog.category.name })}
    </ConfirmModal>}
    {dialog?.kind === "lockout" && <Modal title={t("vElC9b")} onClose={close} size="small"
      footer={<><Button variant="secondary" onClick={() => openContentLink(permissionsHelp)}>{t("psXQHP")}</Button><Button onClick={close}>{t("BddRzS")}</Button></>}>
      <Text>{tx("yslqFM", { name: dialog.name })}</Text>
    </Modal>}
    {dialog?.kind === "guide" && <Modal title={t("ZzdgUm")} onClose={close} size="small" footer={<Button onClick={close}>{t("BddRzS")}</Button>}>
      <Text>{tx("DwY2vN", { $link: (children, key) => <Button key={key} variant="link" onClick={() => { close(); openGuildSettings(guild.id, "onboarding"); }}>{children}</Button> })}</Text>
    </Modal>}
  </>;
}

export function ChannelPermissions({ guild, channel: source, onState }: ChannelSettingsPanelProps) {
  const channel = useOverwriteChannel(source.id);
  const auth = useUserStore((s) => s.authSession);
  const connected = useLurkingStore((s) => s.connected);
  if (!auth || !connected || !channel || channel.guild_id !== guild.id) return <Text role="alert">{t("RW4lJz")}</Text>;
  return <Editor key={`${source.id}:${channel.id}`} guild={guild} channel={channel} sourceId={source.id} onState={onState} />;
}
