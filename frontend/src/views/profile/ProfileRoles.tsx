import { useState } from "react";
import { ContextMenu, Text, Tooltip, openContextMenu } from "@/components/common";
import type { Role } from "@/discord/types";
import { showsRoleIcon } from "@/discord/roleIcons";
import type { RoleContext } from "@/extensions/api";
import { useExtensionMenuItems } from "@/extensions/Slot";
import { showToast } from "@/extensions/registry";
import { t, type MessageKey } from "@/i18n";
import { ChevronSmallLeftIcon, PlusSmallIcon, XSmallIcon } from "@/icons";
import { useGuild, useSortedRoles } from "@/stores";
import { changeRoleMember } from "@/stores/actions/roleMembers";
import { useRolePreview } from "@/stores/rolePreview";
import { intToHex } from "@/utils";
import { roleIconSource } from "@/utils/roleIcon";
import { openGuildSettings } from "@/views/guilds/settings";
import { canOpenGuildTab } from "@/views/guilds/settings/access";
import { copyText } from "@/views/menus/shared";
import { BodySection, type ProfileSurface } from "./BodySection";
import { moderationRights } from "./perms";
import { useRoleRows } from "./useRoleRows";
import type { ProfileData } from "./useProfileData";

function RoleMenu({ context, onClose }: { context: RoleContext; onClose(): void }) {
  const entries = useExtensionMenuItems("role", context);
  if (entries.length) entries.push({ type: "separator" });
  if (canOpenGuildTab(context.guildId, "roles")) entries.push({ type: "item", id: "edit-role", label: t("Ln7OND"),
    action: () => openGuildSettings(context.guildId, "roles") });
  entries.push({ type: "item", id: "copy-role-id", label: t("sMsaLg"), action: () => copyText(context.role.id) });
  return <ContextMenu onClose={onClose} aria-label={context.role.name} items={entries} />;
}

function changeRole(guildId: string, role: Role, userId: string, add: boolean) {
  void changeRoleMember(guildId, role, userId, add).catch((error: unknown) => showToast(error instanceof Error ? error.message : String(error), { kind: "error" }));
}

export function ProfileRoles({ data, guildId, addLabel = "e3Wlyw", surface = "popout" }: {
  data: ProfileData; guildId: string; addLabel?: MessageKey; surface?: ProfileSurface;
}) {
  const guild = useGuild(guildId);
  const roles = useSortedRoles(guildId);
  const [expanded, expand] = useState(false);
  const user = data.user;
  const member = data.member;
  const rights = user != null ? moderationRights(guildId, user.id) : null;
  const preview = useRolePreview(guildId);
  const viewingSelf = preview?.userId === user?.id;
  const mayEdit = !preview && rights?.manageRoles === true;
  const held = viewingSelf ? preview?.roleIds : member?.roles;
  const selected = roles.filter((role) => held?.includes(role.id));
  const canEdit = (role: Role) => mayEdit && !role.managed && (rights?.isOwner === true || role.position < (rights?.myTopRole ?? 0));
  const addable = roles.filter((role) => role.id !== guildId && !held?.includes(role.id) && canEdit(role));
  const canAdd = mayEdit && addable.length > 0, modal = surface === "modal";
  const { ref, visible } = useRoleRows(selected.map(({ id, name }) => id + name).join(), selected.length, expanded || modal, canAdd);
  if (!user || !member || !selected.length && !canAdd) return null;
  const more = t(expanded ? "XnXtCt" : "DY6n4q");
  return <BodySection title={t("LPJmL/")} surface={surface} className="up-rolesSection">
    <div ref={ref} className="up-rolesRoot" role="group" aria-label={t("PCs0oo", { numRoles: selected.length })}>
      {selected.slice(0, visible).map((role) => <div key={role.id} className="up-role" tabIndex={0} aria-label={role.name} data-removable={canEdit(role) || undefined}
        onContextMenu={(event) => openContextMenu(event, (close) => <RoleMenu context={{ role, guildId }} onClose={close} />)}>
        <span className="up-roleDot" style={{ backgroundColor: intToHex(role.color) ?? "var(--primary-300)" }} />
        <span className="up-roleName">{role.name}</span>
        {showsRoleIcon(guild, role) && <img className="up-roleIcon" src={roleIconSource(role, 16)} alt="" />}
        {canEdit(role) && <Tooltip text={t("T+3Adg")} spacing={4}><button type="button" className="up-roleRemove wc-focus-ring" aria-label={t("QrxwhY", { roleName: role.name })}
          onClick={() => changeRole(guildId, role, user.id, false)}><XSmallIcon size="xxs" color="currentColor" /></button></Tooltip>}
      </div>)}
      {!modal && (expanded || visible < selected.length) && <Tooltip text={more}><button type="button" className="up-role up-moreRoles wc-focus-ring" onClick={() => expand(!expanded)}
        aria-label={expanded ? more : t("zr0Y5R", { numberOfItems: selected.length - visible })}>{expanded ? <ChevronSmallLeftIcon size="xs" color="currentColor" /> :
          <Text tag="span" variant="body-xs/normal" color="none">+{selected.length - visible}</Text>}</button></Tooltip>}
      {canAdd && <Tooltip text={selected.length ? t(addLabel) : null}><button type="button" className="up-addRole wc-focus-ring" aria-label={t(addLabel)} aria-haspopup="menu"
        onClick={(event) => openContextMenu(event, (close) => <ContextMenu onClose={close} aria-label={t("e3Wlyw")}
          items={addable.map((role) => ({ type: "item", id: role.id, label: role.name, action: () => changeRole(guildId, role, user.id, true) }))} />)}>
        <PlusSmallIcon size="sm" color="currentColor" />{!selected.length && <Text tag="span" variant="body-xs/normal" color="none">{t(addLabel)}</Text>}</button></Tooltip>}
    </div>
  </BodySection>;
}
