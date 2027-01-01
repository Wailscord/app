import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Field, FormDivider, Modal, Select, Spinner, Switch, TabBar, Text, TextArea, TextInput, useFieldIds } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { GlobeEarthIcon, ImagePlusIcon, LinkIcon, LockIcon, PencilIcon } from "@/icons";
import { useAccess } from "@/stores/channelAccess";
import { getEveryoneRole, getGuild } from "@/stores/guild";
import { computePermissions } from "@/stores/permission";
import { detectImageType, readImageData } from "@/utils/imageType";
import { hasPermission, parsePermissions, Permissions, type PermissionName } from "@/utils/permissions";
import { permissionLabel } from "@/views/guilds/permissionLabels";
import { openModal } from "@/views/menus/shared";
import { canChangePermissions, canEditProject, changeProject } from "./projectMutation";
import { loadProjectSettings, projectDraft, projectPatch, projectPermissions, type ProjectDetails, type ProjectDraft, type Sharing } from "./projectConfig";
import { isCurrentProject, projectGuild, useCurrentProject, type Project } from "./projects";
import "./projectSettings.css";

const maxIconBytes = 2_097_152, iconTypes = ".png,.jpg,.jpeg,.gif,.webp";
type Tab = "project" | "permissions";

const sharing: { value: Sharing; label: MessageKey; description: MessageKey; personal?: [MessageKey, MessageKey]; Icon: typeof LockIcon }[] = [
  { value: "collaborators", label: "GLdC7b", description: "Nvva0C", personal: ["umob1Q", "mU6fzr"], Icon: LockIcon },
  { value: "link", label: "ezD+PA", description: "EcB0kq", Icon: LinkIcon },
  { value: "public", label: "f9AcX6", description: "vA37l0", Icon: GlobeEarthIcon },
];

export const canOpenSettings = (project: Project) => isCurrentProject(project) && !(project.flags & 8) && (canEditProject(project) || project.has_full_access);

export function openProjectSettings(project: Project) {
  if (canOpenSettings(project)) openModal(close => <ProjectSettings project={project} close={close} />);
}

interface TabProps {
  project: Project;
  details: ProjectDetails;
  draft: ProjectDraft;
  disabled: boolean;
  change(patch: Partial<ProjectDraft>): void;
}

function IconTile({ src, disabled, onPick, onError }: { src?: string; disabled: boolean; onPick(source: string): void; onError(message?: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  async function pick(file: File) {
    onError();
    if (file.size > maxIconBytes) return onError(t("ZTAAMc"));
    const type = await detectImageType(file);
    if (!type) return onError(t("azO1Pe"));
    onPick(await readImageData(file, type));
  }
  return <>
    <input ref={input} type="file" hidden accept={iconTypes} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void pick(file).catch(() => onError(t("azO1Pe")));
    }} />
    <button type="button" className="projectIconTile wc-focus-ring" data-empty={!src} disabled={disabled} aria-label={t(src ? "6yrpFR" : "MsUY/S")} onClick={() => input.current?.click()}>
      {src ? <><img src={src} alt="" /><span><PencilIcon size="custom" width={20} height={20} /></span></> : <ImagePlusIcon size="md" />}
    </button>
  </>;
}

function SharingField({ project, draft, disabled, change }: TabProps) {
  const ids = useFieldIds(), personal = project.install_scope === "user";
  const options = sharing.map(({ value, label, description, personal: own, Icon }) => {
    const [title, text] = personal && own ? own : [label, description];
    return { value, label: t(title), description: t(text), prefix: <Icon size="sm" /> };
  });
  return <section className="projectSettingsSection">
    <Text variant="heading-md/semibold" color="text-strong">{t("Rdc7MC")}</Text>
    <Field ids={ids} label={t("SOmT0e")} helperText={options.find(({ value }) => value === draft.sharing)?.description} disabled={disabled}>
      <Select aria-label={t("SOmT0e")} fullWidth options={options} value={draft.sharing} disabled={disabled} onChange={value => change({ sharing: value })} />
    </Field>
  </section>;
}

function GeneralTab(props: TabProps) {
  const { project, details, draft, change } = props, owner = useAccess(() => canEditProject(project)), disabled = props.disabled || !owner;
  const [iconError, setIconError] = useState<string>();
  const name = draft.name.trim();
  const nameError = name && name.length < 2 ? t("ONSqYd", { min: 2, max: 128 }) : undefined;
  return <div className="projectSettingsTab">
    {!owner && <Text variant="body-sm/normal" color="text-muted">{t("s7VnVF")}</Text>}
    <div className="projectSettingsFields">
      <div>
        <div className="projectNameRow">
          <IconTile src={draft.icon ?? details.icon} disabled={disabled} onPick={icon => change({ icon })} onError={setIconError} />
          <TextInput label={t("GWBCF9")} value={draft.name} maxLength={128} disabled={disabled} error={nameError} onChange={value => change({ name: value })} />
        </div>
        {iconError && <Text variant="body-xs/normal" color="text-feedback-critical" aria-live="polite">{iconError}</Text>}
      </div>
      <TextArea label={t("ynaGa1")} placeholder={t("I+3UTL")} value={draft.description} maxLength={400} disabled={disabled} onChange={value => change({ description: value })} />
    </div>
    <SharingField {...props} disabled={disabled} />
  </div>;
}

