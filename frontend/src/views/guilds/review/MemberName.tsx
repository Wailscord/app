import type { CSSProperties } from "react";
import { cx, Text } from "@/components/common";
import type { Member, Role, User } from "@/discord/types";
import { showsRoleIcon } from "@/discord/roleIcons";
import { useGuild, useSortedRoles } from "@/stores";
import { displayName, roleGradientCSS } from "@/utils";
import { memberColorRole, roleColor } from "@/utils/colors";
import { roleIconSource } from "@/utils/roleIcon";
import { StyledName } from "@/views/profile/StyledName";
import { useLocalPrefs } from "@/views/settings/prefs";
import "./memberName.css";

export function RoleDot({ role, guildId }: { role: Role; guildId: string }) {
  const color = roleColor(role, useGuild(guildId));
  return <span className="menuRoleDot" style={{ background: color?.colors ? roleGradientCSS(color.colors) : color?.color ?? "var(--primary-300)" }} />;
}

export function RolePill({ role, guildId, className }: { role: Role; guildId: string; className?: string }) {
  const guild = useGuild(guildId);
  const style: CSSProperties & { "--role-color": string } = { "--role-color": roleColor(role, guild)?.color ?? "var(--primary-300)" };
  return <span className={cx("rolePill", className)} style={style}>
    <RoleDot role={role} guildId={guildId} />
    {showsRoleIcon(guild, role) && <img src={roleIconSource(role, 16)} width={16} height={16} alt="" />}
    <Text tag="span" variant="body-xs/medium" lineClamp={1}>{role.name}</Text>
  </span>;
}

export function MemberName({ user, member, guildId }: { user: User; member?: Member; guildId: string }) {
  const roles = useSortedRoles(guildId), guild = useGuild(guildId);
  const roleStyle = useLocalPrefs((state) => state.roleStyle);
  const role = memberColorRole(Object.fromEntries(roles.map((role) => [role.id, role])), member?.roles ?? []);
  const color = role && roleColor(role, guild);
  const style = !color || roleStyle !== "username" ? undefined
    : color.colors ? { backgroundImage: roleGradientCSS(color.colors), backgroundClip: "text", color: "transparent" } : { color: color.color };
  return <span className="memberNameText">
    {roleStyle === "dot" && role && <RoleDot role={role} guildId={guildId} />}
    <span style={style}><StyledName name={displayName(user, member)} styles={member?.display_name_styles ?? user.display_name_styles} effects={false} /></span>
  </span>;
}
