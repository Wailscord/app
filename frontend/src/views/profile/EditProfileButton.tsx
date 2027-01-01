import { Button, ContextMenu, Popout } from "@/components/common";
import { t } from "@/i18n";
import { PencilIcon } from "@/icons";
import { useGuild } from "@/stores/guild";
import { openUserProfileModal } from "./UserProfileModal";

export function EditProfileButton({ userId, guildId, onClose }: { userId: string; guildId?: string | null; onClose: () => void }) {
  const guild = useGuild(guildId);
  const edit = (id?: string) => { onClose(); openUserProfileModal(userId, id); };
  if (!guild) return <Button autoFocus fullWidth size="small" icon={PencilIcon} onClick={() => edit()}>{t("s5vZlQ")}</Button>;
  return <Popout position="top" align="center" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("AXIHpV")} onClose={closePopout} items={[
    { type: "item", id: "edit-server-profile", label: t("PKQB/H"), subtext: t("VYHWKJ"), action: () => edit(guild.id) },
    { type: "item", id: "edit-main-profile", label: t("HmFaFB"), subtext: t("+EERMk"), action: () => edit() },
  ]} />}>
    <Button autoFocus fullWidth size="small" icon={PencilIcon}>{t("s5vZlQ")}</Button>
  </Popout>;
}
