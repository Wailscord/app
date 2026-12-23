import { Text } from "@/components/common/Text";
import { t } from "@/i18n";
import type { InviteRole } from "@/stores/actions/guilds";
import { intToHex, sortRoles } from "@/utils/colors";
import "@/views/profile/profile.css";
import "./inviteRoles.css";

export function InviteRoles({ roles }: { roles?: InviteRole[] | null }) {
  if (!roles?.length) return null;
  return <section className="up-profileSection inviteRoles">
    <Text variant="body-sm/semibold" color="text-strong">{t("stcSfI")}</Text>
    <ul className="up-rolesRoot" aria-label={t("PCs0oo", { numRoles: roles.length })}>
      {sortRoles(roles).map((role) => <li key={role.id} className="up-role">
        <span className="up-roleDot" style={{ backgroundColor: intToHex(role.color) ?? "var(--primary-300)" }} />
        <bdi className="up-roleName">{role.name}</bdi>
      </li>)}
    </ul>
  </section>;
}
