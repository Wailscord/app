import { useId, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { Button, ContextMenu, MenuGroup, MenuItem, Modal, Popout, Select, Spinner, Text, TextInput, Tooltip, openContextMenu } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { AppsIcon, BellIcon, BellSlashIcon, LinkExternalSmallIcon, FolderIcon, IdIcon, MoreHorizontalIcon, PencilIcon, PinUprightIcon, PinUprightSlashIcon, RobotIcon } from "@/icons";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useAccess } from "@/stores/channelAccess";
import { useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { setting, useUserSetting } from "@/stores/userSettings";
import { openModal } from "@/views/menus/shared";
import { containsInvite, hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { canEditProject, canMoveTo, changeProject, removalReview, sameRemovalReview, type ProjectChange, type RemovalReview } from "./projectMutation";
import { setProjectMuted } from "./projectPreferences";
import { canCreateProject, canPinApp, eligibleGuilds, isCurrentProject, openDiscordProject, openProject, safeName, setAppPinned, useAppPinned, useCurrentProject, type Project } from "./projects";
import "../guilds/conjureRemoval.css";
import "./projectActions.css";

function openEditor(project: Project) {
  if (!isCurrentProject(project)) return;
  void openDiscordProject(project).catch(() => {
    if (isCurrentProject(project)) showToast(t("Sd9D/R"), { kind: "error" });
  });
}

function copyProjectId(project: Project) {
  if (!isCurrentProject(project) || !navigator.clipboard?.writeText) return;
  void navigator.clipboard.writeText(project.id).then(() => {
    if (isCurrentProject(project)) showToast(t("CmfaZG"), { kind: "success" });
  }, () => {
    if (isCurrentProject(project)) showToast(t("Sd9D/R"), { kind: "error" });
  });
}

type Dialog = { kind: "rename" } | { kind: "move" | "delete"; review: RemovalReview };

function editProject(project: Project, kind: Dialog["kind"]) {
  if (!canEditProject(project)) return;
  let dialog: Dialog;
  if (kind === "rename") dialog = { kind };
  else {
    const review = removalReview(project);
    if (!review) return;
    dialog = { kind, review };
  }
  openModal(close => <ProjectDialog project={project} dialog={dialog} close={close} />);
}

function ProjectMenu({ project, close, inline }: { project: Project; close(): void; inline?: boolean }) {
  const current = useCurrentProject(project);
  const pinned = useAppPinned(project.id);
  const muted = useUserSetting(() => setting("conjure", "projects", project.id, "muted") === true);
  const hideInvites = useStreamerMode(hideInstantInvites);
  const owner = useAccess(() => canEditProject(project));
  const reviewable = useAccess(() => owner && removalReview(project) !== null);
  useLayoutEffect(() => { if (!current) close(); }, [current, close]);
  if (!current) return null;
  const copy = typeof navigator.clipboard?.writeText === "function";
  return <ContextMenu className="conjureProjectMenu" inline={inline} onClose={close} aria-label={t("ogxXGq")}>
    {(pinned || canPinApp(project)) && <MenuGroup>
      {pinned && <MenuItem id="open-pinned-app" label={t("g9lhyb")} action={() => {
        if (isCurrentProject(project)) openProject(project, true);
      }} />}
      {pinned ? <MenuItem id="unpin-from-rail" label={t("fQk4Zq")} icon={PinUprightSlashIcon} action={() => {
        if (isCurrentProject(project)) setAppPinned(project, false);
      }} /> : <MenuItem id="pin-to-rail" label={t("ACVCM1")} icon={PinUprightIcon} action={() => {
        if (isCurrentProject(project) && canPinApp(project)) setAppPinned(project, true);
      }} />}
    </MenuGroup>}
    <MenuGroup>
      {reviewable && <MenuItem id="move" label={t("J9OF2X")} action={() => editProject(project, "move")} />}
      {owner && !(hideInvites && containsInvite(project.name)) && <MenuItem id="rename" label={t("7asiR3")} icon={PencilIcon}
        action={() => editProject(project, "rename")} />}
      <MenuItem id="open-editor" label={t("8L5bZG")} subtext={t("r1LjAe")} icon={LinkExternalSmallIcon} action={() => openEditor(project)} />
    </MenuGroup>
    <MenuGroup>
      <MenuItem id="mute" label={muted ? t("s9rCuH") : t("a+i/As")} icon={muted ? BellIcon : BellSlashIcon} action={() => {
        void setProjectMuted(project, !muted).catch(() => {
          if (isCurrentProject(project)) showToast(t("9JPr8h"), { kind: "error" });
        });
      }} />
    </MenuGroup>
    {(reviewable || copy) && <MenuGroup>
      {reviewable && <MenuItem id="delete" label={t("oyYWHE")} color="danger" action={() => editProject(project, "delete")} />}
      {copy && <MenuItem id="copy-project-id" label={t("nm/zuU")} icon={IdIcon} action={() => copyProjectId(project)} />}
    </MenuGroup>}
  </ContextMenu>;
}

export function projectContext(event: MouseEvent, project: Project): void {
  if (event.defaultPrevented || !isCurrentProject(project)) return;
  const opener = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : event.currentTarget.querySelector("button");
  opener?.focus({ preventScroll: true });
  openContextMenu(event, close => <ProjectMenu project={project} close={close} />);
}

export function ProjectActions({ project }: { project: Project }) {
  return <Tooltip text={t("UKOtz+")} labelChild={false}>
    <span className="conjureProjectActions">
      <Popout position="bottom" align="right" animation="none"
        renderPopout={({ closePopout }) => <ProjectMenu project={project} close={closePopout} inline />}>
        <Button size="small" variant="icon-only" icon={MoreHorizontalIcon} aria-label={t("UKOtz+")} aria-haspopup="menu"
          onClick={event => event.currentTarget.focus({ preventScroll: true })} onContextMenu={event => projectContext(event, project)} />
      </Popout>
    </span>
  </Tooltip>;
}

function DeleteSummary({ project, review }: { project: Project; review: RemovalReview }) {
  const name = safeName(project.name);
  if (!review.server) return <Text variant="body-md/normal">{t("0OmrVn")}</Text>;
  return <>
    <Text variant="body-md/normal">{t("9CvVB9", { app: name, server: safeName(review.server) })}</Text>
    <div>
      <Text variant="body-md/semibold" color="text-strong">{t("+E2PqP")}</Text>
      <div className="projectRemovalItems">
        <div className="projectRemovalItem"><FolderIcon size="sm" /><span>{name}</span></div>
        {review.channels.map(channel => <div key={channel.id} className="projectRemovalItem">
          <AppsIcon size="sm" /><span>#{safeName(channel.name)}</span>
        </div>)}
        {project.preview_application_id && <div className="projectRemovalItem"><RobotIcon size="sm" /><span>{t("664n2O", { name })}</span></div>}
      </div>
    </div>
  </>;
}

function MoveAlternative({ project, busy, close }: { project: Project; busy: boolean; close(): void }) {
  if (project.flags & 8) return null;
  return <Text variant="body-md/normal" color="text-subtle">
    {tx(project.install_scope === "guild" ? "CYYB01" : "Tm08Vx", {
      $link: (children, key) => <button key={key} type="button" className="conjureProjectCopy wc-focus-ring" disabled={busy}
        onClick={() => { close(); openEditor(project); }}>{children} ({t("8L5bZG")}) <LinkExternalSmallIcon size="xs" /></button>,
    })}
  </Text>;
}

function ProjectDialog({ project, dialog, close }: { project: Project; dialog: Dialog; close(): void }) {
  const current = useCurrentProject(project);
  const owner = useAccess(() => canEditProject(project));
  const reviewed = useAccess(() => dialog.kind === "rename" || sameRemovalReview(project, dialog.review));
  const hideInvites = useStreamerMode(hideInstantInvites);
  const [name, setName] = useState(project.name);
  const [destination, setDestination] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(false), writing = useRef(false);
  const formId = useId();
  const { kind } = dialog;
  const visible = current && owner && (reviewed || busy) && !(kind === "rename" && hideInvites && (containsInvite(name) || containsInvite(project.name)));
  useLayoutEffect(() => {
    mounted.current = visible;
    if (!visible) close();
    return () => { mounted.current = false; };
  }, [visible, close]);
  useGuildStore(s => s.v);
  useMemberStore(s => s.v);
  useRolePreviewStore(s => s.v);
  if (!visible) return null;

  const projectName = safeName(project.name);
  const trimmed = name.trim();
  const nameError = !trimmed ? t("l669D8") : trimmed.length < 2 || trimmed.length > 128 ? t("ONSqYd", { min: 2, max: 128 }) : undefined;
  const guilds = kind === "move" ? eligibleGuilds().filter(guild => canMoveTo(project, guild)) : [];
  const personal = kind === "move" && project.install_scope === "guild" && canCreateProject();
  const target = guilds.find(guild => guild.id === destination);
  const toPersonal = personal && destination === "personal";
  const from = dialog.kind !== "rename" && dialog.review.server ? safeName(dialog.review.server) : undefined;
  const to = target && safeName(target.name);
  const disabled = busy || (kind === "rename" ? !!nameError || trimmed === project.name : kind === "move" && !toPersonal && !target);
  const title = kind === "delete" ? t("CJBhb2", { name: projectName }) : kind === "move" ? t("JkFQk4", { projectName }) : t("7asiR3");
  const action = kind === "delete" ? from ? t("aC42bN") : t("oyYWHE") : kind === "move" ? t("EGt8GG") : t("TY+auE");

  async function submit() {
    if (disabled || writing.current || !mounted.current) return;
    const change: ProjectChange = dialog.kind === "rename" ? { kind: "rename", name: trimmed } : dialog.kind === "delete" ?
      { kind: "delete", review: dialog.review } : { kind: "move", review: dialog.review, target: target ? { id: target.id, name: target.name } : null };
    writing.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await changeProject(project, change, () => mounted.current);
    } catch (reason) {
      if (!mounted.current) return;
      writing.current = false;
      setBusy(false);
      setError(kind === "delete" ? t("0XDHob") : kind === "rename" ? t("Fi7boI") :
        target && reason instanceof DiscordAPIError && reason.status === 403 ? t("5SqC1n") : t("A8U0kI"));
      return;
    }
    if (kind === "move") showToast(target ? t("J/WRVu", { server: safeName(target.name) }) : t("fMcCGp"), { kind: "success" });
    close();
  }

  return <Modal title={title} className="conjureProjectDialog" size={kind === "move" ? "medium" : "small"}
    onClosing={() => { mounted.current = false; }} onClose={close} dismissable={!busy} footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
      <Button type="submit" form={formId} variant={kind === "delete" ? "danger" : "brand"} disabled={disabled} submitting={busy}>{action}</Button>
    </>}>
    <form id={formId} className="conjureProjectForm" onSubmit={event => { event.preventDefault(); void submit(); }}>
      {kind === "rename" && <TextInput autoFocus autoComplete="off" label={t("knevPu")} placeholder={t("BC/eIO")} maxLength={128}
        value={name} onChange={value => { setName(value); setError(undefined); }} error={nameError} disabled={busy} />}
      {!reviewed && <Spinner />}
      {kind === "move" && reviewed && <>
        <MoveAlternative project={project} busy={busy} close={close} />
        <Text variant="body-md/medium" color="text-strong">{t("wcTYHC")}</Text>
        <Select aria-label={t("wcTYHC")} value={target?.id ?? (toPersonal ? "personal" : undefined)} placeholder={t("UMvU+1")}
          disabled={busy || (!personal && !guilds.length)} onChange={value => { setDestination(value); setError(undefined); }}
          options={[...(personal ? [{ value: "personal", label: t("4GZfkV") }] : []), ...guilds.map(guild => ({ value: guild.id, label: safeName(guild.name) }))]} />
        {!personal && !guilds.length && <Text variant="body-sm/normal" color="text-subtle">{t("NXvmoQ")}</Text>}
        {(to || toPersonal) && <Text variant="body-sm/normal" color="text-subtle">{from ? to ? t("YMqOtm", { from, to }) : t("QJoTEL", { from }) : t("phqFMV", { to })}</Text>}
        {from && to && <Text variant="body-sm/normal" color="text-subtle">{t("+4A5Lz")}</Text>}
      </>}
      {dialog.kind === "delete" && reviewed && <DeleteSummary project={project} review={dialog.review} />}
      {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    </form>
  </Modal>;
}
