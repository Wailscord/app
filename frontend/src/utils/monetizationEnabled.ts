import type { Guild } from "@/discord/types";


export function monetizationEnabled(guild: Guild): boolean {
    return !guild.features.includes("CREATOR_MONETIZABLE_DISABLED") &&
        (guild.features.includes("CREATOR_MONETIZABLE") || guild.features.includes("CREATOR_MONETIZABLE_PROVISIONAL"));
}
