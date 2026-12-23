export interface GuildSpaceWidgetConfig {
  type: string;
  [key: string]: unknown;
}

export interface GuildSpaceWidget {
  id: string;
  type: string;
  position: { column: number; order: number };
  requires_hydration: boolean;
  default_title?: string | null;
  locked?: boolean;
  config: GuildSpaceWidgetConfig;
}

export interface GuildSpace {
  guild_id: string;
  channel_id?: string;
  header: { custom_banner_hash: string | null; custom_banner?: string | null };
  widgets: GuildSpaceWidget[];
}

export interface GuildSpaceSettings {
  enabled?: boolean;
  publish_status?: 0 | 1;
}

export interface GuildSpaceCatalogEntry {
  type: string;
  name: string;
  max_instances: number;
  locked?: boolean;
  boost_price?: number | null;
  powerup_sku_id?: string | null;
  assets?: { catalog_image_static_url?: string | null; catalog_image_animated_url?: string | null };
}

export type GuildSpaceHydration =
  | { status: "idle" | "loading" | "error"; error?: string }
  | { status: "success"; data: unknown };
