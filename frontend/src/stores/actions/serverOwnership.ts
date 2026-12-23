import { getGuild, isJoinedGuild } from "../guild";
import { getCurrentUserId } from "../user";
import { t } from "@/i18n";
import { api } from "./messages";

export const OWNER_INELIGIBLE = 50164;

function requireOwner(guildId: string) {
  const guild = getGuild(guildId);
  if (!guild || !isJoinedGuild(guildId) || guild.owner_id !== getCurrentUserId()) throw new Error(t("RW4lJz"));
}

export async function transferOwnership(guildId: string, userId: string, code?: string): Promise<void> {
  requireOwner(guildId);
  await api("PATCH", `/guilds/${guildId}`, { owner_id: userId, code: code ?? null });
}

export async function sendOwnershipCode(guildId: string): Promise<void> {
  requireOwner(guildId);
  await api("PUT", `/guilds/${guildId}/pincode`);
}
