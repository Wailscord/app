import { Text } from "@/components/common";
import { isAndroid } from "@/platform/phone";
import { BackgroundConnection, NotificationAccess } from "./BackgroundConnection";
import { useHostPreferences } from "./hostPreferences";
import { Category, Panel, ToggleSetting } from "./ui";

export const wailscordPage = { id: "wailscord-general", title: "General" };

export function WailscordPage() {
  const { saved, error, failed, change } = useHostPreferences();
  return <Panel><Category title={wailscordPage.title} id="wailscord-general">
    {error && failed !== "background" && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {isAndroid && <><BackgroundConnection /><NotificationAccess /></>}
    {saved && <>
      {!isAndroid && <ToggleSetting title="Detect games automatically" value={saved.detectGames} onChange={(detectGames) => void change("detectGames", detectGames)}
        subtitle="Wailscord compares your open apps with Discord's game list and adds the matches to Registered Games, so they can appear in your status. Other apps are never sent or saved." />}
      <ToggleSetting title="Open Discord login links" value={saved.loginLinks} onChange={(loginLinks) => void change("loginLinks", loginLinks)}
        subtitle="Links that start with discord:// open in Wailscord instead of Discord's app. This includes the one-time login links that Discord sends by email. Wailscord asks before it logs you in." />
    </>}
  </Category></Panel>;
}
