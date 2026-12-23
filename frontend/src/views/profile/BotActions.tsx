import { Button, ContextMenu, openContextMenu } from "@/components/common";
import { gameIsRestricted } from "@/discord/games";
import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { AppsIcon, LinkExternalSmallIcon, PlusSmallIcon, ShopIcon } from "@/icons";
import { useChannel, useCurrentUser, useSelectedChannelId, useUser } from "@/stores";
import { snowflake } from "@/utils/snowflake";
import { appInstallURL, canInstallApp, useAppInstallState } from "@/stores/actions/appInstall";
import { useAppLauncher } from "@/views/composer/appLauncher";
import { openAppInstall, openAppStore, useActivityPlay } from "@/views/discoverApps/actions";
import { usePublicApp } from "@/views/discoverApps/usePublicApp";
import { copyText } from "@/views/menus/shared";
import type { ProfileData } from "./useProfileData";

export function botApplication({ user, profile, bio }: Pick<ProfileData, "user" | "profile" | "bio">) {
  const app = profile?.application;
  if (!user?.bot || user.system || user.discriminator === "0000" || !app || !snowflake(app.id) ||
    profile.private || profile.user.id !== user.id || (app.bot && app.bot.id !== user.id)) return;
  return { ...app, name: app.name ?? user.username, description: app.description ?? bio };
}

export function BotActions({ data, guildId, onClose }: { data: ProfileData; guildId?: string | null; onClose?: () => void }) {
  const channel = useChannel(useSelectedChannelId());
  const me = useCurrentUser();
  const recipients = channel?.type === ChannelType.DM ? channel.recipient_ids : undefined;
  const recipient = useUser(recipients?.length === 1 ? recipients[0] : null);
  const launch = useAppLauncher(channel?.id);
  const user = data.user;
  const app = botApplication(data);
  const install = useAppInstallState(app);
  const visible = me && app && !gameIsRestricted(app, me.nsfw_allowed);
  const record = usePublicApp(visible && (app.embedded_surfaces?.includes(0) !== false || app.embedded_surfaces.includes(1)) ? app : undefined);
  const play = useActivityPlay(record?.bot && record.bot.id !== user?.id ? undefined : record, onClose);
  if (!visible || record && gameIsRestricted(record, me.nsfw_allowed)) return null;
  const botDM = recipient?.bot === true;
  const external = app.custom_install_url && !/^https:\/\/(?:[a-z]+\.)?discord\.com\//.test(app.custom_install_url);
  const activate = () => {
    if (!botDM) openAppInstall(app);
    else if (launch) { launch(app); onClose?.(); }
  };
  return <>
    {play && <Button fullWidth icon={AppsIcon} disabled={play.disabled} onClick={play.start}>{play.label}</Button>}
    {install === "available" && <Button fullWidth onClick={activate} disabled={botDM && !launch}
      variant={play || app.storefront_available ? "secondary" : "brand"} icon={botDM ? undefined : external ? LinkExternalSmallIcon : PlusSmallIcon}
      onContextMenu={(event) => openContextMenu(event, (close) => <ContextMenu onClose={close} aria-label={t("dbkxVm")} items={[
        { type: "item", id: "copy", label: t("XWDihq"), action: () => { if (canInstallApp(app)) copyText(appInstallURL(app), t("L/PwZf")); } },
      ]} />)}>{t(botDM ? "Cia+A8" : "NgXl3C")}</Button>}
    {app.storefront_available && <Button fullWidth variant={play ? "secondary" : "brand"} icon={ShopIcon}
      onClick={() => openAppStore(app, { guildId: guildId ?? undefined })}>{t("V7j5aZ")}</Button>}
  </>;
}
