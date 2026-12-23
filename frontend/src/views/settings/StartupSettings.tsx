import { Text } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { drawsWindowButtons, isAndroid } from "@/platform/phone";
import { useHostPreferences, useHostStatus } from "./hostPreferences";
import { settingTitle } from "./renamed";
import { Category, ToggleSetting } from "./ui";

const own = (text: string) => text.replaceAll("Discord", "Wailscord");
const title = (key: MessageKey) => own(settingTitle(key));

export const startupCategory = () => ({
  id: "startup", label: t("a2O7oY"), terms: ["startup", "login", "tray"],
  controls: [title("3BeZti"), title("GfBL83"), ...(drawsWindowButtons ? [title("dJ5MUh")] : [])],
});

export function StartupSettings() {
  const { saved, error, change } = useHostPreferences();
  const { status } = useHostStatus();
  if (isAndroid) return null;
  const tray = status?.tray !== false;
  return <Category title={t("a2O7oY")} id="startup">
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {saved && <>
      <ToggleSetting title={title("3BeZti")} value={saved.openAtLogin} onChange={(openAtLogin) => void change("openAtLogin", openAtLogin)} />
      <ToggleSetting title={title("GfBL83")} subtitle={own(t("XGyhhc"))} value={saved.startMinimized} disabled={!saved.openAtLogin}
        onChange={(startMinimized) => void change("startMinimized", startMinimized)} />
      {drawsWindowButtons && <ToggleSetting title={title("dJ5MUh")} value={tray && saved.minimizeToTray} disabled={!tray} onChange={(minimizeToTray) => void change("minimizeToTray", minimizeToTray)}
        subtitle={tray ? own(t("nQavHr")) : "Your desktop has no system tray, so closing the window quits Wailscord."} />}
    </>}
  </Category>;
}
