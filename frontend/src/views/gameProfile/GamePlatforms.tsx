import { t } from "@/i18n";
import { GameControllerIcon, MobilePhoneIcon, RobloxNeutralIcon, ScreenIcon } from "@/icons";

const platforms = [
  ["desktop", ScreenIcon, "KT6uCJ"], ["mobile", MobilePhoneIcon, "0DvssQ"],
  ["console", GameControllerIcon, "RT9Ccb"], ["roblox", RobloxNeutralIcon, "MPURhG"],
] as const;

export function GamePlatforms({ available, preferRoblox }: { available?: string[]; preferRoblox?: boolean }) {
  if (!available?.length) return null;
  const roblox = preferRoblox && available.includes("roblox");
  return platforms.map(([platform, Icon, key]) => (roblox ? platform === "roblox" : available.includes(platform)) &&
    <span key={platform} role="img" aria-label={t(key)}><Icon size="xs" color="currentColor" /></span>);
}
