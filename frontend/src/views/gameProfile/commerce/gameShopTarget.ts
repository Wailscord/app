import { gameShopSkuIds } from "@/markdown/gameShopLinks";
import { snowflake } from "@/utils/snowflake";

export type GameShopTarget = ({ applicationId: string; guildId?: never } | { applicationId?: never; guildId: string }) & { pageIndex: number; skuId?: string };

export function gameShopTarget(search: string): GameShopTarget | undefined {
  const query = new URLSearchParams(search);
  if (query.get("tab") !== "game-shops" || query.getAll("tab").length !== 1) return;
  const applications = query.getAll("applicationId"), guilds = query.getAll("guildId");
  if (applications.length + guilds.length !== 1 || !snowflake(applications[0] ?? guilds[0])) return;
  const page = query.get("pageIndex");
  const items = gameShopSkuIds(query);
  return {
    ...(applications.length ? { applicationId: applications[0] } : { guildId: guilds[0] }),
    pageIndex: page && /^\d{1,9}$/.test(page) ? Number(page) : 0,
    skuId: items.length === 1 ? items[0] : undefined,
  };
}
