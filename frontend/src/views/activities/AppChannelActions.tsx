import { openContextMenu, ContextMenu, type MenuEntry } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { CircleInformationIcon, DoorExitIcon, MaximizeIcon, MoreHorizontalIcon, RefreshIcon, SpeedometerIcon, WindowLaunchIcon, WindowReturnIcon, WrenchIcon } from "@/icons";
import { supportsCallWindows } from "@/platform/native";
import { closeMainActivity, reloadActivityFrame, setActivityPopOut, useMainActivityStore } from "@/stores/actions/mainActivity";
import { getApplication, getPublicActivity, useApplications } from "@/stores/applications";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { openLaunchTrace } from "./LaunchTrace";
import { HeaderIcon } from "@/views/channelHeader/HeaderIcon";
import { openUserProfileModal } from "@/views/profile";

export function AppChannelActions({ channel, expandChat }: { channel: Channel; expandChat?: () => void }) {
  const id = channel.application_id ?? "";
  const launch = useMainActivityStore((s) => s.launch?.destination?.channelId === channel.id ? s.launch : null);
  const ready = useMainActivityStore((s) => s.ready);
  const popOut = useMainActivityStore((s) => s.popOut);
  const app = useApplications(() => getPublicActivity(id));
  const developer = useUserSetting(isDeveloperMode);
  const bot = useApplications(() => getApplication(id)?.bot);
  if (!launch && !bot && !expandChat) return null;
  const items: MenuEntry[] = [];
  if (expandChat) items.push({ type: "item", id: "app-channel-open-in-full-view", label: t("IxVmZi"), icon: MaximizeIcon, action: expandChat });
  const window = launch && ready && supportsCallWindows() ? { icon: popOut ? WindowReturnIcon : WindowLaunchIcon,
    label: t(popOut ? "NKV/MO" : "3Zypbv"), action: () => setActivityPopOut(launch, !popOut) } : undefined;
  if (window) items.push({ type: "item", id: popOut ? "pop-in-app" : "pop-out-app", ...window });
  if (launch && app) items.push({ type: "item", id: "reload-app", label: t("kHie4V"), icon: RefreshIcon, action: () => reloadActivityFrame(launch, app) });
  if (launch) items.push({ type: "item", id: "close-app", label: t("VkMnR2"), icon: DoorExitIcon, action: () => closeMainActivity(launch) });
  if (bot) items.push({ type: "item", id: "app-info", label: t("Sh2z9g"), icon: CircleInformationIcon, action: () => openUserProfileModal(bot.id, channel.guild_id) });
  if (launch && developer) items.push({ type: "item", id: "debug", label: t("KBoWg9"), icon: WrenchIcon,
    children: [{ type: "item", id: "view-app-launch-trace", label: t("9DOyj6"), icon: SpeedometerIcon, action: () => openLaunchTrace(launch) }] });
  return <>
    {window && <HeaderIcon icon={window.icon} label={window.label} onClick={window.action} />}
    <HeaderIcon icon={MoreHorizontalIcon} label={t("UKOtz+")} onClick={(event) => openContextMenu(event, (close) =>
      <ContextMenu items={items} aria-label={t("Xm41aV")} onClose={close} />)} />
  </>;
}
