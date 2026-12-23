import type { ApplicationCommand } from "@/stores/actions/composer";
import type { EmbeddedActivityApplication } from "./embeddedActivities";
import type { Guild, User } from "./types";

export interface DirectoryCategory { id: number; name: string }

export interface DirectoryApplication extends Pick<EmbeddedActivityApplication,
  "id" | "name" | "icon" | "flags" | "integration_types_config" | "terms_of_service_url" | "privacy_policy_url" | "content_classification"> {
  conjure_project_id?: string | null;
  flags_new?: number | string;
  is_discoverable?: boolean;
  is_monetized?: boolean;
  description?: string;
  bot?: Pick<User, "id" | "banner">;
  categories?: DirectoryCategory[];
  tags?: string[];
  max_participants?: number;
  directory_entry?: {
    short_description?: string;
    detailed_description?: string;
    guild_count?: number;
    supported_locales?: string[];
    external_urls?: { name: string; url: string }[];
    carousel_items?: { type: number; url: string; proxy_url?: string; width?: number; height?: number }[];
    popular_application_commands?: Pick<ApplicationCommand, "id" | "name" | "description" | "name_localized" | "description_localized" | "options">[];
  };
  embedded_surfaces?: number[] | null;
  embedded_activity_config?: {
    activity_preview_video_asset_id?: string | null;
    blocked_locales?: string[];
    supported_locales?: string[];
    displays_advertisements?: boolean;
    requires_age_gate?: boolean;
    supported_platforms?: string[];
    shelf_rank?: number | null;
    client_platform_config?: { web?: { label_type?: number; label_from?: string | null; label_until?: string | null } };
  } | null;
  support_guild_id?: string | null;
  guild?: Pick<Guild, "id" | "name" | "icon" | "discovery_splash" | "description"> & { features?: string[]; approximate_member_count: number };
  storefront_available?: boolean;
  custom_install_url?: string | null;
  install_params?: { scopes: string[]; permissions?: string };
}

export interface DirectoryCollection {
  id: string;
  title: string;
  applications: DirectoryApplication[];
}

interface Positioned { id: string; position: number; type: number }
export interface DirectoryCollectionResponse extends Positioned {
  title: string;
  flags?: number;
  application_directory_collection_items: (Positioned & {
    application?: DirectoryApplication | null;
    flags?: number;
    image_hash?: string | null;
    description?: string | null;
  })[];
}

export function byPosition(a: Positioned, b: Positioned) {
  return a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function directoryCollections(rows: DirectoryCollectionResponse[]): DirectoryCollection[] {
  return rows.filter((row) => row.type !== 3).sort(byPosition).map((row) => {
    const applications: DirectoryApplication[] = [];
    for (const item of row.application_directory_collection_items.sort(byPosition)) {
      if (item.type === 1 && item.application) applications.push(item.application);
    }
    return { id: row.id, title: row.title, applications };
  });
}

export interface DirectorySearchResponse {
  results: { type: number; data: DirectoryApplication }[];
  result_count: number;
  num_pages: number;
  counts_by_category?: Record<string, number>;
}

export interface DirectorySearchResults {
  applications: DirectoryApplication[];
  count: number;
  pages: number;
  counts: Record<string, number>;
}

export function directorySearchResults(body: DirectorySearchResponse): DirectorySearchResults {
  const applications: DirectoryApplication[] = [];
  for (const result of body.results) if (result.type === 1) applications.push(result.data);
  return { applications, count: body.result_count, pages: body.num_pages, counts: body.counts_by_category ?? {} };
}
