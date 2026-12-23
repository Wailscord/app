import type { Guild } from "@/discord/types";
import { DiscoveryContent, isDiscoveryContentDismissed } from "@/stores/discovery";
import { can } from "@/stores/permission";
import { getRolePreview } from "@/stores/rolePreview";
import { Permissions } from "@/utils/permissions";

const selling = ["CREATOR_MONETIZABLE", "CREATOR_MONETIZABLE_PROVISIONAL", "ROLE_SUBSCRIPTIONS_ENABLED"];

export function shopPreviewAvailable(guild: Guild): boolean {
  const { features } = guild;
  return !features.includes("PRODUCTS_AVAILABLE_FOR_PURCHASE") && selling.some((feature) => features.includes(feature)) &&
    (features.includes("COMMUNITY") || features.includes("GUILD_PRODUCTS")) && can(Permissions.ADMINISTRATOR, guild) && !getRolePreview(guild.id) &&
    !isDiscoveryContentDismissed(DiscoveryContent.SERVER_SHOP_PHANTOM_PREVIEW);
}
