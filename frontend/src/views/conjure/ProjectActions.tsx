import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { Button, ContextMenu, MenuGroup, MenuItem, Modal, Popout, Select, Spinner, Text, Tooltip, openContextMenu } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { AppsIcon, BellIcon, BellSlashIcon, LinkExternalSmallIcon, FolderIcon, IdIcon, MoreHorizontalIcon, PinUprightIcon, PinUprightSlashIcon, RobotIcon, SettingsIcon } from "@/icons";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useAccess } from "@/stores/channelAccess";
import { useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { setting, useUserSetting } from "@/stores/userSettings";
import { openModal } from "@/views/menus/shared";
import { containsInvite, hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { canEditProject, canMoveTo, canRemoveFromServer, canUnpublish, changeProject, removalReview, sameRemovalReview, type ProjectChange, type RemovalReview } from "./projectMutation";
import { setProjectMuted } from "./projectPreferences";
import { canCreateProject, canPinApp, eligibleGuilds, isCurrentProject, openDiscordProject, openProject, projectChanged, projectGuild, safeName, setAppPinned, useAppPinned, useCurrentProject, type Project } from "./projects";
import { ConjureRemoval } from "@/views/guilds/ConjureRemoval";
import { canOpenSettings, openProjectSettings } from "./ProjectSettings";
import "../guilds/conjureRemoval.css";
import "./projectActions.css";

const profileWidget = 3;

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

interface Dialog { kind: "move" | "delete"; review: RemovalReview }

function editProject(project: Project, kind: Dialog["kind"]) {
  const review = canEditProject(project) && removalReview(project);
  if (review) openModal(close => <ProjectDialog project={project} dialog={{ kind, review }} close={close} />);
}

function useServerRemoval(project: Project) {
  return useAccess(() => canRemoveFromServer(project) ? project.application_id : undefined);
}

function ProjectMenu({ project, close, inline }: { project: Project; close(): void; inline?: boolean }) {
  const current = useCurrentProject(project);
  const pinned = useAppPinned(project.id);
  const muted = useUserSetting(() => setting("conjure", "projects", project.id, "muted") === true);
  const hideInvites = useStreamerMode(hideInstantInvites);
  const owner = useAccess(() => canEditProject(project));
  const reviewable = useAccess(() => owner && removalReview(project) !== null);
  const unpublishable = useAccess(() => canUnpublish(project)), removable = useServerRemoval(project);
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
      {canOpenSettings(project) && !(hideInvites && containsInvite(project.name)) && <MenuItem id="settings" label={t("FzfmQ8")} icon={SettingsIcon}
        action={() => openProjectSettings(project)} />}
      <MenuItem id="open-editor" label={t("8L5bZG")} subtext={t("r1LjAe")} icon={LinkExternalSmallIcon} action={() => openEditor(project)} />
    </MenuGroup>
    <MenuGroup>
      <MenuItem id="mute" label={muted ? t("s9rCuH") : t("a+i/As")} icon={muted ? BellIcon : BellSlashIcon} action={() => {
        void setProjectMuted(project, !muted).catch(() => {
          if (isCurrentProject(project)) showToast(t("9JPr8h"), { kind: "error" });
        });
      }} />
    </MenuGroup>
    {(unpublishable || removable || reviewable || copy) && <MenuGroup>
      {unpublishable && <MenuItem id="unpublish" label={t(project.install_scope === "guild" ? "mS61Dm" : "jYAR58")} color="danger" action={() => openUnpublish(project)} />}
      {removable && <MenuItem id="unpublish-from-server" label={t("mS61Dm")} color="danger" action={() => openServerRemoval(project, removable)} />}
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

function useSubmit(project: Project, close: () => void, visible: boolean) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(false), writing = useRef(false);
  useLayoutEffect(() => {
    mounted.current = visible;
    if (!visible) close();
    return () => { mounted.current = false; };
  }, [visible, close]);
  async function submit(change: ProjectChange, failure: (reason: unknown) => string, done?: string) {
    if (writing.current || !mounted.current) return;
    writing.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await changeProject(project, change, () => mounted.current);
    } catch (reason) {
      if (!mounted.current) return;
      writing.current = false;
      setBusy(false);
      setError(failure(reason));
      return;
    }
    if (done) showToast(done, { kind: "success" });
    close();
  }
  return { busy, error, setError, submit, closing: () => { mounted.current = false; } };
}

function MoveFields({ project, review, busy, destination, choose, close }: {
  project: Project; review: RemovalReview; busy: boolean; destination?: string; choose(value: string): void; close(): void;
}) {
  const guilds = eligibleGuilds().filter(guild => canMoveTo(project, guild));
  const personal = project.install_scope === "guild" && canCreateProject(), target = guilds.find(guild => guild.id === destination);
  const toPersonal = personal && destination === "personal";
  const from = review.server && safeName(review.server), to = target && safeName(target.name);
  return <>
    <MoveAlternative project={project} busy={busy} close={close} />
    <Text variant="body-md/medium" color="text-strong">{t("wcTYHC")}</Text>
    <Select aria-label={t("wcTYHC")} value={target?.id ?? (toPersonal ? "personal" : undefined)} placeholder={t("UMvU+1")}
      disabled={busy || (!personal && !guilds.length)} onChange={choose}
      options={[...(personal ? [{ value: "personal", label: t("4GZfkV") }] : []), ...guilds.map(guild => ({ value: guild.id, label: safeName(guild.name) }))]} />
    {!personal && !guilds.length && <Text variant="body-sm/normal" color="text-subtle">{t("NXvmoQ")}</Text>}
    {(to || toPersonal) && <Text variant="body-sm/normal" color="text-subtle">{from ? to ? t("YMqOtm", { from, to }) : t("QJoTEL", { from }) : t("phqFMV", { to })}</Text>}
    {from && to && <Text variant="body-sm/normal" color="text-subtle">{t("+4A5Lz")}</Text>}
  </>;
}

function ProjectDialog({ project, dialog: { kind, review }, close }: { project: Project; dialog: Dialog; close(): void }) {
  const current = useCurrentProject(project);
  const owner = useAccess(() => canEditProject(project));
  const reviewed = useAccess(() => sameRemovalReview(project, review));
  const [destination, setDestination] = useState<string>();
  const [saving, setSaving] = useState(false);
  const { busy, error, setError, submit, closing } = useSubmit(project, close, current && owner && (reviewed || saving));
  useGuildStore(s => s.v);
  useMemberStore(s => s.v);
  useRolePreviewStore(s => s.v);
  if (!current || !owner || !(reviewed || saving)) return null;
  const moving = kind === "move", target = moving ? eligibleGuilds().find(guild => guild.id === destination && canMoveTo(project, guild)) : undefined;
  const toPersonal = destination === "personal" && project.install_scope === "guild" && canCreateProject();
  async function confirm() {
    setSaving(true);
    if (moving) {
      await submit({ kind, review, target: target ? { id: target.id, name: target.name } : null },
        reason => target && reason instanceof DiscordAPIError && reason.status === 403 ? t("5SqC1n") : t("A8U0kI"),
        target ? t("J/WRVu", { server: safeName(target.name) }) : t("fMcCGp"));
    } else await submit({ kind, review }, () => t("0XDHob"));
    setSaving(false);
  }
  return <Modal title={moving ? t("JkFQk4", { projectName: safeName(project.name) }) : t("CJBhb2", { name: safeName(project.name) })} className="conjureProjectDialog"
    size={moving ? "medium" : "small"} notice={error ? { message: error } : null} onClosing={closing} onClose={close} dismissable={!busy} footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
      <Button variant={moving ? "brand" : "danger"} disabled={busy || moving && !toPersonal && !target} submitting={busy}
        onClick={() => void confirm()}>{moving ? t("EGt8GG") : review.server ? t("aC42bN") : t("oyYWHE")}</Button>
    </>}>
    <div className="conjureProjectForm">
      {!reviewed ? <Spinner /> : moving ? <MoveFields {...{ project, review, busy, destination, close }} choose={value => { setDestination(value); setError(undefined); }} />
        : <DeleteSummary project={project} review={review} />}
    </div>
  </Modal>;
}

function openUnpublish(project: Project) {
  if (canUnpublish(project)) openModal(close => <UnpublishDialog project={project} close={close} />);
}

function UnpublishDialog({ project, close }: { project: Project; close(): void }) {
  const current = useCurrentProject(project), allowed = useAccess(() => canUnpublish(project));
  const { busy, error, submit, closing } = useSubmit(project, close, current && allowed);
  if (!current || !allowed) return null;
  const app = safeName(project.name);
  const text = project.install_scope === "guild" ? "6upWvS" : project.supported_surfaces.includes(profileWidget) ? "2v0NoQ" : "wve4kB";
  return <Modal size="small" title={t("m8KWic", { app })} subtitle={t(text)} notice={error ? { message: error } : null} onClosing={closing} onClose={close}
    dismissable={!busy} footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
      <Button variant="danger" submitting={busy} onClick={() => void submit({ kind: "unpublish" }, () => t("rE/0SD"), t("b8LN7N", { app }))}>{t("GqcQyH")}</Button>
    </>} />;
}

function openServerRemoval(project: Project, applicationId: string) {
  const guildId = projectGuild(project);
  if (!guildId || !canRemoveFromServer(project)) return;
  openModal(close => <ConjureRemoval guildId={guildId} source={{ kind: "project", applicationId }} close={close}
    removed={() => { projectChanged(project); close(); }}>{null}</ConjureRemoval>);
}
