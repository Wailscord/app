import type { Guild, Role } from "@/discord/types";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import type { ListingGroup } from "@/views/roleSubscriptions/data";
import type { CreatorSettings } from "./serverCreator";
import { activeTier } from "./serverCreatorTiersPolicy";
import { validProfileMedia } from "./serverProfileData";

export const promoColors: readonly number[] = [
  0xdb2389, 0xba2be9, 0x8656f2, 0x6458f2, 0x5168f2, 0x2877ce, 0x207b8d, 0x218472, 0x48841e, 0xc75a38, 0xc74138,
  0xbd3968, 0xc5579d, 0x56599f, 0x3e72af, 0x598b47, 0x647f1e, 0x87701f, 0x817650, 0x984848, 0x506672, 0x343434,
];
export const promoFeature = "CREATOR_STORE_PAGE";
export const descriptionLimit = 1500;

const trailer = /^(https?:\/\/)?(?:m\.|www\.)?(youtu\.be|youtube\.com)\/(embed\/|v\/|watch\?v=|watch\?.+&v=)?([\w-]{11})(?:\S+)?$/;
export function validTrailer(value: unknown): value is string | null {
  return value === null || typeof value === "string" && trailer.test(value);
}

export function promoPageURL(slug: unknown) {
  if (typeof slug === "string" && /^[a-zA-Z0-9_-]+$/.test(slug)) return `https://discord.com/servers/${slug}`;
}

export function canEnablePromo(groups: ListingGroup[]) {
  return groups.some((group) => group.subscription_listings.some((tier) => tier.published && activeTier(tier)));
}

export function fullServerGate(everyone: Role | undefined) {
  return !!everyone && !hasPermission(parsePermissions(everyone.permissions), Permissions.VIEW_CHANNEL);
}

export interface CreatorValues {
  description: string;
  full_server_gate: boolean;
  store_page_guild_products_default_sort?: number;
  server_shop_tab_order?: number;
  store_page_enabled: boolean;
  store_page_primary_color: number;
  store_page_trailer_url: string | null;
  store_page_show_subscriber_count: boolean;
}

export function creatorValues(settings: CreatorSettings, guild: Guild, everyone: Role | undefined): CreatorValues {
  return {
    description: settings.description ?? "",
    full_server_gate: fullServerGate(everyone),
    store_page_guild_products_default_sort: settings.store_page_guild_products_default_sort,
    server_shop_tab_order: settings.server_shop_tab_order,
    store_page_enabled: guild.features.includes(promoFeature),
    store_page_primary_color: settings.store_page_primary_color ?? promoColors[4],
    store_page_trailer_url: settings.store_page_trailer_url ?? null,
    store_page_show_subscriber_count: settings.store_page_show_subscriber_count ?? false,
  };
}

export type CreatorChanges = Partial<CreatorValues> & { cover_image?: string };

export function editCreatorValues(base: CreatorValues, changes: CreatorChanges, edit: CreatorChanges): CreatorChanges {
  const next = { ...changes, ...edit };
  for (const key of Object.keys(base) as (keyof CreatorValues)[]) {
    if (next[key] === base[key]) delete next[key];
  }
  return next;
}

export function validCreatorPatch(fields: Record<string, unknown>, settings: CreatorSettings, groups: ListingGroup[]): fields is CreatorChanges {
  let basic = false, promo = false;
  for (const [key, value] of Object.entries(fields)) {
    switch (key) {
      case "description":
        if (typeof value !== "string" || !value || value.length > descriptionLimit) return false;
        basic = true;
        break;
      case "cover_image":
        if (typeof value !== "string" || !validProfileMedia(value, undefined)) return false;
        basic = true;
        break;
      case "full_server_gate":
        if (typeof value !== "boolean") return false;
        basic = true;
        break;
      case "store_page_guild_products_default_sort":
        if (typeof value !== "number" || ![1, 2, 3, 4].includes(value)) return false;
        basic = true;
        break;
      case "server_shop_tab_order":
        if (value !== 1 && value !== 2) return false;
        basic = true;
        break;
      case "store_page_enabled":
        if (typeof value !== "boolean" || value && !canEnablePromo(groups)) return false;
        promo = true;
        break;
      case "store_page_primary_color":
        if (typeof value !== "number" || !promoColors.includes(value)) return false;
        promo = true;
        break;
      case "store_page_trailer_url":
        if (!validTrailer(value)) return false;
        promo = true;
        break;
      case "store_page_show_subscriber_count":
        if (typeof value !== "boolean") return false;
        promo = true;
        break;
      default: return false;
    }
  }
  if (promo) return !basic && validTrailer(fields.store_page_trailer_url === undefined ? settings.store_page_trailer_url ?? null : fields.store_page_trailer_url);
  return basic && !!(fields.description ?? settings.description) && !!(fields.cover_image ?? settings.cover_image_asset?.application_id);
}
