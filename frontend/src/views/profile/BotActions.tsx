import { Button, ContextMenu, Text, openContextMenu } from "@/components/common";
import { gameIsRestricted } from "@/discord/games";
import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { AppsIcon, FileIcon, LinkExternalSmallIcon, LockIcon, PlusSmallIcon, ShopIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { useChannel, useCurrentUser, useSelectedChannelId, useUser } from "@/stores";
import { snowflake } from "@/utils/snowflake";
import { appInstallURL, canInstallApp, useAppInstallState } from "@/stores/actions/appInstall";
import { useAppLauncher } from "@/views/composer/appLauncher";
import { openAppInstall, openAppStore, useActivityPlay } from "@/views/discoverApps/actions";
import { usePublicApp } from "@/views/discoverApps/usePublicApp";
import { copyText } from "@/views/menus/shared";
import { BodySection } from "./BodySection";
import type { ProfileData } from "./useProfileData";

export function botApplication({ user, profile, bio }: Pick<ProfileData, "user" | "profile" | "bio">) {
  const app = profile?.application;
  if (!user?.bot || user.system || user.discriminator === "0000" || !app || !snowflake(app.id) ||
    profile.private || profile.user.id !== user.id || (app.bot && app.bot.id !== user.id)) return;
  return { ...app, name: app.name ?? user.username, description: app.description ?? bio };
}

const site = (url?: string | null) => url && /^https?:\/\//.test(url) ? url : undefined;

export function BotLinks({ data }: { data: ProfileData }) {
  const app = botApplication(data);
  const links = [{ key: "s7STcY", icon: FileIcon, url: site(app?.terms_of_service_url) }, { key: "kH3JR5", icon: LockIcon, url: site(app?.privacy_policy_url) }] as const;
  if (!links.some(({ url }) => url)) return null;
  return <BodySection title={t("l6DP2n")} surface="modal"><div className="up-botLinks">
    {links.map(({ key, icon: Icon, url }) => url && <a key={key} {...contentLink(url)}><Icon size="custom" width={20} height={20} color="currentColor" /><Text tag="span" variant="body-sm/medium">{t(key)}</Text></a>)}
  </div></BodySection>;
}

export function BotActions({ data, guildId, modal, onClose }: { data: ProfileData; guildId?: string | null; modal?: boolean; onClose?: () => void }) {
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
    {play && <Button fullWidth={!modal} size="small" icon={AppsIcon} disabled={play.disabled} onClick={play.start}>{play.label}</Button>}
    {install === "available" && <Button fullWidth={!modal} size="small" onClick={activate} disabled={botDM && !launch}
      variant={play || app.storefront_available ? "secondary" : "brand"} icon={botDM ? undefined : external ? LinkExternalSmallIcon : PlusSmallIcon}
      onContextMenu={(event) => openContextMenu(event, (close) => <ContextMenu onClose={close} aria-label={t("dbkxVm")} items={[
        { type: "item", id: "copy", label: t("XWDihq"), action: () => { if (canInstallApp(app)) copyText(appInstallURL(app), t("L/PwZf")); } },
      ]} />)}>{t(botDM ? "Cia+A8" : "NgXl3C")}</Button>}
    {app.storefront_available && <Button fullWidth={!modal} size="small" variant={play ? "secondary" : "brand"} icon={ShopIcon}
      onClick={() => openAppStore(app, { guildId: guildId ?? undefined })}>{t("V7j5aZ")}</Button>}
  </>;
}
