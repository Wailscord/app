import { InlineNotice } from "@/components/common/InlineNotice";
import { AppService } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import { useHostStatus } from "./hostPreferences";
import { ButtonSetting } from "./ui";

const title = "Android notification settings";
export const notificationAccessTerms = [title, "push", "notifications"];

function openSettings() {
  AppService.openNotificationSettings().catch((reason: unknown) => console.error("[settings] opening system settings failed", reason));
}

export function NotificationAccess() {
  const { status, refresh } = useHostStatus();
  if (!status) return null;
  async function allow() {
    if (await AppService.allowNotifications()) refresh();
    else openSettings();
  }
  if (!status.notifications) return <InlineNotice type="warning" action={{ text: "Allow", onClick: () => void allow() }}>
    {isAndroid ? "Android" : "Your system"} blocks notifications from Wailscord.
  </InlineNotice>;
  if (!isAndroid) return null;
  return <ButtonSetting title={title} label="Open" onClick={openSettings}
    subtitle="Choose the sound and importance of each kind of notification." />;
}
