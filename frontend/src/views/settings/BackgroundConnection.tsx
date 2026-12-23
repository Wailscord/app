import { Text } from "@/components/common";
import { AppService, type HostSettingsPage } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import { useHostPreferences, useHostStatus } from "./hostPreferences";
import { ButtonSetting, InlineNotice, ToggleSetting } from "./ui";

export const backgroundTitle = "Stay connected in the background";
const batteryTitle = "Battery optimization";
export const backgroundTerms = [backgroundTitle, batteryTitle, "background", "push", "battery"];

export function openHostSettings(page: HostSettingsPage) {
  AppService.openHostSettings(page).catch((reason: unknown) => console.error("[settings] opening system settings failed", reason));
}

export function NotificationAccess() {
  const { status, refresh } = useHostStatus();
  if (!status || status.notifications) return null;
  async function allow() {
    if (await AppService.allowNotifications()) refresh();
    else openHostSettings("notifications");
  }
  return <InlineNotice type="warning" action={{ text: "Allow", onClick: () => void allow() }}>
    {isAndroid ? "Android" : "Your system"} blocks notifications from Wailscord.
  </InlineNotice>;
}

export function BackgroundConnection() {
  const { saved, error, failed, change } = useHostPreferences();
  const { status, refresh } = useHostStatus();
  if (!saved) return null;
  return <>
    <ToggleSetting title={backgroundTitle} value={saved.background} onChange={(background) => void change("background", background).then(refresh)}
      subtitle="Get notifications while you use other apps. Android shows a permanent notification for this, and the connection uses more battery." />
    {failed === "background" && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {saved.background && status?.restricted && <InlineNotice type="warning" action={{ text: "Open settings", onClick: () => openHostSettings("app") }}>
      Android restricts Wailscord in the background, so the connection can end at any time. Allow background use in the app's battery settings.
    </InlineNotice>}
    {saved.background && status && !status.batteryExempt && <ButtonSetting title={batteryTitle} label="Allow" onClick={() => openHostSettings("battery")}
      subtitle="Android can cut the connection while the phone rests. Let Wailscord run without this limit to get every notification on time." />}
  </>;
}
