import type { CurrentUser } from "@/discord/types";
import { orbPerkSources } from "@/stores/programRewards";
import type { SettingsConnection } from "@/stores/actions/connections";

export type ReconnectUpsell = "perks" | "xbox" | "playstation";

const monthlyOrbs = 23, gamePassSource = 2;

export function thirdPartyNitro(user: CurrentUser | undefined) {
  return user != null && user.premium_type !== 2 && orbPerkSources(user, monthlyOrbs).includes(gamePassSource);
}

export function reconnectUpsell({ type, id, twoWayLink }: Pick<SettingsConnection, "type" | "id" | "twoWayLink">, user: CurrentUser | undefined): ReconnectUpsell | undefined {
  if (type === "xbox" && user?.premium_type !== 2 && !thirdPartyNitro(user) && !/^\d+$/.test(id)) return "perks";
  if (twoWayLink) return;
  return type === "xbox" || type === "playstation" ? type : undefined;
}
