import type { Guild } from "@/discord/types";
import type { ListingGroup, RoleTrial } from "@/views/roleSubscriptions/data";
import { snowflake } from "@/utils/snowflake";
import type { ServerShopSettings } from "@/views/serverShop/data";
import type { CreatorProduct } from "./serverCreatorProducts";
import type { PrivatePanelSession } from "./privatePanelSession";

export type CreatorSection = "subscriptions" | "products" | "promo";
export interface CreatorApplication {
  id: string;
  guild_id: string;
  type: number;
  team?: { id: string; name: string; payout_account_status?: number | null; owner_user_id?: string } | null;
}
export interface CreatorSettings extends ServerShopSettings {
  guild_id?: string;
  store_page_slug?: string | null;
  store_page_primary_color?: number | null;
  store_page_trailer_url?: string | null;
  store_page_show_subscriber_count?: boolean;
}
export interface CreatorData {
  application?: CreatorApplication;
  settings: CreatorSettings;
  groups: ListingGroup[];
  trials: RoleTrial[];
  products: CreatorProduct[];
}
export interface CreatorPanelProps extends CreatorData {
  guild: Guild;
  section: CreatorSection;
  session: PrivatePanelSession;
  busy: boolean;
  readOnly: boolean;
  onState(state: { dirty: boolean; busy: boolean }): void;
  update(patch: Partial<CreatorData>): void;
  reload(): void;
  manageEmoji?(): void;
}

export function creatorSettings(value: unknown, guildId: string): value is CreatorSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as CreatorSettings;
  const cover = row.cover_image_asset;
  return (row.guild_id == null || row.guild_id === guildId) &&
    (cover == null || snowflake(cover.id) && (cover.application_id == null || snowflake(cover.application_id)) &&
      (cover.mime_type == null || typeof cover.mime_type === "string")) &&
    [row.description, row.store_page_slug, row.store_page_trailer_url].every((v) => v == null || typeof v === "string") &&
    [row.server_shop_tab_order, row.store_page_guild_products_default_sort, row.store_page_primary_color].every((v) => v == null || Number.isSafeInteger(v)) &&
    (row.store_page_show_subscriber_count == null || typeof row.store_page_show_subscriber_count === "boolean");
}
