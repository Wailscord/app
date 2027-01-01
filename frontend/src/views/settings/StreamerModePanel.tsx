import { Button } from "@/components/common";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { useSettingsNavigation } from "./navigation";
import "./streamerModePanel.css";

const art = "https://cdn.discordapp.com/assets/content/5324ca0a8264aa1122411939df44225b50d340cec24eb1bde824e850cb32e379.svg";

export function StreamerModePanel() {
  const { navigate } = useSettingsNavigation();
  return <div className="streamerModePanel">
    <img src={proxied(art)} width={288} height={162} alt="" draggable={false} />
    <Button onClick={() => navigate("appearance", "streamer-mode")}>{t("Br1ls3")}</Button>
  </div>;
}
