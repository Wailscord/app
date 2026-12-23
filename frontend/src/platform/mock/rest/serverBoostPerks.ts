import { boostImages, canChangeBoostImage, validBoostImage } from "@/stores/actions/serverBoostPerksPolicy";
import { hasPermission, Permissions } from "@/utils/permissions";
import type { GuildFixture } from "../fixtures/guilds";
import { saveImage } from "../media";
import { canViewGuild, guildPermissions } from "../permissions";
import { fail } from "./core";

export function applyMockBoostPerks(guild: GuildFixture, fields: Record<string, unknown>) {
  const { id, properties } = guild;
  if (!canViewGuild(guild) || !hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD)) return fail(403, 50013, "Missing Permissions");
  if ("premium_progress_bar_enabled" in fields && typeof fields.premium_progress_bar_enabled !== "boolean") return fail(400, 50035, "Invalid progress bar");
  for (const key of boostImages) {
    if (!(key in fields)) continue;
    if (!canChangeBoostImage(properties, key, fields[key])) return fail(403, 50013, "Missing Permissions");
    if (!validBoostImage(fields[key])) return fail(400, 50035, "Invalid background");
  }
  for (const key of boostImages) {
    const value = fields[key];
    if (value === null || typeof value === "string") {
      fields[key] = saveImage(`/${key === "banner" ? "banners" : "splashes"}/${id}/`, properties[key], value);
    }
  }
}
