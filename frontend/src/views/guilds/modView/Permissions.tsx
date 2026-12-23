import { useState } from "react";
import { Scroller, SearchBar, Text } from "@/components/common";
import type { Role } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallRightIcon } from "@/icons";
import { memberGrants, type Grant } from "@/stores/actions/modView";
import { useSortedRoles } from "@/stores/guild";
import { intToHex, type PermissionName } from "@/utils";
import { ProfileRoles } from "@/views/profile/ProfileBody";
import type { ProfileData } from "@/views/profile/useProfileData";
import { usePermissionHelp } from "../permissionDescriptions";
import { permissionLabel } from "../permissionLabels";
import { groups } from "../settings/RolePermissions";

function Badge({ role }: { role: Role }) {
  return <span className="up-role"><span className="up-roleDot" style={{ backgroundColor: intToHex(role.colors?.primary_color ?? role.color) ?? "var(--primary-300)" }} />
    <span className="up-roleName">{role.name}</span></span>;
}

export function Roles({ data, guildId }: { data: ProfileData; guildId: string }) {
  const roles = useSortedRoles(guildId);
  const highest = roles.find((r) => r.id !== guildId && data.member?.roles.includes(r.id));
  return <section className="modGroup"><h3>{t("LPJmL/")}</h3><div className="modCard modRoles">
    {highest && <div className="modLine"><span>{t("93S+lG")}</span><Badge role={highest} /></div>}
    <ProfileRoles data={data} guildId={guildId} addLabel="ljnBlo" />
  </div></section>;
}

type Grants = Map<PermissionName, Grant>;
export function ModGrants({ guildId, userId, open }: { guildId: string; userId: string; open: (name?: PermissionName) => void }) {
  const grants = memberGrants(guildId, userId);
  const items = [];
  for (const [name, grant] of grants) if (grant.moderator) {
    items.push(<button type="button" className="modChip wc-focus-ring" key={name} onClick={() => open(name)}>{permissionLabel(name)}</button>);
  }
  return <section className="modGroup"><h3>{t("ZCq2nC")}</h3><div className="modCard">
    <div className="modChips">{items.length ? items : <Text variant="body-sm/normal" color="text-muted">{t("sXhykX")}</Text>}</div>
    <button type="button" className="modLine wc-focus-ring" onClick={() => open()}>
      <span>{t("0x6aTm", { count: grants.size })}</span><ChevronSmallRightIcon size="xs" />
    </button>
  </div></section>;
}

function GrantRow({ grant, children, expanded }: { grant: Grant; children: React.ReactNode; expanded: boolean }) {
  const { name, roles, owner, moderator, elevated } = grant;
  return <details className="modGrant" open={expanded}>
    <summary className="modLine wc-focus-ring"><span>{permissionLabel(name)}</span>
      {elevated && <small title={t("GZvXuP")}>{t("k7Kqj7")}</small>}
      {moderator && <small>{t("IfqUEM")}</small>}
      <small>{t("KmJI4A", { roleCount: roles.length })}</small><ChevronSmallDownIcon size="xs" />
    </summary>
    <div>
      <Text variant="body-sm/normal" color="text-subtle">{children}</Text>
      <Text variant="body-sm/semibold">{t("0g8Xd/")}</Text>
      <div className="up-rolesRoot">
        {owner && <span className="up-role">{t("pclUFJ")}</span>}
        {roles.map((role) => <Badge key={role.id} role={role} />)}
      </div>
    </div>
  </details>;
}

export function GrantedPermissions({ guildId, userId, initial }: { guildId: string; userId: string; initial?: PermissionName }) {
  const [query, setQuery] = useState(initial ? permissionLabel(initial) : "");
  const help = usePermissionHelp(guildId, query);
  const grants: Grants = memberGrants(guildId, userId);
  const sections = [];
  for (const [category, names] of groups) {
    const title = t(category);
    const rows = [];
    for (const name of names) {
      const grant = grants.get(name);
      if (!grant || (name === "USE_EXTERNAL_SOUNDS" && category === "cKobO5")) continue;
      const description = help(name, `${title} ${permissionLabel(name)}`);
      if (description != null) rows.push(<GrantRow key={name} grant={grant} expanded={initial === name}>{description}</GrantRow>);
    }
    if (rows.length) sections.push(<section className="modGroup" key={category}><h3>{title}</h3><div className="modCard">{rows}</div></section>);
  }
  return <>
    <SearchBar query={query} onChange={setQuery} placeholder={t("yD9+dN")} />
    <Scroller className="modScroll">{sections.length ? sections : <Text role="status">{t("DEBGqA")}</Text>}</Scroller>
  </>;
}
