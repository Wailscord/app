import type { ComponentType } from "react";
import { Text } from "@/components/common";
import type { Activity } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { AppleNeutralIcon, MobilePhoneIcon, PlaystationNeutralIcon, ScreenIcon, VrHeadsetIcon, XboxNeutralIcon, type IconProps } from "@/icons";

const joinedOn: Record<string, MessageKey> = {
  desktop: "aqN8U9", ios: "CyQ5ia", android: "fMs6uW", xbox: "o0hjdt", ps4: "R/1GpG", ps5: "R/1GpG",
};

function platformIcons(platforms: readonly string[]): ComponentType<IconProps>[] {
  const has = (...names: string[]) => names.some((name) => platforms.includes(name));
  const phone = has("android") ? MobilePhoneIcon : has("ios") ? AppleNeutralIcon : undefined;
  return [phone, has("ps4", "ps5") && PlaystationNeutralIcon, has("xbox") && XboxNeutralIcon, has("desktop") && ScreenIcon, has("meta_quest") && VrHeadsetIcon]
    .filter((icon) => !!icon);
}

export function InvitePlatforms({ activity, remote, launchable }: { activity: Activity; remote?: string; launchable: boolean }) {
  const platforms = Array.isArray(activity.supported_platforms) ? activity.supported_platforms : [];
  const icons = launchable && platforms.includes("desktop") ? [] : platformIcons(platforms);
  const label = remote ? joinedOn[remote] : "4dGUP0";
  if (!remote && !icons.length) return null;
  return <div className="gameInvitePlatforms">
    {icons.map((Icon, index) => <Icon key={index} size="xxs" />)}
    {label && <Text tag="span" variant="body-sm/medium" color="none">{t(label)}</Text>}
  </div>;
}
