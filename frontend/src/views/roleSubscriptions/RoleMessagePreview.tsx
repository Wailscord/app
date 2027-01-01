import { Avatar, Text } from "@/components/common";
import { t } from "@/i18n";
import { useCurrentUser, useMember } from "@/stores";
import { displayAvatarURL } from "@/utils";
import { displayName } from "@/utils/names";
import { rgbHex } from "@/utils/profileColors";
import "./roleMessagePreview.css";

export function RoleMessagePreview({ guildId, color, icon, className }: { guildId: string; color: number; icon?: string; className?: string }) {
  const me = useCurrentUser(), member = useMember(guildId, me?.id);
  if (!me) return null;
  return <div className={className} data-role-preview>
    <Avatar size={40} src={displayAvatarURL(me, member, guildId)} aria-hidden />
    <div><div><Text tag="span" variant="body-md/medium" color={color ? "none" : "text-strong"} style={color ? { color: rgbHex(color) } : undefined}>{displayName(me, member)}</Text>
      {icon && <img src={icon} width={20} height={20} alt="" />}</div><Text variant="body-md/normal">{t("6OSasb")}</Text></div>
  </div>;
}
