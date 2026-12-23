import {
  publicProfile, validProfileColor, validProfileGames, validProfileMedia, validProfileName, validProfileTraits,
} from "@/stores/actions/serverProfileData";

export function applyMockProfile(body: Record<string, unknown>, current: Record<string, unknown>): Record<string, unknown> | undefined {
  const discoverable = Array.isArray(current.features) && current.features.includes("DISCOVERABLE");
  const next = { ...current };
  const fields = Object.keys(body);
  if (!fields.length) return;
  for (const key of fields) {
    const value = body[key];
    switch (key) {
      case "name":
        if (!validProfileName(value)) return;
        next.name = value.trim();
        break;
      case "description":
        if (typeof value !== "string" || value.length > 300) return;
        next.description = value;
        break;
      case "icon": case "custom_banner": {
        const field = `${key}_hash`;
        if (!validProfileMedia(value, current[field])) return;
        if (key === "custom_banner" && !discoverable && value != null && value !== current[field]) return;
        next[field] = value;
        break;
      }
      case "brand_color_primary":
        if (!validProfileColor(value)) return;
        next.brand_color_primary = value;
        break;
      case "visibility":
        if (typeof value !== "number" || !publicProfile(value) && (discoverable || value !== 2 && !(value === 0 && current.visibility === 0))) return;
        next.visibility = value;
        break;
      case "traits":
        if (!validProfileTraits(value)) return;
        next.traits = value.map(({ label, position, emoji_id, emoji_name, emoji_animated }) => ({
          label, position, emoji_id: emoji_id ?? null, emoji_name: emoji_name ?? null, emoji_animated: emoji_animated ?? false,
        }));
        break;
      case "game_application_ids":
        if (!validProfileGames(value)) return;
        next.game_application_ids = value;
        break;
      default: return;
    }
  }
  return next;
}
