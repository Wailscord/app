import type { OwnedGameServer } from "@/stores/ownedGameServers";
import { HUB_FIXTURE } from "./guildSpace";

export const HOSTING = {
  applicationId: "1340102344645283891", gameId: HUB_FIXTURE.gameOne, region: "eu-central",
  small: "1400000000000082150", big: "1400000000000082152",
};

const plans = [
  { id: HOSTING.small, name: "Scout", usd: 999, nitroUsd: 799, eur: 899, nitroEur: 719, players: 8, memory: 4, cores: 2 },
  { id: HOSTING.big, name: "Pioneer", usd: 1999, nitroUsd: 1599, eur: 1799, nitroEur: 1439, players: 24, memory: 12, cores: 6 },
];

export function mockGameServer(id: string, subscriptionId: string, skuId: string, name: string, regionId: string): OwnedGameServer {
  const plan = plans.find((row) => row.id === skuId);
  if (!plan) throw new RangeError("Unknown offline hosting plan");
  return { id, name, subscription_id: subscriptionId, game_id: HOSTING.gameId, sku_id: skuId, plan_name: plan.name,
    region_id: regionId, region_name: "Frankfurt", players_count: 3, max_players_count: plan.players, provider_type: "shockbyte",
    ip: "192.0.2.14", port: "25565", status: "online" };
}

export function personalServers(mode: string | null) {
  const statuses = mode === "statuses" ? ["sleeping", "offline", "startup_failed", "suspended", "provider_errored"] :
    mode === "sleeping" ? ["sleeping"] : mode && ["owned", "upgrade", "full", "payments", "cancelled", "scheduled"].includes(mode) ? ["online"] : [];
  const sku = mode === "upgrade" || mode === "scheduled" ? HOSTING.big : HOSTING.small;
  return statuses.map((status, i) => ({ ...mockGameServer(`140000000000008221${i}`, `140000000000008222${i}`,
    sku, i === 0 ? "Midnight Isles" : `Lantern Forest ${i}`, HOSTING.region), status }));
}

const price = (usd: number, eur: number) => ({
  country_prices: { country_code: "US", prices: [{ amount: usd, currency: "usd" }, { amount: eur, currency: "eur" }] },
});
export const hostedProduct = {
  name: "Pixel Foundry", id: "1400000000000082200", tenant_metadata: { guild_monetization: { game_server: { game_application_id: HOSTING.gameId } } },
  skus: plans.map((plan) => ({
    id: plan.id, application_id: HOSTING.applicationId, type: 5, name: plan.name,
    prices: { 0: price(plan.usd, plan.eur), 4: price(plan.nitroUsd, plan.nitroEur) },
    tenant_metadata: { plan_features: [
      { title: String(plan.players), description: "Players" }, { title: `${plan.memory} GB`, description: "Memory" },
      { title: String(plan.cores), description: "vCPUs" },
    ] },
  })),
};
