import { snowflake } from "@/utils/snowflake";

export interface ShopItemLink { skuId: string; tab?: string }
const shareTabs = new Set(["orbs", "avatar-decorations", "profile-effects", "nameplates", "profile-frames", "bundles", "collabs",
  "offer-eligible", "promotion", "game-servers"]);

export function shopFeaturePath(search?: string) {
  const tabs = new URLSearchParams(search).getAll("tab");
  const tab = tabs[0];
  return tabs.length === 1 && (shareTabs.has(tab) || tab === "home" || tab === "catalog" || tab === "collection-index" || tab === "game-shops")
    ? `/shop?tab=${tab}` : "/shop";
}

export function shopItemLink(path: string): ShopItemLink | undefined {
  const match = /^\/shop(?:\?([^#]*))?#itemSkuId=(\d{1,20})$/.exec(path);
  if (!match || !snowflake(match[2])) return;
  const params = new URLSearchParams(match[1]);
  const tabs = params.getAll("tab");
  if (tabs.includes("game-shops") && (params.has("applicationId") || params.has("guildId"))) return;
  return { skuId: match[2], tab: tabs.length === 1 && shareTabs.has(tabs[0]) ? tabs[0] : undefined };
}

export function shopItemURL({ skuId, tab }: ShopItemLink) {
  return `https://discord.com/shop${tab && shareTabs.has(tab) ? `?tab=${tab}` : ""}#itemSkuId=${skuId}`;
}
