import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { emit } from "@/stores/dispatcher";
import { guildSpaceEntry, loadGuildSpace, loadGuildSpacePowerups } from "@/stores/guildSpace";
import { can } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { billingAccess } from "@/views/billing/data";
import { availableForPowerup, boostActivation, boostBlocker } from "./model";

export function boostAdmin(guildId: string, account: string): Guild {
  const guild = billingAccess(guildId, account);
  if (!can(Permissions.ADMINISTRATOR, guild)) throw new Error(t("RW4lJz"));
  return guild;
}
export async function refreshBoostContext(guildId: string, account: string): Promise<void> {
  billingAccess(guildId, account);
  const [guild] = await Promise.all([api<Guild>("GET", `/guilds/${guildId}`), loadGuildSpacePowerups(guildId)]);
  billingAccess(guildId, account);
  emit("GUILD_UPDATE", guild);
}
export class BoostsRequired extends Error {
  constructor(readonly count: number) { super(t("uwV2dH")); }
}
const toggling = new Set<string>();
export async function togglePowerup(guildId: string, account: string, skuId: string, enabled: boolean): Promise<boolean> {
  boostAdmin(guildId, account);
  if (toggling.has(guildId)) throw new Error(t("pfChQr"));
  toggling.add(guildId);
  try {
    await refreshBoostContext(guildId, account);
    const guild = boostAdmin(guildId, account);
    const entry = guildSpaceEntry(guildId);
    const powerup = entry.powerups.get(skuId);
    if (entry.powerupStatus !== "success" || !powerup) throw new Error(entry.powerupError ?? t("teWe5G"));
    const activation = boostActivation(guild, skuId, entry.powerupEntitlements);
    if (enabled === (activation !== "inactive")) return true;
    const blocker = boostBlocker(guild, powerup, entry.powerupEntitlements);
    if (blocker) {
      if (blocker.kind === "included") throw new Error(t("9oYuvb"));
      throw new Error(t(blocker.kind === "dependency" ? "1B8AZr" : "vCEBiS", { perk: entry.powerups.get(blocker.skuId ?? "")?.title ?? blocker.skuId ?? "" }));
    }
    if (enabled) {
      const available = availableForPowerup(guild, powerup, entry.powerupEntitlements, entry.powerups);
      if (available < powerup.cost) throw new BoostsRequired(powerup.cost - available);
    }
    boostAdmin(guildId, account);
    await api(enabled ? "POST" : "DELETE", `/guilds/${guildId}/skus/${skuId}`);
    boostAdmin(guildId, account);
    await refreshBoostContext(guildId, account);
    const freshGuild = boostAdmin(guildId, account);
    const complete = enabled === (boostActivation(freshGuild, skuId, guildSpaceEntry(guildId).powerupEntitlements) !== "inactive");
    if (complete) await loadGuildSpace(guildId, true);
    return complete;
  } finally { toggling.delete(guildId); }
}