function PermissionRow({ name, allowed, requested, held, everyone, editable, disabled, toggle }: {
  name: PermissionName; allowed: boolean; requested: boolean; held: boolean; everyone: boolean; editable: boolean; disabled: boolean; toggle(): void;
}) {
  const ids = useFieldIds();
  const note = editable && !held ? "nOtPMM" : !allowed && everyone ? "qJ/3eC" : requested ? undefined : "Y1cUP+";
  return <Field ids={ids} layout="horizontal" label={permissionLabel(name)} description={note && t(note)}>
    <Switch id={ids.controlId} aria-labelledby={ids.labelId} checked={allowed} disabled={disabled || !editable || !held} onChange={toggle} />
  </Field>;
}

function PermissionsTab({ project, details, draft, disabled, change }: TabProps) {
  const editable = useAccess(() => canChangePermissions(project)), guildId = projectGuild(project);
  const held = useAccess(() => { const guild = getGuild(guildId); return guild ? computePermissions(guild) : 0n; });
  const everyone = useAccess(() => parsePermissions(guildId ? getEveryoneRole(guildId)?.permissions : undefined));
  const approved = draft.approved ?? 0n;
  return <div className="projectSettingsRows">{projectPermissions(details).map((name, index) => <Fragment key={name}>
    {index > 0 && <FormDivider />}
    <PermissionRow name={name} allowed={hasPermission(approved, Permissions[name])} requested={hasPermission(details.requested ?? 0n, Permissions[name])}
      held={hasPermission(held, Permissions[name])} everyone={hasPermission(everyone, Permissions[name]) || hasPermission(everyone, Permissions.ADMINISTRATOR)}
      {...{ editable, disabled }} toggle={() => change({ approved: approved ^ Permissions[name] })} />
  </Fragment>)}</div>;
}

function useProjectSettings(project: Project, close: () => void) {
  const current = useCurrentProject(project);
  const [details, setDetails] = useState<ProjectDetails>();
  const [draft, setDraft] = useState<ProjectDraft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(true), dismiss = useRef(close);
  useLayoutEffect(() => { dismiss.current = close; }, [close]);
  useLayoutEffect(() => { if (!current && !busy) dismiss.current(); }, [current, busy]);
  useEffect(() => {
    let live = true;
    mounted.current = true;
    loadProjectSettings(project, () => live).then(value => {
      if (!live) return;
      setDetails(value);
      setDraft(projectDraft(project, value));
    }, () => { if (live) setError(t("Sd9D/R")); });
    return () => { live = mounted.current = false; };
  }, [project]);
  const patch = details && draft && projectPatch(project, details, draft);
  async function save() {
    if (!patch || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await changeProject(project, { kind: "settings", patch }, () => mounted.current);
      dismiss.current();
    } catch {
      if (mounted.current) {
        setBusy(false);
        setError(t("9JPr8h"));
      }
    }
  }
  const change = (next: Partial<ProjectDraft>) => { setError(undefined); setDraft(value => value && { ...value, ...next }); };
  return { details, draft, busy, error, save, change, canSave: !!patch && (patch.name?.length ?? 2) >= 2 };
}

function ProjectSettings({ project, close }: { project: Project; close(): void }) {
  const form = useId();
  const [tab, setTab] = useState<Tab>("project");
  const { details, draft, busy, error, save, change, canSave } = useProjectSettings(project, close);
  const tabbed = !!details && projectPermissions(details).length > 0;
  const props = details && draft && { project, details, draft, disabled: busy, change };
  return <Modal title={t("I2XSKe")} size="large" className="projectSettings" onClose={close} dismissable={!busy} notice={error ? { message: error } : null} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("cpT0Cq")}</Button>
    <Button type="submit" form={form} disabled={!canSave} submitting={busy}>{t("R3BPH+")}</Button>
  </>}>
    <form id={form} className="projectSettingsForm" onSubmit={event => { event.preventDefault(); if (canSave) void save(); }}>
      {tabbed && <TabBar type="top" aria-label={t("2dtUiI")} selected={tab} onSelect={id => setTab(id === "permissions" ? id : "project")}
        items={[{ id: "project", label: t("W0eQfN") }, { id: "permissions", label: t("mfJiDj") }]} />}
      {!props ? !error && <Spinner /> : tabbed && tab === "permissions" ? <PermissionsTab {...props} /> : <GeneralTab {...props} />}
    </form>
  </Modal>;
}
