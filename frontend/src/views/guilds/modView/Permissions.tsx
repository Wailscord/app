import { useState, type ReactNode } from "react";
import { openContextMenu, Scroller, SearchBar, Text, Tooltip } from "@/components/common";
import type { Role } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallRightIcon, CirclePlusIcon, ShieldLockIcon } from "@/icons";
import { memberGrants, type Grant } from "@/stores/actions/modView";
import { useAccess } from "@/stores/channelAccess";
import { getGuild, useSortedRoles } from "@/stores/guild";
import type { StoredMember } from "@/stores/member";
import { can } from "@/stores/permission";
import { useRolePreview } from "@/stores/rolePreview";
import { Permissions } from "@/utils/permissions";
import { MemberRolesMenu } from "@/views/profile/UserContextMenu";
import { usePermissionHelp } from "../permissionDescriptions";
import { permissionLabel } from "../permissionLabels";
import { RolePill } from "../review/MemberName";
import { openGuildSettings } from "../settings";
import { groups } from "../settings/RolePermissions";
import { Section } from "./Rows";

export function Roles({ member, guildId }: { member: StoredMember; guildId: string }) {
  const preview = useRolePreview(guildId);
  const roles = useSortedRoles(guildId).filter((role) => role.id !== guildId && member.roles.includes(role.id));
  const editable = useAccess(() => can(Permissions.MANAGE_ROLES, getGuild(guildId))) && !preview;
  return <Section title={t("LPJmL/")}><div className="modRow"><div className="modRoles">
    {roles.map((role, index) => index ? <RolePill key={role.id} role={role} guildId={guildId} />
      : <Tooltip key={role.id} text={t("93S+lG")}><span><RolePill className="modHighestRole" role={role} guildId={guildId} /></span></Tooltip>)}
    {editable && <Tooltip text={t("ljnBlo")}><button type="button" className="modAddRole wc-focus-ring" aria-label={t("ljnBlo")} aria-haspopup="menu"
      onClick={(event) => openContextMenu(event, (close) => <MemberRolesMenu guildId={guildId} userId={member.user_id} edit onClose={close} />)}>
      <CirclePlusIcon size="custom" width={20} height={20} />
    </button></Tooltip>}
    {!roles.length && !editable && <Text variant="body-sm/normal" className="modNoRoles">{t("nZfHsf")}</Text>}
  </div></div></Section>;
}

function listedGrants(guildId: string, userId: string) {
  const grants = memberGrants(guildId, userId), listed: { category: string; grant: Grant }[] = [];
  for (const [key, names] of groups) for (const name of names) {
    const grant = grants.get(name);
    if (grant && !(name === "USE_EXTERNAL_SOUNDS" && key === "cKobO5")) listed.push({ category: t(key), grant });
  }
  return listed;
}

export function ModGrants({ guildId, userId, open }: { guildId: string; userId: string; open: () => void }) {
  const grants = listedGrants(guildId, userId);
  const shown = grants.filter(({ grant }) => grant.moderator);
  const all = <button type="button" className="modAllGrants wc-focus-ring" onClick={open}>
    <Text tag="span" variant="body-sm/medium" color="interactive-text-default">{tx("0x6aTm", { count: grants.length })}</Text><ChevronSmallRightIcon size="custom" width={16} height={16} />
  </button>;
  return <Section title={t("ZCq2nC")} trailing={all}><div className="modRow"><div className="modChips">
    {shown.length ? shown.map(({ grant: { name, elevated } }) => <span key={name} className="modChip" data-elevated={elevated || undefined}>
      {elevated && <ShieldLockIcon size="custom" width={16} height={16} color="var(--text-brand)" />}
      <Text tag="span" variant="body-xs/medium" color="interactive-text-default">{permissionLabel(name)}</Text>
    </span>) : <span className="modChip"><Text tag="span" variant="body-sm/normal" color="text-feedback-positive">{t("sXhykX")}</Text></span>}
  </div></div></Section>;
}

function Level({ grant: { elevated, moderator } }: { grant: Grant }) {
  if (!elevated && !moderator) return null;
  return <><span className="modDot" aria-hidden />{elevated ? <Tooltip text={t("GZvXuP")}><span className="modElevated">
    <ShieldLockIcon size="custom" width={12} height={12} color="var(--text-brand)" /><Text tag="span" variant="body-xs/normal" color="text-brand">{t("k7Kqj7")}</Text>
  </span></Tooltip> : <Text tag="span" variant="body-xs/normal" color="text-muted">{t("IfqUEM")}</Text>}</>;
}

function GrantRole({ role, guildId, editable }: { role: Role; guildId: string; editable: boolean }) {
  const pill = <RolePill role={role} guildId={guildId} />;
  return editable && role.id !== guildId ? <button type="button" className="modGrantRole wc-focus-ring" onClick={() => openGuildSettings(guildId, "roles")}>{pill}</button> : pill;
}

function GrantCard({ guildId, category, grant, editable, children }: { guildId: string; category: string; grant: Grant; editable: boolean; children: ReactNode }) {
  const { name, roles, owner, elevated } = grant;
  return <article className="modGrant" data-elevated={elevated || undefined}>
    <header>
      <div><Text variant="body-md/medium" color="text-strong">{permissionLabel(name)}</Text>
        <div className="modGrantLevel"><Text tag="span" variant="body-xs/normal" color="text-muted">{category}</Text><Level grant={grant} /></div></div>
      <Text variant="body-sm/medium">{t("KmJI4A", { roleCount: roles.length + Number(owner) })}</Text>
    </header>
    <Text variant="body-sm/normal" color="text-subtle">{children}</Text>
    <div className="modGrantRoles">
      {roles.map((role) => <GrantRole key={role.id} role={role} guildId={guildId} editable={editable} />)}
      {owner && <span className="modOwner"><Text tag="span" variant="body-xs/medium">{t("pclUFJ")}</Text></span>}
    </div>
  </article>;
}

export function GrantedPermissions({ guildId, userId, member }: { guildId: string; userId: string; member: boolean }) {
  const [query, setQuery] = useState("");
  const help = usePermissionHelp(guildId, query);
  const editable = useAccess(() => can(Permissions.MANAGE_ROLES, getGuild(guildId)));
  const grants = listedGrants(guildId, userId), rows: ReactNode[] = [];
  for (const { category, grant } of grants) {
    const level = grant.elevated ? t("k7Kqj7") : grant.moderator ? t("IfqUEM") : "";
    const description = help(grant.name, `${category} ${permissionLabel(grant.name)} ${level}`);
    if (description != null) rows.push(<GrantCard key={grant.name} guildId={guildId} category={category} grant={grant} editable={editable}>{description}</GrantCard>);
  }
  return <Scroller className="modContent modGrants">
    <Text tag="h3" variant="body-lg/medium" color="text-strong">{t("BBWnpr")}</Text>
    {!member ? <Text variant="body-sm/normal" color="text-muted">{t("UsD2YP")}</Text> : <>
      <SearchBar query={query} onChange={setQuery} placeholder={t("yD9+dN")} />
      {grants.length ? rows : <Text variant="body-sm/normal">{t("DEBGqA")}</Text>}
    </>}
  </Scroller>;
}
